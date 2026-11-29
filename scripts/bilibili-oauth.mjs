import {randomBytes,randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';

export function beginAuthorization(dir,env) {
  if(!env.BILI_CLIENT_ID || !env.BILI_CLIENT_SECRET || !env.BILI_REDIRECT_URI) throw Error('请先在本机配置 B 站应用 ID、密钥与已登记的回调地址。');
  const callback=new URL(env.BILI_REDIRECT_URI);
  if((callback.protocol!=='https:' && !(callback.protocol==='http:' && callback.hostname==='127.0.0.1')) ||
     callback.username || callback.password || callback.search || callback.hash) throw Error('回调地址需为已登记的 HTTPS 或本机回环地址。');
  const state=randomBytes(32).toString('hex');
  mkdirSync(dir,{recursive:true});
  writeFileSync(join(dir,'oauth-'+state+'.json'),JSON.stringify({state,clientId:env.BILI_CLIENT_ID,callback:callback.href,until:Date.now()+600000}),{mode:0o600,flag:'wx'});
  const url=new URL('https://account.bilibili.com/pc/account-pc/auth/oauth');
  url.search=new URLSearchParams({client_id:env.BILI_CLIENT_ID,gourl:callback.href,state}).toString();
  return {ok:true,url:url.href,message:'完成官网授权后，在面板粘贴浏览器最后跳转的完整地址。'};
}

export async function finishAuthorization(dir,env,redirect,verify,request=fetch) {
  let received,pending,file;
  try{
    received=new URL(redirect);
    const state=received.searchParams.get('state');
    if(!/^[0-9a-f]{64}$/.test(state??'')) throw Error();
    file=join(dir,'oauth-'+state+'.json');
    pending=JSON.parse(readFileSync(file,'utf8'));
  }
  catch{throw Error('请先发起授权，并粘贴授权完成后的完整回调地址。');}
  const code=received.searchParams.get('code'), state=received.searchParams.get('state');
  received.search='';
  if(!code || !state || received.href!==pending.callback || state!==pending.state || Date.now()>=pending.until ||
     pending.clientId!==env.BILI_CLIENT_ID || pending.callback!==new URL(env.BILI_REDIRECT_URI).href) throw Error('回调地址、授权状态或有效期不匹配，请重新授权。');
  // Consume this challenge before exchanging the single-use code.
  unlinkSync(file);
  const endpoint=new URL('https://api.bilibili.com/x/account-oauth2/v1/token');
  endpoint.search=new URLSearchParams({client_id:env.BILI_CLIENT_ID,client_secret:env.BILI_CLIENT_SECRET,grant_type:'authorization_code',code}).toString();
  let body;
  try{
    const response=await request(endpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},redirect:'error',signal:AbortSignal.timeout(12000)});
    if(!response.ok) throw Error();
    body=await response.json();
  }catch{throw Error('B 站授权交换未完成，请重新授权。');}
  if(body.code!==0 || typeof body.data?.access_token!=='string' || !body.data.access_token) throw Error('B 站未签发有效访问凭证，请重新授权。');
  const account=await verify({...env,BILI_ACCESS_TOKEN:body.data.access_token});
  const tmp=join(dir,'token-'+randomUUID()+'.tmp');
  writeFileSync(tmp,JSON.stringify({clientId:env.BILI_CLIENT_ID,token:body.data.access_token}),{mode:0o600,flag:'wx'});
  renameSync(tmp,join(dir,'token.json'));
  return {ok:true,message:'已获「'+account.name+'」授权，请点击核验并绑定。'};
}
