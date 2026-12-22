'use strict';

// No Obsidian or process-global state. The CLI and the plugin inject the same
// openWork reader, so a snapshot never needs live files to replay a discussion.
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash,randomUUID} = require('node:crypto');
const {setTimeout:delay} = require('node:timers/promises');

const sha = bytes=>createHash('sha256').update(bytes).digest('hex');
const hash = /^[a-f0-9]{64}$/;
const number = n=>String(n).padStart(12,'0');
const serial = /^\d{12}$/;
const threadId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const relative = p=>typeof p==='string' && p.split('/').every(s=>s && !s.startsWith('.') && !/[\\:\x00-\x1f]/.test(s));
const json = content=>Buffer.from(JSON.stringify(content));
const join = (dir,name)=>dir ? dir+'/'+name : name;
function check(ok,message='时光机快照损坏') {
  if (!ok) throw new Error(message);
}

async function mapLimit(items,fn,limit=8) {
  const result = [];
  let index = 0;
  await Promise.all(Array.from({length:Math.min(items.length,limit)},async()=>{
    while (index<items.length) {
      const i=index++;
      result[i]=await fn(items[i]);
    }
  }));
  return result;
}
async function directory(dir,create=false) {
  if (create) await fs.mkdir(dir).catch(e=>{ if(e.code!=='EEXIST') throw e; });
  const info=await fs.lstat(dir);
  check(info.isDirectory() && !info.isSymbolicLink(),'请使用真实目录 '+dir);
  return dir;
}
async function load(filename) {
  const info=await fs.lstat(filename);
  check(info.isFile() && !info.isSymbolicLink(),'只读取普通的历史文件');
  return fs.readFile(filename);
}

// Publish the timeline last. A competing rename cannot replace a non-empty
// directory, so only one writer can claim the next ordinal, even on volumes
// without hard links. Objects already have immutable content-derived names.
async function publish(dir,key,data,ordinal=false) {
  const temp=path.join(dir,'.'+randomUUID()+'.pending');
  if(ordinal) await fs.mkdir(temp);
  const filename=ordinal?path.join(temp,'entry.json'):temp;
  try {
    const file=await fs.open(filename,'wx',0o600);
    try { await file.writeFile(data); await file.sync(); }
    finally { await file.close(); }
    await fs.rename(temp,path.join(dir,key));
    return true;
  } catch(e) {
    await fs.unlink(filename).catch(()=>{});
    if(ordinal) await fs.rmdir(temp).catch(()=>{});
    if(['ENOTEMPTY','EEXIST','EPERM','EACCES'].includes(e.code) &&
      await fs.lstat(path.join(dir,key)).catch(()=>null)) return false;
    throw e;
  }
}

async function getObject(dir,key) {
  check(typeof key==='string' && hash.test(key),'历史对象标识无效');
  const content=await load(path.join(dir,key));
  check(sha(content)===key,'历史对象校验失败 '+key);
  return content;
}
async function storeObject(dir,content) {
  const key=sha(content);
  try { await getObject(dir,key); }
  catch(e) {
    if(e.code!=='ENOENT') throw e;
    if(!await publish(dir,key,content)) await getObject(dir,key);
  }
  return key;
}

async function stamp(filename) {
  const st=await fs.lstat(filename,{bigint:true});
  check(st.isFile() && !st.isSymbolicLink(),'文件已变化，请重新留稿');
  return {size:Number(st.size),key:[st.ino,st.size,st.birthtimeNs,st.mtimeNs,st.ctimeNs].join('/')};
}

