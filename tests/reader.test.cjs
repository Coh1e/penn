'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {renderReader,differences,countSpots,copyPassage} = require('../plugin/reader');
const {wordDiff} = require('../plugin/placement');
const {locate,positionOf} = require('../skills/penn-review/scripts/penn.cjs');

// No dependency on the live editor, any markdown renderer or Obsidian APIs.
const textNode = text=>({nodeType:3,textContent:text,length:text.length});
function element(tag) {
  const el = {
    nodeType:1, tag, className:'', children:[], dataset:{}, events:{}, attrs:{},
    ownerDocument:{createElement:element,createTextNode:textNode},
    classList:{
      add(name) { el.className+=' '+name; },
      toggle(name,on) { if(on) this.add(name); },
      contains(name) { return el.className.split(' ').includes(name); },
    },
    get childNodes() { return this.children; },
    get textContent() { return this.children.map(c=>c.textContent).join(''); },
    set textContent(value) { this.children=[]; if(value)this.appendChild(textNode(value)); },
    appendChild(child) {
      child.parentNode=child.parentElement=this;
      child.previousSibling=this.children.at(-1);
      if(child.previousSibling)child.previousSibling.nextSibling=child;
      this.children.push(child);
    },
    matches(name) { return this.classList.contains(name.slice(1)); },
    closest(name) { return this.matches(name)?this:this.parentElement?.closest(name); },
    contains(node) { return node===this || !!node?.parentNode && this.contains(node.parentNode); },
    setAttribute(k,v) { this.attrs[k]=v; },
    addEventListener(k,v) { this.events[k]=v; },
    find(cls) {
      const self = this.className.split(' ').includes(cls) ? [this] : [];
      return self.concat(this.children.flatMap(c=>c.find?.(cls) || []));
    }
  };
  return el;
}

function thread(id,text,start,len=0) {
  return {id,...positionOf(text,start,start+len),messages:[
    {id:'m1',role:'author',kind:'comment',body:'旧问题'},
  ]};
}

function page(text,threads,options) {
  const root = element('div');
  const params={text,threads,locate,wordDiff,activeId:'x',...options};
  root.spots=renderReader(root,params).spots;
  assert.equal(root.spots.length,countSpots(params));
  return root;
}

function copy(root,text,startContainer=root,startOffset=0,endContainer=root,endOffset=root.childNodes.length) {
  const span={startContainer,startOffset,endContainer,endOffset,intersectsNode:()=>true,commonAncestorContainer:root};
  root.ownerDocument.getSelection=()=>({rangeCount:1,getRangeAt:()=>span});
  let result,prevented=false;
  copyPassage({clipboardData:{setData(type,value){assert.equal(type,'text/plain');result=value;}},
    preventDefault(){prevented=true;}},root,text);
  assert.ok(prevented);
  return result;
}

test('同一段在批注、候选、试改、采纳四个时点只显示当时的记录',()=>{
  const before='甲\n\n照片', now='甲\n\n照片又发了一遍';
  const t=thread('x',before,3,2);
  const absent=page(before,[]);
  assert.equal(absent.find('htm-card').length,0);
  const original=page(before,[t]);
  t.messages.push({id:'m2',role:'ai',kind:'candidate',body:'照片又发了',basis:[{path:'材料.md',quote:'母亲没存'}],
    decisions:[{path:'原稿.md',quote:'保留重复',reason:'节奏'}]});
  const proposed=page(before,[t]);
  t.trials={m2:'照片又发了一遍'};
  const trial=page(before,[t]);
  t.adopted={candidate:'m2',body:'照片又发了一遍'};
  t.position=positionOf(now,3,now.length);
  const adopted=page(now,[t]);
  assert.deepEqual(original.find('htm-body').map(e=>e.textContent),['旧问题']);
  assert.deepEqual(proposed.find('htm-body').map(e=>e.textContent),['旧问题','照片又发了']);
  assert.equal(proposed.find('htm-ref-text')[0].textContent,'母亲没存');
  assert.equal(proposed.find('htm-ref-text')[1].textContent,'保留重复');
  assert.match(proposed.textContent,/原稿.md · 节奏/);
  assert.equal(proposed.find('htm-trial').length,0);
  assert.equal(trial.find('htm-trial')[0].textContent,'照片又发了一遍');
  assert.equal(trial.find('htm-adopted').length,0);
  assert.equal(adopted.find('htm-adopted')[0].textContent,'照片又发了一遍');
  assert.equal(adopted.find('htm-mark')[0].textContent,'照片又发了一遍');
  assert.match(adopted.find('htm-mark')[0].className,/htm-accepted/);
  assert.equal(adopted.find('htm-card')[0].dataset.id,'x');
});

