'use strict';
const {ItemView}=require('obsidian');
const historyType='penn-time-machine';
const key=({id,path})=>id+'/'+path;
const clock=at=>new Date(at).toTimeString().slice(0,5);
function day(at) {
  const d=new Date(at);
  return d.getMonth()+1+' 月 '+d.getDate()+' 日';
}
function fileName(p) {
  const name=p.path.split('/').pop();
  return p.kind==='folder'?name:name.replace(/\.md$/i,'')||'全库';
}
function caption(p,dates) {
  if(p.restoredFrom) {
    const at=dates.get(p.restoredFrom);
    if(!at)return '恢复全库';
    const date=new Date(at).toDateString()===new Date(p.at).toDateString()?'':day(at)+' ';
    return '从 '+date+clock(at)+' 恢复';
  }
  if(p.ai)return p.title||p.summary||'';
  if(p.kind==='baseline')return p.base?'文件与讨论未变':'首份全库快照';
  if(p.kind==='folder')return p.folderKind==='add'?'新增目录':'移除目录';
  if(p.kind==='discussion')return p.authors?'批注更新':p.actions?p.reason:'讨论更新';
  return {edit:'修改正文',add:'新增文件',remove:'移除文件'}[p.kind];
}
function aiLabel(p) {
  const kinds=[];
  if(p.candidates)kinds.push('候选');
  if(p.questions)kinds.push('追问');
  if(p.answers)kinds.push('回答');
  return 'AI '+(kinds.join('、')||'回应');
}

// Use only the selected file in this transition. An unrelated change in
// another file or the previous AI review must not become this row's title.
function excerpt(p,changes) {
  if(p.ai || p.kind==='discussion') {
    const role=p.ai?'ai':'author';
    const message=changes.messages?.find(m=>m.path===p.path && m.role===role);
    if(message)return Array.from(message.body.trim().replace(/\s+/g,' ')).slice(0,46).join('');
  }
  const item=changes.items.find(item=>item.path===p.path);
  return p.kind==='edit' && (item?.excerpt||item?.summary);
}

class HistoryPanel extends ItemView {
  constructor(leaf,plugin) {
    super(leaf);
    this.plugin=plugin;
    this.request=0;
    this.rows=new Map();
    this.pending=new Set();
    this.reading=0;
  }
  getViewType() {return historyType;}
  getDisplayText() {return '时光机';}
  getIcon() {return 'history';}

  async onOpen() {
    this.plugin.historyPanel=this;
    const root=this.contentEl;
    root.empty();
    root.addClass('penn-history-pane');
    const head=root.createDiv({cls:'penn-history-head'});
    head.createEl('strong',{text:'时光机'});
    this.date=head.createSpan();
    this.list=root.createDiv({cls:'penn-history-list',attr:{'aria-label':'按时间倒序排列的文件变化'}});
    this.list.onscroll=()=>this.updateDay();
    const Observer=root.ownerDocument.defaultView.IntersectionObserver;
    if(Observer)this.observer=new Observer(records=>{
      for(const {target,isIntersecting} of records) {
        const row=this.rows.get(key(target.dataset));
        if(row?.button!==target || row.started)continue;
        if(isIntersecting)this.pending.add(row);
        else this.pending.delete(row);
      }
      this.fill();
    },{root:this.list,rootMargin:'160px 0px'});
    // The read-only tab may outlive a closed or deferred sidebar.
    this.plugin.machine?.refreshSelection();
    void this.reload();
  }

  async reload() {
    const token=++this.request;
    try {
      const points=this.plugin.recorder?await this.plugin.points():[];
      if(token!==this.request)return;
      if(!points.length) {
        this.clear();
        this.list.createDiv({cls:'penn-history-placeholder',text:this.plugin.recorder?
          '正在准备第一份快照…':'在「设置 → Penn · 主笔」中启用全库时光机，即可从此刻开始留稿。'});
        return;
      }
      // Snapshots are immutable. Prepend new rows in place so reloads
      // preserve focus, scroll anchoring and in-flight previews.
      if(!this.rows.size)this.list.empty();
      const rows=new Map(),dates=new Map(points.map(p=>[p.id,p.at]));
      let cursor=this.list.firstElementChild;
      for(let i=points.length-1;i>=0;i--) {
        const p=points[i],k=key(p);
        const row=this.rows.get(k)??this.createRow(p);
        rows.set(k,row);
        if(!row.point || row.point.title!==p.title || row.point.summary!==p.summary) {
          row.point=p;
          row.caption=caption(p,dates);
          this.render(row);
        }
        if(cursor!==row.button)this.list.insertBefore(row.button,cursor);
        else cursor=cursor.nextElementSibling;
      }
      for(const [k,row] of this.rows)if(!rows.has(k)) {
        this.observer?.unobserve(row.button);
        this.pending.delete(row);
        row.button.remove();
      }
      this.rows=rows;
      this.mark();
      this.fill();
    } catch(error) {
      if(token!==this.request)return;
      this.clear();
      this.list.createDiv({cls:'penn-history-placeholder',text:'无法读取历史。'+error.message});
    }
  }

