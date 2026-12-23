'use strict';

// Shared by the desktop plugin and the skill. Only the sidecar is writable.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');

const schema = 1;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const rev = /^[0-9a-f]{64}$/;
const normalize = text => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
const digest = text => createHash('sha256').update(normalize(text), 'utf8').digest('hex');

function check(ok, message) {
  if (!ok) throw new Error(message);
}
function value(body) {
  check(typeof body === 'string' && body.trim().length > 0, '内容不能为空');
  return body;
}
function note(file) {
  check(typeof file === 'string' && /\.md$/i.test(file) &&
    file.split('/').every(s => s && !s.startsWith('.') && !/[\\:\x00-\x1f]/.test(s) && !/[. ]$/.test(s)),
    '需要作品目录内的相对 Markdown 路径');
  return file;
}
function uniqueOffset(text, fragment) {
  if (!fragment) return -1;
  const offset = text.indexOf(fragment);
  return offset >= 0 && text.indexOf(fragment, offset + 1) < 0 ? offset : -1;
}
function anchorOf(text, from, to) {
  check(Number.isInteger(from) && Number.isInteger(to) && from >= 0 && from <= to && to <= text.length, '批注位置无效');
  const start = normalize(text.slice(0, from)).length;
  const end = normalize(text.slice(0, to)).length;
  text = normalize(text);
  // Keep a complete character at each edge of the saved context.
  const before = text.slice(Math.max(0, start - 40), start).replace(/^[\uDC00-\uDFFF]/, '');
  const after = text.slice(end, end + 40).replace(/[\uD800-\uDBFF]$/, '');
  const quote = text.slice(start,end);
  return {from:start, to:end, quote, before, after,
    unique:uniqueOffset(text,before+quote+after) >= 0,
    line:text.slice(0,start).split('\n').length};
}
function locate(thread, text) {
  if (thread.position === null) return null;
  thread = thread.position ?? thread;
  const {from,to,quote,before,after} = thread.anchor;
  const normalized = normalize(text);
  let start = from, end = to;
  if (digest(text) !== thread.version) {
    // If the original context occurred twice, one of the copies might have
    // been deleted. A unique match in the new text alone cannot tell us which.
    if (thread.anchor.unique !== true) return null;
    const pos = uniqueOffset(normalized, before + quote + after);
    if (pos < 0) return null;
    start = pos + before.length;
    end = start + quote.length;
  }
  if (end > normalized.length || normalized.slice(start,end) !== quote ||
      !normalized.startsWith(before + quote + after,start - before.length) ||
      start < before.length) return null;
  if (normalized === text) return {from:start, to:end};
  // Convert normalized indices back for an editor exposing CRLF or a BOM.
  let raw = Number(text.startsWith('\uFEFF')), a;
  for (let i=0; i<=end; i++) {
    if (i === start) a = raw;
    if (i === end) return {from:a, to:raw};
    raw += text.slice(raw,raw+2) === '\r\n' ? 2 : 1;
  }
}

// Walk path components before touching them, including existing sidecar dirs.
async function directory(root, parts, create = false) {
  let dir = root;
  for (const part of parts) {
    dir = path.join(dir, part);
    if (create) {
      try { await fs.mkdir(dir); }
      catch (err) { if (err.code !== 'EEXIST') throw err; }
    }
    const st = await fs.lstat(dir);
    check(st.isDirectory() && !st.isSymbolicLink(), '请使用作品目录内的真实文件夹');
  }
  return dir;
}
async function readText(filename) {
  const st = await fs.lstat(filename);
  check(st.isFile() && !st.isSymbolicLink(), '只读取普通文件');
  return fs.readFile(filename,'utf8');
}

const setupNeeded='请关闭该库后用 penn-setup 检查安装状态。';
async function optionalStat(file) {
  try {return await fs.lstat(file);}
  catch(e) {if(e.code!=='ENOENT')throw e;}
}

// The requested work can be nested below the vault. Check its ancestors
async function assertPennScope(root) {
  for(let dir=path.resolve(root);;dir=path.dirname(dir)) {
    const current=await fs.lstat(dir);
    check(current.isDirectory() && !current.isSymbolicLink(),'请使用真实作品目录。');
    const [lock,data,config]=await Promise.all(
      ['.penn-migration.lock','.penn','.obsidian'].map(p=>optionalStat(path.join(dir,p))));
    check(!lock,'安装尚未完成。'+setupNeeded);
    check(!data || (data.isDirectory() && !data.isSymbolicLink()),'请使用真实的 .penn 目录。');
    if(config) {
      check(config.isDirectory() && !config.isSymbolicLink(),'请使用真实的 .obsidian 目录。');
      const plugins=path.join(dir,'.obsidian','community-plugins.json');
      if(await optionalStat(plugins)) {
        const active=JSON.parse((await readText(plugins)).replace(/^\uFEFF/,''));
        check(Array.isArray(active),'请检查 Obsidian 的插件清单。');
      }
      return;
    }
    if(path.dirname(dir)===dir)return;
  }
}

// A work may live below the vault root. Stop at the first vault boundary.
async function historyDir(root) {
  for(let dir=path.resolve(root);;dir=path.dirname(dir)) {
    try { return await directory(dir,['.penn','history']); }
    catch(e) { if(e.code!=='ENOENT') throw e; }
    if(path.dirname(dir)===dir) return null;
    try { await fs.lstat(path.join(dir,'.obsidian')); return null; }
    catch(e) { if(e.code!=='ENOENT') throw e; }
  }
}
async function writable(dir) {
  for(const name of ['restore.lock','restore.json']) {
    try { await fs.lstat(path.join(dir,name)); }
    catch(e) { if(e.code==='ENOENT') continue; throw e; }
    throw Error('全库恢复尚未结束，请在 Obsidian 中完成恢复后重新读取。');
  }
}
async function revision(dir) {
  try {
    const id=(await readText(path.join(dir,'generation'))).trim();
    check(uuid.test(id),'恢复记录标识无效，请核对时光机。');
    return id;
  } catch(e) { if(e.code==='ENOENT') return '0'; throw e; }
}
async function generation(root) {
  const dir=await historyDir(root);
  if(!dir) return '0';
  await writable(dir);
  return revision(dir);
}
async function withWriter(root,fn) {
  await assertPennScope(root);
  const dir=await historyDir(root);
  if(!dir) return fn('0');
  await writable(dir);
  const writers=await directory(dir,['writers'],true);
  const name=path.join(writers,process.pid+'-'+randomUUID());
  await fs.writeFile(name,'',{flag:'wx'});
  try {
    await writable(dir);
    return await fn(await revision(dir));
  } finally { await fs.unlink(name); }
}

// Writers for the same parent compete for the same pending file. Once we
// own it, check for a completed reply before publishing with one rename.
async function publish(dir, name, record) {
  const temp = path.join(dir, '.' + name + '.pending');
  const final = path.join(dir,name);
  let file;
  try { file = await fs.open(temp,'wx'); }
  catch (err) {
    if (err.code === 'EEXIST') throw new Error('有未完成的写入，请稍后刷新。若持续出现，请关闭两端后按说明备份并检查 ' + path.basename(dir) + '/' + path.basename(temp));
    throw err;
  }
  try {
    try {
      const old = await fs.lstat(final).catch(e => {
        if (e.code !== 'ENOENT') throw e;
      });
      check(!old,'已有新回复，请刷新后再试');
      await file.writeFile(JSON.stringify(record,null,2) + '\n');
      await file.sync();
    } finally { await file.close(); }
    await fs.rename(temp,final);
  } catch (error) {
    await fs.unlink(temp).catch(()=>{});
    throw error;
  }
}
function message(role,kind,body,parent) {
  return {id:randomUUID(), parent, at:new Date().toISOString(), role, kind, body:value(body)};
}
function isPending(thread) {
  const last = thread.messages.at(-1);
  return last.role === 'author' || last.deferCandidate === true;
}

function materials(thread,m) {
  return thread.actions?.findLast(a=>a.kind==='materials' && a.candidate===m.id)?.basis ?? m.basis.slice(1);
}

