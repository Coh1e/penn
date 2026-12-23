'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {openWork,positionOf} = require('../skills/penn-review/scripts/penn.cjs');
const cli = path.resolve(__dirname,'../skills/penn-review/scripts/review.cjs');
const name = '公筷.md';

async function setup(t,caret=false) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'penn-actions-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const text = (await fs.readFile(path.resolve(__dirname,'../fixtures',name),'utf8')).replace(/\r\n?/g,'\n');
  const filename = path.join(root,name);
  await fs.writeFile(filename,text);
  const work = openWork(root);
  const from = caret ? text.indexOf('\n\n刚')+1 : text.lastIndexOf('父亲');
  const to = caret ? from : from+2;
  const thread = await work.create({path:name,text,from,to,
    body:caret ? '只补一句我摆筷子的动作。' : '用他常坐的地方指代父亲。'});
  const reopen = ()=>openWork(root).get(thread.id);
  const candidate = body=>work.respond({id:thread.id,parent:thread.messages[0].id,
    version:thread.version,kind:'candidate',body});
  const run = (cmd,...args)=>JSON.parse(execFileSync(process.execPath,[cli,cmd,root,...args],{encoding:'utf8'}));
  return {work,thread,text,from,to,filename,reopen,candidate,run};
}

test('试改、采纳、撤销和重做可重开恢复，原词和 AI 候选始终保留',async t=>{
  const {work,text,from,to,filename,reopen,candidate}=await setup(t);
  const initial=await candidate('靠窗');
  const id=initial.messages.at(-1).id, body='窗边';
  const edit=await work.record(initial,{kind:'edit',candidate:id,body});
  assert.equal(initial.trials[id],body);
  assert.deepEqual(initial.actions,[edit]);
  const trial=await reopen();
  assert.equal(trial.trials[id],body);
  assert.equal(await fs.readFile(filename,'utf8'),text);
  const changed=text.slice(0,from)+body+text.slice(to);
  const before=positionOf(text,from,to), position=positionOf(changed,from,from+body.length);
  const decision={candidate:id,body,original:'父亲',insert:body,before,position};
  await fs.writeFile(filename,changed);
  const accept=await work.record(trial,{kind:'accept',...decision});
  assert.deepEqual(trial.adopted,accept);
  const accepted=await reopen();
  assert.deepEqual(accepted.adopted,accept);
  assert.deepEqual(accepted.position,position);
  assert.equal(accepted.anchor.quote,'父亲');
  assert.equal(accepted.messages.at(-1).body,'靠窗');
  assert.deepEqual(work.locate(accepted,changed),{from,to:from+body.length});

  await fs.writeFile(filename,text);
  const undo=await work.record(accepted,{kind:'undo',...decision,before:position,position:before});
  assert.equal(accepted.adopted,undefined);
  const restored=await reopen();
  assert.equal(restored.adopted,undefined);
  assert.deepEqual(restored.position,before);
  assert.equal(restored.trials[id],body);
  assert.deepEqual(work.locate(restored,text),{from,to});

  await fs.writeFile(filename,changed);
  const redo=await work.record(restored,{kind:'redo',...decision});
  const final=await reopen();
  assert.deepEqual(final.actions,[edit,accept,undo,redo]);
  assert.equal(final.adopted.body,body);
  assert.equal(final.adopted.candidate,id);
  assert.deepEqual(final.position,position);
  assert.deepEqual(final.anchor,before.anchor);
  assert.deepEqual(final.messages,initial.messages);
});

test('前文插入一段后移动光标批注，重开并采纳时保留原插入点和实际插入范围',async t=>{
  const {work,thread,text,from,filename,reopen,run}=await setup(t,true);
  const prefix='今年的年夜饭比往年早。\n\n';
  const moved=prefix+text, start=prefix.length+from;
  const before=positionOf(moved,start,start);
  await fs.writeFile(filename,moved);
  const move=await work.record(thread,{kind:'move',position:before});
  const item=run('list',name).threads[0];
  assert.deepEqual(item.current,{from:start,to:start});
  const body='我把三双筷子摆好，一双双对齐了筷头。';
  const {message}=run('respond',item.id,item.messages.at(-1).id,item.version,'candidate',body);
  const ready=await reopen();
  const insert=body+'\n', changed=moved.slice(0,start)+insert+moved.slice(start);
  const position=positionOf(changed,start,start+insert.length);
  await fs.writeFile(filename,changed);
  const accept=await work.record(ready,{kind:'accept',candidate:message.id,body,original:'',insert,before,position});
  const final=await reopen();
  assert.deepEqual(final.actions,[move,accept]);
  assert.equal(final.anchor.from,from);
  assert.equal(final.anchor.quote,'');
  assert.equal(final.adopted.insert,insert);
  assert.deepEqual(work.locate(final,changed),{from:start,to:start+insert.length});
});

test('分离后即使原文完全恢复也不自动找回，重新定位后技能使用新引文与版本',async t=>{
  const {work,thread,text,from,to,filename,reopen,run}=await setup(t);
  const changed=text.slice(0,from)+'他'+text.slice(to);
  await fs.writeFile(filename,changed);
  const detach=await work.record(thread,{kind:'detach',position:null});
  const detached=await reopen();
  assert.equal(work.locate(detached,changed),null);
  assert.equal(work.locate(detached,text),null);
  assert.equal(run('list',name).threads[0].current,null);
  await assert.rejects(work.respond({id:thread.id,parent:thread.messages[0].id,
    version:positionOf(changed,from,from+1).version,kind:'candidate',body:'靠窗'}),/位置待确认/);
  const position=positionOf(changed,from,from+1);
  const reanchor=await work.record(detached,{kind:'reanchor',position});
  const item=run('list',name).threads[0];
  assert.deepEqual(item.current,{from,to:from+1});
  const {message}=run('respond',item.id,item.messages.at(-1).id,item.version,'candidate','靠窗');
  assert.deepEqual(message.basis[0],{path:name,quote:'他',version:position.version});
  const final=await reopen();
  assert.deepEqual(final.actions,[detach,reanchor]);
  assert.deepEqual(final.position,position);
  assert.equal(final.anchor.quote,'父亲');
  assert.equal(final.messages.at(-1).id,message.id);
  assert.equal(await fs.readFile(filename,'utf8'),changed);
});

