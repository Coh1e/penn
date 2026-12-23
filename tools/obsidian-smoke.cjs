// Run against a fresh Obsidian profile and disposable vault. No user's vault is opened.
// node tools/obsidian-smoke.cjs [--external] after node tools/build.cjs.
// --external waits for two rounds of skill replies in the printed test vault.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const {localProfile,launchLocal} = require('./obsidian-local.cjs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const { openWork, digest } = require('../skills/penn-review/scripts/penn.cjs');

const project = path.resolve(__dirname, '..');
const note = '公筷.md';
const probe = process.argv.includes('--probe');
const external = process.argv.includes('--external');
const mkdir = dir => (fs.mkdirSync(dir, {recursive:true}), dir);
const json = (file, value) => fs.writeFileSync(file, JSON.stringify(value));

// Exercise the real offline installer on disposable copies only. Legacy
// community plugin settings, work data and workspace IDs pass through setup.
function setupPenn(vault) {
  const base=path.resolve(project,'dist','smoke');
  const target=fs.realpathSync(vault);
  const rel=path.relative(base,target);
  assert(rel && !rel.startsWith('..') && !path.isAbsolute(rel),'Expected an isolated scratch vault');
  const script=path.resolve(project,'skills/penn-setup/scripts/setup.cjs');
  const plugin=path.resolve(project,'dist/penn');
  execFileSync(process.execPath,[script,'apply',target,'--plugin',plugin],{encoding:'utf8',stdio:'pipe'});
  const config=path.join(target,'.obsidian');
  const active=JSON.parse(fs.readFileSync(path.join(config,'community-plugins.json'),'utf8'));
  assert(active.includes('penn')&&!active.includes('hole'),'Unexpected plugin registration');
  for(const name of ['manifest.json','styles.css','main.js']) {
    assert(fs.readFileSync(path.join(plugin,name)).equals(fs.readFileSync(path.join(config,'plugins/penn',name))),
      'Installed Penn bundle differs from the build: '+name);
  }
}

function prepare() {
  const base = mkdir(path.join(project, 'dist', 'smoke'));
  const run = fs.mkdtempSync(path.join(base,external ? 'desktop8-' : 'fixture8-'));
  const temp = mkdir(path.join(run,'runtime'));
  const vault = mkdir(path.join(run,'公筷测试库'));
  const prefs = mkdir(path.join(vault, '.obsidian'));
  json(path.join(prefs, 'app.json'), {showInlineTitle:false});
  json(path.join(prefs, 'core-plugins.json'), []);
  if (probe) fs.writeFileSync(path.join(vault, note), '# 公筷');
  else {
    fs.writeFileSync(path.join(vault, note), fs.readFileSync(path.join(project, 'fixtures', note),'utf8').replace(/\r\n/g,'\n'));
    setupPenn(vault);
  }
  return localProfile(temp,vault);
}

