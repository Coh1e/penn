#!/usr/bin/env node
'use strict';

// Install offline. Only the program, its settings and known Obsidian keys
// change. Neither a manuscript nor a record inside an old store is edited.
const fs=require('node:fs/promises');
const {createReadStream}=require('node:fs');
const path=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const {isDeepStrictEqual:equal}=require('node:util');
const {lock,backupRoot,check,stat,safePath,stores}=require('./migration.cjs');
const files=['manifest.json','main.js','styles.css'];
const prefs=['workspace.json','workspace-mobile.json','workspaces.json','hotkeys.json','command-palette.json','community-plugins.json'];
const json=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const parse=b=>JSON.parse(b.toString('utf8').replace(/^\uFEFF/,''));
const sha=b=>createHash('sha256').update(b).digest('hex');
const hash=/^[a-f0-9]{64}$/;
const scale=(rel,child)=>rel?rel+'/'+child:child;
const legacy=p=>p==='.hole' || p.endsWith('/.hole');
const trimRoot=rel=>rel.split('/').slice(0,-1).join('/');
async function directory(file) {
  const s=await stat(file);
  check(s?.isDirectory() && !s.isSymbolicLink(),'需要真实的本地目录 '+file);
  check(path.relative(path.resolve(file),await fs.realpath(file))==='','所选目录不得通过链接访问 '+file);
}
async function digest(file) {
  const h=createHash('sha256');
  for await(const buf of createReadStream(file))h.update(buf);
  return h.digest('hex');
}
async function inventory(file) {
  const records=new Map();
  async function read(name,rel) {
    const s=await fs.lstat(name);
    check(!s.isSymbolicLink() && (s.isDirectory()||s.isFile()),'不能迁移链接或特殊文件 '+name);
    records.set(rel,s.isDirectory()?null:await digest(name));
    if(s.isDirectory())for(const item of (await fs.readdir(name)).sort())await read(path.join(name,item),scale(rel,item));
  }
  if(await stat(file))await read(file,'');
  return records;
}
const fingerprint=tree=>tree.size?sha(JSON.stringify([...tree].sort(([a],[b])=>a<b?-1:a>b?1:0))):null;
const fileTree=b=>new Map([['',sha(b)]]);
function validateData(rel,tree) {
  check(tree.get('')===null,'数据目录异常 '+rel);
  if(tree.size>1)check(tree.get('history')===null||tree.get('threads')===null,'无法确认数据来源，未改动 '+rel);
  for(const [name,sum] of tree) {
    check(!/\.pending$|(?:^|\/)\.writing$|^history\/(?:restore\.lock(?:\/|$)|restore\.json$|writers\/|files\/\.active\.json$)/.test(name),
      '存在未完成的写入或恢复，请先在原版本完成 '+rel+'/'+name);
    const key=name.match(/^history\/(?:objects|snapshots)\/([0-9a-f]{64})$/)?.[1];
    if(key)check(key===sum,'历史内容校验失败 '+rel+'/'+name);
  }
}
const viewIds=new Map(['time-machine','file-history','threads'].map(name=>['hole-'+name,'penn-'+name]));
const command=s=>s.startsWith('hole:')?'penn:'+s.slice(5).replace(/^Hole · 时光机$/,'Penn · 时光机'):s;
function transform(value,config,key='') {
  if(config==='community-plugins.json') {
    check(Array.isArray(value) && value.every(p=>typeof p==='string'),'插件列表格式异常');
    const out=[];
    for(const p of value) {
      if(p==='hole'||p==='penn'){if(!out.includes('penn'))out.push('penn');}
      else out.push(p);
    }
    if(!out.includes('penn'))out.push('penn');
    return out;
  }
  if(Array.isArray(value))return value.map(item=>transform(item,config,key));
  if(typeof value==='string') {
    if(key==='type' && viewIds.has(value))return viewIds.get(value);
    if(['command','commandId','pinned','pinnedCommands'].includes(key))return command(value);
    return value;
  }
  if(!value || typeof value!=='object')return value;
  const out={};
  for(const [old,item] of Object.entries(value)) {
    const name=config==='hotkeys.json' || key==='hiddenItems' ? command(old):old;
    const next=transform(item,config,name);
    check(!Object.hasOwn(out,name)||equal(out[name],next),'配置冲突 '+config+' '+name);
    Object.defineProperty(out,name,{value:next,enumerable:true,configurable:true});
  }
  return out;
}

