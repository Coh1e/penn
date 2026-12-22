'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {makeChanges,compareVault,previewLine}=require('../plugin/changes.js');

const zero={add:0,edit:0,remove:0,discussion:0,threads:0,moved:0};
const serial=n=>String(n).padStart(12,'0');
const snap=(n,files,threads='same',folders=[])=>({
  id:serial(n),parent:n===1?null:serial(n-1),reason:'写作',files,folders,threads,
});
const thread=(workRoot,id,file,body)=>({workRoot,id,path:workRoot+'/'+file,messages:[{body}]});
const byPath=({items})=>Object.fromEntries(items.map(i=>[i.path,[i.kind,i.from,i.to,i.threads]]));

test('全库按完整路径合并正文与讨论，区分同名文件、不同作品、附件及空目录',async()=>{
  const files={'主页.md':'home','甲/正文.md':'a','乙/正文.md':'b','甲/旧图.png':'p','资料/索引.md':'index'};
  const before=snap(1,files,'old',['甲','乙','资料','空页']);
  const after=snap(2,{'主页.md':'home','甲/正文.md':'aa','乙/正文.md':'b','丙/图.jpg':'q',
    '资料/索引.md':'index','乙/尾声.md':'new'},'next',['甲','乙','资料','丙','空章']);
  const old=[thread('甲','1','正文.md','旧问'),thread('乙','1','正文.md','旧问'),
    thread('乙','2','正文.md','已删'),thread('资料','1','索引.md','不变')];
  const next=[thread('甲','1','正文.md','答复'),thread('乙','1','正文.md','追问'),
    thread('乙','3','正文.md','新问'),old[3]];
  const history={threads:async s=>({old,next})[s.threads]};
  const delta=await compareVault(history,before,after);
  assert.deepEqual(byPath(delta),{
    '甲/正文.md':['edit','a','aa',1],'乙/正文.md':['discussion','b','b',3],
    '甲/旧图.png':['remove','p',null,0],'丙/图.jpg':['add',null,'q',0],'乙/尾声.md':['add',null,'new',0],
  });
  assert.deepEqual(delta.totals,{add:2,edit:1,remove:1,discussion:1,threads:4,moved:0});
  assert.equal(delta.total,6);
  assert.equal(delta.unchanged,2);
  assert.deepEqual(delta.folders,[{path:'空页',kind:'remove'},{path:'丙',kind:'add'},{path:'空章',kind:'add'}]);
  assert.deepEqual(Object.fromEntries(delta.groups.map(g=>[g.name,[g.count,g.items.length]])),
    {'根目录':[1,0],'甲':[1,2],'乙':[2,2],'丙':[1,1],'资料':[1,0]});
  assert.equal(delta.groups.reduce((n,g)=>n+g.count,0),delta.total);
  const reverse=await compareVault(history,after,before);
  assert.equal(reverse.base,after.id);
  assert.equal(reverse.id,before.id);
  assert.equal(reverse.total,5);
  assert.deepEqual(reverse.totals,{add:1,edit:1,remove:2,discussion:1,threads:4,moved:0});
  for(const {path,kind,from,to,threads} of delta.items)
    assert.deepEqual(byPath(reverse)[path],[({add:'remove',remove:'add'})[kind]??kind,to,from,threads]);
  assert.deepEqual(reverse.folders,[{path:'丙',kind:'remove'},{path:'空章',kind:'remove'},{path:'空页',kind:'add'}]);
});

test('定位变化单独计数，移到另一篇的同一条讨论保留新旧两个路径但只算一次',async()=>{
  const files={'甲/开头.md':'a','甲/结尾.md':'b'};
  const original={...thread('甲','唯一','开头.md','保留？'),actions:[{kind:'edit',id:'trial'}]};
  const moved={...original,actions:[...original.actions,{kind:'move',id:'pos'}]};
  const next={...moved,path:'甲/结尾.md'};
  const actions={original,moved,next,edited:{...moved,actions:[...moved.actions,{kind:'accept',id:'done'}]}};
  const history={threads:async s=>[actions[s.threads]]};
  const initial=snap(1,files,'original');
  const shifted=snap(2,files,'moved');
  const other=snap(3,files,'next');
  const accepted=snap(4,files,'edited');
  for(const [from,to] of [[initial,shifted],[shifted,initial]]) {
    const delta=await compareVault(history,from,to);
    assert.deepEqual(byPath(delta),{'甲/开头.md':['discussion','a','a',1]});
    assert.deepEqual(delta.totals,{...zero,discussion:1,moved:1});
  }
  const relocated=await compareVault(history,shifted,other);
  assert.deepEqual(byPath(relocated),{
    '甲/开头.md':['discussion','a','a',1],'甲/结尾.md':['discussion','b','b',1],
  });
  assert.deepEqual(relocated.totals,{...zero,discussion:2,threads:1});
  assert.deepEqual((await compareVault(history,shifted,accepted)).totals,{...zero,discussion:1,threads:1});
});

