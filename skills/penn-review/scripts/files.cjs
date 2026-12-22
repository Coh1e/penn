'use strict';

// The active file is a short-lived check on CLI writes. It never locks the
// author's editor. Restore invalidates it using the vault's generation.
const path=require('node:path');
const fs=require('node:fs/promises');
const {randomUUID}=require('node:crypto');
const {openWork,historyDir,note,withWriter}=require('./penn.cjs');
const {fileDirectory,fileRecords,readRecord}=require('./points.cjs');
const {attachSessions}=require('./session.cjs');
const check=(value,message)=>{if(!value)throw Error(message);};
const activeName='.active.json';
const stale='全库已恢复，请重新 list 核对 generation。';
const activeError=run=>'请先完成或取消正在处理的篇目 '+run.path+'（'+run.aiFrom+'）。';

async function locked(dir,fn) {
  const marker=path.join(dir,'.writing');
  const handle=await fs.open(marker,'wx',0o600).catch(e=>{
    if(e.code==='EEXIST')throw Error('另一条篇目命令尚未写完，请稍后重试。');
    throw e;
  });
  try { return await fn(); }
  finally { await handle.close(); await fs.unlink(marker); }
}

async function publish(dir,name,record) {
  const temp=path.join(dir,'.'+randomUUID()+'.pending');
  const handle=await fs.open(temp,'wx',0o600);
  try {
    try { await handle.writeFile(JSON.stringify(record,null,2)+'\n'); await handle.sync(); }
    finally { await handle.close(); }
    await fs.rename(temp,path.join(dir,name));
  } catch(e) { await fs.unlink(temp); throw e; }
}

async function active(dir,generation) {
  let run;
  try { run=await readRecord(path.join(dir,activeName)); }
  catch(e) { if(e.code==='ENOENT')return null; throw e; }
  if(run.generation!==generation)return null;
  note(run.path);
  check(/^\d{12}$/.test(run.aiFrom)&&/^\d{12}$/.test(run.from)&&run.from<=run.aiFrom,
    '请核对尚未完成的篇目记录。');
  return run;
}

function write(root,generation,fn) {
  return withWriter(root,async current=>{
    check(generation===current,stale);
    const dir=await fileDirectory(root,true);
    return locked(dir,async()=>fn(dir,await active(dir,generation)));
  });
}

function newAI(before,after) {
  const seen=new Set(before.flatMap(t=>t.messages.map(m=>m.id)));
  return after.flatMap(t=>t.messages.filter(m=>m.role==='ai'&&!seen.has(m.id))
    .map(m=>({path:t.path,thread:t.id,id:m.id,kind:m.kind})));
}

// A previous file's finish must not consume this file's context. Reuse a
// legacy endpoint only if an actual response on this path can be verified.
async function reference(root,history,entries,file) {
  const restored=entries.findLast(e=>e.restoredFrom);
  const start=restored??entries[0];
  const records=await fileRecords(root,entries,true);
  const previous=records.findLast(r=>r.path===file&&r.to>start.id);
  if(previous) {
    const before=await history.threads(await history.read(previous.aiFrom));
    const after=await history.threads(await history.read(previous.point));
    const received=newAI(before,after);
    const ids=new Set(previous.replies);
    check(received.length===ids.size&&received.every(m=>m.path===file&&ids.has(m.id)),
      '上次篇目摘要与快照中的回应不符，请核对记录。');
    return {from:previous.to,baseKind:'file',previous};
  }
  for(const {session} of (await attachSessions(root,entries)).reverse()) {
    if(!session||session.to<=start.id)continue;
    const before=await history.read(session.aiFrom??(session.from==='0'?start.id:session.from));
    const after=await history.read(session.to);
    if(newAI(await history.threads(before),await history.threads(after)).some(m=>m.path===file))
      return {from:session.to,baseKind:'legacy',previous:session};
  }
  return {from:start.id,baseKind:restored?'restore':'initial',previous:null};
}

async function begin(root,history,file,generation,intervalChanges) {
  return write(root,generation,async(dir,run)=>{
    if(run)check(run.path===file,activeError(run));
    await openWork(root).source(file);
    const snapshot=run?await history.read(run.aiFrom):await history.capture('回应前留稿');
    const entries=(await history.list()).slice(0,Number(snapshot.id));
    const ref=await reference(root,history,entries,file);
    const points=entries.slice(Number(ref.from));
    const evidence=await intervalChanges(history,await history.read(ref.from),snapshot,points);
    const scope={generation,path:file,from:ref.from,aiFrom:snapshot.id};
    let replies=[];
    if(run) {
      check(run.from===ref.from,'篇目起点已变化，请核对原记录。');
      replies=newAI(await history.threads(snapshot),await history.currentThreads());
    } else {
      check(await history.matches(snapshot)&&(await history.list()).at(-1)?.id===snapshot.id,
        '读取期间出现其他变化，请重新核对当前篇目。');
      await publish(dir,activeName,scope);
    }
    return {enabled:true,...scope,...ref,resumed:!!run,replies,points,...evidence};
  });
}

