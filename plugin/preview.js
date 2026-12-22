'use strict';

const {Notice,setIcon}=require('obsidian');
const {RestoreFooter}=require('./footer');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const stale=()=>Object.assign(Error('现稿或讨论已有变化。'),{stale:true});

// Keep editors away from disk replacements and obsolete native undo stacks.
// Leave the workspace leaf itself in place. The vault watcher owns the index.
async function restoreVault(plugin,expected,target,isCurrent) {
  if(plugin.restoring || !plugin.recorder)throw Error('已在恢复，或留稿已停用。');
  const {workspace:ws,vault}=plugin.app;
  const recorder=plugin.recorder;
  const release=recorder.lock();
  const saved=[],active=plugin.activeNote().leaf;
  let result;
  try {
    await release.ready;
    const last=await recorder.capture('恢复前');
    if(last?.id!==expected || !isCurrent())throw stale();
    // Only the commit pays for a disk preflight. Never accept a different
    // live head from the one used for the visible impact (or undo token).
    const ticket=await plugin.restorer.prepare(target);
    if(ticket.base!==expected || ticket.target!==target || recorder!==plugin.recorder ||
        !isCurrent() || [...plugin.editors].some(e=>!e.dead && e.dirty))throw stale();
    const base=last;
    const leaves=[];
    ws.iterateAllLeaves(l=>{
      const f=l.view.file;
      if(!f || !Object.hasOwn(base.files,f.path) || l.view.navigation===false)return;
      const state=l.getViewState();
      if(state.state?.file===f.path)leaves.push({leaf:l,path:f.path,state});
    });
    plugin.restoring=true;
    recorder.stop();
    for(const entry of leaves){
      if(!['markdown','canvas','image','pdf','audio','video'].includes(entry.state.type))continue;
      await entry.leaf.setViewState({type:'empty',state:{}});
      saved.push(entry);
    }
    result=await plugin.restorer.apply(ticket);
    return result;
  } catch(e) {
    if(e.recoveryRequired)plugin.blockRestore(e);
    throw e;
  } finally {
    release();
    if(plugin.restoring && plugin.recorder===recorder) {
      // Wait for renamed paths only when an existing open view needs one.
      for(const {leaf,path,state} of saved) {
        if(result && !Object.hasOwn(result.files,path))continue;
        try {
          for(let i=0;i<35 && !vault.getAbstractFileByPath(path);i++)await wait(40);
          if(vault.getAbstractFileByPath(path))await leaf.setViewState({...state,active:false});
        } catch(e){new Notice('请重开文稿 '+path+'。'+e.message);}
      }
      if(active?.view?.file)ws.setActiveLeaf(active,{focus:false});
      plugin.restoring=false;
      plugin.recorder=null;
      plugin.startHistory();
      plugin.refresh();
    }
  }
}

// Resume the manuscript the author actually selected. Leave unrelated tabs
// open. For an attachment or a removed file the previous editor is the fallback.
async function resume(plugin,path,snapshot) {
  const {workspace:ws,vault}=plugin.app;
  if(!path || !/\.md$/i.test(path) || !Object.hasOwn(snapshot.files,path))return;
  for(let i=0;i<35 && !vault.getAbstractFileByPath(path);i++)await wait(40);
  const file=vault.getAbstractFileByPath(path);
  if(!file)throw Error('请稍后重新打开 '+path);
  let leaf=ws.getLeavesOfType('markdown').find(l=>l.getViewState().state?.file===path);
  if(leaf)await leaf.loadIfDeferred?.();
  else leaf=ws.getLeaf('tab');
  if(leaf.view.file?.path!==path || leaf.view.getMode?.()!=='source')
    await leaf.openFile(file,{active:true,state:{mode:'source'}});
  ws.setActiveLeaf(leaf,{focus:true});
}

