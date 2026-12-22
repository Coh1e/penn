'use strict';

// Align unchanged paragraphs first. Only run the more expensive Chinese word
// comparison between matching lines, never over an entire book by default.
function anchors(before, after) {
  const lines = new Map();
  for (const m of before.matchAll(/^.+$/gm))
    lines.set(m[0], lines.has(m[0]) ? -1 : m.index);
  const tails = [];
  for (const m of after.matchAll(/^.+$/gm)) {
    const old = lines.get(m[0]);
    if (old == null || old < 0) continue;
    // Longest increasing subsequence of unambiguous matches in the old text.
    let l = 0, r = tails.length;
    while (l < r) {
      const mid = (l + r) >>> 1;
      if (tails[mid].old < old) l = mid+1;
      else r = mid;
    }
    tails[l] = {old, current:m.index, length:m[0].length, prev:tails[l-1]};
  }
  const found = [];
  for (let p=tails.at(-1); p; p=p.prev) found.push(p);
  return found.reverse();
}

// When two Chinese phrases share a very short ending such as “了两下。”,
// keeping the ending in each version makes the pair readable as sentences.
// Never extend through a separate change or across a paragraph break.
function phraseDiff(a,b,wordDiff) {
  const parts=wordDiff(a,b);
  if(parts.length<2 || a.includes('\n') || b.includes('\n'))return parts;
  const first=parts[0].kind==='same'?1:0;
  const end=parts.at(-1).kind==='same'?parts.length-1:parts.length;
  const head=first?parts[0].text:'';
  let tail=end<parts.length?parts[end].text:'';
  if(parts.slice(first,end).some(p=>p.kind==='same' && p.text.length>1))return parts;
  const x=a.length-head.length-tail.length,y=b.length-head.length-tail.length;
  if(!x || !y)return parts;
  const point=tail.search(/[。？！]/);
  if(point>=0 && point<5 && x+y>=4)tail=tail.slice(point+1);
  return [{kind:'same',text:head},{kind:'del',text:a.slice(head.length,a.length-tail.length)},
    {kind:'ins',text:b.slice(head.length,b.length-tail.length)},{kind:'same',text:tail}];
}

// All positions refer to the selected version. A deletion occupies no space
// in this coordinate system, including when the old text spans several lines.
function differences(before, text, wordDiff) {
  if (before == null || before === text) return [];
  const changes = [];
  let old = 0, pos = 0;
  function pair(a,b,at) {
    let pos=at;
    if (a !== b) {
      // A single long paragraph (or many identical lines) may have no anchors.
      // Crop matching edges before enforcing the quadratic work limit.
      if (a.length * b.length > 1_000_000) {
        const n = Math.min(a.length,b.length);
        let head = 0, tail = 0;
        while (head<n && a[head]===b[head]) head++;
        while (tail<n-head && a[a.length-tail-1]===b[b.length-tail-1]) tail++;
        if (head && /[\uD800-\uDBFF]/.test(a[head-1])) head--;
        if (tail && /[\uDC00-\uDFFF]/.test(a[a.length-tail])) tail--;
        a = a.slice(head,a.length-tail);
        b = b.slice(head,b.length-tail);
        pos += head;
      }
      const parts = a && b && a.length * b.length <= 1_000_000
        ? phraseDiff(a,b,wordDiff)
        : [{kind:'del',text:a},{kind:'ins',text:b}];
      for (const part of parts) {
        if (!part.text) continue;
        const from = pos;
        if (part.kind !== 'del') pos += part.text.length;
        if (part.kind !== 'same') changes.push({kind:part.kind, from, to:pos, value:part.text});
      }
    }
  }
  const matches = anchors(before,text);
  matches.push({old:before.length,current:text.length,length:0});
  for (const match of matches) {
    const a = before.slice(old,match.old);
    const b = text.slice(pos,match.current);
    if (a!==b) {
      const left=a.split('\n'), right=b.split('\n');
      // Avoid merging substitutions across two adjacent paragraphs, or
      // matching a deleted sentence's final stop with the preceding one.
      if(left.length===right.length) {
        for(let i=0;i<right.length;i++) {
          pair(left[i],right[i],pos);
          pos+=right[i].length+1;
        }
      } else pair(a,b,pos);
    }
    old = match.old + match.length;
    pos = match.current + match.length;
  }
  return changes;
}

function add(parent, tag, cls, text) {
  const el = parent.ownerDocument.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  parent.appendChild(el);
  return el;
}

function control(el, role, label, act) {
  el.setAttribute('role',role);
  el.setAttribute('aria-label',label);
  el.tabIndex = 0;
  el.addEventListener('click', act);
  el.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    act();
  });
}

