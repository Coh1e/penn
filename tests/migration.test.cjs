'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const os=require('node:os');
const path=require('node:path');
const fs=require('node:fs/promises');
const {execFileSync}=require('node:child_process');
const {main,apply,plan,recover}=require('../skills/penn-setup/scripts/setup.cjs');
const {assertReady}=require('../skills/penn-setup/scripts/migration.cjs');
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
async function installed(t) {
  const f=await fixture(t),{write,root}=f;
  await write('小说/渡口.md','信里写着渡口。');
  const w=openWork(path.join(root,'小说'));
  await w.create({path:'渡口.md',text:'信里写着渡口。',from:0,to:2,body:'不要替换 渡口 的名字。'});
  const history=openHistory(root,openWork);
  const {id}=await history.capture('渡口 原稿');
  await write('.obsidian/community-plugins.json',['other']);
  await write('.obsidian/plugins/penn/data.json',{root:'小说',history:true});
  await write('.obsidian/hotkeys.json',{'other:next':[]});
  return {...f,history,id};
}

test('升级保留批注、历史、设置和其他插件快捷键',async t=>{
  const {root,plugin,read,history,id}=await installed(t);
  const first=await plan(root,plugin);
  assert.equal(first.data.length,2);
  const {backup}=await apply(root,plugin);
  await assertReady(root);
  assert.deepEqual(await read('.obsidian/community-plugins.json'),['other','penn']);
  assert.deepEqual(await read('.obsidian/hotkeys.json'),{'other:next':[]});
  assert.deepEqual(await read('.obsidian/plugins/penn/data.json'),{root:'小说',history:true});
  assert.deepEqual(await read(backup+'/original/.obsidian/community-plugins.json'),['other']);
  assert.equal(await history.matches(await history.read(id)),true);
  assert.equal((await history.currentThreads())[0].messages[0].body,'不要替换 渡口 的名字。');
  assert.equal((await apply(root,plugin)).changed,false);
  assert.deepEqual((await fs.readdir(path.join(root,'.penn-backups'))),[path.basename(backup)]);
  const report=await main(['verify',root,'--plugin',plugin]);
  assert(report.ready);
  assert.equal(report.workRoot.path,path.join(root,'小说'));
});
test('空库安装不主动开启全库历史，重复执行不产生快照',async t=>{
  const {root,plugin,read}=await fixture(t);
  await apply(root,plugin);
  assert.deepEqual(await read('.obsidian/community-plugins.json'),['penn']);
  assert.deepEqual(await fs.readdir(path.join(root,'.penn')),['threads']);
  assert.deepEqual((await main(['verify',root,'--plugin',plugin])).workRoot,{path:root,relative:'',source:'default',usable:true});
  assert.deepEqual(await fs.readdir(path.join(root,'.obsidian/plugins/penn')),['main.js','manifest.json','styles.css']);
  assert.equal((await apply(root,plugin)).changed,false);
});
for(const [rel,msg] of [
  ['.penn/history/restore.json',/未完成/],
  ['.penn/history/writers/100',/未完成/],['小说/.penn/threads/open.pending',/未完成/],
  ['.penn/history/objects/'+'0'.repeat(64),/校验失败/]
])test('冲突时不发布任何变更 '+rel,async t=>{
  const {root,plugin,read,write}=await installed(t);
  await write(rel,{other:true});
  await assert.rejects(apply(root,plugin),msg);
  assert.deepEqual(await read('.obsidian/community-plugins.json'),['other']);
  await assert.rejects(fs.stat(path.join(root,'.obsidian/plugins/penn/main.js')),{code:'ENOENT'});
});
test('不通过目录链接复制或覆盖其他位置的数据',async t=>{
  const {root,plugin,tmp}=await fixture(t);
  const outside=path.join(tmp,'outside');
  await fs.mkdir(outside);
  await fs.symlink(outside,path.join(root,'.penn'),'junction');
  await assert.rejects(apply(root,plugin),/检查/);
  assert.deepEqual(await fs.readdir(outside),[]);
});
test('发布中途失败时撤回已完成项，恢复原配置和两层数据目录',async t=>{
  const {root,plugin,read}=await installed(t);
  const before=await plan(root,plugin);
  await assert.rejects(apply(root,plugin,rel=>{if(rel.endsWith('community-plugins.json'))throw Error('injected');}),/injected/);
  assert.deepEqual((await plan(root,plugin)).data,before.data);
  assert.deepEqual(await read('.obsidian/plugins/penn/data.json'),{root:'小说',history:true});
  await assert.rejects(fs.stat(path.join(root,'.obsidian/plugins/penn/main.js')),{code:'ENOENT'});
});
test('进程中断后插件拒绝新写入，recover 可回退再安装',async t=>{
  const {root,plugin,history,id}=await installed(t);
  const code="const {apply}=require(process.argv[1]);apply(process.argv[2],process.argv[3],rel=>{if(rel==='.obsidian/plugins/penn')process.exit(68)});";
  assert.throws(()=>execFileSync(process.execPath,['-e',code,require.resolve('../skills/penn-setup/scripts/setup.cjs'),root,plugin]),e=>e.status===68);
  await assert.rejects(assertReady(root),/未完成/);
  await assert.rejects(apply(root,plugin),/安装锁/);
  assert((await recover(root)).rolledBack);
  assert((await apply(root,plugin)).changed);
  assert(await history.matches(await history.read(id)));
});
