'use strict';

// Only the selected pair of snapshots contributes rows. The optional session
// supplies a title and a reading of the changes, never the evidence itself.
const labels={add:'新增',edit:'改写',remove:'移出',discussion:'讨论更新',
  comment:'批注',reply:'答复',question:'追问',candidate:'候选',answer:'回答'};
const basename=path=>path.split('/').pop().replace(/\.md$/i,'');
const clean=value=>typeof value==='string'?value.trim():'';
const ordinal=n=>'第 '+Number(n)+' 稿';

function roleOf(path) {
  if(!/\.md$/i.test(path))return '附件';
  if(/(^|\/)正文\//.test(path))return '正文';
  if(/(^|\/)(资料|创作资料|研究资料|人物|场景|世界观|手记|笔记)\//.test(path) ||
      /^(手记|资料|笔记)([ ·\-]|$)/.test(basename(path)))return '资料';
  return '';
}

function fromLabel(session) {
  const id=Number(session.from);
  if(!id)return '记录开始';
  const label=({session:'上轮结束',restore:'恢复后',initial:'首次留稿'})[session.baseKind];
  return (label||'本轮起点')+' #'+id;
}

function titleFor(delta,entry,round) {
  if(round)return clean(round.title)||'本轮作品变化';
  if(delta.baseline)return '最初的全库留稿';
  if(entry.restoredFrom)return '从'+ordinal(entry.restoredFrom)+'继续创作';
  const {items,messages=[]}=delta;
  if(items.length===1){
    const item=items[0],name='《'+basename(item.path)+'》';
    if(item.kind==='discussion'){
      const kind=messages.length===1?labels[messages[0].kind]:'';
      return name+(kind?'新增一条'+kind:'的讨论有变化');
    }
    if(['采纳','撤销采纳','重做采纳'].includes(entry.reason))return name+' · '+entry.reason;
    if(item.kind==='add')return '新增'+name;
    if(item.kind==='remove')return name+'已移出';
    return name+'有了新改动';
  }
  return entry.reason&&entry.reason!=='打开库'?entry.reason+' · 作品变化':'本稿的变化';
}

function totalsLine(delta) {
  if(delta.baseline)return '保存了 '+delta.total+' 份文件和当时的讨论，后续留稿将从这里开始比较。';
  const t=delta.totals,summary=[];
  for(const kind of ['add','edit','remove'])if(t[kind])summary.push(labels[kind]+' '+t[kind]+' 份文件');
  if(!summary.length)summary.push('文件内容未变');
  if(delta.folders.length)summary.push(delta.folders.length+' 个目录变化');
  if(t.threads)summary.push(t.threads+' 条讨论变化');
  if(t.moved)summary.push(t.moved+' 条批注随正文移动');
  return summary.join(' · ');
}

function fileRow(item) {
  const category=roleOf(item.path);
  const removal=item.kind==='remove'||item.editMode==='delete';
  const insert=item.editMode==='insert';
  const format=item.editMode==='format';
  const change=({insert:'增补',delete:'删减',format:item.summary,replace:'改写'})[item.editMode]||labels[item.kind];
  return {
    path:item.path,kind:item.kind,
    icon:item.kind==='discussion'?'message-square':category==='资料'?'notebook-pen':
      category==='正文'?'book-open':category==='附件'?'paperclip':'file-text',
    extra:[category,change].filter(Boolean).join(' · '),
    prior:removal?item.prior||item.excerpt:insert||format?'':item.prior,
    context:insert?item.context||(item.prior!==item.excerpt?item.prior:''):'',
    text:removal?'':item.excerpt,highlight:!format&&category!=='资料'&&item.kind!=='discussion',
  };
}

function messageRow(m) {
  const extra=m.kind==='candidate'?(m.adopted?'已采纳':'未采纳'):
    m.kind==='question'?(m.answered?'已答复':'待你回答'):'';
  return {path:m.path,thread:m.thread,kind:m.kind,icon:'message-square',
    badge:labels[m.kind]||'消息',extra,text:m.body};
}

// Files and discussions are separate dimensions. In particular, a candidate
// and the edited passage it inspired can legitimately occur on the same path.
function sectionsFor(delta,restored) {
  const groups=[],author=[],other=[],during=[],discussions=[];
  const messages=restored?[]:delta.messages||[];
  const paths=new Set(messages.map(m=>m.path));
  for(const item of delta.items){
    if(item.kind==='discussion'){
      if(!paths.has(item.path))discussions.push(fileRow(item));
      continue;
    }
    const group=restored?other:item.source==='author'?author:item.source==='concurrent'?during:other;
    group.push(fileRow(item));
  }
  const files=(heading,rows,icon)=>{
    if(rows.length)groups.push({heading,icon,rows,note:rows.length+' 份文件'});
  };
  files('你的修改',author,'pen-line');
  files(restored?'恢复的文件':'文件变化',other,'files');
  files('处理期间的文件变化',during,'file-clock');
  const ai=messages.filter(m=>m.role==='ai');
  for(const prior of [false,true]){
    const records=ai.filter(m=>(m.source==='prior')===prior);
    if(!records.length)continue;
    const accepted=records.filter(m=>m.kind==='candidate'&&m.adopted).length;
    groups.push({heading:prior?'本次处理前的 AI 回应':'AI 的回应',icon:'sparkles',
      rows:records.map(messageRow),note:accepted?accepted+' 条候选已采纳':'未写入正文'});
  }
  const replies=messages.filter(m=>m.role==='author');
  if(replies.length)groups.push({heading:'你的批注与答复',icon:'message-square',rows:replies.map(messageRow)});
  if(discussions.length)groups.push({heading:restored?'恢复的讨论':'讨论变化',icon:'messages-square',rows:discussions});
  if(delta.folders.length)groups.push({heading:'目录变化',icon:'folder',rows:delta.folders.map(f=>({
    path:f.path,kind:f.kind,folder:true,icon:'folder',extra:labels[f.kind]}))});
  return groups;
}

// Only excerpts go into the overview. The original file and unabridged
// messages are always read from the chosen snapshot on navigation.
function snippet(body) {
  const sample=clean(body).slice(0,360).replace(/\s+/g,' ');
  const characters=Array.from(sample);
  return characters.length<=112?sample:characters.slice(0,111).join('')+'…';
}

function renderOverview(el,delta,openFile,context={}) {
  const {entry=delta,session,whole,showRound}=context;
  const setIcon=context.setIcon||require('obsidian').setIcon;
  const icon=(parent,name)=>setIcon(parent.createSpan({cls:'ho-icon',attr:{'aria-hidden':'true'}}),name);
  const {id,base,totals}=delta;
  // Selecting the raw endpoint of a round must not activate the round itself.
  const round=whole&&session?.to===id?session:null;
  const root=el.createDiv({cls:'ho-view'});
  root.dataset.snapshot=id;
  root.dataset.changed=String(totals.add+totals.edit+totals.remove);
  root.dataset.base=round?round.from:base;
  root.dataset.scope=round?'round':'point';
  const header=root.createDiv({cls:'ho-meta'});
  if(!delta.baseline){
    header.createEl('strong',{text:round?fromLabel(round):ordinal(base)});
    icon(header,'arrow-right');
  }
  header.createEl('strong',{text:round?'本轮结束 #'+Number(id):ordinal(id)});
  const time=new Date(entry.at);
  if(Number.isFinite(time.getTime())){
    const pad=value=>String(value).padStart(2,'0');
    header.createEl('time',{text:(time.getMonth()+1)+' 月 '+time.getDate()+' 日　'+
      pad(time.getHours())+':'+pad(time.getMinutes()),attr:{datetime:entry.at,title:time.toLocaleString()}});
  }
  root.createEl('h2',{cls:'ho-title',text:titleFor(delta,entry,round)});
  const summary=clean(round?.summary);
  const oneFileNote=!whole&&session&&showRound&&delta.items.length===1&&!delta.folders.length;
  if(!oneFileNote)root.createEl('p',{cls:'ho-lead'+(summary?' ho-ai':''),text:summary||totalsLine(delta)});

  const groups=sectionsFor(delta,!!entry.restoredFrom);
  const paths=new Map();
  for(const {rows} of groups)for(const row of rows){
    const name=basename(row.path);
    if(!paths.has(name))paths.set(name,row.path);
    else if(paths.get(name)!==row.path)paths.set(name,null);
  }
  function eventRow(parent,row){
    const {kind,path,thread,folder}=row;
    const b=parent.createEl(folder?'div':'button',{cls:'ho-event ho-'+kind+(folder?'':' ho-change')});
    b.dataset.path=path;
    if(!folder) {
      b.type='button';
      if(thread)b.dataset.thread=thread;
      b.title=path;
      b.onclick=()=>openFile(path,thread);
    }
    icon(b,row.icon);
    const body=b.createSpan({cls:'ho-copy'});
    const line=body.createSpan({cls:'ho-line'});
    if(row.badge)line.createSpan({cls:'ho-kind',text:row.badge});
    const name=basename(path);
    line.createSpan({cls:'ho-name',text:folder||!paths.get(name)?path:name});
    if(row.extra)line.createSpan({cls:'ho-tag',text:row.extra});
    const prior=snippet(row.prior),next=snippet(row.text);
    if(prior||next){
      const quote=body.createSpan({cls:'ho-excerpt'});
      if(row.context)quote.createSpan({text:snippet(row.context)+'　'});
      if(prior&&prior!==next)quote.createEl('del',{text:prior});
      if(next)quote.createSpan({cls:row.highlight&&prior!==next?'ho-mark':'',text:next});
    }
    if(!folder)icon(b,'chevron-right');
  }
  for(const group of groups){
    const section=root.createEl('section',{cls:'ho-section ho-'+group.icon});
    const heading=section.createEl('h3',{cls:'ho-cap'});
    icon(heading,group.icon);
    heading.createSpan({text:group.heading});
    if(group.note)heading.createSpan({cls:'ho-tag',text:group.note});
    const list=section.createDiv({cls:'ho-events'});
    // Bound DOM creation while scrubbing. Each click exposes another page of
    // complete paths without pre-rendering an entire import or recovery.
    let cursor=0;
    const firstPage=group.rows.length>5?3:group.rows.length;
    const more=section.createEl('button',{cls:'ho-more',attr:{type:'button'}});
    const append=count=>{
      const stop=Math.min(cursor+count,group.rows.length);
      while(cursor<stop)eventRow(list,group.rows[cursor++]);
      const left=group.rows.length-cursor;
      if(left)more.setText('再看 '+Math.min(left,30)+' 项 · 还有 '+left+' 项');
      else more.remove();
    };
    more.onclick=()=>append(30);
    append(firstPage);
  }
  if(!whole&&session&&showRound){
    const note=root.createDiv({cls:'ho-note'});
    if(oneFileNote){
      const item=delta.items[0];
      const message=item.kind==='discussion'?'这一稿只更新了讨论，文件内容未变。':
        '这一稿只'+({add:'新增',edit:'修改',remove:'移出'})[item.kind]+'了《'+basename(item.path)+'》。';
      note.createSpan({text:message});
    }
    const back=note.createEl('button',{cls:'ho-round',attr:{type:'button'}});
    icon(back,'layers');
    back.createSpan({text:'看这一轮的全部变化'});
    back.onclick=showRound;
  }
}

module.exports={renderOverview};
