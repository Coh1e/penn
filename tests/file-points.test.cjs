'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs/promises');
const path=require('node:path');
const {openWork,withWriter}=require('../skills/penn-review/scripts/penn.cjs');
const {openHistory}=require('../skills/penn-review/scripts/history.cjs');
const {createRestorer}=require('../skills/penn-review/scripts/restore.cjs');
const {filePoints}=require('../skills/penn-review/scripts/points.cjs');
const {finish}=require('../skills/penn-review/scripts/session.cjs');
const cli=path.resolve(__dirname,'../skills/penn-review/scripts/review.cjs');
const serial=n=>String(n).padStart(12,'0');
const workDir='短篇集',a='甲/雨夜.md',b='乙/雨夜.md',material='手记.md';
const full=file=>workDir+'/'+file;
const fails=re=>error=>re.test(error.stderr);

test('全库一稿可有多行，正文和讨论合并，上一稿按完整路径追溯，缓存只读新增快照',async()=>{
  const first={[a]:'一',[b]:'二'},second={...first,[b]:'改二'},third={...second,[a]:'改一'};
  const thread=(...messages)=>({workRoot:'',id:'t',path:a,messages});
  const comment={id:'m1',role:'author',kind:'comment'};
  const ai={id:'m2',role:'ai',kind:'candidate'};
  const snapshots=[
    {files:first,threads:'empty',folders:['甲','乙']},
    {files:second,threads:'empty',folders:['甲','乙'],edited:{[b]:'改二'}},
    {files:third,threads:'comment',folders:['甲','乙','空目录'],reason:'AI 完成本轮'},
    {files:{[a]:third[a]},threads:'ai',folders:['甲']},
    {files:first,threads:'empty',folders:['甲','乙'],restoredFrom:serial(1)},
    {files:first,threads:'empty',folders:['甲','乙'],restoredFrom:serial(1)},
  ].map((s,i)=>({id:serial(i+1),at:new Date(i*1000).toISOString(),reason:'写作',...s}));
  const entries=snapshots.map(({id,at,reason,restoredFrom,edited})=>({id,at,reason,restoredFrom,edited}));
  entries[3].session={from:serial(1),to:serial(4),title:'不属于某一篇的旧标题'};
  let reads=0,discussions=0;
  const history={
    read:async id=>{reads++;return snapshots[Number(id)-1];},
    threads:async s=>{
      discussions++;
      return {empty:[],comment:[thread(comment)],ai:[thread(comment,ai)]}[s.threads];
    },
  };
  const get=n=>filePoints(__dirname,history,entries.slice(0,n));
  const [early,copy]=await Promise.all([get(3),get(3)]);
  assert.deepEqual(early,copy);
  assert.equal(reads,3);
  assert.equal(early.length,4);
  assert.deepEqual(early.map(r=>[r.path,r.base,r.kind,r.source]),[
    ['',null,'baseline','unknown'],[b,serial(1),'edit','author'],
    [a,serial(1),'edit','unknown'],['空目录',null,'folder','unknown'],
  ]);
  assert.equal(early[2].authors,1);
  assert.equal(early[2].threads,1);
  assert.equal(early[3].folderKind,'add');
  const all=await get(6);
  const p=(n,file)=>all.find(r=>r.id===serial(n)&&r.path===file);
  assert.equal(all.length,new Set(all.map(r=>r.id+'/'+r.path)).size);
  assert.equal(p(4,a).kind,'discussion');
  assert.equal(p(4,a).source,'ai');
  assert.equal(p(4,a).base,serial(3));
  assert.equal(p(4,a).ai,1);
  assert.equal(p(4,a).candidates,1);
  assert.equal(p(4,a).title,undefined);
  assert.equal(p(4,b).base,serial(2));
  assert.equal(p(4,b).kind,'remove');
  assert.equal(p(4,'空目录').folderKind,'remove');
  assert.equal(p(5,b).kind,'add');
  assert.equal(p(5,b).base,serial(4));
  assert.equal(p(5,a).ai,0);
  assert.equal(p(5,a).source,'restore');
  assert.equal(p(6,'').source,'restore');
  assert.deepEqual(await get(3),early);
  assert.equal(reads,6);
  assert.equal(discussions,4);
});

