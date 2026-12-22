'use strict';
const {ItemView,Notice,setIcon}=require('obsidian');

// Debounce writing, but serialize each deliberate decision with its disk save.
// A file event caused by save() is harmless: equal states are deduplicated.
class Recorder {
  constructor(plugin,history) {
    this.plugin=plugin;
    this.history=history;
    this.tail=Promise.resolve();
    this.events=[];
    // Keep just the last immutable editor document per changed path until
    // capture. A reused Markdown leaf may already show a different file.
    this.edits=new Map();
    const vault=plugin.app.vault;
    for(const event of ['create','modify','delete','rename']) {
      this.events.push(vault.on(event,(file,old)=>{
        if([file?.path,old].some(p=>p && !/(^|\/)\./.test(p))) this.schedule('写作',180000);
      }));
    }
    this.record('打开库').catch(e=>this.report(e));
  }

  lock() {
    const ready=this.tail;
    let release;
    this.tail=new Promise(done=>{release=done;});
    release.ready=ready;
    return release;
  }

  async record(reason) {
    const release=this.lock();
    try {
      await release.ready;
      return await this.capture(reason);
    } finally {release();}
  }

  async capture(reason) {
    if(this.stopped) return;
    const editors=[...this.plugin.editors].filter(e=>!e.dead);
    for(const ed of editors) ed.flush();
    await Promise.all(editors.map(e=>e.writes));
    const {vault,workspace}=this.plugin.app;
    const leaves=workspace.getLeavesOfType('markdown');
    // MarkdownView.data can be ahead of the durable file. Never pair an
    // accepted action with the previous disk text, even for a single frame.
    const expected=new Map(),authorPaths=[],edits=new Map(this.edits);
    for(const ed of editors.filter(e=>e.dirty && !e.dead)) {
      const view=leaves.find(l=>l.view.editor?.cm===ed.view)?.view;
      if(!view?.file || view.getMode()!=='source') continue;
      const file=view.file, text=ed.text();
      const read=async()=> (await vault.read(file)).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
      if(await read()!==text) await view.save();
      if(await read()!==text || ed.text()!==text) throw Error('文稿仍在保存，请稍后重试。');
      expected.set(file.path,text);
      ed.dirty=false;
    }
    for(const [path,doc] of edits) {
      const file=vault.getAbstractFileByPath(path);
      if(file?.extension!=='md')continue;
      const saved=expected.get(path)??(await vault.read(file)).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
      if(saved!==doc.toString())continue;
      expected.set(path,saved);
      authorPaths.push(path);
    }
    if(this.stopped) return;
    clearTimeout(this.limit);
    this.limit=null;
    clearTimeout(this.idle);
    const snapshot=await this.history.capture(reason,expected,authorPaths);
    for(const [path,doc] of edits)if(this.edits.get(path)===doc)this.edits.delete(path);
    if(!this.stopped && this.lastId!==snapshot.id) {
      this.lastId=snapshot.id;
      this.plugin.historyPanel?.reload();
    }
    return snapshot;
  }

  decision(kind) {
    this.record(kind==='undo'?'撤销采纳':'重做采纳').catch(e=>this.report(e));
  }
  schedule(reason,ms) {
    if(this.stopped) return;
    this.plugin.restoreActions?.changed();
    const run=()=>this.record(reason).catch(e=>this.report(e));
    if(reason==='对话') {
      clearTimeout(this.replies);
      this.replies=setTimeout(run,ms);
    } else {
      clearTimeout(this.idle);
      this.idle=setTimeout(run,ms);
      this.limit??=setTimeout(run,1800000);
    }
  }
  report(e) {
    if(!this.stopped) new Notice('全库留稿失败。'+e.message);
  }
  stop() {
    this.stopped=true;
    this.edits.clear();
    for(const timer of [this.idle,this.limit,this.replies]) clearTimeout(timer);
    for(const ref of this.events) this.plugin.app.vault.offref(ref);
  }
}

class Cache {
  constructor(limit) {this.limit=limit;this.data=new Map();}
  get(key,load) {
    const hit=this.data.get(key);
    if(hit) {this.data.delete(key); this.data.set(key,hit); return hit;}
    const value=load();
    this.data.set(key,value);
    value.catch(()=>{ if(this.data.get(key)===value) this.data.delete(key); });
    if(this.data.size>this.limit) this.data.delete(this.data.keys().next().value);
    return value;
  }
}

