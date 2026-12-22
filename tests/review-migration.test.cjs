'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const os=require('node:os');
const {execFileSync}=require('node:child_process');
const {openWork}=require('../skills/penn-review/scripts/penn.cjs');
const {openHistory}=require('../skills/penn-review/scripts/history.cjs');
const {createRestorer}=require('../skills/penn-review/scripts/restore.cjs');
const cli=path.resolve(__dirname,'../skills/penn-review/scripts/review.cjs');
const name='稿.md',text='信里仍署名 Hole。';

async function fixture(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'penn-review-'));
  t.after(async()=>{
    assert.equal(path.dirname(await fs.realpath(root)),await fs.realpath(os.tmpdir()));
    assert.match(path.basename(root),/^penn-review-[A-Za-z0-9]+$/);
    await fs.rm(root,{recursive:true,force:true});
  });
  const dir=path.join(root,'作品','故事');
  await fs.mkdir(dir,{recursive:true});
  await fs.writeFile(path.join(dir,name),text);
  const enable=async ids=>{
    await fs.mkdir(path.join(root,'.obsidian'),{recursive:true});
    await fs.writeFile(path.join(root,'.obsidian','community-plugins.json'),JSON.stringify(ids));
  };
  const run=(op,at,...args)=>JSON.parse(execFileSync(process.execPath,[cli,op,at,...args],
    {encoding:'utf8',stdio:'pipe'}));
  const work=openWork(dir);
  const create=()=>work.create({path:name,text,from:0,to:1,body:'Hole 的名字留吗？'});
  return {root,dir,create,enable,run,work};
}

test('旧库、迁移中的库和旧插件同时启用时，逐篇读取和写回都不得创建新目录',async t=>{
  const {root,dir,create,enable,run}=await fixture(t);
  await enable(['penn']);
  for(const marker of ['.hole','.penn-migration.lock']) {
    const file=path.join(root,marker);
    await fs.mkdir(file);
    assert.throws(()=>run('list',dir,name),/penn-setup/);
    assert.throws(()=>run('points',root),/penn-setup/);
    assert.throws(()=>run('begin',root,'作品/故事/'+name,'--generation','0'),/penn-setup/);
    await assert.rejects(create(),/penn-setup/);
    await fs.rmdir(file);
  }
  await enable(['penn','hole']);
  assert.throws(()=>run('list',dir),/penn-setup/);
  await assert.rejects(create(),/penn-setup/);
  for(const at of [root,dir])await assert.rejects(fs.stat(path.join(at,'.penn')),{code:'ENOENT'});
});

test('嵌套作品漏迁时不能当成空批注，重开后保留原名、消息和每稿内容',async t=>{
  const {root,dir,create,enable,run,work}=await fixture(t);
  await enable(['penn']);
  const history=openHistory(root,openWork),restorer=createRestorer(root,history,openWork);
  const thread=await create();
  const first=await history.capture('原话');
  const data=path.join(dir,'.penn'),legacy=path.join(dir,'.hole');
  assert.equal(path.dirname(await fs.realpath(data)),await fs.realpath(dir));
  await fs.rename(data,legacy);
  assert.throws(()=>run('list',root),/penn-setup/);
  assert.throws(()=>run('timeline',root),/penn-setup/);
  assert.throws(()=>run('list',dir),/penn-setup/);
  await fs.rename(legacy,data);
  await fs.mkdir(path.join(root,'.penn-backups','copy','.hole'),{recursive:true});
  const reply=()=>run('respond',dir,thread.id,thread.messages[0].id,thread.version,'answer',
    '保留 Hole。','--generation','0','--file',name);
  await fs.mkdir(path.join(root,'.penn-migration.lock'));
  assert.throws(reply,/penn-setup/);
  assert.equal((await work.get(thread.id)).messages.length,1);
  await fs.rmdir(path.join(root,'.penn-migration.lock'));
  const response=reply();
  const second=await history.capture('回复');
  assert.equal(run('list',dir,name,'--all').threads[0].messages.at(-1).id,response.message.id);
  const filename='作品/故事/'+name;
  assert.equal(run('at',root,first.id,filename).threads[0].messages[0].body,'Hole 的名字留吗？');
  assert.equal(run('at',root,second.id,filename).threads[0].messages.at(-1).body,'保留 Hole。');
  await restorer.apply(await restorer.prepare(first.id));
  assert.deepEqual(await work.get(thread.id),thread);
  await restorer.apply(await restorer.prepare(second.id));
  assert.equal((await work.get(thread.id)).messages.at(-1).id,response.message.id);
  assert.equal(await work.source(name),text);
  await assert.rejects(fs.stat(legacy),{code:'ENOENT'});
});

test('独立作品支持无配置读取，真正的库边界外和隐藏备份里的旧数据不干扰',async t=>{
  const {root,dir,create,run}=await fixture(t);
  assert.deepEqual(run('list',dir).threads,[]);
  await fs.mkdir(path.join(dir,'.obsidian'));
  await fs.mkdir(path.join(root,'.hole'));
  const first=await create();
  assert.equal(run('list',dir).threads[0].id,first.id);
});