async function setup(t) {
  const dist=path.resolve(__dirname,'../dist');
  await fs.mkdir(dist,{recursive:true});
  const root=await fs.mkdtemp(path.join(dist,'test-file-points-'));
  t.after(async()=>{
    assert.equal(path.dirname(await fs.realpath(root)),await fs.realpath(dist));
    assert.match(path.basename(root),/^test-file-points-[A-Za-z0-9]+$/);
    await fs.rm(root,{recursive:true,force:true});
  });
  const dir=path.join(root,workDir),work=openWork(dir),history=openHistory(root,openWork);
  const write=async(file,text)=>{
    const filename=path.join(dir,file);
    await fs.mkdir(path.dirname(filename),{recursive:true});
    await fs.writeFile(filename,text);
  };
  const data=path.join(root,'.obsidian','plugins','penn','data.json');
  await fs.mkdir(path.dirname(data),{recursive:true});
  await fs.writeFile(data,JSON.stringify({history:true}));
  const run=(cmd,...args)=>JSON.parse(execFileSync(process.execPath,
    [cli,cmd,['respond','list'].includes(cmd)?dir:root,...args],{encoding:'utf8',stdio:'pipe'}));
  const begin=(file,gen='0')=>run('begin',full(file),'--generation',gen);
  const close=(scope,ids,title='夜里没开门')=>run('finish-file',scope.path,scope.aiFrom,'只留下脚步声。',
    '--from',scope.from,'--generation',scope.generation,'--title',title,'--replies',ids.join(','));
  const ask=async file=>work.create({path:file,text:await work.source(file),from:0,to:1,body:'留吗？'});
  const answer=(t,file=t.path,kind='answer')=>run('respond',t.id,t.messages.at(-1).id,
    t.version,kind,'留。','--generation','0','--file',file).message.id;
  const points=async()=>filePoints(root,history,await history.list());
  await write(a,'雨夜。');
  await write(b,'门外。');
  return {root,dir,work,write,history,run,begin,close,ask,answer,points,data};
}

test('逐篇串行处理，保留跨篇改稿及无批注资料，延迟发布的标题只绑定本篇最后一条 AI 时间点',async t=>{
  const {work,history,write,run,begin,close,ask,answer,points}=await setup(t);
  const first=await history.capture('首稿');
  await write(b,'门外有人。');
  await write(material,'暂时不开门。');
  const qa=await ask(a),qb=await ask(b);
  const A=begin(a);
  assert.equal(A.from,first.id);
  assert.equal(A.baseKind,'initial');
  assert.ok(A.changes.some(c=>c.path===full(material)&&c.after==='暂时不开门。'));
  assert.throws(()=>begin(b),fails(/先完成或取消/));
  assert.throws(()=>answer(qa,b),fails(/不属于/));
  assert.throws(()=>answer(qb),fails(/先完成或取消/));
  const receipt=answer(qa);
  assert.equal(answer(qa),receipt);
  const checkpoint=await history.capture('自动留稿');
  const resumed=begin(a);
  assert.equal(resumed.resumed,true);
  assert.equal(resumed.aiFrom,A.aiFrom);
  assert.deepEqual(resumed.replies.map(m=>m.id),[receipt]);
  assert.throws(()=>close(A,['错的回执']),fails(/回执不一致/));
  const uncaptained=await points();
  assert.equal(uncaptained.at(-1).title,undefined);
  await write(material,'后来改成楼下有光。');
  const done=close(A,[receipt]);
  assert.equal(done.point,checkpoint.id);
  assert.notEqual(done.point,done.to);
  const rows=await points();
  assert.deepEqual(rows.filter(r=>r.title).map(r=>[r.id,r.path,r.title]),[[checkpoint.id,full(a),done.title]]);
  assert.equal(rows.find(r=>r.id===done.to).source,'unknown');
  assert.equal(run('points',full(a),'--until',checkpoint.id).points.at(-1).title,undefined);
  assert.equal(run('points',full(a)).points.at(-1).title,done.title);
  const B=begin(b);
  assert.equal(B.from,first.id);
  assert.ok(B.changes.some(c=>c.path===full(b)&&c.after==='门外有人。'));
  assert.ok(B.changes.some(c=>c.path===full(material)&&c.after==='后来改成楼下有光。'));
  assert.deepEqual(close(A,[receipt]),done,'重试前篇不得结束下一篇');
  assert.throws(()=>begin(a),fails(/先完成或取消/));
  const receiptB=answer(qb,b,'question');
  const auto=await history.capture('自动留稿');
  await points();
  const next=close(B,[receiptB],'光从哪里来');
  assert.equal(next.to,auto.id);
  const updated=(await points()).at(-1);
  assert.equal(updated.title,next.title);
  assert.equal(updated.questions,1);
  assert.equal(updated.base,A.aiFrom);
  await work.reply({id:qa.id,parent:receipt,body:'再想想。'});
  const again=begin(a);
  assert.equal(again.from,done.to);
  assert.equal(again.previous.path,full(a));
  assert.equal(again.baseKind,'file');
  assert.throws(()=>run('cancel-file',full(b),again.aiFrom,'--generation','0'),fails(/核对/));
  assert.ok(run('cancel-file',full(a),again.aiFrom,'--generation','0').cancelled);
  assert.equal((await work.get(qa.id)).messages.at(-1).body,'再想想。');
});