function mark(parent, thread, active, toggle, point=false) {
  const label = thread.adopted ? '已采纳' : '批注';
  const el = add(parent,'span','htm-mark' + (point ? ' htm-point' : '') +
    (thread.adopted ? ' htm-accepted' : '') + (active ? ' is-current' : ''));
  el.dataset.id = thread.id;
  el.title = label + ' · ' + thread.messages[0].body.slice(0,90);
  el.setAttribute('aria-expanded',String(active));
  control(el,'button',el.title,()=>toggle(thread.id));
  return el;
}

const labels = {comment:'批注', reply:'回复', candidate:'候选', question:'追问', answer:'回答'};
const lastAction = t=>t?.actions?.findLast(a=>a.kind!=='move');

// Use message identities, never array length. Restoring a snapshot can remove
// a response or exchange it for a different response of the same kind.
function discussions(threads,previous,changedText) {
  const earlier=new Map(previous?.map(t=>[t.id,t]));
  const list=[];
  for(const thread of threads) {
    const old=earlier.get(thread.id);
    earlier.delete(thread.id);
    const item={thread};
    list.push(item);
    if(!previous || thread===old)continue;

    const prior=new Map(old?.messages.map(m=>[m.id,m]));
    const added=[];
    for(const m of thread.messages)if(!prior.delete(m.id))added.push(m);
    const removed=[...prior.values()];
    let note;
    if(old) {
      const action=lastAction(thread), before=lastAction(old);
      const adoption=thread.adopted?.candidate!==old.adopted?.candidate;
      if(thread.position===null && old.position!==null)note='位置待确认';
      else if(old.position===null && thread.position!==null)note='已重新定位';
      else if(!changedText && adoption)note=thread.adopted?'已采纳':'已撤销采纳';
      else if(JSON.stringify(thread.trials)!==JSON.stringify(old.trials))note='试改稿有变化';
      else if(action?.kind==='reanchor' && action.id!==before?.id)note='已重新定位';
    }
    // Accept/undo/redo already have a stop in the manuscript. An anchor
    // following unchanged text is also not a new message.
    if(added.length || removed.length || note)item.delta={added,removed,note};
  }
  for(const thread of earlier.values())list.push({thread,gone:true,
    delta:{added:[],removed:thread.messages}});
  return list;
}

function discussion(parent,item,expanded,toggle) {
  const {thread:t,delta,gone}=item;
  const card=add(parent,'section','htm-card'+(t.adopted && !gone?' htm-accepted':''));
  card.dataset.id=t.id;
  if(expanded || delta?.note) {
    const head=add(card,'div','htm-head');
    const status=t.adopted?'已采纳 · ':lastAction(t)?.kind==='undo'?'已撤销采纳 · ':'';
    add(head,'span','',delta?.note || status+'当时的讨论');
    if(expanded)control(add(head,'span','htm-fold',delta?'只看变化':'收起'),
      'button',delta?'只看变化':'收起讨论',()=>toggle(t.id));
  }
  const show=(entry,removed)=>{
    const el=add(card,'div','htm-message');
    el.dataset.kind=entry.kind;
    const meta=add(el,'div','htm-meta');
    const role=entry.role==='author'?'我':'AI';
    add(meta,'b','',role+' · '+(labels[entry.kind]??entry.kind));
    let state;
    if(removed)state='此刻已移除';
    else if(entry.kind==='candidate')state=t.adopted?.candidate===entry.id?'已采纳':'未采纳';
    else if(entry.kind==='question')state=t.messages.slice(t.messages.indexOf(entry)+1)
      .some(m=>m.role==='author')?'已答复':'待你回答';
    if(state)add(meta,'span','htm-status',state);
    add(el,removed?'del':'div','htm-body',entry.body);
    if(!expanded || removed)return;
    if(entry.basis?.length) {
      const refs=add(el,'details','htm-refs');
      add(refs,'summary','', '参考原文 · '+entry.basis.length);
      for(const b of entry.basis) {
        add(refs,'div','htm-ref-name',b.path);
        add(refs,'div','htm-ref-text',b.quote || '光标处');
      }
    }
    if(entry.decisions?.length) {
      const refs=add(el,'details','htm-refs');
      add(refs,'summary','', '当时的作者决定 · '+entry.decisions.length);
      for(const d of entry.decisions) {
        add(refs,'div','htm-ref-name',d.path+' · '+d.reason);
        add(refs,'div','htm-ref-text',d.quote);
      }
    }
    if(t.trials?.[entry.id]) {
      add(el,'div','htm-meta','试改稿');
      add(el,'div','htm-trial',t.trials[entry.id]);
    }
  };
  for(const m of delta?.removed??[])show(m,true);
  for(const m of expanded?t.messages:delta.added)show(m,false);
  if(expanded && t.adopted) {
    add(card,'div','htm-meta','采纳结果');
    add(card,'div','htm-adopted',t.adopted.body);
  } else if(!expanded && delta.note==='试改稿有变化') {
    const body=t.trials?.[lastAction(t)?.candidate];
    if(body)add(card,'div','htm-trial',body);
  }
  return card;
}

