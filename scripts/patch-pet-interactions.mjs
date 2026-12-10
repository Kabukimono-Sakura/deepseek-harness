import {createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {Script} from 'node:vm';
import {projectRoot} from './project-env.mjs';

const marker='Deepseek Companion: desktop interactions v1';
export const desktopSlingHook='\n  require("./companion-desktop-main.cjs").register({BrowserWindow,ipcMain,screen,windows});';
const changes={
  'preload.js':{
    digest:'e3420829cadf117e12624a2758aed44c0e2abe08d72be2ea466e7270003bcd4d',
    pairs:[
      ["contextBridge.exposeInMainWorld('petBridge', {", "contextBridge.exposeInMainWorld('petBridge', {\n  openCompanionSling(box) { return ipcRenderer.invoke('pet:companion-sling-open', box); },"],
      ['  setBounds(x, y, width, height, boxX, boxY, size, bottomPad, vx, vy, marginL, marginT) {',
       "  onCompanionSlingClosed(callback) {\n    const listener = (_event, restorePosition) => callback(restorePosition);\n    ipcRenderer.once('pet:companion-sling-ended', listener);\n    return () => ipcRenderer.removeListener('pet:companion-sling-ended', listener);\n  },\n  setBounds(x, y, width, height, boxX, boxY, size, bottomPad, vx, vy, marginL, marginT) {"],
    ],
  },
  'shared-core.js':{
    digest:'87c92c7af93f77c3755670e95b6b7e8ce76d3242e897ec246bbd26dd8b569523',
    pairs:[
      ['return { ok: true };\n}\nconst CHAT_CSS', 'return { ok: true, text: typeof o.text === "string" ? o.text : "" };\n}\nconst CHAT_CSS'],
      ['if (onSent) onSent();', 'if (onSent) onSent(state.text);'],
    ],
  },
  'sprite.js':{
    digest:'850b06d8ce9fa18cdfe035c7690c5ccf013971a7627f0bb54771e1a0555192a0',
    pairs:[
      ['    this.ac.abort();', '    this.companionPanel?.close();\n    this.ac.abort();'],
      ["    const more = S.buildMoreBranch(this.menuItems);", "    tools.splice(4, 0, { label: '大肥鱼弹弓', action: 'companion-sling' });\n    if (this.companionReply) tools.splice(4, 0, { label: '上一条回复', action: 'companion-reply' });\n    const more = S.buildMoreBranch(this.menuItems);"],
      ["    if (leaf.action === 'home') {", "    if (leaf.action === 'companion-sling') { window.CompanionPet.game(this); return; }\n    if (leaf.action === 'companion-reply') { window.CompanionPet.reply(this, this.companionReply); return; }\n    if (leaf.action === 'home') {"],
      ['      onSent: () => {', '      onSent: (text) => {\n        if (text && this.el.isConnected) window.CompanionPet.reply(this, text);'],
      ['return this.dragState.active || this.menuOpen || this.chatOpen || this.balanceClickable();', 'return this.dragState.active || this.menuOpen || this.chatOpen || !!this.companionPanel || this.balanceClickable();'],
      ['if (this.menuOpen || this.chatOpen) {', 'if (this.menuOpen || this.chatOpen || this.companionPanel) {'],
      ['  playIdle() {', '  playIdle() {\n    if (this.companionGameActive) return;'],
      ['  handleEnded() {', '  handleEnded() {\n    if (this.companionGameActive) return;'],
      [".dsh-pet-chat, .pet-bubble.is-clickable", ".dsh-pet-chat, .pet-bubble.is-clickable, .dsh-companion-panel"],
    ],
  },
  'index.html':{
    digest:'e266bfd646b4f0d5b89d4ce8ef4cfa077c2f641dc3f88ca389a8a154d7821bf6',
    pairs:[
      ['    <title>', '    <link rel="stylesheet" href="./companion-interactions.css" />\n    <title>'],
      ['    <script src="./renderer.js"></script>', '    <script src="./companion-interactions.js"></script>\n    <script src="./renderer.js"></script>'],
    ],
  },
};

function writeIfChanged(path,source){
  if(existsSync(path)&&readFileSync(path,'utf8')===source)return;
  writeFileSync(path+'.companion-tmp',source);
  renameSync(path+'.companion-tmp',path);
}

export function patchPetInteractions(){
  const folder=join(projectRoot,'.dsh/profiles/web/node_modules/dsh-pet/runtime/electron-helper');
  if(!existsSync(folder))return;
  const staged=[];
  const mainPath=join(folder,'main.js');
  const main=readFileSync(mainPath,'utf8').replace(desktopSlingHook,'');
  const mainDigest=createHash('sha256').update(main).digest('hex');
  if(!['82446ade7388da6d09a1de655156ebd458657844dbffa3df22ed235672774ab0',
    '6ee21077e99af6ab6de894d1d83a80919d641b752ee1a84b965449d3380bd7ea'].includes(mainDigest)){
    throw new Error('Upstream dsh-pet helper changed: main.js');
  }
  staged.push([mainPath,main.replace('  createPetWindows();',line=>line+desktopSlingHook)]);
  for(const [file,{digest,pairs}] of Object.entries(changes)){
    const path=join(folder,file);
    let source=readFileSync(path,'utf8');
    const suffix=file==='index.html'?'\n<!-- '+marker+' -->\n':'\n// '+marker+'\n';
    if(source.endsWith(suffix)){
      source=source.slice(0,-suffix.length);
      if(file==='preload.js')source=source.replace("invoke('pet:companion-sling-open', box); }\n","invoke('pet:companion-sling-open', box); },\n");
      for(const [anchor,replacement] of [...pairs].reverse())source=source.replace(replacement,()=>anchor);
      if(file==='sprite.js')source=source.replace('this.dragState.active || !!this.companionAimActive, rects','this.dragState.active, rects');
    }
    if(createHash('sha256').update(source).digest('hex')!==digest)throw new Error('Upstream dsh-pet helper changed: '+file);
    for(const [anchor,replacement] of pairs){
      const index=source.indexOf(anchor);
      if(index<0||index!==source.lastIndexOf(anchor))throw new Error('Unexpected interaction patch anchor: '+file+' / '+anchor);
      source=source.replace(anchor,()=>replacement);
    }
    staged.push([path,source+suffix]);
  }
  for(const name of ['companion-interactions.js','companion-interactions.css','companion-desktop-main.cjs',
    'companion-desktop-preload.cjs','companion-desktop-sling.html','companion-desktop-sling.css',
    'companion-desktop-sling.js','companion-sling-physics.js']){
    staged.push([join(folder,name),readFileSync(join(projectRoot,'src/pet',name),'utf8')]);
  }
  for(const [path,source] of staged)if(/\.(?:js|cjs)$/.test(path))new Script(source,{filename:path});
  for(const [path,source] of staged)writeIfChanged(path,source);
}
