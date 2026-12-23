#!/usr/bin/env node
'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const {upstream,revisionOf,openWork,digest,isPending,checkBasis,locate,normalize,note,withWriter,assertPennScope} = require('./penn.cjs');
const {openHistory} = require('./history.cjs');
const {finish,attachSessions,roundBoundary}=require('./session.cjs');
const {filePoints}=require('./points.cjs');
const {begin,annotateFile,respondFile,finishFile,cancelFile}=require('./files.cjs');

const {policies}=require('./penn.cjs');
const memory=require('./understanding.cjs');
const usage = [
  'node review.cjs map <作品根目录>',
  'node review.cjs opening <作品根目录> <空章路径> <version> <generation> <试写理由>',
  'node review.cjs pitch <作品根目录> <路径> <version> <generation> <唯一连续原文> <改稿理由>',
  'node review.cjs issues <作品根目录> [问题ID]',
  'node review.cjs issue <作品根目录> <memoryCursor> new open <问题> <候选> [--correction key] [--repair openedBy] [--impact issueId] [--topic 主题]',
  'node review.cjs issue <作品根目录> <memoryCursor> <问题ID> <carry|defer|resolve|manual|keep|reopen|partial> <理由> <候选> [partial 时已修片段 | 首稿 keep 时 --author 作者消息]',
  'node review.cjs replacement <作品根目录> <memoryCursor> <新版候选> link <解决事项> <旧候选> <遗留事项>',
  'node review.cjs retain <作品根目录> <memoryCursor> <主题> refresh <核对理由>',
  'node review.cjs retain <作品根目录> <memoryCursor> <主题> reword <等义理由> <新表述>',
  'node review.cjs premise <作品根目录> <memoryCursor> <候选> <confirmed|uncertain|invalid|pending|retain> <理由> <主题>',
  'node review.cjs inspect <作品根目录> <memoryCursor> <候选> <partial|checked> <范围与下一步>',
  'node review.cjs delivery <作品根目录> <memoryCursor> <新版候选> <verified|keep|defer|reject|both|select|clarify> <理由> [作者末条消息] [选中候选]',
  'node review.cjs coverage <作品根目录> [候选ID]',
  'node review.cjs premises <作品根目录> <memoryCursor> <候选ID> <linked|none|uncertain> <理由> [--topic 主题ID 修订ID 说明]... ',
  'node review.cjs corrections <作品根目录>',
  'node review.cjs correction <作品根目录> <memoryCursor> <key> <pending|revise|valid|invalid|unrelated|repaired> <理由>',
  'node review.cjs reread <作品根目录> <memoryCursor> <候选ID> <safe|loss|unrelated|recheck> <理由> [--test setup|echo|parallel|coincidence <反证或替代解释>] <已精读路径...>',
  'node review.cjs echo <作品根目录> <memoryCursor> <key> <safe|loss|unrelated|recheck> <理由>',
  'node review.cjs lead <作品根目录> <memoryCursor> [--batch] <key> <unrelated|recheck> <理由> ...',
  'node review.cjs understanding <作品根目录> [主题ID]',
  'node review.cjs understand <作品根目录> <memoryCursor> <new|主题ID> <fact|knowledge|speech|intent|preference|inference|question|handoff> <范围> <判断> <下一处> <理由> [--quote 路径 版本 引文] [--author 讨论 作者消息 末条] [--uses 主题ID] [--watch 线索] [--entity 类型 名称 别名列表] [--author-part 讨论 作者消息 末条 原话片段] [--observation 候选ID 类型 理由] [--correction key] [--relation supports|refutes|limits|except|replaces|questions 主题ID] [--impact issueId] [--repair openedBy] [--candidate 候选ID] [--choice 候选ID] [--reading 路径]',
  'node review.cjs understand <作品根目录> <memoryCursor> <主题ID> withdraw <理由>',
  'node review.cjs list <作品根目录> [相对路径.md] [--all]',
  'node review.cjs draft <作品根目录> <路径> <候选ID> [offset]',
  'node review.cjs briefing <作品根目录> [--summary|--handoff]',
  'node review.cjs group-impact <作品根目录> <章节> <cursor> <问题名|-> <归组理由> <key>...',
  'node review.cjs impact <作品根目录> <章节> <cursor> <key> <pending|revise|verified|fixed|misread|kept|withdrawn|superseded|deferred> <理由>',
  'node review.cjs inventory <作品根目录> [--reading]',
  'node review.cjs reading <作品根目录> <路径> [--text]',
  'node review.cjs mark-read <作品根目录> <路径> <cursor> <skim|partial|close|checked> <行号> <理解与未决> [--depends 路径 版本]... [--snapshot] [--settle] [--condition 路径 版本 条件] [--drop-dependency 路径 理由]',
  'node review.cjs move-file <作品根目录> <原路径> <新路径> <新版本> <确认理由> [--reuse 旧名新稿版本]',
  'node review.cjs context <作品根目录> <revision> <批注> <候选> <路径> <原版本> <现版本> <引文> <unrelated|recheck> <理由> [openedBy]',
  'node review.cjs resume-reading <作品根目录> <原路径> <新路径> <新cursor> <旧记录ID> <确认理由>',
  'node review.cjs scope <作品根目录> <revision> <讨论> <原作者消息> <后来作者消息> <unrelated|recheck> <理由>',
  'node review.cjs trace <作品根目录> <讨论> <作者消息>',
  'node review.cjs inbox <作品根目录> [--all|--unread]',
  'node review.cjs progress <作品根目录> <revision> <讨论> <作者消息> <read|understood|recorded|pending|done> <decision|revision|exception|preference|proposal|unrelated|unclear> <理由>',
  'node review.cjs materials <作品根目录> <revision> <讨论> <候选> <修订理由> [路径 版本 引文]...',
  'node review.cjs resolve <作品根目录> <revision> <讨论> <openedBy> <正文版本> <关闭理由> <replacement|manual|removed|decision|keep|misread> [来源讨论 作者消息] [--material 候选 路径 引文] [--decision 候选 来源讨论 作者消息] [--passage 选区内引文] [--frame 语境名 选区内引文]',
  'node review.cjs bind <作品根目录> <revision> <讨论> <openedBy> <正文版本> <理由> [--material 候选 路径 引文] [--decision 候选 来源讨论 作者消息] [--passage 选区内引文] [--frame 语境名 选区内引文]',
  'node review.cjs repair-check <作品根目录> <revision> <讨论> <openedBy> <signature> <pending|invalid|revise> <理由>',
  'node review.cjs relate <作品根目录> <revision> <旧讨论> <旧消息> <新讨论> <新消息> <replace|amend|limit|retract> <范围和理由> [--part 新消息唯一原话]',
  'node review.cjs links <作品根目录> <revision> <讨论> <候选> <linked|none|missing|unchecked> <理由> [来源讨论 作者消息 末条 影响 [--part 唯一原话]]...',
  'node review.cjs audit <作品根目录> <revision> <讨论> <候选> <valid|invalid|pending> <理由> [--recheck openedBy|--new|--draft 候选全文]',
  'node review.cjs impacts <作品根目录> [来源批注ID [作者消息ID] | --file 路径] [--all]',
  'node review.cjs respond <作品根目录> <批注id> <末条消息id> <版本> <question|answer|candidate> <正文> [--file 作品内路径.md] [--generation 本轮标识] [--defer-candidate] [--reviewed revision] [--basis 路径 引文]... [--decision 来源批注ID 作者消息ID 已读末条ID 影响说明]... [--decision-part 讨论 作者消息 末条 原话片段 说明] [--topic 主题ID 修订ID 影响说明] [--creation polish|narrative|proposal] [--replaces 旧候选 解决事项 遗留事项]',
  'node review.cjs begin <库根目录> <库内路径.md> --generation 标识',
  'node review.cjs finish-file <库根目录> <库内路径.md> <aiFrom> <摘要> --generation 标识 --title 标题 --from 起点 --replies 回应ID,回应ID',
  'node review.cjs cancel-file <库根目录> <库内路径.md> <aiFrom> --generation 标识',
  'node review.cjs points <库根目录> [库内路径] [--follow | --until 快照ID或含时区的时间]',
  'node review.cjs timeline <库根目录> [相对路径.md] [--follow | --until 快照ID或含时区的时间]',
  'node review.cjs round <库根目录> --generation <本轮标识>',
  'node review.cjs finish <库根目录> <回应前的快照ID> <摘要> --generation <本轮标识> [--title 标题 --from 上轮结束ID --replies 回应ID,回应ID]',
  'node review.cjs at <库根目录> <快照ID或含时区的时间> [相对路径.md]',
  'node review.cjs compare <库根目录> <早期快照> <后期快照或now> <相对路径.md>',
].join('\n');

