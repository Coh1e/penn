'use strict';

// Work-local, immutable revisions. No model text is promoted to an author statement.
const {randomUUID}=require('node:crypto');
const path=require('node:path');
const evidence=require('./evidence.cjs');
const issues=require('./issues.cjs');
const workflow=require('./workflow.cjs');
const premises=require('./premises.cjs');
const corrections=require('./corrections.cjs');
const {openWork,digest,revisionOf,withWriter,directory,readText,publish,traceDecision,upstream}=require('./penn.cjs');
const requireThat=(ok,msg)=>{if(!ok)throw Error(msg);};
const types=['fact','knowledge','speech','intent','preference','inference','question','handoff'];
async function journal(root) {
  const events=[],latest=new Map(),ids=new Set();
  let parent='start';
  for(;;) {
    let raw;
    try {
      const dir=await directory(root,['.penn','understanding']);
      raw=await readText(path.join(dir,parent+'.json'));
    } catch(e){if(e.code==='ENOENT')break;throw e;}
    const event=JSON.parse(raw);
    requireThat(event.parent===parent && /^[a-f0-9-]{36}$/.test(event.id) && !ids.has(event.id) &&
      (latest.has(event.topic)?event.previous===latest.get(event.topic).id:event.topic===event.id),
      '理解记录不连续');
    // Normalize old plan-only revisions in memory without rewriting the journal.
    const prior=latest.get(event.topic);
    if(!event.basisId && premises.eligible(prior) && premises.eligible(event) &&
       premises.substance(prior,events)===premises.substance(event,events)) {
      event.basisId=premises.basis(prior);
      event.followups=[];
    }
    events.push(event);if(!event.operation)latest.set(event.topic,event);ids.add(event.id);parent=event.id;
  }
  return {events,latest,parent};
}
function decision(index,thread,message,through,part) {
  const t=index.get(thread),author=t?.messages.find(m=>m.id===message && m.role==='author');
  if(!author || !t.messages.some(m=>m.id===through))return null;
  const ref={thread,message,through,quote:author.body,at:author.at,path:t.path};
  const changes=traceDecision(index,ref);
  const fingerprint=digest(JSON.stringify([author.body,author.at,changes,upstream(index,thread,message,part)],
    (k,v)=>k==='path'?undefined:v));
  return {...ref,fingerprint};
}
async function understanding(root,inventory,threads) {
  const {events,latest,parent}=await journal(root);
  const {generation,files}=inventory;
  const docs=new Map(files.filter(r=>r.reading).map(r=>[r.reading.documentId,r]));
  const index=new Map(threads.map(t=>[t.id,t]));
  const cursor=digest(JSON.stringify([parent,inventory.routingVersion,revisionOf(threads,generation),
    files.map(r=>[r.path,r.reading?.cursor])]));
  const items=[],byId=new Map();
  const model=evidence.progress(files,threads);
  const registry=model.registry=premises.prepare(events,threads);
  for(const [id,patch] of registry.patches) {
    const item=model.index.get('candidate/'+id);
    if(item)item.premises=[patch.status,...patch.topics.map(t=>registry.aliases.get(t.id)??t.id)];
  }
  for(const e of events)if(['replacement','premise','inspect','delivery'].includes(e.operation)) {
    const row=model.index.get('candidate/'+e.key);
    if(row)(row.checks??={})[e.operation+'/'+(e.subject??'')]=[e.status,e.signature];
  }
  model.sources=await evidence.corpus(openWork(root),files,threads);
  model.rulings=new Map(events.filter(e=>e.operation==='lead').map(e=>[e.key,e]));
  corrections.build(events,latest,[],threads,docs,model,generation);
  model.progress=evidence.hash([...model.index.values()]);
  // --uses always points to an earlier revision. A revised premise invalidates
  // dependent claims even if the manuscript itself did not change.
  const order=new Map(events.map((e,i)=>[e.id,i]));
  for(const e of [...latest.values()].filter(e=>!e.withdrawn).sort((a,b)=>order.get(premises.basis(a))-order.get(premises.basis(b)))) {
    const {reasons,...diagnostics}=evidence.inspect(model,e,latest,events);
    if(e.generation!==generation)reasons.push('全库已恢复');
    const passages=e.passages.map(p=>{
      const row=docs.get(p.documentId);
      if(!row || row.reading.version!==p.version)reasons.push((row?.path??p.path)+' · '+(row?'文稿版本变化':'原稿缺失或已换稿'));
      return {...p,profile:row?.profile,currentPath:row?.path??null,currentVersion:row?.reading.version??null};
    });
    const authors=e.authors.map(a=>{
      const live=decision(index,a.thread,a.message,a.through,a.part);
      if(live?.fingerprint!==a.fingerprint)reasons.push('作者原话、后续消息或决定关系变化 '+a.message);
      return {...a,currentPath:live?.path??null};
    });
    for(const premise of e.uses)if(byId.get(registry.aliases.get(premise.id)??premise.id)?.status!=='current')
      reasons.push('依据已修订、撤回或待复核 '+premise.topic);
    const {baseline,...visible}=e;
    const item={...visible,...diagnostics,passages,authors,status:reasons.length?'recheck':'current',reasons};
    byId.set(premises.basis(e),item);items.push(item);
  }
  const affected=[];
  for(const i of items)if(premises.eligible(i)&&i.status==='recheck') {
    const targets=new Map((i.tracks??[]).filter(x=>x.kind!=='reading').map(x=>[x.id,x]));
    for(const x of targets.values())affected.push({topic:i.topic,kind:x.kind,id:x.id,thread:x.thread,
      sharedEvidence:!!x.sharedEvidence,reasons:i.reasons});
  }
  const queue=corrections.build(events,latest,items,threads,docs,model,generation);
  for(const job of queue.open)if(!affected.some(a=>a.topic===job.topic && a.id===job.candidate))
    affected.push({kind:'candidate',topic:job.topic,id:job.candidate,thread:job.thread,key:job.key,
      reasons:['纠错后仍须核验'],sharedEvidence:job.routes.some(r=>['material','author'].includes(r.kind))});
  return {generation,cursor,items,events,parent,latest,model,affected,queue,docs,registry,coverage:workflow.enrich(premises.coverage(registry,queue,files,threads),model,events,latest,items,threads,generation)};
}

