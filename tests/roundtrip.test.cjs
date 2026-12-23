'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const {openWork,digest} = require('../skills/penn-review/scripts/penn.cjs');
const cli = path.resolve(__dirname,'../skills/penn-review/scripts/review.cjs');
const name = '公筷.md';

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'penn-test-'));
  t.after(async()=>fs.rm(root,{recursive:true,force:true}));
  const bytes = await fs.readFile(path.resolve(__dirname,'../fixtures',name));
  const filename = path.join(root,name);
  await fs.writeFile(filename,bytes);
  // Editor offsets and CLI manuscript text use LF. Keep disk bytes unchanged.
  const text = bytes.toString().replace(/\r\n?/g,'\n');
  const work = openWork(root);
  const from = text.lastIndexOf('父亲');
  const create = (body='要不要改？',data={})=>work.create({path:name,text,from,to:from+2,body,...data});
  const run = (cmd,...args)=>JSON.parse(execFileSync(process.execPath,[cli,cmd,root,...args],{encoding:'utf8'}));
  return {work,root,filename,bytes,text,create,run};
}
function respond(thread,kind='candidate',body='靠窗') {
  return {id:thread.id,parent:thread.messages.at(-1).id,version:thread.version,kind,body};
}

test('作者改口可反查跨章候选，待处理列表为空时也能复核',async t=>{
  const {work,create,run,root,filename,bytes}=await setup(t);
  const src=async (file,body)=>{
    await fs.writeFile(path.join(root,file),'线索');
    const h=await work.create({path:file,text:'线索',from:0,to:2,body});
    return {thread:h.id,message:h.messages[0].id,through:h.messages[0].id,reason:body};
  };
  const identity=await src('二十.md','女人是姑姑');
  const knows=await src('八.md','他没认出');
  const flag=d=>['--decision',d.thread,d.message,d.through,d.reason];
  const make=async (body,...links)=>{
    const t=await create();
    const args=['respond',t.id,t.messages[0].id,t.version,'candidate',body,...links.flatMap(flag)];
    const result=run(...args);
    assert.equal(run(...args).message.id,result.message.id);
    return result;
  };
  const first=await make('您找谁？',identity,knows);
  const second=await make('她是谁？',knows);
  await make('旧写法');
  assert.equal(first.message.decisions[0].quote,'女人是姑姑');
  assert.equal(run('impacts').unlinked,1);
  assert.equal(run('impacts',identity.thread,identity.message).results.length,1);
  const a=await work.respond(respond(await work.get(knows.thread),'answer','明白'));
  await work.respond(respond(await work.get(identity.thread),'answer','收到'));
  assert.deepEqual(run('impacts').results,[]);
  const correction=await work.reply({id:a.id,parent:a.messages.at(-1).id,body:'反过来，别的照旧'});
  await work.respond(respond(correction,'answer','收到'));
  assert.equal(run('list').threads.length,0);
  const report=run('impacts');
  assert.deepEqual(new Set(report.results.map(r=>r.candidate)),new Set([first.message.id,second.message.id]));
  assert.ok(report.results.every(r=>r.needsReview && r.links.length===1 &&
    r.links[0].change.later[0].body==='反过来，别的照旧'));
  const target=run('list',name,'--all').threads.find(t=>t.id===first.id);
  assert.equal(target.decisionWarnings[0].candidate,first.message.id);
  assert.equal(run('impacts',identity.thread).results[0].needsReview,false);
  const latest=(await work.get(knows.thread)).messages.at(-1).id;
  identity.through=(await work.get(identity.thread)).messages.at(-1).id;
  const updated=await make('姑姑！',identity,{...knows,message:correction.messages.at(-1).id,through:latest});
  assert.equal(run('impacts').results.length,2);
  assert.equal(run('impacts',knows.thread).results.length,3);
  assert.equal(run('impacts',knows.thread,correction.messages.at(-1).id).results[0].candidate,updated.message.id);
  assert.deepEqual(await fs.readFile(filename),bytes);
});