function resolvePoint(entries, query) {
  const index = entries.findIndex(entry=>entry.id===query);
  if (index!==-1) return index;
  const time = Date.parse(query);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(query) || !Number.isFinite(time))
    throw new Error('找不到这个快照。请使用完整 ID 或含时区的 ISO 时间');
  for (let i=entries.length-1;i>=0;i--) if (Date.parse(entries[i].at)<=time) return i;
  throw new Error('该时刻还没有快照');
}

// Message and action chains are immutable. Their heads also catch discussion-only changes.
function heads(threads) {
  return threads.map(t=>({id:t.id,path:t.path,message:t.messages.at(-1).id,
    action:t.actions?.at(-1)?.id ?? null})).sort((a,b)=>a.id.localeCompare(b.id));
}

async function timeline(root, history, entries, args,flat=false) {
  if(args[1]==='--follow') {
    if(args.length!==2)throw Error(usage);
    const file=note(args[0]),paths=new Set([file]),moves=[];
    for(const t of await history.currentThreads()) if(t.path===file) {
      for(const a of t.actions??[]) if(a.kind==='relocate' && a.owner) {
        const old=path.posix.join(t.workRoot??'',a.from);
        paths.add(old);
        moves.push({thread:t.id,from:old,to:path.posix.join(t.workRoot??'',a.to),at:a.at,reason:a.reason});
      }
    }
    const segments=[];
    for(const name of paths)segments.push({path:name,...await timeline(root,history,entries,[name],flat)});
    return {path:file,moves,segments};
  }
  const until = args.indexOf('--until');
  if (until>=0) {
    if (until+2!==args.length) throw new Error(usage);
    entries = entries.slice(0,resolvePoint(entries,args[until+1])+1);
    args = args.slice(0,until);
  }
  if (args.length>1) throw new Error(usage);
  if(flat) {
    const points=await filePoints(root,history,entries);
    return {points:args.length?points.filter(p=>p.path===args[0]):points};
  }
  entries=await attachSessions(root,entries);
  if (!args.length) return {snapshots:entries};
  const file = note(args[0]), snapshots = [];
  let previous = null, previousHeads = '[]', previousHash;
  for (const entry of entries) {
    const snap = await history.read(entry.id);
    const hash = snap.files[file] ?? null;
    const nextHeads = previousHash===snap.threads ? previousHeads :
      JSON.stringify(heads((await history.threads(snap)).filter(t=>t.path===file)));
    const textChanged = hash!==previous, discussionChanged = nextHeads!==previousHeads;
    if (textChanged || discussionChanged)
      snapshots.push({...entry,exists:hash!==null,textChanged,discussionChanged});
    previous = hash;
    previousHash = snap.threads;
    previousHeads = nextHeads;
  }
  return {path:file,snapshots};
}

function state(snapshot,file,manuscript,all) {
  const exists = manuscript!==null;
  const threads = all.filter(t=>t.path===file).map(t=>({...t,current:exists?locate(t,manuscript):null}));
  return {snapshot,path:file,exists,version:exists?digest(manuscript):null,manuscript,threads};
}

// Never use current files or today's conversation as a fallback for a missing past file.
async function at(history,entry,file) {
  if (file!==undefined) note(file);
  const snap = await history.read(entry.id);
  const threads = await history.threads(snap);
  if (file===undefined)
    return {snapshot:entry,folders:snap.folders,files:Object.keys(snap.files),threads:heads(threads)};
  const hash = snap.files[file];
  const manuscript = hash ? normalize((await history.bytes(hash)).toString('utf8')) : null;
  return state(entry,file,manuscript,threads);
}

async function current(history,root,file) {
  const text = await openWork(root).source(file).catch(error=>{
    if (error.code==='ENOENT') return null;
    throw error;
  });
  return state('now',file,text,await history.currentThreads());
}

async function readHistory(command,root,args) {
  const history = openHistory(root,openWork);
  const entries = await history.list();
  if (command==='timeline'||command==='points') return timeline(root,history,entries,args,command==='points');
  if (command==='at' && (args.length===1 || args.length===2))
    return at(history,entries[resolvePoint(entries,args[0])],args[1]);
  if (command!=='compare' || args.length!==3) throw new Error(usage);
  const [from,to,file] = args;
  const before = await at(history,entries[resolvePoint(entries,from)],file);
  const after = to==='now' ? await current(history,root,file) :
    await at(history,entries[resolvePoint(entries,to)],file);
  return {textChanged:before.manuscript!==after.manuscript,
    discussionChanged:JSON.stringify(heads(before.threads))!==JSON.stringify(heads(after.threads)),
    before,after};
}

// Never infer consent to capture the whole vault from leftover history.
// The project uses Obsidian's default config folder. Missing settings
// mean that the skill can still respond but cannot start a new round.
async function config(root,...parts) {
  let file=root;
  try {
    for(const part of ['','.obsidian',...parts]) {
      file=path.join(file,part);
      const st=await fs.lstat(file);
      if(st.isSymbolicLink()||!(part===parts.at(-1)?st.isFile():st.isDirectory()))
        throw Error('不能从链接或无效路径读取时光机设置。');
    }
    return JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,''));
  } catch(e) {
    if(e.code==='ENOENT')return undefined;
    throw e;
  }
}

async function enabled(root,legacy=false) {
  const settings=await config(root,'plugins','penn','data.json');
  // Older headless clients may have a timeline without a settings file.
  // An explicit opt-out always takes priority, including for old clients.
  if(settings?.history!==true && !(legacy&&settings===undefined))return false;
  const active=await config(root,'community-plugins.json');
  return active===undefined||(Array.isArray(active)&&active.includes('penn'));
}

// An excerpt is a starting point for reading, not a reconstruction of
// every change in a chapter. Use compare on the two exact IDs for context.
function excerpt(s,index=0) {
  if(s===null)return null;
  let start=Math.max(0,index-36),end=Math.min(s.length,start+170);
  if(start>0 && /[\uDC00-\uDFFF]/.test(s[start]))start--;
  if(end<s.length && /[\uDC00-\uDFFF]/.test(s[end]))end++;
  return (start?'…':'')+s.slice(start,end)+(end<s.length?'…':'');
}

