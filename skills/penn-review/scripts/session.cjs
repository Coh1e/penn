'use strict';

// A round annotates an existing, contiguous part of the timeline. Nothing
// here rewrites a snapshot or changes which revision follows which.
const fs=require('node:fs/promises');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');

const serial=id=>typeof id==='string' && /^\d{12}$/.test(id) && Number(id)>0;
const start=id=>id==='0' || serial(id);
function check(ok,message) { if(!ok)throw Error(message); }

// A round excludes its reference point. Restoring the vault starts a new
// writing interval even if the restored bytes match an earlier round.
function boundary(entries,previous) {
  const recovery=entries.findLast(entry=>entry.restoredFrom);
  if(recovery && (!previous||recovery.id>previous.to))
    return {from:recovery.id,baseKind:'restore',previous:null};
  if(previous)return {from:previous.to,baseKind:'session',previous};
  return {from:entries[0].id,baseKind:'initial',previous:null};
}

async function directory(root,create=false) {
  check(path.isAbsolute(root),'请使用库根目录的绝对路径。');
  let dir=root;
  for(const part of ['','.penn','history','sessions']) {
    dir=path.join(dir,part);
    if(part && create)await fs.mkdir(dir).catch(e=>{if(e.code!=='EEXIST')throw e;});
    const st=await fs.lstat(dir);
    check(st.isDirectory()&&!st.isSymbolicLink(),'请使用库内的真实历史目录。');
  }
  return dir;
}

// Never consult later rounds when reading a prefix of the timeline. A damaged
// optional summary must not make its original snapshots inaccessible. Writers
// are stricter and refuse to replace or overlap any questionable record.
async function readSessions(dir,entries,strict) {
  const valid=new Map(), index=new Map(entries.map((e,i)=>[e.id,i]));
  let last=0;
  for(const name of (await fs.readdir(dir)).sort()) {
    if(!/^\d{12}\.json$/.test(name))continue;
    const id=name.slice(0,-5);
    if(!strict && !index.has(id))continue;
    const file=path.join(dir,name);
    try {
      const st=await fs.lstat(file);
      check(st.isFile()&&!st.isSymbolicLink(),'不是普通文件');
      const {schema,from,to,summary,at,baseKind,aiFrom,title}=JSON.parse(await fs.readFile(file,'utf8'));
      const a=from==='0'?-1:index.get(from), b=index.get(to);
      check((schema===1||schema===2) && to===id && serial(to) && start(from) && a<b &&
        b-a===Number(to)-Number(from) && Number(from)>=last &&
        typeof summary==='string' && summary.trim() && Number.isFinite(Date.parse(at)) &&
        typeof at==='string' && !entries.slice(a+1,b+1).some(e=>e.restoredFrom),'无效的轮次');
      const record={from,to,summary,at};
      if(schema===2) {
        check(serial(from) && serial(aiFrom) && from<=aiFrom && aiFrom<to &&
          typeof title==='string' && title.trim() && (
            (baseKind==='session' && Number(from)===last) ||
            (baseKind==='restore' && entries[a].restoredFrom) ||
            (baseKind==='initial' && a===0 && !last && !entries[a].restoredFrom)
          ),'无效的轮次范围');
        Object.assign(record,{schema,baseKind,aiFrom,title});
      }
      valid.set(id,record);
      last=Number(to);
    } catch(e) {
      if(strict)throw Error('请核对本轮摘要 '+name+'，'+e.message);
    }
  }
  return valid;
}

async function roundBoundary(root,entries) {
  check(entries.length,'时光机尚无留稿。');
  let dir;
  try { dir=await directory(root); }
  catch(e) { if(e.code!=='ENOENT')throw e; }
  const records=dir?await readSessions(dir,entries,true):new Map();
  return boundary(entries,[...records.values()].at(-1));
}

async function attachSessions(root,entries) {
  let records;
  try { records=await readSessions(await directory(root),entries,false); }
  catch(e) { if(e.code!=='ENOENT')throw e; }
  return entries.map(({session,...entry})=>{
    if(records?.has(entry.id))entry.session=records.get(entry.id);
    return entry;
  });
}

