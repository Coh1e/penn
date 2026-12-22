'use strict';
const {hash,terms}=require('./evidence.cjs');
const {basis,eligible}=require('./premises.cjs');
const {locate}=require('./penn.cjs');
const ensure=(ok,msg)=>{if(!ok)throw Error(msg);};

// Explicit human/reader attestation. Never infer equivalence from shared words.
function retain(entry,prior,mode,params,model) {
  const [reason,claim]=params,item=model.items.find(x=>x.id===prior?.id);
  ensure(eligible(prior)&&item&&reason?.trim()&&
    ((mode==='refresh'&&params.length===1)||(mode==='reword'&&params.length===2&&claim.trim()&&item.status==='current')),
    '请提供核对理由，整理措辞前先核实证据');
  ensure(item.reasons.every(r=>r.endsWith(' · 文稿版本变化')),'另有反证、决定或依赖变化，不能沿用');
  const passages=prior.passages.map(p=>{
    const row=model.docs.get(p.documentId);
    ensure(row,'找不到原文稿');
    if(row.reading.version===p.version)return p;
    const text=model.model.sources.find(s=>s.id===p.documentId)?.original;
    ensure(text?.includes(p.quote)&&text.indexOf(p.quote)===text.lastIndexOf(p.quote),'引文消失或不唯一，须重新判断');
    return {...p,path:row.path,version:row.reading.version};
  });
  return {...prior,...entry,claim:claim??prior.claim,passages,basisId:basis(prior),followups:[],
    retention:{mode,reason,from:prior.id}};
}

function clearKeep(text) {
  return /保留原[文稿句版]|原[文稿句版]不改|keep (?:the )?original/i.test(text)&&
    !/不保留|不要|别保留|等等|暂|先|可能|考虑|再看|还是换|不是|[?？]|maybe|wait|don't|not |later/i.test(text);
}
function decision(entry,params,row,model) {
  const d=row.delivery,[reason,message,target]=params,body=d.authorText??'';
  ensure(message&&message===d.authorMessage&&!row.adopted,'请引用新版之后作者的末条消息');
  const rules={keep:clearKeep(body),defer:/等|暂|再看|明天|稍后|later|wait|hold/i.test(body),
    reject:/不要这版|不行|拒绝|重写|再写|reject|rewrite/i.test(body),
    both:/都留|都保留|并存|留两|both/i.test(body),select:/用|选|换回|choose|use|prefer/i.test(body),clarify:true};
  ensure(Object.hasOwn(rules,entry.status)&&rules[entry.status],'作者选择不明确，请标 clarify 并追问');
  if(entry.status==='select') {
    const chosen=model.registry.rows.get(target);
    ensure(params.length===3&&chosen?.thread===row.thread&&!/等|暂|再看|[?？]|maybe|wait/i.test(body),'请指出作者明确选中的同卡候选');
    entry.selected=target;
  } else ensure(params.length===2,'请核对选择参数');
  entry.message=message;entry.quote=body;
  entry.relevance=target;
}
function annotate(entry,params,model) {
  const row=model.coverage.candidates.find(r=>r.candidate===entry.key);
  ensure(row,'找不到候选');
  const [reason,ref]=params;
  if(entry.operation==='replacement') {
    const [addresses,old,remaining]=params;
    const prior=model.registry.rows.get(old);
    const thread=model.model.index.get('candidate/'+entry.key);
    ensure(entry.status==='link' && params.length===3 && remaining?.trim() && prior &&
      thread.thread===prior.thread && prior.messageIndex<row.messageIndex,'仅可关联同一讨论中更早的候选');
    entry.replaces={candidate:old,addresses,remaining};
    entry.signature=hash(entry.replaces);
  } else if(entry.operation==='premise') {
    const link=row.findings.find(l=>l.topic===ref);
    ensure(link&&params.length===2&&['confirmed','uncertain','invalid','pending','retain'].includes(entry.status),'请指定一项已登记的理解依据');
    ensure(entry.status!=='confirmed'||!link.blocked,'先核对原判断和当前证据');
    if(entry.status==='retain') {
      ensure(link.canRetain,'没有可沿用的同一依据结论，或证据有变');
      entry.status=link.previous.status;entry.retained=true;
    }
    entry.subject=ref;entry.signature=link.signature;entry.basis=link.basis;
    entry.wording=row.wording;
  } else if(entry.operation==='inspect') {
    ensure(params.length===1&&['checked','partial'].includes(entry.status),'请说明已检查的范围和遗漏');
    ensure(entry.status==='partial'||row.canFinish,'仍有未核实的依据或分类');
    entry.signature=row.inspection.signature;
  } else {
    const d=row.delivery;
    ensure(d,'请指定有替代关系的新版');
    entry.signature=d.signature;
    if(entry.status!=='verified')decision(entry,params,row,model);
    else ensure(params.length===1 && entry.status==='verified' && d.canVerify,'先采纳、回读实际落稿、核实依据并复核全部待修项');
  }
}