// basis[0] is the target, checked separately by locate() and the editor.
// A change elsewhere in the reference document does not invalidate the quote.
async function checkBasis(work, thread, candidate, liveText) {
  const warnings = [], documents = new Map();
  if (liveText !== undefined) documents.set(thread.path,normalize(liveText));
  for (const {path:file,quote} of materials(thread,candidate)) {
    if (!documents.has(file)) {
      try { documents.set(file,await work.source(file)); }
      catch { documents.set(file,null); }
    }
    const text = documents.get(file);
    if (text === null || !text.includes(quote)) {
      warnings.push({path:file,quote,reason:text === null ? '无法读取参考材料' : '原引文已改变或移除'});
    }
  }
  return warnings;
}
// A decision cites an author message. "through" is the last message the
// reviewer actually saw, which can be later than the decision itself.
function validateDecision(d) {
  check(d && [d.thread,d.message,d.through].every(id=>typeof id==='string' && uuid.test(id)),
    '决定依据需要来源批注、作者消息和已读末条消息 ID');
  value(d.reason);
}
function laterAuthors(source,message,after) {
  const excluded=new Set();
  for(const a of source.actions??[]) if(a.kind==='scope' && a.message===message) {
    if(a.mode==='unrelated') excluded.add(a.next);
    else excluded.delete(a.next);
  }
  return source.messages.slice(after+1).filter(m=>m.role==='author' && !excluded.has(m.id));
}
function decisionChange(source,d) {
  if(!source) return {reason:'来源讨论不存在或无法读取'};
  const original=source.messages.find(m=>m.id===d.message);
  const end=source.messages.findIndex(m=>m.id===d.through);
  if(source.path!==d.path || original?.role!=='author' || original.body!==d.quote ||
    original.at!==d.at || end<source.messages.indexOf(original))
    return {reason:'来源决定或已读位置与记录不符'};
  const later=laterAuthors(source,d.message,end);
  if(later.length) return {reason:'作者有后续回复，请核对是否改变原决定',
    later:later.map(m=>({id:m.id,at:m.at,body:m.body}))};
}
function validateMessage(m,parent) {
  check(m && uuid.test(m.id) && m.parent === parent && typeof m.at === 'string' &&
    Number.isFinite(Date.parse(m.at)), '消息标识、时间或回复关系无效');
  value(m.body);
  if(m.decisions!==undefined) {
    check(m.role==='ai' && m.kind==='candidate' && Array.isArray(m.decisions),'只有候选可以引用作者决定');
    for(const d of m.decisions) {
      validateDecision(d);
      note(d.path);
      value(d.quote);
      check(typeof d.at==='string' && Number.isFinite(Date.parse(d.at)),'决定时间无效');
    }
  }
  check(m.deferCandidate === undefined ||
    (m.role === 'ai' && m.kind === 'answer' && m.deferCandidate === true),
    '只有回答可以保留试写请求');
  if (parent === null) check((m.role==='author'&&m.kind==='comment') ||
    (m.role==='ai'&&m.kind==='answer'&&m.initiative===true&&m.deferCandidate===true&&
      rev.test(m.version)&&Array.isArray(m.basis)&&!m.basis.length),'缺少作者批注或主笔提案');
  else if (m.role === 'author') check(m.kind === 'reply','无效的作者回复');
  else {
    check(m.role === 'ai' && ['question','answer','candidate'].includes(m.kind) &&
      rev.test(m.version) && Array.isArray(m.basis), '无效的技能结果');
    for (const src of m.basis) {
      note(src.path);
      check(rev.test(src.version) && typeof src.quote === 'string','候选依据无效');
    }
  }
}
function validateStart(head,id) {
  check(head.schema === schema && head.id === id && rev.test(head.version),'不支持的格式或标识');
  note(head.path);
  validateAnchor(head.anchor);
  validateMessage(head.comment,null);
  if(head.comment.role==='ai')check(head.version===head.comment.version&&(head.anchor.quote.trim()||
    (head.anchor.opening===true&&head.anchor.unique===false&&head.anchor.quote===''&&!head.anchor.after)),'主笔提案与原稿不符');
}

function validateAnchor(a) {
  check(a && Number.isInteger(a.from) && Number.isInteger(a.to) && a.from >= 0 &&
    Number.isInteger(a.line) && a.line > 0 && typeof a.quote === 'string' && a.quote.length === a.to-a.from &&
    typeof a.before === 'string' && typeof a.after === 'string' &&
    (a.unique === undefined || typeof a.unique === 'boolean'),'批注位置损坏');
}

function positionOf(text,from,to) {
  return {version:digest(text),anchor:anchorOf(text,from,to)};
}
function validatePosition(p) {
  check(p && rev.test(p.version),'动作缺少稿件版本');
  validateAnchor(p.anchor);
}

// Editing and conversation have independent append-only chains. Moving a
// selection must never consume an unanswered author message.
function applyAction(thread,a) {
  check(uuid.test(a.id) && a.parent === (thread.actions?.at(-1)?.id ?? null) &&
    Number.isFinite(Date.parse(a.at)),'动作顺序或标识无效');
  const candidate = thread.messages.find(m=>m.kind==='candidate' && m.id===a.candidate);
  switch (a.kind) {
    case 'relocate': {
      note(a.from); note(a.to); value(a.reason);
      check(a.from!==a.to && rev.test(a.version) && Array.isArray(a.messages),'迁移记录无效');
      // Replay only references that existed at the move. Old snapshots remain immutable.
      const translate=row=>{
        if(!row.basis && !row.decisions && row.kind!=='context')return row;
        const copy={...row};
        if(row.kind==='context' && row.file===a.from)copy.file=a.to;
        for(const key of ['basis','decisions']) if(row[key])
          copy[key]=row[key].map(b=>b.path===a.from?{...b,path:a.to}:b);
        return copy;
      };
      if(a.owner && thread.path===a.from) thread.path=a.to;
      const ids=new Set(a.messages);
      thread.messages=thread.messages.map(m=>ids.has(m.id)?translate(m):m);
      thread.actions=(thread.actions??[]).map(translate);
      break;
    }
    case 'context':
      check(candidate && rev.test(a.version) && rev.test(a.current) &&
        ['unrelated','recheck'].includes(a.mode),'语境判断无效');
      note(a.file); value(a.quote); value(a.reason);
      break;
    case 'materials':
      check(candidate && Array.isArray(a.basis),'文稿依据无效');
      for(const b of a.basis) { note(b.path); value(b.quote); check(rev.test(b.version),'缺少文稿版本'); }
      value(a.reason);
      break;
    case 'scope': {
      const first=thread.messages.findIndex(m=>m.id===a.message && m.role==='author');
      check(first>=0 && thread.messages.slice(first+1).some(m=>m.id===a.next && m.role==='author') &&
        ['unrelated','recheck'].includes(a.mode),'请指定同一讨论中先后两条作者消息');
      value(a.reason);
      break;
    }
    case 'progress':
      check(thread.messages.some(m=>m.id===a.message && m.role==='author') &&
        ['read','understood','recorded','pending','done'].includes(a.status) &&
        ['decision','revision','exception','preference','proposal','unrelated','unclear'].includes(a.category) &&
        typeof a.generation==='string','阅读进度需要作者原话、阶段和分类');
      check(a.status!=='done' || !['unclear','proposal'].includes(a.category),'未定问题请保留待确认');
      value(a.reason);
      break;
    case 'repair-check':
      check(uuid.test(a.issue) && ['pending','invalid','revise'].includes(a.status) &&
        rev.test(a.signature),'复核状态无效');
      value(a.reason);
      break;
    case 'resolve':
      check(candidate && rev.test(a.version),'待修记录无效');
      value(a.reason);
      break;
    case 'relate':
      check(['replace','amend','limit','retract'].includes(a.mode) &&
        thread.messages.some(m=>m.role==='author' && m.id===a.message) &&
        uuid.test(a.target) && uuid.test(a.next),'决定关系无效');
      value(a.reason);
      break;
    case 'links':
      check(candidate && Array.isArray(a.decisions) && (a.decisions.length ||
        ['none','missing','unchecked'].includes(a.status)),'候选依据无效');
      for(const d of a.decisions) { validateDecision(d); note(d.path); value(d.quote); }
      value(a.reason);
      break;
    case 'audit':
      check(candidate && rev.test(a.token) && ['valid','invalid','pending'].includes(a.status),'复核记录无效');
      if(a.recheckOf!==undefined)check(a.status==='invalid'&&thread.actions?.some(x=>x.id===a.recheckOf&&
        x.kind==='audit'&&x.status==='invalid'&&!x.recheckOf&&x.candidate===a.candidate),'复核来源无效');
      value(a.reason);
      break;
    case 'detach':
      check(a.position === null,'未分离位置');
      thread.position = null;
      break;
    case 'move':
    case 'reanchor':
      validatePosition(a.position);
      if (a.kind === 'move' && thread.position !== null)
        check(a.position.anchor.quote === (thread.position ?? thread).anchor.quote,'移动时原文已变化');
      if (a.kind === 'reanchor' && thread.adopted && a.position.anchor.quote !== thread.adopted.insert)
        delete thread.adopted;
      thread.position = a.position;
      break;
    case 'edit':
      check(candidate,'试改的候选不存在');
      (thread.trials ??= {})[a.candidate] = value(a.body);
      break;
    case 'accept':
    case 'undo':
    case 'redo': {
      validatePosition(a.before);
      validatePosition(a.position);
      const undo = a.kind === 'undo';
      check(candidate && typeof a.original === 'string' && typeof a.insert === 'string' &&
        a.before.anchor.quote === (undo ? a.insert : a.original) &&
        a.position.anchor.quote === (undo ? a.original : a.insert) &&
        a.before.anchor.from === a.position.anchor.from, '采纳动作与位置不符');
      value(a.body);
      if (undo) {
        check(thread.adopted?.candidate === a.candidate && thread.adopted.insert === a.insert &&
          thread.adopted.original === a.original,'撤销与采纳不符');
        const prior=thread.adopted.previous;
        delete thread.adopted;
        if(prior) thread.adopted=thread.actions.find(x=>x.id===prior);
      } else {
        if(thread.adopted) {
          check(thread.adopted.insert===a.original && thread.adopted.candidate!==candidate.id &&
            candidate.basis[0].quote===a.original,'新版必须基于当前采纳稿');
          check(!a.previous || a.previous===thread.adopted.id,'上一版采纳不符');
          a.previous=thread.adopted.id;
        } else check(!a.previous,'上一版采纳不存在');
        thread.adopted = a;
      }
      thread.position = a.position;
      break;
    }
    default: throw new Error('未知的批注动作');
  }
  (thread.actions ??= []).push(a);
}

// Follow explicit author-to-author changes. A later reply is evidence to
// inspect, never a decision inferred by the storage layer.
function traceDecision(sources,d) {
  const queue=[d], seen=new Set(), edges=[], changes=[];
  for(const ref of queue) {
    const key=ref.thread+'/'+ref.message;
    if(seen.has(key)) continue;
    seen.add(key);
    const src=sources.get(ref.thread);
    const change=decisionChange(src,ref);
    if(change) changes.push({thread:ref.thread,message:ref.message,...change});
    const active=new Map();
    for(const a of src?.actions??[]) {
      if(a.kind!=='relate' || a.message!==ref.message) continue;
      const dest=a.target+'/'+a.next;
      if(a.mode==='retract') active.delete(dest);
      else active.set(dest,a);
    }
    for(const a of active.values()) {
      const target=sources.get(a.target);
      const author=target?.messages.find(m=>m.id===a.next && m.role==='author');
      edges.push({id:a.id,from:ref.thread,message:a.message,mode:a.mode,reason:a.reason,
        thread:a.target,next:a.next,part:a.part,path:target?.path,quote:author?.body,at:author?.at});
      if(author) queue.push({thread:a.target,message:a.next,through:a.next,
        path:target.path,quote:author.body,at:author.at});
      else changes.push({reason:'关联作者消息缺失',thread:a.target,message:a.next});
    }
  }
  if(!edges.length) return changes[0];
  return {reason:'有跨讨论决定，请按范围复核',edges,changes};
}