test('带差异的中文正文仍按原始 UTF-16 坐标标注，可返回历史双链或展开讨论',()=>{
  const text='🙂他说：“父亲，父亲！”\n\n[[旧稿#一|当时]]\n';
  const compare='🙂我说：“父亲，爸！”\n\n[[旧稿#一|当时]]\n尾声';
  const ids=[],links=[];
  const root=page(text,[thread('x',text,text.lastIndexOf('父亲'),2),thread('y',text,text.length)],{
    onToggle:id=>ids.push(id),onLink:target=>links.push(target),compare,flash:true,
  });
  const rows=root.find('htm-line');
  assert.deepEqual(rows.map(r=>r.dataset.line),['0','1','2','3']);
  assert.equal(copy(root,text),text);
  assert.ok(root.find('htm-del').some(el=>el.tag==='del' && el.textContent.includes('尾声')));
  assert.ok(root.find('htm-ins').length);
  assert.equal(root.find('htm-mark')[0].textContent,'父亲');
  root.find('htm-mark')[0].events.click();
  root.find('htm-point')[0].events.click();
  root.find('htm-link')[0].events.click();
  assert.deepEqual(ids,['x','y']);
  assert.deepEqual(links,['旧稿#一']);
  const full=page(text,[],{compare});
  assert.ok(full.find('htm-del').some(el=>el.textContent.includes('尾声')));
});

test('跨行选区、换行符、重叠批注和已分离的讨论都可读取',()=>{
  const raw='旧稿\n下一段';
  const detached = {...thread('x',raw,0,2),position:null};
  const root=page(raw,[thread('a',raw,0,6),thread('b',raw,0,2),thread('c',raw,2,1),detached]);
  assert.deepEqual(new Set(root.find('htm-mark').map(e=>e.dataset.id)),new Set(['a','b','c','x']));
  assert.equal(root.find('htm-line').map(r=>r.textContent).join('\n'),raw);
  assert.equal(root.find('htm-detached')[0].textContent,'旧稿');
  assert.equal(root.find('htm-card')[0].dataset.id,'x');
});

test('大段未变的长稿不进入逐字比较，删除和插入足以还原旧稿',()=>{
  const middle=Array.from({length:900},(_,i)=>'不动第'+i+'段。\n').join('');
  for(const [from,to] of [
    ['甲\n'+middle+'乙','丙\n'+middle+'丁'],
    ['门灯🙂\n\n还开着。','门灯🙂\n开过了。'],
    ['甲\n乙\n丙','丙\n甲\n乙'],
    ['从前\n',''],['','\n后来'],
  ]) {
    const diff=differences(from,to,(a,b)=>{
      assert.ok(a.length<100&&b.length<100);
      return wordDiff(a,b);
    });
    let at=0,old='';
    for(const e of diff) {
      old+=to.slice(at,e.from);
      if(e.kind==='del') old+=e.value;
      else assert.equal(e.value,to.slice(e.from,e.to));
      at=e.to;
    }
    assert.equal(old+to.slice(at),from);
  }
});

test('长段落改一个表情和一个字，差异不吞掉前后文或拆开代理对',()=>{
  const left='灯亮了。'.repeat(600), right='我没看懂。'.repeat(600);
  const diff=differences(left+'🙂甲'+right,left+'🙃乙'+right,wordDiff);
  assert.deepEqual(diff.map(c=>[c.kind,c.from,c.value]),[
    ['del',left.length,'🙂甲'],['ins',left.length,'🙃乙'],
  ]);
});

test('替换、整句删除和在空行后追加新段各计一处，按原稿顺序导航',()=>{
  const compare='墙后有人敲了两下。这回我听得清楚。\n\n他把车票收了起来。我们都屏住了呼吸。\n\n“你们先走。”';
  const text='站台又响了两下。这回我听得清楚。\n\n他把车票收了起来。\n\n“你们先走。”\n\n老林停下脚步。';
  const root=page(text,[],{compare,flash:true,title:'第二章'});
  assert.deepEqual(root.spots.map(e=>e.dataset.line),['0','2','6']);
  assert.deepEqual(root.find('htm-del').map(e=>e.textContent),['墙后有人敲了两下。','我们都屏住了呼吸。']);
  assert.deepEqual(root.find('htm-ins').map(e=>e.textContent),['站台又响了两下。','老林停下脚步。']);
  assert.equal(root.find('htm-title')[0].textContent,'第二章');
  assert.equal(copy(root,text),text);
});

