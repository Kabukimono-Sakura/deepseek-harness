import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {QqStore} from '../src/core/qq-store.ts';
import {QqRouter} from '../src/core/qq-router.ts';
import {chooseStickers,readCatalog,stickerFile} from '../scripts/companion-stickers.mjs';
import {petQqAction,petQqReply,relayPetQq,startPetQqControl,stickerReply} from '../scripts/pet-qq-relay.mjs';

test('only an explicit request to send stickers to QQ is routed',()=>{
  assert.deepEqual(petQqAction('qq发点表情包'),{count:2});
  assert.deepEqual(petQqAction('发一张表情包到我的 QQ！'),{count:1});
  assert.equal(petQqAction('发过来了吗'),null);
  assert.equal(petQqAction('不要 QQ 发点表情包'),null);
  assert.equal(petQqAction('QQ 群发点表情包'),null);
  assert.equal(petQqAction('给我发两张表情包'),null);
  assert.deepEqual(petQqAction('给我发两张表情包',{onQq:true}),{count:2});
  assert.equal(petQqAction('不要发两张表情包',{onQq:true}),null);
});

test('both built-in libraries supply candidates with pinned, verified sources',async()=>{
  const extras=readCatalog().filter(item=>item.source);
  assert.equal(extras.filter(item=>item.source==='fluent').length,97);
  assert.equal(extras.filter(item=>item.source==='noto').length,108);
  assert.equal(new Set(extras.map(item=>item.id)).size,extras.length);
  const original=Array.from({length:24},(_,i)=>({id:`sticker_${i.toString(16)}`,name:'开心',characterId:'deepseek'}));
  const candidates=chooseStickers([...original,...extras],'开心');
  assert.equal(candidates.length,24);
  assert.deepEqual(new Set(candidates.slice(0,3).map(item=>item.source??'original')),new Set(['original','fluent','noto']));
  const item=extras[0];
  await assert.rejects(stickerFile([{...item,imageUrl:'https://example.org/altered.png'}],item.id),/Unknown sticker/);
  await assert.rejects(stickerFile([{...item,sha256:'0'.repeat(64)}],item.id),/Unknown sticker/);
});

test('sticker replies count matching designs as one expression',()=>{
  const catalog=readCatalog().filter(item=>['fluent_1f600','noto_1f600','noto_1f602'].includes(item.id));
  const {bubbles}=stickerReply(2,{catalog});
  assert.deepEqual(new Set(bubbles.map(bubble=>bubble.stickerId.split('_')[1])),new Set(['1f600','1f602']));
});

test('desktop request goes through the QQ image outbox and reports only confirmed private deliveries',async t=>{
  const root=mkdtempSync(join(tmpdir(),'pet-qq-'));
  const data=join(root,'data');mkdirSync(data);
  const settings={accountId:'11111',ownerId:'22222'},nonce='sample-nonce',pid=42;
  writeFileSync(join(data,'qq-bridge.lock.json'),JSON.stringify({nonce,pid}));
  writeFileSync(join(data,'qq-health.json'),JSON.stringify({nonce,pid,connected:true,updatedAt:Date.now()}));
  const store=new QqStore(':memory:',{statelessGeneration:true});
  const sends=[];
  const transport={ready:true,async request(action,params){
    sends.push({action,params});return {message_id:sends.length};
  }};
  const catalog=readCatalog().filter(item=>['fluent_1f600','noto_1f602'].includes(item.id));
  const router=new QqRouter({store,transport,accountId:settings.accountId,
    policy:{allowedUsers:[settings.ownerId,'33333'],allowedGroups:[],requireMention:true},
    generate:async(conversation,text)=>petQqReply(conversation.eventId,text,{root,catalog}),
    imageFile:async id=>`file:///${id}.png`});
  const stop=startPetQqControl({nonce,settings,client:transport,router,store,root,intervalMs:5});
  t.after(async()=>{stop();await router.stop();store.close();assert.equal(dirname(resolve(root)),resolve(tmpdir()));rmSync(root,{recursive:true,force:true});});
  const result=await relayPetQq({count:2},{root,timeoutMs:4000});
  assert.equal(result.state,'sent');
  assert.equal(result.sent,2);
  assert.deepEqual(sends.map(x=>[x.action,x.params.user_id,x.params.message[0].type]),[
    ['send_private_msg',settings.ownerId,'image'],['send_private_msg',settings.ownerId,'image']]);
  assert.deepEqual(new Set(sends.map(send=>send.params.message[0].data.file)),
    new Set(['file:///fluent_1f600.png','file:///noto_1f602.png']));
  const mirror=await relayPetQq({text:'在呢～hello 🐟'},{root,timeoutMs:4000});
  assert.equal(mirror.state,'sent');
  assert.equal(mirror.sent,1);
  assert.deepEqual(sends.at(-1),{action:'send_private_msg',params:{user_id:settings.ownerId,message:[{type:'text',data:{text:'在呢～hello 🐟'}}]}});
  writeFileSync(join(data,'qq-health.json'),JSON.stringify({nonce,pid,connected:false,updatedAt:Date.now()}));
  assert.deepEqual(await relayPetQq({text:'这条不应在登录后补发'},{root}),{state:'offline'});
  assert.equal(sends.length,3);
});