async function intervalChanges(history,base,current,points) {
  const changes=[],folders=[],discussions=[];
  const edited=new Map();
  for(const point of points)for(const [file,hash] of Object.entries(point.edited??{}))
    edited.set(file,{id:point.id,hash});
  for(const file of new Set([...Object.keys(base.files),...Object.keys(current.files)])) {
    const before=Object.hasOwn(base.files,file)?base.files[file]:null;
    const after=Object.hasOwn(current.files,file)?current.files[file]:null;
    if(before===after)continue;
    const info={path:file,kind:!before?'add':!after?'remove':'edit'};
    const editor=edited.get(file);
    if(editor?.hash===after)info.editorPoint=editor.id;
    if(/\.(md|txt)$/i.test(file)) {
      const read=async key=>key?normalize((await history.bytes(key)).toString('utf8')):null;
      const [a,b]=await Promise.all([read(before),read(after)]);
      let i=0;
      while(i<a?.length && a[i]===b?.[i])i++;
      info.before=excerpt(a,i);
      info.after=excerpt(b,i);
      if(a===b)info.formatOnly=true;
    }
    changes.push(info);
  }
  const earlier=new Set(base.folders),later=new Set(current.folders);
  for(const path of earlier)if(!later.has(path))folders.push({kind:'remove',path});
  for(const path of later)if(!earlier.has(path))folders.push({kind:'add',path});
  if(base.threads!==current.threads) {
    const key=t=>JSON.stringify([t.workRoot,t.id]);
    const prev=new Map((await history.threads(base)).map(t=>[key(t),t]));
    for(const t of await history.threads(current)) {
      const old=prev.get(key(t));
      prev.delete(key(t));
      const seen=new Set([...(old?.messages??[]),...(old?.actions??[])].map(m=>m.id));
      const messages=t.messages.filter(m=>!seen.has(m.id))
        .map(({id,role,kind,body})=>({id,role,kind,body:excerpt(body)}));
      const actions=(t.actions??[]).filter(a=>!seen.has(a.id)&&a.kind!=='move')
        .map(({id,kind,candidate,body})=>({id,kind,candidate,body:body?excerpt(body):undefined}));
      if(messages.length||actions.length||old?.path!==t.path)
        discussions.push({workRoot:t.workRoot,path:t.path,id:t.id,messages,actions,adopted:t.adopted?.candidate??null});
    }
    for(const {workRoot,path,id} of prev.values())discussions.push({workRoot,path,id,removed:true});
  }
  return {changes,folders,discussions};
}

async function round(root,generation) {
  if(!await enabled(root))return {enabled:false,reason:'此库未启用全库时光机。'};
  const history=openHistory(root,openWork);
  if(!(await history.list()).length)return {enabled:false,reason:'此库尚无留稿。'};
  return withWriter(root,async current=>{
    if(generation!==current)throw Error('全库已恢复，请重新 list 核对 generation。');
    // Obsidian may not have reached its idle checkpoint yet. Deduplicate
    // unchanged disk state and save a precise boundary before any AI reply.
    const snapshot=await history.capture('回应前留稿');
    const entries=await history.list();
    const reference=await roundBoundary(root,entries);
    const points=entries.slice(Number(reference.from));
    const evidence=await intervalChanges(history,await history.read(reference.from),snapshot,points);
    if(entries.at(-1)?.id!==snapshot.id || !await history.matches(snapshot) ||
       (await history.list()).at(-1)?.id!==snapshot.id)
      throw Error('读取期间出现其他变化，请重新核对本轮范围。');
    return {enabled:true,generation,...reference,aiFrom:snapshot.id,points,...evidence};
  });
}

function finishOptions(args) {
  if(args.length<2||args.length%2)throw Error(usage);
  const options={},fields=new Map([['--generation','generation'],['--title','title'],
    ['--from','from'],['--replies','replies']]);
  for(let i=0;i<args.length;i+=2) {
    const key=fields.get(args[i]);
    if(!key||Object.hasOwn(options,key)||!args[i+1].trim())throw Error(usage);
    options[key]=args[i+1];
  }
  if(!options.generation || (!options.title&&(options.from||options.replies)))throw Error(usage);
  if(options.replies)options.replies=options.replies.split(',');
  return options;
}

async function endRound(root,args) {
  const options=finishOptions(args.slice(2));
  if(!await enabled(root,!options.title))throw Error('此库未启用全库时光机，无法记录新轮次。');
  const history=openHistory(root,openWork);
  if(!(await history.list()).length)throw Error('库中尚无留稿，请先在 Obsidian 启用时光机。');
  return finish(root,history,args[0],args[1],options.generation,withWriter,options);
}

async function fileCommand(command,root,args) {
  const file=note(args[0]);
  if(command==='cancel-file') {
    if(args.length!==4||args[2]!=='--generation'||!args[3])throw Error(usage);
    return cancelFile(root,file,args[1],args[3]);
  }
  const history=openHistory(root,openWork);
  if(command==='begin') {
    if(args.length!==3||args[1]!=='--generation'||!args[2])throw Error(usage);
    if(!await enabled(root))return {enabled:false,reason:'此库未启用全库时光机。'};
    if(!(await history.list()).length)return {enabled:false,reason:'此库尚无留稿。'};
    return begin(root,history,file,args[2],intervalChanges);
  }
  const options=finishOptions(args.slice(3));
  if(!options.title||!options.from||!options.replies)throw Error(usage);
  if(!await enabled(root))throw Error('此库未启用全库时光机，无法写入篇目摘要。');
  return finishFile(root,history,file,args[1],args[2],options);
}

// A vault may have been moved only at the root while a nested work still
// uses its previous data directory. Never mistake that for an empty work.
// Check directory names only, without entering hidden stores or links.
async function checkWorks(dir,inventory,base=dir) {
  for(const entry of await fs.readdir(dir,{withFileTypes:true})) {
    const name=entry.name;
    if(name==='.penn-migration.lock')
      throw Error('发现未完成的安装。请关闭该库后用 penn-setup 检查安装状态。');
    if(name==='.penn' && (entry.isSymbolicLink() || !entry.isDirectory()))
      throw Error('请使用真实的 .penn 目录。');
    if(name.startsWith('.') || entry.isSymbolicLink()) continue;
    const file=path.join(dir,name);
    if(entry.isDirectory()) await checkWorks(file,inventory,base);
    else if(inventory && entry.isFile() && /\.md$/i.test(name))
      inventory.push(path.relative(base,file).split(path.sep).join('/'));
  }
}

// Reverse lookup uses the existing message log. No index to rebuild on restore.
async function inbox(work,args) {
  if(args.length>1 || args.length && !['--all','--unread'].includes(args[0])) throw Error(usage);
  const generation=await work.generation();
  const {threads,warnings}=await work.list();
  const items=[],counts={};
  for(const t of threads) {
    const marks=new Map();
    for(const a of t.actions??[]) if(a.kind==='progress') marks.set(a.message,a);
    for(const m of t.messages) {
      if(m.role!=='author') continue;
      const mark=marks.get(m.id);
      const status=!mark?'unread':mark.generation!==generation?'recheck':mark.status;
      counts[status]=(counts[status]??0)+1;
      if(args[0]==='--unread' ? !['unread','recheck'].includes(status) :
          status==='done' && args[0]!=='--all') continue;
      items.push({thread:t.id,path:t.path,message:m.id,at:m.at,body:m.body,status,
        category:mark?.category,reason:mark?.reason,previous:status==='recheck'?mark.status:undefined});
    }
  }
  if(generation!==await work.generation()) throw Error('读取期间全库已恢复，请重查进度');
  return {generation,revision:revisionOf(threads,generation),warnings,counts,
    items:items.sort((a,b)=>a.at.localeCompare(b.at) || a.message.localeCompare(b.message))};
}

