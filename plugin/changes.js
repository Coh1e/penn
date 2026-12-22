'use strict';

const isText=path=>/\.(md|txt|csv|canvas|json)$/i.test(path);
const line=value=>value.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
const shorten=s=>Array.from(s.trim().replace(/\s+/g,' ')).slice(0,46).join('');
const key=t=>JSON.stringify([t.workRoot,t.id]);
const movedOnly=(a,b)=>a && b && a.path===b.path &&
  a.actions?.findLast(t=>t.kind!=='move')?.id===b.actions?.findLast(t=>t.kind!=='move')?.id &&
  JSON.stringify(a.messages)===JSON.stringify(b.messages);
const read=async(history,hash)=>hash ? line((await history.bytes(hash)).toString('utf8')) : '';

// Both the timeline and restore confirmation use the same directional comparison.
// Group by vault path so a changed paragraph and its discussion count once.
async function compareVault(history,before,after,collect) {
  const changed=new Map(),discussions=new Set(),moved=new Set();
  const put=t=>{
    if(!changed.has(t.path)) changed.set(t.path,new Set());
    changed.get(t.path).add(key(t));
  };
  if(before.threads!==after.threads) {
    const [a,b]=await Promise.all([history.threads(before),history.threads(after)]);
    if(collect)collect(a,b);
    const old=new Map(a.map(t=>[key(t),t]));
    for(const t of b) {
      const prev=old.get(key(t));
      if(!prev || JSON.stringify(prev)!==JSON.stringify(t)) {
        put(t);
        if(movedOnly(prev,t)) moved.add(key(t));
        else discussions.add(key(t));
        if(prev) put(prev);
      }
      old.delete(key(t));
    }
    for(const t of old.values()){put(t);discussions.add(key(t));}
  }
  const items=[];
  const paths=new Set([...Object.keys(before.files),...Object.keys(after.files),...changed.keys()]);
  let unchanged=0;
  for(const path of paths) {
    const from=Object.hasOwn(before.files,path)?before.files[path]:null;
    const to=Object.hasOwn(after.files,path)?after.files[path]:null;
    const threads=changed.get(path)?.size??0;
    if(from===to && !threads) {unchanged++;continue;}
    const kind=from===to?'discussion':!from?'add':!to?'remove':'edit';
    items.push({path,kind,from,to,threads,summary:({discussion:'正文未变 · 讨论更新',add:'新增',remove:'移除',edit:'修改'})[kind],excerpt:''});
  }
  const folders=[];
  const prior=new Set(before.folders),next=new Set(after.folders);
  for(const path of prior) if(!next.has(path)) folders.push({path,kind:'remove'});
  for(const path of next) if(!prior.has(path)) folders.push({path,kind:'add'});
  const scene=landscape(before,after,items);
  scene.totals.threads=discussions.size;
  scene.totals.moved=moved.size;
  return {items,folders,unchanged,...scene};
}