test('两个窗口从同一条动作并发试改，只有一份新记录，失败方不改变本地状态',async t=>{
  const {work,reopen,candidate}=await setup(t);
  const a=await candidate('靠窗'), id=a.messages.at(-1).id;
  const edit=(thread,body)=>work.record(thread,{kind:'edit',candidate:id,body});
  const first=await edit(a,'窗前');
  const b=await reopen();
  const results=await Promise.allSettled([edit(a,'窗边'),edit(b,'窗下')]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  const winner=results.find(r=>r.status==='fulfilled').value;
  const loser=results[0].status==='rejected' ? a : b;
  assert.deepEqual(loser.actions,[first]);
  assert.equal(loser.trials[id],'窗前');
  const final=await reopen();
  assert.deepEqual(final.actions,[first,winner]);
  assert.equal(final.trials[id],winner.body);
});

test('采纳后基于现稿试改新版，重开逐次撤销并重做',async t=>{
  const {work,text,from,to,filename,reopen,candidate,run}=await setup(t);
  let h=await candidate('靠窗');
  const apply=async (kind,a)=>{
    await work.record(h,{...a,kind});
    h=await reopen();
  };
  const make=(original,insert)=>({original,insert,body:insert,candidate:h.messages.at(-1).id,
    before:positionOf(text.slice(0,from)+original+text.slice(to),from,from+original.length),
    position:positionOf(text.slice(0,from)+insert+text.slice(to),from,from+insert.length)});
  const a=make('父亲','靠窗');
  run('links',run('impacts').revision,h.id,a.candidate,'linked','补引',h.id,h.messages[0].id,a.candidate,'称呼');
  h=await reopen();
  await apply('accept',a);
  await fs.writeFile(filename,text.slice(0,from)+a.insert+text.slice(to));
  h=await work.reply({id:h.id,parent:a.candidate,body:'再试一版'});
  h=await work.respond({id:h.id,parent:h.messages.at(-1).id,version:a.position.version,kind:'candidate',body:'窗边'});
  run('audit',run('impacts').revision,h.id,a.candidate,'invalid','作者改了称呼');
  assert.equal(run('impacts').acceptedIssues[0].acceptedText,'靠窗');
  h=await reopen();
  const b=make('靠窗','窗边');
  await apply('accept',b);
  await fs.writeFile(filename,text.slice(0,from)+b.insert+text.slice(to));
  assert.equal(run('impacts').acceptedIssues[0].status,'verify');
  assert.equal(h.adopted.insert,'窗边');
  const reverse=a=>({...a,before:a.position,position:a.before});
  await apply('undo',reverse(b));
  assert.equal(h.adopted.insert,'靠窗');
  await apply('redo',b);
  await apply('undo',reverse(b));
  await apply('undo',reverse(a));
  assert.equal(h.adopted,undefined);
  assert.equal(h.position.anchor.quote,'父亲');
})

test('待修独立于复核、补答和交稿，换版可撤回，手改须核对正文',async t=>{
  const {work,text,from,to,filename,reopen,candidate,run}=await setup(t);
  let h=await candidate('靠窗');
  const id=h.messages.at(-1).id,orig=h.messages[0].id;
  const q=()=>run('impacts','--all');
  const save=(cmd,mid,...args)=>run(cmd,q().revision,h.id,mid,...args);
  const phrase=s=>text.slice(0,from)+s+text.slice(to);
  const pos=s=>positionOf(phrase(s),from,from+s.length);
  const record=async data=>{h=await reopen();await work.record(h,data)};
  save('links',id,'linked','补引',h.id,orig,id,'位置');
  save('audit',id,'valid','按原要求');
  const first={candidate:id,body:'靠窗',insert:'靠窗',original:'父亲',before:pos('父亲'),position:pos('靠窗')};
  await fs.writeFile(filename,phrase('靠窗'));
  await record({...first,kind:'accept'});
  assert.equal(q().results[0].audit.status,'valid');
  save('audit',id,'invalid','不能用位置');
  await assert.rejects(work.annotate(q().revision,'resolve',h.id,id,pos('靠窗').version,'误关'),/正文未改/);
  h=await work.reply({id:h.id,parent:id,body:'再写'});
  assert.equal(q().acceptedIssues[0].needsReview,true);
  save('audit',id,'pending','核对亲属');
  assert.equal(q().acceptedIssues[0].status,'open');
  h=await work.respond({id:h.id,parent:h.messages.at(-1).id,version:pos('靠窗').version,kind:'candidate',body:'爸爸',decisions:[{thread:h.id,message:orig,through:h.messages.at(-1).id,reason:'称呼'}]});
  assert.equal(q().acceptedIssues[0].status,'proposed');
  const updated={candidate:h.messages.at(-1).id,body:'爸爸',insert:'爸爸',original:'靠窗',before:pos('靠窗'),position:pos('爸爸')};
  save('audit',updated.candidate,'valid','交稿前');
  await fs.writeFile(filename,phrase('爸爸'));
  await record({...updated,kind:'accept'});
  assert.equal(q().acceptedIssues[0].status,'verify');
  await assert.rejects(work.annotate(q().revision,'resolve',h.id,id,pos('爸爸').version,'不曾复核','replacement'),/采纳后/);
  save('audit',updated.candidate,'valid','复核实际用词');
  save('resolve',id,pos('爸爸').version,'现稿称呼正确','replacement');
  assert.equal(q().acceptedIssues.length,0);
  await fs.writeFile(filename,phrase('靠窗'));
  await record({...updated,kind:'undo',before:updated.position,position:updated.before});
  assert.equal(q().acceptedIssues[0].candidate,id);
  await record({kind:'detach',position:null});
  assert.equal(q().acceptedIssues[0].status,'check-location');
  await fs.writeFile(filename,phrase('老爸'));
  await record({kind:'reanchor',position:pos('老爸')});
  await assert.rejects(work.annotate(q().revision,'resolve',h.id,id,pos('靠窗').version,'旧稿'),/现稿/);
  save('resolve',id,pos('老爸').version,'作者自己改回称呼');
  assert.equal(q().acceptedIssues.length,0);
  assert.equal(await fs.readFile(filename,'utf8'),phrase('老爸'));
  await fs.writeFile(filename,phrase('靠窗'));
  assert.equal(q().acceptedIssues[0].status,'check-location');
});

for(const mode of ['keep','decision','removed']) test('关闭必须有证据 · '+mode,async t=>{
  const {work,text,from,to,filename,reopen,candidate,run}=await setup(t);
  let h=await candidate('靠窗');
  const id=h.messages.at(-1).id,orig=h.messages[0].id;
  const q=()=>run('impacts','--all'),save=(cmd,...args)=>run(cmd,q().revision,h.id,id,...args);
  save('links','linked','补引',h.id,orig,id,'位置');
  const draft=text.slice(0,from)+'靠窗'+text.slice(to);
  const position=positionOf(draft,from,from+2);
  await fs.writeFile(filename,draft);
  await work.record(await reopen(),{kind:'accept',candidate:id,body:'靠窗',insert:'靠窗',original:'父亲',before:positionOf(text,from,to),position});
  save('audit','invalid','位置有误');
  if(mode==='removed') {
    const cut=text.slice(0,from)+text.slice(to);
    await fs.writeFile(filename,cut);
    const p=positionOf(cut,from,from);
    await work.record(await reopen(),{kind:'reanchor',position:p});
    save('resolve',p.version,'作者删除此处','removed');
  } else {
    await assert.rejects(work.annotate(q().revision,'resolve',h.id,id,position.version,'误引',mode,h.id,id),/作者/);
    h=await work.reply({id:h.id,parent:id,body:'保留靠窗'});
    const latest=h.messages.at(-1).id;
    if(mode==='decision') {
      save('links','linked','重引',h.id,latest,latest,'改口');
      save('audit','valid','符合新决定');
      assert.equal(q().acceptedIssues.length,1);
    }
    save('resolve',position.version,'作者确认',mode,h.id,latest,
      ...(mode==='decision'?['--decision',id,h.id,latest]:[]));
  }
  assert.equal(q().acceptedIssues.length,0);
  assert.equal((await reopen()).actions.at(-1).mode,mode);
  if(mode==='decision') {
    assert.equal(q().verifiedRepairs[0].evidence.decisions[0].message,h.messages.at(-1).id);
    await work.reply({id:h.id,parent:h.messages.at(-1).id,body:'还是保留父亲'});
    assert.match(q().acceptedIssues[0].reopenedBecause,/作者决定/);
  }
});

test('背光：两项独立问题、参考改写、已修重开、修订引文及丢失文件',async t=>{
  const {work,text,from,to,filename,reopen,candidate,run}=await setup(t);
  const doc='年表.md',file=path.join(path.dirname(filename),doc);
  const before=positionOf(text,from,to),draft=s=>text.slice(0,from)+s+text.slice(to);
  const pos=s=>positionOf(draft(s),from,from+s.length);
  await fs.writeFile(file,'十五晚班');
  let h=await candidate('钟响');
  const q=()=>run('impacts','--all'),save=(cmd,id,...args)=>run(cmd,q().revision,h.id,id,...args);
  const old=h.messages.at(-1).id;
  save('links',old,'none','原稿无外部决定');
  await fs.writeFile(filename,draft('钟响'));
  await work.record(await reopen(),{kind:'accept',candidate:old,body:'钟响',original:'父亲',insert:'钟响',before,position:pos('钟响')});
  save('audit',old,'invalid','日期不对');
  save('audit',old,'invalid','没有钟','--new');
  assert.equal(q().acceptedIssues.length,2);
  h=await work.reply({id:h.id,parent:old,body:'留等待'});
  h=await work.respond({id:h.id,parent:h.messages.at(-1).id,version:pos('钟响').version,
    kind:'candidate',body:'等钟',basis:[{path:doc,quote:'十五晚班'}]});
  const id=h.messages.at(-1).id;
  await fs.writeFile(filename,draft('等钟'));
  await work.record(h,{kind:'accept',candidate:id,body:'等钟',insert:'等钟',original:'钟响',before:pos('钟响'),position:pos('等钟')});
  save('audit',id,'valid','核实');
  const resolve=()=>{for(const issue of q().acceptedIssues)save('resolve',issue.openedBy,pos('等钟').version,'解决'+issue.reason,'replacement')};
  await assert.rejects(work.annotate(q().revision,'resolve',h.id,old,pos('等钟').version,'误关','replacement'),/openedBy/);
  resolve();
  assert.equal(q().acceptedIssues.length,0);
  save('audit',id,'valid','另一会话核实同一依据');
  assert.equal(q().acceptedIssues.length,0);
  const version=run('reading',doc).version;
  await fs.writeFile(file,'十五晚班，另增票号');
  const issue=q().acceptedIssues[0];
  assert.ok(issue.previousResolution.reason);
  const context=(mode,...only)=>save('context',id,doc,version,run('reading',doc).version,'十五晚班',mode,'日期不变',...only);
  context('unrelated',issue.openedBy);
  assert.equal(q().acceptedIssues.length,1);
  context('recheck',issue.openedBy);
  assert.equal(q().acceptedIssues.length,2);
  context('unrelated');
  assert.equal(q().acceptedIssues.length,0);
  await fs.writeFile(file,'不是十五晚班');
  assert.equal(q().acceptedIssues.length,2);
  assert.match(run('impacts','--file',doc).results[0].materialWarnings[0].reason,/语境/);
  const info=run('inventory','--reading').files.find(row=>row.path===name).reading;
  assert.equal(info.understanding,'recheck');
  assert.equal(info.dependencyChanges[0].candidate,id);
  await fs.writeFile(file,'十六晚班');
  assert.equal(run('impacts').results.find(r=>r.candidate===id).audit,null);
  await assert.rejects(work.annotate(q().revision,'audit',h.id,id,'valid','误判'),/文稿依据/);
  await assert.rejects(work.annotate(q().revision,'resolve',h.id,q().acceptedIssues[0].openedBy,pos('等钟').version,'误关','replacement'),/文稿依据/);
  save('materials',id,'日期更新',doc,run('reading',doc).version,'十六晚班');
  assert.equal((await reopen()).messages.at(-1).basis[1].quote,'十五晚班');
  save('audit',id,'valid','确认修复');resolve();
  assert.equal(q().acceptedIssues.length,0);
  await fs.rename(filename,path.join(path.dirname(filename),'新章.md'));
  run('move-file',name,'新章.md',pos('等钟').version,'只改章名');
  assert.equal(q().acceptedIssues.length,0);
  assert.equal((await reopen()).adopted.candidate,id);
  await fs.rename(file,file+'.old');
  assert.match(run('impacts').results.find(r=>r.candidate===id).materialWarnings[0].reason,/无法读取/);
  assert.equal(q().acceptedIssues.length,2);
});

test('空座：改名后批注、跨章候选和进度一起续接，重复执行不重复追加',async t=>{
  const {work,thread,text,filename,run,reopen}=await setup(t);
  const next='入座.md',other='下车.md',root=path.dirname(filename);
  await fs.writeFile(path.join(root,other),'站台');
  const target=await work.create({path:other,text:'站台',from:0,to:2,body:'接上章'});
  await work.respond({id:target.id,parent:target.messages[0].id,version:target.version,
    kind:'candidate',body:'空座',basis:[{path:name,quote:'父亲'}]});
  const mark=(f,...opts)=>run('mark-read',f,run('reading',f).cursor,'partial','1','座位',...opts);
  mark(name);mark(other,'--depends',name,thread.version);
  const history=require('../skills/penn-review/scripts/history.cjs').openHistory(root,openWork);
  await history.capture();
  await fs.rename(filename,path.join(root,next));
  const move=()=>run('move-file',name,next,thread.version,'作者确认');
  assert.equal(move().threads.length,2);
  assert.equal(move().threads.length,0);
  await history.capture();
  const trail=run('timeline',next,'--follow');
  assert.equal(trail.moves[0].from,name);
  assert.equal(trail.segments[1].snapshots[0].exists,true);
  assert.equal((await reopen()).path,next);
  assert.equal((await work.get(target.id)).messages.at(-1).basis[1].path,next);
  assert.equal(run('reading',other).last.dependencies[0].path,next);
  assert.equal(run('reading',next).last.origin.from,name);
  assert.equal(run('impacts','--file',next).results[0].materialWarnings.length,0);
});

test('旧阅读进度不阻止迁移，连续改名和旧名复用保持身份独立',async t=>{
  const {work,run,filename,text,from,to,candidate}=await setup(t);
  const local=f=>path.join(path.dirname(filename),f);
  const read=f=>run('reading',f);
  const original=read(name);
  run('mark-read',name,original.cursor,'partial','1','旧稿');
  const h=await candidate('靠窗');
  const draft=text.slice(0,from)+'靠窗'+text.slice(to);
  await fs.writeFile(filename,draft);
  await work.record(h,{kind:'accept',candidate:h.messages.at(-1).id,body:'靠窗',original:'父亲',insert:'靠窗',
    before:positionOf(text,from,to),position:positionOf(draft,from,from+2)});
  const move=async(a,b)=>{
    await fs.rename(local(a),local(b));
    assert.ok(run('briefing').warnings.length);
    run('move-file',a,b,read(b).version,'已确认');
    assert.equal(read(b).documentId,original.documentId);
    assert.equal(read(b).status,'changed');
  };
  await move(name,'入座.md');await move('入座.md','候车.md');
  const brief=run('briefing');
  assert.ok(brief.missingReadings.every(m=>m.continued[0]==='候车.md'));
  assert.equal(brief.files[0].reading.moves.length,2);
  await fs.writeFile(filename,'新插章');
  assert.equal(read(name).status,'unread');
  assert.notEqual(read(name).documentId,original.documentId);
  run('mark-read',name,read(name).cursor,'checked','1','新卷');
  assert.equal(read('候车.md').last.reason,'旧稿');
});

test('同章逐项追踪，空 settle 不移除依赖，换版本再查',async t=>{
  const {run,filename}=await setup(t);
  const d='年表.md',src=path.join(path.dirname(filename),d);
  const read=f=>run('reading',f);
  const mark=(...args)=>run('mark-read',name,read(name).cursor,'checked','1','重读',...args);
  await fs.writeFile(src,'十五 纸票');
  const v=read(d).version;
  mark('--condition',d,v,'日期','--condition',d,v,'票种');
  await fs.writeFile(src,'十六 纸票');
  mark('--settle');
  const pending=()=>run('briefing').outstanding;
  assert.equal(pending().length,2);
  const ticket=pending().find(x=>x.condition==='票种');
  run('impact',name,ticket.cursor,ticket.key,'verified','纸票不变');
  assert.deepEqual(pending().map(c=>c.condition),['日期']);
  const verified=run('briefing').files.find(f=>f.path===name).reading;
  assert.equal(verified.verifiedChanges[0].key,ticket.key);
  run('impact',name,verified.cursor,ticket.key,'pending','发现可能的反例');
  assert.equal(pending().length,2);
  run('impact',name,read(name).cursor,ticket.key,'verified','已排除反例');
  const date=pending()[0];
  run('impact',name,date.cursor,date.key,'revise','改日期');
  assert.equal(pending()[0].status,'revise');
  const fresh=read(d).version;
  mark('--condition',d,fresh,'日期','--condition',d,fresh,'票种','--settle');
  assert.equal(pending()[0].status,'revise');
  await fs.writeFile(src,'十七 纸票');
  assert.ok(pending().length>=2);
  mark('--drop-dependency',d,'已删除车站段落');
  assert.equal(pending().length,0);
});

test('空座：单项绑定保留票种修复，日期重开单独核验',async t=>{
  const {work,text,from,to,filename,reopen,candidate,run}=await setup(t);
  const doc='年表.md',file=path.join(path.dirname(filename),doc);
  const before=positionOf(text,from,to),draft=s=>text.slice(0,from)+s+text.slice(to);
  const pos=s=>positionOf(draft(s),from,from+s.length);
  await fs.writeFile(file,'十五晚班 纸票');
  let h=await candidate('钟响');
  const q=()=>run('impacts','--all'),save=(cmd,id,...args)=>run(cmd,q().revision,h.id,id,...args);
  const old=h.messages.at(-1).id;
  save('links',old,'none','原稿无外部决定');
  await fs.writeFile(filename,draft('钟响'));
  await work.record(await reopen(),{kind:'accept',candidate:old,body:'钟响',original:'父亲',insert:'钟响',before,position:pos('钟响')});
  save('audit',old,'invalid','日期不对');
  save('audit',old,'invalid','没有钟','--new');
  assert.equal(q().acceptedIssues.length,2);
  h=await work.reply({id:h.id,parent:old,body:'留等待'});
  h=await work.respond({id:h.id,parent:h.messages.at(-1).id,version:pos('钟响').version,
    kind:'candidate',body:'等钟',basis:[{path:doc,quote:'十五晚班'},{path:doc,quote:'纸票'}]});
  const id=h.messages.at(-1).id;
  await fs.writeFile(filename,draft('等钟'));
  await work.record(h,{kind:'accept',candidate:id,body:'等钟',insert:'等钟',original:'钟响',before:pos('钟响'),position:pos('等钟')});
  save('audit',id,'valid','核实');
  const resolve=()=>{for(const issue of q().acceptedIssues)save('resolve',issue.openedBy,pos('等钟').version,'解决'+issue.reason,'replacement')};
  await assert.rejects(work.annotate(q().revision,'resolve',h.id,old,pos('等钟').version,'误关','replacement'),/openedBy/);
  resolve();
  assert.equal(q().acceptedIssues.length,0);
  save('audit',id,'valid','另一会话核实同一依据');
  assert.equal(q().acceptedIssues.length,0);
  const version=run('reading',doc).version;

  const [date,ticket]=q().verifiedRepairs;
  for(const [item,quote] of [[date,'十五晚班'],[ticket,'纸票']])
    save('bind',item.openedBy,pos('等钟').version,'独立依据','--material',id,doc,quote);
  await fs.writeFile(file,'十六晚班 纸票');
  const v=run('reading',doc).version;
  assert.equal(q().acceptedIssues.length,2);
  save('context',id,doc,version,v,'纸票','unrelated','日期变化不影响票种',ticket.openedBy);
  assert.equal(q().acceptedIssues.length,1);
  save('materials',id,'年表更新',doc,v,'十六晚班',doc,v,'纸票');
  const info=run('briefing');
  assert.equal(info.verifiedRepairs[0].openedBy,ticket.openedBy);
  assert.equal(info.acceptedIssues.length,1);
  const item=info.acceptedIssues[0];
  assert.equal(item.reviewStatus,'pending');
  save('repair-check',date.openedBy,item.signature,'revise','日期冲突');
  assert.equal(q().acceptedIssues[0].reviewStatus,'revise');
  save('context',id,doc,version,v,'纸票','recheck','撤回',ticket.openedBy);
  assert.equal(q().acceptedIssues.length,2);
});

test('理解随原稿迁移，作者补充、撤回及修正向下游传递',async t=>{
  const {thread,work,filename,run}=await setup(t);
  const b=()=>run('briefing'),record=(...args)=>run('understand',b().memoryCursor,...args);
  const initial=b().memoryCursor;
  const fact=record('new','fact','第一章','父亲在场','看下句','初读','--quote',name,thread.version,'父亲');
  const reading=record('new','inference','第一章','父亲亲自到场','找动作','代称有歧义','--uses',fact.topic);
  const pref=record('new','preference','本段','用座位代称','查别处','作者批注','--author',thread.id,thread.messages[0].id,thread.messages[0].id);
  record('new','handoff','本轮','人物是否到场未定','次章','待查','--uses',reading.topic);
  assert.equal(b().handoff.notes.length,1);
  assert.throws(()=>run('understand',initial,pref.topic,'withdraw','过期'));
  assert.throws(()=>record('new','intent','全书','作者要删人物','复查','推测','--uses',fact.topic));
  await work.reply({id:thread.id,parent:thread.messages[0].id,body:'只限这一处'});
  assert.equal(b().handoff.recheck[0].topic,pref.topic);
  record(fact.topic,'fact','第一章','原文只提及父亲','看动作','不能推出到场','--quote',name,thread.version,'父亲');
  assert.equal(b().handoff.recheck.length,3);
  record(pref.topic,'withdraw','作者限定本段');
  assert.equal(run('understanding',pref.topic).history.length,2);
  assert.equal(b().handoff.recheck.length,2);
  await fs.appendFile(filename,'补记');
  assert.equal(b().handoff.recheck.length,3);
});

test('旧路径提前复用，核对双版本后迁移，保留两份正文与旧稿身份',async t=>{
  const {filename,thread,text,reopen,run}=await setup(t);
  const next='雪夜.md',dest=path.join(path.dirname(filename),next);
  const original=run('reading',name);
  run('mark-read',name,original.cursor,'checked','1','雪夜');
  run('understand',run('briefing').memoryCursor,'new','fact','原稿','父亲','下一段','引文','--quote',name,thread.version,'父亲');
  await fs.rename(filename,dest);
  await fs.writeFile(filename,'海风');
  const b=run('briefing');
  assert.deepEqual(b.identityAlerts[0].matches,[next]);
  assert.ok(b.warnings.length);
  assert.throws(()=>run('move-file',name,next,thread.version,'只移动'));
  assert.throws(()=>run('move-file',name,next,thread.version,'复用','--reuse',thread.version));
  run('move-file',name,next,thread.version,'作者确认复用','--reuse',run('reading',name).version);
  assert.equal((await reopen()).path,next);
  assert.equal(run('reading',name).status,'unread');
  assert.equal(run('reading',next).documentId,original.documentId);
  assert.equal(run('briefing').handoff.current[0].passages[0].currentPath,next);
  assert.equal(await fs.readFile(filename,'utf8'),'海风');
  assert.equal(await fs.readFile(dest,'utf8'),text);
});

test('下游问题在版本回退后保留，归组不替其他证据结案',async t=>{
  const {filename,run}=await setup(t);
  const file='年表.md',src=path.join(path.dirname(filename),file);
  const b=()=>run('briefing'),read=f=>run('reading',f);
  await fs.writeFile(src,'十五');
  const version=read(file).version;
  run('mark-read',name,read(name).cursor,'checked','1','对日期','--condition',file,version,'票面','--condition',file,version,'发车日');
  await fs.writeFile(src,'十六');
  const items=b().outstanding;
  run('group-impact',name,items[0].cursor,'验票日期','同一个动作',...items.map(i=>i.key));
  const a=b();
  assert.equal(a.impactGroups.length,1);
  assert.equal(a.impactGroups[0].evidence.length,2);
  const item=a.outstanding[0];
  run('impact',name,item.cursor,item.key,'revise','仍用旧日');
  await fs.writeFile(src,'十六，南站');
  const revised=b().outstanding.find(i=>i.issueId===item.issueId);
  assert.equal(revised.status,'revise');
  assert.equal(revised.reason,'仍用旧日');
  assert.ok(revised.needsRecheck);
  await fs.writeFile(src,'十五');
  const pending=b().outstanding[0];
  assert.equal(pending.issueId,item.issueId);
  assert.equal(pending.reason,'仍用旧日');
  run('impact',name,pending.cursor,pending.key,'verified','作者撤回改期，票面一致');
  assert.equal(b().outstanding.length,0);
});

test('修复引用正文局部，另句改动核实后沿用，否定原句则重开',async t=>{
  const {filename,thread,work,text,from,to,run,reopen}=await setup(t);
  const src='年表.md';
  await fs.writeFile(path.join(path.dirname(filename),src),'纸票');
  const draft=s=>text.slice(0,from)+s+text.slice(to);
  const pos=s=>positionOf(draft(s),from,from+s.length);
  const review=()=>run('impacts','--all');
  const save=(cmd,id,...args)=>run(cmd,review().revision,thread.id,id,...args);
  async function accept(before,after) {
    let h=await reopen();
    if(h.adopted)h=await work.reply({id:h.id,parent:h.messages.at(-1).id,body:'再改'});
    h=await work.respond({id:h.id,parent:h.messages.at(-1).id,version:pos(before).version,
      kind:'candidate',body:after,basis:[{path:src,quote:'纸票'}]});
    const candidate=h.messages.at(-1).id;
    await fs.writeFile(filename,draft(after));
    await work.record(h,{kind:'accept',candidate,body:after,insert:after,original:before,before:pos(before),position:pos(after)});
    return candidate;
  }
  const one='刷卡。',two='他拿纸票。天亮。',three='他拿纸票。天黑。',four='他不拿纸票。天黑。';
  save('audit',await accept('父亲',one),'invalid','票种');
  const issue=review().acceptedIssues[0].openedBy;
  const second=await accept(one,two);
  save('audit',second,'valid','实读');
  save('resolve',issue,pos(two).version,'票种已修','replacement','--material',second,src,'纸票','--passage','纸票');
  const brief=()=>run('briefing');
  run('understand',brief().memoryCursor,'new','handoff','车站','票种已修','核天色','已采纳',
    '--repair',issue,'--candidate',second,'--choice',second);
  assert.equal(brief().handoff.notes.length,1);
  const third=await accept(two,three);
  assert.equal(brief().handoff.outdated.length,1);
  assert.ok(brief().handoff.choices.some(c=>c.candidate===third && c.acceptedText===three));
  assert.equal(review().acceptedIssues.length,1);
  save('audit',third,'valid','只改天色');
  assert.equal(review().verifiedRepairs[0].carried,true);
  const dream='梦里。他拿纸票。天黑。醒来是电子票。';
  save('audit',await accept(three,dream),'valid','只核原句');
  assert.match(review().acceptedIssues[0].reopenedBecause,/梦境/);
  save('audit',await accept(dream,four),'valid','再核');
  assert.match(review().acceptedIssues[0].reopenedBecause,/语境/);
});

test('新章反证、明示反驳和作者限定均使旧交接停止生效',async t=>{
  const {run,filename,thread}=await setup(t);
  const b=()=>run('briefing'),add=(...args)=>run('understand',b().memoryCursor,...args);
  const a=add('new','inference','候车','他没看通知','查短信','初读','--watch','改期','--quote',name,thread.version,'父亲');
  add('new','handoff','候车','按无意记错改','站台','暂定','--uses',a.topic);
  const d='短信.md';
  await fs.writeFile(path.join(path.dirname(filename),d),'断电前，已经读完改期通知。');
  let h=b().handoff;
  assert.equal(h.notes.length,0);
  assert.equal(h.leads[0].hits[0].path,d);
  const v=run('reading',d).version;
  const k=add('new','knowledge','候车','他看过通知','核对动机','短信','--quote',d,v,'改期通知','--relation','refutes',a.topic);
  h=b().handoff;
  assert.equal(h.leads[0].links[0].mode,'refutes');
  assert.equal(h.outdated.length,1);
  add(a.topic,'inference','候车','他可能在隐瞒','查听者','已知改期','--uses',k.topic);
  assert.ok(b().handoff.current.some(i=>i.topic===a.topic));
  const m=thread.messages[0].id;
  const pref=add('new','preference','全书','都用代称','找反例','初读','--author',thread.id,m,m);
  assert.ok(b().handoff.recheck.find(i=>i.topic===pref.topic).reasons.some(x=>x.includes('范围')));
});

test('任务结案自动隔离旧交接，重开和阅读变化均留可追溯差异',async t=>{
  const {run,filename}=await setup(t);
  const d='年表.md',src=path.join(path.dirname(filename),d),b=()=>run('briefing'),read=f=>run('reading',f);
  await fs.writeFile(src,'十五');
  run('mark-read',name,read(name).cursor,'checked','1','票面','--condition',d,read(d).version,'验票');
  await fs.writeFile(src,'十六');
  const change=status=>{
    const doc=read(name),inv=b().files.find(f=>f.path===name).reading;
    const i=[...inv.dependencyChanges,...inv.verifiedChanges][0];
    run('impact',name,doc.cursor,i.key,status,'笔录与票面分开');
  };
  change('revise');
  const id=b().outstanding[0].issueId;
  const note=run('understand',b().memoryCursor,'new','handoff','十九章','改票面','验票','日期错','--impact',id,'--reading',name);
  assert.equal(b().handoff.notes[0].topic,note.topic);
  change('misread');
  const h=b().handoff;
  assert.equal(h.notes.length,0);
  assert.equal(h.outdated[0].changes[0].now.outcome,'misread');
  assert.equal(h.live.find(x=>x.id===id).status,'verified');
  run('understand',b().memoryCursor,note.topic,'handoff','十九章','无需修改','下一章','已核','--impact',id);
  change('deferred');
  assert.equal(b().handoff.outdated[0].changes[0].now.status,'pending');
  assert.equal(b().outstanding[0].outcome,'deferred');
});

test('笔录不是票面：只凭理由不能关闭，保留误读结论和修正证据',async t=>{
  const {work,filename,run,thread,reopen,text,from,to}=await setup(t);
  const source='年表.md',body='票面十六。笔录十五。';
  await fs.writeFile(path.join(path.dirname(filename),source),'口述十五');
  const h=await work.respond({id:thread.id,parent:thread.messages[0].id,version:thread.version,
    kind:'candidate',body,basis:[{path:source,quote:'口述十五'}]});
  const id=h.messages.at(-1).id;
  const draft=text.slice(0,from)+body+text.slice(to),pos=positionOf(draft,from,from+body.length);
  await fs.writeFile(filename,draft);
  await work.record(await reopen(),{kind:'accept',candidate:id,body,insert:body,original:'父亲',before:positionOf(text,from,to),position:pos});
  const b=()=>run('briefing'),save=(cmd,key,...args)=>run(cmd,b().revision,thread.id,key,...args);
  const old=save('audit',id,'invalid','十五有误');
  const note=run('understand',b().memoryCursor,'new','handoff','验票','改十五','下一句','原判断','--repair',old.id);
  save('audit',id,'valid','十五是笔录');
  await assert.rejects(work.annotate(b().revision,'resolve',thread.id,old.id,pos.version,'判断错误','misread'),/反证/);
  save('resolve',old.id,pos.version,'票面与口述分开','misread','--material',id,source,'口述十五',
    '--passage','笔录十五','--frame','实际票面','票面十六');
  const after=b();
  assert.equal(after.verifiedRepairs[0].outcome,'misread');
  assert.equal(after.handoff.outdated[0].topic,note.topic);
  assert.equal(after.handoff.live.find(x=>x.kind==='repair').outcome,'misread');
  assert.equal(after.verifiedRepairs[0].evidence.frames[0].label,'实际票面');
});

test('更正作者偏好后能按同一条原话找到受影响的建议',async t=>{
  const {run,candidate,thread,work}=await setup(t);
  const h=await candidate('空位'),id=h.messages.at(-1).id,m=thread.messages[0].id;
  const b=()=>run('briefing');
  run('links',b().revision,thread.id,id,'linked','从上下文取代称',thread.id,m,id,'位置');
  const pref=run('understand',b().memoryCursor,'new','preference','本段','用座位代称','找例外','作者原话','--author',thread.id,m,id);
  await work.reply({id:h.id,parent:id,body:'这一次保留父亲'});
  const affected=b().handoff.affected;
  assert.ok(affected.some(a=>a.topic===pref.topic && a.id===id && a.sharedEvidence));
});

test('纠正误读保留间接引用和包含引文，逐项核验，旧复核不能结案',async t=>{
  const {run,filename,thread,work,text}=await setup(t);
  const file='潮痕.md',b=()=>run('briefing'),add=(...a)=>run('understand',b().memoryCursor,...a);
  await fs.writeFile(path.join(path.dirname(filename),file),'岑青的手机关机了。');
  const a=add('new','inference','码头','岑青不知情','看回执','关机','--quote',file,run('reading',file).version,'手机关机了');
  const sub=add('new','inference','渡口','无心之失','查收件时间','推测','--uses',a.topic);
  const send=(h,...args)=>run('respond',h.id,h.messages[0].id,h.version,'candidate','靠窗','--creation','narrative',...args).message;
  const m=send(thread,'--topic',sub.topic,sub.id,'无心');
  const h=await work.create({path:name,text,from:0,to:2,body:'试写'});
  send(h,'--basis',file,'岑青的手机关机了。');
  const audit=why=>run('audit',run('impacts').revision,thread.id,m.id,'valid',why);
  audit('初读');
  add(a.topic,'withdraw','有签收回执');
  const jobs=()=>run('corrections'),resolve=(job,status)=>run('correction',jobs().memoryCursor,job.key,status,'已读回执');
  const list=b().handoff.corrections.open;
  assert.equal(list.length,2);
  const direct=list.find(j=>j.candidate===m.id),other=list.find(j=>j!==direct);
  assert.equal(direct.routes[0].chain.length,2);
  assert.equal(other.routes[0].match,'contained');
  assert.throws(()=>resolve(direct,'valid'));
  resolve(other,'unrelated');
  assert.equal(jobs().open.length,1);
  const note=add('new','handoff','复核','等重读','看动作','待定','--correction',direct.key);
  run('audit',run('impacts').revision,h.id,other.candidate,'valid','另一个理由');
  assert.equal(jobs().open.length,1);
  assert.ok(b().handoff.notes.some(i=>i.topic===note.topic));
  audit('动作仍成立');
  assert.ok(b().handoff.outdated.some(i=>i.topic===note.topic));
  resolve(direct,'valid');
  audit('再读动作仍成立');
  assert.equal(b().handoff.corrections.open.length,0);
  resolve(other,'pending');
  assert.equal(jobs().open.length,1);
});
test('别名线索只排除当前内容，变化后再提示',async t=>{
  const {run,filename,thread}=await setup(t),b=()=>run('briefing');
  const a=run('understand',b().memoryCursor,'new','inference','码头','岑青不知情','找回执','暂定','--entity','person','岑青','阿青|青姐','--quote',name,thread.version,'父亲');
  const edit=s=>fs.writeFile(path.join(path.dirname(filename),'信.md'),s);
  await edit('阿青喜欢茶。');
  const item=()=>run('understanding',a.topic).items[0];
  run('lead',b().memoryCursor,item().hits[0].key,'unrelated','仅口味');
  assert.equal(item().status,'current');
  await edit('阿青亲笔签收了回执。');
  assert.equal(item().status,'recheck');
});

test('片段隔离同一作者消息里的两项决定，明确依赖仍需审查',async t=>{
  const {run,thread}=await setup(t),m=thread.messages[0].id;
  const b=()=>run('briefing'),add=(...a)=>run('understand',b().memoryCursor,...a);
  const a=add('new','intent','局部','位置','回读','原话','--author-part',thread.id,m,m,'常坐的地方');
  const d=add('new','intent','本句','称呼','回看','原话','--author-part',thread.id,m,m,'指代父亲');
  const msg=run('respond',thread.id,m,thread.version,'candidate','靠窗','--topic',d.topic,d.id,'代称','--decision-part',thread.id,m,m,'指代父亲','代称').message;
  assert.equal(msg.decisions[0].part,'指代父亲');
  add(a.topic,'withdraw','地点另议');
  assert.equal(run('corrections').open.length,0);
  add(d.topic,'withdraw','称呼另议');
  const q=run('corrections');
  assert.equal(q.open.length,1);
  assert.throws(()=>run('correction',q.memoryCursor,q.open[0].key,'unrelated','略'));
});

test('逆流：补记遗漏、逐项清查、修正错链，旧判断变更须重核',async t=>{
  const {run,thread,candidate}=await setup(t),m=(await candidate('他也蒙在鼓里')).messages.at(-1).id;
  const b=()=>run('briefing'),q=()=>run('corrections'),add=(...a)=>run('understand',b().memoryCursor,...a);
  const patch=(...a)=>run('premises',b().memoryCursor,m,...a);
  const a=add('new','inference','渡口','他不知道封航','查签收','暂定','--quote',name,thread.version,'除夕');
  const change=(claim,next)=>add(a.topic,'inference','渡口',claim,next,'已签收','--quote',name,thread.version,'除夕');
  const second=change('已收到通知','查动机');
  assert.equal(q().open.length,0);
  assert.deepEqual(b().handoff.coverage.unchecked,[m]);
  const stale=b().memoryCursor;
  patch('uncertain','查旧卡');
  assert.equal(run('coverage').counts.uncertain,1);
  assert.throws(()=>run('premises',stale,m,'none','旧会话'));
  assert.throws(()=>patch('linked','错误','--topic',a.topic,m,'错版'));
  const link=()=>patch('linked','原来漏记','--topic',a.topic,a.id,'用到了不知道');
  link();
  const job=q().open[0];
  assert.equal(job.candidate,m);
  assert.equal(run('coverage',m).candidate.open.length,1);
  const audit=why=>run('audit',b().revision,thread.id,m,'valid',why);
  const finish=()=>run('correction',b().memoryCursor,job.key,'valid','上下文成立');
  audit('核上下文');finish();
  const update=change('已收到通知','查妹妹何时知情');
  assert.equal(update.basisId,second.id);
  assert.equal(q().open.length,0);
  change('签收人为妹妹','查收件人');
  assert.equal(q().open[0].fresh,false);
  assert.throws(finish);
  audit('重新核对收件人');finish();
  patch('none','测试撤销误挂');
  assert.equal(q().superseded.length+q().closed.length,1);
  assert.equal(run('coverage').counts.none,1);
  link();
  assert.equal(run('coverage',m).history.length,4);
  assert.equal(q().open.length,1);
});
test('阅读安排变化不使下游失效，撤回上游和下游后按候选汇总',async t=>{
  const {run,thread}=await setup(t),b=()=>run('briefing'),add=(...a)=>run('understand',b().memoryCursor,...a);
  const seed=(id,next)=>add(id,'inference','渡口','不知封航',next,'推测','--quote',name,thread.version,'父亲');
  const a=seed('new','读二章'),sub=add('new','inference','对话','真心催促','读三章','动机','--uses',a.topic);
  const m=run('respond',thread.id,thread.messages[0].id,thread.version,'candidate','快走','--topic',sub.topic,sub.id,'语气').message;
  seed(a.topic,'查回执');
  assert.ok(b().handoff.current.some(i=>i.id===sub.id));
  assert.equal(run('corrections').open.length,0);
  add(a.topic,'withdraw','有回执');
  add(sub.topic,'withdraw','无法断定');
  const c=b().handoff.coverage;
  assert.deepEqual(c.unfinished,[m.id]);
  assert.equal(c.unfinishedItems,2);
  assert.equal(c.candidates[0].open.length,2);
});

test('回声：逐项存疑、清查续接、核实无关段落与等义改写',async t=>{
  const {run,filename,thread}=await setup(t),file='信.md',write=s=>fs.writeFile(path.join(path.dirname(filename),file),s);
  await write('小青没读信。\n院外有两棵树。');
  const b=()=>run('briefing'),cmd=(c,...a)=>run(c,b().memoryCursor,...a);
  const seed=(id,claim,quote)=>cmd('understand',id,'inference','琴房',claim,'看动机','信件','--quote',file,run('reading',file).version,quote);
  const a=seed('new','她未读','小青没读信。');
  const p=cmd('understand','new','fact','餐桌','有父亲','查座位','原稿','--quote',name,thread.version,'除夕');
  const m=run('respond',thread.id,thread.messages[0].id,thread.version,'candidate','猜信','--topic',a.topic,a.id,'读信','--topic',p.topic,p.id,'场景').message.id;
  const row=()=>run('coverage',m).candidate;
  cmd('premise',m,'confirmed','场景已核',p.topic);
  cmd('premise',m,'uncertain','查信',a.topic);
  cmd('inspect',m,'partial','余读信时间');
  assert.equal(row().findings[1].status,'confirmed');
  assert.equal(row().inspection.status,'partial');
  assert.throws(()=>cmd('inspect',m,'checked','全查'),/她未读.*uncertain/);
  cmd('premise',m,'confirmed','确未读',a.topic);
  cmd('inspect',m,'checked','两项已查');
  assert.deepEqual(b().handoff.coverage.toInspect,[]);
  cmd('understand','new','fact','猜信','有人猜信','重读','查遗漏','--quote',name,thread.version,'父亲','--watch','猜信');
  assert.deepEqual(b().handoff.coverage.newLeads,[m]);
  cmd('inspect',m,'checked','两项已查');
  assert.deepEqual(b().handoff.coverage.newLeads,[]);
  await write('小青没读信。\n院外有三棵树。');
  cmd('retain',a.topic,'refresh','仅树木数量变化');
  cmd('retain',a.topic,'reword','措辞等义','她尚未读信');
  assert.equal(row().inspection.status,'checked');
  assert.equal(run('corrections').open.length,0);
  await write('小青已读信。');
  assert.throws(()=>cmd('retain',a.topic,'refresh','误用'));
  seed(a.topic,'她已读','小青已读信。');
  assert.equal(row().inspection.status,'changed');
  assert.deepEqual(row().findings.map(f=>f.status),['pending','confirmed']);
  const job=run('corrections').open[0];
  cmd('correction',job.key,'revise','要改');
  cmd('premise',m,'uncertain','时序待核',a.topic);
  assert.equal(row().open[0].status,'revise');
  run('audit',b().revision,thread.id,m,'invalid','已读');
  assert.equal(run('corrections').open[0].status,'revise');
  assert.equal(run('corrections').open[0].next,'跟进待改事项');
  cmd('correction',job.key,'invalid','断言错');
  await write('小青已读信。\n三棵树。');
  cmd('retain',a.topic,'refresh','读信未变');
  cmd('retain',a.topic,'reword','语义相同','她读过了');
  assert.equal(run('corrections').closed.length,1);
});

for(const choice of ['keep','accept'])test('替代稿跟踪 '+choice,async t=>{
  const {run,work,text,filename,from,to,candidate,reopen}=await setup(t);
  const h=await candidate('空位'),old=h.messages.at(-1).id,b=()=>run('briefing'),cmd=(c,...a)=>run(c,b().memoryCursor,...a);
  const r=await work.reply({id:h.id,parent:old,body:'换个称呼'}),source=r.messages.at(-1).id;
  const m=run('respond',h.id,source,h.version,'candidate','爸爸','--decision',h.id,source,source,'称呼','--replaces',old,'不用空位','待作者试读').message.id;
  const delivery=()=>b().handoff.coverage.deliveries[0];
  assert.equal(delivery().status,'waiting');
  assert.throws(()=>cmd('replacement',m,'link','误指自身',m,'无'));
  cmd('replacement',m,'link','澄清称呼',old,'待确认');
  assert.equal(delivery().addresses,'澄清称呼');
  assert.deepEqual(run('coverage',old).candidate.replacedBy,[m]);
  assert.throws(()=>cmd('delivery',m,'verified','还未采纳'));
  if(choice==='keep'){
    const x=await work.reply({id:h.id,parent:m,body:'保留原稿'});
    const id=x.messages.at(-1).id;
    assert.throws(()=>cmd('delivery',m,'keep','误引',source));
    cmd('delivery',m,'keep','作者选择',id);
    assert.equal(delivery().status,'kept');
    await work.reply({id:h.id,parent:id,body:'再商量'});
    assert.equal(delivery().status,'reply');
    return;
  }
  const phrase=s=>text.slice(0,from)+s+text.slice(to),pos=s=>positionOf(phrase(s),from,from+s.length);
  const current=await reopen();
  await fs.writeFile(filename,phrase('爸爸'));
  await work.record(current,{candidate:m,body:'爸爸',insert:'爸爸',original:'父亲',before:pos('父亲'),position:pos('爸爸'),kind:'accept'});
  assert.equal(delivery().status,'verify');
  cmd('premises',m,'none','只改称呼');
  cmd('inspect',m,'checked','已查');
  run('audit',b().revision,h.id,m,'valid','核现稿');
  cmd('delivery',m,'verified','回读正文');
  assert.equal(delivery().status,'verified');
  await fs.writeFile(filename,phrase('家人'));
  assert.equal(delivery().status,'verify');
});

test('夜班：跨三稿继承、逐项关闭、手改复发和选择',async t=>{
  const {work,run,candidate,text,from,to,filename,reopen}=await setup(t);
  const h=await candidate('空位'),old=h.messages.at(-1).id,b=()=>run('briefing'),cmd=(c,...a)=>run(c,b().memoryCursor,...a);
  const reply=async body=>(await work.reply({id:h.id,parent:(await reopen()).messages.at(-1).id,body})).messages.at(-1).id;
  const send=async (prev,body)=>{const id=await reply('再写一个');return run('respond',h.id,id,h.version,'candidate',body,
    '--decision',h.id,id,id,'称呼','--replaces',prev,'称呼','待试读').message.id};
  const a=cmd('issue','new','open','父亲称呼',old).key,z=cmd('issue','new','open','动作轻重',old).key;
  const second=await send(old,'爸爸');
  cmd('issue',a,'carry','保留称呼问题',second);
  const wait=await reply('先等等，我明天再看。');
  assert.throws(()=>cmd('delivery',second,'keep','误判',wait));
  cmd('delivery',second,'defer','明天',wait);
  assert.equal(b().handoff.coverage.deliveries[0].status,'deferred');
  const third=await send(second,'阿爸');
  cmd('issue',a,'carry','第三稿',third);
  assert.throws(()=>cmd('issue',a,'resolve','提前',third));
  const phrase=s=>text.slice(0,from)+s+text.slice(to),pos=s=>positionOf(phrase(s),from,from+s.length);
  const current=await reopen();
  await fs.writeFile(filename,phrase('阿爸'));
  await work.record(current,{kind:'accept',candidate:third,body:'阿爸',insert:'阿爸',original:'父亲',before:pos('父亲'),position:pos('阿爸')});
  cmd('premises',third,'none','称呼');
  cmd('inspect',third,'checked','已查');
  run('audit',b().revision,h.id,third,'valid','落稿已核');
  cmd('delivery',third,'verified','落稿');
  cmd('issue',a,'resolve','称呼已定',third);
  const c=b().handoff.coverage;
  assert.deepEqual(c.deliveries.map(d=>d.status),['superseded','verified']);
  assert.deepEqual(c.openIssues.map(i=>i.id),[z]);
  assert.equal(run('issues',a).history.length,4);
  assert.equal(c.deliveries[1].originalRemaining,'待试读');
  await fs.writeFile(filename,phrase('空位'));
  assert.equal(run('issues',a).issues[0].status,'recheck');
  assert.equal(b().handoff.coverage.deliveries[1].status,'verify');
  await work.record(await reopen(),{kind:'reanchor',position:pos('空位')});
  const verdict=(...args)=>run('audit',b().revision,h.id,third,'invalid','手改有问题',...args);
  assert.throws(()=>verdict(),/issue reopen/);
  assert.throws(()=>verdict('--new'),/issue reopen/);
  assert.throws(()=>verdict('--draft','空位'));
  assert.equal(b().acceptedIssues.length,0);
  assert.ok(b().handoff.issues.find(i=>i.id===a).canManual.includes(third));
  cmd('issue',a,'manual','称呼已删除',third);
  assert.equal(b().handoff.coverage.deliveries[1].status,'recheck');
  cmd('issue',z,'manual','动作已删除',third);
  assert.deepEqual(b().handoff.coverage.deliveries.map(d=>d.status),['superseded','manual']);
  await fs.writeFile(filename,phrase('父亲'));
  assert.equal(b().handoff.coverage.deliveries[1].status,'recheck');
  verdict('--draft','阿爸');
  assert.equal(b().acceptedIssues.length,1);
});

test('雾港：否定、暂缓、选上一版，采纳核验后收束后稿提醒',async t=>{
  const {work,run,candidate,text,from,to,filename,reopen}=await setup(t);
  const h=await candidate('空位'),old=h.messages.at(-1).id,b=()=>run('briefing'),cmd=(c,...a)=>run(c,b().memoryCursor,...a);
  const reply=async body=>(await work.reply({id:h.id,parent:(await reopen()).messages.at(-1).id,body})).messages.at(-1).id;
  const send=async(prev,body)=>{const id=await reply('再写一次');return run('respond',h.id,id,h.version,'candidate',body,'--decision',h.id,id,id,'称呼','--replaces',prev,'称呼','试读').message.id};
  const second=await send(old,'爸爸'),third=await send(second,'阿爸');
  for(const [body,mode] of [['我没说要保留原稿，再写一版。','keep'],['别再写了，两版都留着。','reject'],['不用这版，明天再定。','select']]) {
    const id=await reply(body);
    assert.throws(()=>cmd('delivery',third,mode,'误判',id,...mode==='select'?[second]:[]));
  }
  const id=await reply('不要保留原稿，用上一版。');
  assert.throws(()=>cmd('delivery',third,'select','错版',id,old));
  cmd('delivery',third,'select','上一版',id,second);
  const phrase=s=>text.slice(0,from)+s+text.slice(to),pos=s=>positionOf(phrase(s),from,from+s.length);
  const current=await reopen();
  await fs.writeFile(filename,phrase('爸爸'));
  await work.record(current,{kind:'accept',candidate:second,body:'爸爸',insert:'爸爸',original:'父亲',before:pos('父亲'),position:pos('爸爸')});
  cmd('premises',second,'none','称呼');cmd('inspect',second,'checked','已查');
  run('audit',b().revision,h.id,second,'valid','现稿已查');
  cmd('delivery',second,'verified','作者选稿');
  const d=b().handoff.coverage.deliveries;
  assert.deepEqual(d.map(x=>x.status),['verified','superseded']);
  assert.equal(d[1].successor,second);
});

test('长街：第三稿选回第一稿，收束中间稿并逐件处理后稿问题',async t=>{
  const {work,run,candidate,text,from,to,filename,reopen}=await setup(t);
  const h=await candidate('爸爸'),old=h.messages.at(-1).id,b=()=>run('briefing'),cmd=(c,...a)=>run(c,b().memoryCursor,...a);
  const reply=async body=>(await work.reply({id:h.id,parent:(await reopen()).messages.at(-1).id,body})).messages.at(-1).id;
  const send=async(prev,body)=>{const id=await reply('继续试写');return run('respond',h.id,id,h.version,'candidate',body,'--replaces',prev,'称呼','待选').message.id};
  const second=await send(old,'阿爸'),third=await send(second,'他');
  const issue=cmd('issue','new','open','明确亲属关系',third).key;
  const other=cmd('issue','new','open','语气是否亲近',second).key;
  cmd('delivery',third,'select','选第一稿',await reply('用第一版。'),old);
  assert.throws(()=>cmd('issue',issue,'resolve','不能只凭选择',old));
  const phrase=s=>text.slice(0,from)+s+text.slice(to),pos=s=>positionOf(phrase(s),from,from+s.length);
  const current=await reopen();
  await fs.writeFile(filename,phrase('爸爸'));
  await work.record(current,{kind:'accept',candidate:old,body:'爸爸',insert:'爸爸',original:'父亲',before:pos('父亲'),position:pos('爸爸')});
  cmd('premises',old,'none','只改称呼');
  run('links',b().revision,h.id,old,'none','初稿无作者决定');
  cmd('inspect',old,'checked','已查');
  run('audit',b().revision,h.id,old,'valid','核现稿');
  assert.deepEqual(b().handoff.coverage.deliveries.map(d=>d.successor),[old,old]);
  assert.deepEqual(run('issues',issue).issues[0].canResolve,[old]);
  cmd('issue',issue,'resolve','爸爸已明确亲属关系',old);
  assert.deepEqual(b().handoff.coverage.openIssues.map(i=>i.id),[other]);
  await fs.writeFile(filename,phrase('他'));
  assert.equal(run('issues',issue).issues[0].status,'recheck');
});

test('潮线：过期交接和待问只提示更新，不另开候选纠错',async t=>{
  const {run,thread}=await setup(t),b=()=>run('briefing'),add=(...args)=>run('understand',b().memoryCursor,...args);
  const a=add('new','inference','渡台','可能不知道','读签到簿','初读','--quote',name,thread.version,'除夕');
  const m=run('respond',thread.id,thread.messages[0].id,thread.version,'candidate','她递出手电','--topic',a.topic,a.id,'知情').message.id;
  for(const type of ['handoff','question'])add('new',type,'交接','已试写','核对灯','进度','--candidate',m,'--uses',a.topic);
  run('audit',b().revision,thread.id,m,'valid','已核动作');
  const h=b().handoff;
  assert.equal(h.outdated.length,2);
  assert.equal(h.corrections.open.length,0);
  assert.equal(h.affected.length,0);
  add(a.topic,'withdraw','有签收记录');
  assert.equal(b().handoff.corrections.open.length,1);
  assert.deepEqual(b().handoff.corrections.open[0].routes.map(r=>r.kind),['topic']);
});

test('潮线：跨卡改口只影响同一消息里的对应片段，整条引用提示缺失上游',async t=>{
  const {work,text,thread,run}=await setup(t),b=()=>run('briefing');
  const h=await work.create({path:name,text,from:0,to:2,body:'第三章先别动'});
  const msg=(await work.reply({id:thread.id,parent:thread.messages[0].id,body:'二章动作收着点。第三章只讨论。'})).messages.at(-1).id;
  const pref=run('understand',b().memoryCursor,'new','intent','二章','动作克制','看稿','原话','--author-part',thread.id,msg,msg,'二章动作收着点。');
  const mid=run('respond',thread.id,msg,thread.version,'candidate','递手电','--decision-part',thread.id,msg,msg,'二章动作收着点。','二章','--topic',pref.topic,pref.id,'动作').message.id;
  const mark=()=>run('premise',b().memoryCursor,mid,'confirmed','符合原话',pref.topic);
  mark();
  const relate=(...extra)=>run('relate',b().revision,h.id,h.messages[0].id,thread.id,msg,'amend','三章',...extra);
  assert.throws(()=>relate('--part','不存在'));
  relate('--part','第三章只讨论。');
  const row=()=>run('coverage',mid).candidate;
  assert.equal(row().findings[0].status,'confirmed');
  assert.equal(row().findings[0].blocked,false);
  assert.equal(row().missingDecisions.length,0);
  const links=(...extra)=>run('links',b().revision,thread.id,mid,'linked','重新列依据',thread.id,msg,mid,'动作',...extra);
  links();
  assert.equal(row().missingDecisions.length,1);
  assert.ok(b().priorities.some(i=>i.missing?.[0].message===h.messages[0].id));
  links('--part','二章动作收着点。');
  assert.equal(row().missingDecisions.length,0);
  relate('--part','动作收着点。');
  assert.equal(row().missingDecisions.length,1);
  assert.equal(row().findings[0].blocked,true);
});

test('试写参数不能吞掉下一组引用，真正过期另报',async t=>{
  const {run,thread,reopen}=await setup(t),b=()=>run('briefing');
  const a=run('understand',b().memoryCursor,'new','fact','开头','除夕','继续读','日期','--quote',name,thread.version,'除夕');
  const send=(...rest)=>run('respond',thread.id,thread.messages[0].id,thread.version,'candidate','空位',...rest);
  for(const tail of [[],['--topic',a.topic],[a.id,'--creation','polish'],['没有修订ID','理由']])
    assert.throws(()=>send('--topic',a.topic,...tail),/--topic.*主题ID.*修订ID.*理由/);
  assert.throws(()=>send('--basis',name,'--topic',a.topic,a.id,'理由'),/--basis.*引文/);
  assert.equal((await reopen()).messages.length,1);
  run('understand',b().memoryCursor,a.topic,'withdraw','撤回测试');
  assert.throws(()=>send('--topic',a.topic,a.id,'测试'),/过期/);
});

test('潮线：引文仍在但版本变化，禁止留下立即失效的复核',async t=>{
  const {run,filename,thread}=await setup(t),file='灯.md',p=path.join(path.dirname(filename),file);
  await fs.writeFile(p,'两盏灯。');
  const m=run('respond',thread.id,thread.messages[0].id,thread.version,'candidate','灯还亮着','--basis',file,'灯。').message;
  const save=(c,...args)=>run(c,run('impacts','--all').revision,thread.id,m.id,...args);
  await fs.writeFile(p,'三盏灯。');
  assert.throws(()=>save('audit','invalid','盏数变了'),/materials.*灯.md/);
  save('audit','pending','等核');
  save('materials','核对数量',file,run('reading',file).version,'三盏灯。');
  save('audit','invalid','原来盏数不成立');
  assert.equal(run('impacts','--all').results[0].audit.status,'invalid');
});

test('盐路：只采纳一半，整稿失效时单独核验落稿片段，不能冒充整稿通过',async t=>{
  const {work,run,candidate,text,from,to,filename,reopen}=await setup(t);
  const h=await reopen(),id=h.messages[0].id,m=run('respond',h.id,id,h.version,'candidate','陈七开口','--decision',h.id,id,id,'说话者').message.id,b=()=>run('briefing'),cmd=(...a)=>run(a[0],b().memoryCursor,...a.slice(1));
  const snapshot=run('briefing','--summary');
  assert.deepEqual(snapshot.summary,b().summary);
  assert.deepEqual(snapshot.summary.toInspect,[m]);
  assert.equal(snapshot.handoff,undefined);
  assert.equal(snapshot.priorities.length,b().priorities.length);
  const first=cmd('issue','new','open','说话人',m).key;
  const other=cmd('issue','new','open','原信已烧',m).key;
  const s='展开原信，陈七开口',next=text.slice(0,from)+s+text.slice(to);
  await fs.writeFile(filename,next);
  await work.record(await reopen(),{kind:'accept',candidate:m,body:s,insert:s,original:'父亲',before:positionOf(text,from,to),position:positionOf(next,from,from+s.length)});
  const part=q=>cmd('issue',first,'partial','说话人正确',m,q);
  assert.throws(()=>part('陈七开口'));
  cmd('premises',m,'none','直接依据');cmd('inspect',m,'checked','逐项读过');
  run('audit',b().revision,h.id,m,'invalid','原信仍在');
  assert.throws(()=>cmd('issue',first,'resolve','整篇',m));
  assert.throws(()=>part('陈九开口'));
  part('陈七开口');
  const issues=()=>b().handoff.issues;
  assert.deepEqual(issues().map(x=>x.status),['resolved','open']);
  assert.equal(issues()[0].passage,'陈七开口');
  assert.throws(()=>cmd('issue',other,'partial','不能全关',m,'展开原信'));
  const again=(...a)=>run('audit',b().revision,h.id,m,'invalid','重读仍然未修',...a);
  const original=b().acceptedIssues[0].openedBy;
  assert.throws(()=>again(),/--recheck/);
  assert.throws(()=>again('--recheck',m));
  again('--recheck',original);
  again('--recheck',original);
  assert.deepEqual(b().acceptedIssues.map(i=>i.openedBy),[original]);
  assert.equal(issues()[0].status,'resolved');
  await fs.writeFile(filename,next.replace('陈七开口','秋禾念信'));
  assert.equal(issues()[0].status,'recheck');
});

test('盐路：理解已清查不能掩盖漏查的作者决定，引用判断也须独立核对',async t=>{
  const {work,run,candidate,thread}=await setup(t);
  const h=await candidate('陈七'),m=h.messages.at(-1).id,b=()=>run('briefing');
  run('premises',b().memoryCursor,m,'none','仅措辞');
  run('inspect',b().memoryCursor,m,'checked','已核');
  const r=b(),row=r.handoff.coverage.candidates[0];
  assert.equal(row.authorDecisionStatus,'unchecked');
  await assert.rejects(work.respond({id:h.id,parent:m,version:h.version,kind:'candidate',body:'再写'}),/原卡回复/);
  assert.deepEqual(r.summary.toInspect,[]);
  assert.deepEqual(r.summary.authorChecks,[m]);
  assert.ok(r.priorities.some(p=>p.candidate===m&&p.task.includes('links')));
  run('links',r.revision,h.id,m,'none','纯校对');
  assert.deepEqual(b().summary.authorChecks,[]);
  const a=run('understand',b().memoryCursor,'new','fact','开头','除夕','继续读','日期','--quote',name,thread.version,'除夕');
  const next=await work.reply({id:h.id,parent:m,body:'再试一次'});
  const second=run('respond',h.id,next.messages.at(-1).id,h.version,'candidate','除夕','--topic',a.topic,a.id,'日期').message.id;
  assert.deepEqual(b().summary.authorChecks,[second]);
  run('links',b().revision,h.id,second,'linked','作者说',h.id,h.messages[0].id,second,'指代');
  assert.deepEqual(b().summary.authorChecks,[]);
});

test('花园：浏览、局部精读和专项查证不冒充读完，保留同版本连续进度',async t=>{
  const {run,filename}=await setup(t);
  const manuscript='初到庄园\n走廊哭声\n上锁的门\n\n';
  await fs.writeFile(filename,manuscript);
  const read=()=>run('reading',name),mark=(stage,line)=>run('mark-read',name,read().cursor,stage,String(line),'读至场景'),
    summary=()=>run('briefing','--summary').summary.closeReading;
  assert.equal(summary().remaining[0].endLine,3);
  mark('skim',3);mark('checked',3);
  assert.equal(summary().complete,0);
  mark('close',1);mark('checked',3);
  assert.equal(summary().remaining[0].through,1);
  mark('close',3);mark('checked',1);
  assert.deepEqual(summary(),{total:1,complete:1,remaining:[]});
  await fs.appendFile(filename,'新章尾');
  assert.equal(summary().remaining[0].through,0);
  assert.equal(summary().remaining[0].status,'changed');
});

test('花园：首稿沉默单列待选，回复、改写或采纳后不再催选',async t=>{
  const {run,work,filename,text,from,to,candidate,reopen}=await setup(t);
  const h=await candidate('先前'),m=h.messages.at(-1).id;
  const summary=()=>run('briefing','--summary').summary;
  assert.deepEqual(summary().awaitingChoice,[{path:name,thread:h.id,candidate:m}]);
  assert.deepEqual(summary().pending,[]);
  const next=text.slice(0,from)+'先前'+text.slice(to);
  await fs.writeFile(filename,next);
  assert.deepEqual(summary().awaitingChoice,[]);
  await work.record(await reopen(),{kind:'accept',candidate:m,body:'先前',insert:'先前',original:'父亲',before:positionOf(text,from,to),position:positionOf(next,from,to)});
  assert.deepEqual(summary().awaitingChoice,[]);
  const h2=await work.create({path:name,text:next,from,to,body:'再试'});
  const c=await work.respond({id:h2.id,parent:h2.messages[0].id,version:h2.version,kind:'candidate',body:'后来'});
  assert.equal(summary().awaitingChoice.length,1);
  await work.reply({id:h2.id,parent:c.messages.at(-1).id,body:'不用改'});
  assert.deepEqual(summary().awaitingChoice,[]);
});

test('老殘遊記：跨行尋找中文線索，保留實體行號與逐字引證',async t=>{
  const {filename,thread,run}=await setup(t),brief=()=>run('briefing');
  run('understand',brief().memoryCursor,'new','fact','𠮷家','催押','待查','證詞',
    '--quote',name,thread.version,'父亲','--watch','站籠','--watch','黃人瑞');
  const chapter='第七回.md',f=path.join(path.dirname(filename),chapter);
  await fs.writeFile(f,'開頭\r\n上了站\r\n籠了。\r\n黃\n人\n瑞問。\n𠮷\n家');
  const hit=brief().handoff.leads[0].hits[0];
  assert.equal(hit.path,chapter);
  assert.deepEqual(hit.lines,[2,3,4,5,6,7,8]);
  assert.deepEqual(hit.terms,['站籠','黃人瑞','𠮷家']);
  assert.equal(hit.level,'review');
  assert.throws(()=>run('understand',brief().memoryCursor,'new','fact','證人','器具','查','照錄','--quote',chapter,run('reading',chapter).version,'站籠'));
  await fs.writeFile(f,'上了站\n\n籠了。黃  \n人瑞問。');
  assert.equal(brief().handoff.leads.length,0);
});

test('长笔记的散词仅供参考，连续短语和指定的别名仍提醒',async t=>{
  const {filename,thread,run}=await setup(t),brief=()=>run('briefing');
  run('understand',brief().memoryCursor,'new','inference','回目','他到了门口自己先说这是前日的事，坐在桌旁的人却问他谁来作证。','留意','复读',
    '--quote',name,thread.version,'父亲','--watch','店家');
  const f=path.join(path.dirname(filename),'后文.md');
  const hit=async s=>{await fs.writeFile(f,s);return brief().handoff.leads[0].hits[0]};
  assert.equal((await hit('到了晚上，自己读书。')).level,'reference');
  assert.equal((await hit('誰来？店\n家。')).level,'review');
  assert.equal((await hit('谁来\n作证？')).level,'review');
});
test('已处理未回话单列，再问仍需接手',async t=>{
  const {run,thread,work}=await setup(t),summary=()=>run('briefing').summary;
  run('progress',run('inbox').revision,thread.id,thread.messages[0].id,'done','decision','到此为止');
  assert.deepEqual(summary().pending,[]);
  assert.deepEqual(summary().doneWithoutReply,[thread.id]);
  await work.reply({id:thread.id,parent:thread.messages.at(-1).id,body:'再问一句'});
  assert.deepEqual(summary().pending,[thread.id]);
  assert.deepEqual(summary().doneWithoutReply,[]);
});

test('孽海花：回末追踪词不被前十行的常用词挤掉',async t=>{
  const {filename,thread,run}=await setup(t),brief=()=>run('briefing');
  run('understand',brief().memoryCursor,'new','inference','雯青','雯青自己不出聲，倒像做了歹事一般。說書人卻偏在書倒之後插嘴。','查','原段',
    '--quote',name,thread.version,'父亲','--watch','待我喘過氣來','--watch','再和諸位講');
  const f=path.join(path.dirname(filename),'五.md');
  await fs.writeFile(f,'雯青。\r\n'.repeat(156)+'待我喘\r\n過氣來，再和諸位講。');
  const hit=brief().handoff.leads[0].hits[0];
  assert.equal(hit.line,157);
  assert.equal(hit.lines.length,10);
  assert.deepEqual(hit.lines.slice(-2),[157,158]);
  assert.deepEqual(hit.locations,[{term:'待我喘過氣來',from:157,to:158},{term:'再和諸位講',from:158,to:158}]);
});

test('孽海花：首次试稿后保留原文，拒绝猜测，作者再改口重核',async t=>{
  const {thread,run,work,candidate,reopen,filename,text}=await setup(t);
  const m=(await candidate('微微一笑')).messages.at(-1).id;
  const cmd=(c,...a)=>run(c,run('briefing').memoryCursor,...a);
  const id=cmd('issue','new','open','笑与步子',m).key;
  const keep=msg=>cmd('issue',id,'keep','留原句',m,'--author',msg);
  const reply=async body=>(await work.reply({id:thread.id,parent:(await reopen()).messages.at(-1).id,body})).messages.at(-1).id;
  for(const s of ['不要保留原文','保留原文？','保留原文。再想想','先不用']){const x=await reply(s);assert.throws(()=>keep(x),/须引用/);}
  const msg=await reply('保留原文。');
  assert.throws(()=>keep(msg),/清查/);
  run('links',run('impacts','--all').revision,thread.id,m,'none','无其他决定');
  cmd('premises',m,'none','只改动作');
  run('audit',run('impacts','--all').revision,thread.id,m,'invalid','退稿');
  cmd('inspect',m,'checked','已读原卡');
  assert.throws(()=>keep(thread.messages[0].id));
  keep(msg);
  const item=()=>run('coverage').issues[0];
  assert.equal(item().status,'resolved');
  assert.equal(item().author.message,msg);
  await fs.writeFile(filename,text.replaceAll('父亲','父親'));
  assert.equal(item().status,'recheck');
  await fs.writeFile(filename,text);
  assert.equal(item().status,'resolved');
  await reply('还是想试试');
  assert.equal(item().status,'recheck');
  assert.throws(()=>keep(msg));
});

test('孽海花：线索成组登记，错一项先不写，逐项可追溯与撤回',async t=>{
  const {filename,thread,run}=await setup(t),b=()=>run('briefing');
  run('understand',b().memoryCursor,'new','fact','落簪','數目','回查','初讀',
    '--quote',name,thread.version,'父亲','--watch','簪');
  for(const n of [14,15])await fs.writeFile(path.join(path.dirname(filename),n+'.md'),'簪'+n);
  const before=b(),[x,y]=before.handoff.leads[0].hits.map(h=>h.key);
  const pair=[x,'unrelated','甲場',y,'unrelated','乙場'];
  const batch=(cursor,...args)=>run('lead',cursor,'--batch',...args);
  for(const bad of [x,'missing'])assert.throws(()=>batch(before.memoryCursor,...pair.slice(0,3),bad,'unrelated','乙'));
  assert.equal(b().memoryCursor,before.memoryCursor);
  const result=batch(before.memoryCursor,...pair);
  assert.equal(result.written,2);
  assert.equal(result.entries[1].parent,result.entries[0].id);
  assert.throws(()=>batch(before.memoryCursor,...pair));
  assert.equal(batch(b().memoryCursor,...pair).written,0);
  run('lead',b().memoryCursor,x,'recheck','重新核对甲');
  assert.deepEqual(b().handoff.leads[0].hits.map(h=>h.key),[x]);
});

test('长篇读记中通用叙述词只提示，指定追踪和确切重合仍复核',async t=>{
  const {thread,run}=await setup(t),b=()=>run('briefing');
  const add=(s,...watch)=>run('understand',b().memoryCursor,'new','inference','卷','說書人'+s,'回看','意見','--quote',name,thread.version,'父亲',...watch).topic;
  const a=add('隔簾聽見聲響卻不肯說出真相。隔壁究竟坐著何人，誰敢斷言？');
  const b1=add('偏在急處收場。等開了箱，珠寶去向仍舊未明，留待讀者琢磨。','--watch','說書人');
  const c=add('學了個口吻。老爺心知有鬼，仍端茶送客，只當今日無事發生。');
  const rel=(x,y)=>b().handoff.leads.find(l=>l.topic===x).related.find(r=>r.topic===y);
  assert.equal(rel(a,c).level,'reference');
  assert.equal(rel(b1,c).level,'review');
  const d=add('在旁添了一筆，隔簾聽見的卻是兩人在談閒話，聲音聽不真切。');
  assert.equal(rel(a,d).level,'review');
});

test('好逑传：后读回目让删掉的旧话重新可见，结论按段复核',async t=>{
  const {work,run,filename}=await setup(t),dir=path.dirname(filename),b=()=>run('briefing');
  const text='鼓\n不打不響，鐘不撞不鳴。',file='八.md';
  await fs.writeFile(path.join(dir,file),text);
  const h=await work.create({path:file,text,from:0,to:text.length,body:'短些'});
  const draft=await work.respond({id:h.id,parent:h.messages[0].id,version:h.version,kind:'candidate',body:'俗話說。'});
  const id=draft.messages.at(-1).id;
  assert.deepEqual(b().summary.echoChecks,[]);
  const other=path.join(dir,'十六.md'),scene='仇太監道：「鼓不打不響，鐘不撞不鳴。」';
  await fs.writeFile(other,'另起。\n'+scene);
  const first=b(),echo=first.handoff.coverage.candidates.find(r=>r.candidate===id).echoes[0];
  assert.deepEqual(echo.matches.map(m=>[m.term,m.from]),[['鼓不打不響',2],['鐘不撞不鳴',2]]);
  assert.equal(first.summary.echoChecks[0].candidate,id);
  run('echo',first.memoryCursor,echo.key,'safe','两处各有用意，作者尚未决定');
  assert.deepEqual(b().summary.echoChecks,[]);
  assert.throws(()=>run('echo',first.memoryCursor,echo.key,'loss','旧交接'));
  await fs.writeFile(other,'另起。\n'+scene+'甲'.repeat(40));
  const changed=b(),key=changed.summary.echoChecks[0].key;
  assert.notEqual(key,echo.key);
  assert.throws(()=>run('echo',changed.memoryCursor,echo.key,'safe','过期'));
  run('echo',changed.memoryCursor,key,'unrelated','只有词面重复');
  await fs.appendFile(other,'\n別處');
  assert.deepEqual(b().summary.echoChecks,[]);
  await fs.appendFile(other,'\n'+scene);
  const repeat=b(),next=repeat.summary.echoChecks[0];
  assert.notEqual(next.key,key);
  assert.equal(run('coverage',id).candidate.echoes[0].matches.length,4);
  run('echo',repeat.memoryCursor,next.key,'loss','两位说媒人的套话');
  assert.equal(b().summary.echoChecks[0].status,'loss');
  assert.equal(run('coverage',id).history.filter(e=>e.operation==='echo').length,3);
  assert.equal(await fs.readFile(path.join(dir,file),'utf8'),text);
});

test('跨回对读区分候选删词与实收稿复原，定位变动不丢证据',async t=>{
  const {work,run,filename}=await setup(t),dir=path.dirname(filename);
  const text='說便是這等說，祇是如今那裏有？',file='三.md';
  await fs.writeFile(path.join(dir,file),text);
  const h=await work.create({path:file,text,from:0,to:text.length,body:'短些'});
  const draft=await work.respond({id:h.id,parent:h.messages[0].id,version:h.version,kind:'candidate',body:'銀子呢？'});
  const m=draft.messages.at(-1),insert='說便是這等說，銀子呢？';
  await fs.writeFile(path.join(dir,file),insert);
  await work.record(draft,{kind:'accept',candidate:m.id,body:m.body,insert,original:text,
    before:positionOf(text,0,text.length),position:positionOf(insert,0,insert.length)});
  const other=path.join(dir,'十二.md');
  await fs.writeFile(other,'水運說便是\n這等說，轉又相請。');
  const snapshot=()=>run('coverage',m.id),s=snapshot(),e=s.candidate.echoes[0];
  assert.equal(s.candidate.selection,text);
  assert.equal(s.candidate.prose.current,insert);
  assert.ok(e.matches.every(a=>a.proposalDrops&&a.currentDrops===false&&a.from===1&&a.to===2));
  run('echo',s.memoryCursor,e.key,'safe','原话已恢复');
  assert.equal(snapshot().candidate.echoes[0].status,'safe');
  assert.deepEqual(run('briefing').summary.echoChecks,[]);
});

test('玉娇梨：无重字仍按候选对读，精读到哪回就核到哪回',async t=>{
  const {run,work,filename}=await setup(t),dir=path.dirname(filename);
  const file='八.md',text='他怕背不熟，只管催。';
  await fs.writeFile(path.join(dir,file),text);
  const h=await work.create({path:file,text,from:0,to:text.length,body:'试缩'});
  const id=(await work.respond({id:h.id,parent:h.messages[0].id,version:h.version,kind:'candidate',body:'他便催促。'})).messages.at(-1).id;
  const b=()=>run('briefing'),mark=f=>run('mark-read',f,run('reading',f).cursor,'close','1','顺读全回');
  const other='九.md',another='十.md';
  await fs.writeFile(path.join(dir,other),'席间借净手偷看曲词。');
  await fs.writeFile(path.join(dir,another),'树外有客来。');
  assert.deepEqual(b().summary.rereadChecks,[]);
  mark(other);mark(another);
  const first=b();
  assert.deepEqual(first.summary.echoChecks,[]);
  assert.equal(first.summary.rereadChecks[0].pending.length,2);
  const save=(cursor,...paths)=>run('reread',cursor,id,'loss','读者先知道的笑意',...paths);
  assert.throws(()=>save(first.memoryCursor,other,file));
  save(first.memoryCursor,other);
  assert.throws(()=>save(first.memoryCursor,another));
  const second=b();
  assert.deepEqual(second.summary.rereadChecks[0].losses,[other]);
  assert.deepEqual(second.summary.rereadChecks[0].pending,[another]);
  run('reread',second.memoryCursor,id,'safe','逐回重核过',other,another);
  assert.deepEqual(b().summary.rereadChecks,[]);
  assert.equal(run('coverage',id).history.filter(e=>e.operation==='reread').length,2);
  await fs.writeFile(path.join(dir,other),'他一口气唱完。');
  mark(other);
  assert.deepEqual(b().summary.rereadChecks[0].pending,[other]);
});

test('平妖传：同样的动作不等于伏笔，保留反证，改判后不复报',async t=>{
  const {work,run,filename}=await setup(t),dir=path.dirname(filename);
  const file='七.md',text='有难便喊我名字。',later='十.md';
  await fs.writeFile(path.join(dir,file),text);
  await fs.writeFile(path.join(dir,later),'道士听见熟人的名号，赶过去看。');
  const h=await work.create({path:file,text,from:0,to:text.length,body:'试缩'});
  const id=(await work.respond({id:h.id,parent:h.messages[0].id,version:h.version,kind:'candidate',body:'有事我帮你。'})).messages.at(-1).id;
  run('mark-read',later,run('reading',later).cursor,'close','1','逐段读完');
  const b=()=>run('briefing'),save=(s,...args)=>run('reread',b().memoryCursor,id,s,'改后没有交代喊谁',...args,later);
  save('loss');
  assert.deepEqual(b().summary.untestedLosses,[{candidate:id,path:file,others:[later]}]);
  assert.throws(()=>save('loss','--test','parallel','相同动作'));
  assert.throws(()=>save('loss','--test','setup','改后没有交代喊谁'));
  const check=()=>run('coverage',id).candidate.rereads.find(e=>e.path===later);
  save('loss','--test','setup','听见并不等于奉命');
  assert.deepEqual(b().summary.untestedLosses,[]);
  assert.equal(check().test.relation,'setup');
  save('loss','--test','echo','未写事先约定');
  assert.equal(check().test.counter,'未写事先约定');
  save('safe','--test','parallel','后文另有补述');
  assert.deepEqual(b().summary.rereadChecks,[]);
  assert.equal(check().status,'safe');
  assert.equal(run('coverage',id).history.filter(e=>e.operation==='reread').length,4);
});

test('九命奇冤：主动试写归主笔，作者没有说过的话不作决定',async t=>{
  const {work,run,filename,thread}=await setup(t),file='公案.md',text='看官且住。\r\n他走了。他走了。';
  const f=path.join(path.dirname(filename),file);
  await fs.writeFile(f,text);
  const version=run('reading',file).version,gen=run('list').generation;
  const pitch=(q='看官且住。',v=version,g=gen)=>run('pitch',file,v,g,q,'让说书人先卖个关子。');
  assert.throws(()=>pitch('他走了。'));
  assert.throws(()=>pitch(undefined,undefined,'old'));
  assert.throws(()=>pitch(undefined,thread.version));
  const card=pitch();
  assert.equal(card.pending,true);
  assert.equal(pitch().id,card.id);
  assert.throws(()=>pitch('且住'));
  const a=await work.get(card.id);
  assert.equal(a.messages[0].role,'ai');
  assert.equal(a.messages[0].initiative,true);
  assert.ok(run('list',file).threads.some(x=>x.id===card.id));
  const reply=run('respond',card.id,card.parent,version,'candidate','看官且猜，他這一去為著甚麼？','--generation',gen,'--creation','proposal');
  assert.equal(pitch().pending,false);
  const b=run('briefing');
  assert.ok(b.summary.awaitingChoice.some(s=>s.candidate===reply.message.id));
  assert.equal(b.warnings.length,0);
  assert.equal(await fs.readFile(f,'utf8'),text);
  const r=await work.reply({id:card.id,parent:reply.message.id,body:'保留原文。'});
  assert.equal(r.messages.at(-1).role,'author');
  assert.ok(run('coverage',reply.message.id).candidate.firstKeep);
});