const fileViewType='penn-file-history';
const titleOf=path=>path.split('/').pop().replace(/\.md$/i,'');
const date=stamp=>new Date(stamp).toLocaleDateString('zh-CN',{month:'long',day:'numeric'});
const time=stamp=>new Date(stamp).toTimeString().slice(0,5);
const keyOf=(id,path)=>id+'/'+path;
const textOf=bytes=>bytes.toString('utf8').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
const own=(dict,path)=>Object.hasOwn(dict,path)?dict[path]:null;

// Cache only immutable snapshots and bytes. The sidebar and reader must use
// exactly the same file predecessor, including when a save changed many paths.
class FileHistory {
  constructor(history,tools) {
    this.history=history;
    this.tools=tools;
    this.frames=new Cache(12);
    this.texts=new Cache(24);
    this.counts=new Cache(256);
  }
  frame(id) {
    return this.frames.get(id,async()=>{
      const snap=await this.history.read(id);
      return {snap,all:await this.history.threads(snap)};
    });
  }
  text(hash) {
    if(!hash)return '';
    return this.texts.get(hash,async()=>textOf(await this.history.bytes(hash)));
  }
  async load(point,link) {
    const {id,base}=point;
    const [current,prev]=await Promise.all([this.frame(id),base&&!link?this.frame(base):null]);
    const {snap,all}=current;
    const path=link??point.path;
    const hash=own(snap.files,path),oldHash=prev?own(prev.snap.files,path):null;
    const plain=!!path && this.tools.isText(path);
    const [text,before]=plain?await Promise.all([this.text(hash),this.text(oldHash)]):[null,null];
    const threads=all.filter(t=>t.path===path);
    const baseline=point.kind==='baseline'||!!link;
    return {point,snap,path,link,hash,oldHash,text,threads,baseSnap:prev?.snap,
      compare:baseline?null:before,
      priorThreads:baseline?null:prev?.all.filter(t=>t.path===path)??[]};
  }
  count(point) {
    return this.counts.get(keyOf(point.id,point.path),async()=>{
      if(!this.tools.isText(point.path)||point.kind==='baseline')return 0;
      const data=await this.load(point);
      return this.tools.countSpots({...data,wordDiff:this.tools.wordDiff});
    });
  }
}

function iconButton(parent,cls,icon,label,click) {
  const b=parent.createEl('button',{cls:'clickable-icon '+cls,attr:{'aria-label':label,type:'button'}});
  setIcon(b,icon);
  b.onclick=click;
  return b;
}