// Compare two inventories around the reads. Include committed sidecar records,
// even when no Markdown changed. Pending files are never part of a revision.
async function inventory(root,threadsOnly=false,forRestore=false) {
  const folders=[], files=[], groups=[], tracked=[];
  async function discussions(prefix) {
    const base=path.join(root,prefix,'.penn','threads');
    try { await directory(base); }
    catch(e) { if(e.code==='ENOENT') return; throw e; }
    const ids=[];
    for (const entry of await fs.readdir(base,{withFileTypes:true})) {
      if(!threadId.test(entry.name) || !entry.isDirectory() || entry.isSymbolicLink()) continue;
      const dir=path.join(base,entry.name);
      const names=await fs.readdir(dir);
      // Normal snapshots ignore an in-progress write. A restore must leave the
      // whole work tree alone until even a crashed writer's sidecar is checked.
      if(forRestore)check(!names.some(n=>n.endsWith('.pending')),
        '批注有未完成的写入，请先核对 '+entry.name);
      const records=names.filter(n=>{
        if(!n.endsWith('.json')) return false;
        const key=n.slice(0,-5).replace(/^action-/,'');
        return key==='start' || threadId.test(key);
      });
      if (!records.length) continue;
      check(records.includes('start.json'),'批注缺少起始记录 '+entry.name);
      ids.push([entry.name,records.length]);
      for (const file of records) tracked.push(path.join(dir,file));
    }
    if(ids.length) groups.push({prefix,ids:ids.sort()});
  }
  async function walk(prefix) {
    const entries=await fs.readdir(path.join(root,prefix),{withFileTypes:true});
    entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
    for(const entry of entries) {
      const name=entry.name;
      if(entry.isSymbolicLink()) continue;
      if(name==='.penn' && entry.isDirectory()) await discussions(prefix);
      if(name.startsWith('.')) continue;
      const rel=join(prefix,name);
      check(relative(rel),'无法记录此路径 '+rel);
      if(entry.isDirectory()) { folders.push(rel); await walk(rel); }
      else if(entry.isFile() && !threadsOnly) { files.push(rel); tracked.push(path.join(root,rel)); }
    }
  }
  await directory(root);
  await walk('');
  if(threadsOnly) return {groups};
  const stamps=Object.fromEntries(await mapLimit(tracked.sort(),async filename=>[filename,await stamp(filename)]));
  return {files,folders,groups,stamps};
}