// One plan supplies both the lazy sidebar count and the reader's navigation.
// The line numbers always address the selected file, never its predecessor.
function plan({text,compare,wordDiff,threads=[],priorThreads}) {
  const rows=text.split('\n');
  const starts=[],events=[],omitted=new Map(),touched=new Set();
  let offset=0,deleted=0;
  for(const line of rows) {
    starts.push(offset);
    offset+=line.length+1;
  }
  function lineAt(p) {
    let l=0,r=starts.length;
    while(l+1<r) {
      const mid=(l+r)>>>1;
      if(starts[mid]<=p)l=mid;
      else r=mid;
    }
    return l;
  }
  function range({kind,from,to,value}) {
    const first=lineAt(from),last=lineAt(Math.max(from,to-1));
    const body=kind==='ins'||kind==='del';
    function record(i,a,b) {
      (events[i]??=[]).push({kind,from:a,to:b,value});
      if(body)touched.add(i);
    }
    if(kind==='del' && value.includes('\n') && value.trim()) {
      const at=from-starts[first];
      const before=at===0 && (value.endsWith('\n') || !rows[first]);
      const after=at===rows[first].length && value.startsWith('\n');
      if(before || after) {
        const index=before?first:first+1;
        const parts=value.split('\n').filter(v=>v.trim());
        omitted.set(index,[...omitted.get(index)??[],...parts]);
        deleted+=parts.length;
        return;
      }
    }
    let visible=false;
    for(let i=first;i<=last;i++) {
      const a=Math.max(0,from-starts[i]);
      const b=Math.min(rows[i].length,to-starts[i]);
      // An appended "\n\n新段" has one stop, not three.
      if(a===b && from!==to)continue;
      record(i,a,b);
      visible=true;
    }
    if(!visible)record(first,from-starts[first],from-starts[first]);
    return last;
  }
  for(const change of differences(compare,text,wordDiff))range(change);
  const items=discussions(threads,priorThreads,touched.size>0||deleted>0);
  const count=deleted+touched.size+items.filter(d=>d.delta).length;
  return {rows,starts,events,omitted,touched,items,range,count};
}

function countSpots(options) {
  return plan(options).count;
}

function removal(parent,value) {
  const el=add(parent,'del','htm-del',value.trim()?value:value.replaceAll('\n','↵').replaceAll(' ','·'));
  el.setAttribute('aria-label','删去 '+value);
  return el;
}

