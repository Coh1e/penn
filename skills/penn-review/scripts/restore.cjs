'use strict';

// Only visible content and the canonical records of a Penn discussion may be
// exchanged. Never swap a vault directory, remove an arbitrary tree, or copy a
// merged timeline record verbatim into the live thread directory.
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const {isDeepStrictEqual:equal}=require('node:util');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const stateHash=s=>sha(JSON.stringify({files:s.files,folders:s.folders,threads:s.threads}));
const check=(ok,message)=>{if(!ok)throw Error(message);};
const stale=()=>Object.assign(Error('现稿或讨论已有变化，请重新核对恢复清单。'),{stale:true});
const up=p=>p.slice(0,Math.max(0,p.lastIndexOf('/')));
const join=(rel,name)=>rel ? rel+'/'+name : name;
const full=(dir,rel)=>path.join(dir,...rel.split('/'));

function visible(rel) {
  check(typeof rel==='string' && rel.split('/').every(part=>part && !part.startsWith('.') &&
    !/[\\:\x00-\x1f]/.test(part) && !/[. ]$/.test(part) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(part)),'不可恢复的路径 '+rel);
  return rel;
}
async function stat(file) {
  try {return await fs.lstat(file);}
  catch(e) {if(e.code!=='ENOENT') throw e;}
}
async function directory(file) {
  const st=await fs.lstat(file);
  check(st.isDirectory() && !st.isSymbolicLink(),'恢复路径需要真实目录 '+file);
}
async function regular(file) {
  const st=await fs.lstat(file);
  check(st.isFile() && !st.isSymbolicLink(),'恢复路径需要普通文件 '+file);
  return st;
}
// Check the entire existing chain, including hidden parents not in the snapshot.
async function parents(root,rel) {
  await directory(root);
  let p=root;
  for(const part of rel.split('/').slice(0,-1)) {
    p=path.join(p,part);
    await directory(p);
  }
}
async function writeNew(file,bytes) {
  const f=await fs.open(file,'wx',0o600);
  try {await f.writeFile(bytes);await f.sync();}
  finally {await f.close();}
}
async function readRecord(file) {
  await regular(file);
  return JSON.parse(await fs.readFile(file,'utf8'));
}
async function installExclusive(src,dest) {
  // Publish the staged bytes without replacing a concurrent save. A vault
  // without support for hard links can still use an exclusive copy.
  try {await fs.link(src,dest);}
  catch(e) {
    if(!['EPERM','ENOTSUP','EOPNOTSUPP','EXDEV','ENOSYS'].includes(e.code))throw e;
    await fs.copyFile(src,dest,fs.constants.COPYFILE_EXCL);
  }
}

// Invert the path translation in history.collect. Replaying the original
// message/action chains through openWork.get reconstructs derived fields.
function describe(snap,threads) {
  const files=new Map(),dirs=new Set(),paths=new Set();
  function claim(name) {
    const key=process.platform==='win32' ? name.toLowerCase() : name;
    check(!paths.has(key),'快照路径冲突 '+name);
    paths.add(key);
  }
  function dir(name) {
    if(!dirs.has(name)) {claim(name); dirs.add(name);}
  }
  function add(name,data) {
    claim(name);
    files.set(name,data);
  }
  for(const name of snap.folders)dir(visible(name));
  check(dirs.size===snap.folders.length,'快照目录重复');
  for(const [name,key] of Object.entries(snap.files))add(visible(name),{key});
  for(const t of threads) {
    const {workRoot,id,schema,version,anchor,messages,actions=[]}=t;
    check(schema===1 && uuid.test(id) && messages.length && Array.isArray(actions),'讨论记录无效');
    const prefix=workRoot==='' ? '' : visible(workRoot)+'/';
    function local(name) {
      check(visible(name).startsWith(prefix),'引用不在作品目录内 '+name);
      return visible(name.slice(prefix.length));
    }
    const folder=prefix+'.penn/threads/'+id;
    dir(prefix+'.penn');
    dir(prefix+'.penn/threads');
    dir(folder);
    function record(name,data) {
      const bytes=Buffer.from(JSON.stringify(data,null,2)+'\n');
      add(folder+'/'+name+'.json',{key:sha(bytes),bytes});
    }
    const first=messages[0];
    record('start',{schema,id,path:local(t.path),version,anchor,comment:first});
    let parent=first.id;
    for(const msg of messages.slice(1)) {
      check(uuid.test(parent) && msg.parent===parent,'回复顺序不连续 '+id);
      const message={...msg};
      if(msg.basis)message.basis=msg.basis.map(b=>({...b,path:local(b.path)}));
      if(msg.decisions)message.decisions=msg.decisions.map(d=>({...d,path:local(d.path)}));
      record(parent,{schema,threadId:id,message});
      parent=msg.id;
    }
    parent=null;
    for(const action of actions) {
      check((parent===null||uuid.test(parent)) && action.parent===parent,'动作顺序不连续 '+id);
      record('action-'+(parent??'start'),{schema,threadId:id,action:action.basis ?
        {...action,basis:action.basis.map(b=>({...b,path:local(b.path)}))} : action.decisions ?
        {...action,decisions:action.decisions.map(d=>({...d,path:local(d.path)}))} : action});
      parent=action.id;
    }
  }
  for(const name of [...dirs,...files.keys()])
    check(!up(name) || dirs.has(up(name)),'快照缺少父目录 '+name);
  return {snap,dirs,files};
}
const depth=p=>p.split('/').length;
const shallow=(a,b)=>depth(a)-depth(b) || (a<b?-1:a>b?1:0);