async function respondFile(root,work,opts,file) {
  const target=(await work.get(opts.id)).path;
  if(file!==undefined)check(note(file)===target,'批注不属于指定篇目。');
  const hdir=await historyDir(root);
  const send=()=>work.respond(opts);
  if(!hdir)return send();
  const vault=path.dirname(path.dirname(hdir));
  let dir;
  try { dir=await fileDirectory(vault); }
  catch(e) { if(e.code==='ENOENT')return send(); throw e; }
  return withWriter(root,async generation=>locked(dir,async()=>{
    check((opts.generation??'0')===generation,stale);
    const run=await active(dir,generation);
    if(run) {
      const full=path.relative(vault,path.join(root,target)).split(path.sep).join('/');
      check(run.path===full,activeError(run));
    }
    return send();
  }));
}

async function finishFile(root,history,file,aiFrom,summary,options) {
  const {generation,from,title,replies}=options;
  check(title?.trim()&&!/[\r\n]/.test(title)&&summary?.trim()&&from,'请写本篇的单行标题、摘要和起点。');
  const expected=new Set(replies);
  check(expected.size&&expected.size===replies.length&&!expected.has(''),'请提供本篇不重复的 AI 回执。');
  const same=ids=>ids.length===expected.size&&ids.every(id=>expected.has(id));
  return write(root,generation,async(dir,run)=>{
    const entries=await history.list();
    check(!entries.slice(Number(aiFrom)).some(e=>e.restoredFrom),stale);
    const records=await fileRecords(root,entries,true);
    const prior=records.find(r=>r.aiFrom===aiFrom);
    if(prior) {
      check(prior.path===file && prior.from===from && prior.title===title.trim() &&
        prior.summary===summary.trim() && same(prior.replies),'已完成的篇目与这次回执不一致。');
      if(run?.aiFrom===aiFrom)await fs.unlink(path.join(dir,activeName));
      return prior;
    }
    check(run&&run.path===file&&run.aiFrom===aiFrom&&run.from===from,'请先 begin 并核对本篇起点。');
    const initial=await history.read(aiFrom);
    const original=await history.threads(initial);
    const verify=messages=>{
      check(messages.every(m=>m.path===file),'回应中混入了其他篇目。');
      check(same(messages.map(m=>m.id)),'本篇新增的 AI 回应与写回回执不一致。');
    };
    verify(newAI(original,await history.currentThreads()));
    const snap=await history.capture('AI 回应');
    const end=await history.threads(snap);
    verify(newAI(original,end));
    // Obsidian can checkpoint individual replies before the CLI finishes.
    // Attach the caption to the actual last AI row, even if a different
    // document was saved between that reply and this final vault snapshot.
    let point,prev=initial,threads=original;
    for(const entry of (await history.list()).slice(Number(aiFrom),Number(snap.id))) {
      const next=entry.id===snap.id?snap:await history.read(entry.id);
      if(next.threads!==prev.threads) {
        const current=entry.id===snap.id?end:await history.threads(next);
        const added=newAI(threads,current);
        check(added.every(m=>m.path===file&&expected.has(m.id)),'回应期间出现其他 AI 回执。');
        if(added.length)point=next.id;
        threads=current;
      }
      prev=next;
    }
    check(point&&await history.matches(snap)&&(await history.list()).at(-1)?.id===snap.id,
      '篇目收尾时出现其他变化，请重新核对。');
    const record={schema:1,path:file,from,aiFrom,to:snap.id,point,title:title.trim(),
      summary:summary.trim(),replies,at:new Date().toISOString()};
    await publish(dir,snap.id+'.json',record);
    await fs.unlink(path.join(dir,activeName));
    return record;
  });
}

async function cancelFile(root,file,aiFrom,generation) {
  return write(root,generation,async(dir,run)=>{
    check(run?.path===file && run.aiFrom===aiFrom,'请核对待取消的篇目和起点。');
    await fs.unlink(path.join(dir,activeName));
    return {cancelled:true,path:file,aiFrom};
  });
}

async function annotateFile(root,send) {
  const history=await historyDir(root);
  if(!history)return send();
  let dir;
  try { dir=await fileDirectory(path.dirname(path.dirname(history))); }
  catch(e) { if(e.code==='ENOENT')return send(); throw e; }
  return withWriter(root,async generation=>locked(dir,async()=>{
    check(!await active(dir,generation),'请先结束单篇处理，再登记跨讨论复核。');
    return send();
  }));
}

module.exports={begin,annotateFile,respondFile,finishFile,cancelFile};