test('决定依据拒绝 AI 消息、过期来源和重复关联，来源丢失不吞掉候选',async t=>{
  const {work,create,run,root}=await setup(t);
  const s=await create('父亲靠窗');
  const target=await create();
  const d={thread:s.id,message:s.messages[0].id,through:s.messages[0].id,reason:'座位'};
  const next=await work.respond(respond(s,'answer','明白'));
  const opts={...respond(target),decisions:[d]};
  await assert.rejects(work.respond(opts),/来源讨论已有变化/);
  d.through=next.messages.at(-1).id;
  await assert.rejects(work.respond({...opts,decisions:[{...d,message:d.through}]}),/作者消息/);
  await assert.rejects(work.respond({...opts,decisions:[d,d]}),/重复/);
  await assert.rejects(work.respond({...opts,kind:'answer'}),/只有候选/);
  await work.respond(opts);
  await assert.rejects(work.respond({...opts,decisions:[{...d,reason:'不同理由'}]}),/已被处理/);
  await fs.rename(path.join(root,'.penn','threads',s.id),path.join(root,'removed'));
  assert.match(run('impacts').results[0].links[0].change.reason,/来源讨论不存在/);
});


test('两轮往返，重开后不重复；正文逐字节相同',async t=>{
  const {text,work,create,run,root,filename,bytes} = await setup(t);
  const caret = text.indexOf('\n\n刚')+1;
  const a = await create('写摆筷子的动作',{from:caret,to:caret});
  const b = await create('这里是不是要换个说法？先问我。');
  const first=run('list',name);
  assert.equal(first.threads.length,2);
  assert.equal(first.threads[0].anchor.quote,'');
  assert.equal(first.threads[1].anchor.quote,'父亲');
  assert.equal(first.threads[1].current.from,text.lastIndexOf('父亲'));
  assert.equal(first.manuscripts[name],text);
  const answer=(item,kind,body)=>run('respond',item.id,item.messages.at(-1).id,item.version,kind,body);
  const one=answer(a,'candidate','我照旧摆了三双筷子。');
  const again=answer(a,'candidate','我照旧摆了三双筷子。');
  assert.equal(again.message.id,one.message.id);
  const question=answer(b,'question','你想让读者先看到什么？');
  assert.equal(run('list').threads.length,0);
  await work.reply({id:b.id,parent:question.message.id,body:'他常坐的地方，就在窗边。'});
  const second=run('list');
  assert.equal(second.threads.length,1);
  assert.equal(second.threads[0].id,b.id);
  answer(second.threads[0],'candidate','靠窗');
  const reopened=await openWork(root).list(name);
  assert.deepEqual(reopened.threads.map(x=>x.messages.map(m=>m.kind)),[['comment','candidate'],['comment','question','reply','candidate']]);
  assert.equal(run('list','--all').threads.length,2);
  assert.equal(run('list').threads.length,0);
  assert.deepEqual(await fs.readFile(filename),bytes);
});
test('两个写入者同时回应同一条消息，只有一个成功，另一个得到刷新提示',async t=>{
  const {work,create}=await setup(t);
  const thread=await create();
  const replies=await Promise.allSettled([
    work.respond(respond(thread,'answer','有些直白。')),
    work.reply({...respond(thread),body:'还是保留吧。'})
  ]);
  assert.equal(replies.filter(x=>x.status==='fulfilled').length,1);
  assert.match(replies.find(x=>x.status==='rejected').reason.message,/刷新/);
  const next=await work.get(thread.id);
  assert.equal(next.messages.length,2);
  assert.equal(next.messages[1].parent,thread.messages[0].id);
});
test('前文加段可重定位；同文多处、原词缺失和迟到回复均不误定位',async t=>{
  const {work,text,create,filename,run}=await setup(t);
  const thread=await create();
  const prefix='另起一段。\n\n';
  assert.equal(work.locate(thread,prefix+text).from,thread.anchor.from+prefix.length);
  assert.equal(work.locate(thread,text+text),null);
  const newer=text.slice(0,thread.anchor.from)+'他'+text.slice(thread.anchor.to);
  assert.equal(work.locate(thread,newer),null);
  await fs.writeFile(filename,newer);
  await assert.rejects(work.respond(respond(thread)),/原稿已变化/);
  const current=run('list').threads[0];
  assert.equal(current.current,null);
  await assert.rejects(work.respond(respond(current)),/位置待确认/);
  const question=await work.respond(respond(current,'question','请确认这处是否仍需改写？'));
  assert.equal(question.messages[1].version, digest(newer));
  assert.deepEqual(question.messages[1].basis,[{path:name,quote:'父亲',version:digest(text)}]);
  assert.equal(await fs.readFile(filename,'utf8'),newer);
});
test('空稿的插入点、换行、BOM、中文与 emoji 的位置往返',async t=>{
  const {work,create}=await setup(t);
  const empty = await create('写第一句',{from:0,to:0,text:''});
  assert.deepEqual(work.locate(empty,''),{from:0,to:0});
  assert.equal(work.locate(empty,'新写的文字'),null);
  const text='\uFEFF🌧️ 下雨了\r\n\r\n他也在等。';
  const from=text.indexOf('他'),to=from+1;
  const thr=await create('换个指代',{text,from,to});
  assert.equal(thr.anchor.line,3);
  assert.equal(thr.anchor.quote,'他');
  assert.deepEqual(work.locate(thr,text),{from,to});
  assert.equal(thr.version,digest('🌧️ 下雨了\n\n他也在等。'));
});
test('材料依据取自真实引文，缺失时不写新结果',async t=>{
  const {work,root,create}=await setup(t);
  await fs.writeFile(path.join(root,'设定.md'),'他总坐在窗边。');
  const a=await create();
  const r=respond(a);
  await assert.rejects(work.respond({...r,basis:[{path:'设定.md',quote:'靠门'}]}),/不符/);
  const b=await work.respond({...r,basis:[{path:'设定.md',quote:'坐在窗边'}]});
  assert.equal(b.messages[1].basis[1].version,digest('他总坐在窗边。'));
  await assert.rejects(work.respond({...r,basis:[{path:'设定.md',quote:'他总坐'}]}),/已被处理/);
});
test('删除重复段落后，不把第二处的批注移到第一处',async t=>{
  const {work,create,filename}=await setup(t);
  const paragraph='甲'.repeat(40)+'父亲'+'乙'.repeat(40)+'\n\n';
  const text=paragraph.repeat(2);
  const from=text.lastIndexOf('父亲');
  for (const to of [from, from+2]) {
    const thread=await create('这处如何改？',{text,from,to});
    assert.equal(thread.anchor.unique,false);
    assert.deepEqual(work.locate(thread,text),{from,to});
    assert.equal(work.locate(thread,paragraph),null);
    await fs.writeFile(filename,paragraph);
    await assert.rejects(work.respond({...respond(thread),version:digest(paragraph)}),/位置待确认/);
  }
});
test('限定文稿只返回指定讨论和正文，错误目录不能被当成空作品',async t=>{
  const {work,root,create,run,text}=await setup(t);
  const other='资料 夹/旁记.md';
  await fs.mkdir(path.join(root,'资料 夹'));
  await fs.writeFile(path.join(root,other),text);
  const a=await create('先处理我');
  await create('另一篇',{path:other});
  assert.equal(run('list').threads.length,2);
  assert.deepEqual(Object.keys(run('list',other).manuscripts),[other]);
  const b=await work.respond(respond(a,'answer','换成动作也可以。'));
  assert.equal(b.messages[1].kind,'answer');
  assert.equal(run('list',name).threads.length,0);
  assert.deepEqual(run('list',name,'--all').threads.map(t=>t.id),[a.id]);
  assert.equal(run('list').threads[0].path,other);
  await assert.rejects(openWork(path.join(root,'没有这个目录')).list(),/ENOENT/);
});
test('上次写入中断时保留临时内容，提示具体文件，不覆盖上一条讨论',async t=>{
  const {work,create,root}=await setup(t);
  const a=await create();
  const tmp=path.join(root,'.penn','threads',a.id,'.'+a.messages[0].id+'.json.pending');
  await fs.writeFile(tmp,'未完成');
  await assert.rejects(work.respond(respond(a)),/备份.*pending/);
  assert.equal(await fs.readFile(tmp,'utf8'),'未完成');
  assert.deepEqual(await work.get(a.id),a);
});
test('拒绝越界路径、未知消息类型、空批注；破损讨论不影响其他批注',async t=>{
  const {work,root,create}=await setup(t);
  assert.deepEqual(await work.list(),{threads:[],warnings:[]});
  await assert.rejects(create('   '));
  for(const p of ['../其他.md','/其他.md','.penn/其他.md','C:/其他.md','..\\其他.md']){
    await assert.rejects(create('test',{path:p}));
    await assert.rejects(work.source(p));
  }
  const a=await create(),b=await create('保留这条');
  await assert.rejects(work.respond(respond(a,'decide')),/技能结果/);
  const broken=path.join(root,'.penn','threads',a.id,'start.json');
  await fs.writeFile(broken,'{');
  const out=await work.list(name);
  assert.equal(out.warnings.length,1);
  assert.equal(out.threads[0].id,b.id);
  assert.equal(await fs.readFile(broken,'utf8'),'{');
});

