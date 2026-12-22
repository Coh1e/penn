'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {openWork,positionOf,isPending,checkBasis,locate}=require('../skills/penn-review/scripts/penn.cjs');
const {openHistory}=require('../skills/penn-review/scripts/history.cjs');
const {createRestorer}=require('../skills/penn-review/scripts/restore.cjs');

async function setup(t) {
  const base=path.resolve(__dirname,'../dist');
  await fs.mkdir(base,{recursive:true});
  const root=await fs.mkdtemp(path.join(base,'test-restore-'));
  t.after(async()=>{
    assert.equal(path.dirname(root),base);
    assert.match(path.basename(root),/^test-restore-[A-Za-z0-9]+$/);
    assert(!(await fs.lstat(root)).isSymbolicLink());
    await fs.rm(root,{recursive:true,force:true});
  });
  const file=rel=>path.join(root,rel);
  const write=async(rel,data)=>{
    await fs.mkdir(path.dirname(file(rel)),{recursive:true});
    await fs.writeFile(file(rel),data);
  };
  const history=openHistory(root,openWork);
  return {root,file,write,history,restorer:createRestorer(root,history,openWork)};
}

test('重建嵌套作品消息与动作链，两次恢复保持来源、引用、采纳和未完成回复',async t=>{
  const {root,file,write,history,restorer}=await setup(t);
  const dir='作品/小说',note='第二章.md',work=openWork(file(dir));
  const text='冬至的饺子。',changed='老林的饺子。';
  await write('.obsidian/app.json','settings');
  await write('作品/.私人笔记','hidden');
  await write('附件/图.png',Buffer.from([255,0,8,255]));
  await write('第二章.md','同名');
  await write(dir+'/'+note,'\uFEFF'+text+'\r\n');
  await write(dir+'/手记.md','左手');
  await fs.mkdir(file('空目录'));
  const head=await work.create({path:note,text:text+'\n',from:0,to:2,body:'修改'});
  const initial=await history.capture('批注');
  const cand=await work.respond({id:head.id,parent:head.messages[0].id,
    decisions:[{thread:head.id,message:head.messages[0].id,through:head.messages[0].id,reason:'按作者要求修改'}],
    version:head.version,kind:'candidate',body:'某人',basis:[{path:'手记.md',quote:'左手'}]});
  const candidate=cand.messages[1].id;
  await work.record(cand,{kind:'edit',candidate,body:'老林'});
  await write(dir+'/'+note,'\uFEFF'+changed+'\r\n');
  const action={candidate,body:'老林',original:'冬至',insert:'老林'};
  const before=positionOf(text+'\n',0,2),position=positionOf(changed+'\n',0,2);
  await work.record(cand,{kind:'accept',...action,before,position});
  await work.record(cand,{kind:'links',candidate,status:'linked',reason:'核对依据',decisions:cand.messages[1].decisions.map(d=>({...d}))});
  await work.record(cand,{kind:'progress',message:head.messages[0].id,status:'done',category:'decision',reason:'已核对',generation:await work.generation()});
  await work.record(cand,{kind:'materials',candidate,reason:'手记',basis:[{...cand.messages[1].basis[1]}]});
  await work.markRead(note,(await work.reading(note)).cursor,'checked',1,'核对人物');
  const target=await history.capture('采纳');
  await work.record(cand,{kind:'undo',...action,before:position,position:before});
  await write(dir+'/'+note,'后来又改了');
  await fs.rename(file(dir+'/手记.md'),file(dir+'/冬至.md'));
  await fs.unlink(file('附件/图.png'));
  await fs.rmdir(file('空目录'));
  await write('新篇.md','新稿');
  await openWork(root).create({path:'新篇.md',text:'新稿',from:0,to:1,body:'新批注'});
  const latest=await history.capture('后来');
  assert.equal(await restorer.recover(),null);
  const ticket=await restorer.prepare(target.id);
  assert.equal(ticket.base,latest.id);
  const fresh=await restorer.apply(ticket);
  assert.equal(fresh.parent,latest.id);
  assert.equal(fresh.restoredFrom,target.id);
  assert.equal((await history.list()).at(-1).restoredFrom,target.id);
  assert.equal((await history.read(fresh.id)).restoreId,await work.generation());
  assert(await history.matches(target));
  assert.deepEqual(await history.currentThreads(),await history.threads(target));
  assert.equal((await history.capture('打开库')).id,fresh.id);
  assert.equal(await fs.readFile(file('.obsidian/app.json'),'utf8'),'settings');
  assert.equal(await fs.readFile(file('作品/.私人笔记'),'utf8'),'hidden');
  assert.deepEqual(await fs.readFile(file('附件/图.png')),Buffer.from([255,0,8,255]));
  assert.equal(await fs.readFile(file(dir+'/'+note),'utf8'),'\uFEFF'+changed+'\r\n');
  const now=await work.get(head.id);
  assert.deepEqual(locate(now,await work.source(note)),{from:0,to:2});
  assert.equal(now.adopted.candidate,candidate);
  assert.deepEqual(await checkBasis(work,now,now.messages[1]),[]);
  assert.equal(now.actions.find(a=>a.kind==='materials').basis[0].path,'手记.md');
  assert.equal(now.messages[1].basis[1].path,'手记.md');
  const inbox=JSON.parse(execFileSync(process.execPath,[path.resolve(__dirname,'../skills/penn-review/scripts/review.cjs'),'inbox',file(dir)],{encoding:'utf8'}));
  assert.equal((await work.reading(note)).status,'recheck');
  assert.equal(inbox.items[0].status,'recheck');
  assert.equal(inbox.items[0].previous,'done');
  assert.equal(now.actions.find(a=>a.kind==='links').decisions[0].path,note);
  assert.equal(now.messages[1].decisions[0].path,note);
  assert.equal(now.messages[1].decisions[0].message,head.messages[0].id);
  assert.equal(now.trials[candidate],'老林');
  const newAction=await work.record(now,{kind:'undo',...action,before:position,position:before});
  assert.notEqual(newAction.id,cand.actions.at(-1).id);
  await write(dir+'/'+note,text+'\r\n');
  const question=await work.reply({id:head.id,parent:candidate,body:'再讨论'});
  assert(isPending(question));
  const request={id:head.id,parent:question.messages.at(-1).id,version:head.version,kind:'answer',body:'答复'};
  await assert.rejects(work.respond(request),/generation|已恢复/);
  const result=await work.respond({...request,generation:await work.generation()});
  assert.equal(result.messages.at(-1).body,'答复');
  assert(!isPending(result));
  const added=await history.capture('继续写');
  const back=await restorer.apply(await restorer.prepare(latest.id));
  assert.equal(back.parent,added.id);
  assert(await history.matches(latest));
  assert.deepEqual(await history.read(initial.id),initial);
  assert.deepEqual(await history.read(target.id),target);
  assert.deepEqual(await history.read(fresh.id),fresh);
});

