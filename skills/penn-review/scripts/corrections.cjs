'use strict';
const {basis,eligible}=require('./premises.cjs');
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

function find(root,events,threads,docs,sources,until,registry) {
  const canonical=id=>registry?.aliases.get(id)??id;
  const via=new Map([[basis(root),[basis(root)]]]);
  for(const e of events) {
    if(e.basisId)continue;
    const parent=e.uses?.find(u=>via.has(canonical(u.id)));
    if(parent)via.set(e.id,[...via.get(canonical(parent.id)),e.id]);
  }
  const nodes=events.filter(e=>eligible(e)&&via.has(e.id)),results=[];
  const texts=new Map(sources.map(s=>[s.id,s.original]));
  for(const t of threads)for(const m of t.messages) {
    if(m.kind!=='candidate'||(until && m.at>until))continue;
    const state=t.reviews[m.id],routes=[];
    for(const node of nodes) {
      const chain=via.get(node.id);
      if((registry?.rows.get(m.id)?.topics??m.topics)?.some(r=>canonical(r.id)===node.id))routes.push({kind:'topic',chain});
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
    if(routes.length)results.push({key:hash([basis(root),m.id]),topic:root.topic,revision:basis(root),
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
  // Reconcile explicit links against historical revisions. Keep independent
  // material/author routes even when a mistaken interpretation link is removed.
  const superseded=[];
  if(model.registry.patches.size) {
    const departed=events.filter(e=>eligible(e)&&!e.basisId&&basis(latest.get(e.topic))!==e.id);
    for(const root of departed) {
      const changed=events.find(e=>e.topic===root.topic && e.previous &&
        basis(events.find(x=>x.id===e.previous))===root.id && !e.basisId);
      if(!changed)continue;
      const via=new Map([[root.id,[root.id]]]);
      for(const e of events)if(!e.basisId)for(const u of e.uses??[]) {
        const path=via.get(model.registry.aliases.get(u.id)??u.id);
        if(path){via.set(e.id,[...path,e.id]);break;}
      }
      for(const patch of events.slice(events.indexOf(changed)+1)) {
        if(patch.operation!=='premises')continue;
        const candidate=patch.key;
        const row=model.registry.rows.get(candidate);
        if(!row)continue;
        const key=hash([root.id,candidate]),old=jobs.get(key);
        const routes=(old?.routes??[]).filter(r=>r.kind!=='topic');
        for(const ref of patch.topics) {
          const chain=via.get(model.registry.aliases.get(ref.id)??ref.id);
          if(chain)routes.push({kind:'topic',chain});
        }
        if(!routes.length) {
          if(old)superseded.push({...old,reason:patch.reason,previous:records.get(key)});
          jobs.delete(key);
        } else if(!old || hash(routes.map(r=>hash(r)).sort())!==hash(old.routes.map(r=>hash(r)).sort())) {
          jobs.set(key,{key,topic:root.topic,revision:root.id,claim:root.claim,thread:row.thread,
            candidate,routes,since:patch.at,amended:true});
        }
      }
    }
  }
  // Before the premise is corrected, preview the same routes that will be
  // committed alongside its replacement. A read never writes to the vault.
  for(const item of items)if(eligible(item)&&item.status==='recheck')
    for(const job of find(item,events,threads,docs,model.sources,undefined,model.registry))
      if(!jobs.has(job.key) && ![...jobs.values()].some(other=>!other.preview &&
        other.candidate===job.candidate && other.routes.some(r=>r.chain.includes(item.id))))
        jobs.set(job.key,{...job,preview:true});
  const open=[],closed=[];
  for(const job of jobs.values()) {
    const t=byThread.get(job.thread),state=t?.reviews?.[job.candidate],now=latest.get(job.topic);
    const last=records.get(job.key),adopted=t?.adopted?.candidate===job.candidate;
    const repairs=t?.repairs?.filter(i=>i.candidate===job.candidate||i.currentCandidate===job.candidate)??[];
    const verified=t?.verifiedRepairs?.filter(i=>i.candidate===job.candidate||i.currentCandidate===job.candidate)??[];
    const current=events.find(e=>e.id===basis(now));
    const since=current?.at>job.since?current.at:job.since;
    const fresh=!!since && !!state?.audit && state.audit.at>=since;
    const signatureFor=id=>hash([generation,id,state?.token,state?.audit?.status,fresh,
      adopted?t.adopted.id:null,repairs.map(i=>i.openedBy),verified.map(i=>i.openedBy)]);
    const relevanceFor=id=>hash([generation,id,state?.token,job.routes]);
    const signature=signatureFor(basis(now)),relevance=relevanceFor(basis(now));
    // A 0.18 review saved after a plan edit used its literal revision ID.
    // Match only aliases of this premise, with identical evidence and freshness.
    const matches=id=>['unrelated','revise'].includes(last?.status)?last.relevance===relevanceFor(id):last?.signature===signatureFor(id);
    const same=matches(basis(now)) || !!last && events.some(e=>e.basisId===basis(now) && matches(e.id));
    const status=same?last.status:'pending';
    const next=job.preview?'核实旧判断':state?.materialWarnings?.length?'核对文稿引用和语境':state?.missing?.length?'核对作者上游决定':!fresh||state.audit.status==='pending'?'复核受影响候选':
      repairs.length?'核对已采纳正文':status==='revise'?'跟进待改事项':'登记纠错处理结论';
    const info={...job,next,path:t?.path,wording:state?.wording,adopted,missing:!state,
      correction:now?.claim??now?.reason,signature,relevance,status,audit:state?.audit?.status,fresh,since,
      repairs:repairs.map(i=>i.openedBy),verified:verified.map(i=>i.openedBy),proofUpdated:verified.length>0 && verified.every(i=>i.history.some(h=>h.id===i.proof && h.at>=since)),
      previous:last && {status:last.status,at:last.at,reason:last.reason},reopened:!!last&&!same};
    (['valid','invalid','repaired','unrelated'].includes(status)?closed:open).push(info);
    model.index.set('correction/'+job.key,{kind:'correction',id:job.key,status,signature:status==='unrelated'?relevance:signature,reason:last?.reason});
  }
  return {open,closed,superseded:superseded.filter(j=>!jobs.has(j.key))};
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
