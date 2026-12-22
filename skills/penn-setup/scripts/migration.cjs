'use strict';

// Shared with the desktop plugin. Check before constructing any writer or
// taking an initial snapshot, even when the configured work is a subfolder.
const fs=require('node:fs/promises');
const path=require('node:path');
const lock='.penn-migration.lock';
const backupRoot='.penn-backups';
const check=(ok,message)=>{if(!ok)throw Error(message);};
async function stat(file) {
  try {return await fs.lstat(file);}
  catch(e){if(e.code==='ENOENT')return null;throw e;}
}
async function safePath(root,rel) {
  let file=root;
  const parts=rel.split('/');
  for(const [i,part] of parts.entries()) {
    check(part && part!=='.' && part!=='..' && !/[\\:\0]/.test(part),'无效路径 '+rel);
    file=path.join(file,part);
    const s=await stat(file);
    if(s)check(!s.isSymbolicLink() && (s.isDirectory() || (i===parts.length-1 && s.isFile())),
      '请检查链接或特殊文件 '+rel);
  }
  return file;
}
async function stores(root) {
  const result=[];
  async function visit(prefix) {
    const entries=await fs.readdir(path.join(root,prefix),{withFileTypes:true});
    for(const e of entries) {
      const rel=prefix?prefix+'/'+e.name:e.name;
      if(/^\.((hole)|(penn))$/i.test(e.name)) {
        check(e.name===e.name.toLowerCase() && e.isDirectory() && !e.isSymbolicLink(),'请检查数据目录 '+rel);
        result.push(rel);
      } else if(!e.name.startsWith('.') && e.isDirectory() && !e.isSymbolicLink())await visit(rel);
    }
  }
  await visit('');
  return result.sort();
}
async function assertMigrated(root,configDir='.obsidian') {
  check(!await stat(path.join(root,lock)),'库内还有未完成的迁移。');
  const config=await safePath(root,configDir+'/community-plugins.json');
  if(await stat(config)) {
    const enabled=JSON.parse((await fs.readFile(config,'utf8')).replace(/^\uFEFF/,''));
    check(Array.isArray(enabled) && !enabled.includes('hole'),'请先停用旧版 Hole，避免两个插件同时写入。');
  }
  const legacy=(await stores(root)).find(rel=>rel.endsWith('.hole'));
  check(!legacy,'发现旧数据 '+legacy+'。');
}
module.exports={lock,backupRoot,check,stat,safePath,stores,assertMigrated};
