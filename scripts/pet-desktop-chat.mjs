import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DesktopClient,desktopEnabled} from './desktop-client.mjs';
import {projectRoot} from './project-env.mjs';
import {petQqAction,relayPetQq} from './pet-qq-relay.mjs';

export async function unifiedPetChat(text,{root=projectRoot,desktop=new DesktopClient({root}),relay=relayPetQq}={}){
  if(!desktopEnabled(root))return null;
  try{
    const qqAction=petQqAction(text);
    if(qqAction){
      const receipt=await relay(qqAction,{root});
      const message=receipt.state==='sent'&&receipt.sent>0?`发到你 QQ 啦，一共 ${receipt.sent} 张。`
        :receipt.sent>0?`QQ 确认收到了 ${receipt.sent} 张，剩下的没发成。`
        :receipt.state==='offline'?'QQ 现在没连上。等它上线，再跟我说一声就好。'
        :receipt.state==='unconfirmed'||receipt.state==='uncertain'?'QQ 还没确认送达，先看看手机，免得重复发。'
        :'这次没发成，QQ 没有返回成功回执。';
      void desktop.run('pet-qq-receipt:'+randomUUID(),[
        '【桌宠转发记录】这是已处理的任务回执，只记录结果，不执行新动作、不调用工具。',
        '主人从桌宠窗口要求把表情包发到自己的 QQ 私聊。实际结果：'+message,
        '只回复「已记录」。'
      ].join('\n'),{timeoutMs:30_000}).catch(()=>{});
      return {ok:true,text:message};
    }
    const persona=readFileSync(join(root,'data/companion/persona.md'),'utf8');
    const prompt=[persona,
      '这是主人在 Windows 桌宠窗口发来的这一轮消息。你与主人 QQ 私聊共用当前 Desktop 会话，可以接着此前的话题。',
      '用正常的中文聊天回复，只输出适合桌宠气泡的纯文本。桥接会同时将回复同步到主人 QQ 私聊。依据真实回执回答是否送达。仅在这轮明确要求时使用电脑工具，使用 Desktop 自身的权限审批。',
      '【本轮主人桌宠消息】\n'+text].join('\n\n');
    const turn=await desktop.run('pet:'+randomUUID(),prompt,{timeoutMs:38_000,includeStatus:true});
    const answer=turn.text;
    let display=answer;
    try{
      const plan=JSON.parse(answer);
      if(Array.isArray(plan?.messages))display=plan.messages.map(item=>typeof item?.text==='string'?item.text:'').filter(Boolean).join('\n');
    }catch{}
    if(!display.trim())return {ok:false,reason:'generate-error',message:'Desktop 这轮没有返回文字，请打开统一会话查看。'};
    display=display.trim().slice(0,15700);
    if(turn.completed){
      const receipt=await relay({text:display},{root,timeoutMs:9500}).catch(()=>({state:'unconfirmed'}));
      if(receipt.state==='offline')display+='\n（QQ 未连接，这条回复只显示在桌宠。）';
      else if(receipt.state!=='sent')display+='\n（QQ 暂未确认完整送达。）';
    }
    return {ok:true,text:display};
  }catch{
    return {ok:false,reason:'generate-error',message:'暂时连不上 DeepSeek Desktop，请确认它正在运行。'};
  }
}
