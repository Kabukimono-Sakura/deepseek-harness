import {readFileSync,writeFileSync,mkdirSync,existsSync,copyFileSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {projectRoot} from './project-env.mjs';
const dir=join(projectRoot,'data/desktop');mkdirSync(dir,{recursive:true});
const tokenFile=join(dir,'bridge-token');
if(!existsSync(tokenFile))writeFileSync(tokenFile,randomBytes(32).toString('hex'),{flag:'wx'});
const profile=join(homedir(),'.dsh/profiles/desktop');
const patch=join(profile,'cordis.patch.yml');
const previous=readFileSync(patch,'utf8');
if(!previous.includes('id: companion-desktop-bridge')){
  copyFileSync(patch,join(dir,'desktop-patch-before-'+Date.now()+'.yml'));
  const entry='\n- insert:\n    - id: companion-desktop-bridge\n      name: dsh-companion-desktop-bridge/entry.mjs\n      config:\n        root: '+JSON.stringify(projectRoot)+'\n        tokenFile: '+JSON.stringify(tokenFile)+'\n        port: 3848\n';
  writeFileSync(patch,previous.replace(/^\[\]\s*$/m,'')+entry);
}
console.log('Desktop bridge profile configured; token kept in local private data.');
