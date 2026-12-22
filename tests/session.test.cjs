'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {openWork,withWriter}=require('../skills/penn-review/scripts/penn.cjs');
const {openHistory}=require('../skills/penn-review/scripts/history.cjs');
const {createRestorer}=require('../skills/penn-review/scripts/restore.cjs');
const {finish,attachSessions}=require('../skills/penn-review/scripts/session.cjs');
const cli=path.resolve(__dirname,'../skills/penn-review/scripts/review.cjs');
const note='第二章.md';

async function setup(t) {
  const dist=path.resolve(__dirname,'../dist');
  await fs.mkdir(dist,{recursive:true});
  const root=await fs.mkdtemp(path.join(dist,'test-session-'));
  t.after(async()=>{
    assert.equal(path.dirname(await fs.realpath(root)),await fs.realpath(dist));
    assert.match(path.basename(root),/^test-session-[A-Za-z0-9]+$/);
    await fs.rm(root,{recursive:true,force:true});
  });
  const write=text=>fs.writeFile(path.join(root,note),text);
  const sessions=path.join(root,'.penn','history','sessions');
  const history=openHistory(root,openWork);
  const close=(from,summary,generation='0',source=history)=>
    finish(root,source,from,summary,generation,withWriter);
  const run=(cmd,...args)=>JSON.parse(execFileSync(process.execPath,[cli,cmd,root,...args],
    {encoding:'utf8',stdio:'pipe'}));
  return {root,write,sessions,history,close,run};
}

test('一轮只给末稿加摘要，逐稿原文和讨论仍可单独读取，早期快照不含未来摘要',async t=>{
  const {root,write,sessions,history,close}=await setup(t);
  const work=openWork(root);
  await write('吃饺子。');
  const from=await history.capture('人类写作');
  const thread=await work.create({path:note,text:'吃饺子。',from:0,to:1,body:'换个动词？'});
  const pending=await history.capture('批注');
  await work.respond({id:thread.id,parent:thread.messages[0].id,version:thread.version,
    kind:'candidate',body:'捞'});
  const summary='给“吃”留了一个更具体的候选。';
  const result=await close(from.id,summary);
  assert.deepEqual(result,{schema:1,from:from.id,to:'000000000003',summary,at:result.at});
  assert(Number.isFinite(Date.parse(result.at)));
  const filename=path.join(sessions,result.to+'.json');
  assert.deepEqual(JSON.parse(await fs.readFile(filename,'utf8')),result);
  const raw=await history.list();
  const items=await attachSessions(root,raw);
  assert.notEqual(items,raw);
  assert.deepEqual(items.slice(0,2),raw.slice(0,2));
  assert.deepEqual(items[2].session,{from:from.id,to:result.to,summary,at:result.at});
  assert.deepEqual(await attachSessions(root,raw.slice(0,2)),raw.slice(0,2));
  assert.deepEqual(raw,await history.list());
  assert.deepEqual(await history.read(from.id),from);
  assert.deepEqual(await history.read(pending.id),pending);
  assert.equal((await history.threads(pending))[0].messages.length,1);
  assert.equal((await history.threads(await history.read(result.to)))[0].messages.length,2);
  await write('捞饺子。');
  assert.deepEqual(await close(from.id,summary),result,'retry must not capture later edits');
  assert.deepEqual(await history.list(),raw);
  const next=await close(result.to,'采用新动词');
  assert.equal(next.to,'000000000004');
  assert.deepEqual(await close(from.id,summary),result);
  assert.deepEqual(await fs.readdir(sessions).then(x=>x.sort()),[result.to+'.json',next.to+'.json']);
});

test('从 0 起步，已有稳定末稿时不多留一次，拒绝空轮次、错误编号和错误版本',async t=>{
  const {root,write,history,close}=await setup(t);
  assert.deepEqual(await attachSessions(root,[]),[]);
  await write('初稿');
  const first=await close('0','起稿');
  assert.equal(first.from,'0');
  assert.equal(first.to,'000000000001');
  await write('新稿');
  const stable=await history.capture('写作');
  assert.equal((await close(first.to,'续写')).to,stable.id);
  await assert.rejects(close(stable.id,'没有动笔'),/没有新增/);
  await write('不应被收进上轮');
  await assert.rejects(close('1','旧编号'),/快照/);
  await assert.rejects(close('000000000099','未来编号'),/不存在/);
  await assert.rejects(close(stable.id,'  '),/简述/);
  await assert.rejects(close(stable.id,'错误版本','other'),/generation/);
  await assert.rejects(finish(root,history,stable.id,'漏了版本',undefined,withWriter),/generation/);
  assert.equal((await history.list()).length,2);
});