// Index the active incoming edges once per snapshot. A replacement preserves
// provenance but ends inheritance along that branch.
const incomingBySnapshot=new WeakMap();
function upstream(sources,thread,message,part) {
  let incoming=incomingBySnapshot.get(sources);
  if(!incoming) {
    incoming=new Map();
    incomingBySnapshot.set(sources,incoming);
    for(const t of sources.values()) for(const a of t.actions??[]) {
      if(a.kind!=='relate') continue;
      const key=a.target+'/'+a.next, parent=t.id+'/'+a.message;
      if(!incoming.has(key)) incoming.set(key,new Map());
      if(a.mode==='retract') incoming.get(key).delete(parent);
      else incoming.get(key).set(parent,{thread:t.id,message:a.message,action:a});
    }
  }
  const queue=[thread+'/'+message],seen=new Set(),result=[];
  for(const key of queue) {
    if(seen.has(key)) continue;
    seen.add(key);
    for(const ref of incoming.get(key)?.values()??[]) {
      const t=sources.get(ref.thread),a=ref.action;
      if(part && a.part && key===thread+'/'+message) {
        const body=sources.get(thread)?.messages.find(m=>m.id===message)?.body;
        const x=body?uniqueOffset(body,part):-1,y=body?uniqueOffset(body,a.part):-1;
        if(x>=0&&y>=0&&(x+part.length<=y||y+a.part.length<=x))continue;
      }
      const original=t.messages.find(m=>m.id===ref.message);
      const required=a.mode!=='replace';
      result.push({thread:t.id,message:ref.message,path:t.path,quote:original?.body,
        target:a.target,next:a.next,part:a.part,mode:a.mode,reason:a.reason,id:a.id,required,
        later:required?laterAuthors(t,ref.message,t.messages.indexOf(original))
          .map(m=>({id:m.id,body:m.body})):[]});
      if(required) queue.push(t.id+'/'+ref.message);
    }
  }
  return result;
}

function inspectCandidate(t,m,sources,materialWarnings=[]) {
  const actions=t.actions?.filter(a=>a.candidate===m.id)??[];
  const correction=actions.findLast(a=>a.kind==='links');
  const decisions=correction?.decisions??m.decisions??[];
  const links=decisions.map(d=>{
    const parents=upstream(sources,d.thread,d.message,d.part);
    const link={...d,change:traceDecision(sources,d)??null};
    if(parents.length) link.upstream=parents;
    return link;
  });
  const missing=links.flatMap(d=>d.upstream??[]).filter(p=>p.required &&
    !decisions.some(d=>d.thread===p.thread && d.message===p.message));
  // The verdict belongs to the wording and evidence, not the current UI selection.
  const trial=t.trials?.[m.id];
  const accepted=t.adopted?.candidate===m.id ? t.adopted : null;
  const wording=accepted?.body??trial??m.body;
  const rebound=actions.findLast(a=>a.kind==='materials');
  // The location displayed to readers can change without changing the author's words.
  const stableLinks=JSON.parse(JSON.stringify(links,(key,v)=>{
    if(!v?.thread || !v.path)return v;
    const first=sources.get(v.thread)?.actions?.find(a=>a.kind==='relocate' && a.owner);
    return first?{...v,path:first.from}:v;
  }));
  const inputs=[m.id,correction?.id,stableLinks];
  if(rebound || materialWarnings.length) inputs.push(rebound?.id,materialWarnings);
  const evidence=digest(JSON.stringify(inputs));
  const token=digest(JSON.stringify([evidence,wording]));
  const last=actions.findLast(a=>a.kind==='audit');
  const legacy=insert=>digest(JSON.stringify([m.id,correction?.id,links,trial,insert]));
  const audit=last && !materialWarnings.length && (last.token===token || (!last.evidence && !rebound &&
    (last.token===legacy(null) || actions.some(a=>['accept','redo'].includes(a.kind) &&
      a.body===wording && last.token===legacy(a.insert))))) ? last : null;
  const evidenceChanged=materialWarnings.length>0 || (last?.evidence ? last.evidence!==evidence :
    m.reviewedEvidence ? m.reviewedEvidence!==evidence : !!rebound || missing.length>0 || links.some(l=>l.change));
  const needsReview=audit ? audit.status==='pending' :
    materialWarnings.length>0 || !!last || evidenceChanged || (wording!==m.body && !!m.reviewedEvidence);
  return {links,missing,token,evidence,wording,materials:materials(t,m),materialWarnings,audit,needsReview,evidenceChanged,previousAudit:!audit?last:undefined,
    classification:correction?.status??'unchecked',reason:correction?.reason};
}

// Replay the text lifecycle separately from review freshness. A detached
// selection cannot prove that a person has fixed the passage.
function decisionFingerprint(d) {
  // Paths are display locations. Message IDs and the decision graph carry meaning.
  return digest(JSON.stringify([d.thread,d.message,d.quote,d.change,d.upstream],
    (k,v)=>k==='path'?undefined:v));
}

// A matching sentence can switch from narration to a dream, quotation
// or recollection. Cues are conservative prompts, not an interpretation.
function sceneCues(text) {
  return JSON.stringify(text?.match(/梦|醒来|醒后|想象|假如|仿佛|现实|回忆|记忆里|幻觉|曾经|多年后|旁白|换作|转述|dream\w*|woke|imagined|flashback|in reality/giu)??[]);
}
function passageContext(text,quote) {
  if(!text || !quote || uniqueOffset(text,quote)<0)return null;
  const start=text.indexOf(quote),end=start+quote.length;
  const stops=/[。！？!?\n]/u;
  let left=start,right=end;
  while(left && !stops.test(text[left-1]))left--;
  while(right<text.length && !stops.test(text[right-1]))right++;
  return text.slice(left,right);
}
function openRepairs(t,text,sources,documents) {
  const actions=t.actions??[],bad=[],proofs=new Map(),lineage=[],issues=[];
  let detached=false;
  for(const a of actions) {
    if(a.kind==='audit' && a.status==='invalid' && !a.recheckOf) bad.push(a);
    if(a.kind==='resolve' && a.issue) proofs.set(a.issue,a);
    if(a.kind==='accept' || a.kind==='redo') {
      lineage.push(a);
      detached=false;
    }
    if(a.kind==='undo') {
      lineage.pop();
      detached=!!lineage.length && a.position.anchor.quote!==lineage.at(-1).insert;
    }
    if(a.kind==='reanchor' && lineage.length && lineage.at(-1).insert!==a.position.anchor.quote)
      detached=true;
  }
  const active=t.adopted;
  if(!lineage.length) return issues;
  const range=text==null?null:locate(t,text);
  const actual=range?text.slice(range.from,range.to):null;
  // Keep the original issue across replacement versions. A proof applies
  // only to the verified passage, decision evidence and acceptance.
  for(const failure of bad) {
    const original=lineage.findLast(a=>a.candidate===failure.candidate);
    if(!original) continue;
    const proof=proofs.get(failure.id);
    // A context exception for one repair must not clear the candidate or its siblings.
    const scoped=id=>{
      const review=t.reviews[id];
      if(!review?.materialWarnings.length)return review;
      const remaining=review.materialWarnings.filter(b=>!b.intact || actions.findLast(a=>
        a.kind==='context' && a.issue===failure.id && a.candidate===id && a.file===b.path &&
        a.version===b.version && a.current===b.currentVersion && a.quote===b.quote)?.mode!=='unrelated');
      return remaining.length===review.materialWarnings.length?review:
        inspectCandidate(t,t.messages.find(m=>m.id===id),sources,remaining);
    };
    const state=scoped(original.candidate), replacement=active?.candidate===original.candidate?state:scoped(active?.candidate);
    const signature=digest(JSON.stringify([state.evidence,replacement?.evidence,
      active?.candidate,active?.id,actual]));
    const authorOK=!proof?.author || sources.get(proof.author.thread)?.messages.find(m=>m.id===proof.author.message)?.body===proof.author.quote;
    const independent=!!proof?.scoped;
    const selectedWarnings=[];
    let decisionsOK=true;
    if(independent) {
      for(const ref of proof.basis) {
        const doc=documents.get(ref.path);
        const linked=t.reviews[ref.candidate]?.materials.some(b=>b.path===ref.path && b.quote===ref.quote);
        const intact=!!doc?.text.includes(ref.quote);
        const context=actions.findLast(a=>a.kind==='context' && (!a.issue || a.issue===failure.id) &&
          a.candidate===ref.candidate && a.file===ref.path && a.version===ref.version &&
          a.current===doc?.version && a.quote===ref.quote);
        if(!linked || !intact || (doc.version!==ref.version && context?.mode!=='unrelated'))
          selectedWarnings.push({...ref,currentVersion:doc?.version??null,intact,
            reason:!linked?'该项引文已解绑':!intact?'引文缺失或改变':'请核对该项引文的语境'});
      }
      decisionsOK=proof.decisionRefs.every(ref=>{
        const live=t.reviews[ref.candidate]?.links.find(l=>l.thread===ref.thread && l.message===ref.message);
        return live && decisionFingerprint(live)===ref.fingerprint;
      });
    }
    const passageMatches=proof?.passage && passageContext(actual,proof.passage.quote)===proof.passage.context;
    const changedFrames=(proof?.frames??[]).filter(f=>passageContext(actual,f.quote)!==f.context);
    const sceneChanged=proof?.passage && sceneCues(actual)!==sceneCues(proof.after);
    const carried=!!(passageMatches && !sceneChanged && !changedFrames.length && active && active.id!==proof.acceptance && replacement?.audit?.status==='valid' &&
      actions.indexOf(replacement.audit)>actions.findIndex(a=>a.id===active.id) &&
      proof.basis.every(b=>replacement.materials.some(r=>r.path===b.path && r.quote===b.quote)) &&
      proof.decisionRefs.every(d=>replacement.links.some(l=>l.thread===d.thread && l.message===d.message &&
        decisionFingerprint(l)===d.fingerprint)));
    const ok=proof && range && authorOK && (independent?
      (carried || proof.acceptance===(active?.id??null) && actual===proof.after) && decisionsOK && !selectedWarnings.length :
      proof.signature===signature && (!proof.audit || (replacement?.audit?.status==='valid' &&
        replacement.audit.token===actions.find(a=>a.id===proof.audit)?.token)));
    const evidence=independent?{materials:proof.basis,decisions:proof.decisionRefs,passage:proof.passage,frames:proof.frames}:undefined;
    const history=actions.filter(a=>a.issue===failure.id && ['resolve','repair-check'].includes(a.kind))
      .map(a=>({at:a.at,id:a.id,status:a.status??'verified',reason:a.reason,text:a.after}));
    if(ok) {
      (t.verifiedRepairs??=[]).push({thread:t.id,path:t.path,candidate:original.candidate,openedBy:failure.id,
        currentCandidate:active?.candidate,currentText:actual,reason:failure.reason,proof:proof.id,
        resolution:proof.reason,outcome:proof.mode,carried,reviewStatus:'verified',evidence,history});
      continue;
    }
    const review=actions.findLast(a=>a.kind==='repair-check' && a.issue===failure.id);
    const assessment=review?.signature===signature && actions.indexOf(review)>actions.indexOf(proof)?review:undefined;
    const replaced=detached || active?.id!==original.id;
    const proposed=t.messages.some(m=>m.kind==='candidate' && m.basis[0].quote===original.insert &&
      m.id!==original.candidate);
    issues.push({path:t.path,thread:t.id,candidate:original.candidate,acceptedText:original.insert,
      history,evidence,reviewStatus:assessment?.status??(proof || replaced || !range?'pending':'invalid'),
      assessment:assessment?.reason,
      materialWarnings:independent?selectedWarnings:[...state.materialWarnings,...(state===replacement?[]:replacement?.materialWarnings??[])],
      reason:failure.reason,openedBy:failure.id,needsReview:state.needsReview,signature,
      currentText:actual,currentCandidate:active?.candidate,previousProof:proof?.id,
      previousResolution:proof && {reason:proof.reason,text:proof.after,at:proof.at},
      reopenedBecause:proof && (!range?'无法定位':changedFrames.length?'语境依据已变：'+changedFrames.map(f=>f.label).join('、'):
        sceneChanged?'梦境、时间或叙事层次线索变化，请核对语境':proof.passage && !passageMatches?'本项正文引文或语境变化':actual!==proof.after?'现稿选区变化':
        active?.candidate!==proof.currentCandidate?'采纳版本变化':
        !decisionsOK?'本项作者决定发生变化':
        independent && selectedWarnings.length?'本项文稿依据待核对':
        state.materialWarnings.length || replacement?.materialWarnings.length?'文稿依据待核对':'决定、复核或采纳证据变化'),
      status:!range?'check-location':replaced?'verify':proposed?'proposed':'open'});
  }
  return issues;
}