async function impacts(work,args) {
  const all=args.includes('--all');
  args=args.filter(a=>a!=='--all');
  const file=args[0]==='--file' ? note(args[1]) : undefined;
  if(file && args.length!==2) throw Error(usage);
  const [threadId,messageId]=file?[]:args;
  if(args.length>2) throw Error(usage);
  const generation=await work.generation();
  const {threads,warnings}=await work.list(undefined,{reviewDecisions:true});
  const results=[];
  for(const file of new Set(threads.map(t=>t.path))) {
    try {await work.checkSource(file);}
    catch {warnings.push(file+' · 批注原文缺失或无法读取');}
  }
  const unlinkedCandidates=[],acceptedIssues=threads.flatMap(t=>(t.repairs??[]).filter(i=>
    !file || [i.candidate,i.currentCandidate].some(id=>t.reviews?.[id]?.materials.some(b=>b.path===file))));
  const source=threads.find(t=>t.id===threadId);
  if(threadId && !source) warnings.push('来源批注未找到，请核对作品目录与标识');
  if(messageId && source && !source.messages.some(m=>m.id===messageId && m.role==='author'))
    warnings.push('未找到该作者消息，请核对来源批注和消息标识');
  for(const t of threads) for(const m of t.messages) {
    if(m.kind!=='candidate') continue;
    const {links,missing,materials,materialWarnings,audit,needsReview,classification,reason,evidenceChanged,previousAudit,wording}=t.reviews[m.id];
    if(file && !materials.some(b=>b.path===file)) continue;
    if(!links.length) {
      unlinkedCandidates.push({thread:t.id,path:t.path,candidate:m.id,classification,reason});
      if(!materials.length && !needsReview && !all)continue;
    }
    const matches=links.filter(d=>!threadId || d.thread===threadId && (!messageId || d.message===messageId) ||
      d.upstream?.some(e=>e.required && e.thread===threadId && (!messageId || e.message===messageId)) ||
      d.change?.edges?.some(e=>e.thread===threadId && (!messageId || e.next===messageId)));
    if((threadId && !matches.length) || (!file && !threadId && !all && !needsReview)) continue;
    const scoped=threadId && links.some(d=>d.change) ? needsReview && matches.some(d=>d.change) : needsReview;
    const changed=matches.filter(d=>d.change);
    results.push({path:t.path,thread:t.id,candidate:m.id,body:m.body,topics:m.topics,creation:m.creation,
      adopted:t.adopted?.candidate===m.id,acceptedText:t.adopted?.candidate===m.id?t.adopted.insert:undefined,
      trial:t.trials?.[m.id],lastAction:t.actions?.filter(a=>a.candidate===m.id &&
        ['accept','undo','redo','edit'].includes(a.kind)).at(-1)?.kind,
      needsReview:scoped || materialWarnings.length>0,materials,materialWarnings,missing,audit,previousAudit,evidenceChanged,wording,links:threadId || all || !changed.length ? matches : changed});
  }
  if(messageId && !results.length) warnings.push('请按来源讨论或最初引用的作者消息查询。跨讨论改口需先登记 relate。');
  // Reading completion is a claim. Compare it with current decision and repair evidence.
  const checks=[];
  if(all) {
    const index=new Map(threads.map(t=>[t.id,t]));
    for(const t of threads) {
      const marks=new Map((t.actions??[]).filter(a=>a.kind==='progress').map(a=>[a.message,a]));
      for(const mark of marks.values()) {
        const match=d=>d.thread===t.id && d.message===mark.message;
        const affected=results.filter(r=>r.links.some(d=>match(d) ||
          d.upstream?.some(e=>e.required && match(e)) ||
          d.change?.edges?.some(e=>e.thread===t.id && e.next===mark.message)));
        const missingRelation=['revision','exception'].includes(mark.category) &&
          !upstream(index,t.id,mark.message).length;
        checks.push({thread:t.id,message:mark.message,status:mark.generation===generation?mark.status:'recheck',
          missingRelation,affected:affected.map(r=>({thread:r.thread,candidate:r.candidate,
            review:r.needsReview?'pending':r.audit?.status??'not-audited',
            repairs:acceptedIssues.filter(i=>i.thread===r.thread).map(i=>({issue:i.openedBy,status:i.status}))}))});
      }
    }
  }
  if(generation!==await work.generation()) throw Error('读取期间全库已恢复，请重新查询');
  return {generation,revision:revisionOf(threads,generation),results,unlinked:unlinkedCandidates.length,unlinkedCandidates,acceptedIssues,verifiedRepairs:all?threads.flatMap(t=>(t.verifiedRepairs??[]).filter(i=>!file || [i.candidate,i.currentCandidate].some(id=>t.reviews?.[id]?.materials.some(b=>b.path===file)))):undefined,warnings,checks:all?checks:undefined,
    authors:all?threads.flatMap(t=>t.messages.filter(m=>m.role==='author').map(m=>
      ({thread:t.id,path:t.path,message:m.id,at:m.at,body:m.body}))).sort((a,b)=>a.at.localeCompare(b.at)):undefined};
}