test('旧摘要只作为确实得到回应那篇的参考，恢复使原流程失效且保留历史',async t=>{
  const {root,work,history,begin,ask,answer,points}=await setup(t);
  const initial=await history.capture('开始');
  const thread=await ask(a);
  await ask(b);
  const old=await history.capture('批注');
  answer(thread);
  const legacy=await finish(root,history,old.id,'旧版两篇的摘要','0',withWriter);
  assert.ok((await points()).every(p=>!p.title));
  const A=begin(a);
  assert.equal(A.baseKind,'legacy');
  assert.equal(A.from,legacy.to);
  const restorer=createRestorer(root,history,openWork);
  const restored=await restorer.apply(await restorer.prepare(initial.id));
  assert.throws(()=>begin(b),fails(/generation/));
  const B=begin(b,await work.generation());
  assert.equal(B.baseKind,'restore');
  assert.equal(B.from,restored.id);
  assert.deepEqual(B.discussions,[]);
  const rows=await points();
  assert.ok(rows.some(r=>r.source==='ai'&&r.id===legacy.to));
  assert.ok(rows.filter(r=>r.id===restored.id).every(r=>r.source==='restore'&&!r.ai&&!r.authors));
});

test('未启用或没有基线不建流程，其他写入者混入不同篇目时拒绝错误摘要',async t=>{
  const {work,history,data,begin,close,ask,answer,points}=await setup(t);
  assert.equal(begin(a).enabled,false);
  assert.deepEqual(await history.list(),[]);
  await history.capture('基线');
  await fs.writeFile(data,'{"history":false}');
  assert.equal(begin(a).enabled,false);
  await fs.writeFile(data,'{"history":true}');
  const qa=await ask(a),qb=await ask(b);
  const A=begin(a),receipt=answer(qa);
  await work.respond({id:qb.id,parent:qb.messages[0].id,version:qb.version,kind:'answer',body:'也留。'});
  assert.throws(()=>close(A,[receipt]),fails(/混入/));
  assert.ok((await points()).every(r=>!r.title));
});

test('一篇分次自动留稿只标末条，重新放回已有讨论不会重复计作新回应或抹掉旧标题',async t=>{
  const {root,dir,history,begin,close,ask,answer,points}=await setup(t);
  await history.capture('首稿');
  const first=await ask(a),second=await ask(a);
  const A=begin(a),r1=answer(first);
  const earlier=await history.capture('对话');
  const r2=answer(second);
  const later=await history.capture('对话');
  const done=close(A,[r1,r2]);
  assert.equal(done.point,later.id);
  const tagged=await points();
  assert.equal(tagged.find(r=>r.id===earlier.id).title,undefined);
  assert.equal(tagged.find(r=>r.id===later.id).title,done.title);
  // Move only this fixture's test discussion directory out of the inventory.
  const original=path.join(dir,'.penn'),hidden=path.join(dir,'.saved-for-test');
  assert.equal(path.dirname(path.dirname(await fs.realpath(original))),await fs.realpath(root));
  await fs.rename(original,hidden);
  await history.capture('暂存');
  await fs.rename(hidden,original);
  await history.capture('放回');
  const current=await points();
  assert.deepEqual(current.slice(0,tagged.length),tagged);
  assert.equal(current.at(-1).ai,0);
  assert.equal(current.at(-1).authors,0);
});
