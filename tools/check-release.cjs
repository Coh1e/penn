'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const full = path.resolve(process.argv[2]);
const plugin = path.resolve(process.argv[3]);
const setup = path.join(full,'penn-setup');
const review = path.join(full,'penn-review');
const run = (dir,cmd,...args) => JSON.parse(execFileSync(process.execPath,
  ['scripts/'+cmd+'.cjs',...args],{cwd:dir,encoding:'utf8'}));
const vault = fs.mkdtempSync(path.join(path.dirname(full),'vault-'));
const work = path.join(vault,'Work');
const note = 'Draft.md';
const head='---\npenn-role: chapter\n---\n';
const original = head+'A chair. Another chair.';
const file = path.join(work,note);
const version = fs.readFileSync(path.join(full,'VERSION'),'utf8').trim();
async function check(){
  assert.equal(require(path.join(plugin,'manifest.json')).version,version);
  for(const file of ['GUIDE.zh.md','GUIDE.en.md','penn-review/SKILL.md']) {
    assert.ok(!fs.readFileSync(path.join(full,file),'utf8').includes('\\n\\n'),'Escaped paragraph break in '+file);
  }
  for (const lang of ['zh','en']) assert.ok(fs.readFileSync(path.join(full,'GUIDE.'+lang+'.md'),'utf8').startsWith('# Penn '+version+' '));
  fs.mkdirSync(work);
  fs.mkdirSync(path.join(vault,'.obsidian'));
  fs.writeFileSync(file,original);
  const other = path.join(vault,'Other.md');
  fs.writeFileSync(other,'outside');
  for(const op of ['plan','apply','apply','verify']){
    const result=run(setup,'setup',op,vault);
    if(op==='verify')assert.equal(result.ready,true);
  }
  for(const name of ['manifest.json','main.js','styles.css']){
    assert.deepEqual(fs.readFileSync(path.join(plugin,name)),fs.readFileSync(path.join(vault,'.obsidian/plugins/penn',name)));
  }
  const {openWork}=require(path.join(review,'scripts/penn.cjs'));
  const closeCoverage=run(review,'review','briefing',work,'--summary').summary.closeReading;
  assert.equal(closeCoverage.complete,0);
  assert.equal(closeCoverage.remaining[0].path,note);
  const from=original.lastIndexOf('chair');
  await openWork(work).create({path:note,text:original,from,to:from+5,body:'Try another noun'});
  const list=()=>run(review,'review','list',work,note,'--all');
  const {threads:[thread],generation}=list();
  const source=await openWork(work).create({path:note,text:original,from:head.length,to:head.length+1,body:'Use seat here'});
  const msg=source.messages[0].id;
  run(review,'review','respond',work,thread.id,thread.messages.at(-1).id,thread.version,'candidate','seat','--file',note,'--generation',generation,
    '--decision',source.id,msg,msg,'word choice');
  const replies=list().threads.find(t=>t.id===thread.id).messages;
  assert.equal(replies.length,2);
  assert.equal(replies.at(-1).body,'seat');
  const impacts=()=>run(review,'review','impacts',work).results;
  assert.equal(impacts().length,0);
  await openWork(work).reply({id:source.id,parent:msg,body:'Keep chair instead'});
  assert.equal(impacts()[0].candidate,replies.at(-1).id);
  const all=()=>run(review,'review','impacts',work,'--all');
  const reading=()=>run(review,'review','reading',work,note);
  run(review,'review','mark-read',work,note,reading().cursor,'close','4','chair twice');
  assert.equal(reading().status,'close');
  const inbox=()=>run(review,'review','inbox',work);
  const first=inbox().items[0];
  run(review,'review','progress',work,inbox().revision,first.thread,first.message,'done','decision','checked');
  assert.equal(inbox().counts.done,1);
  assert.equal(run(review,'review','inventory',work).files.some(f=>f.path===note && f.hasThread),true);
  const material='Schedule.md';
  fs.writeFileSync(path.join(work,material),head+'Winter');
  run(review,'review','materials',work,all().revision,thread.id,replies.at(-1).id,'check season',
    material,run(review,'review','reading',work,material).version,'Winter');
  fs.writeFileSync(path.join(work,material),head+'No Winter');
  assert.ok(run(review,'review','impacts',work,'--file',material).results[0].materialWarnings.length);
  run(review,'review','materials',work,all().revision,thread.id,replies.at(-1).id,'season no longer applies');
  const next=await openWork(work).create({path:note,text:original,from:head.length,to:head.length+1,body:'Only change the second chair'});
  run(review,'review','relate',work,all().revision,source.id,msg,next.id,next.messages[0].id,'limit','second occurrence');
  assert.equal(run(review,'review','trace',work,next.id,next.messages[0].id).upstream[0].message,msg);
  const reverse=run(review,'review','impacts',work,next.id,next.messages[0].id);
  assert.equal(reverse.results[0].candidate,replies.at(-1).id);
  run(review,'review','audit',work,reverse.revision,thread.id,replies.at(-1).id,'pending','confirm exact noun');
  assert.equal(impacts()[0].audit.status,'pending');
  run(review,'review','audit',work,all().revision,thread.id,replies.at(-1).id,'invalid','author wants chair');
  assert.equal(impacts().length,0);
  assert.equal(all().results[0].audit.status,'invalid');
  for(const lang of ['zh','en']) {
    const guide=fs.readFileSync(path.join(full,'GUIDE.'+lang+'.md'),'utf8');
    assert.ok(guide.includes('impacts') && guide.indexOf('impacts')<guide.indexOf('--decision') && guide.includes('采纳新版'));
  }
  assert.equal(fs.readFileSync(file,'utf8'),original);
  assert.equal(fs.readFileSync(other,'utf8'),'outside');
  assert.ok(!fs.existsSync(path.join(vault,'.penn/history')));
  console.log('Verified bundle',version,'and standalone plugin. Candidate preserved original text.');
}
check().catch(error=>{console.error(error);process.exitCode=1});