async function main([command,root,...args]) {
  if (!root) throw new Error(usage);
  root=path.resolve(root);
  await assertPennScope(root);
  if(['reread','echo','issue','issues','replacement','retain','premise','inspect','delivery','premises','coverage','understand','understanding','corrections','correction','lead'].includes(command)) {
    const writing=['reread','echo','issue','replacement','retain','premise','inspect','delivery','premises','understand','correction','lead'].includes(command);
    const query=async()=>{
      const inv=await main(['inventory',root,'--reading']);
      if(writing)return memory.change(root,inv,args,command);
      if(args.length>1)throw Error(usage);
      const {threads,warnings}=await openWork(root).list(undefined,{reviewDecisions:true});
      const {cursor,items,events,queue,coverage}=await memory.understanding(root,inv,threads);
      if(command==='issues') {
        const issues=coverage.issues.filter(i=>!args.length||i.id===args[0]);
        if(args.length&&!issues.length)throw Error('找不到写作问题');
        return {memoryCursor:cursor,issues,history:events.filter(e=>e.operation==='issue'&&(!args.length||e.key===args[0])),warnings:[...inv.warnings,...warnings]};
      }
      if(command==='coverage') {
        const history=events.filter(e=>e.operation==='echo'?(!args.length||e.subject===args[0]):
          ['reread','replacement','premises','premise','inspect','delivery'].includes(e.operation) && (!args.length||e.key===args[0]));
        const data=args.length?{candidate:coverage.candidates.find(r=>r.candidate===args[0])}:coverage;
        if(args.length&&!data.candidate)throw Error('找不到候选');
        return {memoryCursor:cursor,...data,history,warnings:[...inv.warnings,...warnings]};
      }
      if(command==='corrections')return {memoryCursor:cursor,...queue,history:events.filter(e=>e.operation==='correction'),warnings:[...inv.warnings,...warnings]};
      const selected=x=>!args.length || x.topic===args[0] || x.subject===args[0];
      return {memoryCursor:cursor,items:items.filter(selected),history:events.filter(selected),warnings:[...inv.warnings,...warnings]};
    };
    return writing?annotateFile(root,query):query();
  }
  if(command==='briefing') {
    if(args.length && !(args.length===1&&args[0]==='--summary'))throw Error(usage);
    const work=openWork(root);
    const inventory=await main(['inventory',root,'--reading']);
    const messages=await inbox(work,[]);
    const review=await impacts(work,['--all']);
    const {generation,files,missingThreads,missingReadings}=inventory;
    const {threads,warnings:threadWarnings}=await work.list(undefined,{reviewDecisions:true});
    const model=await memory.understanding(root,inventory,threads);
    const identityAlerts=[];
    const texts=new Map();
    for(const t of threads) {
      if(!texts.has(t.path))texts.set(t.path,await work.source(t.path).catch(()=>null));
      const text=texts.get(t.path);
      if(text===null || locate(t,text))continue;
      const matches=files.filter(r=>r.path!==t.path && r.reading?.version===(t.position?.version??t.version)).map(r=>r.path);
      identityAlerts.push({thread:t.id,path:t.path,currentVersion:digest(text),matches,reason:'批注无法定位，核对改写或旧名复用'});
    }
    for(const row of files)if(row.reading?.status==='changed' && !identityAlerts.some(a=>a.path===row.path)) {
      const matches=files.filter(r=>r.path!==row.path && r.reading?.version===row.reading.last.version).map(r=>r.path);
      if(matches.length)identityAlerts.push({path:row.path,currentVersion:row.reading.version,matches,reason:'旧版本在其他路径出现，请核对副本或旧名复用'});
    }
    const doneWithoutReply=threads.filter(t=>{
      const last=t.messages.at(-1);
      if(last.role!=='author')return false;
      const mark=t.actions?.findLast(a=>a.kind==='progress'&&a.message===last.id);
      return mark?.generation===generation&&mark.status==='done';
    }).map(t=>t.id);
    const discussions=threads.map(t=>({path:t.path,thread:t.id,quote:t.position?.anchor?.quote??t.anchor.quote,
      latest:t.messages.at(-1).id,pending:isPending(t),adopted:t.adopted?.candidate}));
    if(revisionOf(threads,await work.generation())!==review.revision)throw Error('讨论变化，请重新 briefing');
    if(generation!==review.generation || messages.revision!==review.revision)
      throw Error('接手期间讨论或恢复批次变化，请重新 briefing');
    const warnings=[...new Set([...identityAlerts.map(i=>i.path+' · '+i.reason),...threadWarnings,...inventory.warnings,...messages.warnings,...review.warnings,
      ...missingThreads.map(t=>t.path+' · 批注原文缺失 '+t.thread)])];
    const outstanding=files.flatMap(r=>(r.reading?.dependencyChanges??[]).map(c=>
      ({chapter:r.path,cursor:r.reading.cursor,...c})));
    const grouped=new Map();
    for(const item of outstanding) {
      const id=JSON.stringify([item.chapter,item.group??item.issueId]);
      if(!grouped.has(id))grouped.set(id,{chapter:item.chapter,
        question:item.group??item.condition??('核对 '+item.path+' 经 '+item.from+' 的引用'),evidence:[]});
      grouped.get(id).evidence.push(item);
    }
    const impactGroups=[...grouped.values()];
    const authorChecks=review.unlinkedCandidates.filter(r=>r.classification!=='none');
    const priorities=[
      ...authorChecks.map(r=>({...r,task:'清查作者决定关联（links，与作品理解 premises 分开）'})),
      ...model.queue.open.map(j=>({task:j.next,path:j.path,key:j.key,candidate:j.candidate,review:j.audit,fresh:j.fresh,previous:j.previous})),
      ...model.coverage.rereadChecks.map(e=>({task:'将旧稿放回已精读场景，反查隐性照应和潜台词',...e})),
      ...model.coverage.echoChecks.map(e=>({task:'对读原句、候选和跨章照应',...e})),
      ...model.coverage.openIssues.map(i=>({task:'跟进写作问题',...i})),
      ...model.coverage.candidates.filter(r=>r.missingDecisions.length).map(r=>({task:'核对作者决定范围和缺失上游',candidate:r.candidate,missing:r.missingDecisions})),
      ...model.coverage.toInspect.map(candidate=>({task:'清查候选理解依据',candidate})),
      ...model.coverage.deliveries.filter(d=>!['kept','verified','manual','superseded','rejected'].includes(d.status)).map(d=>({task:'跟进替代稿',...d})),
      ...identityAlerts.map(i=>({...i,task:'核对身份'})),
      ...model.items.filter(i=>i.status==='recheck').map(i=>({topic:i.topic,task:'重审理解',reasons:i.reasons,changes:i.changes})),
      ...missingThreads.map(t=>({path:t.path,task:'核对改名和批注去向',matches:t.matches})),
      ...files.filter(r=>['changed','recheck'].includes(r.reading?.status)).map(r=>({
        path:r.path,task:'重读文稿',line:r.reading.possibleLine??r.reading.last?.line})),
      ...review.acceptedIssues.map(i=>({path:i.path,task:i.reviewStatus,openedBy:i.openedBy,quote:i.currentText})),
      ...impactGroups.map(i=>({path:i.chapter,task:'核对下游影响',question:i.question,keys:i.evidence.map(e=>e.key)}))
    ];
    const handoff={current:model.items.filter(i=>i.status==='current' && !['question','handoff'].includes(i.kind)),
      recheck:model.items.filter(i=>i.status==='recheck'),
      questions:model.items.filter(i=>i.kind==='question' && i.status==='current'),
      notes:model.items.filter(i=>i.kind==='handoff' && i.status==='current'),
      outdated:model.items.filter(i=>['question','handoff'].includes(i.kind) && i.status==='recheck')
        .map(i=>({topic:i.topic,reasons:i.reasons,changes:i.changes})),
      live:[...model.model.index.values()].filter(x=>['impact','repair'].includes(x.kind)),
      issues:model.coverage.issues,corrections:model.queue,coverage:model.coverage,
      leads:model.items.filter(i=>i.hits.length || i.related.length || i.links.length || i.dismissed.length)
        .map(i=>({topic:i.topic,hits:i.hits,related:i.related,links:i.links,dismissed:i.dismissed})),
      choices:model.model.choices,
      affected:model.affected,
      unread:files.filter(f=>f.reading?.status==='unread').map(f=>f.path)};
    // Counts overlap. A superseded delivery may still need an evidence check.
    const candidates=review.results.filter(r=>r.needsReview);
    const blankChapters=files.filter(f=>f.profile?.scene&&f.reading?.closeReading?.endLine===0).map(f=>f.path);
    const blank=new Set(blankChapters);
    const readable=files.filter(f=>!blank.has(f.path));
    const closePending=readable.filter(f=>!f.reading?.closeReading?.complete);
    const readingQueue=readable.flatMap(({path,profile,reading:r})=>{
      if(!profile||profile.read==='consult')return [];
      const close=profile.read==='close';
      if(close?r?.closeReading.complete:['checked','close'].includes(r?.status))return [];
      return [{path,mode:profile.read,status:r?.status??'unavailable',
        through:r?.closeReading.through,endLine:r?.closeReading.endLine}];
    });
    const summary={
      readingQueue,blankChapters,
      scope:inventory.scope,manuscript:policies.getStore()?.progress(files),
      awaitingChoice:model.coverage.candidates.filter(r=>r.awaitingChoice)
        .map(({path,thread,candidate})=>({path,thread,candidate})),
      closeReading:{total:readable.length,complete:readable.length-closePending.length,
        remaining:closePending.map(f=>({path:f.path,status:f.reading?.status??'unavailable',...f.reading?.closeReading}))},
      untestedLosses:model.coverage.untestedLosses,
      rereadChecks:model.coverage.rereadChecks,
      echoChecks:model.coverage.echoChecks,
      priorities:priorities.length,toInspect:model.coverage.toInspect,
      openIssues:model.coverage.openIssues.map(i=>i.id),
      repairs:review.acceptedIssues.map(i=>i.openedBy),
      pending:discussions.filter(t=>t.pending&&!doneWithoutReply.includes(t.thread)).map(t=>t.thread),
      doneWithoutReply,
      inbox:messages.items.map(i=>i.message),
      missingRelations:review.checks.filter(i=>i.missingRelation).map(i=>i.message),
      audit:candidates.map(r=>r.candidate),authorChecks:authorChecks.map(r=>r.candidate),unlinked:review.unlinkedCandidates.map(({candidate,classification})=>({candidate,classification})),
      missingReadings:missingReadings.length,unreadFiles:handoff.unread.length,
      questions:handoff.questions.length,warnings:warnings.length
    };
    if(inventory.scope){
      // Chapter order and live decisions are independent of free-form handoff notes.
      const chapters=new Map(summary.manuscript.chapters.map(ch=>{
        ch.accepted=[];
        ch.awaitingChoice=[];
        return [ch.path,ch];
      }));
      for(const row of model.coverage.candidates){
        const chapter=chapters.get(row.path);
        if(!chapter)continue;
        if(row.awaitingChoice)chapter.awaitingChoice.push(row.candidate);
        if(!row.adopted)continue;
        const {original,accepted,current,location}=row.prose;
        const known=typeof accepted==='string';
        chapter.accepted.push({thread:row.thread,candidate:row.candidate,
          editedBeforeAcceptance:known?normalize(original)!==normalize(accepted):null,
          current:!known||location!=='located'||typeof current!=='string'?'unknown':normalize(current)===normalize(accepted)?'matches':'changed'});
      }
      // A handoff may cite one chapter as evidence but ask about another.
      // Flag only explicit references, without invalidating the underlying claim.
      const stems=new Map();
      for(const file of chapters.keys()){
        const stem=path.posix.parse(file).name;
        stems.set(stem,stems.has(stem)?null:file);
      }
      summary.nextChecks=[];
      for(const choice of handoff.choices){
        const action=choice.events.findLast(e=>['accept','redo','undo'].includes(e.action));
        if(!action||!chapters.has(choice.path))continue;
        const stem=path.posix.parse(choice.path).name;
        for(const item of handoff.notes){
          if(!item.next||action.at<=item.at)continue;
          const named=((choice.path.includes('/')||stems.get(stem)===choice.path)&&item.next.includes(choice.path))||
            (stems.get(stem)===choice.path&&/^(第[零〇一二三四五六七八九十百千万两0-9]+[回章节卷])$/.test(stem)&&item.next.includes(stem));
          if(!named)continue;
          summary.nextChecks.push({topic:item.topic,path:choice.path,candidate:choice.candidate,
            action:action.action,at:action.at});
        }
      }
      for(const check of summary.nextChecks)priorities.push({task:'核对旧交接的下一步与后来的作者选择，按原主题更新',...check});
      summary.priorities=priorities.length;
      const todo=priorities.length+readingQueue.length;
      summary.handoffStatus={
        reviewTasks:priorities.length,readingTasks:readingQueue.length,
        pendingChoices:summary.awaitingChoice.length,unclassified:inventory.scope.errors,
        ...(summary.awaitingChoice.length?{readDraft:'空章也可有候选。用 draft 作品 路径 候选ID [offset] 逐段读原候选，取 awaitingChoice 的 path 和 candidate，续读 nextOffset 至 null。另查作者试改与现稿。'}:{}),
        next:todo?'尚有未核工作。逐项查看 priorities 和 readingQueue，待作者选择不能代替复核。':
          '核对警告和未分类项，说明实际范围，不替作者选择。'
      };
    }
    if(args.length)return {summary,warnings,priorities:priorities.map(({task,path,candidate,draft,id,topic,openedBy,key,keys})=>
      ({task,path,candidate,draft,id,topic,openedBy,key,keys}))};
    return {summary,generation,revision:review.revision,memoryCursor:model.cursor,handoff,impactGroups,identityAlerts,warnings,priorities,files,missingThreads,missingReadings,
      discussions,inbox:messages.items,outstanding,candidates,
      unlinked:review.unlinkedCandidates,acceptedIssues:review.acceptedIssues,
      verifiedRepairs:review.verifiedRepairs,checks:review.checks};
  }
  if(command==='group-impact') {
    const [file,cursor,label,reason,...keys]=args;
    if(!keys.length)throw Error(usage);
    return annotateFile(root,async()=>{
      const inv=await main(['inventory',root,'--reading']);
      const doc=inv.files.find(f=>f.path===file)?.reading;
      if(!doc || doc.cursor!==cursor || inv.warnings.length)throw Error('请重新 briefing');
      const items=[...doc.dependencyChanges,...doc.verifiedChanges];
      const ids=keys.map(key=>items.find(c=>c.key===key)?.issueId);
      if(ids.some(id=>!id))throw Error('影响已变化');
      return openWork(root).groupImpact(file,cursor,label,reason,ids);
    });
  }
  if(command==='impact') {
    if(args.length!==5)throw Error(usage);
    const [file,cursor,key,status,reason]=args;
    return annotateFile(root,async()=>{
      const inv=await main(['inventory',root,'--reading']);
      const doc=inv.files.find(r=>r.path===file)?.reading;
      const item=doc?.dependencyChanges.concat(doc.verifiedChanges).find(c=>c.key===key);
      if(!item || doc.cursor!==cursor || inv.warnings.length)throw Error('影响或阅读记录已变化，请重新核对目录');
      return openWork(root).saveImpact(file,cursor,item,status,reason);
    });
  }
  const files=['inventory','move-file'].includes(command) ? [] : undefined;
  await checkWorks(root,files);
  if(command==='move-file') {
    if(args.length!==4 && !(args.length===6 && args[4]==='--reuse'))throw Error(usage);
    return annotateFile(root,()=>openWork(root).moveFile(files,...args));
  }
  if(files) {
    if(args.length && (args.length!==1 || args[0]!=='--reading')) throw Error(usage);
    const work=openWork(root),generation=await work.generation();
    const {threads,warnings}=await work.list(undefined,{reviewDecisions:!!args.length});
    const annotated=new Set(threads.map(t=>t.path));
    const policy=policies.getStore();
    const rows=(policy?policy.files.filter(f=>policy.allowed(f.path)).map(f=>f.path):files.sort())
      .map(path=>({path,profile:policy?.map.get(path),hasThread:annotated.has(path)}));
    if(args.length) for(const row of rows) {
      try {row.reading=await work.reading(row.path);}
      catch(e) {warnings.push(row.path+' · '+e.message);}
    }
    let missingReadings;
    if(args.length) {
      missingReadings=await work.missingReadings(rows);
      const docs=new Map(rows.map(r=>[r.path,r.reading]));
      const accepted=new Map();
      for(const t of threads) {
        const state=t.reviews?.[t.adopted?.candidate];
        if(!state) continue;
        if(!accepted.has(t.path))accepted.set(t.path,[]);
        for(const b of state.materialWarnings) if(b.path!==t.path)
          accepted.get(t.path).push({path:b.path,version:b.version,candidate:t.adopted.candidate});
      }
      // Follow recorded dependencies, including references made by notes on other chapters.
      for(const r of rows) if(r.reading) {
        const seen=new Set(),queue=[r.path],changes=[];
        for(const file of queue) {
          if(seen.has(file))continue;
          seen.add(file);
          const doc=docs.get(file);
          for(const d of [...doc?.last?.dependencies??[],...doc?.last?.inherited??[],...accepted.get(file)??[]]) {
            const current=docs.get(d.path);
            if(current?.version!==d.version || current?.status==='recheck')
              changes.push({from:d.via??file,path:d.path,condition:d.condition,version:d.version,current:current?.version??null,candidate:d.candidate});
            queue.push(d.path);
          }
        }
        // A finding survives a new source version, and even a return to the
        // baseline. A version-specific verification never clears a new change.
        const pending=new Map(),verified=new Map(),routes=new Map();
        const id=name=>docs.get(name)?.documentId??name;
        const route=c=>digest(JSON.stringify([r.reading.documentId,id(c.from),id(c.path),c.condition,c.candidate]));
        const prior=new Map();
        for(const c of r.reading.last?.checks??[]) {
          const issueId=c.issueId??route(c);
          prior.set(issueId,c);
          if(c.status!=='verified')changes.push({from:c.from,path:c.path,condition:c.condition,
            candidate:c.candidate,version:c.version,current:docs.get(c.path)?.version??null,issueId});
        }
        for(const c of changes) {
          const issueId=c.issueId??route(c);
          if(!routes.has(issueId))routes.set(issueId,{...c,issueId,versions:[]});
          const group=routes.get(issueId);
          if(!group.versions.includes(c.version))group.versions.push(c.version);
        }
        for(const c of routes.values()) {
          const before=prior.get(c.issueId);
          const key=digest(JSON.stringify([generation,r.reading.documentId,r.reading.version,id(c.from),
            id(c.path),c.condition,c.version,c.current,c.candidate]));
          const changed=!!before && before.key!==key;
          const status=changed && before.status==='verified'?'pending':before?.status??'pending';
          const label=r.reading.last?.groups?.find(g=>g.issueId===c.issueId);
          const previous=before && {status:before.status,outcome:before.outcome,reason:before.reason,at:before.at,current:before.current};
          const target=status==='verified'?verified:pending;
          target.set(key,{...c,key,status,outcome:changed?undefined:before?.outcome,reason:before?.reason,previous,needsRecheck:changed,
            group:label?.label,groupReason:label?.reason});
        }
        r.reading.verifiedChanges=[...verified.values()];
        r.reading.dependencyChanges=[...pending.values()];
        if(pending.size)r.reading.understanding='recheck';
      }
    }
    if(generation!==await work.generation()) throw Error('读取期间全库已恢复，请重查目录');
    const missingThreads=threads.filter(t=>!files.includes(t.path)).map(t=>({thread:t.id,path:t.path,
      matches:rows.filter(r=>r.reading?.version===(t.position?.version??t.version)).map(r=>r.path)}));
    return {generation,warnings,files:rows,missingReadings,missingThreads,routingVersion:policy?.signature,scope:policy?.overview};
  }
  if(command==='trace') {
    const work=openWork(root),generation=await work.generation();
    const {threads,warnings}=await work.list(), index=new Map(threads.map(t=>[t.id,t]));
    const [thread,message]=args;
    const original=index.get(thread)?.messages.find(m=>m.id===message && m.role==='author');
    if(!original || args.length!==2) throw Error('请核对来源讨论和作者消息');
    if(generation!==await work.generation()) throw Error('恢复后请重查');
    return {generation,warnings,revision:revisionOf(threads,generation),original,upstream:upstream(index,thread,message)};
  }
  if(command==='reading') {
    if(args.length!==1 && !(args.length===2 && args[1]==='--text')) throw Error(usage);
    return openWork(root).reading(args[0],args.length===2);
  }
  if(command==='mark-read') {
    if(args.length<5) throw Error(usage);
    const [file,cursor,stage,line,reason,...extra]=args,dependencies=[];
    const drops=[];let snapshot=false,settle=false;
    for(let i=0;i<extra.length;) {
      const flag=extra[i++];
      if(flag==='--snapshot' && !snapshot)snapshot=true;
      else if(flag==='--settle')settle=true;
      else if(flag==='--drop-dependency' && i+1<extra.length)drops.push({path:extra[i++],reason:extra[i++]});
      else if(flag==='--condition' && i+2<extra.length)dependencies.push({path:extra[i++],version:extra[i++],condition:extra[i++]});
      else if(flag==='--depends' && i+1<extra.length)dependencies.push({path:extra[i++],version:extra[i++]});
      else throw Error(usage);
    }
    return annotateFile(root,()=>openWork(root).markRead(file,cursor,stage,Number(line),reason,dependencies,snapshot,settle,drops));
  }
  if(command==='resume-reading') {
    if(args.length!==5) throw Error(usage);
    return annotateFile(root,()=>openWork(root).resumeReading(...args));
  }
  if(['begin','finish-file','cancel-file'].includes(command))
    return fileCommand(command,root,args);
  if(command==='round') {
    if(args.length!==2||args[0]!=='--generation'||!args[1])throw Error(usage);
    return round(root,args[1]);
  }
  if(command==='finish')return endRound(root,args);
  if (['timeline','points','at','compare'].includes(command)) return readHistory(command,root,args);
  if(command==='inbox') return inbox(openWork(root),args);
  if(['bind','repair-check','context','materials','scope','progress','resolve','relate','links','audit'].includes(command)) {
    const [revision,...params]=args;
    const work=openWork(root);
    if(command==='audit' && params.length>=4)params.push(memory.linked);
    return annotateFile(root,()=>work.annotate(revision,command,...params));
  }
  if(command==='opening'||command==='pitch'){
    if(command==='opening'){
      if(args.length!==4)throw Error(usage);
      args.splice(3,0,null);
    }
    if(args.length!==5)throw Error(usage);
    const t=await annotateFile(root,()=>openWork(root).pitch(...args));
    return {id:t.id,path:t.path,parent:t.messages.at(-1).id,version:t.version,pending:isPending(t),
      next:'先核对原卡。待交稿时用 respond 交 candidate；已交稿不重复。'};
  }
  if (!['list','respond','impacts'].includes(command)) throw new Error(usage);
  const work = openWork(root);
  if(command==='impacts') return impacts(work,args);
  if (command === 'list') {
    const generation=await work.generation();
    const all = args.includes('--all');
    const paths = args.filter(arg=>arg!=='--all');
    if (paths.length>1) throw new Error('一次指定一份文稿或省略路径');
    const {threads,warnings} = await work.list(paths[0],{reviewDecisions:true});
    if (paths.length && !threads.length) await work.source(paths[0]);
    const manuscripts = Object.create(null), pending=[];
    for (const thread of threads) {
      if (!all && !isPending(thread)) continue;
      try {
        const text = manuscripts[thread.path] ??= await work.source(thread.path);
        const basisWarnings = [];
        for (const candidate of thread.messages.filter(m=>m.kind==='candidate')) {
          const changes = await checkBasis(work,thread,candidate,text);
          for (const change of changes) basisWarnings.push({candidate:candidate.id,...change});
        }
        pending.push({...thread,basisWarnings,originalVersion:thread.version,version:digest(text),
          current:work.locate(thread,text)});
      } catch (error) { warnings.push(thread.id+' · '+error.message); }
    }
    if(generation!==await work.generation()) throw Error('读取期间全库已恢复，请重新 list。');
    return {threads:pending,manuscripts,warnings,generation};
  }
  const [id,parent,version,kind,body,...extra] = args;
  if (!body) throw new Error('缺少回复内容');
  const fields={
    '--topic':'主题ID 修订ID 理由','--basis':'路径 引文','--decision':'讨论 作者消息 末条 说明',
    '--decision-part':'讨论 作者消息 末条 唯一原话片段 说明','--replaces':'旧候选ID 解决事项 遗留事项',
    '--reviewed':'revision','--generation':'本轮标识','--creation':'创作范围','--file':'路径',
    '--defer-candidate':''
  };
  const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  const basis=[],decisions=[],topics=[];
  let deferCandidate=false,generation,file,reviewed,creation,replaces;
  for(let i=0;i<extra.length;) {
    const flag=extra[i++];
    if(!Object.hasOwn(fields,flag))throw Error('未知的 respond 参数 '+flag+'，请检查上一组选项');
    const n=fields[flag]?fields[flag].split(' ').length:0;
    const values=extra.slice(i,i+n);
    if(values.length!==n || values.some(v=>!v.trim()||Object.hasOwn(fields,v)) ||
        (flag==='--topic' && (!uuid.test(values[0])||!uuid.test(values[1]))))
      throw Error('respond 参数缺失或格式不符：'+flag+' '+fields[flag]+
        (flag==='--topic'?'。每项从 briefing 的 handoff.current 取 topic 和 id，分别写理由。':''));
    if (flag==='--generation' && i<extra.length && generation===undefined) {
      generation=extra[i++];
    } else if(flag==='--file' && i<extra.length && file===undefined) {
      file=note(extra[i++]);
    } else if (flag==='--defer-candidate') {
      if (deferCandidate) throw new Error('--defer-candidate 只能使用一次');
      deferCandidate=true;
    } else if (flag==='--basis' && i+1<extra.length) {
      basis.push({path:extra[i++],quote:extra[i++]});
    } else if(flag==='--reviewed' && i<extra.length && reviewed===undefined) {
      reviewed=extra[i++];
    } else if(flag==='--topic' && i+2<extra.length) {
      topics.push({topic:extra[i++],id:extra[i++],reason:extra[i++]});
    } else if(flag==='--replaces' && !replaces && i+2<extra.length) {
      replaces={candidate:extra[i++],addresses:extra[i++],remaining:extra[i++]};
    } else if(flag==='--creation' && !creation && i<extra.length) {
      creation=extra[i++];
    } else if(flag==='--decision-part' && i+4<extra.length) {
      decisions.push({thread:extra[i++],message:extra[i++],through:extra[i++],part:extra[i++],reason:extra[i++]});
    } else if(flag==='--decision' && i+3<extra.length) {
      decisions.push({thread:extra[i++],message:extra[i++],through:extra[i++],reason:extra[i++]});
    } else throw new Error(usage);
  }
  if(topics.length) {
    const inv=await main(['inventory',root,'--reading']);
    const {threads,warnings}=await work.list(undefined,{reviewDecisions:true});
    const model=await memory.understanding(root,inv,threads);
    for(const ref of topics) {
      const item=model.items.find(i=>i.topic===ref.topic && i.id===ref.id);
      if(!item || item.status!=='current' || warnings.length || inv.warnings.length ||
        ['question','handoff'].includes(item.kind))throw Error('理解过期或未定，请重新 briefing');
      Object.assign(ref,{claim:item.claim,scope:item.scope,kind:item.kind});
    }
  }
  const result=await respondFile(root,work,{id,parent,version,kind,body,basis,decisions,topics,creation,replaces,deferCandidate,generation,reviewed},file);
  return {id:result.id,path:result.path,message:result.messages.at(-1),
    next:kind==='candidate'?'交稿已写入，复核尚未完成。先按 briefing --summary 的 handoffStatus 和 priorities 逐项核实。零警告不等于零任务。写作协作收尾要记录实际进度，查 briefing --summary 的 readingQueue，正文逐段读完用 mark-read close，资料按实际核对用 checked，不虚报。请查 briefing，分别核对作者决定 links、作品理解 premises、inspect，按独立问题登记 issue 或沿用原 ID，未采纳不结案。':undefined};
}