test('跨讨论改口逐候选复核，二次改口、撤回、漏引和反查',async t=>{
  const {create,work,run,filename,bytes}=await setup(t);
  const old=await create('灯和雾笛都正常'), next=await create('只改灯，雾笛照旧'), final=await create('灯又修好了');
  const ids=t=>[t.id,t.messages[0].id];
  const cite=[...ids(old),old.messages[0].id,'依赖灯'];
  const make=async body=>{
    const h=await create();
    const r=run('respond',...ids(h),h.version,'candidate',body);
    return [h.id,r.message.id];
  };
  const lamp=await make('灯亮'), horn=await make('笛响'), typo=await make('错字');
  const all=()=>run('impacts','--all');
  const save=(cmd,...args)=>run(cmd,all().revision,...args);
  save('links',...typo,'none','纯校对');
  save('links',...lamp,'linked','补引',...cite);
  save('links',...horn,'linked','补引',...cite.slice(0,3),'依赖笛声');
  const revision=all().revision;
  save('relate',...ids(old),...ids(next),'amend','只改灯');
  await assert.rejects(work.annotate(revision,'audit',...lamp,'valid','旧读数'),/重新 impacts/);
  assert.equal(run('impacts',...ids(next)).results.length,2);
  assert.equal(all().unlinkedCandidates[0].classification,'none');
  save('audit',...lamp,'invalid','灯坏');
  save('audit',...horn,'valid','雾笛没坏');
  assert.equal(run('impacts').results.length,0);
  assert.ok(all().results.some(r=>r.audit.status==='invalid'));
  save('relate',...ids(next),...ids(final),'replace','修好');
  assert.equal(run('impacts',...ids(final)).results.length,2);
  await assert.rejects(work.annotate(all().revision,'relate',...ids(final),...ids(old),'replace','循环'),/成环/);
  save('relate',...ids(next),...ids(final),'retract','误连');
  assert.equal(run('impacts',...ids(final)).results.length,0);
  await work.reply({id:next.id,parent:next.messages[0].id,body:'雾笛也停了'});
  assert.equal(run('impacts').results.length,2);
  assert.deepEqual(await fs.readFile(filename),bytes);
})