async function start(dirs) {
  const { chromium } = require('playwright');
  const {profile,vault}=dirs;
  // Only connect to the loopback endpoint that our own disposable instance creates.
  const portFile = path.join(profile, 'DevToolsActivePort');
  const previous = fs.existsSync(portFile) ? fs.readFileSync(portFile,'utf8') : '';
  const child = launchLocal(dirs,true);
  let browser, win;
  const close = async () => {
    await win?.close().catch(() => {});
    await browser?.close().catch(() => {});
    for(let i=0; i<30 && child.exitCode===null; i++) await sleep(100);
    if(child.exitCode===null) child.kill();
  };
  try {
    for(let i=0; i<150; i++) {
      assert.equal(child.exitCode,null,'Obsidian exited before opening the test vault');
      const info = fs.existsSync(portFile) ? fs.readFileSync(portFile,'utf8') : '';
      if(info && info!==previous) {
        const [port, socket] = info.trim().split(/\r?\n/);
        if(/^\d+$/.test(port) && /^\/devtools\/browser\/[a-f0-9-]+$/i.test(socket)) {
          browser = await chromium.connectOverCDP('ws://127.0.0.1:'+port+socket,{timeout:10000});
          break;
        }
      }
      await sleep(100);
    }
    assert(browser,'Failed to connect to the temporary Obsidian instance');
    const context = browser.contexts()[0];
    await context.route(/^https?:/, route => route.abort());
    win = context.pages()[0] || await context.waitForEvent('page',{timeout:15000});
    win.setDefaultTimeout(8000);
    // Keep the automated instance from receiving keystrokes intended for the
      // author's other windows, including while its last note is opening.
      // Never change the interactive sample launcher.
    if((process.env.PENN_SMOKE_BACKGROUND??process.env.HOLE_SMOKE_BACKGROUND)==='1') {
        await win.waitForFunction(()=>typeof window.require==='function',undefined,{timeout:15000});
        await win.evaluate(pid=>{
        const remote=require('electron').remote||require('@electron/remote');
        const current=remote.getCurrentWindow();
          if(remote.process.pid!==pid)throw Error('Not the isolated test process');
          current.webContents.setBackgroundThrottling(false);
          if(current.isFocused())current.blur();
        current.setFocusable(false);
          current.setIgnoreMouseEvents(true);
          // Keep Chromium compositing for screenshots and timing, without
          // putting a visible or interactive test surface over the desktop.
          current.setOpacity(0);
          current.showInactive();
        if(current.isFocusable())throw Error('Unable to isolate the test window');
        },child.pid);
    }
      await win.waitForFunction(() => !!window.app?.vault, undefined, {timeout:15000});
      const actualVault = await win.evaluate(() => window.app.vault.adapter.getBasePath());
      assert.equal(path.relative(vault, actualVault), '');
    console.log('Verified isolated vault', vault);
    return {close, win};
  } catch (error) {
    await close();
    throw error;
  }
}

const addRequest = '只补一句我摆筷子的动作。';
const editRequest = '这里是不是该换个说法？先问我的意图。';
const clarification = '用他常坐的地方指他。父亲坐在窗边。先试两个字『靠窗』。';
const prefix = '天黑了。\n\n';
const card = '.markdown-source-view .penn-card';
const button = (win, action) => win.locator(card + ' button[data-action="' + action + '"]');
const input = win => win.locator(card + ' textarea.penn-input');
const rows = win => win.locator(card + ' .penn-message > .penn-text');

async function openNote(win) {
  await win.waitForFunction(() => window.app.workspace?.layoutReady);
  await win.evaluate(async name => {
    const app = window.app;
    const file = app.vault.getAbstractFileByPath(name);
    if (!file) throw new Error('Missing sample');
    const leaf = app.workspace.getLeaf();
    await leaf.openFile(file, {active:true,state:{mode:'source'}});
    await app.workspace.revealLeaf(leaf);
  }, note);
  await win.waitForFunction(name => window.app.workspace.activeLeaf?.view?.file?.path===name &&
    !!window.app.workspace.activeLeaf.view.editor, note);
}

async function ready(win) {
  await win.waitForFunction(() => window.app.plugins?.plugins?.penn || document.querySelector('.modal button'));
  const trust = win.locator('.modal button').filter({hasText:/trust.*(?:author|vault)|enable plugins|信任.*(?:作者|库)|启用插件/i});
  if (await trust.count()) await trust.first().click();
  await win.waitForFunction(() => !!window.app.plugins?.plugins?.penn && window.app.workspace.layoutReady);
  await win.setViewportSize({width:1080,height:1200});
  await openNote(win);
  // During desktop startup the renderer can collect the evaluation promise.
  // Retry only this idempotent layout step, never an edit or an adoption.
  for(let attempt=0;;attempt++) {
    try {
      await win.evaluate(() => {
        const pane=window.app.workspace.leftSplit;
        if(pane&&!pane.collapsed)pane.collapse();
      });
      break;
    } catch(error) {
      if(attempt||!error.message.includes('Resulting promise was garbage collected'))throw error;
    }
  }
  await win.waitForFunction(() => !window.app.workspace.leftSplit || window.app.workspace.leftSplit.collapsed);
}