// Classify before constructing the full-work model, never after a source read.
async function run(args){
  const [cmd,dir,...params]=args;
  if(!dir)throw Error(usage);
  const root=path.resolve(dir),files=[];
  await assertPennScope(root);
  await checkWorks(root,files);
  const routing=require('./routing.cjs');
  const direct=['reading','mark-read'].includes(cmd)&&params[0]!=='--consult'?params[0]:undefined;
  const selected=new Set(direct?[direct]:[]);
  while(params[0]==='--consult'){
    if(!params[1])throw Error('缺少按需资料路径');
    selected.add(params[1]);params.splice(0,2);
  }
  const policy=routing.create(root,files,selected);
  for(const file of selected)policy.guard(file);
  if(cmd==='map')return policy.overview;

  if(cmd==='list'&&params.some(p=>p!=='--all'))policy.guard(params.find(p=>p!=='--all'));
  if(['round','begin','finish','finish-file','cancel-file','at','compare','timeline','points'].includes(cmd)){
    if(policy.overview.skipped.length&&cmd!=='cancel-file')throw Error('库含范围外文件，不向 AI 展开全库历史。作者端备份不变。');
    if(['compare','at'].includes(cmd))policy.guard(params.at(-1));
  }
  if(cmd==='draft'){
    const [file,id,start='0']=params;
    if(params.length<2||params.length>3||!/^\d+$/.test(start))throw Error(usage);
    policy.guard(file);
    // Use the same filtered messages as list, never the raw thread on disk.
    const listed=await run(['list',dir,...[...selected].flatMap(p=>['--consult',p]),file,'--all']);
    for(const thread of listed.threads){
      const candidate=thread.messages?.find(m=>m.kind==='candidate'&&m.id===id);
      if(!candidate||thread.path!==file)continue;
      const chars=Array.from(candidate.body),offset=Number(start);
      if(offset>=chars.length)throw Error('候选起点超出范围');
      const end=Math.min(chars.length,offset+2400);
      return {path:file,thread:thread.id,candidate:id,source:'original candidate',
        adopted:thread.adopted?.candidate===id,offset,nextOffset:end<chars.length?end:null,
        length:chars.length,text:chars.slice(offset,end).join(''),warnings:listed.warnings};
    }
    throw Error('未找到可见候选，请核对 awaitingChoice 和资料范围');
  }
  const compact=cmd==='briefing'&&params.length===1&&params[0]==='--handoff';
  const result=await policies.run(policy,()=>main([cmd,dir,...(compact?[]:params)]));
  if(!policy.overview.skipped.length)return compact?compactHandoff(result):result;
  // Previously readable notes can survive in decisions, candidate evidence and journal entries.
  const hidden=v=>v&&typeof v==='object'&&
    ([v.path,v.file,v.source,v.from,v.other].some(x=>typeof x==='string'&&policy.blocked(x))||
    (Array.isArray(v.paths)&&v.paths.some(policy.blocked)));
  let masked=false;
  function clean(v){
    if(!v||typeof v!=='object'||v===policy.overview)return v;
    if(hidden(v)||['basis','passages','decisions','authors','materials'].some(k=>Array.isArray(v[k])&&v[k].some(hidden))){
      masked=true;return {withheld:true};
    }
    if(Array.isArray(v))return v.map(clean);
    return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,clean(x)]));
  }
  const safe=clean(result);
  if(masked&&safe&&!Array.isArray(safe))safe.withheld=true;
  return compact?compactHandoff(safe):safe;
}

