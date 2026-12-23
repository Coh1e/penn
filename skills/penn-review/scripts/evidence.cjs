'use strict';
const {digest}=require('./penn.cjs');
const hash=x=>digest(JSON.stringify(x));
const ensure=(x,msg)=>{if(!x)throw Error(msg);};

// A reading receipt is separate from a pending edit. Retain closed items even
// when returning to the original source version removes the live diff.
function progress(files,threads) {
  const index=new Map(),choices=[];
  const add=(kind,id,data)=>index.set(kind+'/'+id,{kind,id,...data});
  for(const {path,reading:r} of files) {
    if(!r)continue;
    add('reading',r.documentId,{path,status:r.status,line:r.last?.line,version:r.version,
      note:r.last?.reason});
    for(const c of [...r.last?.checks??[],...r.verifiedChanges,...r.dependencyChanges]) {
      if(c.issueId)add('impact',c.issueId,{chapter:path,condition:c.condition,source:c.path,
        key:c.key,status:c.status,reason:c.reason,outcome:c.needsRecheck?undefined:c.outcome,
        needsRecheck:!!c.needsRecheck});
    }
  }
  for(const t of threads) {
    for(const issue of [...t.repairs??[],...t.verifiedRepairs??[]])
      add('repair',issue.openedBy,{thread:t.id,path:t.path,status:issue.reviewStatus,outcome:issue.outcome,proof:issue.proof,
        candidate:issue.currentCandidate,reason:issue.resolution??issue.assessment??issue.reopenedBecause??issue.reason,
        signature:issue.signature,carried:issue.carried});
    for(const m of t.messages)if(m.kind==='candidate') {
      const review=t.reviews?.[m.id];
      const actions=(t.actions??[]).filter(a=>a.candidate===m.id && ['edit','accept','undo','redo'].includes(a.kind));
      const events=actions.map(a=>({id:a.id,at:a.at,action:a.kind,text:a.insert??a.body}));
      const accepted=t.adopted?.candidate===m.id;
      const data={path:t.path,thread:t.id,status:accepted?'accepted':events.at(-1)?.action??'proposed',
        version:t.adopted?.id,review:review?.audit?.status??(review?.needsReview?'pending':'unchecked'),
        token:review?.token,last:events.at(-1)?.id};
      add('candidate',m.id,data);
      if(events.length) {
        add('choice',m.id,data);
        choices.push({...data,candidate:m.id,proposed:m.body,trial:t.trials?.[m.id],acceptedText:accepted?t.adopted.insert:undefined,events});
      }
    }
  }
  return {index,choices};
}
function bind(index,kind,id) {
  const item=kind==='reading'?[...index.values()].find(x=>x.kind==='reading' && x.path===id):index.get(kind+'/'+id);
  ensure(item,'找不到进度或选择依据 '+kind);
  return item;
}
function claimText(entry) {
  return [entry.claim,entry.scope,...entry.authors.map(a=>a.part??a.quote)].join(' ').toLowerCase();
}
// Two scattered bigrams are common in chapter-length sources. For a long
// Chinese note require a phrase, an explicit watch or a non-Han keyword.
// Keep weak hits visible and keep the original signature for saved rulings.
function phrases(entry) {
  const runs=claimText(entry).match(/\p{Script=Han}+/gu)??[];
  if(runs.reduce((n,r)=>n+[...r].length,0)<24)return null;
  return runs.flatMap(r=>[...r.matchAll(/(?=(\p{Script=Han}{4}))/gu)].map(m=>m[1]));
}
function terms(entry) {
  const result=new Set(entry.watch?.map(x=>x.toLowerCase()));
  const text=claimText(entry);
  for(const word of text.match(/[\p{Script=Han}]+|[a-z0-9]{3,}/gu)??[]) {
    if(/[a-z0-9]/.test(word))result.add(word);
    else {
      const chars=[...word];
      for(let i=1;i<chars.length;i++)result.add(chars[i-1]+chars[i]);
    }
  }
  return [...result].filter(t=>!['可以','时间','知道','以写','这里','作者','不是','一个','我们','没有','本章','的动','角色','人物','the','and','for','with','that','this'].includes(t)||entry.watch?.includes(t));
}
async function corpus(work,files,threads) {
  const sources=[];
  for(const f of files)if(f.reading) {
    const text=await work.source(f.path);
    ensure(digest(text)===f.reading.version,'文稿已变，请重新查询');
    const scene=f.profile?.scene!==false;
    const body=f.profile?text.split('\n').map((s,i)=>i+1<f.profile.bodyLine?' '.repeat(s.length):s).join('\n'):text;
    sources.push({scene,closed:scene&&!!f.reading.closeReading?.complete,version:f.reading.version,id:f.reading.documentId,path:f.path,original:text,text:body.toLowerCase()});
  }
  for(const t of threads)for(const m of t.messages)if(m.role==='author')
    sources.push({id:m.id,path:t.path,thread:t.id,message:m.id,text:m.body.toLowerCase()});
  // Fold only a single newline between Han characters for finding leads.
  // Keep physical lines for citations, fingerprints and the editor.
  for(const s of sources) {
    s.lines=s.text.split('\n');
    s.wraps=[];
    s.starts=[];
    let offset=0;
    const parts=[];
    for(const [line,raw] of s.lines.entries()) {
      s.starts.push(offset);
      const next=s.lines[line+1];
      if(next===undefined){parts.push(raw);break;}
      const part=raw.replace(/\r$/,'');
      if(/\p{Script=Han}$/u.test(part)&&/^\p{Script=Han}/u.test(next)){
        parts.push(part);
        offset+=part.length;
        s.wraps.push({pos:offset,line});
      }else{
        parts.push(raw,'\n');
        offset+=raw.length+1;
      }
    }
    s.joined=parts.join('');
  }
  return sources;
}
// Store fingerprints, not a second copy of the book. Matching is a prompt
// to read the context, never a semantic verdict.
// Point to the first occurrence of each deliberate watch or strong phrase.
// Coordinates refer to physical lines even when the match spans a soft wrap.
function pinpoint(s,term,start=s.joined.indexOf(term)) {
  if(start<0)return null;
  const first=s.starts.findLastIndex(pos=>pos<=start);
  const last=s.starts.findLastIndex(pos=>pos<start+term.length);
  return {term,from:first+1,to:last+1};
}
// Compare the original selection with both the proposal and the text the
// author actually used. A repeated phrase is a reading lead, never a veto.
function echoes(row,quote,sources,events,generation) {
  const fold=s=>s.replace(/(?<=\p{Script=Han})\r?\n(?=\p{Script=Han})/gu,'');
  const original=fold(quote),draft=fold(row.wording);
  const actual=row.adopted&&row.prose.current!==null?fold(row.prose.current):null;
  const seeds=new Set();
  for(const m of original.matchAll(/(?=(\p{Script=Han}{5}))/gu)){
    const term=m[1];
    if(!draft.includes(term)||(actual!==null&&!actual.includes(term)))seeds.add(term);
  }
  if(!seeds.size)return [];
  const results=[];
  for(const s of sources) {
    if(s.message||s.scene===false||s.path===row.path)continue;
    const matches=[];
    for(const term of seeds){
      for(let start=s.joined.indexOf(term);start>=0;start=s.joined.indexOf(term,start+1)) {
        const loc=pinpoint(s,term,start);
        const context=s.joined.slice(Math.max(0,start-24),start+term.length+24);
        matches.push({...loc,context,proposalDrops:!draft.includes(term),currentDrops:actual===null?null:!actual.includes(term)});
      }
    }
    if(!matches.length)continue;
    const key=hash([generation,row.candidate,original,draft,actual,s.id,matches.map(m=>[m.term,m.context])]);
    const saved=events.findLast(e=>e.operation==='echo'&&e.key===key);
    results.push({key,path:s.path,matches,status:saved?.status??'pending',reason:saved?.reason});
  }
  return results;
}
function scan(e,sources) {
  if(!e.watch?.length && !['inference','preference','intent','knowledge','question'].includes(e.kind))return [];
  const words=terms(e),hits=[],strong=phrases(e);
  const watched=new Set(e.watch?.map(t=>t.toLowerCase()));
  for(const s of sources) {
    const matches=words.filter(w=>s.text.includes(w)||s.joined.includes(w));
    if(!matches.length)continue;
    const found=new Set();
    for(const [n,line] of s.lines.entries())if(matches.some(w=>line.includes(w)))found.add(n);
    for(const {pos,line} of s.wraps) {
      for(const word of matches) {
        const start=Math.max(0,pos-word.length+1);
        const at=s.joined.slice(start,pos+word.length-1).indexOf(word);
        if(at<0)continue;
        found.add(line);
        found.add(line+1);
        break;
      }
    }
    const lines=[...found].sort((a,b)=>a-b);
    const phrase=strong&&!s.message&&strong.find(p=>s.joined.includes(p));
    const weak=strong&&!s.message&&!phrase&&matches.every(t=>/^\p{Script=Han}{2}$/u.test(t)&&!e.watch?.includes(t));
    const focused=matches.filter(t=>watched.has(t));
    if(phrase&&!watched.has(phrase))focused.push(phrase);
    const locations=focused.map(t=>pinpoint(s,t)).filter(Boolean);
    const preview=new Set();
    for(const loc of locations) {
      for(let n=loc.from;n<=loc.to&&preview.size<10;n++)preview.add(n);
    }
    for(const n of lines) {
      if(preview.size===10)break;
      preview.add(n+1);
    }
    hits.push({...(weak?{weak:true}:{}),id:s.id,path:s.path,thread:s.thread,message:s.message,
      line:locations[0]?.from??lines[0]+1,lines:[...preview].sort((a,b)=>a-b),locations,
      terms:(phrase?[phrase,...matches.filter(t=>t!==phrase)]:matches).slice(0,10),signature:hash([s.id,...lines.map(n=>s.lines[n])])});
  }
  return hits;
}
// Common narrative scaffolding in long reading notes is weak evidence of
// a shared subject. Keep it searchable and never downrank an explicit watch.
const narrative=new Set('自己 一个 一個 上回 下回 回末 說書 说书 書人 书人 是誰 是谁 人的 那一 一下 這個 这个'.split(' '));
function inspect(model,e,latest,events) {
  const longNote=e.kind==='inference'&&phrases(e);
  const reasons=[],changes=[],links=[],related=[];
  for(const ref of e.tracks??[]) {
    const now=model.index.get(ref.kind+'/'+ref.id)??null;
    if(hash(now)!==hash(ref)) {
      changes.push({before:ref,now});
      reasons.push(ref.kind+' 进度已变 '+ref.id);
    }
  }
  if(e.kind==='handoff' && !e.tracks?.some(t=>['impact','repair','candidate','correction'].includes(t.kind)) && e.progress!==model.progress)
    reasons.push('未绑定的交接缺少基线或全作进度已变，请重新交接');
  for(const other of latest.values()) {
    if(other.withdrawn || other.topic===e.topic)continue;
    for(const rel of other.relations??[])if(rel.topic===e.topic && (model.registry.aliases.get(rel.revision)??rel.revision)===(e.basisId??e.id)) {
      links.push({mode:rel.mode,topic:other.topic,claim:other.claim,reason:other.reason});
      if(rel.mode!=='supports')reasons.push('有新关系 '+rel.mode+' '+other.topic);
    }
    if(!['inference','preference','intent','knowledge'].includes(e.kind) ||
      !['fact','speech','knowledge','intent','preference','inference'].includes(other.kind) ||
      events.findIndex(x=>x.id===(other.basisId??other.id))<=events.findIndex(x=>x.id===(e.basisId??e.id)) || other.uses.some(u=>u.topic===e.topic) ||
      other.relations?.some(r=>r.topic===e.topic))continue;
    const overlap=terms(e).filter(w=>other.claim.toLowerCase().includes(w));
    const weak=overlap.length&&longNote&&other.kind==='inference'&&phrases(other)&&
      overlap.every(t=>/^\p{Script=Han}{2}$/u.test(t)&&!e.watch?.includes(t))&&
      overlap.filter(t=>!narrative.has(t)).length<2&&!longNote.some(p=>other.claim.includes(p));
    if(overlap.length)related.push({...(weak?{weak:true}:{}),topic:other.topic,claim:other.claim,terms:overlap,signature:hash([other.topic,other.claim,other.scope])});
  }
  const dismissed=[];
  const rank=lead=>{
    lead.key=hash([e.basisId??e.id,lead.signature]);
    const ruling=model.rulings.get(lead.key);
    if(ruling?.status==='unrelated') {dismissed.push({...lead,reason:ruling.reason});return false;}
    const watched=lead.terms.some(t=>e.watch?.some(w=>w.toLowerCase()===t));
    lead.level=!lead.weak&&(watched || lead.terms.some(t=>[...t].length>=3) || lead.terms.length>=2)?'review':'reference';
    return true;
  };
  const suggestions=related.filter(rank);
  if(suggestions.some(l=>l.level==='review'))reasons.push('新判断涉及相同线索，请核对是否冲突');
  const hits=scan(e,model.sources).filter(h=>!e.baseline?.includes(h.signature)).filter(rank);
  if(hits.some(l=>l.level==='review'))reasons.push('新材料或作者消息含相关线索，须核对反证');
  if(['intent','preference'].includes(e.kind) && /全书|所有作品|一贯|总是|whole book|always/i.test(e.scope+' '+e.claim) &&
    !e.authors.some(a=>/全书|所有作品|一贯|总是|whole book|always/i.test(a.part??a.quote)))
    reasons.push('原话未明确全局范围，请核实或改记推断');
  return {reasons,changes,links,related:suggestions,hits,dismissed};
}
module.exports={echoes,terms,hash,progress,bind,corpus,scan,inspect};