test('阅读按作者消息续接，跳读、已答复、未定、过期和重新分类',async t=>{
  const {create,work,run}=await setup(t);
  const a=await create('去程停站'), b=await create('改成不停？');
  const h=await work.respond(respond(b,'answer','再想想'));
  const q=()=>run('inbox'), stamp=(x,...args)=>run('progress',q().revision,x.id,x.messages[0].id,...args);
  assert.equal(q().items.length,2);
  const old=q().revision;
  stamp(b,'pending','proposal','等作者定案');
  assert.deepEqual(run('inbox','--unread').items.map(x=>x.thread),[a.id]);
  await assert.rejects(work.annotate(old,'progress',a.id,a.messages[0].id,'read','decision','旧读数'),/重新 impacts/);
  await assert.rejects(work.annotate(q().revision,'progress',b.id,h.messages[1].id,'read','decision','错引'),/作者原话/);
  stamp(a,'understood','decision','只说去程');
  assert.equal(q().items.length,2);
  stamp(a,'done','decision','已经核对');
  assert.equal(q().items[0].status,'pending');
  await work.reply({id:h.id,parent:h.messages.at(-1).id,body:'定了，去程不停'});
  assert.equal(run('inbox','--unread').items[0].body,'定了，去程不停');
  assert.equal(run('inbox','--all').counts.done,1);
  assert.equal(run('list').threads.length,2);
});