  createRow(p) {
    const button=this.list.ownerDocument.createElement('button');
    button.className='penn-history-stamp';
    button.type='button';
    button.dataset.id=p.id;
    button.dataset.path=p.path;
    button.createEl('time',{text:clock(p.at),attr:{datetime:p.at}});
    button.createEl('strong',{text:fileName(p)});
    const count=button.createSpan({cls:'penn-history-count'});
    const summary=button.createSpan({cls:'penn-history-summary'});
    button.onclick=()=>this.plugin.timeMachine(p.id,p.path);
    button.onkeydown=event=>this.navigate(event);
    const row={button,count,summary};
    if(p.path && p.kind!=='folder') {
      if(this.observer)this.observer.observe(button);
      else this.pending.add(row);
    }
    return row;
  }

  render(row) {
    const {point:p,button,summary}=row;
    const desc=p.ai && row.caption?row.caption:row.excerpt||row.caption;
    summary.empty();
    if(p.ai)summary.createEl('b',{text:aiLabel(p)});
    if(desc)summary.append(desc);
    const stamp=new Date(p.at).toLocaleString('zh-CN',{hour12:false});
    button.title=[stamp,p.path,summary.textContent,p.ai && p.summary!==desc && p.summary]
      .filter(Boolean).join('\n');
  }

  // A large import may have many rows with the same snapshot id. Never
  // diff the entire list eagerly or queue off-screen rows while scrolling.
  fill() {
    while(this.pending.size && this.reading<3) {
      const row=this.pending.values().next().value;
      this.pending.delete(row);
      this.observer?.unobserve(row.button);
      row.started=true;
      this.reading++;
      this.populate(row).finally(()=>{this.reading--;this.fill();});
    }
  }

  async populate(row) {
    const p=row.point;
    const preview=!p.restoredFrom && (p.ai?!row.caption:p.kind==='edit'||p.authors);
    const [count,changes]=await Promise.allSettled([
      this.plugin.spotCount(p),preview?this.plugin.changes(p.id):null
    ]);
    if(this.rows.get(key(p))!==row)return;
    if(count.value>1)row.count.setText(count.value+' 处');
    if(changes.value) {
      row.excerpt=excerpt(p,changes.value);
      this.render(row);
    }
  }

  navigate(event) {
    if(event.altKey||event.ctrlKey||event.metaKey||event.isComposing)return;
    const button=event.currentTarget;
    const next={ArrowUp:button.previousElementSibling,ArrowDown:button.nextElementSibling,
      Home:this.list.firstElementChild,End:this.list.lastElementChild};
    if(!Object.hasOwn(next,event.key))return;
    event.preventDefault();
    event.stopPropagation();
    const target=next[event.key];
    if(!target || target===button)return;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest'});
    target.click();
  }

  select(id,path='') {
    this.selected=id==null?null:key({id,path});
    if(this.list)this.mark();
  }

  mark() {
    const current=this.rows.get(this.selected)?.button;
    if(current!==this.current) {
      this.current?.removeAttribute('aria-current');
      this.current=current;
      current?.setAttribute('aria-current','true');
      current?.scrollIntoView({block:'nearest'});
    }
    this.updateDay();
  }

  // Keep a single date in the header, even when scrolling across midnight.
  updateDay() {
    const {children,scrollTop,clientHeight}=this.list;
    if(!this.rows.size)return;
    let row=this.current;
    if(!row || row.offsetTop+20<scrollTop || row.offsetTop>scrollTop+clientHeight) {
      let i=0,j=children.length-1;
      while(i<j) {
        const mid=(i+j)>>1;
        if(children[mid].offsetTop+20<scrollTop)i=mid+1;
        else j=mid;
      }
      row=children[i];
    }
    const date=day(this.rows.get(key(row.dataset)).point.at);
    if(this.date.textContent!==date)this.date.setText(date);
  }

  clear() {
    this.observer?.disconnect();
    this.pending.clear();
    this.rows.clear();
    this.current=null;
    this.date.empty();
    this.list.empty();
  }
  async onClose() {
    ++this.request;
    this.clear();
    if(this.plugin.historyPanel===this)this.plugin.historyPanel=null;
  }
}

module.exports={HistoryPanel,historyType};
