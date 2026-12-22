'use strict';
const {hash}=require('./evidence.cjs');

// Character overlap gives a lead, not a verdict. Prefer offsets when the
// matching source version is available. Repeated text stays ambiguous.
function overlap(a,b,text) {
  if(!a || !b)return null;
  if(a===b)return 'exact';
  if(a.includes(b)||b.includes(a))return 'contained';
  if(text) {
    const x=text.indexOf(a),y=text.indexOf(b);
    if(x>=0 && y>=0 && x===text.lastIndexOf(a) && y===text.lastIndexOf(b))
      return x<b.length+y && y<a.length+x?'overlap':null;
  }
  for(let i=Math.min(a.length,b.length)-1;i>=2;i--)
    if(a.endsWith(b.slice(0,i))||b.endsWith(a.slice(0,i)))return 'possible';
  return null;
}

function find(root,events,threads,docs,sources,until) {
  const via=new Map([[root.id,[root.id]]]);
  for(const e of events) {
    const parent=e.uses?.find(u=>via.has(u.id));
    if(parent)via.set(e.id,[...via.get(parent.id),e.id]);
  }
  const nodes=events.filter(e=>via.has(e.id)),results=[];
  const texts=new Map(sources.map(s=>[s.id,s.original]));
  for(const t of threads)for(const m of t.messages) {
    if(m.kind!=='candidate'||(until && m.at>until))continue;
    const state=t.reviews[m.id],routes=[];
    for(const node of nodes) {
      const chain=via.get(node.id);
      if(m.topics?.some(r=>r.id===node.id))routes.push({kind:'topic',chain});
      if(node.tracks?.some(r=>['choice','candidate'].includes(r.kind)&&r.id===m.id))
        routes.push({kind:'tracked',chain});
      for(const d of [...state.links,...(m.decisions??[]).filter(d=>!state.links.some(l=>l.message===d.message && l.part===d.part))])for(const a of node.authors) {
        if(a.thread!==d.thread||a.message!==d.message)continue;
        if(a.part && d.part && !overlap(a.part,d.part,a.quote))continue;
        routes.push({kind:'author',chain,message:d.message,part:d.part??a.part});
      }
      for(const p of node.passages) {
        const row=docs.get(p.documentId);
        for(const b of [...state.materials,...m.basis.filter(b=>!state.materials.some(x=>x.path===b.path && x.quote===b.quote))]) {
          if(row?.path!==b.path && !(p.path===b.path && p.version===b.version))continue;
          const match=overlap(p.quote,b.quote,texts.get(p.documentId));
          if(match)routes.push({kind:'material',match,chain,path:b.path,excerpt:p.quote,cited:b.quote});
        }
      }
    }
    if(routes.length)results.push({key:hash([root.id,m.id]),topic:root.topic,revision:root.id,
      claim:root.claim,thread:t.id,candidate:m.id,routes});
  }
  return results;
}

function build(events,latest,items,threads,docs,model,generation) {
  const jobs=new Map(),records=new Map(),byThread=new Map(threads.map(t=>[t.id,t]));
  for(const event of events) {
    if(event.operation==='correction')records.set(event.key,event);
    let batch=event.followups;
    if(!batch && event.previous) {
      const prior=events.find(e=>e.id===event.previous);
      if(prior && !prior.withdrawn && !['question','handoff'].includes(prior.kind))
        batch=find(prior,events.slice(0,events.indexOf(event)),threads,docs,model.sources,event.at);
    }
    for(const job of batch??[])jobs.set(job.key,{...job,since:event.at,legacy:!event.followups});
  }
  // Before the premise is corrected, preview the same routes that will be
  // committed alongside its replacement. A read never writes to the vault.
  for(const item of items)if(item.status==='recheck')
    for(const job of find(item,events,threads,docs,model.sources))
      if(!jobs.has(job.key) && ![...jobs.values()].some(other=>!other.preview &&
        other.candidate===job.candidate && other.routes.some(r=>r.chain.includes(item.id))))
        jobs.set(job.key,{...job,preview:true});
  const open=[],closed=[];
  for(const job of jobs.values()) {
    const t=byThread.get(job.thread),state=t?.reviews?.[job.candidate],now=latest.get(job.topic);
    const last=records.get(job.key),adopted=t?.adopted?.candidate===job.candidate;
    const repairs=t?.repairs?.filter(i=>i.candidate===job.candidate||i.currentCandidate===job.candidate)??[];
    const verified=t?.verifiedRepairs?.filter(i=>i.candidate===job.candidate||i.currentCandidate===job.candidate)??[];
    const signature=hash([generation,now?.id,state?.token,state?.audit?.status,state?.audit?.at>=job.since,
      adopted?t.adopted.id:null,repairs.map(i=>i.openedBy),verified.map(i=>i.openedBy)]);
    const relevance=hash([generation,now?.id,state?.token,job.routes]);
    const same=last?.status==='unrelated'?last.relevance===relevance:last?.signature===signature;
    const status=same?last.status:'pending';
    const info={...job,path:t?.path,wording:state?.wording,adopted,missing:!state,
      correction:now?.claim??now?.reason,signature,relevance,status,audit:state?.audit?.status,fresh:state?.audit?.at>=job.since,
      repairs:repairs.map(i=>i.openedBy),verified:verified.map(i=>i.openedBy),proofUpdated:verified.length>0 && verified.every(i=>i.history.some(h=>h.id===i.proof && h.at>=job.since)),
      previous:last && {status:last.status,at:last.at,reason:last.reason},reopened:!!last&&!same};
    (['valid','invalid','repaired','unrelated'].includes(status)?closed:open).push(info);
    model.index.set('correction/'+job.key,{kind:'correction',id:job.key,status,signature:status==='unrelated'?relevance:signature,reason:last?.reason});
  }
  return {open,closed};
}
function check(job,status) {
  if(!job || job.preview || job.missing)throw Error('请先纠正或撤回原判断，核对候选后再逐项处理');
  if(['pending','revise'].includes(status))return;
  if(status==='unrelated' && job.routes.every(r=>!['topic','tracked'].includes(r.kind)))return;
  if(job.repairs.length)throw Error('已采纳正文仍有待修项，请先核验');
  if(job.fresh && status==='valid' && job.audit==='valid')return;
  if(job.fresh && status==='invalid' && job.audit==='invalid' && !job.adopted)return;
  if(status==='repaired' && (job.proofUpdated || job.verified.length && job.fresh && job.audit==='valid'))return;
  throw Error('须先按当前稿核验候选或解决正文问题，直接依据不可标为无关');
}
module.exports={find,build,check,overlap};
