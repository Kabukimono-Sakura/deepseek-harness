import {createServer} from 'node:http';
import {timingSafeEqual,createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {parseEnv} from 'node:util';
import {createQqApprovals,ownerJob} from './qq-approval.mjs';
import {verifyQqApproval} from './qq-approval-proof.mjs';

export const name='companion-desktop-bridge';
export const inject=['sessionController','workspaceRegistry'];
const atomic=(file,value)=>{writeFileSync(file+'.tmp',JSON.stringify(value));renameSync(file+'.tmp',file);};
const digest=value=>createHash('sha256').update(value).digest();
export function authorized(header,token){return typeof header==='string'&&timingSafeEqual(digest(header),digest('Bearer '+token));}
export function assistantText(result){
  const records=result.output?.records??[];
  return [...records].sort((a,b)=>b.event.seq-a.event.seq).map(({event})=>
    (event.data?.message?.content??event.data?.content??[]).filter(b=>b.type==='text').map(b=>b.text).join('')).find(t=>t.trim())??'';
}
export function taskOutcome(records,requestId){
  let admitted=false,answer='',ending;
  for(const {event} of records){
    if(event.type==='user/message'){
      if(event.data?.source?.rpcId===requestId){admitted=true;answer='';ending=undefined;}
      else if(admitted&&['user','retry'].includes(event.data?.source?.kind))break;
    }
    if(!admitted)continue;
    if(event.type==='assistant/message')answer=assistantText({output:{records:[{event}]}})||answer;
    if(event.type==='turn/end')ending=event.data?.reason?.kind;
  }
  return {status:ending==='completed'&&answer?'completed':'uncertain',result:answer,ending};
}

/** A plugin in the actual Desktop Host: no second SDK runtime is spawned. */
export function createBridge(controller,{root,token,port=3848,workspaceRegistry,getOwner=()=>null,verifyApproval},onState=async()=>{}){
  if(!token||token.length<32)throw new Error('Desktop bridge token missing');
  const dir=join(root,'data/desktop');mkdirSync(dir,{recursive:true});
  const stateFile=join(dir,'host-state.json');
  const state=existsSync(stateFile)?JSON.parse(readFileSync(stateFile,'utf8')):{sessionId:null,jobs:{}};
  // Never silently repeat a command whose outcome was lost with its Host.
  for(const job of Object.values(state.jobs))if(['running','queued','input-required'].includes(job.status)){
    job.status='uncertain';job.result='Desktop 已重新启动，原任务结果需在会话中核对；没有自动重发命令。';
  }
  atomic(stateFile,state);
  let tail=Promise.resolve(),closed=false;
  const signal=new AbortController();
  const save=()=>atomic(stateFile,state);
  let activeJob;
  const approvals=createQqApprovals({getJob:()=>activeJob,getOwner,verify:verifyApproval,onState:(...args)=>void onState(...args)});
  function publicJob(job){
    const {prompt,origin,...value}=job;
    return {...value,approvals:approvals.forJob(job),queuedBehindApproval:
      value.status==='queued'&&activeJob!==undefined&&approvals.forJob(activeJob).length>0};
  }
  let workspace;
  async function prepareWorkspace(){
    if(!workspaceRegistry)return;
    workspace=await workspaceRegistry.create(root);
    if(state.sessionId&&!workspaceRegistry.archivedSessionIds.includes(state.sessionId)){
      await workspace.attachSession(state.sessionId);
    }
  }
  async function execute(job){
    if(closed)return;
    try{
      job.status='running';save();await onState('working','正在处理 QQ 任务');
      if(!state.sessionId){
        const location=workspace?{workspaceId:workspace.id}:{cwd:root};
        state.sessionId=(await controller.create(location)).sessionId;save();
        await controller.rename({sessionId:state.sessionId,title:'大肥鱼 · QQ / 电脑 / 公众号'});
      }
      job.sessionId=state.sessionId;save();
      const before=await controller.state({sessionId:state.sessionId},signal.signal);
      job.afterSeq=before.cursor;save();
      activeJob=job;
      await controller.prompt({sessionId:state.sessionId,requestId:job.id,mode:'queue',clientTimeZone:'Asia/Shanghai',content:[{type:'text',text:job.prompt}]},signal.signal);
      for(;;){
        const result=await controller.wait({sessionId:state.sessionId,afterSeq:job.afterSeq,timeoutMs:15000,maxMessages:20},signal.signal);
        job.cursor=result.state.cursor;
        if(result.reason==='input-required'){
          job.status='input-required';job.result='Desktop 正等待你的确认或输入，请在 Desktop 的“大肥鱼 · QQ / 电脑 / 公众号”会话处理。';save();
          await onState('waiting','等待 Desktop 确认');
          // Keep observing: approval resumes this same task; it must not be submitted twice.
          await new Promise(r=>setTimeout(r,1500));continue;
        }
        if(result.reason==='idle'){
          const page=await controller.events({address:{kind:'session',sessionId:state.sessionId},maxMessages:10000,throughSeq:result.state.cursor},signal.signal);
          const outcome=taskOutcome(page.records,job.id);
          job.result=outcome.status==='completed'?outcome.result:'Desktop 本轮没有确认正常完成，请查看原会话；不会自动重新执行。';
          job.status=outcome.status;
          job.finishedAt=Date.now();save();await onState(job.status==='completed'?'success':'error',job.status==='completed'?'任务已完成':'任务未完成');return;
        }
        job.status='running';save();
      }
    }catch{
      job.status='uncertain';job.result='Desktop 执行结果尚未确认，请查看原会话；不会自动重发命令。';save();await onState('error','请检查 Desktop 会话');
    }finally{if(activeJob===job){activeJob=undefined;approvals.close();}}
  }
  const server=createServer(async(req,res)=>{
    const send=(code,value)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
    if(req.headers.origin||!authorized(req.headers.authorization,token)){send(403,{error:'forbidden'});return;}
    try{
      if(req.method==='GET'&&req.url==='/health'){
        send(200,{kind:name,protocolVersion:4,sessionId:state.sessionId,workspace:workspace?{title:workspace.title,sessionAttached:workspace.sessionIds.includes(state.sessionId)}:null});return;
      }
      if(req.method==='GET'&&req.url==='/approvals'){send(200,{approvals:approvals.list()});return;}
      if(req.method==='GET'&&/^\/jobs\/[a-f0-9]{64}$/.test(req.url)){
        const job=state.jobs[req.url.slice(6)];if(!job){send(404,{error:'not-found'});return;}
        send(200,publicJob(job));return;
      }
      if(req.method!=='POST'||!['/jobs','/approvals'].includes(req.url)){send(404,{error:'not-found'});return;}
      let body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>256000){send(413,{error:'too-large'});return;}}
      const value=JSON.parse(body);
      if(req.url==='/approvals'){
        const accepted=await approvals.decide(value);
        send(accepted?200:409,{accepted});return;
      }
      if(!/^[a-f0-9]{64}$/.test(value.id)||typeof value.prompt!=='string'||!value.prompt.trim()||value.prompt.length>100000){send(400,{error:'invalid-job'});return;}
      if(value.origin!==undefined&&!ownerJob(value.origin,value.id,getOwner())){send(403,{error:'invalid-owner-origin'});return;}
      const prior=state.jobs[value.id];
      if(prior){if(prior.prompt!==value.prompt||JSON.stringify(prior.origin)!==JSON.stringify(value.origin)){send(409,{error:'identity-conflict'});return;}send(200,publicJob(prior));return;}
      const job={id:value.id,prompt:value.prompt,origin:value.origin,status:'queued',createdAt:Date.now()};state.jobs[job.id]=job;save();
      tail=tail.then(()=>execute(job));send(202,{id:job.id,status:job.status});
    }catch{send(500,{error:'desktop-bridge-error'});}
  });
  return {server,state,answerApproval:approvals.listen,listen:async()=>{
    await prepareWorkspace();
    return new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>resolve(server.address()));});
  },close:async()=>{closed=true;approvals.close();signal.abort();server.closeAllConnections();await new Promise(r=>server.close(r));await tail;}};
}

