'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {renderOverview}=require('../plugin/overview');

// The same subset of Obsidian's DOM helpers used by the overview.
function element(tag,{text='',cls=''}={},parent){
  return {
    tag,cls,dataset:{},children:[],
    createEl(type,opts){const child=element(type,opts,this);this.children.push(child);return child;},
    createDiv(opts){return this.createEl('div',opts);},
    createSpan(opts){return this.createEl('span',opts);},
    setText(value){text=value;},
    remove(){parent.children=parent.children.filter(e=>e!==this);},
    get textContent(){return text+this.children.map(e=>e.textContent).join('');},
    find(name){return [...(this.cls.split(' ').includes(name)?[this]:[]),...this.children.flatMap(e=>e.find(name))];},
  };
}
const id=n=>String(n).padStart(12,'0');
const session={schema:2,title:'墙那边的声音',summary:'这一轮确认谁听见了声音。',
  from:id(17),aiFrom:id(19),to:id(21),baseKind:'session'};
const note='正文/饭桌.md';
const file={kind:'edit',path:note,source:'author',summary:'改写正文',prior:'筷子停了。',excerpt:'他停下脚步。'};
const ai={kind:'candidate',role:'ai',source:'round',path:note,thread:'a',body:'他放下筷子。'};
const question={...ai,kind:'question',thread:'b',body:'谁听见了？'};
const sample={id:id(21),base:id(17),items:[file,{kind:'add',path:'手记 · 冬至.md',source:'author',excerpt:'照片。'}],
  folders:[],messages:[ai,question],totals:{add:1,remove:0,edit:1,threads:2}};
function render(delta={},scope={}){
  const parent=element('div'),clicks=[];
  const pair={...sample,...delta};
  renderOverview(parent,pair,(path,thread)=>clicks.push([path,thread]),{
    entry:{...pair,at:'2026-12-21T20:42:00+08:00'},whole:true,session,setIcon:()=>{},
    showRound:()=>clicks.push('round'),...scope});
  const root=parent.children[0];
  return {root,clicks,find:name=>root.find(name)};
}

