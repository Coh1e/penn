'use strict';
const {hash,terms}=require('./evidence.cjs');
const basis=e=>e?.basisId??e?.id;
const eligible=e=>e && !e.operation && !e.withdrawn && !['question','handoff'].includes(e.kind);

// A reading plan and a premise have different lifetimes.
function substance(e,events) {
  const ref=id=>basis(events.find(v=>v.id===id))??id;
  return hash([e.generation,e.kind,e.scope,e.claim,e.passages,e.authors,
    e.uses.map(u=>ref(u.id)),e.relations?.map(r=>[r.mode,ref(r.revision)])??[],
    e.tracks??[],e.observations??[]]);
}
function prepare(events,threads) {
  const patches=new Map(),aliases=new Map(),rows=new Map();
  for(const e of events) {
    if(e.operation==='premises')patches.set(e.key,e);
    if(eligible(e))aliases.set(e.id,basis(e));
  }
  for(const t of threads)for(const m of t.messages)if(m.kind==='candidate') {
    const patch=patches.get(m.id),state=t.reviews[m.id];
    const topics=patch?.topics??m.topics??[];
    const status=patch?.status??(topics.length?'linked':'unchecked');
    rows.set(m.id,{messageIndex:t.messages.indexOf(m),candidate:m.id,path:t.path,thread:t.id,wording:state.wording,original:m.body,
      adopted:t.adopted?.candidate===m.id,status,topics,originalTopics:m.topics??[],
      reason:patch?.reason,at:patch?.at,review:state.audit?.status,revision:patch?.id});
  }
  // Shared vocabulary is a reading hint only, never an implicit citation.
  const vocabulary=events.filter(e=>eligible(e)&&!e.basisId).map(e=>[e,terms(e)]);
  for(const row of rows.values()) {
    row.possible=[];
    if(!['unchecked','uncertain'].includes(row.status))continue;
    const text=(row.wording+' '+row.original).toLowerCase();
    for(const [e,words] of vocabulary) {
      const hits=words.filter(w=>text.includes(w));
      if(hits.length)row.possible.push({topic:e.topic,id:e.id,claim:e.claim,terms:hits.slice(0,8)});
    }
  }
  return {patches,aliases,rows};
}
function amend(entry,params,model) {
  const row=model.registry.rows.get(entry.key);
  if(!row || !['linked','none','uncertain'].includes(entry.status))throw Error('请核对候选和分类');
  if(entry.status==='uncertain'&&row.topics.length>1)throw Error('多项依据请用 premise 逐项标记存疑，保留其他依据');
  const topics=[];
  while(params.length) {
    const [flag,topic,id,reason]=params.splice(0,4);
    const e=model.events.find(x=>x.id===id);
    if(entry.status!=='linked'||flag!=='--topic'||!eligible(e)||e.topic!==topic||
       !reason?.trim()||topics.some(x=>x.topic===topic))throw Error('请列出完整且不重复的历史判断版本和引用理由');
    topics.push({topic,id,reason,claim:e.claim,scope:e.scope,kind:e.kind});
  }
  if(entry.status==='linked'&&!topics.length)throw Error('请列出全部判断依据');
  entry.topics=topics;
  entry.before={topics:row.topics,status:row.status};
  const prev=model.registry.patches.get(entry.key);
  if(prev && prev.status===entry.status && prev.reason===entry.reason && hash(prev.topics)===hash(topics))return prev;
}
function coverage(registry,queue,files,threads) {
  const rows=[...registry.rows.values()],counts={unchecked:0,linked:0,none:0,uncertain:0};
  const index=new Map(rows.map(r=>[r.candidate,{...r,open:[],closed:[]}]));
  for(const type of ['open','closed'])for(const j of queue[type])
    index.get(j.candidate)?.[type].push({key:j.key,status:j.status,topic:j.topic,preview:j.preview});
  const candidates=[...index.values()];
  for(const r of candidates)counts[r.status]++;
  return {total:rows.length,counts,candidates,
    unchecked:candidates.filter(r=>['unchecked','uncertain'].includes(r.status)).map(r=>r.candidate),
    unfinished:candidates.filter(r=>r.open.length).map(r=>r.candidate),
    unfinishedItems:queue.open.length,closedItems:queue.closed.length,
    downstream:files.flatMap(f=>f.reading?.dependencyChanges??[]),repairs:threads.flatMap(t=>t.repairs?.map(i=>i.openedBy)??[]),
    reading:files.filter(f=>f.reading && f.reading.status!=='checked').map(f=>({path:f.path,status:f.reading.status,line:f.reading.last?.line}))};
}
module.exports={basis,eligible,substance,prepare,amend,coverage};
