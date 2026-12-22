'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {openWork,isPending} = require('../skills/penn-review/scripts/penn.cjs');
const cli = path.resolve(__dirname,'../skills/penn-review/scripts/review.cjs');
const name = '公筷.md';

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'penn-deferred-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const bytes = await fs.readFile(path.resolve(__dirname,'../fixtures',name));
  const text = bytes.toString(), from = text.lastIndexOf('父亲');
  const filename = path.join(root,name);
  await fs.writeFile(filename,bytes);
  const work = openWork(root);
  const create = (body='这里重复吗？试着换个说法。')=>work.create({path:name,text,from,to:from+2,body});
  const run = (cmd,...args)=>JSON.parse(execFileSync(process.execPath,[cli,cmd,root,...args],
    {encoding:'utf8',stdio:'pipe'}));
  return {root,filename,bytes,work,create,run};
}

function response(thread,kind='answer',body='这里重复点明父亲。') {
  return {id:thread.id,parent:thread.messages.at(-1).id,version:thread.version,kind,body};
}

test('只答疑后重开，普通回答已完成，混合批注可直接续写，纯试写保持原样',async t=>{
  const {create,run,filename,bytes,work}=await setup(t);
  const mixed=await create(), question=await create('这里重复吗？'), draft=await create('只写一个动作。');
  const answer = (a,...extra)=>run('respond',a.id,a.messages[0].id,a.version,'answer','前文已经提到父亲。',
    '--basis',name,'父亲走后的第一个除夕',...extra).message;
  assert.equal(answer(question).deferCandidate,undefined);
  const saved=answer(mixed,'--defer-candidate');
  assert.equal(saved.deferCandidate,true);
  assert.equal(saved.basis[1].quote,'父亲走后的第一个除夕');
  assert.equal(answer(mixed,'--defer-candidate').id,saved.id);
  assert.throws(()=>answer(mixed),/已被处理/);
  const {threads,warnings}=run('list',name);
  assert.deepEqual(warnings,[]);
  assert.equal(threads.length,2);
  const pending=threads.find(a=>a.id===mixed.id);
  assert.deepEqual(pending.messages.at(-1),saved);
  await assert.rejects(work.respond(response(pending)),/已回答/);
  const candidate=run('respond',pending.id,saved.id,pending.version,'candidate','窗边').message;
  assert.equal(candidate.parent,saved.id);
  assert.deepEqual(run('list').threads.map(a=>a.id),[draft.id]);
  assert.equal(run('list',name,'--all').threads.length,3);
  assert.deepEqual((await work.get(mixed.id)).messages.map(m=>m.kind),['comment','answer','candidate']);
  assert.deepEqual(await work.get(draft.id),draft);
  assert.deepEqual(await fs.readFile(filename),bytes);
});

test('待试写时允许追问，等作者补答后再给候选',async t=>{
  const {create,work}=await setup(t);
  const a=await work.respond({...response(await create()),deferCandidate:true});
  const b=await work.respond(response(a,'question','用他常坐的地方指代可以吗？'));
  assert.equal(isPending(b),false);
  await assert.rejects(work.respond(response(b,'candidate','窗边')),/已被处理/);
  const c=await work.reply({id:b.id,parent:b.messages.at(-1).id,body:'可以，他坐在窗边。'});
  assert.equal(isPending(c),true);
  const d=await work.respond(response(c,'candidate','窗边'));
  assert.equal(isPending(d),false);
  assert.deepEqual(d.messages.map(m=>m.kind),['comment','answer','question','reply','candidate']);
});

test('作者补充要求或原稿变化后，不续写过期请求',async t=>{
  const {create,work,filename,bytes}=await setup(t);
  const a=await work.respond({...response(await create()),deferCandidate:true});
  const stale=response(a,'candidate','窗边');
  await fs.appendFile(filename,'\n又一段。');
  await assert.rejects(work.respond(stale),/原稿已变化/);
  await fs.writeFile(filename,bytes);
  const b=await work.reply({id:a.id,parent:stale.parent,body:'不用试写了，只说说原句好在哪里？'});
  await assert.rejects(work.respond(stale),/有新回复/);
  const c=await work.respond(response(b,'answer','重复称呼能强调这双筷子的归属。'));
  assert.equal(isPending(c),false);
});

test('仅回答可保留试写，拒绝错误参数及损坏的标志',async t=>{
  const {root,create,run,work}=await setup(t);
  const a=await create();
  for (const kind of ['candidate','question']) {
    await assert.rejects(work.respond({...response(a,kind),deferCandidate:true}),/只有回答/);
  }
  const answer=(...args)=>run('respond',a.id,a.messages[0].id,a.version,'answer','有重复。',...args);
  assert.throws(()=>answer('--defer-candidate','--defer-candidate'),/只能使用一次/);
  assert.throws(()=>answer('--defer-candidate','--basis',name),/--basis/);
  assert.deepEqual(await work.get(a.id),a);
  const m=answer('--defer-candidate').message;
  const file=path.join(root,'.penn','threads',a.id,m.parent+'.json');
  const record=JSON.parse(await fs.readFile(file,'utf8'));
  record.message.deferCandidate='true';
  await fs.writeFile(file,JSON.stringify(record));
  await assert.rejects(work.get(a.id),/保留试写/);
});
