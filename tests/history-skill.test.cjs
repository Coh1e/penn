'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const {execFileSync} = require('node:child_process');
const {openWork,positionOf,checkBasis} = require('../skills/penn-review/scripts/penn.cjs');
const {openHistory} = require('../skills/penn-review/scripts/history.cjs');
const cli = path.resolve(__dirname,'../skills/penn-review/scripts/review.cjs');
const name = '第二章 车站.md';
const initial = '班车到了站台。\n\n我拍了一张很糊的。';

async function setup(t) {
  const dist = path.resolve(__dirname,'../dist');
  await fs.mkdir(dist,{recursive:true});
  const root = await fs.mkdtemp(path.join(dist,'test-history-skill-'));
  t.after(async()=>{
    assert.equal(path.dirname(await fs.realpath(root)),await fs.realpath(dist));
    await fs.rm(root,{recursive:true,force:true});
  });
  const run = (cmd,...args)=>JSON.parse(execFileSync(process.execPath,[cli,cmd,root,...args],
    {encoding:'utf8',stdio:'pipe'}));
  const write = (file,text)=>fs.writeFile(path.join(root,file),text);
  return {root,run,write,history:openHistory(root,openWork),work:openWork(root)};
}

test('按 ID 和时刻回看，正文相同的四个时点也能区分批注、回答和试改',async t=>{
  const {run,history,work,write} = await setup(t);
  const old = await history.capture('尚未写第二章');
  await write(name,'\uFEFF'+initial.replace(/\n/g,'\r\n'));
  const start = await history.capture('开始');
  const from = initial.indexOf('糊的'), to = from+2;
  const q = await work.create({path:name,text:initial,from,to,body:'换两个字'});
  const asked = await history.capture('批注');
  const response = await work.respond({id:q.id,parent:q.messages[0].id,version:q.version,
    kind:'candidate',body:'难看'});
  const replied = await history.capture('候选');
  const candidate = response.messages.at(-1).id;
  await work.record(response,{kind:'edit',candidate,body:'闭眼'});
  const trial = await history.capture('试改');
  const changed = initial.replace('糊的','闭眼');
  await write(name,changed);
  const before = positionOf(initial,from,to), position = positionOf(changed,from,to);
  const decision = {candidate,body:'闭眼',insert:'闭眼',original:'糊的',before,position};
  await work.record(response,{kind:'accept',...decision});
  const accepted = await history.capture('采纳');
  await write(name,initial);
  await work.record(response,{kind:'undo',...decision,before:position,position:before});
  const undone = await history.capture('撤销');
  await write('新设定.md','新秘密');
  await history.capture('与第二章无关');
  const beforeQueries = await history.list();
  const empty = run('at',old.id,name);
  assert.equal(empty.exists,false);
  assert.equal(empty.manuscript,null);
  assert.deepEqual(empty.threads,[]);
  assert.deepEqual(run('at',start.id,name).threads,[]);
  const comment = run('at',asked.at,name);
  assert.equal(comment.snapshot.id,asked.id);
  assert.equal(comment.manuscript,initial);
  assert.deepEqual(comment.threads[0].messages.map(m=>m.kind),['comment']);
  assert.deepEqual(comment.threads[0].current,{from,to});
  assert(!JSON.stringify(comment).includes('难看'));
  assert(!run('at',asked.id).files.includes('新设定.md'));
  const pair = run('compare',asked.id,replied.id,name);
  assert.equal(pair.textChanged,false);
  assert.equal(pair.discussionChanged,true);
  assert.equal(pair.after.threads[0].messages.at(-1).body,'难看');
  assert.equal(pair.after.threads[0].trials,undefined);
  const edit = run('at',trial.id,name);
  assert.equal(edit.threads[0].trials[candidate],'闭眼');
  assert.equal(edit.threads[0].adopted,undefined);
  const adopt = run('compare',accepted.id,'now',name);
  assert(adopt.textChanged && adopt.discussionChanged);
  assert.equal(adopt.before.manuscript,changed);
  assert.equal(adopt.before.threads[0].adopted.body,'闭眼');
  assert.equal(adopt.after.threads[0].adopted,undefined);
  assert.equal(adopt.after.manuscript,initial);
  const timeline = run('timeline',name).snapshots;
  assert.deepEqual(timeline.map(s=>s.id),[start,asked,replied,trial,accepted,undone].map(s=>s.id));
  assert.deepEqual(timeline.map(s=>s.textChanged),[true,false,false,false,true,true]);
  assert.deepEqual(run('timeline',name,'--until',asked.id).snapshots,timeline.slice(0,2));
  assert.deepEqual(await history.list(),beforeQueries);
});