test('独立写入者使用同一轮次可幂等重试，重叠轮次不能互相覆盖',async t=>{
  const {root,write,history,sessions,close}=await setup(t);
  const other=openHistory(root,openWork);
  await write('一');
  const start=await history.capture('起稿');
  await write('二');
  const between=await history.capture('中间稿');
  await write('三');
  const results=await Promise.all([close(start.id,'续写'),close(start.id,'续写','0',other)]);
  assert.deepEqual(results[0],results[1]);
  await write('四');
  await assert.rejects(close(between.id,'覆盖上一轮'),/重叠/);
  await assert.rejects(close(start.id,'换个说法'),/重叠/);
  const race=await Promise.allSettled([close(results[0].to,'甲'),close(results[0].to,'乙','0',other)]);
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
  assert.match(race.find(r=>r.status==='rejected').reason.message,/重叠/);
  assert.equal((await fs.readdir(sessions)).length,2);
  assert.equal((await history.list()).length,4);
});

test('留稿中途遇到并发时间点，或落盘后又有编辑，不发布有歧义的摘要',async t=>{
  const {root,write,sessions,history,close}=await setup(t);
  const other=openHistory(root,openWork);
  await write('一');
  const start=await history.capture('起稿');
  await write('二');
  for(const capture of [
    async reason=>{await other.capture('其他写入');return history.capture(reason);},
    async reason=>{const snap=await history.capture(reason);await write('三');return snap;},
    async reason=>{const snap=await history.capture(reason);await write('四');await other.capture();return snap;},
  ]) {
    await assert.rejects(close(start.id,'发生竞争','0',{...history,capture}),/重新核对/);
    assert.deepEqual(await fs.readdir(sessions),[]);
  }
  const snapshots=await history.list();
  assert.equal(snapshots.length,4);
  assert.deepEqual(await attachSessions(root,snapshots),snapshots);
});

test('恢复须重读 generation，恢复点不能落入轮次内，旧摘要只绑定原稿',async t=>{
  const {root,write,history,close}=await setup(t);
  await write('一');
  const before=await history.capture('初稿');
  await write('二');
  const completed=await close(before.id,'改稿');
  const restore=createRestorer(root,history,openWork);
  const restored=await restore.apply(await restore.prepare(before.id));
  const generation=await openWork(root).generation();
  await write('三');
  await assert.rejects(close(before.id,'改稿'),/generation/);
  await assert.rejects(close(completed.to,'重写',generation),/跨越/);
  const after=await close(restored.id,'重写',generation);
  const list=await attachSessions(root,await history.list());
  assert.equal(list.length,4);
  assert.equal(list[1].session.to,completed.to);
  assert.equal(list[2].restoredFrom,before.id);
  assert(!list[2].session);
  assert.equal(list[3].session.to,after.to);
});

test('摘要损坏仍可逐稿回看，不能覆盖已有文件',async t=>{
  const {root,write,sessions,history,close}=await setup(t);
  await write('一');
  const first=await close('0','开篇');
  const bad=path.join(sessions,first.to+'.json');
  await fs.writeFile(bad,'{');
  const raw=await history.list();
  assert.deepEqual(await attachSessions(root,raw),raw);
  await write('二');
  await assert.rejects(close(first.to,'新稿'),/核对本轮摘要/);
  assert.equal(await fs.readFile(bad,'utf8'),'{');
  assert.deepEqual(await history.list(),raw);
});

