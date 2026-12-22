'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {openWork,positionOf,locate} = require('../skills/penn-review/scripts/penn.cjs');
const {openHistory} = require('../skills/penn-review/scripts/history.cjs');

async function setup(t) {
  const base=path.resolve(__dirname,'../dist');
  await fs.mkdir(base,{recursive:true});
  const root=await fs.mkdtemp(path.join(base,'test-history-'));
  t.after(async()=>{
    assert.equal(path.dirname(root),base);
    assert.match(path.basename(root),/^test-history-[A-Za-z0-9]+$/);
    assert(!(await fs.lstat(root)).isSymbolicLink());
    await fs.rm(root,{recursive:true,force:true});
  });
  const file=rel=>path.join(root,rel);
  const write=async(rel,data)=>{
    await fs.mkdir(path.dirname(file(rel)),{recursive:true});
    await fs.writeFile(file(rel),data);
  };
  const history=openHistory(root,openWork);
  return {root,file,write,history};
}

test('整库按原始字节留稿并复用附件，重命名、空目录、删除和还原均可回看',async t=>{
  const {history,root,write,file}=await setup(t);
  assert.deepEqual(await history.list(),[]);
  assert.deepEqual(await history.currentThreads(),[]);
  assert.deepEqual(await fs.readdir(root),[]);
  const image=Buffer.from([0xff,0x00,0x01,0x0a]);
  const original='\uFEFF第一段\r\n第二段\r\n';
  await write('文稿/序.md',original);
  await write('附件/图.png',image);
  await write('图.canvas','{}');
  await write('.obsidian/config.json','foo');
  await write('文稿/.hidden','ignored');
  await write('.trash/丢弃.md','foo');
  await fs.mkdir(file('空目录'));
  const a=await history.capture('起始');
  assert.deepEqual(Object.keys(a.files).sort(),['图.canvas','文稿/序.md','附件/图.png']);
  assert(a.folders.includes('空目录'));
  assert.equal((await history.bytes(a.files['文稿/序.md'])).toString(),original);
  assert.deepEqual(await history.bytes(a.files['附件/图.png']),image);
  assert.deepEqual(await history.threads(a),[]);
  await write('.obsidian/config.json','bar');
  assert.deepEqual(await history.capture('无变化'),a);
  await fs.rename(file('文稿/序.md'),file('文稿/第一章.md'));
  await fs.unlink(file('图.canvas'));
  const b=await history.capture('移动');
  assert.equal(b.parent,a.id);
  assert.equal(b.files['文稿/第一章.md'],a.files['文稿/序.md']);
  assert.equal(b.files['图.canvas'],undefined);
  await fs.rename(file('文稿/第一章.md'),file('文稿/序.md'));
  await write('图.canvas','{}');
  const c=await history.capture('恢复');
  assert.deepEqual(c.files,a.files);
  assert.equal(c.parent,b.id);
  const reopen=openHistory(root,openWork);
  assert.deepEqual(await reopen.read(a.id),a);
  assert.deepEqual(await reopen.list(),[a,b,c].map(({id,at,reason})=>({id,at,reason})));
  assert.equal((await fs.readdir(file('.penn/history/objects'))).length,4); // three files + []
  assert.equal((await fs.readdir(file('.penn/history/snapshots'))).length,2);
});

test('正文不变也能还原嵌套作品的批注、问答、试改、采纳、撤销，绝不读取未来的讨论',async t=>{
  const {history,root,write,file}=await setup(t);
  const book='小说', note='章.md', name=book+'/'+note;
  const text='原词在这里', changed='新词在这里';
  await write(name,text);
  await write('小说/设定.md','设定甲');
  await write('全作.md','背景');
  const work=openWork(file(book));
  const snapshots=[];
  async function keep(reason) { snapshots.push(await history.capture(reason)); }
  await keep('起始');
  await openWork(root).create({path:'全作.md',text:'背景',from:0,to:0,body:'背景'});
  const thread=await work.create({path:note,text,from:0,to:2,body:'换个词'});
  await keep('批注');
  const q=await work.respond({id:thread.id,kind:'question',version:thread.version,
    parent:thread.messages[0].id,body:'几个字？'});
  await keep('追问');
  const r=await work.reply({id:q.id,parent:q.messages.at(-1).id,body:'两个字。'});
  await keep('补答');
  const ai=await work.respond({id:r.id,parent:r.messages.at(-1).id,version:thread.version,
    kind:'candidate',body:'候选',basis:[{path:'设定.md',quote:'设定甲'}]});
  const candidate=ai.messages.at(-1).id;
  await keep('候选');
  await work.record(ai,{kind:'edit',candidate,body:'新词'});
  await keep('试改');
  const before=positionOf(text,0,2), position=positionOf(changed,0,2);
  const decision={candidate,body:'新词',original:'原词',insert:'新词'};
  await write(name,changed);
  await work.record(ai,{kind:'accept',before,position,...decision});
  await keep('采纳');
  await write(name,text);
  await work.record(ai,{kind:'undo',before:position,position:before,...decision});
  await keep('撤销');
  assert.equal((await history.list()).length,8);
  const current=await history.currentThreads();
  assert.equal(current.find(t=>t.path==='全作.md').workRoot,'');
  assert.equal(current.find(t=>t.path===name).workRoot,book);
  await write(name,'将来');
  await fs.rename(file('小说/.penn'),file('小说/.old')); // replay without a live thread source
  const reopen=openHistory(root,openWork);
  for(const i of [6,1,3,0,5,7,2,4]) {
    const s=await reopen.read(snapshots[i].id);
    const source=(await reopen.bytes(s.files[name])).toString();
    const all=await reopen.threads(s);
    const one=all.find(th=>th.path===name);
    assert.equal(source,i===6?changed:text);
    if (!i) { assert.deepEqual(all,[]); continue; }
    assert.equal(one.messages.length,Math.min(i,4));
    assert.equal(one.messages.at(-1).kind,['comment','question','reply','candidate'][Math.min(i,4)-1]);
    assert.equal(one.trials?.[candidate],i>=5?'新词':undefined);
    assert.equal(one.actions?.length||0,Math.max(0,i-4));
    assert.equal(one.adopted?.kind,i===6?'accept':undefined);
    assert.deepEqual(locate(one,source),{from:0,to:2});
    if(i>=4) assert.deepEqual(one.messages.at(-1).basis.map(b=>b.path),[name,'小说/设定.md']);
  }
});