// Rebuild the work queue from the immutable journal and current editor state.
function enrich(coverage,model,events,latest,items,threads,generation) {
  const index=new Map(threads.map(t=>[t.id,t])),byTopic=new Map(items.map(i=>[i.topic,i]));
  const records=new Map(),aliases=model.registry.aliases;
  for(const e of events)if(e.operation)records.set([e.operation,e.key,e.subject].join('/'),e);
  const rows=coverage.candidates;
  const topics=[...latest.values()].filter(eligible).map(e=>({e,words:terms(e)}));
  for(const r of rows) {
    const t=index.get(r.thread),state=t.reviews[r.candidate],m=t.messages.find(x=>x.id===r.candidate);
    const get=(kind,topic)=>records.get([kind,r.candidate,topic].join('/'));
    r.findings=r.topics.map(ref=>{
      const now=latest.get(ref.topic),current=byTopic.get(ref.topic);
      const signature=hash([generation,state.token,aliases.get(ref.id)??ref.id,basis(now)]);
      const key=hash([generation,state.evidence,aliases.get(ref.id)??ref.id,basis(now)]);
      const last=get('premise',ref.topic),blocked=current?.status==='recheck';
      const status=last?.signature===signature?last.status:'pending';
      return {topic:ref.topic,id:ref.id,claim:ref.claim,current:now?.claim??now?.reason,
        superseded:(aliases.get(ref.id)??ref.id)!==basis(now),blocked,status,signature,
        basis:key,canRetain:!blocked&&last?.basis===key&&last.signature!==signature&&['confirmed','invalid'].includes(last.status),
        previous:last&&{reason:last.reason,status:last.status,at:last.at,wording:last.wording}};
    });
    const links=r.findings.map(l=>[l.signature,l.status]);
    const prior=get('inspect');
    // New subjects can reveal a previously uncited premise. A vocabulary
    // match is a review hint only and never changes a verdict by itself.
    r.newLeads=[];
    if(prior)for(const {e,words} of topics) {
      if(e.at<=prior.at || e.basisId && events.find(x=>x.id===e.basisId)?.at<=prior.at ||
        r.topics.some(l=>l.topic===e.topic))continue;
      const hits=words.filter(w=>r.wording.toLowerCase().includes(w));
      if(hits.length>1 || hits.some(w=>w.length>=3||e.watch?.includes(w)))
        r.newLeads.push({topic:e.topic,claim:e.claim,terms:hits.slice(0,8)});
    }
    const signature=hash([generation,state.token,r.status,links]);
    r.canFinish=['linked','none'].includes(r.status)&&r.findings.every(l=>!l.blocked&&['confirmed','invalid'].includes(l.status));
    r.inspection={signature,status:!prior?'unchecked':prior.signature!==signature?'changed':prior.status,
      previous:prior&&{at:prior.at,reason:prior.reason,status:prior.status}};
    const replaces=get('replacement')?.replaces??m.replaces;
    const active=r.adopted?t.adopted:null,proof=get('delivery');
    const text=model.sources.find(s=>!s.thread&&s.path===t.path)?.original;
    const range=text!==undefined?locate(t,text):null;
    const currentText=range?text.slice(range.from,range.to):null;
    const actual=active?currentText:null;
    const actions=t.actions??[],last=t.messages.at(-1);
    const tried=actions.findLast(a=>a.candidate===m.id&&['accept','redo'].includes(a.kind));
    const anchor=actions.findLast(a=>['accept','redo','undo','reanchor'].includes(a.kind));
    r.prose={original:m.body,trial:t.trials?.[m.id],accepted:tried?.insert,current:currentText,
      acceptance:t.adopted?.id,lastAuthor:t.messages.findLast(x=>x.role==='author')?.id,
      reanchored:anchor?.kind==='reanchor',location:range?'located':'unknown',
      changed:!!tried&&currentText!==tried.insert};
    if(!replaces)continue;
    const authorMessage=last.role==='author'&&t.messages.indexOf(last)>t.messages.indexOf(m)?last.id:undefined;
    const repairs=(t.repairs??[]).filter(i=>[m.id,replaces.candidate].some(id=>[i.candidate,i.currentCandidate].includes(id)));
    const canVerify=!!active&&actual!==null&&actual.replace(/\r\n?/g,'\n')===active.insert&&
      !repairs.length&&state.audit?.status==='valid'&&actions.indexOf(state.audit)>actions.indexOf(active)&&
      r.inspection.status==='checked'&&r.canFinish&&r.findings.every(l=>l.status==='confirmed')&&!r.open.length;
    const stamp=hash([signature,replaces,active?.id,actual,authorMessage,t.adopted?.id,repairs.map(i=>i.openedBy),state.audit?.status]);
    const saved=proof?.signature===stamp;
    const choices={keep:'kept',defer:'deferred',reject:'rejected',both:'both',select:'selected',clarify:'clarify'};
    const choice=saved&&proof.message===authorMessage&&authorMessage&&
      (proof.status!=='keep'||clearKeep(last.body))?choices[proof.status]:undefined;
    const status=active?(canVerify&&saved&&proof.status==='verified'?'verified':'verify'):
      choice??(tried?'recheck':authorMessage?'reply':'waiting');
    r.delivery={...replaces,status,actual,authorMessage,authorText:authorMessage?last.body:undefined,selected:choice?proof.selected:undefined,canVerify,signature:stamp,
      repairs:repairs.map(i=>i.openedBy),previous:proof&&{reason:proof.reason,status:proof.status,at:proof.at}};
  }
  for(const r of rows)if(r.delivery) {
    const old=rows.find(x=>x.candidate===r.delivery.candidate);
    if(old)(old.replacedBy??=[]).push(r.candidate);
  }
  require('./issues.cjs').reconcile(coverage,model,events,latest,items,generation);
  coverage.newLeads=rows.filter(r=>r.newLeads.length).map(r=>r.candidate);
  coverage.toInspect=rows.filter(r=>r.inspection.status!=='checked'||!r.canFinish).map(r=>r.candidate);
  coverage.deliveries=rows.filter(r=>r.delivery).map(r=>({draft:r.candidate,path:r.path,...r.delivery}));
  coverage.byFile=[...new Set(rows.map(r=>r.path))].map(path=>{
    const group=rows.filter(r=>r.path===path);
    return {path,total:group.length,toInspect:group.filter(r=>coverage.toInspect.includes(r.candidate)).map(r=>r.candidate)};
  });
  return coverage;
}
module.exports={retain,annotate,enrich};