test('技能 finish 可重试，timeline 含单个摘要，按起点回看不泄露后续内容',async t=>{
  const {run,write,history}=await setup(t);
  await write('初稿');
  const from=await history.capture('起稿');
  await write('新稿');
  const args=[from.id,'第二章补写了一笔。','--generation','0'];
  const first=run('finish',...args);
  assert.deepEqual(run('finish',...args),first);
  const all=run('timeline').snapshots;
  assert.equal(all.length,2);
  assert.equal(all[1].session.summary,args[1]);
  assert(!JSON.stringify(run('timeline','--until',from.id)).includes(args[1]));
  assert(!JSON.stringify(run('at',from.id,note)).includes(args[1]));
});

async function setting(root,history=true) {
  const dir=path.join(root,'.obsidian','plugins','penn');
  await fs.mkdir(dir,{recursive:true});
  await fs.writeFile(path.join(dir,'data.json'),JSON.stringify({history}));
}

const fails=regex=>err=>err.status!==0&&regex.test(String(err.stderr));
const argsFor=(round,ids)=>[round.aiFrom,'手记暂定不开门，停筷子说明老林也听见了。',
  '--generation',round.generation,'--title','桌边的反应','--from',round.from,'--replies',ids.join(',')];

test('round 只在已启用且有基线时记录变化，停用后旧历史不触发新留稿',async t=>{
  const {root,run,write,history}=await setup(t);
  await write('手记');
  const disabled=()=>assert.equal(run('round','--generation','0').enabled,false);
  disabled();
  await setting(root);
  disabled();
  await assert.rejects(fs.stat(path.join(root,'.penn')),{code:'ENOENT'});
  const base=await history.capture('启用时光机');
  await write('下一稿');
  await setting(root,false);
  disabled();
  assert.throws(()=>run('finish',base.id,'改稿','--generation','0','--title','新工作'),fails(/未启用/));
  assert.throws(()=>run('finish',base.id,'旧客户端','--generation','0'),fails(/未启用/));
  await setting(root);
  await fs.writeFile(path.join(root,'.obsidian','community-plugins.json'),'[]');
  disabled();
  assert.equal((await history.list()).length,1);
});

test('从旧轮次末点延伸到新轮次，包含未批注材料、已落盘未留稿、编辑证据和 AI 写回',async t=>{
  const {root,run,write,history,close,sessions}=await setup(t);
  const work=openWork(root);
  await setting(root);
  await write('“你们先走。”');
  await fs.writeFile(path.join(root,'旧图.jpg'),Buffer.from([1,2,3]));
  const first=await history.capture('第一稿');
  const old=await work.create({path:note,text:'“你们先走。”',from:0,to:1,body:'谁听见了？'});
  await work.respond({id:old.id,parent:old.messages[0].id,version:old.version,kind:'question',body:'老林呢？'});
  const legacy=await close(first.id,'问老林听见没有。');
  const text='“你们先走。”\n老林停下脚步。';
  await write(text);
  const manual=await history.capture('写作',new Map([[note,text]]),[note]);
  await fs.mkdir(path.join(root,'材料'));
  await fs.unlink(path.join(root,'旧图.jpg'));
  await fs.writeFile(path.join(root,'材料','手记.md'),'这一章不开门。');
  const a=await work.create({path:note,text,from:0,to:1,body:'试写。'});
  const b=await work.create({path:note,text,from:2,to:3,body:'还有疑问吗？'});
  const round=run('round','--generation','0');
  assert.equal(round.enabled,true);
  assert.equal(round.baseKind,'session');
  assert.equal(round.from,legacy.to);
  assert.equal(round.previous.summary,legacy.summary);
  assert.equal(Number(round.aiFrom),Number(manual.id)+1);
  assert.deepEqual(round.points.map(p=>p.id),[manual.id,round.aiFrom]);
  assert.deepEqual(round.changes.find(c=>c.path===note),
    {path:note,kind:'edit',before:'“你们先走。”',after:text,editorPoint:manual.id});
  assert.deepEqual(round.changes.find(c=>c.path==='材料/手记.md'),
    {path:'材料/手记.md',kind:'add',before:null,after:'这一章不开门。'});
  assert.deepEqual(round.changes.find(c=>c.path==='旧图.jpg'),{path:'旧图.jpg',kind:'remove'});
  assert.deepEqual(round.folders,[{path:'材料',kind:'add'}]);
  assert.equal(round.discussions.length,2);
  assert(round.discussions.every(d=>d.messages[0].role==='author'));
  assert.deepEqual(run('round','--generation','0'),round,'no write on duplicate call');
  const replyA=run('respond',a.id,a.messages[0].id,a.version,'candidate','他停下了。','--generation','0');
  const middle=await history.capture('候选');
  const replyB=run('respond',b.id,b.messages[0].id,b.version,'question','郝叔听见了吗？','--generation','0');
  const ids=[replyA.message.id,replyB.message.id];
  assert.throws(()=>run('finish',...argsFor(round,[ids[0]])),fails(/回执不一致/));
  assert.throws(()=>run('finish',...argsFor({...round,from:first.id},ids)),fails(/上轮结束点/));
  const result=run('finish',...argsFor(round,ids));
  assert.deepEqual(result,{schema:2,from:legacy.to,aiFrom:round.aiFrom,to:'000000000006',
    baseKind:'session',summary:argsFor(round,ids)[1],title:'桌边的反应',at:result.at});
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(sessions,result.to+'.json'),'utf8')),result);
  assert.deepEqual(run('timeline').snapshots.at(-1).session,result);
  assert.equal(run('timeline','--until',middle.id).snapshots.at(-1).session,undefined);
  assert(!JSON.stringify(run('timeline','--until',middle.id)).includes(result.title));
  assert.equal((await history.threads(middle)).find(t=>t.id===a.id).adopted,undefined);
  await write(text+'\n后来还有一笔。');
  assert.deepEqual(run('finish',...argsFor(round,ids)),result,'an idempotent retry ignores later writing');
  const next=run('round','--generation','0');
  assert.equal(next.from,result.to);
  assert.equal(next.previous.title,result.title);
  assert.equal(next.changes.length,1);
  assert.equal(next.changes[0].editorPoint,undefined);
  assert(next.changes[0].after.includes('后来还有一笔'));
  assert.deepEqual(next.discussions,[]);
});

