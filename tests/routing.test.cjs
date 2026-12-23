'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const cli=path.resolve(__dirname,'../skills/penn-review/scripts/review.cjs');
const {openWork}=require('../skills/penn-review/scripts/penn.cjs');
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'penn-routes-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const put=(p,role,s)=>{const text=role?'---\npenn-role: '+role+'\n---\n'+s:s;fs.writeFileSync(path.join(root,p),text);return text};
  const run=(cmd,...args)=>JSON.parse(execFileSync(process.execPath,[cli,cmd,root,...args],{encoding:'utf8',stdio:'pipe'}));
  const b=()=>run('briefing');
  const read=p=>run('reading',p);
  const close=p=>run('mark-read',p,read(p).cursor,'close',String(read(p).closeReading.endLine),'逐段精读');
  return {root,put,run,b,read,close,work:openWork(root)};
}
test('盛筵：无正文、资料用途、章序、待分类与跳过',async t=>{
  const {put,b,read,run,work}=fixture(t);
  put('卡.md','character','玛拉保管');
  put('计划.md','outline\npenn-render: 先让读者看见盒角','已转让');
  assert.equal(b().summary.manuscript.state,'no manuscript');
  put('2.md','chapter','乙');
  put('10.md','chapter','甲');
  put('序.md','prologue\npenn-order: 0','序');
  assert.deepEqual(run('map').order,['序.md','2.md','10.md']);
  put('旧.md','','旧文不可读');
  put('坏.md','chapter\npenn-read: skip\npenn-read: close','坏文不可读');
  put('资料.md','research','查后才读');
  const s=put('密.md','private','秘文不可读');
  await work.create({path:'密.md',text:s,from:s.indexOf('秘'),to:s.length,body:'批注不可读'});
  const a=b();
  assert.equal(a.summary.manuscript.state,'unclassified');
  assert.equal(a.summary.manuscript.total,3);
  assert.equal(a.summary.readingQueue.length,5);
  assert.equal(a.summary.readingQueue.find(r=>r.path==='卡.md').mode,'read');
  assert.doesNotMatch(JSON.stringify(a),/不可读|查后才读/);
  assert.throws(()=>read('旧.md'));
  assert.throws(()=>read('密.md'));
  assert.match(JSON.stringify(run('reading','资料.md','--text')),/查后才读/);
  const p='计划.md',v=read(p).version;
  assert.throws(()=>run('pitch',p,v,a.generation,'已转让','替换'));
  assert.throws(()=>run('understand',a.memoryCursor,'new','fact','18','已经发生','继续','资料','--quote',p,v,'已转让'));
  assert.throws(()=>run('understand',a.memoryCursor,'new','fact','18','已经发生','继续','正文','--quote','2.md',read('2.md').version,'penn-role'));
});
test('资料不配对，正文仍跨回，跳过后旧引文不外带',async t=>{
  const {put,b,read,run,close}=fixture(t),p='01.md',m='人物.md',q='23.md';
  put(p,'chapter','匣上有一道旧痕。');
  put(m,'character','匣上有一道旧痕。材料私句。');
  put(q,'chapter','她伸手摸到凹处便住了。');
  const a=b(),r=read(p);
  assert.throws(()=>run('pitch',p,r.version,a.generation,'chapter','修改属性'));
  const x=run('pitch',p,r.version,a.generation,'匣上有一道旧痕。','试改');
  run('respond',x.id,x.parent,x.version,'candidate','一个匣子。','--basis',m,'材料私句。');
  close(p);close(m);close(q);
  const z=b();
  assert.equal(z.summary.manuscript.complete,2);
  assert.ok(z.summary.handoffStatus.reviewTasks>0);
  assert.equal(z.summary.handoffStatus.pendingChoices,1);
  assert.deepEqual(z.summary.readingQueue,[]);
  assert.deepEqual(z.summary.rereadChecks[0].pending,[q]);
  assert.deepEqual(z.summary.echoChecks,[]);
  put(m,'character','改变');
  assert.match(JSON.stringify(b()),/人物.md/);
  put(m,'private','材料私句。');
  assert.doesNotMatch(JSON.stringify(b()),/材料私句/);
  assert.throws(()=>run('draft',p,z.summary.awaitingChoice[0].candidate));
  put(q,'reference','她伸手摸到凹处便住了。');
  assert.deepEqual(b().summary.rereadChecks,[]);
  assert.notEqual(b().memoryCursor,z.memoryCursor);
});