function openHistory(root,openWork) {
  check(path.isAbsolute(root),'需要绝对 Vault 路径');
  root=path.resolve(root);
  async function folder(kind,create=false) {
    let dir=await directory(root);
    for(const part of ['.penn','history',kind]) dir=await directory(path.join(dir,part),create);
    return dir;
  }
  async function collect(groups,source=root) {
    const all=[];
    for (const {prefix,ids} of groups) {
      const work=openWork(path.join(source,prefix));
      const threads=await mapLimit(ids,async ([id,count])=>{
        const thread=await work.get(id);
        // A missing link must never turn later replies into a silent truncation.
        // Newer records are allowed here and trigger a rescan after collection.
        check(thread.messages.length+(thread.actions?.length??0)>=count,'批注记录不连续 '+id);
        return thread;
      });
      for (const thread of threads) {
        thread.workRoot=prefix;
        if(prefix) {
          thread.path=join(prefix,thread.path);
          for (const m of [...thread.messages,...thread.actions??[]]) {
            for (const b of [...m.basis??[],...m.decisions??[]]) b.path=join(prefix,b.path);
          }
        }
        all.push(thread);
      }
    }
    return all;
  }
  async function currentThreads() { return collect((await inventory(root,true)).groups); }
  async function bytes(key) { return getObject(await folder('objects'),key); }
  async function threads(snapshot) {
    const data=JSON.parse(await bytes(snapshot.threads));
    check(Array.isArray(data) && data.every(t=>relative(t.path) && threadId.test(t.id) && Array.isArray(t.messages)));
    return data;
  }
  async function header(dir,id) {
    check(typeof id==='string' && serial.test(id) && Number(id)>0,'快照编号无效');
    const slot=await directory(path.join(dir,id));
    const h=JSON.parse(await load(path.join(slot,'entry.json')));
    check(h.schema===1 && h.id===id && hash.test(h.snapshot) && typeof h.reason==='string' &&
      Number.isFinite(Date.parse(h.at)) && h.parent===(Number(id)===1?null:number(Number(id)-1)));
    if(h.restoredFrom!==undefined) check(serial.test(h.restoredFrom) &&
      h.restoredFrom<id && Number(h.restoredFrom)>0 && threadId.test(h.restoreId),'恢复来源无效');
    // Optional editor evidence is never used to reconstruct files. A damaged
    // attribution must not make the underlying version impossible to read.
    if(h.edited && (typeof h.edited!=='object' || Array.isArray(h.edited) ||
        !Object.entries(h.edited).every(([p,k])=>relative(p)&&typeof k==='string'&&hash.test(k))))delete h.edited;
    return h;
  }
  async function index(dir) {
    const ids=(await fs.readdir(dir)).filter(n=>serial.test(n)).sort();
    check(ids.every((id,i)=>id===number(i+1)),'时光机时间线不连续');
    return ids;
  }
  async function list() {
    let dir;
    try { dir=await folder('timeline'); }
    catch(e) { if(e.code==='ENOENT') return []; throw e; }
    return mapLimit(await index(dir),async id=>{
      const {at,reason,restoredFrom,edited}=await header(dir,id);
      return {id,at,reason,...(restoredFrom?{restoredFrom}:{}),...(edited?{edited}:{})};
    });
  }
  async function read(id) {
    const {snapshot,...entry}=await header(await folder('timeline'),id);
    const state=JSON.parse(await getObject(await folder('snapshots'),snapshot));
    check(state.files && typeof state.files==='object' && !Array.isArray(state.files) &&
      Object.entries(state.files).every(([p,k])=>relative(p) && hash.test(k)) &&
      Array.isArray(state.folders) && state.folders.every(relative) && hash.test(state.threads));
    return {...entry,files:state.files,folders:state.folders,threads:state.threads};
  }
  // Avoid reading the same large attachment for each new line of dialogue.
  // Cache only identity metadata. Re-check both ends and retain SHA verification
  // for every historical read, including objects restored from external storage.
  let attachments=new Map();
  async function captureStable(reason,expected,authorPaths) {
    const timeline=await folder('timeline',true);
    const objects=await folder('objects',true);
    const snapshots=await folder('snapshots',true);
    for(let pass=0;pass<5;pass++) {
      if(pass) await delay(25*pass);
      const ids=await index(timeline);
      const last=ids.length?await header(timeline,ids.at(-1)):null;
      let state;
      const next=new Map();
      try {
        const before=await inventory(root);
        const all=await collect(before.groups);
        const files=Object.fromEntries(await mapLimit(before.files,async rel=>{
          const filename=path.join(root,rel);
          const source=before.stamps[filename];
          if(source.size<128*1024 || /\.(md|canvas)$/i.test(rel)) {
            const data=await load(filename);
            if(expected.has(rel)) check(data.toString('utf8').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')===expected.get(rel),
              '文稿刚刚变化，请重新留稿。');
            return [rel,await storeObject(objects,data)];
          }
          const cached=attachments.get(rel);
          if(cached?.source===source.key) {
            const stored=await stamp(path.join(objects,cached.key)).catch(e=>{
              if(e.code!=='ENOENT') throw e;
            });
            if(stored?.key===cached.stored) {
              next.set(rel,cached);
              return [rel,cached.key];
            }
          }
          const key=await storeObject(objects,await load(filename));
          next.set(rel,{source:source.key,key,stored:(await stamp(path.join(objects,key))).key});
          return [rel,key];
        }));
        for(const key of expected.keys()) check(Object.hasOwn(files,key),'文稿已移动，请重新留稿。');
        const union=await storeObject(objects,json(all));
        if (JSON.stringify(before)!==JSON.stringify(await inventory(root))) continue;
        state={files,folders:before.folders,threads:union};
      } catch(e) {
        if(e.code==='ENOENT' && pass<4) continue; // A rename during the scan.
        throw e;
      }
      attachments=next;
      const snapshot=await storeObject(snapshots,json(state));
      if(last?.snapshot===snapshot) {
        if((await index(timeline)).length!==ids.length) continue;
        return read(last.id);
      }
      const at=new Date(Math.max(Date.now(),last?Date.parse(last.at)+1:0)).toISOString();
      const entry={schema:1,id:number(ids.length+1),parent:last?.id??null,at,reason};
      const paths=authorPaths.filter(p=>expected.has(p) && Object.hasOwn(state.files,p));
      if(paths.length)entry.edited=Object.fromEntries(paths.map(p=>[p,state.files[p]]));
      if(await publish(timeline,entry.id,json({...entry,snapshot}),true)) return {...entry,...state};
      // Another process got this ordinal. Read its head and rescan the vault.
    }
    throw new Error('作品仍在变化，请稍后重新留稿');
  }
  let tail=Promise.resolve();
  // A capture started in another renderer must never publish a partly restored
  // vault. Register before scanning, then check the exclusive lock again.
  async function record(reason,expected,authorPaths) {
    const writers=await folder('writers',true);
    const marker=path.join(writers,process.pid+'-'+randomUUID());
    const checkFree=async()=>{
      for(const name of ['restore.lock','restore.json']) {
        const occupied=await fs.lstat(path.join(writers,'..',name)).catch(e=>{
          if(e.code!=='ENOENT')throw e;
        });
        check(!occupied,'全库恢复尚未完成，暂不能留稿。');
      }
    };
    await checkFree();
    await fs.writeFile(marker,'',{flag:'wx'});
    try {
      await checkFree();
      return await captureStable(reason,expected,authorPaths);
    } finally {await fs.unlink(marker);}
  }
  async function capture(reason='留稿',expected=new Map(),authorPaths=[]) {
    check(typeof reason==='string' && reason.trim(),'请说明留稿事件');
    const next=tail.then(()=>record(reason,expected,authorPaths));
    tail=next.catch(()=>{});
    return next;
  }
  // Test the bytes and replay the actual thread records, including all action
  // links. This is read-only and never uses the normal attachment cache.
  async function matches(snapshot,source=root) {
    const before=await inventory(source,false,true);
    if(JSON.stringify(before.folders)!==JSON.stringify(snapshot.folders) ||
      before.files.length!==Object.keys(snapshot.files).length) return false;
    const equal=await mapLimit(before.files,async rel=>
      snapshot.files[rel]===sha(await load(path.join(source,rel))));
    if(equal.includes(false)) return false;
    const all=await collect(before.groups,source);
    return sha(json(all))===snapshot.threads &&
      JSON.stringify(before)===JSON.stringify(await inventory(source,false,true));
  }
  // An explicit restore always gets its own ordinal, even when its content is
  // already the latest. Only the holder of a durable restore intent may call.
  async function appendRestore(base,target,restoreId) {
    const dir=await folder('timeline');
    const journal=JSON.parse(await load(path.join(dir,'..','restore.json')));
    check(journal.id===restoreId && threadId.test(restoreId) &&
      journal.base===base && journal.target===target && target<=base,'恢复计划无效');
    const ids=await index(dir);
    check(ids.at(-1)===base,'恢复前有新的留稿。');
    const last=await header(dir,base);
    const {snapshot}=await header(dir,target);
    check(snapshot===journal.targetHash && last.snapshot===journal.baseHash,'恢复前快照已变化。');
    const at=new Date(Math.max(Date.now(),Date.parse(last.at)+1)).toISOString();
    const id=number(ids.length+1);
    const reason='恢复第 '+Number(target)+' 稿';
    const entry={schema:1,id,parent:base,at,reason,snapshot,restoredFrom:target,restoreId};
    check(await publish(dir,id,json(entry),true),'恢复前有新的留稿。');
    return read(id);
  }
  return {capture,list,read,bytes,threads,currentThreads,matches,appendRestore};
}

module.exports={openHistory};