async function command(win, name) {
  await win.evaluate(id => {
    window.app.workspace.activeLeaf.view.editor.focus();
    if (window.app.commands.executeCommandById(id)===false) throw new Error('Unavailable command ' + id);
  }, 'penn:' + name);
}

async function select(win, from, to=from, replacement) {
  await win.evaluate(({from,to,replacement}) => {
    const ed = window.app.workspace.activeLeaf.view.editor;
    ed.focus();
    ed.setSelection(ed.offsetToPos(from),ed.offsetToPos(to));
    if (replacement !== undefined) ed.replaceSelection(replacement);
  }, {from,to,replacement});
}

async function post(win, action, body) {
  await input(win).fill(body);
  if (action==='reply') await input(win).press('Control+Enter');
  else await button(win,action).click();
  await rows(win).filter({hasText:body}).waitFor();
}

async function closeCard(win) {
  const current = win.locator(card);
  if (await current.count()) await button(win,'close').click();
  await current.waitFor({state:'hidden'});
}

async function add(win, from, to, body) {
  await select(win,from,to);
  await command(win,'add-comment');
  await win.locator(card + '[data-id="new"]').waitFor();
  await post(win,'create',body);
  await closeCard(win);
}

async function readThreads(work) {
  const {threads,warnings} = await work.list(note);
  assert.deepEqual(warnings,[]);
  assert.equal(threads.length,2);
  return threads;
}

async function round(work,n) {
  const version = digest(await work.source(note));
  const respond = (thread,kind,body) => work.respond({
    id:thread.id,parent:thread.messages.at(-1).id,version,kind,body,
  });
  const [a,b] = await readThreads(work);
  assert.deepEqual([a.anchor.quote,b.anchor.quote],['','父亲']);
  if(external) {
    console.log('WAITING_FOR_SKILL',n);
    const until = Date.now()+600000;
    while(Date.now()<until) {
      const [one,two] = await readThreads(work);
      if(one.messages.length>=2 && two.messages.length>=n*2) break;
      await sleep(500);
    }
  } else if(n===1) {
    await respond(a,'candidate','我照旧摆了三双筷子。');
    await respond(b,'question','你想用动作，还是用他常坐的位置指他？');
  } else {
    const last=b.messages.at(-1).id;
    await work.respond({id:b.id,parent:last,version,kind:'candidate',body:'靠窗',
      decisions:[{thread:b.id,message:last,through:last,reason:'用常坐的位置指代父亲'}]});
  }
  const [first,second] = await readThreads(work);
  assert.deepEqual(first.messages.map(m=>m.kind),['comment','candidate']);
  assert.deepEqual(second.messages.map(m=>m.kind),['comment','question','reply','candidate'].slice(0,n*2));
  assert.equal(second.messages.at(-1).version,version);
  if(n===2) assert.equal(second.messages.at(-1).body,'靠窗');
  return [first,second];
}

async function discussion(win, thread) {
  await win.locator(card + '[data-id="' + thread.id + '"]').waitFor();
  await rows(win).nth(thread.messages.length-1).waitFor();
  assert.equal(await win.locator('.penn-card').count(),1);
  assert.equal(await win.locator('.penn-sidebar,.modal .penn-composer').count(),0);
  assert.deepEqual(await rows(win).allTextContents(),thread.messages.map(m=>m.body));
}

async function openThread(win, thread) {
  await closeCard(win);
  const mark = thread.anchor.quote ? '.penn-anchor' : '.penn-point';
  await win.locator('.markdown-source-view ' + mark).click();
  await discussion(win,thread);
}

async function refresh(win, threads) {
  for (let pass=0; pass<2; pass++) {
    await command(win,'refresh');
    for (const thread of threads) await openThread(win,thread);
  }
}