// Project only after normal scope filtering. Do not repeat prose, superseded advice or quotes.
function compactHandoff({summary,generation,revision,memoryCursor,handoff,warnings,priorities,withheld}){
  const stale=new Set((summary.nextChecks??[]).map(x=>x.topic));
  const brief=item=>{
    if(item.withheld)return {withheld:true};
    const {topic,id,kind,status,scope,claim,next,passages,tracks}=item;
    return {topic,id,kind,status,scope,claim,
      ...(stale.has(topic)?{checkNext:true}:{next}),
      sources:[...new Set((passages??[]).map(p=>p.path).filter(Boolean))],
      tracks:(tracks??[]).map(({kind,id,path,withheld})=>withheld?{withheld}:{kind,id,path})};
  };
  return {summary,generation,revision,memoryCursor,warnings,withheld,
    priorities:priorities.map(({task,path,candidate,draft,id,topic,openedBy,key,keys,withheld})=>
      ({task,path,candidate,draft,id,topic,openedBy,key,keys,withheld})),
    handoff:{current:handoff.current.map(brief),notes:handoff.notes.map(brief),
      questions:handoff.questions.map(brief),
      recheck:handoff.recheck.map(({topic,id,kind,withheld})=>({topic,id,kind,withheld}))}};
}
module.exports={main,run};
if(require.main===module)run(process.argv.slice(2)).then(data=>process.stdout.write(JSON.stringify(data,null,2)+'\n'))
.catch(error=>{console.error(error.message);process.exitCode=1;});
