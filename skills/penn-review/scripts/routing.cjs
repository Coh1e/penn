'use strict';
const fs=require('node:fs'),path=require('node:path');
const {digest}=require('./penn.cjs');
// Top-level scalar properties only. No executable tags, aliases or nested policy.
const roles={
  chapter:['close','scene','suggest'], prologue:['close','scene','suggest'], appendix:['close','scene','suggest'],
  guide:['read','rules','read'], style:['read','voice','read'], character:['read','constraint','read'],
  setting:['read','constraint','read'], outline:['read','plan','read'], timeline:['read','plan','read'],
  motif:['read','plan','read'], research:['consult','verify','read'], reference:['consult','background','read'],
  production:['skip','none','read'], private:['skip','none','read']
};
function inspect(root,file){
  const p=path.join(root,file);
  const row={path:file,read:'skip',edit:'read',use:'none',scene:false};
  const bad=error=>({...row,error});
  if(fs.lstatSync(p).isSymbolicLink())return bad('link');
  const fd=fs.openSync(p,'r');
  try{
    const b=Buffer.alloc(16384);
    let n=0,line=0,start=0;
    const fields=new Map();
    while(n<b.length){
      const eof=!fs.readSync(fd,b,n,1,null);
      if(!eof){
        const c=b[n++];
        if(!line&&n===1&&c!==45&&c!==239)return bad('unmarked');
        if(c!==10)continue;
      }
      const s=b.toString('utf8',start,n).replace(/^\uFEFF/,'').replace(/\r?\n$/,'');
      start=n;line++;
      if(line===1){if(s.trimEnd()!=='---')return bad('unmarked');}
      else if(/^---\s*$/.test(s)){
        const role=fields.get('role');
        if(!role)return bad('unmarked');
        if(!Object.hasOwn(roles,role))return bad('unknown role');
        const [r,u,e]=roles[role],read=fields.get('read')??r,use=fields.get('use')??u,edit=fields.get('edit')??e;
        const order=fields.get('order'),scene=u==='scene';
        if(!['close','read','consult','skip'].includes(read)||!['read','discuss','suggest'].includes(edit)||
          !['scene','voice','rules','constraint','plan','verify','none','background'].includes(use)||
          scene!==(use==='scene')||role==='private'&&read!=='skip'||
          (order!==undefined&&(!/^\d+$/.test(order)||!Number.isSafeInteger(+order))))return bad('invalid policy');
        if(read==='skip')return {...row,role};
        return {path:file,role,read,use,edit,scene,order:order===undefined?undefined:+order,
          render:fields.get('render'),bodyLine:line+1,header:digest(b.toString('utf8',0,n))};
      }else if(/^\s*['"]?penn[-:]/i.test(s)){
        const match=/^penn-(role|read|use|edit|order|render):[ \t]+(.+?)\s*$/.exec(s);
        if(!match||fields.has(match[1]))return bad('invalid or duplicate property');
        let v=match[2].replace(/\s+#.*$/,'').trim();
        if(/^(['"])(.*)\1$/.test(v))v=v.slice(1,-1);
        if(!v||/^[|>!&*]/.test(v))return bad('expected scalar');
        fields.set(match[1],v);
      }
      if(eof)break;
    }
    return bad('incomplete or oversized frontmatter');
  }finally{fs.closeSync(fd);}
}
function create(root,paths,explicit){
  const files=paths.map(p=>inspect(root,p)).sort((a,b)=>(a.order??Infinity)-(b.order??Infinity)||
    a.path.localeCompare(b.path,'zh',{numeric:true})||a.path.localeCompare(b.path));
  const map=new Map(files.map(f=>[f.path,f]));
  const active=f=>!!f&&f.read!=='skip'&&(f.read!=='consult'||explicit.has(f.path));
  const allowed=p=>active(map.get(p));
  const blocked=p=>map.has(p)&&!allowed(p);
  const guard=(p,mode='read')=>{
    const f=map.get(p);
    if(!active(f)||mode==='suggest'&&f.edit!=='suggest'||mode==='discuss'&&f.edit==='read')
      throw Error('frontmatter 未允许此操作，请核对 map 和作者授权');
    return f;
  };
  const errors=files.filter(f=>f.error).map(f=>f.path);
  const scenes=files.filter(f=>f.scene);
  const skipped=files.filter(f=>!active(f)).map(f=>f.path);
  const overview={files,errors,skipped,order:scenes.map(f=>f.path),included:files.filter(active).map(f=>f.path)};
  return {map,files,allowed,blocked,guard,overview,
    offset(p,text){
      const h=guard(p),header=text.split('\n',h.bodyLine-1).join('\n')+'\n';
      if(digest(header)!==h.header)throw Error('frontmatter changed');
      return header.length;
    },
    signature:digest(JSON.stringify(overview)),
    progress(rows){
      const chapters=scenes.map(f=>{
        const r=rows.find(r=>r.path===f.path)?.reading;
        return {path:f.path,order:f.order,status:r?.status??'not loaded',...r?.closeReading};
      });
      const readable=chapters.filter(c=>c.endLine!==0);
      const complete=readable.filter(c=>c.complete).length,total=readable.length;
      return {total,complete,state:errors.length?'unclassified':!total?'no manuscript':total!==chapters.length?'incomplete':complete===total?'complete':'incomplete',chapters};
    }};
}
module.exports={create,inspect};