test('纯讨论、独立目录变化和附件不会被误认成改写正文',async()=>{
  const files={'甲/正文.md':'a','图.png':'image'};
  const initial=snap(1,files,'old',['甲']);
  const asked=snap(2,files,'asked',['甲']);
  const moved=snap(3,files,'asked',['甲','后记']);
  const art=snap(4,{...files,'图.png':'next'},'asked',['甲','后记']);
  const changes=makeChanges({
    read:async id=>[initial,asked,moved,art][Number(id)-1],
    bytes:async()=>assert.fail('不应读取正文或二进制附件'),
    threads:async s=>s.threads==='asked'?[thread('甲','a','正文.md','这一段呢？')]:[],
  });
  const first=await changes(initial.id);
  assert(first.baseline);
  assert.equal(first.base,initial.id);
  assert.equal(first.total,2);
  assert.deepEqual(first.totals,zero);
  const discussion=await changes(asked.id);
  assert.deepEqual(discussion.totals,{...zero,discussion:1,threads:1});
  assert.match(discussion.items[0].summary,/正文未变/);
  const directory=await changes(moved.id);
  assert.deepEqual(directory.folders,[{path:'后记',kind:'add'}]);
  assert.deepEqual(directory.items,[]);
  assert.deepEqual(directory.totals,zero);
  const picture=await changes(art.id);
  assert.deepEqual(byPath(picture),{'图.png':['edit','image','next',0]});
  assert.equal(picture.items[0].excerpt,'');
});

test('往返跳转和恢复均与紧邻前一稿比较，保留新时间点与恢复来源',async()=>{
  const start=snap(1,{'文.md':'a'});
  const second=snap(2,{'文.md':'b'});
  const third=snap(3,{'文.md':'c','手记.md':'d'});
  const restored={...snap(4,start.files),restoredFrom:start.id};
  const texts={a:'开门。',b:'开门。\n灯亮。',c:'窗外有雨。',d:'# 冬至\r\n吃饺子。'};
  const changes=makeChanges({
    read:async id=>[start,second,third,restored][Number(id)-1],
    bytes:async key=>Buffer.from(texts[key]),
  });
  const back=await changes(restored.id);
  assert.equal(back.base,third.id);
  assert.equal(back.id,restored.id);
  assert.equal(back.restoredFrom,start.id);
  assert.deepEqual(byPath(back),{'文.md':['edit','c','a',0],'手记.md':['remove','d',null,0]});
  assert.equal(back.items[0].excerpt,'开门。');
  assert.equal(back.items[1].excerpt,'冬至 吃饺子。');
  const earlier=await changes(second.id);
  assert.equal(earlier.base,start.id);
  assert.deepEqual(byPath(earlier),{'文.md':['edit','a','b',0]});
  assert.equal((await changes(third.id)).base,second.id);
  await changes(start.id);
  assert.deepEqual(await changes(second.id),earlier);
  assert.deepEqual(await changes(restored.id),back);
});

test('摘要区分删改、排版与编码差异，按字符统计并限长',()=>{
  assert.deepEqual(previewLine('灯亮了。','灯亮了。'),{summary:'换行或编码变化',excerpt:''});
  assert.equal(previewLine('灯亮了。','灯亮了。\n').summary,'调整排版');
  assert.equal(previewLine('饺子','饺子🥟').summary,'新增 1 字');
  assert.equal(previewLine('下雨了。','下雨。').summary,'删去 1 字');
  const edit=previewLine('原稿','新稿'+'雨'.repeat(100));
  assert.equal(edit.summary,'改写正文');
  assert.equal(Array.from(edit.excerpt).length,46);
});