// Serialize claims on a range, not just its last filename: two finish calls
// with overlapping starts could otherwise claim different endpoints.
async function claim(temp) {
  for(let pass=0;pass<40;pass++) {
    try { return await fs.open(temp,'wx',0o600); }
    catch(e) { if(e.code!=='EEXIST')throw e; }
    await delay(50);
  }
  throw Error('另有一轮尚未写完，请稍后重试。若持续出现，请检查 sessions/.finish.pending。');
}

// Legacy clients only know the start of AI processing. For v2 the same
// argument is aiFrom. The writing interval starts at the previous endpoint.
async function finish(root,history,aiFrom,summary,generation,withWriter,options={}) {
  const currentFormat=options.title!==undefined;
  check(currentFormat?serial(aiFrom):start(aiFrom),'请使用完整的起始快照 ID。');
  check(typeof summary==='string'&&summary.trim(),'请简述本轮改动。');
  check(typeof generation==='string'&&generation,'请带上开始时的 generation。');
  if(currentFormat)check(typeof options.title==='string'&&options.title.trim(),'请写本轮标题。');
  const title=options.title?.trim();
  if(options.from!==undefined)
    check(currentFormat && serial(options.from) && options.from<=aiFrom,'请核对上轮结束的快照 ID。');
  summary=summary.trim();
  const dir=await directory(root,true);
  const temp=path.join(dir,'.finish.pending');
  return withWriter(root,async current=>{
    check(generation===current,'全库已恢复，请重新 list 核对 generation。');
    let file=await claim(temp), published=false;
    try {
      const before=await history.list();
      check(aiFrom==='0'||before[Number(aiFrom)-1]?.id===aiFrom,'起始快照不存在，请重新核对时间线。');
      check(!before.slice(Number(aiFrom)).some(e=>e.restoredFrom),'本轮跨越全库恢复，请从恢复后的快照开始。');
      const records=await readSessions(dir,before,true);
      for(const record of records.values()) {
        if((record.aiFrom??record.from)===aiFrom && record.summary===summary && record.title===title &&
           (options.from===undefined||options.from===record.from)) return {schema:1,...record};
        check(Number(record.to)<=Number(aiFrom),'与已完成的轮次重叠，请重新核对时间线。');
      }
      const {from,baseKind}=currentFormat?boundary(before,[...records.values()].at(-1)):{from:aiFrom};
      check(options.from===undefined||options.from===from,'上轮结束点已变化，请重新核对时间线。');
      const reason='AI 完成本轮';
      const snap=await history.capture(reason);
      const prev=before.at(-1)?.id??null;
      check(snap.id===prev || (snap.parent===prev && snap.reason===reason && !snap.restoredFrom),
        '留稿时出现其他变化，请重新核对时间线。');
      check(Number(snap.id)>Number(aiFrom),'本轮没有新增变化。');
      const record={schema:1,from,to:snap.id,summary,at:new Date().toISOString()};
      if(currentFormat) {
        const initial=await history.read(aiFrom);
        const existing=new Set((await history.threads(initial)).flatMap(t=>t.messages.map(m=>m.id)));
        const responses=(await history.threads(snap)).flatMap(t=>t.messages)
          .filter(m=>m.role==='ai'&&!existing.has(m.id)).map(m=>m.id);
        check(responses.length,'本轮尚无新增的 AI 回应。');
        if(options.replies) {
          const ids=new Set(options.replies);
          check(ids.size===responses.length&&responses.every(id=>ids.has(id)),
            '本轮新增的 AI 回应与写回回执不一致，请重新核对。');
        }
        Object.assign(record,{schema:2,aiFrom,baseKind,title});
      }
      await file.writeFile(JSON.stringify(record,null,2)+'\n');
      await file.sync();
      await file.close();
      file=null;
      check(await history.matches(snap) && (await history.list()).at(-1)?.id===snap.id,
        '留稿后作品又有变化，请重新核对时间线。');
      const target=path.join(dir,snap.id+'.json');
      const existing=await fs.lstat(target).catch(e=>{if(e.code!=='ENOENT')throw e;});
      check(!existing,'这份留稿已有摘要，请重新核对时间线。');
      await fs.rename(temp,target);
      published=true;
      return record;
    } finally {
      await file?.close();
      if(!published)await fs.unlink(temp);
    }
  });
}

module.exports={finish,attachSessions,roundBoundary};
