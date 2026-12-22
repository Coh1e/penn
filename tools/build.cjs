'use strict';
// Obsidian loads one CommonJS file; include the same format implementation
// that ships in the skill, without requiring npm or installing a runtime.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const target = path.join(root,'dist','penn');
const read = name => fs.readFileSync(path.join(root,name),'utf8');
let main = '/*!\n'+read('plugin/THIRD_PARTY_NOTICES.txt')+'\n*/\n'+read('plugin/main.js');
for (const [name, file] of Object.entries({
  migration:'skills/penn-setup/scripts/migration.cjs',
  penn:'skills/penn-review/scripts/penn.cjs', placement:'plugin/placement.js', card:'plugin/card.js',
  history:'skills/penn-review/scripts/history.cjs', machine:'plugin/machine.js', reader:'plugin/reader.js',
  panel:'plugin/panel.js', changes:'plugin/changes.js', preview:'plugin/preview.js', footer:'plugin/footer.js',
  restore:'skills/penn-review/scripts/restore.cjs',points:'skills/penn-review/scripts/points.cjs',
})) {
  const include = "require('./"+name+"')";
  if (!main.includes(include)) throw new Error('插件未引用模块 '+name);
  main = main.replace(include,()=>'(function(module) {\n'+read(file)+'\nreturn module.exports;\n})({exports:{}})');
}
const unresolved=main.match(/\brequire\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/);
if(unresolved)throw new Error('Penn 插件仍依赖未打包的本地模块 '+unresolved[1]);
fs.mkdirSync(target,{recursive:true});
fs.writeFileSync(path.join(target,'main.js'),main);
fs.copyFileSync(path.join(root,'plugin','manifest.json'),path.join(target,'manifest.json'));
fs.writeFileSync(path.join(target,'styles.css'),['styles','panel','machine','reader','preview'].map(f=>read('plugin/'+f+'.css')).join('\n'));
console.log(target);