// A single cache for the live side of the comparison. Scrolling through old
// frames never runs a full disk verification per point. The commit still does.
class RestoreActions {
  constructor(plugin,compare) {
    this.plugin=plugin;
    this.compare=compare;
    this.serial=0;
    this.busy=false;
  }
  attach(view,frame,data) {
    this.detach();
    const footer=new RestoreFooter(frame,{setIcon,
      onExit:()=>{if(!this.busy && this.current===ctx)view.dismiss();},
      onRestore:()=>this.commit(ctx),
      onRetry:()=>{if(this.current===ctx){this.head=null;void this.refresh();}}
    });
    const ctx=this.current={view,data,footer};
    void this.refresh();
    return footer;
  }
  detach(view) {
    if(view && this.current?.view!==view)return;
    clearTimeout(this.timer);
    ++this.serial;
    this.current?.footer.close();
    this.current=null;
  }
  suspend() {
    const ctx=this.current;
    if(!ctx || this.busy)return;
    ++this.serial;
    clearTimeout(this.timer);
    ctx.base=null;
    ctx.footer.loading();
  }
  changed() {
    this.head=null;
    if(!this.current || this.busy)return;
    this.suspend();
    // A hidden history tab must not change the writer's normal save cadence.
    this.timer=setTimeout(()=>this.reveal(),170);
  }
  reveal() {
    const ctx=this.current;
    if(!ctx?.base && ctx?.footer.root.getClientRects().length && !this.busy &&
       !ctx.view.contentEl.hasAttribute('aria-busy'))void this.refresh();
  }
  async refresh(warning='') {
    const ctx=this.current,{recorder,fileHistory}=this.plugin;
    if(!ctx || !recorder || this.busy)return;
    const token=++this.serial;
    const current=()=>this.current===ctx && token===this.serial && !this.busy && !ctx.view.closed;
    clearTimeout(this.timer);
    try {
      if(!this.head || this.head.recorder!==recorder)
        this.head={recorder,read:recorder.record('写作')};
      const base=await this.head.read;
      if(!current() || !base)return;
      const target=ctx.data.snap;
      const delta=await this.compare({threads:async s=>(await fileHistory.frame(s.id)).all},base,target);
      if(!current())return;
      if(!warning && ctx.previous && ctx.previous!==base.id)
        warning='现稿或讨论有变化，已更新恢复范围。';
      ctx.previous=ctx.base=base.id;
      ctx.footer.ready(delta,warning);
    } catch(e) {
      if(!current())return;
      this.head=null;
      ctx.base=null;
      ctx.footer.error('无法读取恢复范围。'+e.message);
    }
  }
  async commit(ctx) {
    if(this.busy || ctx!==this.current || !ctx.base || ctx.footer.restore.disabled ||
       ctx.view.contentEl.hasAttribute('aria-busy') || ctx.view.closed)return;
    const {snap,path}=ctx.data;
    await this.run({base:ctx.base,target:snap.id,path,at:snap.at},ctx);
  }
  undo(token=this.last) {
    if(!token || token!==this.last || this.busy || !this.plugin.recorder)return;
    return this.run(token,null);
  }
  async run(request,ctx) {
    const {plugin}=this;
    this.busy=true;
    ++this.serial;
    ++plugin.travelSeq;
    clearTimeout(this.timer);
    this.current?.footer.busy();
    const current=()=>!this.stopped && (!ctx || (this.current===ctx && !ctx.view.closed));
    let result;
    try {
      result=await restoreVault(plugin,request.base,request.target,current);
    } catch(e) {
      this.busy=false;
      this.head=null;
      if(e.recoveryRequired){plugin.machine?.dismiss();return;}
      if(!ctx) {
        if(e.stale)this.clearUndo();
        new Notice(e.stale?'恢复后已有新变化，未执行撤销。可在时光机查看第 '+Number(request.target)+' 稿。':
          '未能撤销恢复。'+e.message,9000);
        if(this.current)void this.refresh();
      } else if(this.current===ctx) {
        if(e.stale)await this.refresh('现稿或讨论有变化，未执行恢复。已更新影响范围。');
        else ctx.footer.error('未能恢复。'+e.message);
      } else if(!e.stale)new Notice('未能恢复。'+e.message);
      return;
    }
    this.head=null;
    this.clearUndo();
    try {
      plugin.machine?.dismiss();
      await resume(plugin,request.path,result);
    } catch(e) { new Notice('全库已恢复。'+e.message); }
    finally { this.busy=false; }
    if(this.stopped)return;
    if(!ctx){new Notice('已撤销恢复，回到第 '+Number(request.target)+' 稿的全库状态。历史已保留。');return;}
    // Use the actual parent, never the review target or a fresh latest id.
    const token=this.last={base:result.id,target:result.parent,path:request.path};
    const stamp=new Date(request.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
    const fragment=document.createDocumentFragment();
    const line=fragment.createDiv({cls:'hr-notice'});
    line.createSpan({text:'全库已恢复至 '+stamp+'，后续历史已保留。'});
    const undo=line.createEl('button',{cls:'hr-undo',text:'撤销恢复',attr:{type:'button'}});
    undo.onclick=event=>{event.stopPropagation();void this.undo(token);};
    this.notice=new Notice(fragment,15000);
  }
  clearUndo() {
    this.notice?.hide();
    this.notice=null;
    this.last=null;
  }
  stop() {
    this.clearUndo();
    this.detach();
    this.head=null;
    this.stopped=true;
  }
}
module.exports={RestoreActions};