// Validate every individual ruling against the same locked snapshot before
// appending ordinary journal records. A retry can skip an already written prefix.
async function recordLeads(root,model,generation,args) {
  const batch=args[0]==='--batch';
  const input=batch?args.slice(1):args;
  requireThat(input.length>0&&input.length%3===0&&(batch||input.length===3),'请逐项提供线索、结论和理由');
  const subjects=new Map(),seen=new Set(),entries=[],pending=[];
  for(const item of model.items)
    for(const hit of [...item.hits,...item.related,...item.dismissed])subjects.set(hit.key,item.topic);
  let parent=model.parent;
  for(let n=0;n<input.length;n+=3) {
    const [key,status,reason]=input.slice(n,n+3),subject=subjects.get(key);
    requireThat(subject&&!seen.has(key)&&['unrelated','recheck'].includes(status)&&reason?.trim(),
      '线索重复、已变化或缺少结论理由，请重新 briefing');
    seen.add(key);
    const last=model.model.rulings.get(key);
    if(last?.subject===subject&&last.status===status&&last.reason===reason){entries.push(last);continue;}
    const id=randomUUID(),entry={id,topic:id,parent,generation,at:new Date().toISOString(),
      operation:'lead',key,status,reason,subject};
    entries.push(entry);pending.push(entry);parent=id;
  }
  if(pending.length) {
    const dir=await directory(root,['.penn','understanding'],true);
    for(const entry of pending)await publish(dir,entry.parent+'.json',entry);
  }
  return batch?{entries,written:pending.length}:entries[0];
}
async function change(root,inventory,args,operation='understand') {
  const work=openWork(root);
  return withWriter(root,async generation=>{
    const {threads,warnings}=await work.list(undefined,{reviewDecisions:true});
    const model=await understanding(root,inventory,threads);
    const [cursor,target,kind,...params]=args;
    requireThat(generation===inventory.generation && cursor===model.cursor &&
      !warnings.length && !inventory.warnings.length,'理解、讨论或文稿已变，请重新 briefing');
    if(operation==='lead')return recordLeads(root,model,generation,args.slice(1));
    if(!['understand','retain'].includes(operation)) {
      const [reason]=params;
      requireThat((['reread','issue','replacement','premises','premise','delivery'].includes(operation)||params.length===1) && reason?.trim(),'请提供理由');
      const id=randomUUID(),entry={id,topic:id,parent:model.parent,generation,at:new Date().toISOString(),
        operation,key:target,status:kind,reason};
      if(operation==='reread'){
        const row=model.coverage.candidates.find(r=>r.candidate===target);
        let paths=params.slice(1);
        if(paths[0]==='--test'){
          const [,relation,counter]=paths;
          requireThat(['setup','echo','parallel','coincidence'].includes(relation)&&counter?.trim()&&
            counter.trim()!==reason.trim(),'请区分伏笔、照应、相似、巧合，并另写反证或替代解释');
          requireThat(kind!=='loss'||['setup','echo'].includes(relation),'相似或巧合不能单独证明跨章损失');
          entry.test={relation,counter};
          paths=paths.slice(3);
        }
        requireThat(row&&paths.length&&new Set(paths).size===paths.length&&['safe','loss','unrelated','recheck'].includes(kind),'请提供候选、判断、理由及已精读的其他文稿');
        entry.scenes=paths.map(path=>row.rereads.find(s=>s.path===path)?.key);
        requireThat(entry.scenes.every(Boolean),'请核对已精读的文稿路径');
        entry.paths=paths;
        entry.signature=JSON.stringify(entry.test?[entry.scenes,entry.test]:entry.scenes);
      } else if(operation==='echo'){
        const row=model.coverage.candidates.find(r=>r.echoes.some(h=>h.key===target));
        requireThat(row&&['safe','loss','unrelated','recheck'].includes(kind),'请重新核对照应、候选与现稿');
        entry.subject=row.candidate;
        entry.source=row.echoes.find(h=>h.key===target).path;
      } else if(operation==='issue')issues.change(entry,params,model);
      else if(['replacement','premise','inspect','delivery'].includes(operation))workflow.annotate(entry,params,model);
      else if(operation==='premises') {
        const existing=premises.amend(entry,params.slice(1),model);
        if(existing)return existing;
      } else {
        const job=[...model.queue.open,...model.queue.closed].find(j=>j.key===target);
        corrections.check(job,kind);
        entry.signature=job.signature;entry.relevance=job.relevance;entry.subject=job.topic;
      }
      const last=model.events.findLast(e=>e.operation===operation && e.key===target && e.subject===entry.subject);
      if(operation!=='premises' && !(operation==='inspect' && model.coverage.newLeads.includes(target)) && last?.status===kind && last.signature===entry.signature && last.relevance===entry.relevance && last.reason===reason)return last;
      const dir=await directory(root,['.penn','understanding'],true);
      await publish(dir,entry.parent+'.json',entry);
      return entry;
    }
    const prior=model.latest.get(target);
    requireThat(prior || target==='new','找不到原理解');
    const id=randomUUID(),topic=prior?.topic??id;
    let entry={id,topic,parent:model.parent,previous:prior?.id,generation,at:new Date().toISOString()};
    if(operation==='retain')entry=workflow.retain(entry,prior,kind,params,model);
    else if(kind==='withdraw') {
      requireThat(prior && !prior.withdrawn && params.length===1 && params[0].trim(),'请提供撤回理由');
      Object.assign(entry,{withdrawn:true,reason:params[0]});
    } else {
      const [scope,claim,next,reason,...refs]=params;
      requireThat(types.includes(kind) && [scope,claim,next,reason].every(x=>x?.trim()),'请提供类型、范围、判断、下一处和理由');
      const tracks=[],relations=[],watch=[],entities=[],observations=[];
      const passages=[],authors=[],uses=[],index=new Map(threads.map(t=>[t.id,t]));
      while(refs.length) {
        const flag=refs.shift();
        if(flag==='--entity') {
          const [type,name,aliases]=refs.splice(0,3);
          requireThat(['person','event','time','object','place'].includes(type) && name?.trim() && aliases?.trim(),'请标明作品要素和别名');
          const names=[name,...aliases.split('|')].map(x=>x.trim()).filter(Boolean);
          entities.push({type,name,aliases:names});watch.push(...names);continue;
        }
        if(flag==='--observation') {
          const [candidate,aspect,reason]=refs.splice(0,3);
          requireThat(reason?.trim() && ['rhythm','fact','character','function','setting','rejection','other'].includes(aspect),'请标明观察类型和理由');
          tracks.push(evidence.bind(model.model.index,aspect==='rejection'?'candidate':'choice',candidate));
          observations.push({candidate,aspect,reason});continue;
        }
        if(flag==='--watch') {
          const term=refs.shift()?.trim().toLowerCase();
          requireThat(term,'请提供人物、事件、日期或物件');watch.push(term);continue;
        }
        if(flag==='--relation') {
          const mode=refs.shift(),key=refs.shift(),other=model.latest.get(key);
          requireThat(['supports','refutes','limits','except','replaces','questions'].includes(mode) &&
            other && !other.withdrawn && key!==topic,'请核对关系和目标主题');
          relations.push({mode,topic:key,revision:other.id});continue;
        }
        if(['--reading','--repair','--candidate','--choice','--impact','--correction'].includes(flag)) {
          tracks.push(evidence.bind(model.model.index,flag.slice(2),refs.shift()));continue;
        }
        if(flag==='--uses') {
          const key=refs.shift(),premise=model.items.find(i=>i.topic===key);
          requireThat(premise?.status==='current' && key!==topic,'先核实上游理解，不得自引');
          uses.push({topic:key,id:premise.id});continue;
        }
        requireThat(refs.length>=3,'请给出完整引用');
        const [a,b,c]=refs.splice(0,3);
        if(flag==='--quote') {
          const row=inventory.files.find(r=>r.path===a),text=await work.source(a);
          requireThat(row?.reading?.version===b && digest(text)===b && c.trim() && text.split('\n').slice((row.profile?.bodyLine??1)-1).join('\n').includes(c),'请核对原文版本和引文');
          passages.push({path:a,documentId:row.reading.documentId,version:b,quote:c});
        } else {
          const ref=decision(index,a,b,c,flag==='--author-part'?refs[0]:undefined);
          if(flag==='--author-part') {
            const part=refs.shift();
            requireThat(part?.trim() && ref?.quote.includes(part) && ref.quote.indexOf(part)===ref.quote.lastIndexOf(part),'请引用作者消息内唯一的原话');
            ref.part=part;
          }
          requireThat(['--author','--author-part'].includes(flag) && ref && index.get(a).messages.at(-1).id===c,'请核对作者原话和讨论末条');
          authors.push(ref);
        }
      }
      requireThat(passages.length+authors.length+uses.length+tracks.length>0,'请引用依据');
      if(['intent','preference'].includes(kind))requireThat(authors.length,'作者意图或偏好需要原话，推断请用 inference');
      if(['fact','speech','knowledge'].includes(kind))requireThat(passages.some(p=>inventory.files.find(r=>r.path===p.path)?.profile?.scene!==false),'请引用正文，资料不能单独证明已发生、已说或已知');
      Object.assign(entry,{kind,scope,claim,next,reason,passages,authors,uses,relations,watch,tracks,entities,observations});
      if(prior && !prior.withdrawn && prior.reason===reason && model.items.find(i=>i.id===prior.id)?.status==='current' &&
        ['kind','scope','claim','next','passages','authors','uses','relations','watch','tracks','entities','observations']
          .every(k=>JSON.stringify(entry[k])===JSON.stringify(prior[k]??[])))return prior;
      if(premises.eligible(prior) && premises.substance(entry,model.events)===premises.substance(prior,model.events))entry.basisId=premises.basis(prior);
      if(kind==='handoff')entry.progress=model.model.progress;
      entry.baseline=evidence.scan(entry,model.model.sources).map(h=>h.signature);
    }
    if(entry.basisId)entry.followups=[];
    else if(premises.eligible(prior))
      entry.followups=corrections.find(prior,model.events,threads,model.docs,model.model.sources,undefined,model.registry);
    const dir=await directory(root,['.penn','understanding'],true);
    await publish(dir,entry.parent+'.json',entry);
    return entry;
  });
}
async function linked(root,candidate) {
  const {events}=await journal(root);
  return events.findLast(e=>e.operation==='premises' && e.key===candidate)?.status==='linked';
}
module.exports={understanding,change,linked};
