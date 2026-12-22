'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const api={};
vm.runInNewContext(fs.readFileSync(require.resolve('../plugin/panel'),'utf8'),{
  module:api,require:()=>({ItemView:class {}}),
});
const {HistoryPanel}=api.exports;
const tick=()=>new Promise(resolve=>setImmediate(resolve));

// Only the Obsidian element helpers and viewport events used in the rail.
function documentStub() {
  const doc={defaultView:{IntersectionObserver:class {
    constructor(cb){this.send=cb;}
    observe(){}
    unobserve(){}
    disconnect(){}
    visible(...rows){this.send(rows.map(target=>({target,isIntersecting:true})));}
  }}};
  doc.createElement=(tag,{text='',attr={},cls=''}={})=>({
    tag,className:cls,ownerDocument:doc,dataset:{},attr,scrollTop:0,clientHeight:200,children:[],
    get textContent(){return this.children.map(child=>child.textContent).join('')+text;},
    setText(value){text=value;},
    append(value){text+=value;},
    addClass(value){this.className=value;},
    empty(){text='';this.children=[];},
    createEl(tag,opts){const el=doc.createElement(tag,opts);this.insertBefore(el,null);return el;},
    createDiv(opts){return this.createEl('div',opts);},
    createSpan(opts){return this.createEl('span',opts);},
    setAttribute(k,v){attr[k]=v;},
    removeAttribute(k){delete attr[k];},
    get index(){return this.parent.children.indexOf(this);},
    get offsetTop(){return this.index*63;},
    get previousElementSibling(){return this.parent.children[this.index-1];},
    get nextElementSibling(){return this.parent.children[this.index+1]??null;},
    get firstElementChild(){return this.children[0]??null;},
    get lastElementChild(){return this.children.at(-1)??null;},
    remove(){if(this.parent)this.parent.children.splice(this.index,1);},
    insertBefore(el,next){el.remove();el.parent=this;this.children.splice(next?next.index:this.children.length,0,el);},
    scrollIntoView(){},
    click(){this.onclick();},
    focus(){doc.activeElement=this;},
    key(key){this.onkeydown({key,currentTarget:this,preventDefault(){},stopPropagation(){}});},
  });
  return doc;
}
const first={id:'1',path:'',kind:'baseline',at:'2026-12-20T21:04:31'};
const draft={id:'2',path:'正文/车站.md',kind:'edit',at:'2026-12-21T19:06:16'};
const note={...draft,path:'正文/病假条.md',kind:'discussion',ai:1,questions:1};
async function open(points,overrides={}) {
  const plugin={recorder:{},points:async()=>points,spotCount:async()=>1,changes:async()=>({items:[]}),...overrides};
  const panel=new HistoryPanel(null,plugin);
  panel.contentEl=documentStub().createElement('div');
  await panel.onOpen();
  return panel;
}

test('同一刻两篇平铺，键盘按文件切换，追加与迟到的标题保留选择和焦点',async()=>{
  const calls=[],points=[first,draft,note];
  const panel=await open(points,{timeMachine:(id,path)=>{calls.push([id,path]);panel.select(id,path);}});
  const {list}=panel;
  const [a,b,base]=list.children;
  assert.equal(list.children.length,3);
  assert.equal(a.children[0].textContent,'19:06');
  assert.equal(a.children[1].textContent,'病假条');
  assert.equal(a.lastElementChild.textContent,'AI 追问');
  assert.equal(panel.date.textContent,'12 月 21 日');
  b.click();
  assert.equal(b.attr['aria-current'],'true');
  b.key('ArrowUp');
  assert.deepEqual(calls,[['2',draft.path],['2',note.path]]);
  assert.equal(b.attr['aria-current'],undefined);
  points[2]={...note,title:'听见了吗？',summary:'确认谁先听见这句话。'};
  points.push({...draft,id:'3',restoredFrom:'1'});
  await panel.reload();
  assert.equal(list.children[1],a);
  assert.equal(list.ownerDocument.activeElement,a);
  assert.equal(a.attr['aria-current'],'true');
  assert.match(a.title,/确认谁先听见/);
  assert.equal(a.lastElementChild.textContent,'AI 追问听见了吗？');
  assert.equal(list.firstElementChild.lastElementChild.textContent,'从 12 月 20 日 21:04 恢复');
  panel.select(null);
  assert.equal(a.attr['aria-current'],undefined);
  list.scrollTop=base.offsetTop;
  list.onscroll();
  assert.equal(panel.date.textContent,'12 月 20 日');
});

test('仅加载靠近视口的改动，作者的纯正文变化不沿用上次 AI 回应',async()=>{
  const counted=[];
  const panel=await open([first,{...draft,title:'旧摘要'},note],{
    spotCount:async p=>{counted.push(p.path);return p.ai?1:3;},
    changes:async()=>({
      messages:[{role:'ai',path:note.path,body:'谁听见了？'}],
      items:[{path:note.path,excerpt:'另一篇'}, {path:draft.path,excerpt:'老林的筷子停了。'}],
    }),
  });
  assert.deepEqual(counted,[]);
  const [ai,edit]=panel.list.children;
  panel.observer.visible(edit);
  await tick();
  assert.deepEqual(counted,[draft.path]);
  assert.equal(edit.children[2].textContent,'3 处');
  assert.equal(edit.lastElementChild.textContent,'老林的筷子停了。');
  assert.doesNotMatch(edit.title,/旧摘要|谁听见|另一篇/);
  panel.observer.visible(ai);
  await tick();
  assert.equal(ai.children[2].textContent,'');
  assert.equal(ai.lastElementChild.textContent,'AI 追问谁听见了？');
});

test('关闭后重开侧栏，恢复当前只读页的篇目选择，不夺走焦点',async()=>{
  const panel=await open([first,draft,note]);
  const {plugin,contentEl}=panel;
  const doc=contentEl.ownerDocument;
  const reader=doc.createElement('div');
  reader.focus();
  plugin.machine={refreshSelection:()=>plugin.historyPanel.select(draft.id,draft.path)};
  await panel.onClose();
  const next=new HistoryPanel(null,plugin);
  next.contentEl=doc.createElement('div');
  await next.onOpen();
  assert.equal(next.list.children[1].attr['aria-current'],'true');
  assert.equal(next.list.children[0].attr['aria-current'],undefined);
  assert.equal(doc.activeElement,reader);
});

test('关闭或停用时光机后，迟到的列表不能重新占用侧栏',async()=>{
  const panel=await open([first,draft]);
  let finish;
  panel.plugin.points=()=>new Promise(resolve=>{finish=resolve;});
  const stale=panel.reload();
  panel.plugin.recorder=null;
  await panel.reload();
  finish([first,draft,note]);
  await stale;
  assert.match(panel.list.textContent,/启用全库时光机/);
  await panel.onClose();
  assert.equal(panel.plugin.historyPanel,null);
  assert.equal(panel.list.children.length,0);
});