test('用途与操作分别约束，按需选入，旧材料不得绕过新范围',async t=>{
  const {put,run,read,b,work}=fixture(t);
  const p='时间线.md',body='罗斯已收下旧盒',txt=put(p,'timeline\npenn-edit: discuss\npenn-render: 只用动作，暂不解释',body);
  const x=await work.create({path:p,text:txt,from:txt.indexOf(body),to:txt.length,body:'是不是已付款？'});
  const send=kind=>run('respond',x.id,x.messages[0].id,x.version,kind,'没有收款依据');
  assert.throws(()=>send('candidate'));
  assert.equal(send('answer').message.role,'ai');
  const cursor=b().memoryCursor;
  run('understand',cursor,'new','inference','拟定','曾拟只代管','看下文','检查资料','--quote',p,read(p).version,body);
  put(p,'private',body);
  const result=JSON.stringify(b());
  assert.ok(!result.includes(body)&&!result.includes('是不是已付款'));
  assert.ok(!JSON.stringify(run('briefing','--handoff')).includes(body));
  put('查.md','research','应先核对');
  assert.equal(run('inventory','--consult','查.md','--reading').files[0].profile.use,'verify');
  assert.throws(()=>run('inventory','--consult',p,'--reading'));
});
test('跳过的 Markdown 只读取到头部结束，旧库不默认放行',async t=>{
  const {put,root}=fixture(t);
  const file='保密.md',payload='不应进入资料库';
  const text=put(file,'private',payload);
  put('旧.md','','unmarked document');
  const counts={},open=fs.openSync,read=fs.readSync,handles=new Map();
  const api=require(cli);
  try{
    fs.openSync=function(p,...args){const fd=open.call(fs,p,...args);handles.set(fd,String(p));return fd};
    fs.readSync=function(fd,...args){const n=read.call(fs,fd,...args),p=handles.get(fd);counts[p]=(counts[p]||0)+n;return n};
    const snap=await api.run(['briefing',root]);
    assert.equal(snap.summary.manuscript.state,'unclassified');
    assert.equal(counts[path.join(root,file)],Buffer.byteLength(text.slice(0,text.indexOf(payload))));
    assert.equal(counts[path.join(root,'旧.md')],1);
  }finally{fs.openSync=open;fs.readSync=read}
});

test('opening delivers a first draft without touching prose or following a changed header anchor',async t=>{
  const {put,read,run,root,work}=fixture(t);
  const p='第三回.md',text=put(p,'chapter',''),r=read(p);
  const start=()=>run('opening',p,r.version,r.generation,'试写');
  const x=start();
  assert.equal(start().id,x.id);
  assert.throws(()=>run('opening',p,r.version,r.generation,'另写'));
  run('respond',x.id,x.parent,x.version,'candidate','初稿。','--generation',r.generation,'--creation','proposal');
  assert.equal(fs.readFileSync(path.join(root,p),'utf8'),text);
  const summary=run('briefing','--summary').summary;
  assert.deepEqual(summary.blankChapters,[p]);
  assert.equal(summary.readingQueue.length,0);
  assert.equal(summary.closeReading.complete,0);
  assert.equal(summary.manuscript.state,'no manuscript');
  assert.equal(summary.awaitingChoice.length,1);
  const thread=await work.get(x.id);
  const id=thread.messages.at(-1).id;
  assert.deepEqual(summary.manuscript.chapters[0].awaitingChoice,[id]);
  assert.deepEqual(summary.manuscript.chapters[0].accepted,[]);
  assert.equal(work.locate(thread,text).from,text.length);
  assert.equal(work.locate(thread,text+'作者新写。'),null);
  const {positionOf}=require('../skills/penn-review/scripts/penn.cjs');
  put('前情.md','chapter','守约');
  const prior=read('前情.md');
  const pre=run('pitch','前情.md',prior.version,prior.generation,'守约','议');
  run('respond',pre.id,pre.parent,pre.version,'candidate','依约');
  const other=(await work.get(pre.id)).messages.at(-1).id;
  const note=run('understand',run('briefing').memoryCursor,'new','handoff','前情','仍有约','接第三回待选卡','留交接','--candidate',other);
  run('understand',run('briefing').memoryCursor,'new','handoff','远期','旧事','接第十三回待选卡','稍后查','--candidate',other);
  assert.deepEqual(run('briefing','--summary').summary.nextChecks,[]);
  const body='改后。',changed=text+body;
  await work.record(thread,{kind:'edit',candidate:id,body});
  fs.writeFileSync(path.join(root,p),changed);
  await work.record(thread,{kind:'accept',candidate:thread.messages.at(-1).id,body,original:'',insert:body,
    before:positionOf(text,text.length,text.length),position:positionOf(changed,text.length,changed.length)});
  assert.equal((await work.get(x.id)).adopted.insert,body);
  const after=run('briefing','--summary').summary;
  assert.deepEqual(after.blankChapters,[]);
  assert.ok(after.readingQueue.some(row=>row.path===p));
  assert.deepEqual(after.nextChecks.map(row=>row.topic),[note.topic]);
  const compact=run('briefing','--handoff');
  assert.equal(compact.memoryCursor,run('briefing').memoryCursor);
  assert.equal(compact.handoff.notes.find(n=>n.topic===note.topic).checkNext,true);
  assert.ok(!JSON.stringify(compact).includes('接第三回待选卡'));
  assert.ok(!JSON.stringify(compact).includes('改后。'));
  assert.equal(compact.handoff.notes.find(n=>n.topic!==note.topic).next,'接第十三回待选卡');
  run('understand',run('briefing').memoryCursor,note.topic,'handoff','前情','仍有约','第三回已采纳','核实','--candidate',other);
  assert.deepEqual(run('briefing','--summary').summary.nextChecks,[]);
  assert.equal(after.manuscript.total,2);
  assert.deepEqual(after.manuscript.chapters.find(ch=>ch.path===p).awaitingChoice,[]);
  assert.deepEqual(after.manuscript.chapters.find(ch=>ch.path===p).accepted,[{thread:x.id,candidate:id,editedBeforeAcceptance:true,current:'matches'}]);
  fs.writeFileSync(path.join(root,p),text+'另写。');
  assert.equal(run('briefing','--summary').summary.manuscript.chapters.find(ch=>ch.path===p).accepted[0].current,'unknown');
  for(const [role,body] of [['chapter','已有正文'],['guide\npenn-edit: suggest',''],['chapter\npenn-edit: read','']]){
    put('other.md',role,body);
    const v=read('other.md');
    assert.throws(()=>run('opening','other.md',v.version,v.generation,'试写'));
  }
});