// Read exclusively from the supplied snapshot. No Markdown renderer, live
// metadata cache, embedded HTML, or file lookups can introduce newer text.
function renderReader(container,options) {
  const {text,title,locate,activeId,onToggle,onLink}=options;
  const {rows,starts,events,omitted,touched,items,range}=plan(options);
  container.classList.add('htm-reader');
  const spots=[],detached=[],cards=[];
  const expanded=item=>!item.gone && item.thread.id===activeId;
  function showCard(item) {
    if(!expanded(item) && !item.delta)return;
    const card=discussion(container,item,expanded(item),onToggle);
    if(item.delta)spots.push(card);
  }
  for(const item of items) {
    const pos=locate(item.thread,text);
    if(!pos) { detached.push(item); continue; }
    const end=range({...pos,kind:'mark',value:item});
    if(expanded(item) || item.delta)(cards[end]??=[]).push({item,from:pos.from});
  }
  if(onLink) {
    for(const m of text.matchAll(/\[\[([^\]\n|]+)(?:\|[^\]\n]*)?\]\]/g))
      range({kind:'link',from:m.index,to:m.index+m[0].length,value:m[1]});
  }

  function threadMark(parent,item,point) {
    if(item.gone)return add(parent,'span','htm-past'+(point?' htm-point':''));
    return mark(parent,item.thread,expanded(item),onToggle,point);
  }
  function decorate(line,raw,items) {
    const cuts=[...new Set([0,raw.length,...items.flatMap(e=>[e.from,e.to])])].sort((a,b)=>a-b);
    let last,wrapper;
    const seen=new Set();
    for(let j=0;j<cuts.length;j++) {
      const start=cuts[j],stop=cuts[j+1];
      for(const e of items) {
        if(e.from!==start || e.to!==start)continue;
        last=null;
        if(e.kind==='mark')threadMark(line,e.value,true);
        if(e.kind==='del')removal(line,e.value);
        if(e.kind==='ins')add(line,'ins','htm-ins htm-break').title='新增换行';
      }
      if(stop==null)break;
      const here=items.filter(e=>e.from<=start && e.to>=stop);
      const marks=here.filter(e=>e.kind==='mark');
      const main=marks.find(e=>expanded(e.value)) || marks[0] || here.find(e=>e.kind==='link');
      // Overlapping threads stay reachable without duplicating selected text.
      for(const m of marks) {
        if(m!==main && !seen.has(m)) {
          threadMark(line,m.value,true);
          last=null;
        }
        seen.add(m);
      }
      if(main!==last) {
        if(main?.kind==='mark')wrapper=threadMark(line,main.value,false);
        else if(main?.kind==='link') {
          wrapper=add(line,'span','htm-link');
          control(wrapper,'link',main.value,()=>onLink(main.value));
        }
        last=main;
      }
      const part=raw.slice(start,stop),parent=main?wrapper:line;
      const insert=here.find(e=>e.kind==='ins');
      if(here.some(e=>e.kind==='sigil'))add(parent,'span','htm-sigil',part);
      else if(insert) {
        const ins=add(parent,'ins','htm-ins',part);
        if(stop===insert.to && stop<raw.length && /[。？！]$/.test(part) && items.some(e=>
          e.kind==='del' && e.from===insert.from && e.value.length+insert.value.length>14))
          ins.classList.add('htm-sentence');
      }
      else parent.appendChild(line.ownerDocument.createTextNode(part));
    }
  }
  function missing(i) {
    for(const raw of omitted.get(i)??[]) {
      const row=add(container,'div','htm-omitted htm-touched');
      removal(row,raw);
      spots.push(row);
    }
  }
  if(title && !rows.some(r=>/^#\s/.test(r)))add(container,'div','htm-h1 htm-title',title);
  for(let i=0;i<rows.length;i++) {
    missing(i);
    const raw=rows[i];
    const h=/^(#{1,6})[ \t]/.exec(raw);
    const line=add(container,'div','htm-line'+(h?' htm-h'+h[1].length:''));
    line.dataset.line=String(i);
    line.dataset.start=String(starts[i]);
    if(touched.has(i)) {
      line.classList.add('htm-touched');
      spots.push(line);
    }
    if(h)(events[i]??=[]).push({kind:'sigil',from:0,to:h[0].length});
    if(events[i])decorate(line,raw,events[i]);
    else line.textContent=raw;
    for(const {item} of cards[i]?.sort((a,b)=>a.from-b.from)??[])showCard(item);
  }
  missing(rows.length);
  if(detached.length) {
    add(container,'div','htm-meta','位置待确认');
    for(const item of detached) {
      const entry=threadMark(container,item,false);
      entry.classList.add('htm-detached');
      const t=item.thread;
      entry.textContent=(t.anchor.quote || t.messages[0].body).slice(0,80);
      showCard(item);
    }
  }
  return {spots};
}

// Resolve the selection to UTF‑16 offsets in the selected snapshot. Reading
// Range.toString() directly would also count the predecessor's struck text.
function copyPassage(event,root,text) {
  if(text==null || !event.clipboardData || !root)return;
  const reader=root.matches('.htm-reader')?root:root.querySelector('.htm-reader');
  const selection=root.ownerDocument.getSelection();
  if(!reader || !selection?.rangeCount || selection.isCollapsed)return;
  const span=selection.getRangeAt(0);
  if(!span.intersectsNode(reader))return;
  const element=node=>node.nodeType===1?node:node.parentElement;
  if(element(span.commonAncestorContainer)?.closest('.htm-card'))return;
  function length(node) {
    if(node.nodeType===3)return node.length;
    if(node.classList.contains('htm-del'))return 0;
    let n=0;
    for(const child of node.childNodes)n+=length(child);
    return n;
  }
  function limit(node,offset,start) {
    if(!reader.contains(node))return start?0:text.length;
    const line=element(node).closest('.htm-line');
    if(line) {
      let p=0;
      if(node.nodeType===3)p=offset;
      else for(let i=0;i<offset;i++)p+=length(node.childNodes[i]);
      while(node!==line) {
        if(node.nodeType===1 && node.classList.contains('htm-del'))p=0;
        for(let e=node.previousSibling;e;e=e.previousSibling)p+=length(e);
        node=node.parentNode;
      }
      return Number(line.dataset.start)+p;
    }
    // A drag can begin inside an interleaved conversation or end on a
    // supplementary heading. Clamp to the nearest included manuscript line.
    let target=node;
    if(node===reader)target=reader.childNodes[offset-(start?0:1)];
    else while(target.parentNode!==reader)target=target.parentNode;
    while(target && !target.matches('.htm-line'))
      target=start?target.nextSibling:target.previousSibling;
    if(!target)return start?text.length:0;
    return Number(target.dataset.start)+(start?0:length(target));
  }
  const a=limit(span.startContainer,span.startOffset,true);
  const b=limit(span.endContainer,span.endOffset,false);
  event.clipboardData.setData('text/plain',text.slice(a,b));
  event.preventDefault();
}

module.exports = {renderReader,differences,countSpots,copyPassage};