test('并发留稿只有一个后继，忽略未完成写入，重开时遇到损坏明确报错',async t=>{
  const {history,root,write,file}=await setup(t);
  await write('文.md','开头');
  const a=await history.capture();
  await write('文.md','第二稿');
  await write('.penn/history/timeline/.000000000002.json.pending','{');
  await write('.penn/threads/'+randomUUID()+'/.start.json.pending','{');
  const copies=await Promise.all(Array.from({length:4},()=>openHistory(root,openWork).capture('第二稿')));
  for(const b of copies) {
    assert.equal(b.id,copies[0].id);
    assert.equal(b.parent,a.id);
    assert.deepEqual(await history.threads(b),[]);
  }
  assert.equal((await history.list()).length,2);
  const key=copies[0].files['文.md'];
  await write('.penn/history/objects/'+key,'不一致');
  await assert.rejects(()=>history.bytes(key),/校验失败/);
  await assert.rejects(()=>history.capture(),/校验失败/);
  await fs.rename(file('.penn/history/timeline/'+a.id),file('.penn/history/timeline/.old'));
  await assert.rejects(()=>history.list(),/不连续/);
});

test('读稿期间发生新回复和手改时重试同一时点，损坏的讨论不能静默丢失',async t=>{
  const {root,file,write}=await setup(t);
  await write('文.md','正文');
  const work=openWork(root);
  const th=await work.create({path:'文.md',text:'正文',from:0,to:1,body:'先问'});
  let updated=false;
  const during=()=>({
    async get(id) {
      const thread=await work.get(id);
      if(!updated) {
        updated=true;
        await write('文.md','正文补写');
        await work.reply({id,parent:thread.messages.at(-1).id,body:'再问'});
      }
      return thread;
    }
  });
  const history=openHistory(root,during);
  const s=await history.capture('同时修改');
  assert.equal((await history.bytes(s.files['文.md'])).toString(),'正文补写');
  assert.equal((await history.threads(s))[0].messages.length,2);
  const current=await work.get(th.id);
  await work.reply({id:th.id,parent:current.messages.at(-1).id,body:'最后一问'});
  await fs.unlink(file('.penn/threads/'+th.id+'/'+th.messages[0].id+'.json'));
  await assert.rejects(()=>history.capture(),/不连续/);
  await fs.unlink(file('.penn/threads/'+th.id+'/start.json'));
  await assert.rejects(()=>history.capture(),/起始记录/);
  assert.equal((await history.list()).length,1);
});

test('大附件复用缓存，更新内容、丢失对象和损坏对象会被发现',async t=>{
  const {file,write,history}=await setup(t);
  const image=Buffer.alloc(256*1024,1);
  await write('图.png',image);
  const first=await history.capture();
  const key=first.files['图.png'];
  const dest=file('.penn/history/objects/'+key);
  const read=fs.readFile;
  const seen=[];
  t.mock.method(fs,'readFile',async(...args)=>{
    if(args[0]===dest || args[0]===file('图.png')) seen.push(args[0]);
    return read(...args);
  });
  await write('说明.md','初稿');
  assert.equal((await history.capture()).files['图.png'],key);
  assert.deepEqual(seen,[]);
  await fs.unlink(dest);
  await history.capture();
  assert.deepEqual(await fs.readFile(dest),image);
  await write('图.png',Buffer.alloc(256*1024,2));
  const next=(await history.capture()).files['图.png'];
  assert.notEqual(next,key);
  await write('.penn/history/objects/'+next,'坏数据');
  await assert.rejects(()=>history.capture(),/校验失败/);
});

test('只允许合法历史对象和快照编号',async t=>{
  const {history}=await setup(t);
  await history.capture();
  await assert.rejects(()=>history.bytes('../可见.md'),/标识无效/);
  await assert.rejects(()=>history.read('../可见.md'),/编号无效/);
});

test('目录链接不进入作品，拒绝向链接的历史目录写入',async t=>{
  const {root,file,write,history}=await setup(t);
  await write('.outside/外部.md','外部');
  await write('可见.md','可见');
  try { await fs.symlink(file('.outside'),file('链接'),'junction'); }
  catch(e) {
    if(e.code==='EPERM') return t.skip('当前环境不允许创建测试目录链接');
    throw e;
  }
  const s=await history.capture();
  assert.deepEqual(Object.keys(s.files),['可见.md']);
  assert(!s.folders.includes('链接'));
  await fs.rename(file('.penn/history'),file('.penn/old'));
  await fs.symlink(file('.outside'),file('.penn/history'),'junction');
  await assert.rejects(()=>openHistory(root,openWork).capture(),/真实目录/);
  assert.deepEqual(await fs.readdir(file('.outside')),['外部.md']);
});
