// Desktop's local entry into the same draft/review store used by owner QQ.
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {projectRoot} from './project-env.mjs';
import {companionSettings} from './companion-runtime.mjs';
import {createQqEditor} from './qq-wechat-editor.mjs';
if(existsSync(join(projectRoot,'.env')))process.loadEnvFile(join(projectRoot,'.env'));
const settings=companionSettings();
if(!settings)throw new Error('Companion owner is not configured');
const file=process.argv[2];
if(!file)throw new Error('Usage: node scripts/desktop-wechat.mjs <UTF-8 message file>');
const text=readFileSync(file,'utf8');
if(!text.trim()||text.length>16000)throw new Error('Invalid editorial message');
// Desktop must use an explicit version code for upload: only QQ can prove receipt of its preview bubbles.
const editor=createQqEditor({settings,delivered:()=>false});
const result=await editor.handle({id:JSON.stringify(['qq-onebot',settings.accountId,'private',settings.ownerId]),eventId:'desktop-editor:'+randomUUID(),proactive:false},text);
console.log(JSON.stringify(result??'请明确公众号写稿、改稿、查看稿件或确认入草稿箱的请求。'));
