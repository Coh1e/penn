'use strict';

// Derived views only. Neither a row nor a caption is a restore target on
// its own. Its id always refers to the original, atomic vault snapshot.
const fs=require('node:fs/promises');
const path=require('node:path');
const caches=new WeakMap();
const serial=s=>typeof s==='string' && /^\d{12}$/.test(s) && Number(s)>0;
const validPath=s=>typeof s==='string' && /\.md$/i.test(s) &&
  s.split('/').every(p=>p && !p.startsWith('.') && !/[\\:\x00-\x1f]/.test(p));

async function fileDirectory(root,create=false) {
  if(!path.isAbsolute(root))throw Error('请使用库根目录的绝对路径。');
  let dir=root;
  for(const part of ['','.penn','history','files']) {
    dir=path.join(dir,part);
    if(create && part==='files')await fs.mkdir(dir).catch(e=>{if(e.code!=='EEXIST')throw e;});
    const st=await fs.lstat(dir);
    if(!st.isDirectory()||st.isSymbolicLink())throw Error('请使用库内的真实历史目录。');
  }
  return dir;
}

async function readRecord(filename) {
  const st=await fs.lstat(filename);
  if(!st.isFile()||st.isSymbolicLink())throw Error('历史记录必须是普通文件。');
  return JSON.parse(await fs.readFile(filename,'utf8'));
}

// Captions are immutable sidecars. Discover late arrivals even when the
// recorder has already seen the last reply and no new snapshot was needed.
async function fileRecords(root,entries,strict=false,known=new Map()) {
  const result=[];
  let dir;
  try { dir=await fileDirectory(root); }
  catch(e) { if(e.code==='ENOENT'||!strict)return result; throw e; }
  let restoredThrough,offset=0;
  for(const name of (await fs.readdir(dir)).sort()) {
    if(!/^\d{12}\.json$/.test(name))continue;
    const id=name.slice(0,-5);
    if(!strict && id>entries.at(-1)?.id)continue;
    while(offset<entries.length && entries[offset].id<=id) {
      const entry=entries[offset++];
      if(entry.restoredFrom)restoredThrough=entry.id;
    }
    try {
      const record=known.get(id)??await readRecord(path.join(dir,name));
      const {schema,from,aiFrom,point,to,path:file,title,summary,replies,at}=record;
      if(schema!==1||!validPath(file)||to!==id||![from,aiFrom,point,to].every(serial)||
          from>aiFrom||aiFrom>=point||point>to||entries[Number(to)-1]?.id!==to||
          (restoredThrough && restoredThrough>from)||
          typeof title!=='string'||!title.trim()||/[\r\n]/.test(title)||
          typeof summary!=='string'||!summary.trim()||!Number.isFinite(Date.parse(at))||
          !Array.isArray(replies)||!replies.length||!replies.every(r=>typeof r==='string'&&r)||
          new Set(replies).size!==replies.length)throw Error('无效的篇目摘要');
      known.set(id,record);
      result.push(record);
    } catch(e) {
      if(strict)throw Error('请核对篇目摘要 '+name+'，'+e.message);
    }
  }
  return result;
}

const row=(entry,file,base,kind)=>({
  id:entry.id,path:file,base:base??null,at:entry.at,kind,reason:entry.reason,
  source:entry.restoredFrom?'restore':'unknown',
  ...(entry.restoredFrom?{restoredFrom:entry.restoredFrom}:{}),
  threads:0,ai:0,candidates:0,questions:0,answers:0,authors:0,actions:0,
});

function discussions(previous,next,get,{seen,receipts}) {
  const key=t=>JSON.stringify([t.workRoot,t.id]);
  const old=new Map(previous.map(t=>[key(t),t]));
  // A work may be renamed, removed, then returned. Its old message IDs
  // still belong to their first appearance, including the original title.
  for(const t of next) {
    const prior=old.get(key(t));
    old.delete(key(t));
    if(prior && JSON.stringify(prior)===JSON.stringify(t))continue;
    if(prior && prior.path!==t.path)get(prior.path).threads++;
    const item=get(t.path);
    item.threads++;
    if(item.restoredFrom)continue;
    for(const m of t.messages) {
      if(seen.has(m.id))continue;
      seen.add(m.id);
      if(m.role==='author')item.authors++;
      if(m.role!=='ai')continue;
      item.ai++;
      if(m.kind==='candidate')item.candidates++;
      if(m.kind==='question')item.questions++;
      if(m.kind==='answer')item.answers++;
      receipts.set(m.id,{id:item.id,path:t.path});
    }
    for(const a of t.actions??[])if(!seen.has(a.id)) {
      seen.add(a.id);
      item.actions++;
    }
  }
  for(const t of old.values())get(t.path).threads++;
}