// One point = one whole-vault transition. A path is counted at most once.
// Keep the same folder order while time moves, including untouched areas.
function landscape(before,after,items) {
  const areas=new Map(), changes=new Map(items.map(x=>[x.path,x]));
  const totals={add:0,edit:0,remove:0,discussion:0,threads:0,moved:0};
  for(const item of items)totals[item.kind]++;
  const paths=new Set([...Object.keys(after.files),...Object.keys(before.files),...changes.keys()]);
  for(const path of paths) {
    const root=path.includes('/')?path.split('/')[0]:'根目录';
    if(!areas.has(root))areas.set(root,{name:root,count:0,items:[]});
    const group=areas.get(root);
    if(Object.hasOwn(after.files,path))group.count++;
    const item=changes.get(path);
    if(item)group.items.push(item);
  }
  return {id:after.id,base:before.id,reason:after.reason,total:Object.keys(after.files).length,totals,
    groups:[...areas.values()].sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'))};
}

function previewLine(old,text) {
  if(old===text) return {summary:'换行或编码变化',excerpt:''};
  let start=0,end=0;
  while(start<old.length && start<text.length && old[start]===text[start])start++;
  while(end<old.length-start && end<text.length-start &&
    old[old.length-end-1]===text[text.length-end-1])end++;
  const removed=old.slice(start,old.length-end),added=text.slice(start,text.length-end);
  const src=added.trim()?text:old;
  const at=src.indexOf('\n',start);
  const snippet=src.slice(Math.max(0,src.lastIndexOf('\n',start-1)+1,start-16),at<0?undefined:at);
  const excerpt=shorten(!removed&&added.trim()?added:!added&&removed.trim()?removed:snippet.trim()||added||removed);
  if(!added.trim()&&!removed.trim())return {summary:'调整排版',excerpt};
  const summary=!removed?'新增 '+Array.from(added).length+' 字':!added?'删去 '+Array.from(removed).length+' 字':'改写正文';
  const focus=start+(added.match(/^\s*/)?.[0].length??0);
  const line=text.slice(0,focus).split('\n').length-1;
  if(!removed&&added.trim()) {
    const previous=old.slice(0,start).trimEnd();
    const context=previous.slice(previous.lastIndexOf('\n')+1);
    return {summary,excerpt,line,context:Array.from(context).slice(-36).join('')};
  }
  return {summary,excerpt,line};
}

function newMessages(before,after,middle) {
  // Match the skill's receipt check even if the work folder was renamed.
  const ids=threads=>new Set(threads.flatMap(t=>t.messages.map(m=>m.id)));
  const old=ids(before),prior=middle&&ids(middle);
  const messages=[];
  for(const t of after)for(const [i,m] of t.messages.entries()){
    if(old.has(m.id))continue;
    messages.push({path:t.path,thread:t.id,id:m.id,kind:m.kind,role:m.role,body:m.body,at:m.at,
      adopted:t.adopted?.candidate===m.id && !!m.id,answered:t.messages.slice(i+1).some(v=>v.role==='author'),
      source:!prior?'single':prior.has(m.id)?'prior':'round'});
  }
  return messages.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
}

function makeChanges(history) {
  const cache=new Map();
  async function build(id,session,entries) {
    const next=await history.read(id);
    if(!next.parent)return {items:[],folders:[],messages:[],baseline:true,...landscape(next,next,[])};
    const first=session?.from==='0'?'000000000001':session?.from??next.parent;
    const base=await history.read(first);
    let a=[],b=[];
    const result=await compareVault(history,base,next,(previous,current)=>{a=previous;b=current;});
    const boundary=session?.aiFrom && session.aiFrom!==first?await history.read(session.aiFrom):base;
    const middle=!session?null:boundary===base?a:await history.threads(boundary);
    result.messages=next.restoredFrom?[]:newMessages(a,b,middle);
    const edited=new Map();
    const period=session?entries.slice(Number(first),Number(session.aiFrom??id)):[next];
    for(const entry of period)for(const [path,hash] of Object.entries(entry.edited??{}))edited.set(path,hash);
    for(const item of result.items) {
      const concurrent=session && (boundary.files[item.path]??null)!==item.to;
      item.source=next.restoredFrom?'restore':concurrent?'concurrent':
        item.to && edited.get(item.path)===item.to?'author':'unknown';
    }
    // The sidebar and the full view share a bounded, immutable summary.
    // Even when a large import exceeds the excerpt limit all paths survive.
    const docs=result.items.filter(t=>t.kind!=='discussion'&&isText(t.path)).slice(0,24);
    for(let i=0;i<docs.length;i+=4)await Promise.all(docs.slice(i,i+4).map(async item=>{
      const [old,text]=await Promise.all([read(history,item.from),read(history,item.to)]);
      if(item.kind==='edit'){
        Object.assign(item,previewLine(old,text));
        item.editMode=item.summary.startsWith('新增')?'insert':item.summary.startsWith('删去')?'delete':
          item.summary==='改写正文'?'replace':'format';
        item.prior=item.editMode==='replace'?previewLine(text,old).excerpt:'';
      } else item.excerpt=shorten((text||old).replace(/^#*\s*/,''));
    }));
    if(next.restoredFrom)result.restoredFrom=next.restoredFrom;
    return result;
  }
  return (id,session,entries=[])=>{
    const slot=session?[id,session.from,session.aiFrom].join('/'):id;
    if(!cache.has(slot)){
      if(cache.size>=128) cache.delete(cache.keys().next().value);
      const promise=build(id,session,entries);
      cache.set(slot,promise);
      promise.catch(()=>{if(cache.get(slot)===promise)cache.delete(slot);});
    }
    return cache.get(slot);
  };
}

module.exports={makeChanges,compareVault,previewLine,isText,movedOnly};
