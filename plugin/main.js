'use strict';

const {
  FileSystemAdapter, Notice, Plugin, PluginSettingTab, Setting, TFolder, setIcon, editorInfoField, Modal,
} = require('obsidian');
const { StateField, StateEffect } = require('@codemirror/state');
const { Decoration, EditorView, ViewPlugin, WidgetType } = require('@codemirror/view');
const path = require('path');
const { assertMigrated } = require('./migration');
const { openWork, positionOf, anchorOf, digest, locate, checkBasis } = require('./penn');
const { mapped, insertion, wordDiff } = require('./placement');
const { renderCard } = require('./card');
const { openHistory } = require('./history');
const { filePoints } = require('./points');
const { renderReader, copyPassage, countSpots } = require('./reader');
const { Recorder, TimeMachine, FileHistory, fileViewType, keyOf } = require('./machine');
const { HistoryPanel, historyType } = require('./panel');
const { makeChanges, compareVault, isText } = require('./changes');
const { createRestorer } = require('./restore');
const { RestoreActions } = require('./preview');
const message = error => error instanceof Error ? error.message : String(error);

function checkRoot(vault, value) {
  const root = value.trim().replace(/\\/g, '/');
  if (!root) return '';
  if (root.startsWith('/') || root.includes(':') || root.split('/').some(part => part.startsWith('.') || part === '')) {
    throw new Error('请填写库内的相对目录，例如「作品/短篇」。');
  }
  const folder = vault.getAbstractFileByPath(root);
  if (!(folder instanceof TFolder)) throw new Error('找不到作品目录，请在 Penn 设置中核对路径。');
  return folder.path;
}

class PennSettings extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl, plugin } = this;
    containerEl.empty();
    let value = plugin.root;
    new Setting(containerEl)
      .setName('作品目录')
      .setDesc('填写当前库内的相对路径，留空使用库根目录。批注数据保存在作品目录下的 .penn/。')
      .addText(input => input.setValue(value).setPlaceholder('作品/短篇').onChange(text => { value = text; }))
      .addButton(btn => btn.setButtonText('应用').onClick(async () => {
        try {
          const root = checkRoot(this.app.vault, value);
          await plugin.saveData({ ...plugin.options, root });
          plugin.root = root;
          plugin.refresh();
          new Notice('已使用作品目录「' + (root || '库根目录') + '」。');
        } catch (err) {
          new Notice(message(err));
        }
      }));
    new Setting(containerEl).setName('全库时光机')
      .setDesc('记录整个库的可见文稿、附件和 Penn 对话，包含作品目录以外的文件。记录只存入库根 .penn/history，停用后保留旧记录。')
      .addToggle(input=>input.setValue(!!plugin.options.history).onChange(enabled=>plugin.enableHistory(enabled)));
    new Setting(containerEl).setName('显示已采纳的绿色下划线')
      .addToggle(input=>input.setValue(!plugin.options.hideAccepted).onChange(async enabled=>{
        plugin.options.hideAccepted=!enabled;
        await plugin.saveData({...plugin.options,root:plugin.root});
        for(const editor of plugin.editors) editor.draw();
      }));
  }
}

// Direct decorations allow CodeMirror to measure the discussion as a block.
// As in Margin Comments' line-highlight extension, map marks before repainting.
const paint = StateEffect.define();
const marks = StateField.define({
  create: () => Decoration.none,
  update(current, tr) {
    for (const effect of tr.effects) if (effect.is(paint)) return effect.value;
    return current.map(tr.changes);
  },
  provide: field => EditorView.decorations.from(field),
});

class Point extends WidgetType {
  constructor(id, active, missing) {
    super();
    Object.assign(this, {id, active, missing});
  }
  eq(o) { return this.id === o.id && this.active === o.active && this.missing === o.missing; }
  toDOM(view) {
    const el = view.dom.ownerDocument.createElement('span');
    el.className = 'penn-point' + (this.active ? ' penn-active' : '') + (this.missing ? ' penn-detached' : '');
    el.dataset.id = this.id;
    el.title = this.missing ? '位置待确认，点此找回批注' : '打开批注';
    el.setAttribute('aria-label', el.title);
    setIcon(el, this.missing ? 'message-square-warning' : 'message-square');
    return el;
  }
}

// Based on Sidemark's ReplacementWidget in src/editor-extension.ts.
// CodeMirror alone owns the document. Both trial modes are decorations.
class ReplacementWidget extends WidgetType {
  constructor(original, replacement, compare) {
    super();
    Object.assign(this, {original, replacement, showChanges:compare});
  }
  eq(o) {
    return this.replacement === o.replacement && this.original === o.original && this.showChanges === o.showChanges;
  }
  get lineBreaks() { return (this.replacement.match(/\n/g) || []).length; }
  toDOM(view) {
    const el = view.dom.ownerDocument.createElement('span');
    el.style.whiteSpace = 'pre-wrap';
    const parts = this.showChanges ? wordDiff(this.original, this.replacement) : [{kind:'ins',text:this.replacement}];
    for (const part of parts) {
      const cls = part.kind === 'del' ? 'penn-strike' : part.kind === 'ins' ? 'penn-preview' : '';
      el.createSpan({cls, text:part.text});
    }
    return el;
  }
}