function emptyFolders(snap) {
  const empty=new Set(snap.folders);
  for(const p of [...snap.folders,...Object.keys(snap.files)])if(p.includes('/'))empty.delete(p.slice(0,p.lastIndexOf('/')));
  return empty;
}

async function extend(state,history,entry,snap) {
  const {last,previous}=state;
  if(!previous) {
    for(const file of [...Object.keys(snap.files),...snap.folders])last.set(file,entry.id);
    state.rows.push(row(entry,'',null,'baseline'));
  } else {
    const rows=new Map();
    function get(file,kind='discussion') {
      if(!rows.has(file))rows.set(file,row(entry,file,last.get(file),kind));
      return rows.get(file);
    }
    for(const file of new Set([...Object.keys(previous.files),...Object.keys(snap.files)])) {
      const before=Object.hasOwn(previous.files,file)?previous.files[file]:null;
      const after=Object.hasOwn(snap.files,file)?snap.files[file]:null;
      if(before===after)continue;
      const item=get(file,!before?'add':!after?'remove':'edit');
      if(after && entry.edited?.[file]===after)item.edited=true;
    }
    if(previous.threads!==snap.threads) {
      const a=state.threads??await history.threads(previous);
      const b=await history.threads(snap);
      if(!state.threads)for(const t of a) {
        if(!last.has(t.path))last.set(t.path,state.first);
        for(const m of [...t.messages,...(t.actions??[])])state.seen.add(m.id);
      }
      discussions(a,b,get,state);
      state.threads=b;
    }
    const old=new Set(previous.folders),now=new Set(snap.folders);
    if(old.size!==now.size||previous.folders.some(p=>!now.has(p))) {
      for(const file of emptyFolders(previous))if(!now.has(file))get(file,'folder').folderKind='remove';
      for(const file of emptyFolders(snap))if(!old.has(file))get(file,'folder').folderKind='add';
    }
    // An explicit restore may reproduce identical bytes. Keep it reachable.
    if(!rows.size)rows.set('',row(entry,'',previous.id,'baseline'));
    for(const item of rows.values()) {
      if(!entry.restoredFrom) {
        if(item.ai)item.source='ai';
        else if(item.edited || (item.kind==='discussion' && item.authors))item.source='author';
      }
      last.set(item.path,entry.id);
      state.rows.push(item);
    }
  }
  state.previous=snap;
  state.length++;
}

// Keep just the last manifest and discussion set, plus small row metadata.
// Repeated loads, including concurrent panel refreshes, scan only the suffix.
async function filePoints(root,history,entries) {
  if(!entries.length)return [];
  let state=caches.get(history);
  if(!state||state.root!==root) {
    state={root,first:entries[0].id,length:0,rows:[],last:new Map(),seen:new Set(),receipts:new Map(),
      records:new Map(),ready:Promise.resolve()};
    caches.set(history,state);
  }
  const run=state.ready.then(async()=>{
    while(state.length<entries.length) {
      const batch=entries.slice(state.length,state.length+8);
      const snapshots=await Promise.all(batch.map(e=>history.read(e.id)));
      for(const [i,snapshot] of snapshots.entries())await extend(state,history,batch[i],snapshot);
    }
    const captions=new Map();
    for(const rec of await fileRecords(root,entries,false,state.records)) {
      const points=rec.replies.map(id=>state.receipts.get(id));
      if(points.every(p=>p && p.path===rec.path && p.id>rec.aiFrom && p.id<=rec.point) &&
          points.some(p=>p.id===rec.point))captions.set(rec.point+'/'+rec.path,rec);
    }
    const result=[];
    for(const item of state.rows) {
      if(item.id>entries.at(-1).id)break;
      const label=captions.get(item.id+'/'+item.path);
      result.push(label?{...item,title:label.title,summary:label.summary}:{...item});
    }
    return result;
  });
  state.ready=run.then(()=>{},()=>{});
  return run;
}

module.exports={filePoints,fileDirectory,fileRecords,readRecord};