test('新版显式确认已读关系，不能遗漏例外，后续改口重新提醒',async t=>{
  const {create,work,run}=await setup(t);
  const a=await create('不停'),b=await create('只限除夕'),c=await create('写一版');
  const ids=x=>[x.id,x.messages[0].id];
  const cite=x=>['--decision',...ids(x),x.messages[0].id,'停站'];
  const rev=()=>run('impacts').revision;
  run('relate',rev(),...ids(a),...ids(b),'limit','除夕夜');
  const opts={...respond(c),reviewed:rev(),decisions:[{thread:a.id,message:a.messages[0].id,through:a.messages[0].id,reason:'停站'}]};
  await assert.rejects(work.respond(opts),/补齐/);
  run('respond',...ids(c),c.version,'candidate','站牌一晃而过',...cite(a),...cite(b),'--reviewed',rev());
  assert.deepEqual(run('impacts').results,[]);
  const newer=await work.respond(respond(b,'answer','知道了'));
  assert.deepEqual(run('impacts').results,[]);
  await work.reply({id:b.id,parent:newer.messages.at(-1).id,body:'除夕也停'});
  assert.equal(run('impacts').results[0].evidenceChanged,true);
});

test('目录覆盖无批注场次，不返回正文或隐藏资料',async t=>{
  const {root,create,run}=await setup(t);
  await create();
  await fs.mkdir(path.join(root,'资料'));
  await fs.writeFile(path.join(root,'资料','场次.md'),'除夕');
  await fs.writeFile(path.join(root,'.私稿.md'),'保密');
  const {files}=run('inventory');
  assert.deepEqual(files,[{path:name,hasThread:true},{path:'资料/场次.md',hasThread:false}]);
});

test('文稿浏览、跳读、精读与改稿后重读，无批注也独立续接',async t=>{
  const {work,root,run}=await setup(t);
  const f='年表.md', file=path.join(root,f);
  await fs.writeFile(file,'冬至\n停早班');
  const initial=run('reading',f);
  assert.equal(initial.status,'unread');
  run('mark-read',f,initial.cursor,'partial','1','需核船期');
  const partial=run('reading',f,'--text');
  assert.equal(partial.last.line,1);
  await assert.rejects(work.markRead(f,initial.cursor,'checked',2,'抢写'),/已变/);
  await assert.rejects(work.markRead(f,partial.cursor,'close',3,'越界'),/行号/);
  await fs.writeFile(file,'冬至\n照常');
  assert.equal(run('inventory','--reading').files.find(r=>r.path===f).reading.status,'changed');
  await assert.rejects(work.markRead(f,partial.cursor,'close',2,'旧稿'),/已变/);
  run('mark-read',f,run('reading',f).cursor,'checked','2','新班次已确认');
  assert.equal(run('reading',f,'--text').history.length,2);
  assert.equal(run('inbox').items.length,0);
});

test('沿限定追回修订和原话，反查间接候选，完全取代终止继承',async t=>{
  const {work,create,run}=await setup(t);
  const a=await create('早晚开船'),b=await create('停前一班'),c=await create('仅冬至'),d=await create('换成公路'),h=await create('写一句');
  const ids=t=>[t.id,t.messages[0].id],rev=()=>run('impacts').revision;
  const relate=(x,y,mode)=>run('relate',rev(),...ids(x),...ids(y),mode,'范围');
  relate(a,b,'amend');relate(b,c,'limit');
  assert.deepEqual(run('trace',...ids(c)).upstream.map(p=>p.quote),['停前一班','早晚开船']);
  const opts={...respond(h),decisions:[{thread:c.id,message:c.messages[0].id,through:c.messages[0].id,reason:'日期'}]};
  await assert.rejects(work.respond({...opts,reviewed:rev()}),/补齐/);
  const m=(await work.respond(opts)).messages.at(-1);
  const r=run('impacts',...ids(a)).results[0];
  assert.equal(r.candidate,m.id);assert.equal(r.missing.length,2);
  await assert.rejects(work.annotate(rev(),'audit',h.id,m.id,'valid','漏引'),/上游/);
  relate(c,d,'replace');
  const parents=run('trace',...ids(d)).upstream;
  assert.equal(parents.length,1);assert.equal(parents[0].required,false);
  relate(b,c,'retract');
  assert.equal(run('impacts',...ids(a)).results.length,0);
});

