import {once} from 'node:events';
import {OneBotClient} from '../channels/onebot-client.ts';
import {approvalIntent,approvalDetails} from './approval-words.mjs';

function plainText(message){
  if(!Array.isArray(message?.message)||message.message.some(segment=>segment.type!=='text'||typeof segment.data?.text!=='string'))return null;
  return message.message.map(segment=>segment.data.text).join('').trim();
}

export async function verifyQqApproval(decision,approval,owner){
  const id=Number(decision.messageId),previewId=Number(decision.previewMessageId);
  if(!Number.isSafeInteger(id)||String(id)!==decision.messageId||!Number.isSafeInteger(previewId)||String(previewId)!==decision.previewMessageId||id===previewId)return false;
  const client=new OneBotClient({...owner.oneBot,accountId:owner.accountId,timeoutMs:2000});
  try{
    client.start();
    await once(client,'ready',{signal:AbortSignal.timeout(3000)});
    const [message,preview]=await Promise.all([id,previewId].map(message_id=>client.request('get_msg',{message_id}).catch(()=>null)));
    if(message?.message_type!=='private'||message.sub_type!=='friend'
      ||String(message.self_id)!==owner.accountId||String(message.sender?.user_id)!==owner.ownerId
      ||String(message.user_id)!==owner.ownerId||String(message.message_id)!==decision.messageId
      ||!Number.isSafeInteger(message.time))return false;
    if(preview?.message_type!=='private'||String(preview.self_id)!==owner.accountId
      ||String(preview.sender?.user_id)!==owner.accountId||String(preview.message_id)!==decision.previewMessageId
      ||!Number.isSafeInteger(preview.time)||preview.time<Math.floor(approval.issuedAt/1000)-5||message.time<preview.time
      ||message.time>Math.ceil(approval.expiresAt/1000)+5)return false;
    const question=plainText(preview),answer=plainText(message);
    return answer!==null&&(question===approval.question||question===approvalDetails(approval))&&approvalIntent(answer)===decision.decision;
  }finally{client.stop();}
}
