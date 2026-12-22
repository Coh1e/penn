'use strict';

// Use the existing Obsidian executable with a project-only profile. The same
// isolation is used by the UI tests and by the manual sample launcher.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');

const project = path.resolve(__dirname, '..');
const exe = process.env.OBSIDIAN_EXE || path.join(process.env.LOCALAPPDATA, 'Programs', 'Obsidian', 'Obsidian.exe');
const mkdir = dir => (fs.mkdirSync(dir, {recursive:true}), dir);

function localProfile(temp, vault) {
  assert.ok(fs.existsSync(exe), 'Set OBSIDIAN_EXE to the existing Obsidian executable');
  for (const folder of [temp, vault]) {
    const relative = path.relative(fs.realpathSync(project),fs.realpathSync(folder));
    assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative), 'Expected a local test directory');
  }
  const home = mkdir(path.join(temp, 'home'));
  const profile = mkdir(path.join(home, 'AppData', 'Roaming', 'obsidian'));
  // The desktop installer may predate the update running in the user's
  // ordinary profile. Copy only an explicitly selected application archive.
  const update = process.env.OBSIDIAN_ASAR;
  if (update) {
    const name = path.basename(update);
    assert(/^obsidian-\d+\.\d+\.\d+\.asar$/.test(name) && fs.lstatSync(update).isFile(),
      'Expected an installed Obsidian application archive');
    const local = path.join(profile,name);
    if (!fs.existsSync(local)) fs.copyFileSync(update,local,fs.constants.COPYFILE_EXCL);
    assert(fs.readFileSync(update).equals(fs.readFileSync(local)), 'Unexpected local application version');
  }
  const prefs = path.join(profile,'obsidian.json');
  if (fs.existsSync(prefs)) {
    const vaults = Object.values(JSON.parse(fs.readFileSync(prefs,'utf8')).vaults || {});
    assert(vaults.length === 1 && vaults[0].path === vault,
      'This profile no longer points only to the test vault. Refusing to open other vaults.');
  } else {
    const key = crypto.randomBytes(8).toString('hex');
    fs.writeFileSync(prefs,JSON.stringify({
      vaults:{[key]:{path:vault,ts:Date.now(),open:true}}, disableGpu:true,autoCheckUpdates:false,
    }),{flag:'wx'});
  }
  return {temp, home, profile, vault};
}

function launchLocal({temp,home,profile}, automated=false) {
  const env = {
    USERPROFILE:home, HOME:home, APPDATA:path.dirname(profile),
    LOCALAPPDATA:mkdir(path.join(home,'AppData','Local')),
    TEMP:temp, TMP:temp, TMPDIR:temp,
  };
  for (const key of ['SystemRoot','WINDIR','COMSPEC','PATH','PATHEXT']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const args = [
    '--user-data-dir='+profile, '--disable-background-networking', '--disable-component-update',
    '--host-resolver-rules=MAP * ~NOTFOUND', '--disable-sync', '--disable-gpu', '--no-first-run',
  ];
  if (automated) args.push('--remote-debugging-address=127.0.0.1','--remote-debugging-port=0');
  return spawn(exe,args,{env,cwd:temp,windowsHide:automated,detached:!automated,stdio:'ignore'});
}

if (require.main === module) {
  const vault = path.join(project,'dist','公筷 Penn 测试库');
  assert(fs.existsSync(path.join(vault,'公筷.md')),'Missing the bundled test vault');
  const archive=path.join(process.env.APPDATA,'obsidian','obsidian-1.15.1.asar');
  if(!process.env.OBSIDIAN_ASAR && fs.existsSync(archive))process.env.OBSIDIAN_ASAR=archive;
  const dirs = localProfile(mkdir(path.join(project,'dist','penn-chopsticks-local')),vault);
  console.log('Vault',vault,'Profile',dirs.profile);
  const child=launchLocal(dirs);
  child.once('spawn',()=>child.unref());
}
module.exports = {localProfile, launchLocal};
