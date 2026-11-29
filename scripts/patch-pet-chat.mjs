import {createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {projectRoot} from './project-env.mjs';

const marker='// Deepseek Companion: route desktop-only chat to the shared session.';
const upstreamHash='1105a13e7a18856d168e295547d4b047ba9ab7fefe4b78734bb815e539559b24';

function replaceOnce(source,anchor,replacement){
  const index=source.indexOf(anchor);
  if(index<0||index!==source.lastIndexOf(anchor))throw new Error('Unexpected dsh-pet chat adapter source.');
  return source.replace(anchor,()=>replacement);
}

export function patchPetChat(){
  const path=join(projectRoot,'.dsh/profiles/web/node_modules/dsh-pet/lib/index.js');
  if(!existsSync(path))return;
  const source=readFileSync(path,'utf8');
  if(source.includes(marker))return;
  if(createHash('sha256').update(source).digest('hex')!==upstreamHash){
    throw new Error('Upstream dsh-pet chat code changed. Review it before applying the Desktop adapter.');
  }
  const entry=pathToFileURL(join(projectRoot,'scripts/pet-desktop-chat.mjs')).href;
  let revised=`${marker}\nimport { unifiedPetChat } from ${JSON.stringify(entry)};\n${source}`;
  revised=replaceOnce(revised,'await handlePetRoute(req.url ?? "/", req.method ?? "GET", req.body);',
    'await handlePetRoute(req.url ?? "/", req.method ?? "GET", req.body, undefined, true);');
  revised=replaceOnce(revised,'const handlePetRoute = async (rawUrl, method, body, signal) => {',
    'const handlePetRoute = async (rawUrl, method, body, signal, fromDesktopHelper = false) => {');
  revised=replaceOnce(revised,'const result = await chatWithPet(petId$1, text);',`let result;
          if (fromDesktopHelper && petId$1 === "main") {
            result = await unifiedPetChat(text);
            if (result?.ok) state.writePet(petId$1, "say", { text: result.text });
          }
          if (result == null) result = await chatWithPet(petId$1, text);`);
  writeFileSync(path+'.companion-tmp',revised);
  renameSync(path+'.companion-tmp',path);
}