async function plan(root,plugin) {
  await directory(root);
  check(root!==path.parse(root).root,'请指定库目录');
  check(!await stat(path.join(root,lock)),'存在迁移锁，请等待或在确认中断后执行 recover。');
  await safePath(root,backupRoot);
  await directory(plugin);
  const tasks=[],data=[],config='.obsidian',program=config+'/plugins/penn',oldProgram=config+'/plugins/hole';
  const add=(rel,before,after,write)=>{
    const old=fingerprint(before),next=fingerprint(after);
    if(old!==next)tasks.push({rel,old,next,write});
  };
  const migrate=async(from,to,tree)=>{
    const dest=await safePath(root,to);
    check(!await stat(dest),'新旧数据并存，请先核对，未合并 '+from+' 与 '+to);
    add(to,new Map(),tree,dir=>fs.cp(path.join(root,from),dir,{recursive:true,force:false,errorOnExist:true}));
    add(from,tree,new Map());
  };
  const paths=await stores(root);
  for(const rel of paths) {
    const file=await safePath(root,rel);
    const tree=await inventory(file);
    validateData(rel,tree);
    const dest=legacy(rel)?scale(trimRoot(rel),'.penn'):rel;
    data.push({source:rel,destination:dest,records:[...tree.values()].filter(Boolean).length,
      snapshots:[...tree.keys()].filter(p=>/^history\/timeline\/\d{12}\/entry.json$/.test(p)).length,
      digest:fingerprint(tree)});
    if(dest!==rel)await migrate(rel,dest,tree);
  }
  if(!paths.length)add('.penn',new Map(),new Map([['',null],['threads',null]]),
    dir=>fs.mkdir(path.join(dir,'threads'),{recursive:true}));

  const oldDir=await safePath(root,oldProgram),newDir=await safePath(root,program);
  const old=await inventory(oldDir),before=await inventory(newDir);
  const after=new Map([['',null]]),sources=new Map();
  for(const [tree,dir,id] of [[old,oldDir,'hole'],[before,newDir,'penn']]) {
    if(!tree.size)continue;
    check(tree.get('')===null,'插件目录异常 '+dir);
    if(tree.has('manifest.json'))check(parse(await fs.readFile(path.join(dir,'manifest.json'))).id===id,'插件标识冲突 '+dir);
    for(const [rel,sum] of tree) {
      if(!rel || files.includes(rel))continue;
      check(!after.has(rel)||after.get(rel)===sum,'新旧插件设置冲突 '+rel);
      after.set(rel,sum);
      if(sum)sources.set(rel,path.join(dir,rel));
    }
  }
  if(sources.has('data.json')) {
    const settings=parse(await fs.readFile(sources.get('data.json')));
    check(settings && typeof settings==='object' && !Array.isArray(settings),'无效的旧设置');
  }
  for(const name of files) {
    const file=await safePath(plugin,name);
    check((await stat(file))?.isFile(),'缺少 Penn 插件文件 '+name);
    sources.set(name,file);
    after.set(name,await digest(file));
  }
  const manifest=parse(await fs.readFile(sources.get('manifest.json')));
  check(manifest.id==='penn'&&manifest.version,'请选择 Penn 的插件目录');
  add(program,before,after,async dir=>{
    for(const [rel,sum] of after) {
      const file=path.join(dir,rel);
      if(!sum)await fs.mkdir(file,{recursive:true});
      else await fs.copyFile(sources.get(rel),file,fs.constants.COPYFILE_EXCL);
    }
  });
  if(old.size)add(oldProgram,old,new Map());
  for(const name of prefs) {
    const rel=config+'/'+name,file=await safePath(root,rel);
    const exists=await stat(file);
    if(!exists && name!=='community-plugins.json')continue;
    const buf=exists?await fs.readFile(file):null;
    const value=buf?parse(buf):[];
    const next=transform(value,name);
    if(equal(value,next))continue;
    const content=json(next);
    add(rel,buf?fileTree(buf):new Map(),fileTree(content),f=>fs.writeFile(f,content,{flag:'wx'}));
  }
  return {tasks,data,version:manifest.version};
}

