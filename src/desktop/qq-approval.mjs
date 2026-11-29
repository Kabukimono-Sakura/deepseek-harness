import {createHash,randomBytes} from 'node:crypto';

const allowedTools=new Set(['pwsh','bash','write','edit','apply_patch']);
const humanSources=new Set(['user','retry']);
const ttlMs=5*60_000;

export function ownerJob(origin,id,owner){
  if(!owner||origin?.accountId!==owner.accountId||origin?.ownerId!==owner.ownerId)return false;
  if(typeof origin.eventId!=='string')return false;
  try{
    const [conversation,message]=JSON.parse(origin.eventId);
    return conversation===JSON.stringify(['qq-onebot',owner.accountId,'private',owner.ownerId])
      && typeof message==='string' && /^-?\d+$/.test(message)
      && createHash('sha256').update(origin.eventId+':0').digest('hex')===id;
  }catch{return false;}
}

export function describeApproval(request,job){
  if(!request.callId||!allowedTools.has(request.toolName))return null;
  const session=request.agent?.session;
  if(session?.id!==job.sessionId||!Number.isSafeInteger(job.afterSeq))return null;
  const events=session.snapshotEvents(Math.max(0,job.afterSeq+1));
  const turnStart=events.findLastIndex(event=>event.type==='turn/start');
  if(turnStart<0)return null;
  const turn=events.slice(turnStart+1);
  const users=turn.filter(event=>event.type==='user/message'&&humanSources.has(event.data?.source?.kind));
  if(users.length!==1||users[0].data.source.rpcId!==job.id)return null;
  const call=turn.find(event=>event.type==='tool/call'&&event.data?.callId===request.callId&&event.data?.name===request.toolName);
  if(!call||typeof call.data.arguments!=='string')return null;
  try{
    const args=JSON.parse(call.data.arguments);
    if(!['danger-full-access','workspace-write'].includes(args.sandbox_permissions))return null;
    // Include the tool's complete arguments. Escape hidden direction controls to
    // keep the displayed command and its actual Unicode contents unambiguous.
    const details=JSON.stringify(args,null,2).replace(/[\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/gu,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
    if(details.length>3300)return null;
    const label=typeof args.description==='string'?args.description.trim().replace(/[\r\n\t]+/g,' ').slice(0,140):'';
    const path=typeof (args.path??args.file_path)==='string'?(args.path??args.file_path).slice(0,240):'';
    const operation=path?`修改 ${path}`:label;
    if(!operation)return null;
    const overwrite=request.toolName==='write'||/\b(?:Set-Content|Out-File|WriteAllText)\b/i.test(args.command??'');
    const question=`主人，「${operation}」这一步会写到工作区外。${overwrite?'如果目标文件已经存在，内容可能会被覆盖。':''}可以让我执行这一次吗？`;
    return {toolName:request.toolName,details,question};
  }catch{return null;}
}

export function createQqApprovals({getJob,getOwner,verify=async()=>false,onState=()=>{},now=Date.now,timeoutMs=ttlMs}){
  const pending=new Map();
  const consumedMessages=new Set();
  function listen(request,next){
    const job=getJob();
    if(!job||request.agent?.session?.id!==job.sessionId||!ownerJob(job.origin,job.id,getOwner()))return next();
    const details=describeApproval(request,job);
    if(!details)return next();
    if(request.signal?.aborted)return 'cancelled';
    const code=randomBytes(6).toString('hex').toUpperCase();
    const issuedAt=now();
    const approval={code,issuedAt,expiresAt:issuedAt+timeoutMs,...details};
    return new Promise(resolve=>{
      const finish=outcome=>{
        if(!pending.delete(code))return;
        clearTimeout(timer);
        request.signal?.removeEventListener('abort',abort);
        resolve(outcome);
      };
      const abort=()=>finish('cancelled');
      const timer=setTimeout(()=>finish('rejected'),timeoutMs);
      timer.unref();
      pending.set(code,{job,approval,finish});
      request.signal?.addEventListener('abort',abort,{once:true});
      if(request.signal?.aborted)abort();
      else onState('waiting','等待主人通过 QQ 确认');
    });
  }
  async function decide(input){
    const {code,decision,accountId,ownerId}=input;
    const owner=getOwner();
    if(!owner||accountId!==owner.accountId||ownerId!==owner.ownerId)return false;
    if(!['allow','deny'].includes(decision)||consumedMessages.has(input.messageId)||pending.size!==1)return false;
    const item=pending.get(code);
    if(!item||item.job!==getJob()||!ownerJob(item.job.origin,item.job.id,owner))return false;
    if(item.approval.expiresAt<=now()){item.finish('rejected');return false;}
    if(!await verify(input,item.approval,owner))return false;
    if(pending.size!==1||pending.get(code)!==item||item.job!==getJob()||item.approval.expiresAt<=now()||consumedMessages.has(input.messageId))return false;
    consumedMessages.add(input.messageId);
    item.finish(decision==='allow'?'allowed-once':'rejected');
    if(!pending.size)onState('working','Desktop 正在处理任务');
    return true;
  }
  return {listen,decide,forJob:job=>[...pending.values()].filter(item=>item.job===job).map(item=>item.approval),
    list:()=>[...pending.values()].map(({job,approval})=>({...approval,jobId:job.id,eventId:job.origin.eventId})),
    close:()=>{for(const item of pending.values())item.finish('cancelled');}};
}