export async function apply(ctx,config){
  const token=readFileSync(config.tokenFile,'utf8').trim();
  let clearTimer;
  const status=async(state,task)=>{
    clearTimeout(clearTimer);
    try{await fetch('http://127.0.0.1:3847/dsh-pet-7340/work-status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({state,task}),signal:AbortSignal.timeout(1500)});}catch{}
    if(['success','error'].includes(state))clearTimer=setTimeout(()=>{void fetch('http://127.0.0.1:3847/dsh-pet-7340/work-status',{method:'DELETE',signal:AbortSignal.timeout(1500)}).catch(()=>{});},10000);
  };
  const owner=(()=>{
    try{
      const settings=JSON.parse(readFileSync(join(config.root,'data/companion/settings.json'),'utf8'));
      const local=JSON.parse(readFileSync(join(config.root,'config/local.json'),'utf8'));
      if(settings.enabled===true&&local.desktop?.backend==='desktop-host'&&local.qq?.enabled===true
        &&local.qq.accountId===settings.accountId&&local.qq.allowedUsers.includes(settings.ownerId)){
        const envKey=local.qq.tokenEnv||'ONEBOT_ACCESS_TOKEN';
        const envFile=join(config.root,'.env');
        const token=(existsSync(envFile)?parseEnv(readFileSync(envFile,'utf8'))[envKey]:undefined)??process.env[envKey];
        if(token)return {accountId:settings.accountId,ownerId:settings.ownerId,oneBot:{url:local.qq.url,token}};
      }
    }catch{}
    return null;
  })();
  const bridge=createBridge(ctx.sessionController,{root:config.root,token,port:config.port??3848,workspaceRegistry:ctx.workspaceRegistry,
    getOwner:()=>owner,verifyApproval:verifyQqApproval},status);
  await bridge.listen();
  ctx.on('approval/request',bridge.answerApproval,true);
  ctx.on('session/event',(session,event)=>{
    if(session.id!==bridge.state.sessionId)return;
    const states={'turn/start':['thinking','正在思考'],'tool/call':['working','正在电脑上执行'],'turn/end':[event.data?.reason?.kind==='completed'?'success':'error','电脑任务已结束']};
    const item=states[event.type];if(item)void status(...item);
  });
  ctx.on('dispose',()=>{clearTimeout(clearTimer);return bridge.close();});
}