test('同内容恢复也产生唯一新时间点，旧票据和未保存的新状态全部拦截',async t=>{
  const {file,write,history,restorer}=await setup(t);
  await write('文.md','原');
  const target=await history.capture('初稿');
  const ticket=await restorer.prepare(target.id);
  const results=await Promise.allSettled([restorer.apply(ticket),restorer.apply(ticket)]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  const fresh=(await history.list()).at(-1);
  assert.equal(fresh.restoredFrom,target.id);
  await assert.rejects(restorer.apply(ticket),{stale:true});
  const next=await restorer.prepare(target.id);
  await write('文.md','变化');
  await assert.rejects(restorer.apply(next),{stale:true});
  assert.equal(await fs.readFile(file('文.md'),'utf8'),'变化');
  await assert.rejects(restorer.prepare(target.id),{stale:true});
  assert.equal((await history.list()).length,2);
});

test('隐藏内容、在途技能、损坏对象、空间不足均不允许覆盖现稿',async t=>{
  const {file,write,history,restorer}=await setup(t);
  await write('稿.md','旧');
  const target=await history.capture();
  await write('稿.md','新');
  await write('新增/临时.md','未归档');
  await write('新增/.hidden','只在现稿');
  const live=await history.capture();
  await assert.rejects(restorer.prepare(target.id),/未留稿/);
  await fs.unlink(file('新增/.hidden'));
  const ticket=await restorer.prepare(target.id);
  const writer='.penn/history/writers/'+process.pid+'-'+randomUUID();
  await write(writer,'');
  await assert.rejects(restorer.apply(ticket),/正在写入/);
  await fs.unlink(file(writer));
  if(fs.statfs) {
    const space=t.mock.method(fs,'statfs',async()=>({bavail:0,bsize:4096}));
    await assert.rejects(restorer.apply(ticket),/空间不足/);
    space.mock.restore();
  }
  await write('.penn/history/objects/'+target.files['稿.md'],'损坏');
  await assert.rejects(restorer.apply(ticket),/校验失败/);
  assert(await history.matches(live));
  assert.equal((await history.list()).length,2);
  assert.equal(await restorer.recover(),null);
});

// Terminate the actual writer before its finally blocks. Its lock and journal
// must be recognized by a new instance without relying on a timeout or memory.
async function crashCase(t,where) {
  const f=await setup(t);
  const {root,file,write,history,restorer}=f;
  await write('稿.md','旧');
  await write('资料/图.png',Buffer.from([1,2,3]));
  const work=openWork(root);
  const thread=await work.create({path:'稿.md',text:'旧',from:0,to:1,body:'旧批注'});
  const target=await history.capture('起始');
  await fs.rename(file('.penn/threads'),file('.penn/.old-threads'));
  await write('稿.md','新');
  await fs.rename(file('资料'),file('附件'));
  await write('新.md','增加');
  const live=await history.capture('现在');
  const ticket=await restorer.prepare(target.id);
  const command=[
    "const fs=require('node:fs/promises'),path=require('node:path');",
    "const {openWork}=require('./skills/penn-review/scripts/penn.cjs');",
    "const {openHistory}=require('./skills/penn-review/scripts/history.cjs');",
    "const {createRestorer}=require('./skills/penn-review/scripts/restore.cjs');",
    "const [root,ticket,where]=process.argv.slice(1);",
    "const rename=fs.rename;",
    "fs.rename=async(a,b)=>{if(where==='staging'&&path.basename(b)==='restore.json')process.exit(69);",
    "await rename(a,b);const name=path.relative(root,b).split(path.sep).join('/');",
    "if(where==='move'&&name.includes('/old/'))process.exit(69);",
    "if(where==='before'&&name.endsWith('/generation'))process.exit(69);",
    "if(where==='after'&&name.includes('/timeline/'))process.exit(69);};",
    "for(const op of ['link','copyFile']){const original=fs[op];fs[op]=async(a,b,...args)=>{",
    "await original(a,b,...args);if(where==='threads'&&path.basename(b)==='start.json')process.exit(69);};}",
    "createRestorer(root,openHistory(root,openWork),openWork).apply(JSON.parse(ticket)).catch(e=>{console.error(e);process.exit(1)});"
  ].join(' ');
  assert.throws(()=>execFileSync(process.execPath,['-e',command,root,JSON.stringify(ticket),where],
    {cwd:path.join(__dirname,'..'),stdio:'pipe'}),err=>{
    if(err.status!==69)throw Error(String(err.stderr||err.message));
    return true;
  });
  await assert.rejects(history.capture('阻断留稿'),/全库恢复/);
  await assert.rejects(work.create({path:'稿.md',text:'新',from:0,to:1,body:'阻断'}),/恢复|写入/);
  return {...f,target,live,thread};
}

test('恢复暂存期中断不触碰现稿，重启清理失效的暂存副本',async t=>{
  const {file,history,restorer,live}=await crashCase(t,'staging');
  assert.equal(await restorer.recover(),null);
  assert(await history.matches(live));
  assert(!(await fs.readdir(file('.penn/history'))).some(n=>n.startsWith('.restore-')));
});

for(const step of ['move','threads','before','after']) {
  test('恢复进程中断后重开只出现完整状态 · '+step,async t=>{
    const {root,history,live,target,thread}=await crashCase(t,step);
    const reopened=openHistory(root,openWork);
    const r=createRestorer(root,reopened,openWork);
    const result=await r.recover();
    const didCommit=step==='after';
    assert.equal(result.status,didCommit?'committed':'rolled-back');
    assert(await history.matches(didCommit?target:live));
    assert.equal((await history.list()).length,didCommit?3:2);
    assert.equal((await history.capture('重开')).id,result.id);
    assert.equal(await r.recover(),null);
    const restoreAgain=await r.apply(await r.prepare(target.id));
    assert.equal(restoreAgain.parent,result.id);
    assert.deepEqual(await openWork(root).get(thread.id),thread);
  });
}

test('中断期间有其他编辑则保留现场，禁用下一份留稿与自动恢复',async t=>{
  const {file,write,history,restorer}=await crashCase(t,'before');
  await write('稿.md','来自外部的修改');
  await assert.rejects(restorer.recover(),{recoveryRequired:true});
  assert.equal(await fs.readFile(file('稿.md'),'utf8'),'来自外部的修改');
  await assert.rejects(history.capture('禁止混合'),/全库恢复/);
  assert.equal((await history.list()).length,2);
});

test('同一路径的目录和文件可以互换，空目录与后来的稿件可找回',async t=>{
  const {file,write,history,restorer}=await setup(t);
  await write('资料/原文.md','旧');
  await fs.mkdir(file('资料/附件'));
  const dir=await history.capture();
  await fs.rename(file('资料'),file('旧资料'));
  await write('资料','重名文件');
  const doc=await history.capture();
  for(const dest of [dir,doc]) {
    await restorer.apply(await restorer.prepare(dest.id));
    assert(await history.matches(dest));
  }
});

test('崩溃留下未发布的消息或动作时拒绝恢复，保留临时内容',async t=>{
  const {file,root,write,history,restorer}=await setup(t);
  await write('稿.md','旧');
  const th=await openWork(root).create({path:'稿.md',text:'旧',from:0,to:0,body:'旧问题'});
  const target=await history.capture();
  await write('稿.md','新');
  await history.capture();
  const ticket=await restorer.prepare(target.id);
  const pending='.penn/threads/'+th.id+'/.action-start.json.pending';
  await write(pending,'尚未提交的动作');
  await assert.rejects(restorer.apply(ticket),/未完成的写入/);
  assert.equal(await fs.readFile(file('稿.md'),'utf8'),'新');
  assert.equal(await fs.readFile(file(pending),'utf8'),'尚未提交的动作');
});

test('同一条旧请求在恢复后具有相同原文和父消息时仍须重新读取',async t=>{
  const {root,write,history,restorer}=await setup(t);
  await write('稿.md','正文');
  const work=openWork(root);
  const th=await work.create({path:'稿.md',text:'正文',from:0,to:1,body:'请改'});
  const a=await history.capture();
  const req={id:th.id,parent:th.messages[0].id,body:'旧答复',kind:'answer',version:th.version,
    generation:await work.generation()};
  await work.respond(req);
  await history.capture();
  await restorer.apply(await restorer.prepare(a.id));
  await assert.rejects(work.respond(req),/已恢复/);
  const updated={...req,generation:await work.generation(),body:'新答复'};
  await work.respond(updated);
  await work.respond(updated);
  const result=await work.get(th.id);
  assert.deepEqual(result.messages.map(x=>x.body),['请改','新答复']);
});

test('在同一子目录依次退回到无讨论、无作品，再找回原工作区',async t=>{
  const {file,write,history,restorer}=await setup(t);
  const empty=await history.capture();
  await write('小说/正文.md','正文');
  const text=await history.capture();
  await openWork(file('小说')).create({path:'正文.md',text:'正文',from:0,to:1,body:'保留'});
  const discussion=await history.capture();
  for(const dest of [text,empty,discussion]) {
    await restorer.apply(await restorer.prepare(dest.id));
    assert(await history.matches(dest));
  }
});

test('恢复目标路径被目录链接占用时停止，绝不将稿件写到链接目标',async t=>{
  const {file,write,history,restorer}=await setup(t);
  await write('资料/原稿.md','原稿');
  const target=await history.capture();
  await fs.rename(file('资料'),file('归档'));
  await write('.outside/原稿.md','外部内容');
  await history.capture();
  const ticket=await restorer.prepare(target.id);
  try {await fs.symlink(file('.outside'),file('资料'),'junction');}
  catch(e) {
    if(e.code==='EPERM')return t.skip('当前环境不允许创建测试目录链接');
    throw e;
  }
  try {
    await assert.rejects(restorer.apply(ticket),/链接/);
    assert.equal(await fs.readFile(file('.outside/原稿.md'),'utf8'),'外部内容');
  } finally {await fs.unlink(file('资料'));}
});
