import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {startDesktopResults} from '../scripts/desktop-client.mjs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
test('late Desktop results survive disconnect and enqueue once without executing another command',async t=>{
  const root=mkdtempSync(join(tmpdir(),'desktop-results-'));
  const folder=join(root,'data/desktop/pending');mkdirSync(folder,{recursive:true});
  writeFileSync(join(root,'data/desktop/bridge-token'),'local-test-token');
  const id='a'.repeat(64),file=join(folder,id+'.json');
  writeFileSync(file,JSON.stringify({id,eventId:'original',accountId:'10001',ownerId:'10002',notified:false}));
  const rows=new Map([['original',{state:'processing'}]]),calls=[],messages=[];
  const client={ready:false};
  const stop=startDesktopResults({root,settings:{accountId:'10001',ownerId:'10002'},client,intervalMs:5,
    store:{get:id=>rows.get(id)},router:{enqueue:message=>{messages.push(message);rows.set(message.eventId,{state:'received'});return true;}},
    fetchImpl:async(url,options)=>{calls.push(options.method);return Response.json({status:'completed',result:'真实执行结果'});}});
  t.after(()=>{stop();assert.equal(dirname(resolve(root)),resolve(tmpdir()));rmSync(root,{recursive:true,force:true});});
  await pause(25);assert.equal(calls.length,0);
  client.ready=true;await pause(25);assert.equal(calls.length,0);
  rows.set('original',{state:'sent',reply:'仍在执行'});
  for(let i=0;i<50&&!messages.length;i++)await pause(10);
  assert.equal(messages.length,1);assert.equal(messages[0].replyTarget.id,'10002');
  assert.deepEqual(calls,['GET']);assert.equal(JSON.parse(readFileSync(file,'utf8')).notified,true);
  await pause(25);assert.equal(messages.length,1);
});
test('recovery relays lost replies only for existing QQ input',async t=>{
  const root=mkdtempSync(join(tmpdir(),'desktop-commit-')),folder=join(root,'data/desktop/pending');mkdirSync(folder,{recursive:true});
  writeFileSync(join(root,'data/desktop/bridge-token'),'test-token');
  for(const c of ['b','c','d'])writeFileSync(join(folder,c.repeat(64)+'.json'),JSON.stringify({id:c.repeat(64),eventId:c,accountId:'1',ownerId:'2',returned:true,notified:false}));
  const messages=[],lookups=[];
  const stop=startDesktopResults({root,intervalMs:5,settings:{accountId:'1',ownerId:'2'},client:{ready:true},store:{get:id=>id==='b'?{state:'ready',reply:'saved'}:id==='c'?{state:'uncertain',reply:null}:undefined},router:{enqueue:m=>{messages.push(m);return true;}},fetchImpl:async url=>{lookups.push(new URL(url).pathname);return Response.json({status:'completed',result:'recovered'});}});
  t.after(()=>{stop();assert.equal(dirname(resolve(root)),resolve(tmpdir()));rmSync(root,{recursive:true,force:true});});
  for(let i=0;i<50&&!messages.length;i++)await pause(10);
  await pause(25);
  assert.equal(messages.length,1);assert.equal(messages[0].eventId,'desktop-result:'+'c'.repeat(64));
  assert.deepEqual(lookups,['/jobs/'+'c'.repeat(64)]);
});