// Author UI and local backup operate on the original vault. Only AI requests
// enter this context; access follows the request across nested async calls.
const policies=new (require('node:async_hooks').AsyncLocalStorage)();
function openWork(root) {
  const policy=policies.getStore();
  check(path.isAbsolute(root),'需要绝对作品路径');
  root = path.resolve(root);
  const base = ['.penn','threads'];
  async function sourcePath(file) {
    const parts = note(file).split('/');
    const name = parts.pop();
    const dir = await directory(root,parts);
    return path.join(dir,name);
  }
  async function checkSource(file) {
    const stat=await fs.lstat(await sourcePath(file));
    check(stat.isFile() && !stat.isSymbolicLink(),'只读取普通文件');
  }
  async function source(file) {
    policy?.guard(file);
    const text=normalize(await readText(await sourcePath(file)));
    if(policy)policy.offset(file,text);
    return text;
  }
  // Start an explicitly AI-owned discussion. The draft still goes through respond.
  async function pitch(file,version,run,quote,body) {
    note(file);
    policy?.guard(file,'suggest');
    check(run===await generation(root),'请刷新 generation');
    const text=normalize(await source(file));
    check(digest(text)===version,'原稿已变化，请重新读取');
    const opening=quote===null;
    if(opening)check(policy?.guard(file,'suggest').scene&&!text.slice(policy.offset(file,text)).trim(),
      'opening 仅用于已声明且允许试稿的空白正文');
    const from=opening?text.length:uniqueOffset(text,normalize(value(quote)));
    check(from>=0,'请提供唯一、连续的原文');
    const anchor=anchorOf(text,from,opening?from:from+normalize(quote).length);
    // A first draft must never drift ahead of intervening author prose.
    if(opening)Object.assign(anchor,{opening:true,unique:false});
    if(policy)check(from>=policy.offset(file,text),'不能为元数据发起试稿');
    const {threads,warnings}=await list(file);
    check(!warnings.length,'请先核对批注警告');
    for(const t of threads){
      const p=locate(t,text);
      if(!p&&opening)throw Error('先核对失位讨论 '+t.id);
      if(!p||(!opening&&(p.from>=anchor.to||p.to<=from)))continue;
      if(p.from===from&&p.to===anchor.to&&t.messages[0].initiative&&
        t.messages[0].body===body&&t.version===version)return t;
      throw Error('此处已有讨论，请先核对原卡 '+t.id);
    }
    const id=randomUUID();
    const comment={...message('ai','answer',body,null),initiative:true,deferCandidate:true,version,basis:[]};
    const record={schema,id,path:file,version,anchor,comment};
    validateStart(record,id);
    await publish(await directory(root,[...base,id],true),'start.json',record);
    return get(id);
  }
  async function create({path:file,text,from,to,body}) {
    note(file);
    check(typeof text === 'string','缺少原稿');
    const id = randomUUID();
    const record = {schema,id,path:file,version:digest(text),anchor:anchorOf(text,from,to),
      comment:message('author','comment',body,null)};
    const dir = await directory(root,[...base,id],true);
    await publish(dir,'start.json',record);
    return get(id);
  }
  async function get(id) {
    check(uuid.test(id),'批注标识无效');
    const dir = await directory(root,[...base,id]);
    const start = JSON.parse(await readText(path.join(dir,'start.json')));
    if(policy?.blocked(start.path))throw Object.assign(Error('该文件不在本次接手范围'),{excluded:true});
    validateStart(start,id);
    const {comment,...thread} = start;
    thread.messages = [comment];
    const seen = new Set([comment.id]);
    for (;;) {
      const parent = thread.messages.at(-1).id;
      let data;
      try { data = await readText(path.join(dir,parent+'.json')); }
      catch (e) { if (e.code === 'ENOENT') break; throw e; }
      const {schema:v,threadId,message:m} = JSON.parse(data);
      check(v === schema && threadId === id,'回复与原批注不匹配');
      validateMessage(m,parent);
      check(!seen.has(m.id),'重复的消息标识');
      seen.add(m.id);
      thread.messages.push(m);
    }
    for (;;) {
      const parent = thread.actions?.at(-1)?.id ?? 'start';
      let data;
      try { data = await readText(path.join(dir,'action-'+parent+'.json')); }
      catch (e) { if (e.code === 'ENOENT') break; throw e; }
      const {schema:v,threadId,action} = JSON.parse(data);
      check(v===schema && threadId===id && !seen.has(action.id),'动作与原批注不匹配');
      applyAction(thread,action);
      seen.add(action.id);
    }
    return thread;
  }
  async function record(thread,data) {
    check(uuid.test(thread.id),'批注标识无效');
    const parent = thread.actions?.at(-1)?.id ?? null;
    const action = {...data,id:randomUUID(),parent,at:new Date().toISOString()};
    // Validate before publishing, without mutating the live record on failure.
    const next = {...thread,actions:[...thread.actions ?? []],trials:{...thread.trials}};
    applyAction(next,action);
    const dir = await directory(root,[...base,thread.id]);
    await publish(dir,'action-'+(parent ?? 'start')+'.json',{schema,threadId:thread.id,action});
    applyAction(thread,action);
    return action;
  }
  async function list(file,{reviewDecisions=false}={}) {
    if (file !== undefined) note(file);
    check((await fs.stat(root)).isDirectory(),'请确认作品根目录');
    const threads = [], warnings = [];
    let ids;
    try { ids = await fs.readdir(await directory(root,base)); }
    catch (e) { if (e.code === 'ENOENT') return {threads,warnings}; throw e; }
    const sources=reviewDecisions ? new Map() : null;
    for (const id of ids.filter(x=>uuid.test(x))) {
      try {
        const t = await get(id);
        sources?.set(id,t);
        if (file === undefined || t.path === file) threads.push(t);
      } catch(e) { if(!e.excluded)warnings.push(id+' · '+e.message); }
    }
    // Only attach transient diagnostics to live review results, never snapshots.
    const documents=new Map();
    async function materialChanges(t,m) {
      const warnings=[];
      for(const b of materials(t,m)) {
        if(!documents.has(b.path)) {
          try {
            const text=await source(b.path);
            documents.set(b.path,{text,version:digest(text)});
          } catch {documents.set(b.path,null);}
        }
        const doc=documents.get(b.path);
        // A known insertion alone does not change a separate reference in this chapter.
        const a=t.adopted;
        const ownEdit=b.path===t.path && a?.candidate===m.id &&
          a.before.version===b.version && a.position.version===doc?.version;
        const reason=!doc?'无法读取参考材料':!doc.text.includes(b.quote)?'原引文已改变或移除':
          doc.version!==b.version && !ownEdit?'引文仍在，文稿已改，请核对语境':null;
        const context=t.actions?.findLast(x=>x.kind==='context' && !x.issue && x.candidate===m.id &&
          x.file===b.path && x.quote===b.quote && x.version===b.version && x.current===doc?.version);
        if(context?.mode==='unrelated' && doc?.text.includes(b.quote))continue;
        if(reason)warnings.push({...b,intact:!!doc?.text.includes(b.quote),currentVersion:doc?.version??null,reason});
      }
      return warnings;
    }
    if(sources) for(const t of threads) {
      for(const m of t.messages) if(m.kind==='candidate') {
        const state=inspectCandidate(t,m,sources,await materialChanges(t,m));
        (t.reviews??={})[m.id]=state;
        if(state.needsReview) for(const d of state.links) {
          if(d.change) (t.decisionWarnings??=[]).push({...d.change,candidate:m.id,thread:d.thread,message:d.message});
        }
      }
      if(t.actions?.some(a=>a.kind==='audit' && a.status==='invalid')) {
        let text;
        try {text=await source(t.path);} catch(e) {t.locationWarning=t.path+' · '+e.message;}
        t.repairs=openRepairs(t,text,sources,documents);
        if(t.repairs.length)t.repair=t.repairs[0];
      }
    }
    threads.sort((a,b)=>a.path.localeCompare(b.path) || a.anchor.from-b.anchor.from ||
      a.messages[0].at.localeCompare(b.messages[0].at));
    return {threads,warnings};
  }
  async function append(thread,m) {
    const last=thread.messages.at(-1);
    check(last.id===m.parent,'已有新回复，请刷新后再试');
    validateMessage(m,last.id);
    const dir=await directory(root,[...base,thread.id]);
    await publish(dir,last.id+'.json',{schema,threadId:thread.id,message:m});
    return get(thread.id);
  }
  async function reply({id,parent,body}) {
    return append(await get(id),message('author','reply',body,parent));
  }
  async function respond({id,parent,version,kind,body,basis=[],decisions=[],topics=[],creation,replaces,deferCandidate=false,reviewed}) {
    check(!topics.length && !creation || kind==='candidate','仅候选可附理解与创作范围');
    check(!creation || ['polish','narrative','proposal'].includes(creation),'创作范围无效');
    check(new Set(topics.map(x=>x.topic)).size===topics.length,'请合并重复主题');
    for(const r of topics)check(uuid.test(r.id) && uuid.test(r.topic) && value(r.reason),'理解引用无效');
    check(Array.isArray(decisions) && (!decisions.length || kind==='candidate'),'只有候选可以引用作者决定');
    decisions.forEach(validateDecision);
    check(new Set(decisions.map(d=>d.thread+'/'+d.message)).size===decisions.length,'请合并重复的决定依据');
    check(typeof deferCandidate === 'boolean' && (!deferCandidate || kind === 'answer'),
      '只有回答可以保留试写请求');
    const thread = await get(id);
    const last = thread.messages.at(-1);
    if(!isPending(thread)&&last.id===parent)
      throw Error('该消息已被处理，请先核对有无新回复。手改或重定位后，旧候选与现稿不符时不能直接采纳。可在对话中建议，请作者在原卡回复后再基于现稿交稿。');
    if(replaces)check(kind==='candidate' && thread.messages.some(m=>m.kind==='candidate' && m.id===replaces.candidate && m.id!==last.id)
      && value(replaces.addresses) && value(replaces.remaining),'请说明同一讨论的旧候选、解决事项和遗留事项');
    if (last.parent===parent && last.role==='ai' && last.kind===kind &&
      JSON.stringify(last.replaces)===JSON.stringify(replaces) &&
      (last.deferCandidate === true) === deferCandidate &&
      last.body===body && last.version===version && last.basis.length===basis.length+1 &&
      JSON.stringify(last.topics??[])===JSON.stringify(topics) && last.creation===creation &&
      (last.decisions?.length??0)===decisions.length &&
      decisions.every((d,i)=>['thread','message','through','reason','part'].every(key=>last.decisions[i][key]===d[key])) &&
      basis.every((b,i)=>last.basis[i+1].path===b.path && last.basis[i+1].quote===b.quote)) return thread;
    check(isPending(thread) && last.id===parent,'该消息已被处理或有新回复，请刷新');
    if (last.deferCandidate) check(kind==='candidate' || kind==='question','已回答，请继续试写或追问');
    if(policy)policy.guard(thread.path,kind==='candidate'?'suggest':'discuss');
    const text = await source(thread.path);
    if(policy&&kind==='candidate')check(locate(thread,text)?.from>=policy.offset(thread.path,text),'不能替换元数据');
    check(digest(text)===version,'原稿已变化，请重新读取后再处理');
    const m = message('ai',kind,body,parent);
    if (deferCandidate) m.deferCandidate = true;
    m.version = version;
    if(topics.length)m.topics=topics;
    if(creation)m.creation=creation;
    if(replaces)m.replaces=replaces;
    for(const d of decisions) {
      const src=d.thread===id ? thread : await get(d.thread);
      check(src.messages.at(-1).id===d.through,'来源讨论已有变化，请重读完整讨论再决定是否引用');
      const author=src.messages.find(item=>item.id===d.message);
      check(author?.role==='author','决定依据必须是该讨论中的作者消息');
      if(d.part!==undefined)check(uniqueOffset(author.body,value(d.part))>=0,'请唯一引用作者消息的相关片段');
      (m.decisions??=[]).push({part:d.part,thread:d.thread,message:d.message,through:d.through,
        reason:d.reason,path:src.path,quote:author.body,at:author.at});
    }
    const position = thread.position?.anchor ? thread.position : thread;
    m.basis = [{path:thread.path,quote:position.anchor.quote,version:position.version}];
    if (kind!=='question') check(locate(thread,text),'位置待确认，请先在批注下追问');
    for (const b of basis) {
      const material = b.path===thread.path ? text : await source(b.path);
      check(material.slice(policy?.offset(b.path,material)??0).includes(value(b.quote)), '引用片段与原文不符');
      m.basis.push({path:b.path,quote:b.quote,version:digest(material)});
    }
    if(reviewed!==undefined) {
      const {threads,warnings}=await list();
      check(decisions.length,'--reviewed 只用于决定核对；仅有文稿或理解依据时请省略');
      check(!warnings.length && reviewed===revisionOf(threads,await generation(root)),
        '请重读 impacts，再确认已核对的决定');
      const state=inspectCandidate(thread,m,new Map(threads.map(s=>[s.id,s])));
      check(!state.missing.length && state.links.every(d=>!d.change || (d.change.edges &&
        d.change.edges.every(e=>e.quote && decisions.some(x=>x.thread===e.thread && x.message===e.next)) &&
        d.change.changes.every(c=>c.later && decisions.some(x=>x.thread===c.thread && x.message===c.message)))),
        '请补齐跨讨论决定及限定条件，或不传 --reviewed 保留提醒');
      m.reviewedEvidence=state.evidence;
    }
    return append(thread,m);
  }
  // Reading notes need no synthetic thread. Append per file and reject a
  // stale cursor even when two editors read the same document version.
  // 0.14 wrote the origin on the destination only. Recover that boundary
  // once per query so reusing a legacy name cannot inherit its old notes.
  let legacyMoves;
  async function legacyIndex() {
    if(legacyMoves)return legacyMoves;
    const index=new Map(),dir=await directory(root,['.penn','reading']);
    for(const key of await fs.readdir(dir)) {
      if(!rev.test(key))continue;
      const folder=await directory(root,['.penn','reading',key]);
      let first;
      try {first=JSON.parse(await readText(path.join(folder,'start.json')));}
      catch(e) {if(e.code==='ENOENT')continue;throw e;}
      if(first.documentId || !first.origin)continue;
      const {from,previous,history}=first.origin;
      check(first.file!==from && digest(note(first.file))===key && history?.at(-1)?.id===previous &&
        history.at(-1).file===from,'旧版迁移记录不完整');
      index.set(previous,{to:first.file,documentId:identity(from,history),version:first.version});
    }
    legacyMoves=index;
    return index;
  }
  async function readingLog(file) {
    note(file);
    const key=digest(file), history=[],seen=new Set();
    let parent='start';
    for(;;) {
      let raw;
      try {
        const dir=await directory(root,['.penn','reading',key]);
        raw=await readText(path.join(dir,parent+'.json'));
      } catch (e) { if(e.code==='ENOENT')break; throw e; }
      const entry=JSON.parse(raw);
      check(entry.file===file && entry.parent===parent && uuid.test(entry.id) &&
        !seen.has(entry.id),'阅读记录顺序无效');
      seen.add(entry.id);
      history.push(entry);
      parent=entry.id;
    }
    // Path slots are append-only. A departure closes one incarnation of this name.
    const legacy=history.length && !history[0].documentId && !history[0].departed?await legacyIndex():null;
    const split=history.findLastIndex(e=>e.departed || legacy?.has(e.id));
    const active=history.slice(split+1);
    active.tail=parent;
    active.departed=history[split]?.departed??legacy?.get(history[split]?.id);
    return active;
  }
  function lineage(history) {
    const moves=[],seen=new Set();
    let first=history[0];
    while(first?.origin && !seen.has(first.id)) {
      seen.add(first.id);
      const {from,previous,reason,history:prior}=first.origin;
      moves.push({from,to:first.file,previous,reason});
      first=prior?.[0];
    }
    return {moves,first};
  }
  const identity=(file,history)=>{
    const {first}=lineage(history);
    return history[0]?.documentId??first?.documentId??digest(JSON.stringify([first?.file??file,first?.parent??history.tail]));
  };
  async function reading(file,includeText=false) {
    const run=await generation(root),text=await source(file),version=digest(text);
    const history=await readingLog(file),last=history.at(-1);
    check(run===await generation(root),'恢复后请重新 reading');
    const status=!last?'unread':last.generation!==run?'recheck':last.version!==version?'changed':last.stage;
    const rows=text.split('\n');
    // Keep the last sequential bookmark apart from a later spot check.
    // A close marker is a reader's declaration, never proof of comprehension.
    const endLine=rows.findLastIndex((s,i)=>i+1>=(policy?.map.get(file)?.bodyLine??1)&&s.trim())+1;
    let log=history,bookmark;
    while(log?.length) {
      bookmark=log.findLast(e=>e.version===version&&e.generation===run&&
        ['partial','close'].includes(e.stage));
      if(bookmark)break;
      log=log[0].origin?.history;
    }
    const closeReading={endLine,through:bookmark?.line??0,stage:bookmark?.stage,
      complete:!!endLine&&bookmark?.stage==='close'&&bookmark.line>=endLine};
    const result={file,profile:policy?.map.get(file),status,version,generation:run,documentId:identity(file,history),closeReading,
      moves:lineage(history).moves,reusedPath:history.departed,tail:history.tail,
      cursor:digest(JSON.stringify([file,run,history.tail,version])),
      historyOrigin:history[0]?.origin?.previous,last,lines:rows.length,...(includeText?{text,history}:{})};
    if(last && last.version!==version) {
      if(includeText && typeof last.snapshot==='string') {
        const prior=last.snapshot.split('\n');
        let first=0,end=0;
        const min=Math.min(rows.length,prior.length);
        while(first<min && rows[first]===prior[first])first++;
        while(end<min-first && rows.at(-end-1)===prior.at(-end-1))end++;
        result.changedSpan={startLine:first+1,old:prior.slice(first,prior.length-end),
          current:rows.slice(first,rows.length-end)};
      }
      const old=last.anchor;
      if(!old) result.location='unknown';
      else {
        const hits=[];
        for(let i=0;i<rows.length;i++) if(rows[i].trim() && digest(rows[i])===old.hash) hits.push(i+1);
        const matches=hits.length>1?hits.filter(n=>old.before && digest(rows[n-2]??'')===old.before ||
          old.after && digest(rows[n]??'')===old.after):hits;
        result.location=matches.length===1?'possible':hits.length?'ambiguous':'changed';
        if(matches.length===1) result.possibleLine=matches[0];
        if(includeText) result.nearby=rows.slice(Math.max(0,(result.possibleLine??last.line)-2),
          (result.possibleLine??last.line)+1);
      }
    }
    if(!includeText && last) {
      const {snapshot,origin,...brief}=last;
      result.last={...brief,origin:origin?{from:origin.from,previous:origin.previous}:undefined};
    }
    return result;
  }
  async function saveReading(state,fields) {
    const {file,version,generation:run}=state;
    check((await reading(file)).cursor===state.cursor,'文稿或阅读进度已变，请重新 reading');
    const dir=await directory(root,['.penn','reading',digest(file)],true);
    const entry={documentId:state.documentId,...fields,file,parent:state.tail,id:randomUUID(),generation:run,
      version:fields.version??version,
      at:new Date().toISOString()};
    await publish(dir,entry.parent+'.json',entry);
    return entry;
  }
  async function groupImpact(file,cursor,label,reason,ids) {
    const state=await reading(file,true),last=state.last;
    check(state.cursor===cursor && last && last.version===state.version &&
      last.generation===state.generation,'请先续读本章或重新查询影响');
    const groups=(last.groups??[]).filter(g=>!ids.includes(g.issueId));
    value(reason);value(label);
    if(label!=='-')for(const issueId of new Set(ids))groups.push({issueId,label,reason});
    return saveReading(state,{...last,groups,groupChange:{ids,label,reason}});
  }
  async function saveImpact(file,cursor,item,status,reason) {
    const state=await reading(file,true),last=state.last;
    check(state.cursor===cursor && last && last.generation===state.generation && last.version===state.version,
      '请先续读本章或重新查询影响');
    const outcome=status;
    if(['fixed','misread','kept','withdrawn','superseded'].includes(status))status='verified';
    if(status==='deferred')status='pending';
    check(['pending','verified','revise'].includes(status),'影响状态无效');
    if(status==='verified')check(item.current && digest(await source(item.path))===item.current,'依据缺失或已变化');
    const checks=(last.checks??[]).filter(c=>c.issueId!==item.issueId && c.key!==item.key &&
      !(c.path===item.path && c.from===item.from && c.condition===item.condition && c.candidate===item.candidate));
    checks.push({...item,status,outcome,reason:value(reason),at:new Date().toISOString()});
    const inherited=[...last.inherited??[]];
    if(status!=='verified' && item.from!==file && !inherited.some(d=>d.path===item.path &&
      d.version===item.version && d.via===item.from && d.condition===item.condition))
      inherited.push({path:item.path,via:item.from,version:item.version,condition:item.condition,candidate:item.candidate});
    return saveReading(state,{...last,checks,inherited});
  }
  async function markRead(file,cursor,stage,line,reason,dependencies=[],snapshot=false,settle=false,drops=[]) {
    const state=await reading(file,true);
    check(state.cursor===cursor,'文稿或阅读进度已变，请重新 reading');
    check(['skim','partial','close','checked'].includes(stage) && Number.isInteger(line) &&
      line>=1 && line<=state.lines,'请核对阅读阶段和行号');
    const prior=state.last?.dependencies??[];
    const key=d=>JSON.stringify([d.path,d.condition]);
    const retained=new Map(prior.map(d=>[key(d),d]));
    for(const drop of drops) {
      note(drop.path);value(drop.reason);
      check(prior.some(d=>d.path===drop.path) && !dependencies.some(d=>d.path===drop.path),'删除依据须指定已有且不再引用的路径');
      for(const [k,d] of retained)if(d.path===drop.path)retained.delete(k);
    }
    const supplied=new Set();
    for(const d of dependencies) {
      if(d.condition!==undefined)value(d.condition);
      check(!supplied.has(key(d)) && d.path!==file && digest(await source(d.path))===d.version,'阅读依据已变或引用自身');
      supplied.add(key(d));retained.set(key(d),d);
    }
    // A partial update is never permission to discard another edge or its history.
    settle=settle && supplied.size>0 && supplied.size===retained.size;
    dependencies=[...retained.values()];
    const inherited=new Map();
    const pin=d=>JSON.stringify([key(d),d.version,d.via]);
    const retain=d=>{if(d.path!==file)inherited.set(pin(d),d);};
    if(!settle) for(const d of [...prior,...state.last?.inherited??[]])
      if(!drops.some(x=>x.path===(d.via??d.path)))retain(d);
    // Pin the upstream versions seen by this chapter, independently of later reads.
    const queue=dependencies.map(d=>d.path),seen=new Set([file]);
    const accepted=new Map();
    if(queue.length) {
      const {threads,warnings}=await list();
      check(!warnings.length,'请先核对无法读取的讨论');
      for(const t of threads)if(t.adopted) {
        const m=t.messages.find(m=>m.id===t.adopted.candidate);
        if(!accepted.has(t.path))accepted.set(t.path,[]);
        for(const b of materials(t,m)) {
          const ctx=t.actions.findLast(a=>a.kind==='context' && !a.issue && a.candidate===m.id &&
            a.file===b.path && a.version===b.version && a.quote===b.quote);
          if(b.path!==t.path)accepted.get(t.path).push({path:b.path,version:ctx?.mode==='unrelated'?ctx.current:b.version});
        }
      }
    }
    for(const upstream of queue) {
      if(seen.has(upstream))continue;
      seen.add(upstream);
      const last=(await readingLog(upstream)).at(-1);
      for(const d of [...last?.dependencies??[],...last?.inherited??[],...accepted.get(upstream)??[]]) {
        retain({...d,via:d.via??upstream});
        queue.push(d.path);
      }
    }
    for(const d of dependencies)inherited.delete(pin(d));
    // Explicit pending findings survive even a chapter-wide refresh.
    for(const c of state.last?.checks??[])if(c.status!=='verified' &&
      !drops.some(d=>d.path===c.path || d.path===c.from))
      retain({path:c.path,condition:c.condition,version:c.version,via:c.from===file?undefined:c.from,candidate:c.candidate});
    const rows=state.text.split('\n'),i=line-1;
    const anchor={hash:digest(rows[i]),excerpt:rows[i].slice(0,180),
      before:i?digest(rows[i-1]):null,after:i+1<rows.length?digest(rows[i+1]):null};
    return saveReading(state,{stage,line,anchor,reason:value(reason),dependencies,inherited:[...inherited.values()],settle,drops,
      groups:state.last?.groups,checks:state.last?.checks?.filter(c=>!drops.some(d=>d.path===c.path || d.path===c.from)),snapshot:snapshot?state.text:undefined});
  }
  async function resumeReading(from,to,cursor,previous,reason) {
    const state=await reading(to);
    check(state.cursor===cursor && !state.last,'目标已有记录或文稿已变');
    const history=await readingLog(from),last=history.at(-1);
    check(last && last.id===previous && last.version===state.version && last.generation===state.generation,
      '旧记录、恢复批次或内容不符，请重新阅读');
    try {await source(from); throw Error('原路径仍存在，请区分副本和移动');}
    catch(e) {if(e.code!=='ENOENT')throw e;}
    return saveReading(state,{documentId:identity(from,history),stage:last.stage,line:last.line,anchor:last.anchor,reason:last.reason,
      snapshot:last.snapshot,inherited:last.inherited,dependencies:last.dependencies,origin:{from,previous,reason:value(reason),history}});
  }
  async function moveFile(files,from,to,version,reason,flag,reused) {
    note(from);note(to);value(reason);
    const state=await reading(to);
    check(files.includes(to) && state.version===version,'目标已变，请重新 inventory');
    const reuse=flag==='--reuse';
    if(reuse)check(reused!==version && digest(await source(from))===reused,'请核对旧名新稿版本');
    else try {await source(from);throw Error('原路径仍存在，请区分副本和移动');}
    catch(e) {if(e.code!=='ENOENT')throw e;}
    const {threads,warnings}=await list();
    check(!warnings.length,'请先核对无法读取的讨论');
    const history=await readingLog(from),last=history.at(-1);
    if(!last && history.departed) {
      if(history.departed.to===to && history.departed.version===version &&
        history.departed.documentId===state.documentId)
        return {from,to,documentId:state.documentId,threads:[],readings:[],alreadyMoved:true};
      check(!state.last,'旧路径已经迁移，请核对文稿身份');
    }
    const documentId=identity(from,history);
    const moved=t=>t.actions?.some(a=>a.kind==='relocate' && a.owner &&
      a.from===from && a.to===to && a.version===version);
    const owners=threads.filter(t=>t.path===from);
    check(!threads.some(t=>t.path===to && !moved(t)) &&
      (!state.last || state.last.origin?.from===from && state.last.origin?.previous===(last?.id??null)),'目标已有独立历史');
    const confirmed=owners.some(t=>(t.position?.version??t.version)===version) || threads.some(moved);
    check((!last || last.generation===state.generation) && (last?.version===version || confirmed),
      '旧记录与现稿不符，不可自动迁移');
    if(reuse) {
      const oldSlot=await source(from),target=await source(to);
      check(last?.version!==reused && owners.every(t=>!locate(t,oldSlot) && locate(t,target)),
        '同名新稿已有记录或原批注身份不明，不能整批迁移');
      for(const t of threads)for(const row of [...t.messages,...t.actions??[]])
        check(!row.basis?.some(b=>b.path===from && b.version===reused),'同名新稿已有独立引用，请先核实');
    }
    const reads=[];
    for(const file of files) {
      if(file===from)continue;
      if(file!==to && digest(await source(file))===version)throw Error('多个同内容文件，请先确认副本');
      const entry=(await readingLog(file)).at(-1);
      if(entry && [...entry.dependencies??[],...entry.inherited??[],...entry.checks??[]].some(d=>d.path===from || d.via===from || d.from===from))
        reads.push(entry);
    }
    const refs=r=>[...r.basis??[],...r.decisions??[]].some(b=>b.path===from) ||
      r.kind==='context' && r.file===from;
    const affected=threads.filter(t=>t.path===from || t.messages.some(refs) || t.actions?.some(refs));
    // Each append is exclusive and independently replayable. Retry the same move after interruption.
    if(reuse)check(digest(await source(from))===reused && !reads.some(e=>[...e.dependencies??[],...e.inherited??[]].some(d=>d.path===from && d.version===reused)),'旧名新稿已变或已有依赖');
    if(!state.last)await saveReading(state,{
      ...last,documentId,version:last?.version??version,stage:last?.stage??'unread',
      checks:last?.checks?.map(c=>({...c,from:c.from===from?to:c.from})),
      origin:{from,previous:last?.id??null,reason,history}});
    check(digest(await source(to))===version,'迁移期间目标变化，请核对历史');
    for(const t of affected)await record(t,{kind:'relocate',owner:t.path===from,from,to,version,reason,documentId,
      messages:t.messages.map(m=>m.id)});
    const translate=ds=>ds?.map(d=>({...d,path:d.path===from?to:d.path,via:d.via===from?to:d.via}));
    for(const entry of reads) {
      const dir=await directory(root,['.penn','reading',digest(entry.file)]);
      await publish(dir,entry.id+'.json',{...entry,parent:entry.id,id:randomUUID(),at:new Date().toISOString(),
        checks:entry.checks?.map(c=>({...c,path:c.path===from?to:c.path,from:c.from===from?to:c.from})),
        dependencies:translate(entry.dependencies),inherited:translate(entry.inherited),migration:{from,to,reason}});
    }
    const folder=await directory(root,['.penn','reading',digest(from)],true);
    await publish(folder,history.tail+'.json',{file:from,id:randomUUID(),parent:history.tail,
      at:new Date().toISOString(),generation:state.generation,departed:{to,documentId,version,reason}});
    return {from,to,documentId,requiresReread:!last || last.version!==version,threads:affected.map(t=>t.id),readings:reads.map(e=>e.file),continued:!!last};
  }
  async function missingReadings(rows) {
    let dir;
    try {dir=await directory(root,['.penn','reading']);}
    catch(e) {if(e.code==='ENOENT')return []; throw e;}
    const result=[];
    for(const key of await fs.readdir(dir)) {
      if(!rev.test(key)) continue;
      const folder=await directory(root,['.penn','reading',key]);
      const {file}=JSON.parse(await readText(path.join(folder,'start.json')));
      check(digest(note(file))===key,'阅读路径不符');
      if(policy?.blocked(file)||rows.some(r=>r.path===file))continue;
      const log=await readingLog(file),last=log.at(-1);
      if(!last) {
        const departed=log.departed;
        if(departed)result.push({file,documentId:departed.documentId,matches:[],
          continued:rows.filter(r=>r.reading?.documentId===departed.documentId).map(r=>r.path)});
        continue;
      }
      result.push({file,last:{id:last.id,line:last.line,stage:last.stage,reason:last.reason},matches:rows.filter(r=>r.reading?.version===last.version).map(r=>r.path),
        continued:rows.filter(r=>r.reading?.moves.some(m=>m.previous===last.id)).map(r=>r.path)});
    }
    return result;
  }
  async function annotate(revision,kind,id,mid,...args) {
    const {threads,warnings}=await list(undefined,{reviewDecisions:true});
    check(!warnings.length && revision===revisionOf(threads,await generation(root)),'讨论已变化或无法读取，请重新 impacts');
    const t=threads.find(t=>t.id===id);
    const author=(src,key)=>src?.messages.find(m=>m.id===key && m.role==='author');
    if(kind==='context') {
      const [file,version,current,quote,mode,reason,issue]=args;
      if(issue)check(t?.actions?.some(a=>a.id===issue && a.kind==='audit' && a.status==='invalid'),'问题标识无效');
      const refs=t?.actions?.findLast(a=>a.kind==='resolve' && a.issue===issue)?.basis??[];
      check((args.length===6 || args.length===7 && issue) &&
        [...t?.reviews?.[mid]?.materials??[],...refs.filter(b=>b.candidate===mid)].some(b=>b.path===file &&
        b.version===version && b.quote===quote),'请指定候选的确切引文和原版本');
      const text=await source(file);
      check(version!==current && digest(text)===current && text.includes(quote),'语境已变或引文不在，请核对文稿');
      return record(t,{kind,candidate:mid,file,version,current,quote,mode,reason,issue});
    }
    if(kind==='materials') {
      const [reason,...refs]=args;
      check(t?.reviews?.[mid] && refs.length%3===0,'请指定候选、修订理由和完整文稿依据');
      const basis=[];
      for(let i=0;i<refs.length;i+=3) {
        const [file,version,quote]=refs.slice(i,i+3), text=await source(file);
        check(digest(text)===version && text.includes(value(quote)),'参考文稿版本或引文不符，请重新 reading');
        basis.push({path:file,version,quote});
      }
      const prev=t.actions?.findLast(a=>a.kind===kind && a.candidate===mid);
      if(prev && JSON.stringify(prev.basis)===JSON.stringify(basis))return prev;
      return record(t,{kind,candidate:mid,reason,basis});
    }
    if(kind==='scope') {
      const [next,mode,reason]=args;
      check(t && args.length===3,'请指定后续消息、范围判断与理由');
      return record(t,{kind,message:mid,next,mode,reason});
    }
    if(kind==='progress') {
      const [status,category,reason]=args;
      check(t && args.length===3,'请指定讨论、作者消息、进度、分类和理由');
      if(['recorded','done'].includes(status) && ['revision','exception'].includes(category)) {
        const parents=upstream(new Map(threads.map(x=>[x.id,x])),id,mid);
        check(parents.length,'改口或例外尚未登记 relate，请先追溯原决定');
      }
      return record(t,{kind,message:mid,status,category,reason,generation:await generation(root)});
    }
    if(kind==='repair-check') {
      const [signature,status,reason]=args;
      const issue=t?.repairs?.find(i=>i.openedBy===mid);
      check(args.length===3 && issue && issue.signature===signature,'待核验项已变，请重新 briefing');
      return record(t,{kind,issue:mid,signature,status,reason});
    }
    function selectEvidence(proof,refs) {
      if(!refs.length)return proof;
      const basis=[],decisionRefs=[],frames=[];
      let passage;
      while(refs.length) {
        if(refs[0]==='--frame') {
          refs.shift();
          const label=value(refs.shift()),quote=value(refs.shift()),context=passageContext(proof.after,quote);
          check(context,'请唯一引用本选区的语境');
          frames.push({label,quote,context});continue;
        }
        if(refs[0]==='--passage') {
          refs.shift();
          const quote=value(refs.shift()),context=passageContext(proof.after,quote);
          check(!passage && context,'请引用选区内唯一的原句');
          passage={quote,context};continue;
        }
        check(refs.length>=4,'请提供完整的单项证据');
        const [flag,candidate,a,b]=refs.splice(0,4);
        const state=t.reviews[candidate];
        check(state && [proof.candidate,proof.currentCandidate].includes(candidate),'依据不属于原稿或替代稿');
        if(flag==='--material') {
          const ref=state.materials.find(x=>x.path===a && x.quote===b);
          check(ref && !state.materialWarnings.some(w=>w.path===a && w.quote===b),'请先核对绑定的确切引文');
          basis.push({...ref,candidate});
        } else {
          const link=state.links.find(x=>x.thread===a && x.message===b);
          check(flag==='--decision' && link && !state.missing.length,'请核对作者决定和上游');
          decisionRefs.push({candidate,thread:a,message:b,quote:link.quote,fingerprint:decisionFingerprint(link)});
        }
      }
      check(basis.length || decisionRefs.length,'局部正文还需要材料或作者决定');
      check(!frames.length || passage,'语境依据需要 --passage');
      return {...proof,scoped:true,basis,decisionRefs,passage,frames,acceptance:t.adopted?.id??null};
    }
    if(kind==='bind') {
      const [version,reason,...refs]=args;
      const item=t?.verifiedRepairs?.find(i=>i.openedBy===mid);
      check(item && refs.length && digest(await source(t.path))===version,'请核对已修项和正文版本');
      const prior=t.actions.find(a=>a.id===item.proof);
      return record(t,selectEvidence({...prior,version,reason,after:item.currentText,currentCandidate:item.currentCandidate},refs));
    }
    if(kind==='resolve') {
      const start=args.findIndex((a,i)=>i>=3 && ['--material','--decision','--passage','--frame'].includes(a));
      const refs=start<0?[]:args.splice(start);
      const [version,reason,mode='manual',src,msg]=args;
      const matches=t?.repairs?.filter(i=>i.candidate===mid || i.openedBy===mid)??[];
      check(matches.length===1,'请用 acceptedIssues 的 openedBy 精确选择一条待修记录');
      const issue=matches[0];
      mid=issue.candidate;
      check(!issue.materialWarnings.length || issue.evidence && refs.length &&
        [issue.candidate,issue.currentCandidate].every(id=>!t.reviews[id]?.materialWarnings.length),'文稿依据已变化，请先核对并更新 materials');
      const text=await source(t.path), range=locate(t,text);
      check(digest(text)===version && range && text.slice(range.from,range.to)===issue.currentText,
        '请核对现稿版本并重新定位');
      const current=issue.currentText;
      const proof={kind,candidate:mid,version,reason,mode,issue:issue.openedBy,
        signature:issue.signature,before:issue.acceptedText,after:current,currentCandidate:t.adopted?.candidate};
      const changed=current.trim()!==issue.acceptedText.trim();
      if(mode==='manual' || mode==='removed') {
        check((args.length===3 || args.length===2) && changed && !t.adopted &&
          (mode==='removed'?current==='':!!current.trim()),'请先核对手改后的新选区，正文未改不能关闭');
      } else if(mode==='misread') {
        const verdict=t.reviews[t.adopted?.candidate]?.audit;
        const failure=t.actions.find(a=>a.id===issue.openedBy);
        check(args.length===3 && current===issue.acceptedText && t.adopted?.insert===current &&
          verdict?.status==='valid' && t.actions.indexOf(verdict)>t.actions.indexOf(failure) &&
          refs.includes('--passage') && (refs.includes('--decision') || refs.includes('--material')),
          '误读结案须回读未变正文、重新有效复核，并引用局部原句与反证');
        proof.audit=verdict.id;
      } else if(mode==='replacement') {
        const verdict=t.reviews[t.adopted?.candidate]?.audit;
        check(args.length===3 && changed && t.adopted?.insert===current &&
          verdict?.status==='valid' && t.actions.indexOf(verdict)>t.actions.findIndex(a=>a.id===t.adopted.id),
          '请在采纳后复核实际替代稿，正文须变化且复核有效');
        proof.audit=verdict.id;
      } else {
        const sourceThread=threads.find(x=>x.id===src), statement=author(sourceThread,msg);
        const failure=t.actions.find(a=>a.id===issue.openedBy);
        check(args.length===5 && ['decision','keep'].includes(mode) && statement &&
          Date.parse(statement.at)>=Date.parse(failure.at),'请引用问题发现后作者确认的新决定');
        proof.author={thread:src,message:msg,quote:statement.body};
        if(mode==='decision') {
          const state=t.reviews[t.adopted?.candidate];
          check(state?.audit?.status==='valid' && state.evidence!==failure.evidence &&
            state.links.some(d=>d.thread===src && d.message===msg),'须补引新决定并重新复核有效');
          proof.audit=state.audit.id;
        }
      }
      return record(t,selectEvidence(proof,refs));
    }
    if(kind==='relate') {
      const [target,next,mode,reason,flag,part]=args;
      const src=threads.find(s=>s.id===target);
      check((args.length===4||args.length===6&&flag==='--part'&&mode!=='retract') && author(t,mid) && author(src,next) && mid!==next,'需要两条不同的作者消息');
      if(flag)check(uniqueOffset(author(src,next).body,value(part))>=0,'请引用新决定中唯一的原话片段');
      if(mode!=='retract') {
        const a=author(src,next);
        const trace=traceDecision(new Map(threads.map(s=>[s.id,s])),{thread:target,message:next,
          through:next,path:src.path,quote:a.body,at:a.at});
        check(!trace?.edges?.some(e=>e.thread===id && e.next===mid),'决定关系不能成环');
      }
      return record(t,{kind,message:mid,target,next,mode,reason,part});
    }
    const state=uuid.test(mid) && t?.reviews?.[mid];
    check(state,'找不到目标候选');
    const [status,reason,...refs]=args;
    if(kind==='audit') {
      const linked=typeof args.at(-1)==='function'?args.pop():null;
      const prior=[...t.repairs??[],...t.verifiedRepairs??[]].filter(i=>i.candidate===mid);
      const flag=args[2],recheckOf=flag==='--recheck'?args[3]:undefined;
      check(args.length===2||status==='invalid'&&(
        flag==='--new'&&args.length===3||
        flag==='--draft'&&args.length===4&&!prior.length&&args[3]===state.wording||
        flag==='--recheck'&&args.length===4&&prior.some(i=>i.openedBy===recheckOf)),
        '重审同一问题用 --recheck 本候选的openedBy，独立问题用 --new');
      check((state.links.length || state.materials.length || t.messages.find(m=>m.id===mid)?.topics?.length || state.classification==='none' || linked && await linked(root,mid)),'请先补齐候选依据');
      check(status==='pending' || !state.materialWarnings.length,'文稿依据已变化，请先核对并更新 materials，或用 context 核实无关变化。证据未齐先 pending：'+state.materialWarnings.map(x=>x.path).join('、'));
      check(status==='pending' || !state.missing.length,'请用 links 补齐上游决定再确认有效或失效，证据未齐先 pending');
      check(status==='pending' || state.links.every(d=>{
        const items=d.change?.changes??(d.change?[d.change]:[]);
        return items.every(item=>item.later);
      }),'无法验证来源，请标为 pending');
      if(status==='invalid') {
        if(state.audit?.status===status && state.audit.reason===reason &&
           (!flag || (recheckOf??state.audit.id)===(state.audit.recheckOf??state.audit.id)))return state.audit;
        const last=t.actions?.findLast(a=>['accept','redo','undo','reanchor','detach'].includes(a.kind));
        if(!prior.length&&last?.kind==='reanchor'&&last.position.anchor.quote!==state.wording&&
          ['accept','redo'].includes(t.actions.findLast(a=>a.candidate===mid&&['accept','redo','undo'].includes(a.kind))?.kind)) {
          check(flag==='--draft','手改正文与候选不同。只在现稿复发请 issue reopen，勿把正确旧稿判为失效。若候选本身也错，追加 --draft 并逐字引用候选 wording：'+state.wording);
        }
        check(!prior.length||flag,'本候选已有修复记录。同一问题用 --recheck openedBy，独立问题用 --new。请核对 '+prior.map(i=>i.openedBy+' '+i.reason).join('；'));
      }
      return record(t,{kind,candidate:mid,status,reason,...(recheckOf?{recheckOf}:{}),token:state.token,evidence:state.evidence,wording:state.wording,links:state.links.map(d=>
        ({thread:d.thread,message:d.message,through:threads.find(s=>s.id===d.thread)?.messages.at(-1).id,change:d.change}))});
    }
    check(kind==='links' && (status==='linked')===(refs.length>0),'请提供完整依据或未关联分类');
    const decisions=[];
    for(let i=0;i<refs.length;) {
      check(i+4<=refs.length,'请提供完整依据或未关联分类');
      const [thread,message,through,why]=refs.slice(i,i+4);
      i+=4;
      let part;
      if(refs[i]==='--part'){i++;part=value(refs[i++]);}
      const src=threads.find(s=>s.id===thread), a=author(src,message);
      check(a && src.messages.at(-1).id===through && !decisions.some(d=>d.thread===thread && d.message===message),'请核对来源作者、末条消息及重复引用');
      if(part)check(uniqueOffset(a.body,part)>=0,'请唯一引用作者原话');
      decisions.push({thread,message,through,part,reason:why,path:src.path,quote:a.body,at:a.at});
    }
    const previous=t.actions?.findLast(a=>a.kind==='links' && a.candidate===mid);
    if(previous?.status===status && JSON.stringify(previous.decisions)===JSON.stringify(decisions))return previous;
    return record(t,{kind,candidate:mid,status,reason,decisions});
  }
  const write=fn=>(...args)=>withWriter(root,()=>fn(...args));
  return {checkSource,groupImpact:write(groupImpact),saveImpact:write(saveImpact),moveFile:write(moveFile),reading,missingReadings,resumeReading:write(resumeReading),markRead:write(markRead),annotate:write(annotate),create:write(create),pitch:write(pitch),list,get,reply:write(reply),locate,source,record:write(record),
    generation:()=>generation(root),
    respond:opts=>withWriter(root,run=>{
      check((opts.generation??'0')===run,'全库已恢复，请重新 list 核对原稿与讨论，使用新 generation 写回。');
      return respond(opts);
    })};
}

function revisionOf(threads,generation) {
  return digest(JSON.stringify([generation,threads.map(t=>[t.id,t.messages.at(-1).id,t.actions?.at(-1)?.id]).sort()]));
}

module.exports = {policies,directory,readText,publish,traceDecision,upstream,revisionOf,openWork,digest,locate,isPending,positionOf,anchorOf,checkBasis,normalize,note,withWriter,historyDir,assertPennScope};