test('整轮包含作者改稿与手记，每条 AI 回应均从所属讨论进入',()=>{
  const {root,clicks,find}=render();
  assert.deepEqual(root.dataset,{snapshot:id(21),base:id(17),scope:'round',changed:'2'});
  assert.match(root.textContent,/上轮结束 #17本轮结束 #21/);
  assert.equal(find('ho-title')[0].textContent,session.title);
  assert.equal(find('ho-lead')[0].textContent,session.summary);
  assert.deepEqual(find('ho-cap').map(e=>e.textContent),['你的修改2 份文件','AI 的回应未写入正文']);
  assert.deepEqual(find('ho-kind').map(e=>e.textContent),['候选','追问']);
  assert.match(find('ho-event')[0].textContent,/正文 · 改写筷子停了。他停下脚步。/);
  assert.match(find('ho-event')[1].textContent,/资料 · 新增/);
  assert.match(find('ho-event')[2].textContent,/未采纳/);
  assert.match(find('ho-event')[3].textContent,/待你回答/);
  for(const b of find('ho-change'))b.onclick();
  assert.deepEqual(clicks,[[note,undefined],['手记 · 冬至.md',undefined],[note,'a'],[note,'b']]);
});

test('中间稿和单选末稿只展示相邻变化，不带后续摘要；可回到轮次',()=>{
  for(const n of [20,21]){
    const {root,find,clicks}=render({id:id(n),base:id(n-1),summary:session.summary,
      totals:{add:0,remove:0,edit:0,threads:1},items:[{kind:'discussion',path:note}],
      messages:[n===20?ai:question]}, {whole:false});
    assert.equal(root.dataset.scope,'point');
    assert.equal(root.dataset.base,id(n-1));
    assert.equal(root.dataset.changed,'0');
    assert.equal(find('ho-ai').length,0);
    assert(!root.textContent.includes(session.title));
    assert(!root.textContent.includes(session.summary));
    assert(!root.textContent.includes(n===20?question.body:ai.body));
    assert.equal(find('ho-event').length,1);
    find('ho-round')[0].onclick();
    assert.deepEqual(clicks,['round']);
  }
});

test('同名路径明确显示来源，作者不明的文件与同时修改的文件单列，已答复与已采纳按当时的记录展示',()=>{
  const {root,find}=render({
    items:[{...file,source:'unknown'},{...file,path:'资料/饭桌.md',source:'concurrent'}],
    messages:[{...ai,adopted:true},{...question,source:'prior',answered:true},{...question,kind:'reply',role:'author',body:'两人都听见了。'}]});
  assert(!root.textContent.includes('你的修改'));
  assert.equal(find('ho-sparkles')[0].find('ho-cap')[0].textContent,'AI 的回应1 条候选已采纳');
  assert.match(root.textContent,/文件变化/);
  assert.match(root.textContent,/处理期间的文件变化/);
  assert.match(root.textContent,/本次处理前的 AI 回应/);
  assert.match(root.textContent,/已采纳/);
  assert.match(root.textContent,/已答复/);
  assert.match(root.textContent,/你的批注与答复/);
  assert.deepEqual(find('ho-name').slice(0,2).map(e=>e.textContent),[note,'资料/饭桌.md']);
});

test('兼容旧摘要、首次留稿和恢复点，恢复旧讨论不会被当成本次 AI 回应',()=>{
  const legacy=render({},{session:{from:id(19),to:id(21),summary:'旧摘要'}});
  assert.match(legacy.root.textContent,/本轮起点 #19/);
  assert.match(legacy.root.textContent,/旧摘要/);
  const empty=render({id:id(1),base:id(1),baseline:true,total:6,items:[],messages:[]},{whole:false,session:null});
  assert.match(empty.root.textContent,/最初的全库留稿/);
  assert.match(empty.root.textContent,/6 份文件/);
  const restored=render({restoredFrom:id(4)},{whole:false,session:null});
  assert.match(restored.root.textContent,/从第 4 稿继续创作/);
  assert.equal(restored.find('ho-kind').length,0);
  assert(!restored.root.textContent.includes('你的修改'));
});

test('大范围变动按需加载全部路径，保留附件、移出文件和空目录',()=>{
  const many=Array.from({length:67},(_,i)=>({...file,kind:'remove',path:i+'.png',excerpt:'',prior:''}));
  const {find,root}=render({items:many,folders:[{path:'空目录',kind:'add'}],messages:[],
    totals:{add:0,edit:0,remove:many.length}});
  assert.equal(find('ho-change').length,3);
  for(let i=0;i<3;i++)find('ho-more')[0].onclick();
  assert.equal(find('ho-more').length,0);
  assert.deepEqual(find('ho-change').map(e=>e.dataset.path),many.map(f=>f.path));
  assert.match(root.textContent,/附件 · 移出/);
  assert.match(root.textContent,/空目录/);
});

test('新增段落保留上文，纯删除不误标新增，排版变化不带删改标记',()=>{
  const items=[
    {...file,summary:'新增 5 字',editMode:'insert'},
    {...file,path:'正文/灯.md',summary:'删去 3 字',editMode:'delete',prior:'灯灭了。',excerpt:''},
    {...file,path:'正文/门.md',summary:'调整排版',editMode:'format',prior:'大门',excerpt:'大门'},
  ];
  const {find}=render({items,messages:[]},{showRound:()=>assert.fail()});
  const excerpts=find('ho-excerpt');
  assert.equal(excerpts[0].textContent,file.prior+'　'+file.excerpt);
  assert.equal(excerpts[0].children[0].tag,'span');
  assert.equal(excerpts[1].children[0].tag,'del');
  assert.equal(excerpts[1].textContent,'灯灭了。');
  assert.equal(excerpts[2].textContent,'大门');
  assert.equal(find('ho-mark').length,1);
  assert.equal(find('ho-round').length,0);
});
