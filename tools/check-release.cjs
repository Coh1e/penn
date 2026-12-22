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
const original = 'A chair. Another chair.';
const file = path.join(work,note);
const version = fs.readFileSync(path.join(full,'VERSION'),'utf8').trim();
async function check(){
  assert.equal(require(path.join(plugin,'manifest.json')).version,version);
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
  const from=original.lastIndexOf('chair');
  await openWork(work).create({path:note,text:original,from,to:from+5,body:'Try another noun'});
  const list=()=>run(review,'review','list',work,note,'--all');
  const {threads:[thread],generation}=list();
  run(review,'review','respond',work,thread.id,thread.messages.at(-1).id,thread.version,'candidate','seat','--file',note,'--generation',generation);
  const replies=list().threads[0].messages;
  assert.equal(replies.length,2);
  assert.equal(replies.at(-1).body,'seat');
  assert.equal(fs.readFileSync(file,'utf8'),original);
  assert.equal(fs.readFileSync(other,'utf8'),'outside');
  assert.ok(!fs.existsSync(path.join(vault,'.penn/history')));
  console.log('Verified bundle',version,'and standalone plugin. Candidate preserved original text.');
}
check().catch(error=>{console.error(error);process.exitCode=1});
