import {readFileSync,writeFileSync,existsSync,mkdirSync,renameSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {projectRoot} from './project-env.mjs';
import {relevance} from '../src/core/companion.ts';
const run=promisify(execFile);
const site='https://xn--pssy23gqgbz2d718b.com';
const folder=join(projectRoot,'data/companion/stickers');
const catalogPath=join(folder,'catalog.json');
const extraPath=join(projectRoot,'assets/stickers/extra-catalog.json');
let extras;
function builtInCatalog(){
  if(extras)return extras;
  const {sources,items}=JSON.parse(readFileSync(extraPath,'utf8'));
  extras=items.map(item=>{
    const source=sources[item.source];
    if(!source||!['fluent','noto'].includes(item.source)||!item.id.startsWith(item.source+'_')||!/^(?:fluent|noto)_[0-9a-f]+$/.test(item.id)||!/[.]png$/u.test(item.path)
      ||!/^[-\w.]+\/[-\w.]+$/.test(source.repo)||!/^[0-9a-f]{40}$/.test(source.revision)||!/^[0-9a-f]{64}$/.test(item.sha256)
      ||item.path.split('/').some(segment=>!segment||segment==='.'||segment==='..'))throw new Error('Invalid built-in sticker catalog entry');
    const resource=item.path.split('/').map(encodeURIComponent).join('/');
    return {...item,description:item.tags.join('、'),license:source.license,credit:source.name,
      url:`https://github.com/${source.repo}/blob/${source.revision}/${resource}`,
      imageUrl:`https://raw.githubusercontent.com/${source.repo}/${source.revision}/${resource}`,
      mirrorUrl:`https://cdn.jsdelivr.net/gh/${source.repo}@${source.revision}/${resource}`};
  });
  return extras;
}
export function readCatalog(){
  const custom=existsSync(catalogPath)?JSON.parse(readFileSync(catalogPath,'utf8')).items:[];
  return [...custom,...builtInCatalog()];
}
async function getJson(url){
  const {stdout}=await run(process.platform==='win32'?'curl.exe':'curl',['--silent','--show-error','--fail','--proto','=https','--connect-timeout','10','--max-time','35','--max-filesize','8000000',url],{encoding:'utf8',maxBuffer:8_000_000,windowsHide:true});
  return JSON.parse(stdout);
}
export function validImageUrl(value){
  try{const url=new URL(value);return url.protocol==='https:' && url.hostname==='raw.githubusercontent.com' && url.pathname.startsWith('/lmy414/ai-girl-stickers/') && !url.username && !url.password && !url.search && !url.hash;}catch{return false;}
}
export function validDisplayUrl(value){
  try{const url=new URL(value);return url.origin===site&&url.pathname.startsWith('/submissions/large/')&&!url.username&&!url.password&&!url.search&&!url.hash;}catch{return false;}
}
function originalMirror(item){
  if(!/^[0-9a-f]{64}$/i.test(item.sha256??''))return null;
  const path=new URL(item.imageUrl).pathname;
  const match=/^\/lmy414\/ai-girl-stickers\/([a-z0-9._-]+)\/(.+)$/i.exec(path);
  return match?('https://cdn.jsdelivr.net/gh/lmy414/ai-girl-stickers@'+match[1]+'/'+match[2]):null;
}
export async function refreshCatalog(){
  mkdirSync(folder,{recursive:true});
  const first=await getJson(site+'/open-api/v1/works/page/1.json');
  if(!Number.isInteger(first.totalPages)||first.totalPages<1||first.totalPages>100)throw new Error('Invalid sticker index');
  const pages=[first];
  for(let start=2;start<=first.totalPages;start+=3){
    pages.push(...await Promise.all(Array.from({length:Math.min(3,first.totalPages-start+1)},(_,i)=>getJson(site+`/open-api/v1/works/page/${start+i}.json`))));
  }
  const items=pages.flatMap(page=>page.items).filter(item=>/^sticker_[a-f0-9]+$/.test(item.id)&&validImageUrl(item.image?.originalUrl)).map(item=>({
    id:item.id,name:String(item.name).slice(0,160),description:String(item.description??'').slice(0,800),tags:item.tags,
    characterId:item.characterId,categories:item.categoryIds,url:item.url,license:item.license,
    imageUrl:item.image.originalUrl,displayUrl:validDisplayUrl(item.image.displayUrl)?item.image.displayUrl:undefined,sha256:item.image.sha256
  }));
  const temp=catalogPath+'.'+randomUUID()+'.tmp';
  writeFileSync(temp,JSON.stringify({fetchedAt:new Date().toISOString(),source:site,items}));renameSync(temp,catalogPath);
  return items.length;
}
export function stickerConcept(id){
  return id.replace(/^(?:fluent|noto)_/,'');
}
export function chooseStickers(catalog,query,{recentIds=[]}={}){
  const recent=new Set([...recentIds].map(stickerConcept));
  const groups=new Map();
  for(const item of catalog){
    if(!item.source&&item.characterId!=='deepseek')continue;
    const source=item.source??'original';
    const group=groups.get(source)??[];
    const score=relevance(query,[item.name,item.description,item.tags?.join(' ')].join(' '))
      +Math.random()-(recent.has(stickerConcept(item.id))?3:0);
    group.push({item,score});
    groups.set(source,group);
  }
  const ranked=[...groups.values()].map(group=>group.sort((a,b)=>b.score-a.score));
  const chosen=[];
  // Keep each library represented even when one source has many more entries.
  for(let i=0;i<24&&chosen.length<24;i++){
    const row=ranked.map(group=>group[i]).filter(Boolean).sort((a,b)=>b.score-a.score);
    if(!row.length)break;
    chosen.push(...row.slice(0,24-chosen.length).map(({item})=>item));
  }
  return chosen;
}
export async function stickerFile(catalog,id){
  if(typeof id!=='string'||!/^(?:sticker_[a-f0-9]+|(?:fluent|noto)_[0-9a-f]+)$/.test(id))throw new Error('Unknown sticker');
  const item=catalog.find(item=>item.id===id);
  const fixed=item?.source?builtInCatalog().find(entry=>entry.id===id):null;
  if(!item||(item.source?(!fixed||fixed.imageUrl!==item.imageUrl||fixed.sha256!==item.sha256):!validImageUrl(item.imageUrl)))throw new Error('Unknown sticker');
  mkdirSync(folder,{recursive:true});
  const path=join(folder,id+'.img');
  const sourcePath=path+'.source.json';
  const verify=()=>{
    const bytes=readFileSync(path);const header=bytes.subarray(0,16);
    const isImage=header.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||header.subarray(0,3).equals(Buffer.from([255,216,255]))||/^GIF8[79]a/.test(header.toString())||(header.toString('ascii',0,4)==='RIFF'&&header.toString('ascii',8,12)==='WEBP');
    if(!bytes.length||bytes.length>20_000_000||!isImage)throw new Error('Invalid sticker file');
    const source=existsSync(sourcePath)?JSON.parse(readFileSync(sourcePath,'utf8')):null;
    const expected=!fixed&&source?.variant==='display'?source.sha256:item.sha256;
    if(expected&&createHash('sha256').update(bytes).digest('hex')!==expected)throw new Error('Sticker hash mismatch');
  };
  if(!existsSync(path)){
    const sources=[{url:item.imageUrl,variant:'original'}];
    const mirror=fixed?.mirrorUrl??originalMirror(item);
    if(mirror)sources.unshift({url:mirror,variant:'mirror'});
    if(!fixed&&validDisplayUrl(item.displayUrl))sources.push({url:item.displayUrl,variant:'display'});
    let downloaded=false;
    for(const source of sources){
      const part=path+'.'+randomUUID()+'.part';
      try{
        await run(process.platform==='win32'?'curl.exe':'curl',['--silent','--show-error','--fail','--proto','=https','--connect-timeout','5','--max-time','15','--max-filesize','20000000',source.url,'--output',part],{windowsHide:true});
        renameSync(part,path);writeFileSync(sourcePath,JSON.stringify({variant:source.variant,url:source.url,sha256:createHash('sha256').update(readFileSync(path)).digest('hex')}));
        verify();downloaded=true;break;
      }catch{if(existsSync(path))unlinkSync(path);if(existsSync(sourcePath))unlinkSync(sourcePath);}
      finally{if(existsSync(part))unlinkSync(part);}
    }
    if(!downloaded)throw new Error('Sticker image download unavailable');
  }
  try{verify();}catch(error){unlinkSync(path);throw error;}
  return pathToFileURL(path).href;
}
if(process.argv.includes('--refresh'))console.log(JSON.stringify({stickers:await refreshCatalog()}));
if(process.argv.includes('--warm-extra')){
  const catalog=readCatalog();
  const favorites=new Set(['1f604','1f602','1f609','1f917','1f914','1f973','1f44d','1f41f','1f634']);
  const chosen=builtInCatalog().filter(item=>favorites.has(item.id.split('_')[1]));
  let available=0;
  for(let start=0;start<chosen.length;start+=6){
    const results=await Promise.allSettled(chosen.slice(start,start+6).map(item=>stickerFile(catalog,item.id)));
    available+=results.filter(result=>result.status==='fulfilled').length;
  }
  console.log(JSON.stringify({available,total:chosen.length}));
  if(available!==chosen.length)process.exitCode=1;
}