test('子目录批注和纯手稿可追溯。路径失效不借用现稿，时间必须明确',async t=>{
  const {root,write,history,run} = await setup(t);
  const sub = path.join(root,'故事');
  await fs.mkdir(sub);
  const file = '故事/'+name;
  await write(file,initial);
  const start = await history.capture('只有正文');
  const work = openWork(sub);
  await work.create({path:name,text:initial,from:0,to:1,body:'谁在讲？'});
  const author = await history.capture('子目录批注');
  assert.equal(run('at',author.id,file).threads[0].path,file);
  const pair = run('compare',start.id,'now',file);
  assert.equal(pair.after.threads[0].messages[0].body,'谁在讲？');
  await fs.rename(path.join(root,file),path.join(root,name));
  const moved = await history.capture('移动');
  await write(file,'后来的故事');
  assert.equal(run('at',moved.id,file).exists,false);
  assert.equal(run('at',moved.id,name).manuscript,initial);
  assert.equal(run('timeline',file).snapshots.at(-1).exists,false);
  assert.throws(()=>run('at','2001-01-01T00:00:00Z',name),/没有快照/);
  assert.throws(()=>run('at','2026-12-20T12:00',name),/时区/);
  assert.throws(()=>run('at','now',name),/快照/);
  assert.throws(()=>run('at',start.id,'../越界.md'),/相对/);
  assert.throws(()=>run('compare',start.id,'now','.penn/README.md'),/相对/);
});

test('跨文件候选只复核门灯规则和已引用的视野，忽略未引用段落',async t=>{
  const {root,write,work,run} = await setup(t);
  const chapter = '正文/第二章.md', shop = '设定/裁缝铺.md';
  for (const file of [chapter,shop]) {
    await fs.mkdir(path.dirname(path.join(root,file)));
    await write(file,file === chapter ? '那天我没戴眼镜，远处的光都是糊的。门灯亮着。' : '巷口的车站。有人等门，开白的。没人等门，开黄的。');
  }
  const text = await work.source(chapter), rules = await work.source(shop);
  const from = text.indexOf('门灯亮着'), to = from+4;
  const q = await work.create({path:chapter,text,from,to,body:'试写雨中的门灯'});
  const rule = '有人等门，开白的。没人等门，开黄的。';
  const vision = '那天我没戴眼镜，远处的光都是糊的。';
  const reply = await work.respond({id:q.id,parent:q.messages[0].id,version:q.version,
    kind:'candidate',body:'白光晕开一片',basis:[{path:shop,quote:rule},{path:chapter,quote:vision}]});
  const candidate = reply.messages.at(-1);
  const warnings = ()=>run('list',chapter,'--all').threads[0].basisWarnings;
  await write(shop,rules.replace('巷口的车站','巷口那座车站'));
  assert.deepEqual(warnings(),[]);
  const modified = text.replace(vision,'那天我戴了眼镜。');
  assert.deepEqual((await checkBasis(work,q,candidate,modified)).map(x=>x.path),[chapter]);
  assert.deepEqual(await checkBasis(work,q,candidate,text.replace('门灯亮着','灯亮了')),[]);
  await write(shop,rules.replace(rule,'有人等门，开黄的。'));
  const changes = warnings();
  assert.equal(changes.length,1);
  assert.equal(changes[0].path,shop);
  assert.equal(changes[0].quote,rule);
  assert.equal(changes[0].candidate,candidate.id);
  await fs.rename(path.join(root,shop),path.join(root,'旧设定.md'));
  assert.match(warnings()[0].reason,/无法读取/);
  assert.equal(await work.source(chapter),text);
});