class Card extends WidgetType {
  constructor(controller, model) {
    super();
    this.controller = controller;
    this.model = model;
    this.panel = controller.panel;
    this.signature = JSON.stringify([this.panel.id,model.mode,model.index,model.trial,model.busy,
      model.error,model.anchor.quote,model.missing,model.thread?.messages.at(-1)?.id,model.adopted?.id,model.thread?.reviews,model.thread?.repairs]);
  }
  eq(o) { return this.panel === o.panel && this.signature === o.signature; }
  toDOM(view) {
    const el = view.dom.ownerDocument.createElement('div');
    el.className = 'penn-card';
    el.dataset.id = this.panel.id;
    renderCard(el, this.model, (action, data) => {
      if (this.controller.panel === this.panel) this.controller.act(action, data);
    });
    return el;
  }
}

function modelFor(panel, item) {
  const {thread,range} = item;
  const candidates = thread?.messages.filter(m => m.kind === 'candidate' &&
    m.id!==thread.adopted?.candidate && m.basis[0].quote===item.anchor.quote) ?? [];
  const selected = candidates.findIndex(m => m.id === panel.selected);
  const index = selected < 0 ? candidates.length - 1 : selected;
  const candidate = candidates[index];
  const trial = thread?.trials?.[candidate?.id] ?? candidate?.body;
  return {
    ...panel, thread, candidates, index, trial, candidate, adopted: thread?.adopted,
    missing: !range, anchor: item.anchor,
    draft: panel.mode === 'edit' ? panel.edit : panel.draft,
  };
}

function rangeAt(before, insert) {
  return {from:before.from, to:before.from + insert.length};
}

class EditorThreads {
  constructor(plugin, view) {
    this.plugin = plugin;
    this.view = view;
    this.items = [];
    this.drafts = new Map();
    this.writes = Promise.resolve();
    this.version = 0;
    // Live Preview can replace the marked line while moving the caret.
    // A matching press/release then has no native click target.
    this.press = e => {
      clearTimeout(this.clickFallback);
      const mark=e.target.closest?.('.penn-anchor');
      this.pressed=mark&&e.button===0&&!e.shiftKey&&!e.ctrlKey&&!e.altKey&&!e.metaKey?
        {id:mark.dataset.id,x:e.clientX,y:e.clientY,file:this.file()}:null;
    };
    this.release = e => {
      const start=this.pressed;
      this.pressed=null;
      if(!start||e.button!==0||e.target.closest?.('.penn-anchor')?.dataset.id!==start.id||
        Math.hypot(e.clientX-start.x,e.clientY-start.y)>3)return;
      this.clickFallback=setTimeout(()=>{
        if(!this.dead&&this.file()===start.file&&!this.panel?.busy&&
          view.state.selection.main.empty&&this.items.some(i=>i.id===start.id))this.open(start.id);
      },50);
    };
    this.click = event => {
      const mark = event.target.closest?.('.penn-anchor,.penn-point');
      if (mark) clearTimeout(this.clickFallback);
      if (mark?.classList.contains('penn-anchor') && !view.state.selection.main.empty) return;
      if (mark && !this.panel?.busy) this.open(mark.dataset.id);
    };
    this.escape = event => {
      if (event.key === 'Escape' && !event.isComposing && this.panel && !this.panel.busy) {
        event.preventDefault();
        this.act('close');
      }
    };
    view.dom.addEventListener('mousedown',this.press,true);
    view.dom.addEventListener('mouseup',this.release,true);
    view.dom.addEventListener('click',this.click);
    view.dom.addEventListener('keydown',this.escape);
    plugin.editors.add(this);
    queueMicrotask(() => this.sync());
  }

  destroy() {
    this.dead = true;
    this.flush();
    clearTimeout(this.clickFallback);
    this.view.dom.removeEventListener('mousedown',this.press,true);
    this.view.dom.removeEventListener('mouseup',this.release,true);
    this.view.dom.removeEventListener('click',this.click);
    this.view.dom.removeEventListener('keydown',this.escape);
    this.plugin.editors.delete(this);
  }

  file() {
    return this.view.state.field(editorInfoField,false)?.file ??
      this.plugin.app.workspace.getLeavesOfType('markdown').find(l=>l.view.editor?.cm===this.view)?.view.file;
  }
  text() { return this.view.state.doc.toString(); }

  async sync(force = false) {
    if (this.dead || this.plugin.restoring) return;
    const file = this.file();
    const key = this.plugin.root + '\n' + file?.path;
    if (this.key !== key || (file && !this.work)) {
      this.flush();
      if(this.key!==key)this.dirty=false;
      this.key = key;
      this.version++;
      this.items = [];
      this.panel = this.snapshot = this.work = null;
      this.drafts.clear();
      this.draw();
      if (!file) return;
      try { Object.assign(this, this.plugin.context(file)); }
      catch (err) { if (force) new Notice(message(err)); return; }
    }
    if (!this.work || this.panel?.busy || (!force && this.timer)) return;
    const token = ++this.version;
    try {
      if (force) this.flush();
      await this.writes;
      const {threads,warnings} = await this.work.list(this.note,{reviewDecisions:true});
      if (token !== this.version || this.dead || this.panel?.busy) return;
      const text = this.text();
      const snapshot = JSON.stringify([threads,warnings,digest(text)]);
      if (!force && this.snapshot === snapshot) return;
      this.snapshot = snapshot;
      if (warnings.length) new Notice('有批注未能读取\n' + warnings.join('\n'));
      this.items = threads.map(thread => {
        const range = locate(thread,text);
        const anchor = range ? anchorOf(text,range.from,range.to) : thread.position?.anchor ?? thread.anchor;
        return {id:thread.id,thread,range,anchor};
      });
      if (this.panel && !this.current()) this.panel = null;
      this.draw();
      this.plugin.updateNavigation();
    } catch (err) {
      if (token === this.version && !this.dead) new Notice(message(err));
    }
  }

