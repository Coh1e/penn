'use strict';

const kinds={remove:'移出现稿',add:'找回',edit:'改写',discussion:'仅讨论'};

// The document compares consecutive drafts. The footer always describes
// the separate, directional comparison from the live vault to this point.
class RestoreFooter {
  constructor(frame,{setIcon,onExit,onRestore,onRetry}) {
    this.setIcon=setIcon;
    const root=this.root=frame.createEl('footer',{cls:'hr-footer'});
    const button=(parent,cls,text,click)=>{
      const b=parent.createEl('button',{cls,text,attr:{type:'button'}});
      b.onclick=click;
      return b;
    };
    this.alert=root.createDiv({cls:'hr-alert',attr:{role:'alert'}});
    this.impact=button(root,'hr-impact','',()=>this.toggle());
    this.label=this.impact.createSpan({attr:{'aria-live':'polite'}});
    this.caret=this.impact.createSpan({attr:{'aria-hidden':'true'}});
    setIcon(this.caret,'chevron-up');
    this.retry=button(root,'hr-retry','重新加载',onRetry);
    const actions=root.createDiv({cls:'hr-actions'});
    this.exit=button(actions,'hr-exit','退出时光机',onExit);
    this.restore=button(actions,'hr-continue mod-cta','从此刻继续写',onRestore);
    this.outside=e=>{
      if(!this.impact.contains(e.target)&&!this.popup?.contains(e.target))this.dismissPopup();
    };
    this.loading();
  }

  state(text,warning='',enabled=false) {
    this.dismissPopup();
    this.alert.hidden=!warning;
    this.alert.setText(warning);
    this.impact.hidden=!text;
    this.label.setText(text);
    this.impact.setAttribute('aria-expanded','false');
    this.caret.hidden=!enabled;
    this.impact.disabled=this.restore.disabled=!enabled;
    this.restore.title=enabled?'恢复整个库，保留后续历史':text;
    this.restore.setText('从此刻继续写');
    this.retry.hidden=true;
    this.exit.disabled=false;
  }

  loading() {this.state('正在计算全库变化…');}
  error(message) {
    this.state('',message);
    this.retry.hidden=false;
  }
  busy() {
    this.state('正在恢复全库…');
    this.exit.disabled=true;
    this.restore.setText('正在恢复…');
  }
  ready({items,folders,totals},warning='') {
    this.delta={items,folders,totals};
    const counts=[];
    if(items.length)counts.push(items.length+' 个文件');
    if(folders.length)counts.push(folders.length+' 个目录');
    this.state(counts.length?'恢复全库将影响 '+counts.join('、'):'全库与此刻一致，无需恢复',
      warning,counts.length>0);
  }

  // Only build the full list on demand. Changing points should not create
  // hundreds of DOM nodes for every intermediate stop on the timeline.
  toggle() {
    if(this.dismissPopup()||this.impact.disabled)return;
    const {items,folders,totals}=this.delta;
    const popup=this.popup=this.root.createDiv({cls:'hr-popover',attr:{
      tabindex:'0',role:'region','aria-label':'从现稿恢复全库的影响范围'
    }});
    this.impact.after(popup);
    this.impact.setAttribute('aria-expanded','true');
    const head=popup.createDiv({cls:'hr-head'});
    head.createEl('strong',{text:'恢复范围'});
    head.createSpan({text:'后续历史保留'});
    const list=popup.createDiv({cls:'hr-list',attr:{role:'list'}});
    const append=(item,folder)=>{
      const row=list.createDiv({cls:folder?'hr-folder':'hr-file',attr:{
        'data-path':item.path,'data-kind':item.kind,role:'listitem',title:item.path
      }});
      this.setIcon(row.createSpan({cls:'hr-icon',attr:{'aria-hidden':'true'}}),
        folder?'folder':item.kind==='discussion'?'message-square':'file-text');
      const name=row.createDiv({cls:'hr-name'});
      const i=item.path.lastIndexOf('/');
      name.createDiv({text:item.path.slice(i+1)});
      if(i>0)name.createEl('small',{text:item.path.slice(0,i)});
      const label=kinds[item.kind]+(item.kind!=='discussion'&&item.threads?'及讨论':'');
      row.createSpan({cls:'hr-kind',text:label});
    };
    for(const kind of Object.keys(kinds)) {
      if(!totals[kind])continue;
      for(const item of items)if(item.kind===kind)append(item,false);
    }
    for(const folder of folders)append(folder,true);
    const doc=this.root.ownerDocument;
    doc.addEventListener('pointerdown',this.outside,true);
    doc.addEventListener('focusin',this.outside,true);
    popup.onkeydown=e=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.dismissPopup();}
    };
    popup.focus({preventScroll:true});
  }

  dismissPopup() {
    if(!this.popup)return false;
    const doc=this.root.ownerDocument;
    doc.removeEventListener('pointerdown',this.outside,true);
    doc.removeEventListener('focusin',this.outside,true);
    const focused=this.popup.contains(doc.activeElement);
    this.popup.remove();
    this.popup=null;
    this.impact.setAttribute('aria-expanded','false');
    if(focused)this.impact.focus({preventScroll:true});
    return true;
  }
  close() {
    this.dismissPopup();
    this.root.remove();
  }
}

module.exports={RestoreFooter};