async function preview(win, text) {
  await button(win,'preview').click();
  await win.locator('.penn-preview').filter({hasText:text}).waitFor();
}

async function lostThread(win, thread) {
  await command(win,'refresh');
  for (let i=0; i<3; i++) {
    const previous = await win.locator(card).count() ? await win.locator(card).getAttribute('data-id') : null;
    await command(win,'next');
    await win.waitForFunction(({card,previous}) => {
      const open = document.querySelector(card);
      return open && open.dataset.id!==previous;
    }, {card,previous});
    if (await win.locator(card).getAttribute('data-id')===thread.id) break;
  }
  await discussion(win,thread);
  await button(win,'reanchor').waitFor();
  assert.equal(await win.locator('.penn-anchor').filter({hasText:'父亲'}).count(),0);
  assert.equal(await win.locator(card+' button[data-action="accept"]:enabled').count(),0);
}

// Check the editor as well as the bytes on disk. Wait for Obsidian's own
// save cycle so the next external round sees the exact same manuscript.
async function checkSource(win, file, expected) {
  await win.waitForFunction(text => window.app.workspace.activeLeaf.view.editor.getValue()===text,expected);
  const bytes = Buffer.from(expected);
  for (let i=0; i<80; i++) {
    if (fs.readFileSync(file).equals(bytes)) return;
    await sleep(100);
  }
  assert.equal(fs.readFileSync(file,'utf8'),expected);
}

async function adoption(work, thread, expected) {
  for (let i=0; i<80; i++) {
    if (Boolean((await work.get(thread.id)).adopted)===expected) return;
    await sleep(100);
  }
  assert.fail('Adoption state did not follow the editor for ' + thread.id);
}

async function longChapter(win,work) {
  await closeCard(win);
  const name='Long.md',quote='earlier this morning',filler='The garden lay still.\n\n'.repeat(100);
  const text=filler+'She left '+quote+'.\n\n'+filler;
  await win.evaluate(async ({name,text})=>{
    await window.app.vault.create(name,text);
  },{name,text});
  const from=text.indexOf(quote);
  const thread=await work.create({path:name,text,from,to:from+quote.length,body:'Check the time.'});
  await win.evaluate(async name=>{
    const app=window.app,leaf=app.workspace.getLeaf();
    await leaf.openFile(app.vault.getAbstractFileByPath(name),{active:true,state:{mode:'source'}});
    await app.workspace.revealLeaf(leaf);
  },name);
  await command(win,'refresh');
  await win.evaluate(from=>{
    const ed=window.app.workspace.activeLeaf.view.editor,pos=ed.offsetToPos(from);
    ed.scrollIntoView({from:pos,to:pos},true);
  },from);
  const mark=win.locator('.markdown-source-view .penn-anchor').filter({hasText:quote});
  await mark.click();
  await discussion(win,thread);
  await closeCard(win);
  const box=await mark.boundingBox();
  const y=box.y+box.height/2;
  await win.mouse.move(box.x+2,y);
  await win.mouse.down();
  await win.mouse.move(box.x+box.width-2,y,{steps:8});
  await win.mouse.up();
  await sleep(150);
  assert.ok(await win.evaluate(()=>window.app.workspace.activeLeaf.view.editor.somethingSelected()));
  assert.equal(await win.locator(card).count(),0);
  console.log('Verified scrolled anchor and drag selection');
}