  current() {
    const panel = this.panel;
    return panel?.id === 'new' ? panel : this.items.find(item => item.id === panel?.id);
  }

  open(id) {
    if (this.panel?.busy) return;
    if (this.panel) this.drafts.set(this.panel.id,this.panel.draft);
    this.panel = {id,mode:'thread',draft:this.drafts.get(id)};
    this.draw(true);
  }

  async command(name) {
    if (this.plugin.restoring || this.panel?.busy) return;
    const file=this.file();
    if (!this.work || name === 'refresh' || (['next','prev'].includes(name) && !this.snapshot)) await this.sync(true);
    if (this.dead || this.file()!==file || name === 'refresh') return;
    if (!this.work) throw new Error('请在作品目录的 Markdown 编辑区使用批注。');
    if (name === 'next' || name==='prev') {
      if (!this.items.length) return new Notice('这篇笔记还没有批注。');
      const i = this.items.indexOf(this.current());
      const n=this.items.length;
      this.open(this.items[name==='next'?(i+1)%n:((i<0?0:i)+n-1)%n].id);
    } else {
      const {from,to} = this.view.state.selection.main;
      const text = this.text();
      if (this.panel) this.drafts.set(this.panel.id,this.panel.draft);
      this.panel = {id:'new',mode:'compose',range:{from,to},anchor:anchorOf(text,from,to),draft:this.drafts.get('new')};
      this.draw(true);
    }
  }

  draw(scroll = false) {
    if (this.dead || !this.view.state.field(marks,false)) return;
    const decorations = [];
    const current = this.current();
    const model = current && modelFor(this.panel,current);
    const doc = this.view.state.doc;
    for (const item of this.panel?.id==='new' ? [...this.items,this.panel] : this.items) {
      const active = item === current;
      const {range,id} = item;
      if (!range) {
        decorations.push(Decoration.widget({side:1,widget:new Point(id,active,true)}).range(doc.length));
      } else if (active && (model.mode === 'preview' || model.mode === 'compare') && model.trial) {
        const body = insertion(this.text(),range,model.trial);
        const widget = new ReplacementWidget(item.anchor.quote,body,model.mode === 'compare');
        const preview = range.to === range.from ? Decoration.widget({side:1,widget}) : Decoration.replace({widget});
        decorations.push(preview.range(range.from,range.to));
      } else if (range.from === range.to) {
        decorations.push(Decoration.widget({side:1,widget:new Point(id,active,false)}).range(range.from));
      } else {
        const adopted = item.thread?.adopted;
        if (adopted && this.plugin.options.hideAccepted && !active) continue;
        decorations.push(Decoration.mark({class:'penn-anchor'+(adopted?' penn-accepted':'')+(active?' penn-active':''),
          attributes:{'data-id':id,title:adopted?'查看采纳记录':'查看批注'}})
          .range(range.from,range.to));
      }
    }
    const end = current?.range?.to ?? doc.length;
    const effects = [];
    if (current) {
      decorations.push(Decoration.widget({block:true,side:1,widget:new Card(this,model)}).range(doc.lineAt(end).to));
      if (scroll) effects.push(EditorView.scrollIntoView(end,{y:'nearest'}));
    }
    effects.push(paint.of(Decoration.set(decorations,true)));
    this.view.dispatch({effects});
    this.plugin.updateNavigation();
    if (scroll && current) this.view.dom.ownerDocument.defaultView.requestAnimationFrame(() => {
      if (!this.dead && this.current()===current)
        this.view.dom.querySelector('.penn-card')?.scrollIntoView({block:'nearest'});
    });
  }