test('无关补充限定在两条原话之间，能撤回，进度对照真实关系',async t=>{
  const {work,create,run}=await setup(t);
  const a=await create('两班都开'),h=await create('写一句');
  const id=a.messages[0].id,all=()=>run('impacts','--all');
  const save=(kind,...args)=>run(kind,all().revision,...args);
  const m=(await work.respond({...respond(h),decisions:[{thread:a.id,message:id,through:id,reason:'早班'}]})).messages.at(-1);
  save('audit',h.id,m.id,'valid','第一班开');
  const b=await work.respond(respond(a,'answer','知道了'));
  const later=(await work.reply({id:a.id,parent:b.messages.at(-1).id,body:'船长姓顾'})).messages.at(-1);
  assert.equal(all().results[0].needsReview,true);
  save('scope',a.id,id,later.id,'unrelated','姓氏与开船无关');
  assert.equal(all().results[0].audit.status,'valid');
  save('scope',a.id,id,later.id,'recheck','需重读');
  assert.equal(all().results[0].needsReview,true);
  const c=await create('除夕除外'),mid=c.messages[0].id;
  await assert.rejects(work.annotate(all().revision,'progress',c.id,mid,'done','exception','没登记'),/relate/);
  save('relate',a.id,id,c.id,mid,'limit','除夕');
  save('progress',c.id,mid,'done','exception','已登记，待复核');
  assert.equal(all().checks[0].affected[0].review,'pending');
  save('relate',a.id,id,c.id,mid,'retract','撤销');
  assert.equal(all().checks[0].missingRelation,true);
});

test('续读定位、可选版本比较、跨章理解重查、改名接续且不吞副本',async t=>{
  const {root,work,run}=await setup(t);
  const put=(f,s)=>fs.writeFile(path.join(root,f),s);
  const read=f=>run('reading',f,'--text');
  const mark=(f,line,...options)=>run('mark-read',f,read(f).cursor,'partial',String(line),'纸袋',...options);
  const a='十七.md',b='十八.md',c='十九.md',n='暗房.md';
  await put(a,'开门\n纸袋\n等钟');
  await put(b,'望向门口');await put(c,'抽屉');
  mark(a,2,'--snapshot');
  mark(b,1,'--depends',a,read(a).version);
  mark(c,1,'--depends',b,read(b).version);
  await put(a,'灯亮\n开门\n纸袋\n等钟');
  const changed=read(a);
  assert.equal(changed.possibleLine,3);
  assert.deepEqual(changed.changedSpan,{startLine:1,old:[],current:['灯亮']});
  const inv=()=>run('inventory','--reading');
  const info=inv();
  for(const file of [b,c]) assert.equal(info.files.find(r=>r.path===file).reading.understanding,'recheck');
  assert.ok(!JSON.stringify(info).includes('灯亮'));
  mark(b,1,'--depends',a,changed.version,'--settle');
  assert.equal(inv().files.find(r=>r.path===c).reading.understanding,'recheck');
  mark(c,1);
  assert.equal(inv().files.find(r=>r.path===c).reading.understanding,'recheck');
  mark(c,1,'--depends',b,read(b).version,'--settle');
  assert.equal(inv().files.find(r=>r.path===c).reading.dependencyChanges.length,0);
  await put(n,'开门\n纸袋\n等钟');
  const cursor=read(n).cursor,old=changed.last.id;
  await assert.rejects(work.resumeReading(a,n,cursor,old,'疑似副本'),/副本/);
  await fs.rename(path.join(root,a),path.join(root,'另外一版.md'));
  assert.deepEqual(inv().missingReadings[0].matches,[n]);
  run('resume-reading',a,n,cursor,old,'确认移动');
  assert.equal(read(n).last.origin.history[0].id,old);
  assert.deepEqual(inv().missingReadings[0].continued,[n]);
  await put(n,'纸袋\n纸袋');
  assert.equal(read(n).location,'ambiguous');
});
