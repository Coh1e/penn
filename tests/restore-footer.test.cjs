'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const tick=()=>new Promise(done=>setImmediate(done));
const deferred=()=>{let resolve;const promise=new Promise(fn=>{resolve=fn;});return {promise,resolve};};

// Drive the asynchronous state owner independently of the Obsidian GUI tests.
function setup(compare) {
  const api={},notices=[];
  class RestoreFooter {
    constructor(frame,events){Object.assign(this,events);this.root=frame;this.restore={disabled:true};}
    ready(delta,warning){this.delta=delta;this.warning=warning;this.restore.disabled=false;}
    busy(){this.loading();}
    loading(){this.restore.disabled=true;}
    close(){this.closed=true;}
    error(e){this.failure=e;}
  }
  class Notice {constructor(message){notices.push(message);}}
  vm.runInNewContext(fs.readFileSync(require.resolve('../plugin/preview'),'utf8'),{
    module:api,require:()=>({RestoreFooter,Notice}),setTimeout,clearTimeout,
  });
  const calls=[];
  const plugin={
    travelSeq:0,editors:new Set(),app:{workspace:{}},activeNote:()=>({}),
    recorder:{
      record:async()=>{calls.push('capture');return {id:'26'};},
      capture:async()=>({id:'26'}),lock:()=>()=>calls.push('unlock')
    },
    restorer:{
      prepare:async target=>{calls.push('prepare');return {base:'26',target};},
      apply:async()=>{throw Error('must not apply');}
    },
  };
  const actions=new api.exports.RestoreActions(plugin,compare);
  const attach=id=>actions.attach({contentEl:{hasAttribute:()=>false}},
    {getClientRects:()=>[1]},{snap:{id},path:'第一章.md'});
  return {plugin,actions,attach,calls,notices};
}

test('底栏从全库现稿向目标比较，快速切换共用现稿且旧结果不能串入新页',async()=>{
  const slow=deferred();
  const {actions,attach,calls}=setup((_,base,target)=>{
    assert.equal(base.id,'26');
    return target.id==='23'?slow.promise:'仅一篇';
  });
  const a=attach('23');
  await tick();
  const b=attach('25');
  await tick();
  slow.resolve('两篇');
  await tick();
  assert(a.closed);
  assert.equal(a.delta,undefined);
  assert.equal(b.delta,'仅一篇');
  assert.deepEqual(calls,['capture']);
  await a.onRestore();
  assert.deepEqual(calls,['capture']);
  actions.stop();
});

test('准备恢复时另一进程发布了新快照，刷新范围且不写入',async()=>{
  const {plugin,attach,actions,calls}=setup((_,base,target)=>base.id+'→'+target.id);
  const footer=attach('23');
  await tick();
  assert.equal(footer.delta,'26→23');
  plugin.restorer.prepare=async target=>{
    plugin.recorder.record=async()=>({id:'27'});
    return {base:'27',target};
  };
  await footer.onRestore();
  assert.equal(footer.delta,'27→23');
  assert.match(footer.warning,/未执行恢复/);
  assert.deepEqual(calls,['capture','unlock']);
  assert.equal(actions.busy,false);
  actions.stop();
});

test('撤销只允许当前恢复记录，过期提示不得回滚刚写入的内容或讨论',async()=>{
  const {actions,calls,notices}=setup();
  const latest=actions.last={base:'25',target:'24'};
  await actions.undo({base:'26',target:'25'});
  assert.deepEqual(calls,[]);
  await actions.undo(latest);
  assert.equal(actions.last,null);
  assert.deepEqual(calls,['unlock']);
  assert.match(notices[0],/已有新变化，未执行撤销/);
  actions.stop();
});
