'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const os=require('node:os');
const path=require('node:path');
const fs=require('node:fs/promises');
const {execFileSync}=require('node:child_process');
const {main,apply,plan,recover}=require('../skills/penn-setup/scripts/setup.cjs');
const {assertMigrated}=require('../skills/penn-setup/scripts/migration.cjs');
const {openHistory}=require('../skills/penn-review/scripts/history.cjs');
const {openWork}=require('../skills/penn-review/scripts/penn.cjs');

async function fixture(t) {
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'penn-upgrade-'));
  t.after(async()=>{
    assert.equal(path.dirname(tmp),os.tmpdir());
    assert.match(path.basename(tmp),/^penn-upgrade-/);
    await fs.rm(tmp,{recursive:true,force:true});
  });
  const plugin=path.join(tmp,'bundle'),root=path.join(tmp,'作品');
  const write=async(rel,data)=>{
    const file=path.join(root,rel);
    await fs.mkdir(path.dirname(file),{recursive:true});
    await fs.writeFile(file,typeof data==='string'||Buffer.isBuffer(data)?data:JSON.stringify(data));
  };
  const read=async rel=>JSON.parse(await fs.readFile(path.join(root,rel),'utf8'));
  await fs.mkdir(root);
  await fs.mkdir(plugin);
  for(const [f,b] of [['main.js','// Penn'],['styles.css','/* Penn */'],
    ['manifest.json','{"id":"penn","version":"0.8.0"}']])await fs.writeFile(path.join(plugin,f),b);
  return {root,plugin,write,read,tmp};
}
async function old(t) {
  const f=await fixture(t),{write,root}=f;
  await write('小说/Hole.md','书里提到 Hole 和 .hole。');
  const w=openWork(path.join(root,'小说'));
  await w.create({path:'Hole.md',text:'书里提到 Hole 和 .hole。',from:0,to:2,body:'不要替换 Hole 的名字。'});
  const history=openHistory(root,openWork);
  const {id}=await history.capture('Hole 原稿');
  await fs.rename(path.join(root,'小说/.penn'),path.join(root,'小说/.hole'));
  await fs.rename(path.join(root,'.penn'),path.join(root,'.hole'));
  await write('.obsidian/community-plugins.json',['other','hole','other2']);
  await write('.obsidian/plugins/hole/manifest.json',{id:'hole'});
  await write('.obsidian/plugins/hole/data.json',{root:'小说',history:true,note:'Hole'});
  await write('.obsidian/hotkeys.json',{'hole:next':[{key:'A'}],'other:hole':[]});
  await write('.obsidian/workspace.json',{state:{type:'hole-file-history',state:{path:'小说/Hole.md',id}},
    hiddenItems:{'hole:Hole · 时光机':false},title:'Hole'});
  return {...f,history,id};
}

test('旧库和作品子目录一起升级。正文、引文、位置和快照可复核，快捷键和页签定向迁移',async t=>{
  const {root,plugin,read,history,id}=await old(t);
  await assert.rejects(assertMigrated(root),/Hole|旧/);
  const first=await plan(root,plugin);
  assert.equal(first.data.length,2);
  assert.equal((await fs.stat(path.join(root,'.hole'))).isDirectory(),true);
  const {backup}=await apply(root,plugin);
  await assertMigrated(root);
  assert.deepEqual(await read('.obsidian/community-plugins.json'),['other','penn','other2']);
  assert.deepEqual(await read('.obsidian/hotkeys.json'),{'penn:next':[{key:'A'}],'other:hole':[]});
  assert.deepEqual(await read('.obsidian/workspace.json'),{state:{type:'penn-file-history',
    state:{path:'小说/Hole.md',id}},hiddenItems:{'penn:Penn · 时光机':false},title:'Hole'});
  assert.deepEqual(await read('.obsidian/plugins/penn/data.json'),{root:'小说',history:true,note:'Hole'});
  assert.deepEqual(await read(backup+'/original/.obsidian/community-plugins.json'),['other','hole','other2']);
  assert.equal((await fs.stat(path.join(root,backup,'original/小说/.hole/threads'))).isDirectory(),true);
  assert.equal(await history.matches(await history.read(id)),true);
  assert.equal((await history.currentThreads())[0].messages[0].body,'不要替换 Hole 的名字。');
  assert.equal((await apply(root,plugin)).changed,false);
  assert.deepEqual((await fs.readdir(path.join(root,'.penn-backups'))),[path.basename(backup)]);
  assert((await main(['verify',root,'--plugin',plugin])).ready);
});
test('空库安装不主动开启全库历史，重复执行不产生快照',async t=>{
  const {root,plugin,read}=await fixture(t);
  await apply(root,plugin);
  assert.deepEqual(await read('.obsidian/community-plugins.json'),['penn']);
  assert.deepEqual(await fs.readdir(path.join(root,'.penn')),['threads']);
  assert.deepEqual(await fs.readdir(path.join(root,'.obsidian/plugins/penn')),['main.js','manifest.json','styles.css']);
  assert.equal((await apply(root,plugin)).changed,false);
});
for(const [rel,msg] of [
  ['小说/.penn/threads/new.json',/并存/],['.hole/history/restore.json',/未完成/],
  ['.hole/history/writers/100',/未完成/],['小说/.hole/threads/open.pending',/未完成/],
  ['.obsidian/plugins/penn/data.json',/设置冲突/],['.hole/history/objects/'+'0'.repeat(64),/校验失败/]
])test('冲突时不发布任何变更 '+rel,async t=>{
  const {root,plugin,read,write}=await old(t);
  await write(rel,{other:true});
  await assert.rejects(apply(root,plugin),msg);
  assert.deepEqual(await read('.obsidian/community-plugins.json'),['other','hole','other2']);
  await assert.rejects(fs.stat(path.join(root,'.penn')),{code:'ENOENT'});
});
test('不通过目录链接复制或覆盖其他位置的数据',async t=>{
  const {root,plugin,tmp}=await fixture(t);
  const outside=path.join(tmp,'outside');
  await fs.mkdir(outside);
  await fs.symlink(outside,path.join(root,'.hole'),'junction');
  await assert.rejects(apply(root,plugin),/检查/);
  assert.deepEqual(await fs.readdir(outside),[]);
});
test('发布中途失败时撤回已完成项，恢复原配置和两层数据目录',async t=>{
  const {root,plugin,read}=await old(t);
  const before=await plan(root,plugin);
  await assert.rejects(apply(root,plugin,rel=>{if(rel.endsWith('hotkeys.json'))throw Error('injected');}),/injected/);
  assert.deepEqual((await plan(root,plugin)).data,before.data);
  assert.deepEqual(await read('.obsidian/plugins/hole/data.json'),{root:'小说',history:true,note:'Hole'});
  await assert.rejects(fs.stat(path.join(root,'.penn')),{code:'ENOENT'});
});
test('进程中断后插件拒绝新写入，recover 可回退再迁移',async t=>{
  const {root,plugin,history,id}=await old(t);
  const code="const {apply}=require(process.argv[1]);apply(process.argv[2],process.argv[3],rel=>{if(rel==='.hole')process.exit(68)});";
  assert.throws(()=>execFileSync(process.execPath,['-e',code,require.resolve('../skills/penn-setup/scripts/setup.cjs'),root,plugin]),e=>e.status===68);
  await assert.rejects(assertMigrated(root),/未完成/);
  await assert.rejects(apply(root,plugin),/迁移锁/);
  assert((await recover(root)).rolledBack);
  assert((await apply(root,plugin)).changed);
  assert(await history.matches(await history.read(id)));
});