  // Only the final coordinates of a burst of typing need a durable snapshot.
  // A decision, file switch or forced refresh first drains the pending moves.
  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    for (const item of this.items) {
      if (!item.pending) continue;
      const data = item.pending;
      delete item.pending;
      this.enqueue(this.work,item,data);
    }
  }

  enqueue(work,item,data) {
    // A native undo may arrive before the previous disk write has finished.
    if (['accept','undo','redo'].includes(data.kind)) item.decision = data;
    if (data.kind === 'reanchor') item.decision = null;
    const result = this.writes.then(() => work.record(item.thread,data));
    this.writes = result.catch(err => {
      item.failed = true;
      new Notice('未能保存批注动作，请刷新核对。' + message(err));
    });
    return result;
  }

  update(update) {
    if(this.plugin.restoring) return;
    const file = this.file();
    if (this.key !== this.plugin.root + '\n' + file?.path) {
      queueMicrotask(() => this.sync());
      return;
    }
    if(update.docChanged && this.plugin.recorder) {
      this.dirty=true;
      this.plugin.restoreActions?.changed();
      if(file && update.transactions.some(tr=>['input','delete','move','undo','redo','penn.decision'].some(k=>tr.isUserEvent(k))))
        this.plugin.recorder.edits.set(file.path,update.state.doc);
    }
    if (!update.docChanged || !this.work) return;
    // The restored editor can be constructed before MarkdownView supplies
    // its document. Resolve against the real text, never move an empty buffer.
    if (!update.startState.doc.length && !this.panel && !this.items.some(i=>i.range)) {
      queueMicrotask(()=>this.sync(true));
      return;
    }
    if (!this.panel && !this.items.length) return;
    ++this.version;
    const native = update.transactions.some(tr=>tr.isUserEvent('undo') || tr.isUserEvent('redo'));
    const before = update.startState.doc.toString();
    const text = update.state.doc.toString();
    if (this.panel && ['preview','compare'].includes(this.panel.mode)) this.panel.mode='thread';
    for (const item of this.panel?.id==='new' ? [...this.items,this.panel] : this.items) {
      if (this.applying?.item === item) {
        item.range = this.applying.range;
        item.anchor = this.applying.anchor;
        continue;
      }
      const {thread,range} = item;
      if (!range) continue;
      if (native && thread) {
        // Each editor undo/redo can cross another accepted version. Match
        // both entire documents and the selection, never cross a reanchor.
        const matches=a=>a?.before && a.position.anchor.from===range.from &&
          a.position.version===digest(before) && a.before.version===digest(text);
        const history=thread.actions??[];
        const boundary=history.findLastIndex(a=>a.kind==='reanchor' || a.kind==='detach');
        const previous=matches(item.decision) ? item.decision :
          history.findLast((a,i)=>i>boundary && ['accept','undo','redo'].includes(a.kind) && matches(a));
        if (previous) {
          this.flush();
          const {candidate,body,original,insert} = previous;
          const position = previous.before;
          const kind = previous.kind === 'undo' ? 'redo' : 'undo';
          item.range = {from:position.anchor.from,to:position.anchor.to};
          item.anchor = position.anchor;
          this.enqueue(this.work,item,{kind,candidate,body,original,insert,before:previous.position,position})
            .then(()=>{this.draw(); this.plugin.recorder?.decision(kind);}).catch(()=>{});
          continue;
        }
      }
      const next = mapped(range,update.changes,text,item.anchor.quote);
      item.range = next;
      if (!next) {
        if (thread) item.pending = {kind:'detach',position:null};
        else this.panel.error = '原文已变化，请重新选择批注位置。';
      } else {
        const anchor = anchorOf(text,next.from,next.to);
        const old = item.anchor;
        item.anchor = anchor;
        if (thread && (anchor.from!==old.from || anchor.before!==old.before || anchor.after!==old.after ||
            anchor.unique!==old.unique || anchor.line!==old.line)) {
          item.pending = {kind:'move',position:{version:digest(text),anchor}};
        }
      }
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(()=>this.flush(),120);
    queueMicrotask(()=>this.draw());
  }

  async act(name,data) {
    const p = this.panel, item = this.current();
    if (!p || !item || p.busy) return;
    if (name==='input') {
      if (p.mode==='edit') p.edit=data;
      else p.draft=data;
      return;
    }
    if (name==='close') {
      this.drafts.set(p.id,p.draft);
      this.panel = null;
      this.draw();
      this.view.focus();
      return;
    }
    p.error = '';
    const model = modelFor(p,item);
    if (['preview','compare','thread','edit','pick'].includes(name)) {
      if (name==='pick') p.selected = model.candidates[data].id;
      else p.mode = name;
      if (name==='edit') {
        p.selected = model.candidate.id;
        p.edit = model.trial;
      }
      this.draw(true);
      return;
    }
    const work = this.work;
    const text = this.text();
    const range = name==='reanchor' ? this.view.state.selection.main : item.range;
    const {thread} = item;
    const stillHere = () => !this.dead && this.panel===p && this.work===work;
    const unchanged = () => {
      if (!stillHere() || this.text()!==text || this.file()?.path !== this.key.split('\n')[1])
        throw new Error('原文已变化，请重新核对。');
      if (item.failed) throw new Error('写入有冲突，请刷新批注后再试。');
    };
    p.busy = true;
    ++this.version;
    this.draw();
    const recorder=this.plugin.recorder;
    const release=recorder?.lock();
    try {
      if (release) await release.ready;
      this.flush();
      await this.writes;
      unchanged();
      if (recorder && ['accept','undo'].includes(name)) {
        await recorder.capture('写作');
        unchanged();
      }
      if (name==='create') {
        if (!range) throw new Error('请选择批注位置。');
        const created = await work.create({path:this.note,text,from:range.from,to:range.to,body:data});
        if (!stillHere()) return;
        this.drafts.delete(p.id);
        this.items.push({id:created.id,thread:created,range:locate(created,this.text()),anchor:created.anchor});
        this.items.sort((a,b)=>a.anchor.from-b.anchor.from);
        p.id = created.id;
        p.mode = 'thread';
        p.draft = '';
      } else if (name==='reply') {
        const result = await work.reply({id:p.id,parent:thread.messages.at(-1).id,body:data});
        thread.messages = result.messages;
        p.draft = '';
        p.mode = 'thread';
        p.selected = null;
        this.drafts.delete(p.id);
      } else if (name==='save-edit') {
        await this.enqueue(work,item,{kind:'edit',candidate:model.candidate.id,body:data});
        p.mode = 'preview';
      } else if (name==='reanchor') {
        const position = positionOf(text,range.from,range.to);
        if (thread) await this.enqueue(work,item,{kind:'reanchor',position});
        unchanged();
        item.anchor = position.anchor;
        item.range = {from:range.from,to:range.to};
        p.mode = thread ? 'thread' : 'compose';
      } else if (name==='accept' || name==='undo') {
        if (!range || text.slice(range.from,range.to)!==item.anchor.quote)
          throw new Error('位置待确认，请先重新定位。');
        if (name==='accept') {
          if(!model.candidate || model.candidate.basis[0].quote!==item.anchor.quote)
            throw new Error('候选依据与当前正文不符，请重新试写。');
          const changed=await checkBasis(work,thread,model.candidate,text);
          if(changed.length) throw new Error('参考材料已变化，请先在原讨论中复核。'+
            changed.map(x=>x.path+'「'+x.quote+'」').join('、'));
        }
        const disk = await work.get(thread.id);
        unchanged();
        if (thread.messages.at(-1).id!==disk.messages.at(-1).id ||
            thread.actions?.at(-1)?.id!==disk.actions?.at(-1)?.id)
          throw new Error('批注已有新记录，请刷新后再试。');
        const decision = name==='undo' ? model.adopted : {
          candidate:model.candidate.id,body:model.trial,original:item.anchor.quote,
          insert:insertion(text,range,model.trial.replace(/\r\n?/g,'\n')),
        };
        const {candidate,body,original,insert} = decision;
        const undo = name==='undo';
        if (item.anchor.quote !== (undo ? insert : original))
          throw new Error('原文与记录不符，请先重新定位。');
        const next = undo ? original : insert;
        const result = text.slice(0,range.from) + next + text.slice(range.to);
        const before = positionOf(text,range.from,range.to);
        const after = rangeAt(range,next);
        const position = positionOf(result,after.from,after.to);
        p.mode = 'thread';
        this.change(item,range,next,position);
        try {
          await this.enqueue(work,item,{kind:name,candidate,body,original,insert,before,position});
        } catch (error) {
          if (stillHere() && this.text()===result) this.change(item,after,before.anchor.quote,before);
          throw error;
        }
      }
      if(recorder) await recorder.capture(({create:'批注',reply:'答复',accept:'采纳',undo:'撤销采纳',
        'save-edit':'保存试改',reanchor:'重新定位'})[name] || '批注').catch(err=>recorder.report(err));
    } catch (err) {
      p.error = message(err);
    } finally {
      release?.();
      p.busy = false;
      if (stillHere()) {
        this.draw(true);
        this.plugin.updateNavigation();
        if(['accept','undo','reanchor','save-edit','reply'].includes(name)) void this.sync(true);
      }
    }
  }

  change(item,range,insert,position) {
    const after = rangeAt(range,insert);
    this.applying = {item,range:after,anchor:position.anchor};
    try {
      this.view.dispatch({
        changes:{from:range.from,to:range.to,insert},
        selection:{anchor:after.to},userEvent:'penn.decision',
      });
    } finally { this.applying = null; }
    if (digest(this.text())!==position.version) throw new Error('编辑器没有应用这项修改，请核对正文。');
  }
}