function createRestorer(root,history,openWork) {
  check(path.isAbsolute(root),'需要绝对 Vault 路径');
  root=path.resolve(root);
  const hdir=path.join(root,'.penn','history');
  const journal=path.join(hdir,'restore.json');
  const lock=path.join(hdir,'restore.lock');
  const generation=path.join(hdir,'generation');
  const stage=id=>path.join(hdir,'.restore-'+id);

  async function describeId(id) {
    const s=await history.read(id);
    return describe(s,await history.threads(s));
  }

  async function materialize(id,emptyDir) {
    check(path.isAbsolute(emptyDir),'需要绝对暂存目录');
    const dest=path.resolve(emptyDir);
    await directory(path.dirname(dest));
    if(!await stat(dest))await fs.mkdir(dest);
    await directory(dest);
    check(!(await fs.readdir(dest)).length,'请使用空暂存目录');
    const target=await describeId(id);
    for(const rel of [...target.dirs].sort(shallow)) {
      await parents(dest,rel);
      await fs.mkdir(full(dest,rel));
    }
    for(const [rel,f] of target.files) {
      await parents(dest,rel);
      await writeNew(full(dest,rel),f.bytes??await history.bytes(f.key));
    }
    check(await history.matches(target.snap,dest),'暂存目录核对失败，未写入现稿。');
    return target.snap;
  }

  // Snapshot order is part of the original on-disk identity. Always use
  // immutable entry IDs and fingerprints in the journal, never raw user paths.
  function changes(base,target) {
    const diff=(a,b)=>[...a.files.keys()].filter(k=>a.files.get(k).key!==b.files.get(k)?.key);
    const extra=(a,b)=>[...a.dirs].filter(k=>!b.dirs.has(k)).sort(shallow);
    return {base,target,remove:diff(base,target),add:diff(target,base),
      removeDirs:extra(base,target).reverse(),addDirs:extra(target,base)};
  }
  async function inspect(rel) {
    const requested=full(root,rel);
    let name=root;
    for(const part of rel.split('/')) {
      name=path.join(name,part);
      const st=await stat(name);
      if(!st)return;
      check(!st.isSymbolicLink(),'恢复不能穿过链接 '+rel);
      if(name===requested)return st;
      if(!st.isDirectory())return;
    }
  }
  async function fileEquals(file,expected) {
    await regular(file);
    const bytes=await fs.readFile(file);
    return sha(bytes)===expected.key ||
      (expected.bytes && equal(JSON.parse(bytes),JSON.parse(expected.bytes)));
  }
  async function assertFile(file,expected) {
    if(!await fileEquals(file,expected))throw stale();
  }
  // If an untracked child blocks a visible directory removal, fail before
  // changing anything. A parent .penn directory is never recursively removed.
  function preserve(rel,after) {
    if(rel==='.penn')return true;
    const match=rel.match(/^(?:(.*)\/)?\.penn(?:\/threads)?$/);
    return match && (!match[1] || after.dirs.has(match[1]));
  }
  async function preflight(plan) {
    const {base,target,removeDirs,add,addDirs}=plan;
    if(await stat(generation)) {
      await regular(generation);
      check(uuid.test((await fs.readFile(generation,'utf8')).trim()),'恢复记录标识无效。');
    }
    for(const rel of removeDirs) {
      if(preserve(rel,target))continue;
      const st=await inspect(rel);
      check(st?.isDirectory(),'目录已发生变化 '+rel);
      for(const name of await fs.readdir(full(root,rel))) {
        const child=join(rel,name);
        check(base.files.has(child)||base.dirs.has(child),'请先核对目录中未留稿的内容 '+child);
      }
    }
    for(const rel of [...addDirs,...add]) {
      const st=await inspect(rel);
      if(!st||base.files.has(rel)||base.dirs.has(rel))continue;
      check(preserve(rel,base)&&st.isDirectory(),'路径已被未留稿的内容占用 '+rel);
    }
    const seen=new Set(),added=new Set(add);
    let bytes=0;
    for(const state of [target,base]) {
      for(const [name,f] of state.files) {
        const staged=state===target;
        if(staged||!seen.has(f.key)) {
          const content=f.bytes??await history.bytes(f.key);
          if(staged)bytes+=Math.max(4096,content.length)*(added.has(name)?2:1);
          seen.add(f.key);
        }
      }
    }
    if(fs.statfs) {
      const disk=await fs.statfs(hdir);
      check(disk.bavail*disk.bsize>=bytes+1024*1024,'可用空间不足，无法暂存和校验整库。');
    }
  }
  async function planFor(ticket) {
    const [base,target]=await Promise.all([describeId(ticket.base),describeId(ticket.target)]);
    check(base.snap.id>=target.snap.id && ticket.baseHash===stateHash(base.snap) &&
      ticket.targetHash===stateHash(target.snap),'恢复清单对应的快照已变化。');
    return changes(base,target);
  }
  async function verifyBase(base) {
    if((await history.list()).at(-1)?.id!==base.snap.id || !await history.matches(base.snap))
      throw stale();
  }
  async function prepare(targetId) {
    const entries=await history.list();
    check(entries.length,'请先保存现稿。');
    check(!await stat(lock)&&!await stat(journal),'上一次全库恢复尚未结束。');
    const [base,target]=await Promise.all([describeId(entries.at(-1).id),describeId(targetId)]);
    check(target.snap.id<=base.snap.id,'已选时间点不在当前历史中。');
    await verifyBase(base);
    await preflight(changes(base,target));
    return {base:base.snap.id,target:target.snap.id,baseHash:stateHash(base.snap),targetHash:stateHash(target.snap)};
  }

  // Publish an already populated lock directory. A crashed holder can be
  // reclaimed without a wall-clock timeout, even for a slow vault.
  function alive(marker) {
    const match=/^(\d+)-(.+)$/.exec(marker);
    check(match && Number(match[1])>0 && uuid.test(match[2]),'无法确认时光机写入进度 '+marker);
    const pid=Number(match[1]);
    if(pid===process.pid)return true;
    try {process.kill(pid,0);return true;}
    catch(e) {return e.code!=='ESRCH';}
  }
  async function clearOrphans(dir,exclusive) {
    const st=await stat(dir);
    if(!st)return;
    await directory(dir);
    const names=await fs.readdir(dir);
    for(const name of names) {
      check(!alive(name),'有其他窗口正在写入，请稍后再试。');
      await regular(path.join(dir,name));
      if(exclusive&&!await stat(journal)) {
        // A crash before the durable intent (or after its removal) can leave
        // a completed or partial staging tree, but never live work to undo.
        const id=name.slice(name.indexOf('-')+1);
        if(await stat(stage(id))) {
          await directory(stage(id));
          const marker=path.join(stage(id),'owner');
          if(await stat(marker)) {
            await regular(marker);
            if(await fs.readFile(marker,'utf8')===id)await clean(id);
          }
        }
      }
      await fs.unlink(path.join(dir,name));
    }
    if(exclusive)await fs.rmdir(dir);
  }
  async function locked(fn) {
    await parents(root,'.penn/history/restore.lock');
    await clearOrphans(lock,true);
    const id=randomUUID(),owner=process.pid+'-'+id;
    const claim=path.join(hdir,'.claim-'+id);
    await fs.mkdir(claim);
    try {
      await writeNew(path.join(claim,owner),'');
      await fs.rename(claim,lock);
    } catch(e) {
      await fs.unlink(path.join(claim,owner)).catch(()=>{});
      await fs.rmdir(claim).catch(()=>{});
      throw e;
    }
    try {
      await clearOrphans(path.join(hdir,'writers'),false);
      return await fn(id);
    } finally {
      await fs.unlink(path.join(lock,owner));
      await fs.rmdir(lock);
    }
  }

  async function clean(id) {
    check(uuid.test(id),'恢复事务标识无效');
    await parents(root,'.penn/history/restore.lock');
    const dir=stage(id);
    if(!await stat(dir))return;
    await directory(dir);
    check(path.dirname(dir)===hdir && path.basename(dir)==='.restore-'+id,'暂存目录无效。');
    await fs.rm(dir,{recursive:true,force:true,maxRetries:3});
  }
  // Backup slots are deterministic and independent of the live hierarchy. A
  // change from folder to file (or vice versa) is therefore reversible too.
  const backup=(id,rel)=>path.join(stage(id),'old',sha(rel));
  async function mkdirOne(rel,other) {
    await parents(root,rel);
    const file=full(root,rel);
    if(await stat(file)) {
      check(preserve(rel,other),'目录已改变 '+rel);
      await directory(file);
    } else await fs.mkdir(file);
  }
  async function removeDir(rel,other) {
    await parents(root,rel);
    await directory(full(root,rel));
    // The last thread can disappear before the work itself. Do not leave
    // empty managed shells to block a later removal of that visible folder.
    if(rel==='.penn')return;
    try {await fs.rmdir(full(root,rel));}
    catch(e) {
      if(!preserve(rel,other)||!['ENOTEMPTY','EEXIST'].includes(e.code))throw e;
    }
  }
  async function install(plan,id) {
    for(const rel of plan.remove) {
      await parents(root,rel);
      const file=full(root,rel),saved=backup(id,rel);
      await assertFile(file,plan.base.files.get(rel));
      await fs.rename(file,saved);
      // A non-Penn editor might have written to this path between both calls.
      await assertFile(saved,plan.base.files.get(rel));
    }
    for(const rel of plan.removeDirs)await removeDir(rel,plan.target);
    for(const rel of plan.addDirs)await mkdirOne(rel,plan.base);
    for(const rel of plan.add) {
      await parents(root,rel);
      const file=full(root,rel),src=full(path.join(stage(id),'next'),rel);
      await parents(path.join(stage(id),'next'),rel);
      await assertFile(src,plan.target.files.get(rel));
      await installExclusive(src,file);
    }
    for(const rel of plan.remove)await assertFile(backup(id,rel),plan.base.files.get(rel));
    if(!await history.matches(plan.target.snap))throw stale();
  }

  async function rollback(plan,id) {
    const {base,target}=plan;
    await directory(path.join(stage(id),'old'));
    // Preflight all original backups and affected file paths before replacing
    // anything. Unexpected bytes belong to the writer who introduced them.
    const saved=new Set(),discard=[];
    for(const rel of plan.remove) {
      const slot=backup(id,rel);
      if(await stat(slot)) {
        await assertFile(slot,base.files.get(rel));
        saved.add(rel);
      } else {
        await parents(root,rel);
        await assertFile(full(root,rel),base.files.get(rel));
      }
    }
    for(const rel of plan.add) {
      if(base.files.has(rel)&&!saved.has(rel))continue;
      const st=await inspect(rel);
      if(!st||(st.isDirectory()&&base.dirs.has(rel)))continue;
      // Recovery itself may have been interrupted after restoring this slot.
      if(saved.has(rel) && await fileEquals(full(root,rel),base.files.get(rel)))continue;
      await assertFile(full(root,rel),target.files.get(rel));
      discard.push(rel);
    }
    for(const rel of discard) {
      await parents(root,rel);
      const current=full(root,rel);
      await assertFile(current,target.files.get(rel));
      const moved=path.join(stage(id),'removed-'+sha(rel));
      check(!await stat(moved),'请核对恢复中断时的新文件 '+rel);
      await fs.rename(current,moved);
      await assertFile(moved,target.files.get(rel));
    }
    for(const rel of [...plan.addDirs].reverse()) {
      const st=await inspect(rel);
      if(st?.isDirectory())await removeDir(rel,base);
    }
    for(const rel of [...plan.removeDirs].reverse()) {
      if(!await inspect(rel))await mkdirOne(rel,target);
    }
    for(const rel of saved) {
      await parents(root,rel);
      const current=full(root,rel);
      if(await stat(current))await assertFile(current,base.files.get(rel));
      else {
        const slot=backup(id,rel);
        await assertFile(slot,base.files.get(rel));
        await installExclusive(slot,current);
      }
    }
    check(await history.matches(base.snap),'恢复中断后检测到其他编辑，已保留现场。');
  }

  async function finish(intent) {
    const {id}=intent;
    check(uuid.test(id),'恢复日志无效');
    await directory(stage(id));
    const plan=await planFor(intent);
    const last=(await history.list()).at(-1);
    let result;
    if(last?.id===intent.base) {
      await rollback(plan,id);
      result={status:'rolled-back',id:intent.base};
    } else {
      const entry=await history.read(last?.id);
      check(entry.restoreId===id && entry.parent===intent.base && entry.restoredFrom===intent.target &&
        stateHash(entry)===intent.targetHash && await history.matches(entry),
        '恢复后的状态与记录不符，已保留现场。');
      result={status:'committed',id:entry.id};
    }
    await fs.unlink(journal);
    await clean(id);
    return result;
  }
  const blocked=e=>Object.assign(Error('全库恢复未完成。请保留现场，暂停写入并核对恢复日志。'+e.message),{recoveryRequired:true});
  async function recover() {
    try {
      try {await parents(root,'.penn/history/restore.json');}
      catch(e) {if(e.code==='ENOENT')return null;throw e;}
      if(!await stat(lock)&&!await stat(journal))return null;
      return await locked(async()=>{
        if(!await stat(journal))return null;
        return finish(await readRecord(journal));
      });
    } catch(e) {throw blocked(e);}
  }

  async function apply(ticket) {
    const {base,target,baseHash,targetHash}=ticket;
    return locked(async id=>{
      check(!await stat(journal),'请先处理上一次中断的恢复。');
      const intent={id,base,target,baseHash,targetHash};
      const plan=await planFor(intent);
      await verifyBase(plan.base);
      await preflight(plan);
      const dir=stage(id);
      await fs.mkdir(dir);
      let marked=false;
      try {
        await writeNew(path.join(dir,'owner'),id);
        await fs.mkdir(path.join(dir,'old'));
        await materialize(target,path.join(dir,'next'));
        await verifyBase(plan.base);
        const pending=path.join(dir,'intent');
        await writeNew(pending,JSON.stringify(intent));
        await fs.rename(pending,journal);
        marked=true;
        await install(plan,id);
        if(await stat(generation))await regular(generation);
        await writeNew(path.join(dir,'generation'),id);
        await fs.rename(path.join(dir,'generation'),generation);
        const entry=await history.appendRestore(base,target,id);
        check(await history.matches(entry),'恢复提交期间现稿已变化，请核对。');
        await fs.unlink(journal);
        marked=false;
        return entry;
      } catch(error) {
        if(marked) {
          try {
            const result=await finish(intent);
            if(result.status==='committed')return await history.read(result.id);
          } catch(recoverError) {throw blocked(recoverError);}
        }
        throw error;
      } finally {
        if(!marked)await clean(id);
      }
    });
  }
  return {prepare,apply,recover,materialize};
}

module.exports={createRestorer};
