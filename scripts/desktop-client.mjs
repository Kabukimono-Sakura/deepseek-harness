import {readFileSync,existsSync,mkdirSync,writeFileSync,renameSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {projectRoot} from './project-env.mjs';
import {approvalIntent,approvalDetails,resemblesApprovalReply} from '../src/desktop/approval-words.mjs';

export function desktopEnabled(root=projectRoot){
  try{return JSON.parse(readFileSync(join(root,'config/local.json'),'utf8')).desktop?.backend==='desktop-host';}catch{return false;}
}

export function qqDecision(conversation,text,settings){
  const decision=approvalIntent(text)??(resemblesApprovalReply(text)?'clarify':null);
  if(!decision||conversation.proactive||!settings)return null;
  const {accountId,ownerId}=settings;
  if(conversation.id!==JSON.stringify(['qq-onebot',accountId,'private',ownerId]))return null;
  let messageId;
  try{const [source,id]=JSON.parse(conversation.eventId);if(source===conversation.id&&typeof id==='string')messageId=id;}catch{}
  if(!messageId)return null;
  return {decision,accountId,ownerId,messageId};
}

export async function handleQqApproval(conversation,text,{settings,store,desktop=new DesktopClient()}){
  const decision=qqDecision(conversation,text,settings);
  if(!decision)return null;
  const {approvals}=await desktop.request('/approvals');
  const latest=store.latestDeliveredText(conversation.id);
  if(!approvals.length){
    return decision.decision!=='details'&&latest?.text?.includes('可以让我执行这一次吗？')
      ? '主人，上一项审批已经结束了。如果还要做，可以把原来的任务再发一次。' : null;
  }
  if(approvals.length!==1)return '主人，现在有不止一项操作在等确认，我先不执行。你可以在电脑的 Desktop 会话里逐项查看。';
  const [approval]=approvals;
  const current=store.get(conversation.eventId);
  const afterPreview=latest&&current&&current.created_at>=latest.deliveredAt;
  const isPreview=afterPreview&&latest.text===approval.question;
  const isDetails=afterPreview&&latest.text===approvalDetails(approval);
  if(decision.decision==='details')return approvalDetails(approval);
  if(decision.decision==='clarify')return approval.question;
  if(!isPreview&&!isDetails)return approval.question;
  await desktop.request('/approvals',{...decision,code:approval.code,previewMessageId:latest.receipt});
  return decision.decision==='allow'?'好，我现在去做，弄好告诉你。':'好，这次就不动了。';
}

export class DesktopClient{
  constructor({root=projectRoot,fetchImpl=fetch,timeoutMs=8000}={}){this.root=root;this.fetch=fetchImpl;this.timeoutMs=timeoutMs;}
  async request(path,body){
    const token=readFileSync(join(this.root,'data/desktop/bridge-token'),'utf8').trim();
    const response=await this.fetch('http://127.0.0.1:3848'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(this.timeoutMs)});
    if(!response.ok)throw Object.assign(new Error('Desktop bridge HTTP '+response.status),{status:response.status});
    return response.json();
  }
  async run(identity,prompt,{timeoutMs=180000,relay,ownerApproval=false,includeStatus=false}={}){
    const output=(text,completed=false)=>includeStatus?{text,completed}:text;
    const id=createHash('sha256').update(identity).digest('hex');
    const pendingDir=join(this.root,'data/desktop/pending');mkdirSync(pendingDir,{recursive:true});
    const pendingFile=join(pendingDir,id+'.json');
    const save=value=>{writeFileSync(pendingFile+'.tmp',JSON.stringify(value));renameSync(pendingFile+'.tmp',pendingFile);};
    if(relay)save({id,...relay,notified:false});
    await this.request('/jobs',{id,prompt,...ownerApproval&&relay?{origin:relay}:{}});
    const end=Date.now()+timeoutMs;
    while(Date.now()<end){
      const job=await this.request('/jobs/'+id);
      const approval=job.approvals?.[0];
      if(approval&&ownerApproval&&relay){
        save({id,...relay,shownApprovals:[approval.code],notified:false});
        return output(JSON.stringify({messages:[{text:approval.question}]}));
      }
      if(job.queuedBehindApproval)return output(JSON.stringify({messages:[{text:'这条任务已排队，Desktop 正在等待你处理上一项授权。'}]}));
      if(job.status==='completed'){if(relay)save({id,...relay,returned:true,notified:false});return output(job.result,true);}
      if(['failed','uncertain'].includes(job.status)){if(relay)save({id,...relay,returned:true,notified:false});return output(JSON.stringify({messages:[{text:job.result??'Desktop 执行结果尚未确认，请检查原会话。'}]}));}
      if(job.status==='input-required')return output(JSON.stringify({messages:[{text:job.result}]}));
      await new Promise(r=>setTimeout(r,1000));
    }
    return output(JSON.stringify({messages:[{text:'任务仍在 Desktop 中执行，请打开“大肥鱼 · QQ / 电脑 / 公众号”会话查看进度；不要重复提交同一条命令。'}]}));
  }
}

/** Resume observation after reconnect/restart; never resubmit executable prompts. */
export function startDesktopResults({settings,router,store,client,root=projectRoot,fetchImpl=fetch,intervalMs=4000}){
  const folder=join(root,'data/desktop/pending');let busy=false,stopped=false;
  const desktop=new DesktopClient({root,fetchImpl});
  const timer=setInterval(async()=>{
    if(busy||stopped||!client.ready||!existsSync(folder))return;busy=true;
    try{for(const file of readdirSync(folder).filter(f=>/^[a-f0-9]{64}\.json$/.test(f))){
      const path=join(folder,file),pending=JSON.parse(readFileSync(path,'utf8'));
      if(pending.notified||pending.accountId!==settings.accountId||pending.ownerId!==settings.ownerId)continue;
      const original=store.get(pending.eventId);
      if(!original)continue; // No authenticated QQ input: never send local smoke-test results.
      if(original?.state==='processing')continue;
      if(pending.returned&&original?.reply){
        pending.notified=true;writeFileSync(path+'.tmp',JSON.stringify(pending));renameSync(path+'.tmp',path);continue;
      }
      const job=await desktop.request('/jobs/'+pending.id).catch(()=>null);
      if(stopped)return;
      if(!job)continue;
      const approval=job.approvals?.find(item=>!pending.shownApprovals?.includes(item.code)&&item.expiresAt>Date.now());
      if(!approval&&!['completed','failed','uncertain'].includes(job.status))continue;
      const eventId='desktop-result:'+pending.id+(approval?':'+approval.code:'');
      const message={channel:'qq-onebot',accountId:settings.accountId,senderId:settings.ownerId,
        conversationId:JSON.stringify(['qq-onebot',settings.accountId,'private',settings.ownerId]),eventId,source:'proactive',
        ...(approval?{expiresAt:approval.expiresAt}:{}),
        text:'[Desktop 任务回执] '+(approval?approval.question:job.result??'执行结果尚未确认。'),replyTarget:{kind:'private',id:settings.ownerId}};
      if(router.enqueue(message)||store.get(eventId)){
        if(approval)pending.shownApprovals=[...(pending.shownApprovals??[]),approval.code];
        else pending.notified=true;
        writeFileSync(path+'.tmp',JSON.stringify(pending));renameSync(path+'.tmp',path);
      }
    }}catch{}finally{busy=false;}
  },intervalMs);
  return ()=>{stopped=true;clearInterval(timer);};
}
