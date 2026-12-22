'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {makeChanges}=require('../plugin/changes.js');

const id=n=>String(n).padStart(12,'0');
const chapter='正文/第二章.md',note='手记/雨夜.md',other='正文/第三章.md';
const message=(n,role,kind)=>({id:'m'+n,role,kind,body:'内容'+n,at:new Date(n*1000).toISOString()});
const thread=(...messages)=>({id:'雨夜',workRoot:'',path:chapter,messages});
const round=(from,aiFrom,to)=>({schema:2,from:id(from),aiFrom:id(aiFrom),to:id(to)});

// Model list() separately from read(). Only the headers carry evidence
// about intermediate editor changes when comparing the whole interval.
function timeline() {
  const entries=[],snapshots=new Map();
  function add(files,threads=[],extra={}) {
    const n=entries.length+1,entry={id:id(n),reason:'写作',...extra};
    entries.push(entry);
    snapshots.set(entry.id,{...entry,parent:n===1?null:id(n-1),files,folders:[],threads:JSON.stringify(threads)});
  }
  const changes=makeChanges({
    read:async key=>snapshots.get(key),
    threads:async snapshot=>JSON.parse(snapshot.threads),
    bytes:async text=>Buffer.from(text),
  });
  return {add,single:n=>changes(id(n)),whole:session=>changes(session.to,session,entries)};
}

test('旧轮末稿作为新轮基线，整轮净变化和末稿相邻变化分别缓存，回应按时间区分',async()=>{
  const {add,single,whole}=timeline();
  const old=message(1,'ai','answer'),pending=message(2,'ai','question');
  const reply=message(3,'author','reply'),candidate=message(4,'ai','candidate');
  const initial={[chapter]:'旧稿',[other]:'不动'};
  const writing={...initial,[chapter]:'补写',[note]:'只写光晕'};
  add(initial);
  add(initial,[thread(old)]);
  add(writing,[thread(old,pending)],{edited:{[chapter]:writing[chapter]}});
  add(writing,[thread(old,pending,reply)]);
  add({...writing,[other]:'同期落盘'},[thread(old,pending,reply,candidate)]);
  assert.equal((await single(1)).baseline,true);
  const legacy=await whole({from:'0',to:id(2)});
  assert.equal(legacy.base,id(1));
  assert.deepEqual(legacy.messages.map(m=>m.id),[old.id]);
  const final=await single(5);
  assert.equal(final.base,id(4));
  assert.deepEqual(final.messages.map(m=>[m.id,m.source]),[[candidate.id,'single']]);
  assert.deepEqual(final.items.map(t=>t.path).sort(),[chapter,other].sort());
  const session=round(2,4,5);
  const delta=await whole(session);
  assert.equal(delta.base,id(2));
  assert.deepEqual(Object.fromEntries(delta.items.map(t=>[t.path,[t.kind,t.source]])),{
    [chapter]:['edit','author'],[note]:['add','unknown'],[other]:['edit','concurrent'],
  });
  assert.deepEqual(delta.messages.map(m=>[m.id,m.source]),[
    [pending.id,'prior'],[reply.id,'prior'],[candidate.id,'round'],
  ]);
  assert.equal(delta.messages[0].answered,true);
  assert.equal(delta.messages[2].adopted,false);
  assert.equal((await single(3)).messages[0].answered,false);
  assert.equal((await single(5)).base,id(4));
  assert.equal((await whole(session)).base,id(2));
});

test('作者标记仅适用于本轮内经编辑器确认且仍与最终版本相符的内容',async()=>{
  const {add,single,whole}=timeline();
  add({[chapter]:'起点',[other]:'原稿'});
  const edited={[chapter]:'手写',[other]:'手写二'};
  add(edited,[],{edited});
  const files={...edited,[chapter]:'外部修改'};
  add(files);
  add(files,[thread(message(1,'ai','answer'))]);
  assert.ok((await single(2)).items.every(t=>t.source==='author'));
  const delta=await whole(round(1,3,4));
  assert.deepEqual(Object.fromEntries(delta.items.map(t=>[t.path,t.source])),{
    [chapter]:'unknown',[other]:'author',
  });
});

test('恢复带回的旧对话不算新回应，恢复后的整轮不继承恢复前的作者证据',async()=>{
  const {add,single,whole}=timeline();
  const old=message(1,'ai','candidate'),fresh=message(2,'ai','question');
  const files={[chapter]:'恢复目标'},edited={[chapter]:'同样的字'};
  add(files,[thread(old)]);
  add(edited,[],{edited});
  add(files,[thread(old)],{reason:'恢复',restoredFrom:id(1)});
  add(edited,[thread(old)]);
  add(edited,[thread(old,fresh)]);
  const restored=await single(3);
  assert.equal(restored.restoredFrom,id(1));
  assert.equal(restored.items[0].source,'restore');
  assert.deepEqual(restored.messages,[]);
  const delta=await whole({...round(3,4,5),baseKind:'restore'});
  assert.equal(delta.base,id(3));
  assert.equal(delta.items[0].source,'unknown');
  assert.deepEqual(delta.messages.map(m=>[m.id,m.source]),[[fresh.id,'round']]);
});

test('末尾换段纯插入只摘新段，前文留在独立上下文中',async()=>{
  const {add,single}=timeline();
  add({[chapter]:'上一句。'});
  add({[chapter]:'上一句。\n\n新段'});
  const [item]=(await single(2)).items;
  assert.equal(item.editMode,'insert');
  assert.equal(item.excerpt,'新段');
  assert.equal(item.context,'上一句。');
  assert.equal(item.prior,'');
});

test('应答时作品移动不会把原有的消息再算一次',async()=>{
  const {add,whole}=timeline(),old=message(1,'ai','answer'),fresh=message(2,'ai','question');
  const files={[chapter]:'初稿'};
  add(files,[thread(old)]);
  add(files,[{...thread(old,fresh),workRoot:'新目录'}]);
  const delta=await whole(round(1,1,2));
  assert.deepEqual(delta.messages.map(m=>m.id),[fresh.id]);
});