test('只自动展开当时新增的候选和追问，旧答复可展开，按锚点排序且不进入复制的正文',()=>{
  const text='# 第三章\n\n第一句。\n\n第二句。\n\n第三句。';
  const a=thread('a',text,text.indexOf('第一句'),3),b=thread('b',text,text.indexOf('第三句'),3);
  a.messages.push({id:'m2',role:'ai',kind:'answer',body:'以前的回答'});
  const priorThreads=structuredClone([b,a]);
  a.messages.push({id:'m3',role:'ai',kind:'candidate',body:'建议替换第一句。'});
  b.messages.push({id:'m2',role:'ai',kind:'question',body:'谁说的？'});
  const opts={title:'第三章',compare:text,priorThreads};
  const root=page(text,[b,a],opts);
  assert.equal(root.find('htm-title').length,0);
  assert.deepEqual(root.spots.map(e=>e.dataset.id),['a','b']);
  assert.deepEqual(root.find('htm-status').map(e=>e.textContent),['未采纳','待你回答']);
  assert.deepEqual(root.find('htm-body').map(e=>e.textContent),['建议替换第一句。','谁说的？']);
  assert.equal(root.find('htm-line').map(e=>e.textContent).join('\n'),text);
  assert.equal(copy(root,text),text);
  const full=page(text,[b,a],{...opts,activeId:'a'});
  assert.deepEqual(full.find('htm-body').map(e=>e.textContent),['旧问题','以前的回答','建议替换第一句。','谁说的？']);
  const both=page(text,[b,a],{...opts,compare:text.replace('第二句','另一个句子')});
  assert.deepEqual(both.spots.map(e=>e.dataset.id??e.dataset.line),['a','4','b']);
});

test('采纳、撤销与跟随原文移动的批注不重复增加导航计数，丢锚仍能看当时的回复',()=>{
  const before='旧字',text='新字',t=thread('a',before,0,2);
  t.messages.push({id:'m2',role:'ai',kind:'candidate',body:text});
  const adopted={...t,position:positionOf(text,0,2),adopted:{candidate:'m2',body:text}};
  const now=page(text,[adopted],{compare:before,priorThreads:[t]});
  assert.equal(now.spots.length,1);
  assert.equal(now.find('htm-accepted').length,1);
  const undo=page(before,[t],{compare:text,priorThreads:[adopted]});
  assert.equal(undo.spots.length,1);
  assert.equal(undo.find('htm-accepted').length,0);
  const unchanged=page(before,[{...t,actions:[{kind:'move',id:'a'}]}],{compare:before,priorThreads:[t]});
  assert.equal(unchanged.spots.length,0);
  const detached=page(before,[{...t,position:null}],{compare:before,priorThreads:[t]});
  assert.equal(detached.spots[0].dataset.id,'a');
  assert.ok(detached.find('htm-detached').length);
  const removed=page(before,[],{compare:before,priorThreads:[t]});
  assert.deepEqual(removed.spots.map(e=>e.dataset.id),['a']);
  assert.ok(removed.find('htm-body').every(e=>e.tag==='del'));
  assert.ok(removed.find('htm-status').every(e=>e.textContent==='此刻已移除'));
});

test('复制部分文字使用原稿坐标，跨过删除线、段落和讨论，保留表情与换行',()=>{
  const text='🙂甲乙\n\n第二句。',
    compare='🙂甲那里乙\n\n第二句。',
    t=thread('d',text,2,2);
  const root=page(text,[t],{compare,priorThreads:[],title:'第一章'});
  const rows=root.find('htm-line');
  const old=root.find('htm-del')[0].children[0];
  const end=rows[2].children[0];
  assert.equal(copy(root,text,old,1,end,2),'乙\n\n第二');
  assert.equal(copy(root,text,rows[0],0,old,2),'🙂甲');
  assert.equal(copy(root,text,root,0,root,root.children.length),'🙂甲乙\n\n第二句。');
  assert.equal(copy(root,text,root.find('htm-body')[0],0,end,3),'\n第二句');
});

test('多段整段删除分别定位，新增段落不把前段和空白行算成改动，初稿无虚构比较',()=>{
  const text='开头\n\n结尾',long='开头\n\n中间一段\n\n还有一段\n\n结尾';
  const removed=page(text,[],{compare:long});
  assert.deepEqual(removed.spots.map(e=>e.textContent),['中间一段','还有一段']);
  assert.equal(copy(removed,text),text);
  const added=page(long,[],{compare:text});
  assert.deepEqual(added.spots.map(e=>e.textContent),['中间一段','还有一段']);
  assert.equal(page(text,[thread('a',text,0,1)],{compare:null,priorThreads:null}).spots.length,0);
});

test('标题符号仅在视觉上隐藏，整篇新增、标题内批注和跨标题复制仍使用源文件坐标',()=>{
  const text='# 第一章\n\n##  船\n\n岸边。';
  const root=page(text,[thread('t',text,0,5)],{title:'第一章',compare:'',priorThreads:[]});
  assert.equal(root.find('htm-title').length,0);
  assert.deepEqual(root.find('htm-sigil').map(e=>e.textContent),['# ','## ']);
  assert.equal(root.find('htm-mark')[0].textContent,'# 第一章');
  assert.deepEqual(root.find('htm-ins').map(e=>e.textContent),['第一章',' 船','岸边。']);
  assert.equal(copy(root,text),text);
  assert.equal(copy(root,text,root,0,root.find('htm-ins')[1].children[0],2),'# 第一章\n\n##  船');
});
