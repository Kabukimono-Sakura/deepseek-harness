import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createQqApprovals,ownerJob} from '../src/desktop/qq-approval.mjs';
import {handleQqApproval,qqDecision} from '../scripts/desktop-client.mjs';
import {approvalIntent} from '../src/desktop/approval-words.mjs';

const owner={accountId:'101',ownerId:'202'};
const privateId=JSON.stringify(['qq-onebot','101','private','202']);
const origin={...owner,eventId:JSON.stringify([privateId,'12345'])};
const id=createHash('sha256').update(origin.eventId+':0').digest('hex');
const job={id,origin,sessionId:'desktop',afterSeq:10};
const requestEvents=[{type:'turn/start'},{type:'user/message',data:{source:{kind:'user',rpcId:id}}},
  {type:'tool/call',data:{callId:'tool-1',name:'write',arguments:JSON.stringify({file_path:'C:/outside/hello.txt',content:'hello',sandbox_permissions:'danger-full-access'})}}];
function request(events=requestEvents,signal){
  return {agent:{session:{id:'desktop',snapshotEvents:()=>events}},callId:'tool-1',toolName:'write',signal};
}

test('the actual QQ replies confirm, while an unclear or mixed instruction never grants access',()=>{
  for(const text of ['OK','ＯＫ！','确认了呀，授权了呀，我不是ok了吗'])assert.equal(approvalIntent(text),'allow',text);
  for(const text of ['OK，但先不执行','好，别改了'])assert.equal(approvalIntent(text),'deny',text);
  for(const text of ['OK，顺便再删掉其他文件','OK？','嗯','确认一下文件内容'])assert.equal(approvalIntent(text),null,text);
});

test('only an exact private owner decision answers the one-shot Desktop request',async()=>{
  let active=job;
  const approvals=createQqApprovals({getJob:()=>active,getOwner:()=>owner,verify:async decision=>decision.messageId==='67890'});
  const result=approvals.listen(request(),()=>assert.fail('owner request should go to QQ'));
  const [{code,details}]=approvals.forJob(job);
  assert.match(details,/C:\/outside\/hello\.txt/);
  const text='嗯，可以的。';
  for(const conversation of [{id:privateId,proactive:true},{id:JSON.stringify(['qq-onebot','101','private','303'])},{id:JSON.stringify(['qq-onebot','101','group','202'])}]){
    assert.equal(qqDecision(conversation,text,owner),null);
  }
  const conversation={id:privateId,eventId:JSON.stringify([privateId,'67890'])};
  assert.equal(qqDecision(conversation,'不确定，可以先看看吗？',owner),null);
  assert.equal(qqDecision(conversation,'可以吗？',owner),null);
  const decision={...qqDecision(conversation,text,owner),code};
  assert.equal(await approvals.decide({...decision,ownerId:'303'}),false);
  assert.equal(await approvals.decide({...decision,messageId:'99999'}),false);
  active={...job};assert.equal(await approvals.decide(decision),false);
  active=job;assert.equal(await approvals.decide(decision),true);
  assert.equal(await result,'allowed-once');
  assert.equal(await approvals.decide(decision),false);
  assert.deepEqual(approvals.forJob(job),[]);
});

test('natural QQ replies authorize only after the current approval question was delivered',async()=>{
  const question='主人，写这个文件要到工作区外。可以让我执行这一次吗？';
  const approval={code:'ABCDEF123456',question,toolName:'write',details:'目标文件的具体参数'};
  const conversation={id:privateId,eventId:JSON.stringify([privateId,'67890'])};
  let latest,createdAt=200,active=[approval];
  const applied=[];
  const context={settings:owner,store:{latestDeliveredText:()=>latest,get:()=>({created_at:createdAt})},desktop:{request:async(path,data)=>{
    if(path==='/approvals'&&!data)return {approvals:active};applied.push(data);
  }}};
  assert.equal(await handleQqApproval(conversation,'可以',context),question);
  latest={text:question,receipt:'555',deliveredAt:300};
  assert.equal(await handleQqApproval(conversation,'继续吧',context),question);
  assert.equal(applied.length,0);
  createdAt=301;
  active=[approval,{...approval,code:'777777777777'}];
  assert.match(await handleQqApproval(conversation,'可以',context),/不止一项/);
  active=[approval];
  assert.match(await handleQqApproval(conversation,'看看具体操作',context),/目标文件的具体参数/);
  assert.equal(applied.length,0);
  assert.match(await handleQqApproval(conversation,'嗯，可以的。',context),/现在去做/);
  assert.equal(applied[0].previewMessageId,'555');
  assert.equal(applied[0].decision,'allow');
});

test('foreign turns stay with Desktop, expired or aborted QQ requests cannot execute',async()=>{
  let now=0;
  const approvals=createQqApprovals({getJob:()=>job,getOwner:()=>owner,now:()=>now});
  assert.equal(ownerJob(origin,id,owner),true);
  assert.equal(ownerJob({...origin,eventId:JSON.stringify([privateId,'12346'])},id,owner),false);
  const mixed=[...requestEvents.slice(0,2),{type:'user/message',data:{source:{kind:'user'}}},requestEvents[2]];
  assert.equal(approvals.listen(request(mixed),()=> 'native'),'native');
  const expired=approvals.listen(request(),()=>assert.fail());
  const [stale]=approvals.forJob(job);now=stale.expiresAt;
  assert.equal(await approvals.decide({...owner,decision:'allow',code:stale.code}),false);
  assert.equal(await expired,'rejected');
  const signal=new AbortController();
  const pending=approvals.listen(request(requestEvents,signal.signal),()=>assert.fail());
  const [{code}]=approvals.forJob(job);signal.abort();
  assert.equal(await pending,'cancelled');
  assert.equal(await approvals.decide({...owner,decision:'allow',code}),false);
});