test('chapter handoff distinguishes line encoding from changed paragraphs and wording',async t=>{
  const {root,put,read,run,work}=fixture(t);
  const {positionOf}=require('../skills/penn-review/scripts/penn.cjs');
  for(const [index,body] of ['甲\n乙\n丙','甲\n\n乙\n丙','甲\n改\n丙'].entries()){
    const p=index+'.md',text=put(p,'chapter',''),r=read(p);
    const x=run('opening',p,r.version,r.generation,'试写');
    run('respond',x.id,x.parent,x.version,'candidate','甲\r\n乙\n丙','--generation',r.generation,'--creation','proposal');
    const thread=await work.get(x.id),candidate=thread.messages.at(-1).id;
    const changed=text+body;
    fs.writeFileSync(path.join(root,p),changed);
    await work.record(thread,{kind:'accept',candidate,body,original:'',insert:body,
      before:positionOf(text,text.length,text.length),position:positionOf(changed,text.length,changed.length)});
  }
  const rows=run('briefing','--handoff').summary.manuscript.chapters;
  assert.deepEqual(rows.map(c=>c.accepted[0].editedBeforeAcceptance),[false,true,true]);
  assert.ok(rows.every(c=>c.accepted[0].current==='matches'));
});

test('draft reads an empty chapter proposal in exact pages, not a different manuscript',t=>{
  const {put,read,run}=fixture(t);
  put('a.md','chapter','');put('b.md','chapter','');
  const r=read('a.md'),x=run('opening','a.md',r.version,r.generation,'初稿');
  const body='文'.repeat(2399)+'🌷\n末行';
  run('respond',x.id,x.parent,x.version,'candidate',body,'--creation','proposal');
  const s=run('briefing','--handoff').summary,id=s.awaitingChoice[0].candidate;
  assert.match(s.handoffStatus.readDraft,/nextOffset/);
  const a=run('draft','a.md',id),b=run('draft','a.md',id,String(a.nextOffset));
  assert.equal(a.adopted,false);
  assert.equal(a.text+b.text,body);
  assert.equal(b.nextOffset,null);
  assert.throws(()=>run('draft','b.md',id));
  assert.throws(()=>run('draft','a.md',id,'-1'));
  put('a.md','private','');
  assert.throws(()=>run('draft','a.md',id));
});

test('abbreviated briefings keep independent evidence identifiers',t=>{
  const {put,read,run,close,b}=fixture(t);
  const quote='鼓不打不響，鐘不撞不鳴。';
  put('a.md','chapter',quote);
  const r=read('a.md'),x=run('pitch','a.md',r.version,r.generation,quote,'缩短');
  run('respond',x.id,x.parent,x.version,'candidate','敲鼓。');
  for(const f of ['b.md','c.md']){put(f,'chapter',quote);close(f)}
  const keys=x=>x.priorities.map(i=>i.key).filter(Boolean).sort();
  const full=keys(b());
  assert.ok(new Set(full).size>=2);
  for(const flag of ['--summary','--handoff'])assert.deepEqual(keys(run('briefing',flag)),full);
});