test('新格式首轮以第一稿为界，恢复以后只总结恢复后的变化，作者单独写作不冒充 AI 轮次',async t=>{
  const {root,write,history,run}=await setup(t);
  await setting(root);
  const work=openWork(root);
  await write('手记');
  const thread=await work.create({path:note,text:'手记',from:0,to:2,body:'想听建议。'});
  const first=await history.capture('第一稿');
  await fs.writeFile(path.join(root,'资料.md'),'旧版本的改动');
  const round=run('round','--generation','0');
  assert.equal(round.baseKind,'initial');
  assert.equal(round.from,first.id);
  assert.equal(round.previous,null);
  await fs.writeFile(path.join(root,'手记.md'),'作者又加了一笔。');
  assert.throws(()=>run('finish',round.aiFrom,'无回应','--generation','0','--title','测试'),fails(/尚无新增的 AI 回应/));
  const reply=g=>run('respond',thread.id,thread.messages[0].id,thread.version,'answer','建议留下。','--generation',g);
  const done=run('finish',...argsFor(round,[reply('0').message.id]));
  const restorer=createRestorer(root,history,openWork);
  const restore=await restorer.apply(await restorer.prepare(first.id));
  await fs.writeFile(path.join(root,'新手记.md'),'重启写作');
  const generation=await work.generation();
  assert.throws(()=>run('round','--generation','0'),fails(/generation/));
  assert.equal((await history.list()).at(-1).id,restore.id);
  assert.throws(()=>run('finish',done.to,'不能跨越','--generation',generation,'--title','写作'),fails(/跨越/));
  const next=run('round','--generation',generation);
  assert.equal(next.baseKind,'restore');
  assert.equal(next.from,restore.id);
  assert.equal(next.previous,null);
  assert.deepEqual(next.changes.map(c=>c.path),['新手记.md']);
  const after=run('finish',...argsFor(next,[reply(generation).message.id]));
  const timeline=run('timeline').snapshots;
  assert.equal(after.from,restore.id);
  assert.deepEqual(timeline.at(-1).session,after);
  assert.equal(timeline.find(e=>e.id===restore.id).session,undefined);
  assert.deepEqual(timeline.filter(e=>e.session).map(e=>e.id),[done.to,after.to]);
});