class TimeMachine extends ItemView {
  constructor(leaf,plugin) {
    super(leaf);
    this.plugin=plugin;
    this.source=plugin.fileHistory;
    this.seq=0;
    this.navigation=false;
    this.icon='history';
  }
  getViewType(){return fileViewType;}
  getIcon(){return 'history';}
  getDisplayText(){
    const path=this.current?.path||this.saved?.path;
    return path?titleOf(path):'时光机';
  }
  getState(){
    const point=this.current?.point??this.saved;
    return point?{id:point.id,path:point.path}:{};
  }
  async setState(state,result) {
    await super.setState(state,result);
    if(typeof state?.id!=='string'||typeof state.path!=='string')return;
    this.saved={id:state.id,path:state.path};
    const seq=this.seq;
    this.app.workspace.onLayoutReady(async()=>{
      if(this.closed||this.seq!==seq||this.plugin.restoring)return;
      if(!this.plugin.recorder){this.empty('已停用全库时光机。');return;}
      try {
        const point=await this.plugin.findPoint(state.id,state.path);
        if(this.seq===seq&&!this.closed)await this.show(point);
      } catch(e){
        if(this.seq===seq&&!this.closed)this.empty('无法重新打开此时间点。'+e.message);
      }
    });
  }
  async onOpen(){
    this.closed=false;
    this.plugin.machine=this;
    const el=this.contentEl;
    el.addClass('htm-page');
    this.empty('正在读取历史…');
    const doc=el.ownerDocument;
    this.registerDomEvent(doc,'copy',e=>this.source.tools.copyPassage(e,this.scroll,this.current?.text),true);
    this.registerDomEvent(doc,'keydown',e=>{
      if(this.closed || this.plugin.restoreActions.busy || this.plugin.restoring || e.defaultPrevented ||
          e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey ||
          this.app.workspace.activeLeaf!==this.leaf || doc.querySelector('.modal-container,.menu') ||
          e.target?.closest?.('.penn-history-pane,textarea,input,[contenteditable=true]'))return;
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(!this.footer?.dismissPopup())this.dismiss();return;}
      if(e.target?.closest?.('.hr-footer'))return;
      if((e.key==='ArrowDown'||e.key==='ArrowUp') && this.spots?.length>1) {
        e.preventDefault();e.stopPropagation();this.focusSpot(this.pos+(e.key==='ArrowDown'?1:-1),true);
      }
    },true);
  }
  empty(text){
    this.contentEl.empty();
    this.contentEl.createDiv({cls:'htm-empty',text});
    this.contentEl.removeAttribute('aria-busy');
  }
  refreshSelection() {
    const point=this.current?.point;
    const visible=this.app.workspace.getMostRecentLeaf()===this.leaf || this.app.workspace.activeLeaf===this.leaf;
    if(this.plugin.machine===this && !this.closed)
      this.plugin.historyPanel?.select(visible?point?.id:null,point?.path);
  }
  updateTitle(){
    this.leaf.updateHeader?.();
    const tab=this.leaf.tabHeaderEl,caption=tab?.querySelector('.workspace-tab-header-inner-title');
    if(!caption||tab.querySelector('.htm-lock'))return;
    this.lock=tab.ownerDocument.createElement('span');
    this.lock.className='htm-lock';
    setIcon(this.lock.createSpan(),'lock-keyhole');
    this.lock.createSpan({text:'只读'});
    caption.after(this.lock);
  }
  async show(point,link=null,active=null,keep=false) {
    if(this.plugin.restoreActions.busy)return;
    this.plugin.restoreActions.suspend();
    const token=++this.seq;
    const el=this.contentEl;
    el.setAttribute('aria-busy','true');
    const latest=()=>token===this.seq&&!this.closed;
    try {
      const data=await this.source.load(point,link);
      if(!latest())return;
      let picture;
      if(data.hash && /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(data.path)){
        picture=await this.source.history.bytes(data.hash);
        if(!latest())return;
      }
      this.render(data,picture,active,keep);
    }catch(e){
      if(!latest())return;
      el.removeAttribute('aria-busy');
      if(!this.current)this.empty('无法读取此时间点。请从右栏选择其他时间。');
      this.refreshSelection();
      void this.plugin.restoreActions.refresh();
      new Notice('无法读取这份留稿。'+e.message);
    }
  }
  render(data,picture,active,keep) {
    const {path,point,link,snap,hash,text,threads,baseSnap,compare,priorThreads}=data;
    const {id,kind,at}=point;
    const root=this.contentEl;
    const frame=root.ownerDocument.createElement('div');
    frame.className='htm-frame';
    Object.assign(frame.dataset,{id,file:path,reference:link?id:(point.base??''),kind,hash:hash??''});
    const toolbar=frame.createEl('header',{cls:'htm-toolbar'});
    const info=toolbar.createDiv({cls:'htm-info'});
    if(link)iconButton(info,'htm-return','arrow-left','返回所选文件',()=>this.show(point));
    const stamp=info.createEl('time',{attr:{datetime:at},text:date(at)+'  '+time(at)});
    stamp.title=new Date(at).toLocaleString('zh-CN',{hour12:false})+' · #'+Number(id);
    const sameDay=baseSnap&&new Date(baseSnap.at).toDateString()===new Date(at).toDateString();
    const ref=baseSnap && (sameDay&&time(baseSnap.at)===time(at)?'上一稿':
      (sameDay?'':date(baseSnap.at)+' ')+time(baseSnap.at));
    const label=link?'此刻的关联文稿':kind==='baseline'?(point.restoredFrom?'全库恢复':'首次留稿'):
      kind==='discussion'?'仅讨论更新 · 正文未变':kind==='folder'?(point.folderKind==='add'?'新增目录':'移除目录'):
      kind==='add'?'新增文件':kind==='remove'?'已移出此文件':ref?'与本篇 '+ref+' 相比':'首次留稿';
    const base=info.createSpan({cls:'htm-reference',text:label});
    base.title=path+(baseSnap?' · 上次记录 #'+Number(baseSnap.id):'');
    const nav=toolbar.createEl('nav',{cls:'htm-nav',attr:{'aria-label':'本篇改动导航'}});
    iconButton(nav,'htm-prev','chevron-up','上一处改动',()=>this.focusSpot(this.pos-1,true));
    const count=nav.createSpan({cls:'htm-index',attr:{'aria-live':'polite'}});
    iconButton(nav,'htm-next','chevron-down','下一处改动',()=>this.focusSpot(this.pos+1,true));
    const scroll=frame.createDiv({cls:'htm-scroll',attr:{tabindex:'0'}});
    const reader=scroll.createDiv({cls:'htm-reader'});
    let spots=[],url;
    const hint=msg=>reader.createDiv({cls:'htm-empty',text:msg});
    if(!path){
      hint((point.restoredFrom?'恢复时的全库快照':'全库首次留稿')+' · 共 '+Object.keys(snap.files).length+' 份文件');
    }else if(kind==='folder'&&!link){
      hint(label+' · '+path);
    }else if(text!==null){
      const result=this.source.tools.renderReader(reader,{
        ...this.source.tools,title:titleOf(path),text,threads,compare,priorThreads,activeId:active,flash:true,
        onToggle:thread=>this.show(point,link,thread===active?null:thread,true),
        onLink:target=>this.follow(target,data)
      });
      spots=result.spots;
      if(!hash&&!spots.length)hint('这一刻没有该文稿。');
      else if(!spots.length&&kind==='edit'&&!link&&text===compare)hint('文字相同，编码或换行有变化。');
    }else if(picture){
      url=URL.createObjectURL(new Blob([picture]));
      reader.createEl('img',{attr:{alt:path,src:url}});
    }else hint(path+' · '+(hash?'附件已留存，暂不支持预览。':'此时文件已移出。'));
    nav.hidden=spots.length<2;
    const last=keep?this.scroll?.scrollTop:0;
    const nextPos=keep?this.pos:0;
    if(this.url)URL.revokeObjectURL(this.url);
    Object.assign(this,{current:data,path,scroll,spots,count,url});
    this.footer=this.plugin.restoreActions.attach(this,frame,data);
    root.replaceChildren(frame);
    root.removeAttribute('aria-busy');
    this.updateTitle();
    this.app.workspace.requestSaveLayout();
    if(keep)scroll.scrollTop=last||0;
    this.focusSpot(Math.min(nextPos||0,spots.length-1),false,!keep);
    if(active)reader.querySelector('.htm-card[data-id="'+active+'"]')?.scrollIntoView({block:'nearest'});
    this.refreshSelection();
    frame.dispatchEvent(new CustomEvent('penn-frame',{bubbles:true,detail:{id,path}}));
  }
  focusSpot(index,animate=false,reveal=true) {
    const spots=this.spots;
    if(!spots?.length)return;
    spots[this.pos]?.classList.remove('htm-focused');
    this.pos=(index+spots.length)%spots.length;
    const focus=spots[this.pos];
    focus.classList.add('htm-focused');
    this.count.setText((this.pos+1)+' / '+spots.length+' 处');
    this.count.setAttribute('aria-label','第 '+(this.pos+1)+' 处，共 '+spots.length+' 处改动');
    if(!reveal)return;
    const area=this.scroll.getBoundingClientRect(),box=focus.getBoundingClientRect();
    const pos=this.scroll.scrollTop+box.top-area.top-Math.max(10,(area.height-box.height)*.42);
    if(animate || box.top<area.top || box.bottom>area.bottom-10)
      this.scroll.scrollTo({top:pos,behavior:animate&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'});
  }
  follow(target,data){
    const [name]=target.split('#');
    if(!name)return;
    const paths=Object.keys(data.snap.files),exact=paths.filter(p=>p===name||p===name+'.md');
    const found=exact.length?exact:paths.filter(p=>p.endsWith('/'+name)||p.endsWith('/'+name+'.md'));
    if(found.length!==1)return new Notice('无法在这份留稿中唯一找到对应文稿。');
    return this.show(data.point,found[0]===data.point.path?null:found[0]);
  }
  // WorkspaceLeaf.detach() invokes View.close() itself.
  dismiss(){
    if(this.closed)return;
    const ws=this.app.workspace,origin=this.origin;
    this.leaf.detach();
    if(origin && ws.getLeavesOfType('markdown').includes(origin))ws.setActiveLeaf(origin,{focus:true});
  }
  async onClose(){
    this.closed=true;
    this.plugin.restoreActions.detach(this);
    this.lock?.remove();
    ++this.seq;
    if(this.url)URL.revokeObjectURL(this.url);
    if(this.plugin.machine===this){
      this.plugin.machine=null;
      this.plugin.historyPanel?.select(null);
    }
    this.contentEl.empty();
  }
}
module.exports={Recorder,TimeMachine,FileHistory,fileViewType,keyOf};
