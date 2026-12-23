'use strict';
const {hash}=require('./evidence.cjs');
const {basis}=require('./premises.cjs');
const ensure=(ok,msg)=>{if(!ok)throw Error(msg);};

// Follow explicit same-thread replacement links, never timestamps alone.
function lineage(rows,row) {
  const ids=[];
  while(row && !ids.includes(row.candidate)) {
    ids.push(row.candidate);
    row=rows.get(row.delivery?.candidate);
  }
  return ids;
}
function references(refs,model,latest,items) {
  return refs.map(({kind,id})=>{
    if(kind==='topic') {
      const item=items.find(i=>i.topic===id);
      return {kind,id,version:basis(latest.get(id)),ready:item?.status==='current'};
    }
    const v=model.index.get(kind+'/'+id);
    return {kind,id,status:v?.status,version:v?.signature??v?.key??v?.proof,
      ready:!!v && (kind==='correction'?['valid','invalid','repaired','unrelated'].includes(v.status):
        v.status==='verified'&&!v.needsRecheck)};
  });
}
function proof(row,refs,generation) {
  const p=row.prose;
  return hash([generation,row.candidate,p.acceptance,p.current,p.lastAuthor,refs]);
}
function verified(row) {
  return row.delivery?.status==='verified'||row.prose.verified;
}
function change(entry,params,ctx) {
  const [reason,draft,...args]=params,rows=new Map(ctx.coverage.candidates.map(r=>[r.candidate,r]));
  const row=rows.get(draft),chain=lineage(rows,row);
  ensure(row,'请指定候选');
  entry.draft=draft;
  if(entry.status==='open') {
    ensure(entry.key==='new','新问题用 new');
    entry.key=entry.id;
    entry.refs=[];
    while(args.length) {
      const flag=args.shift(),id=args.shift(),kind=flag.slice(2);
      ensure(['--correction','--repair','--impact','--topic'].includes(flag)&&id&&
        (kind==='topic'?ctx.latest.has(id):ctx.model.index.has(kind+'/'+id))&&
        !entry.refs.some(r=>r.kind===kind&&r.id===id),'请核对纠错、待修、下游事项或判断标识');
      if(kind==='correction')ensure([...ctx.queue.open,...ctx.queue.closed].some(j=>j.key===id&&!j.preview&&chain.includes(j.candidate)),'纠错须属于本稿或前稿且已登记');
      entry.refs.push({kind,id});
    }
    return;
  }
  const issue=ctx.coverage.issues.find(i=>i.id===entry.key);
  const firstKeep=entry.status==='keep'&&args.length===2&&args[0]==='--author';
  ensure(issue&&['carry','resolve','reopen','defer','manual','keep','partial'].includes(entry.status)&&args.length===(entry.status==='partial'?1:firstKeep?2:0),'请核对问题与操作');
  ensure(issue.drafts.includes(draft)&&row.thread===issue.thread,'须在同一问题的替代稿链上处理');
  entry.signature=hash([draft,entry.status]);
  if(['resolve','manual','keep','partial'].includes(entry.status)) {
    const refs=references(issue.refs,ctx.model,ctx.latest,ctx.items);
    ensure(refs.every(r=>r.ready),'先逐项处理关联纠错、待修、下游影响和判断');
    const p=row.prose;
    if(entry.status==='partial') {
      const [quote]=args;
      ensure(p.canVerifyPart&&quote.trim()&&p.current.includes(quote)&&p.current.indexOf(quote)===p.current.lastIndexOf(quote),'先清查并复核部分采纳的现稿，引用选区内唯一的已修片段');
      ensure(ctx.coverage.openIssues.some(i=>i.id!==issue.id&&i.drafts.includes(draft)),'请保留另一项待修问题');
      entry.passage=quote;
    } else if(firstKeep) {
      ensure(row.firstKeep?.message===args[1]&&args[1],'须引用首稿之后同卡最新的明确保留原文决定，核实原文未改。混合意见须另行确认');
      ensure(row.inspection.status==='checked'&&row.canFinish&&row.review==='invalid','先清查首稿并复核退稿为 invalid');
      entry.author=row.firstKeep;
    } else if(entry.status==='keep')ensure(row.delivery?.status==='kept','首稿用 --author 作者消息，替代稿请先登记 delivery keep');
    else if(entry.status==='manual')ensure(!p.acceptance&&p.reanchored&&p.current!==null,'手改后请作者重新定位，再核对现稿');
    else ensure(verified(row),'先核验已采纳的替代稿');
    ensure(p.current!==null,'请核对当前正文位置');
    entry.text=p.current;
    entry.signature=proof(row,refs,ctx.generation);
  }
}
function reconcile(coverage,model,events,latest,items,generation) {
  const rows=new Map(coverage.candidates.map(r=>[r.candidate,r])),groups=new Map();
  for(const e of events)if(e.operation==='issue'){
    if(!groups.has(e.key))groups.set(e.key,[]);
    groups.get(e.key).push(e);
  }
  coverage.issues=[];
  for(const r of rows.values()) {
    r.lineage=lineage(rows,r);
    r.issueIds=[];
  }
  // Keep the forward history immutable. An explicit decision can take
  // work back to an earlier draft without creating a cycle in lineage.
  for(const source of rows.values()) {
    const d=source.delivery;
    if(!d?.selected || d.selected===source.candidate)continue;
    const target=rows.get(d.selected);
    if(!target||target.thread!==source.thread)continue;
    const skipped=source.lineage.filter(id=>!target.lineage.includes(id));
    target.selectedFrom=[...new Set([...(target.selectedFrom??[]),...skipped])];
    if(!verified(target))continue;
    for(const id of skipped) {
      const skippedRow=rows.get(id),prior=skippedRow.delivery;
      if(!prior||skippedRow.adopted)continue;
      prior.previousStatus=prior.status;
      prior.status='superseded';
      prior.successor=target.candidate;
    }
  }
  for(const [id,history] of groups) {
    const first=history[0],last=history.at(-1),row=rows.get(last.draft);
    const refs=references(first.refs,model,latest,items);
    const closed=['resolve','keep','manual','partial'].includes(last.status);
    const intact=row&&proof(row,refs,generation)===last.signature&&
      (last.status==='partial'?row.prose.canVerifyPart:last.status==='manual'?row.prose.reanchored:last.status==='keep'?
        (last.author?row.firstKeep?.message===last.author.message&&row.firstKeep.quote===last.author.quote&&
          row.review==='invalid'&&row.inspection.status==='checked'&&row.canFinish:row.delivery?.status==='kept'):verified(row));
    const status=closed?(intact?'resolved':'recheck'):last.status;
    const visited=new Set(history.map(e=>e.draft));
    const related=[...rows.values()].filter(r=>r.thread===rows.get(first.draft)?.thread &&
      (r.lineage.some(id=>visited.has(id))||r.selectedFrom?.some(id=>visited.has(id))));
    const drafts=related.map(r=>r.candidate);
    for(const r of related)r.issueIds.push(id);
    coverage.issues.push({id,problem:first.reason,origin:first.draft,thread:row?.thread,path:row?.path,
      draft:last.draft,drafts,author:last.author,firstKeep:row?.firstKeep,passage:last.passage,status,reason:last.reason,refs,verifiedText:history.findLast(h=>h.text!==undefined)?.text,current:row?.prose.current,
      canManual:related.filter(r=>r.prose.reanchored&&!r.prose.acceptance&&r.prose.current!==null&&refs.every(v=>v.ready)).map(r=>r.candidate),
      canResolve:related.filter(r=>verified(r)&&refs.every(v=>v.ready)).map(r=>r.candidate)});
  }
  coverage.openIssues=coverage.issues.filter(i=>i.status!=='resolved');
  // A hand edit can settle a previously adopted draft without a new adoption.
  for(const r of rows.values()) {
    const d=r.delivery;
    if(d?.status!=='recheck'||!r.prose.reanchored||r.prose.acceptance||d.repairs.length||
       r.inspection.status!=='checked'||!r.canFinish||!r.issueIds.length)continue;
    const related=coverage.issues.filter(i=>r.issueIds.includes(i.id));
    if(related.every(i=>i.status==='resolved'&&i.draft===r.candidate&&groups.get(i.id).at(-1).status==='manual'))
      d.status='manual';
  }
  for(const r of rows.values())if(r.delivery) {
    const d=r.delivery;
    d.originalRemaining=d.remaining;
    delete d.remaining;
    d.outstanding=coverage.openIssues.filter(i=>r.issueIds.includes(i.id)).map(i=>i.id);
    const successor=[...rows.values()].find(x=>x!==r&&x.lineage.includes(r.candidate)&&['verified','manual'].includes(x.delivery?.status));
    if(successor&&!r.adopted) {
      d.previousStatus=d.status;d.status='superseded';d.successor=successor.candidate;
    }
  }
}
module.exports={change,reconcile};