module.exports = class PennPlugin extends Plugin {
  async onload() {
    // Never create a second history, replay a journal or register a writer
    // while an old or partially migrated vault is still on disk.
    const {adapter,configDir}=this.app.vault;
    if(!(adapter instanceof FileSystemAdapter)) {
      new Notice('Penn · 主笔需要桌面版 Obsidian 的本地库。',0);
      return;
    }
    this.vaultRoot=adapter.getBasePath();
    try {
      await assertMigrated(this.vaultRoot,configDir||'.obsidian');
    } catch(e) {
      const notice=new Notice('Penn · 主笔未启动。'+message(e)+
        '\n请关闭这个库，用 penn-setup 检查并完成迁移，再重新打开。',0);
      this.register(()=>notice.hide());
      return;
    }
    this.options = (await this.loadData()) ?? {};
    this.root = this.options.root ?? '';
    this.editors = new Set();
    this.navs=new Map();
    this.register(()=>{for(const nav of this.navs.values())nav.remove();this.navs.clear();});
    this.history=openHistory(this.vaultRoot,openWork);
    const changes=makeChanges(this.history);
    this.changes=id=>changes(id);
    this.fileHistory=new FileHistory(this.history,{renderReader,copyPassage,countSpots,locate,wordDiff,isText});
    this.spotCount=point=>this.fileHistory.count(point);
    this.travelSeq=0;
    this.indexSeq=0;
    this.fileIndex=new Map();
    this.restoreActions=new RestoreActions(this,compareVault);
    this.restorer=createRestorer(this.vaultRoot,this.history,openWork);
    try {
      const resumed=await this.restorer.recover();
      if(resumed) new Notice('已完成上次中断的全库恢复检查，请核对时间列表。');
    } catch(e) {
      this.blockRestore(e);
      return;
    }
    this.addSettingTab(new PennSettings(this.app,this));
    this.registerEditorExtension([marks, ViewPlugin.define(view => new EditorThreads(this,view))]);
    this.registerView(historyType,leaf=>new HistoryPanel(leaf,this));
    this.registerView(fileViewType,leaf=>new TimeMachine(leaf,this));
    const reveal=()=>this.showHistoryPanel(true).catch(e=>new Notice(message(e)));
    this.addRibbonIcon('history','Penn · 时光机',reveal);
    this.addCommand({id:'show-history-panel',name:'显示时光机侧栏',
      callback:()=>this.showHistoryPanel(true).catch(e=>new Notice(message(e)))});
    this.addCommand({id:'time-machine',name:'查看时间列表',callback:reveal});
    this.addCommand({id:'save-snapshot',name:'为全库留稿',callback:async()=>{
      if(!this.recorder) return this.timeMachine();
      try { await this.recorder.record('手动留稿'); new Notice('已保存当前全库状态。'); }
      catch(e) { this.recorder?.report(e); }
    }});
    this.addCommand({id:'undo-restore',name:'撤销上次全库恢复',checkCallback:checking=>{
      const actions=this.restoreActions;
      if(!actions?.last || actions.busy || !this.recorder)return false;
      if(!checking)void actions.undo();
      return true;
    }});
    this.register(()=>{this.travelSeq++;this.restoreActions?.stop();this.recorder?.stop();});
    this.app.workspace.onLayoutReady(() => {
      const {workspace} = this.app;
      // Retire only the old Penn pane. Keep another plugin's active pane visible.
      const groups = workspace.getLayout?.()?.right?.children ?? [];
      const legacy = groups.length===1 && groups[0].children?.[groups[0].currentTab ?? 0]?.state?.type==='penn-threads';
      workspace.detachLeavesOfType('penn-threads');
      if (legacy) workspace.rightSplit.collapse();
      for(const leaf of workspace.getLeavesOfType(fileViewType).slice(1))leaf.detach();
      if(this.options.history) this.startHistory();
      this.showHistoryPanel(false).catch(e=>new Notice(message(e)));
      this.refresh();
    });
    const execute = (editor,name) => {
      const controller = [...this.editors].find(c=>c.view===editor.cm);
      if (controller) controller.command(name).catch(err=>new Notice(message(err)));
      else new Notice('请在 Markdown 编辑区使用批注。');
    };
    for (const [id,name] of [['add-comment','添加批注'],['next','下一条批注'],['prev','上一条批注'],['refresh','刷新批注']]) {
      this.addCommand({id,name,editorCallback: editor => execute(editor,id)});
    }
    this.registerEvent(this.app.workspace.on('editor-menu',(menu,editor,info)=>{
      if (info.file?.extension!=='md') return;
      menu.addItem(item=>item.setTitle('添加批注').setIcon('message-square')
        .onClick(()=>execute(info.editor ?? editor,'add-comment')));
    }));
    this.registerEvent(this.app.workspace.on('file-open',()=>this.refresh()));
    this.registerEvent(this.app.workspace.on('active-leaf-change',leaf=>{
      this.updateNavigation();
      if(leaf?.view?.getViewType()==='markdown')this.lastNote=leaf;
      if(leaf && leaf===this.machine?.leaf)this.restoreActions.reveal();
      if(this.machine && (leaf?.view?.getViewType()==='markdown'||leaf===this.machine.leaf))
        this.machine.refreshSelection();
    }));
    this.registerEvent(this.app.workspace.on('layout-change',()=>this.updateNavigation()));
    this.registerDomEvent(window,'focus',()=>{
      this.refresh();
      if(!this.restoring)void this.historyPanel?.reload();
    });
    // Hand off a saved draft to Desktop even if the idle timer has not fired.
    this.registerDomEvent(window,'blur',()=>{
      const recorder=this.recorder;
      if(!this.restoring && recorder?.edits.size)
        recorder.record('写作').catch(e=>recorder.report(e));
    });
    // The desktop app consumes Ctrl+Enter before a nested textarea's own
    // keydown handler. Intercept only Penn's two shortcuts in its composer.
    this.registerDomEvent(window,'keydown',event=>{
      if (event.isComposing || event.keyCode===229 || !event.target?.matches?.('textarea.penn-input')) return;
      const card = event.target.closest('.penn-card');
      if (!card) return;
      const submit = event.key==='Enter' && (event.ctrlKey || event.metaKey);
      if (!submit && event.key!=='Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) card.querySelector(submit ? '.penn-composer button.mod-cta' : 'button[data-action="close"]')?.click();
    },true);
    let timer;
    this.registerEvent(this.app.vault.on('raw',file=>{
      if((file?.includes('.penn/history/files/')||file?.includes('.penn/history/timeline/')) && file.endsWith('.json')) {
        if(!this.restoring) {
          if(file.includes('.penn/history/timeline/'))this.restoreActions?.changed();
          void this.historyPanel?.reload();
        }
        return;
      }
      if (this.restoring || !file?.includes('.penn/threads/') || !file.endsWith('.json')) return;
      this.restoreActions?.changed();
      if(!file.includes('/action-')) this.recorder?.schedule('对话',300);
      clearTimeout(timer);
      timer = setTimeout(()=>this.refresh(),250);
    }));
    this.register(()=>clearTimeout(timer));
  }

  async showHistoryPanel(reveal) {
    if(this.openingPanel)await this.openingPanel;
    this.openingPanel=this.ensurePanel(reveal);
    try {await this.openingPanel;} finally {this.openingPanel=null;}
  }

  async ensurePanel(reveal) {
    const ws=this.app.workspace;
    const panels=ws.getLeavesOfType(historyType);
    let leaf=panels[0];
    for(const duplicate of panels.slice(1))duplicate.detach();
    if(leaf?.view instanceof HistoryPanel)this.historyPanel=leaf.view;
    if(!leaf) {
      const previous=ws.activeLeaf;
      const right=ws.getRightLeaf(false);
      if(!right) return;
      try {
        const show=!!this.options.history || reveal;
        await right.setViewState({type:historyType,active:show});
        leaf=right;
        if(show) await ws.revealLeaf(leaf);
      } finally {
        if(previous?.view?.file) ws.setActiveLeaf(previous,{focus:false});
      }
    } else if(reveal) await ws.revealLeaf(leaf);
    this.positionHistoryTab(leaf);
    this.updateNavigation();
  }

  positionHistoryTab(leaf) {
    // The native right dock on Windows also hosts the window controls.
    // When restoring a narrow dock, Obsidian may leave the history icon
    // underneath them until another tab is clicked. Scroll only the tab
    // strip, without activating a deferred view or opening a closed dock.
    const tab=leaf?.tabHeaderEl;
    const strip=tab?.closest('.mod-right-split .workspace-tab-header-container-inner');
    if(!strip)return;
    const align=()=>{
      if(!strip.clientWidth || strip.scrollWidth<=strip.clientWidth)return;
      const frame=strip.getBoundingClientRect(),icon=tab.getBoundingClientRect();
      if(!icon.width)return;
      if(icon.right>frame.right)strip.scrollLeft+=icon.right-frame.right;
      else if(icon.left<frame.left)strip.scrollLeft+=icon.left-frame.left;
    };
    align();
    tab.ownerDocument.defaultView.requestAnimationFrame(align);
  }

  activeNote() {
    const ws=this.app.workspace;
    const leaf=[ws.activeLeaf,ws.getMostRecentLeaf(),this.machine?.origin,this.lastNote].find(l=>
      l?.view?.getViewType()==='markdown' && ws.getLeavesOfType('markdown').includes(l));
    if(!leaf?.view?.file || leaf.view.getViewType()!=='markdown') return {};
    const editor=[...this.editors].find(c=>c.view===leaf.view.editor?.cm && c.file()===leaf.view.file);
    return {leaf,editor,file:leaf.view.file};
  }

  updateNavigation() {
    if(!this.navs || this.restoring) return;
    const ws=this.app.workspace, leaves=ws.getLeavesOfType('markdown');
    for(const [leaf,nav] of this.navs) if(!leaves.includes(leaf)) {
      nav.remove();this.navs.delete(leaf);
    }
    for(const leaf of leaves) {
      const view=leaf.view;
      if(!view.file || !view.containerEl) continue;
      const editor=[...this.editors].find(c=>c.view===view.editor?.cm && c.file()===view.file);
      const count=editor?.items.length??0;
      let nav=this.navs.get(leaf);
      if(!count || view.getMode?.()!=='source') { if(nav)nav.hidden=true; continue; }
      const header=view.containerEl.querySelector('.view-header .view-actions');
      const host=header?.closest('.view-header')?.getClientRects().length ? header : view.contentEl;
      if(!host)continue;
      if(!nav || nav.parentNode!==host) {
        nav?.remove();
        nav=host.createDiv({cls:'penn-nav'+(host===header?'':' penn-nav-float')});
        host.prepend(nav);
        this.navs.set(leaf,nav);
        const button=(cmd,label,icon)=>{
          const btn=nav.createEl('button',{cls:'clickable-icon penn-nav-'+cmd,attr:{'aria-label':label,type:'button'}});
          setIcon(btn,icon);
          btn.onclick=()=>{
            ws.setActiveLeaf(leaf,{focus:true});
            const controller=[...this.editors].find(c=>c.view===leaf.view.editor?.cm);
            controller?.command(cmd).catch(e=>new Notice(message(e)));
          };
        };
        button('prev','上一条批注','chevron-up');
        nav.count=nav.createSpan({cls:'penn-nav-count'});
        button('next','下一条批注','chevron-down');
      }
      const pos=editor.items.indexOf(editor.current());
      nav.hidden=false;
      const label=pos<0?count+' 条批注':'批注 '+(pos+1)+' / '+count;
      if(nav.count.textContent!==label)nav.count.setText(label);
    }
  }

  blockRestore(error) {
    this.restoring=true;
    this.recorder?.stop();
    this.recorder=null;
    // A dismissed notice must not expose a partially restored vault for editing.
    // Leave the application title bar, settings and the close command available.
    const protectedViews=new Set();
    const protect=()=>{
      this.app.workspace.iterateAllLeaves(leaf=>{
        const el=leaf.view?.containerEl;
        if(!el || el.inert || !leaf.view.file)return;
        el.inert=true;
        protectedViews.add(el);
      });
    };
    this.app.workspace.onLayoutReady(protect);
    this.registerEvent(this.app.workspace.on('file-open',protect));
    this.registerEvent(this.app.workspace.on('layout-change',protect));
    this.register(()=>{for(const el of protectedViews)el.inert=false;});
    const warning=new Modal(this.app);
    warning.titleEl.setText('全库恢复需要检查');
    warning.contentEl.createEl('p',{text:'已暂停编辑和留稿。请保留当前目录和 .penn/history 下的恢复记录，在解决以下问题后重新打开库。'});
    warning.contentEl.createEl('p',{text:message(error)});
    warning.open();
    new Notice('全库恢复未完成。请暂停写作，先检查恢复记录。',0);
  }

  startHistory() {
    if(this.recorder) return;
    const adapter=this.app.vault.adapter;
    if(!(adapter instanceof FileSystemAdapter)) return new Notice('时光机需要桌面本地库。');
    this.recorder = new Recorder(this,this.history);
    this.historyPanel?.reload();
  }

  async enableHistory(enabled) {
    if(this.restoreActions?.busy)return;
    this.options.history=enabled;
    await this.saveData({...this.options,root:this.root});
    if(enabled) {
      this.startHistory();
      await this.showHistoryPanel(true);
    }
    else { this.travelSeq++;this.restoreActions?.clearUndo();this.machine?.dismiss();this.recorder?.stop();this.recorder=null; }
    this.historyPanel?.reload();
  }

  async points() {
    const seq=++this.indexSeq;
    const entries=await this.history.list();
    const rows=await filePoints(this.vaultRoot,this.history,entries);
    if(seq===this.indexSeq)this.fileIndex=new Map(rows.map(p=>[keyOf(p.id,p.path),p]));
    return rows;
  }
  async findPoint(id,path){
    const cached=this.fileIndex.get(keyOf(id,path));
    if(cached)return cached;
    const rows=await this.points();
    const exact=rows.find(p=>p.id===id && p.path===path);
    if(exact)return exact;
    if(path===undefined) {
      const latest=id?rows.find(p=>p.id===id):rows.at(-1);
      if(latest)return latest;
    }
    throw Error('这个时间点没有所选文件的记录。');
  }
  async historyTab(){
    const ws=this.app.workspace;
    let [leaf,...duplicates]=ws.getLeavesOfType(fileViewType);
    for(const other of duplicates)other.detach();
    if(!leaf){
      leaf=ws.getLeaf('tab');
      await leaf.setViewState({type:fileViewType,active:true});
    }else{
      await leaf.loadIfDeferred?.();
      if(ws.activeLeaf!==leaf)await ws.revealLeaf(leaf);
    }
    if(!(leaf.view instanceof TimeMachine))throw Error('无法打开历史页签。');
    this.machine=leaf.view;
    return leaf.view;
  }

  async timeMachine(snapshotId,jumpTo) {
    if(this.restoring || this.restoreActions?.busy)return;
    if(!this.recorder) {
      const prompt=new Modal(this.app);
      prompt.titleEl.setText('启用全库时光机');
      prompt.contentEl.createEl('p',{text:'将从现在开始保存全库可见文件、附件和 Penn 对话，包含作品目录之外的内容。旧稿在删除原文后仍保留在库根的 .penn/history 中。可在 Penn 设置里停用。'});
      new Setting(prompt.contentEl).addButton(b=>b.setButtonText('取消').onClick(()=>prompt.close()))
        .addButton(b=>b.setCta().setButtonText('启用并打开').onClick(async()=>{
          prompt.close(); await this.enableHistory(true);
        }));
      prompt.open();
      return;
    }
    this.restoreActions.suspend();
    const token=++this.travelSeq;
    const origin=this.activeNote().leaf;
    try {
      const point=await this.findPoint(snapshotId,jumpTo);
      if(token!==this.travelSeq || this.restoring || !this.recorder)return;
      if(!this.openingTab)this.openingTab=this.historyTab().finally(()=>{this.openingTab=null;});
      const view=await this.openingTab;
      if(view.closed||token!==this.travelSeq||this.restoring)return;
      if(origin)view.origin=origin;
      await view.show(point);
    }catch(e){
      if(token===this.travelSeq) {
        void this.restoreActions.refresh();
        new Notice('无法查看这次变化。'+message(e));
      }
    }
  }

  refresh() {
    if(this.restoring)return;
    for (const editor of this.editors) void editor.sync();
    this.updateNavigation();
  }

  context(file) {
    const { vault } = this.app;
    if (!(vault.adapter instanceof FileSystemAdapter)) throw new Error('请在桌面版 Obsidian 中打开本地库。');
    const root = checkRoot(vault, this.root);
    const prefix = root ? root + '/' : '';
    if (file?.extension !== 'md' || !file.path.startsWith(prefix)) {
      throw new Error('请打开作品目录中的 Markdown 笔记，或在 Penn 设置中切换目录。');
    }
    return {
      work: openWork(path.join(vault.adapter.getBasePath(), root)),
      note: file.path.slice(prefix.length),
    };
  }

};