const treeHash=async p=>fingerprint(await inventory(p));
function checkOp(op) {
  const {rel,old,next}=op,parts=rel.split('/');
  const store=['.hole','.penn'].includes(parts.at(-1)) &&
    parts.slice(0,-1).every(p=>p && !p.startsWith('.') && !/[\\:\x00-\x1f]/.test(p));
  const setting=prefs.includes(parts[1]) && parts.length===2;
  const plugin=parts.length===3 && parts[1]==='plugins' && ['penn','hole'].includes(parts[2]);
  check((store||parts[0]==='.obsidian'&&(setting||plugin)) &&
    old!==next && [old,next].every(v=>v===null||typeof v==='string'&&hash.test(v)),'迁移记录异常，请保留现场。');
}
async function move(root,a,b,expected) {
  const src=await safePath(root,a),dst=await safePath(root,b);
  check(!await stat(dst) && await treeHash(src)===expected,'文件有变化，未覆盖 '+a+' → '+b);
  await fs.mkdir(path.dirname(dst),{recursive:true});
  await fs.rename(src,dst);
}
async function archive(root,id) {
  const name=backupRoot+'/'+id;
  const dest=await safePath(root,name);
  check(!await stat(dest),'备份名已被占用');
  await fs.mkdir(path.dirname(dest),{recursive:true});
  await fs.rename(path.join(root,lock),dest);
  return name;
}
async function rollback(root,id,ops) {
  const steps=[];
  for(const op of [...ops].reverse()) {
    checkOp(op);
    const {rel,old,next}=op;
    const backup=lock+'/original/'+rel;
    const saved=await treeHash(await safePath(root,backup));
    const live=await treeHash(await safePath(root,rel));
    if(live===old && saved===null)continue;
    check(saved===old && (live===null||live===next),'迁移期间有其他写入，请保留现场 '+rel);
    if(live!==null)steps.push([rel,lock+'/cancelled/'+rel,next]);
    if(saved)steps.push([backup,rel,old]);
  }
  for(const args of steps)await move(root,...args);
  for(const {rel,old} of ops)check(await treeHash(await safePath(root,rel))===old,'回退校验失败 '+rel);
  return archive(root,id+'-rolled-back');
}
async function recover(root) {
  await directory(root);
  const journal=await safePath(root,lock+'/journal.json');
  const {schema,id,pid,ops}=parse(await fs.readFile(journal));
  check(schema===1 && /^[0-9a-f-]{36}$/.test(id) && Number.isSafeInteger(pid) && pid>0 &&
    Array.isArray(ops) && new Set(ops.map(op=>op.rel)).size===ops.length,'迁移日志无效，请保留现场');
  try {process.kill(pid,0);throw Error('原迁移进程仍在运行，请等待。');}
  catch(e){if(e.code!=='ESRCH')throw e;}
  return {rolledBack:true,backup:await rollback(root,id,ops)};
}
async function apply(root,plugin,afterStep) {
  const {tasks,data,version}=await plan(root,plugin);
  if(!tasks.length)return {changed:false,version,data};
  const id=randomUUID();
  const dir=path.join(root,lock);
  await fs.mkdir(dir);
  const ops=tasks.map(({rel,old,next})=>({rel,old,next}));
  let started=false;
  try {
    const handle=await fs.open(path.join(dir,'journal.json'),'wx',0o600);
    try {
      await handle.writeFile(json({schema:1,id,pid:process.pid,ops}));
      await handle.sync();
    } finally {await handle.close();}
    for(const task of tasks) {
      checkOp(task);
      if(!task.next)continue;
      const file=await safePath(root,lock+'/stage/'+task.rel);
      await fs.mkdir(path.dirname(file),{recursive:true});
      await task.write(file);
      check(await treeHash(file)===task.next,'准备迁移时内容有变化 '+task.rel);
    }
    const checkLive=async(field)=>{
      for(const task of tasks)
        check(await treeHash(await safePath(root,task.rel))===task[field],'迁移时发现内容变化 '+task.rel);
    };
    await checkLive('old');
    started=true;
    for(const task of tasks) {
      const {rel,old,next}=task;
      if(old)await move(root,rel,lock+'/original/'+rel,old);
      if(next)await move(root,lock+'/stage/'+rel,rel,next);
      if(afterStep)await afterStep(rel);
    }
    await checkLive('next');
    for(const {rel,old} of tasks)if(old)
      check(await treeHash(await safePath(root,lock+'/original/'+rel))===old,'备份有变化 '+rel);
    const backup=await archive(root,id);
    return {changed:true,version,data,backup};
  } catch(e) {
    let backup;
    try {backup=started?await rollback(root,id,ops):await archive(root,id+'-cancelled');}
    catch(err){throw Error(e.message+'。无法安全回退，请保留 '+lock+'。'+err.message);}
    throw Error(e.message+'。原内容保留，记录在 '+backup);
  }
}
async function main(args) {
  const [cmd,dir,flag,folder]=args;
  check(['plan','apply','verify','recover'].includes(cmd) && dir &&
    (args.length===2 || (args.length===4 && flag==='--plugin' && folder)),
    '用法 node setup.cjs plan|apply|verify|recover <库根> [--plugin <Penn 插件目录>]');
  const root=path.resolve(dir);
  const plugin=folder?path.resolve(folder):path.resolve(__dirname,'../assets/penn');
  if(cmd==='recover')return recover(root);
  if(cmd==='apply')return apply(root,plugin);
  const {tasks,version,data}=await plan(root,plugin);
  const changes=tasks.map(t=>({path:t.rel,action:!t.next?'archive':!t.old?'install':'replace'}));
  if(cmd==='verify')check(!changes.length,'仍有待迁移或安装的项目 '+changes.map(t=>t.path).join('、'));
  return {version,data,changes,ready:!changes.length};
}
if(require.main===module)main(process.argv.slice(2))
  .then(result=>console.log(JSON.stringify(result,null,2)))
  .catch(e=>{console.error('Penn · 主笔　'+e.message);process.exitCode=1;});
module.exports={main,plan,apply,recover};