async function main() {
  const dirs = prepare();
  const {vault} = dirs;
  const evidence = mkdir(path.join(path.dirname(vault),'evidence'));
  const file = path.join(vault,note);
  const original = fs.readFileSync(file,'utf8');
  const shifted = prefix + original;
  const caret = original.indexOf('刚要收起')-1;
  const second = original.lastIndexOf('父亲');
  if (!probe) assert(caret>0 && second>original.indexOf('父亲'));
  const from = second + prefix.length;
  const replace = word => shifted.slice(0,from) + word + shifted.slice(from+2);
  const work = openWork(vault);
  const checks = {};
  const capture = async (win,name,expected) => {
    await checkSource(win,file,expected);
    await win.screenshot({path:path.join(evidence,name+'.png')});
    checks[name] = {text:expected,sha256:crypto.createHash('sha256').update(expected).digest('hex')};
    console.log('Verified',name);
  };
  console.log('Mode', probe ? 'probe' : external?'external replies':'simulated replies', 'Evidence',evidence);
  let threads;
  for(let launch=1;launch<=2;launch++) {
    if(launch===2) {
      // Reconstruct the 0.1.0 layout in this disposable profile only.
      const layoutFile=path.join(vault,'.obsidian','workspace.json');
      const layout=JSON.parse(fs.readFileSync(layoutFile,'utf8'));
      const tabs=layout.right.children[0];
      tabs.currentTab=tabs.children.length;
      tabs.children.push({id:'2a93d33e63868ccb',type:'leaf',state:{
        type:'hole-threads',state:{},icon:'message-square',title:'Hole 批注'}});
      layout.right.collapsed=false;
      json(layoutFile,layout);
      setupPenn(vault);
    }
    const {close,win} = await start(dirs);
    try {
      const errors=[];
      win.on('pageerror',err=>{errors.push(err.message);console.log('Page error',err.message);});
      if(probe) return await openNote(win);
      await ready(win);
      if (process.env.OBSIDIAN_ASAR) {
        const expected=path.basename(process.env.OBSIDIAN_ASAR,'.asar').slice('obsidian-'.length);
        await win.waitForFunction(version=>document.title.includes('Obsidian '+version),expected);
      }
      console.log('Obsidian window',await win.title());
      checks['window'+launch]=await win.title();
      if(launch===1) {
        await add(win,caret,caret,addRequest);
        await add(win,second,second+2,editRequest);
        await checkSource(win,file,original);
        const initial = await readThreads(work);
        assert.deepEqual(initial.map(t=>work.locate(t,original)),[{from:caret,to:caret},{from:second,to:second+2}]);
        const first = await round(work,1);
        await refresh(win,first);
        await capture(win,'round1',original);
        json(path.join(evidence,'round1.json'),{threads:first});

        await post(win,'reply',clarification);
        await capture(win,'author',original);
        json(path.join(evidence,'author.json'),await work.list(note));
        await closeCard(win);
        await select(win,0,0,prefix);
        await checkSource(win,file,shifted);
        threads = await round(work,2);
        assert.deepEqual(first[0].messages,threads[0].messages);
        assert.deepEqual(threads.map(t=>work.locate(t,shifted)),[
          {from:caret+prefix.length,to:caret+prefix.length},{from,to:from+2},
        ]);
        await refresh(win,threads);
        await capture(win,'round2',shifted);
        json(path.join(evidence,'round2.json'),{threads});

        await preview(win,'靠窗');
        await capture(win,'preview',shifted);
        await button(win,'compare').click();
        await win.locator('.penn-strike').filter({hasText:'父亲'}).waitFor();
        await capture(win,'compare',shifted);
        await button(win,'edit').click();
        assert.equal(await input(win).inputValue(),'靠窗');
        await input(win).fill('窗边');
        await button(win,'save-edit').click();
        await win.locator('.penn-preview').filter({hasText:'窗边'}).waitFor();
        await capture(win,'trial',shifted);
      } else {
        const [point,selection] = threads;
        const sidebar=await win.evaluate(()=>{
          const w=window.app.workspace;
          return {legacy:w.getLeavesOfType('penn-threads').length+w.getLeavesOfType('hole-threads').length,collapsed:w.rightSplit.collapsed};
        });
        assert.deepEqual(sidebar,{legacy:0,collapsed:true});
        console.log('Verified legacy pane migration');
        await refresh(win,threads);
        await win.locator(card+' .penn-trial').filter({hasText:'窗边'}).waitFor();
        await capture(win,'reopened',shifted);
        await preview(win,'窗边');
        await button(win,'accept').click();
        await button(win,'undo').waitFor();
        await adoption(work,selection,true);
        await capture(win,'accepted',replace('窗边'));

        await win.evaluate(()=>window.app.workspace.activeLeaf.view.editor.undo());
        await adoption(work,selection,false);
        await capture(win,'native-undo',shifted);
        await win.evaluate(()=>window.app.workspace.activeLeaf.view.editor.redo());
        await adoption(work,selection,true);
        await capture(win,'native-redo',replace('窗边'));
        await button(win,'undo').click();
        await adoption(work,selection,false);
        await capture(win,'undo',shifted);

        await openThread(win,point);
        const sentence = point.messages.at(-1).body;
        await preview(win,sentence);
        await capture(win,'insert-preview',shifted);
        await button(win,'accept').click();
        await button(win,'undo').waitFor();
        await adoption(work,point,true);
        const pos = prefix.length + caret;
        await capture(win,'inserted',shifted.slice(0,pos)+'\n'+sentence+'\n'+shifted.slice(pos));
        await button(win,'undo').click();
        await adoption(work,point,false);
        await capture(win,'insert-undo',shifted);

        await closeCard(win);
        await select(win,from,from+2,'他');
        await checkSource(win,file,replace('他'));
        assert.equal(work.locate(await work.get(selection.id),replace('他')),null);
        await lostThread(win,selection);
        await capture(win,'lost',replace('他'));
        await select(win,from,from+1);
        await button(win,'reanchor').click();
        await win.locator('.penn-anchor').filter({hasText:'他'}).waitFor();
        await capture(win,'reanchored',replace('他'));
        const moved = await work.get(selection.id);
        assert.deepEqual(work.locate(moved,replace('他')),{from,to:from+1});
        assert.deepEqual(moved.messages,selection.messages);
        if(!external) {
          await openThread(win,moved);
          await win.locator(card+' summary').filter({hasText:'作者决定'}).click();
          await win.locator(card+' .penn-caption').filter({hasText:'用常坐的位置指代父亲'}).waitFor();
          await post(win,'reply','改主意了，保留称呼。');
          await refresh(win,await readThreads(work));
          await win.locator(card+' .penn-caption').filter({hasText:'作者决定待复核'}).waitFor();
          await win.locator(card+' summary').filter({hasText:'作者决定'}).click();
          const correction=win.locator(card+' details .penn-text').filter({hasText:'改主意了，保留称呼。'});
          await correction.waitFor();
          await correction.scrollIntoViewIfNeeded();
          await capture(win,'decision-review',replace('他'));
          const other=await work.reply({id:point.id,parent:point.messages.at(-1).id,body:'第二处用亲属称呼。'});
          const {revisionOf}=require('../skills/penn-review/scripts/penn.cjs');
          const revision=async()=>revisionOf(await readThreads(work),await work.generation());
          await work.annotate(await revision(),'relate',selection.id,selection.messages[2].id,point.id,other.messages.at(-1).id,'replace','第二处不用座位');
          await work.annotate(await revision(),'audit',selection.id,selection.messages[3].id,'invalid','作者确认用称呼');
          await refresh(win,await readThreads(work));
          await win.locator(card+' .penn-caption').filter({hasText:'复核 · 已失效'}).waitFor();
          await win.locator(card+' summary').filter({hasText:'作者决定'}).click();
          await win.locator(card+' details .penn-text').filter({hasText:'第二处用亲属称呼。'}).waitFor();
          for(const [old,body] of [['他','父亲'],['父亲','爸爸']]) {
            if(old==='父亲') await post(win,'reply','用更亲近的称呼，再试一句。');
            const h=await work.get(selection.id);
            const parent=h.messages.at(-1).id;
            await work.respond({id:h.id,parent,version:digest(replace(old)),kind:'candidate',body,
              decisions:[{thread:h.id,message:parent,through:parent,reason:'称呼要求'}]});
            await refresh(win,await readThreads(work));
            if(old==='父亲') await win.locator(card+' .penn-warning').filter({hasText:/已失效|待核验|待修改/}).waitFor();
            await preview(win,body);
            if(old==='父亲') assert.equal(await button(win,'accept').textContent(),'采纳新版');
            await button(win,'accept').click();
            await win.locator(card+' .penn-adopted').filter({hasText:body}).waitFor();
            await capture(win,'revised-'+body,replace(body));
            if(body==='父亲') {
              const accepted=await work.get(h.id);
              await work.annotate(await revision(),'audit',h.id,accepted.adopted.candidate,'invalid','称呼太远');
              await refresh(win,await readThreads(work));
              await win.locator(card+' .penn-warning').filter({hasText:/已失效|待核验|待修改/}).waitFor();
            } else {
              await refresh(win,await readThreads(work));
              await win.locator(card+' .penn-warning').filter({hasText:'已替换，待核验'}).waitFor();
              const accepted=await work.get(h.id);
              await work.annotate(await revision(),'audit',h.id,accepted.adopted.candidate,'valid','已采纳的爸爸符合要求');
              await work.annotate(await revision(),'resolve',h.id,accepted.messages.at(-3).id,
                digest(replace(body)),'对照现稿，爸爸比父亲亲近','replacement');
              await refresh(win,await readThreads(work));
              await win.locator(card+' .penn-warning').filter({hasText:/已失效|待核验|待修改/}).waitFor({state:'hidden'});
              const evidenceFile=path.join(vault,'年表.md');
              fs.writeFileSync(evidenceFile,'晚班');
              await work.annotate(await revision(),'materials',h.id,accepted.adopted.candidate,
                '核对时间','年表.md',digest('晚班'),'晚班');
              fs.writeFileSync(evidenceFile,'改为早班');
              await refresh(win,await readThreads(work));
              await win.locator(card+' .penn-warning').filter({hasText:'原引文已改变'}).waitFor();
              await win.locator(card+' .penn-warning').filter({hasText:'已替换，待核验'}).waitFor();
            }
          }
          for(const [command,word] of [['undo','父亲'],['undo','他'],['redo','父亲'],['redo','爸爸']]) {
            await win.evaluate(cmd=>window.app.workspace.activeLeaf.view.editor[cmd](),command);
            await capture(win,command+'-'+word,replace(word));
            assert.equal((await work.get(selection.id)).adopted?.insert,word==='他'?undefined:word);
          }
          for(const word of ['父亲','他']) {
            await button(win,'undo').click();
            await capture(win,'return-'+word,replace(word));
            assert.equal((await work.get(selection.id)).adopted?.insert,word==='他'?undefined:word);
          }
        }
      }
      if(launch===2&&!external&&!probe)await longChapter(win,work);
      assert.deepEqual(errors,[]);
    } catch(err) {
      console.log('Isolated test dialogs',await win.locator('.modal button,.notice-message,.penn-error').allTextContents());
      console.log('Open card',await win.locator(card).allTextContents());
      await win.screenshot({path:path.join(evidence,'failed.png')});
      throw err;
    } finally {
      await close();
    }
    assert.equal(fs.readFileSync(file,'utf8'),launch===1?shifted:replace('他'));
  }
  json(path.join(evidence,'result.json'),{
    replySource:external?'external':'simulated',authorSource:'UI fixture',
    reopened:true,firstDiscussionUnchanged:true,refreshesPerCheck:2,
    checks,threads:await readThreads(work),
  });
  console.log('PASS · Inline discussions, preview, trial, restart, adoption, undo/redo and reanchoring verified');
}

if(require.main===module) main().catch(e => { console.error(e); process.exitCode=1; });
module.exports={start,setupPenn};
