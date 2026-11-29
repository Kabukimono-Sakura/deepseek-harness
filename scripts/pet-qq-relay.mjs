import {existsSync,mkdirSync,readFileSync,readdirSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {projectRoot} from './project-env.mjs';
import {chooseStickers,readCatalog} from './companion-stickers.mjs';

const pendingStates=new Set(['received','processing','ready','sending']);
const lifetime=45_000;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const eventPrefix='pet-qq:';
const textRequestPrefix='[桌宠回复] ';
const load=file=>JSON.parse(readFileSync(file,'utf8'));
function save(file,value){
  const temporary=file+'.'+randomUUID()+'.tmp';
  writeFileSync(temporary,JSON.stringify(value));
  renameSync(temporary,file);
}

export function petQqAction(text,{onQq=false}={}){
  const input=text.normalize('NFKC').trim().replace(/[。.!！]+$/u,'');
  const match=/^(?:请|帮我|给我)?\s*(?:在\s*)?QQ\s*(?:上\s*)?发(?:送)?\s*(?:点|一些|几张|([1-3一二两三])\s*(?:张|个))?\s*表情包$/iu.exec(input)
    ?? /^(?:请|帮我|给我)?\s*发(?:送)?\s*(?:点|一些|几张|([1-3一二两三])\s*(?:张|个))?\s*表情包\s*(?:到|给)\s*(?:我的\s*)?QQ$/iu.exec(input)
    ?? (onQq?/^(?:请|帮我|给我)?\s*发(?:送)?\s*(?:点|一些|几张|([1-3一二两三])\s*(?:张|个))?\s*表情包$/u.exec(input):null);
  if(!match)return null;
  return {count:Number(match[1])||({一:1,二:2,两:2,三:3}[match[1]]??2)};
}

function validText(text){return typeof text==='string'&&text.trim()&&text.length<=16000;}

export async function relayPetQq({count,text},{root=projectRoot,timeoutMs=lifetime}={}){
  const kind=text===undefined?'stickers':'text';
  if(kind==='text'&&!validText(text))return {state:'failed'};
  if(kind==='stickers'&&(!Number.isSafeInteger(count)||count<1||count>3))return {state:'failed'};
  const data=join(root,'data'),directory=join(data,'pet-qq-relay');
  let lock,health;
  try{lock=load(join(data,'qq-bridge.lock.json'));health=load(join(data,'qq-health.json'));}catch{return {state:'offline'};}
  if(!health.connected||health.nonce!==lock.nonce||health.pid!==lock.pid||Date.now()-health.updatedAt>15_000)return {state:'offline'};
  mkdirSync(directory,{recursive:true});
  const id=randomUUID(),file=join(directory,id+'.json'),createdAt=Date.now();
  writeFileSync(file,JSON.stringify({id,nonce:lock.nonce,kind,count,text,createdAt,state:'new'}),{flag:'wx'});
  while(Date.now()<createdAt+timeoutMs){
    const result=load(file);
    if(!['new','queued'].includes(result.state)){
      unlinkSync(file);
      return result;
    }
    await delay(250);
  }
  return {state:'unconfirmed'};
}

export function startPetQqControl({nonce,settings,client,router,store,root=projectRoot,intervalMs=300}){
  const directory=join(root,'data','pet-qq-relay');
  const timer=setInterval(()=>{
    if(!existsSync(directory))return;
    for(const entry of readdirSync(directory).filter(name=>/^[a-f0-9-]{36}\.json$/.test(name)).slice(0,32)){
      const path=join(directory,entry);
      try{
        const task=load(path),age=Date.now()-task.createdAt;
        const finish=(state,sent=0)=>save(path,{...task,state,sent});
        if(age>lifetime*8){unlinkSync(path);continue;}
        if(task.id+'.json'!==entry||task.nonce!==nonce)continue;
        if(task.kind==='text'?!validText(task.text):!Number.isSafeInteger(task.count)||task.count<1||task.count>3)continue;
        if(task.state==='new'){
          if(age<0||age>lifetime||!client.ready){finish('offline');continue;}
          const eventId=eventPrefix+task.id;
          const admitted=router.enqueue({channel:'qq-onebot',accountId:settings.accountId,senderId:settings.ownerId,
            conversationId:JSON.stringify(['qq-onebot',settings.accountId,'private',settings.ownerId]),eventId,source:'proactive',
            text:task.kind==='text'?textRequestPrefix+task.text:'[桌宠要求发送表情包到主人私聊] '+task.count,
            replyTarget:{kind:'private',id:settings.ownerId},expiresAt:task.createdAt+lifetime});
          finish(admitted||store.get(eventId)?'queued':'failed');
        }else if(task.state==='queued'){
          const row=store.get(eventPrefix+task.id);
          if(row&&!pendingStates.has(row.state)){
            const sent=store.bubbles(row.event_id).filter(bubble=>bubble.state==='sent').length;
            finish(row.state,sent);
          }
        }
      }catch{} // A concurrent writer or malformed file cannot interrupt the QQ service.
    }
  },intervalMs);
  return ()=>clearInterval(timer);
}

export function petQqReply(eventId,text,options){
  if(!eventId.startsWith(eventPrefix))return null;
  if(text.startsWith(textRequestPrefix)){
    const body=text.slice(textRequestPrefix.length).trim();
    if(!validText(body))return {bubbles:[]};
    return {bubbles:body.match(/[\s\S]{1,1800}/gu).map(text=>({text}))};
  }
  return stickerReply(Number(text.split(' ').at(-1)),options);
}

export function stickerReply(count,{root=projectRoot,catalog}={}){
  if(!Number.isInteger(count)||count<1||count>3)return {bubbles:[]};
  catalog??=readCatalog();
  const cache=join(root,'data','companion','stickers');
  const cachedFiles=new Set(existsSync(cache)?readdirSync(cache):[]);
  const query='开心 可爱 问候';
  // Prefer cached files on this short delivery deadline, with catalog candidates as fallback.
  const ordered=[...chooseStickers(catalog.filter(item=>cachedFiles.has(item.id+'.img')),query),...chooseStickers(catalog,query)];
  const seen=new Set();
  const ids=[];
  for(const item of ordered){
    const concept=item.source?item.id.split('_')[1]:item.id;
    if(seen.has(concept))continue;
    seen.add(concept);
    ids.push(item.id);
    if(ids.length===count)break;
  }
  return {bubbles:ids.map(stickerId=>({stickerId}))};
}
