import {createHash, createHmac, randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {projectRoot} from './project-env.mjs';
import {beginAuthorization,finishAuthorization} from './bilibili-oauth.mjs';

export const biliPages = Object.freeze({
  'bili-login': 'https://passport.bilibili.com/login',
  'bili-profile': 'https://account.bilibili.com/account/home',
  'bili-studio': 'https://member.bilibili.com/platform/home',
  'bili-open': 'https://open.bilibili.com/'
});

export function accountSettings() {
  const file = join(projectRoot,'config/local.json');
  return existsSync(file) ? JSON.parse(readFileSync(file,'utf8')).bilibili ?? {} : {};
}

export function localAccountLabel(settings) {
  const label = [settings.nickname, settings.uid && 'UID '+settings.uid].filter(Boolean).join(' · ');
  return label ? '本机目标：'+label : '尚未设置目标账号';
}

export function signedHeaders(env, nonce=randomUUID(), timestamp=Math.floor(Date.now()/1000)) {
  const signed = {
    'x-bili-accesskeyid': env.BILI_CLIENT_ID,
    'x-bili-content-md5': createHash('md5').update('').digest('hex'),
    'x-bili-signature-method': 'HMAC-SHA256',
    'x-bili-signature-nonce': nonce,
    'x-bili-signature-version': '2.0',
    'x-bili-timestamp': String(timestamp)
  };
  const canonical = Object.keys(signed).sort().map(key=>key+':'+signed[key]).join('\n');
  return {...signed, Authorization:createHmac('sha256',env.BILI_CLIENT_SECRET).update(canonical).digest('hex'),
    'Access-Token':env.BILI_ACCESS_TOKEN, Accept:'application/json','Content-Type':'application/json'};
}

export async function inspectAccount(settings, env=process.env, request=fetch) {
  if (![env.BILI_CLIENT_ID,env.BILI_CLIENT_SECRET,env.BILI_ACCESS_TOKEN].every(value=>value?.trim())) {
    throw Error('缺少 B 站开放平台应用凭证或用户授权，请在本机配置后再核验。');
  }
  async function get(endpoint) {
    const response=await request('https://member.bilibili.com/arcopen/fn/user/account/'+endpoint,{
      headers:signedHeaders(env),redirect:'error',signal:AbortSignal.timeout(12000)
    });
    if (!response.ok) throw Error('B 站接口返回 HTTP '+response.status);
    const body=await response.json();
    if (body.code!==0 || !body.data) throw Error('B 站授权核验失败，平台代码 '+(Number.isInteger(body.code)?body.code:'未知'));
    return body.data;
  }
  const info=await get('info');
  const openId=info.openid ?? info.open_id;
  if (typeof openId!=='string' || !openId || typeof info.name!=='string' || !info.name) throw Error('B 站账号资料不完整');
  const expected=settings.binding?.openId;
  if (expected && settings.binding.clientId!==env.BILI_CLIENT_ID) throw Error('开放平台应用已变更，请先核对本机账号绑定。');
  if (expected && expected!==openId) throw Error('授权账号与本机绑定的 OpenID 不一致，请检查所选账号。');
  const grants=await get('scopes');
  if (grants.openid!==openId || !Array.isArray(grants.scopes) || !grants.scopes.every(s=>typeof s==='string')) throw Error('B 站身份和权限回执不一致');
  return {name:info.name,openId,scopes:grants.scopes,verified:Boolean(expected),target:localAccountLabel(settings)};
}

const bindingDir=join(projectRoot,'data/bilibili');
const bindingFile=join(bindingDir,'binding.json');
export function personalAccount(settings) {
  const uid=String(settings.uid??'');
  const url=/^[1-9]\d{0,19}$/.test(uid)?'https://space.bilibili.com/'+uid:null;
  return {ok:true,verified:false,mode:'personal',url,message:localAccountLabel(settings)+'。网页管理模式，请在 B 站页面核对当前登录账号。'};
}
export async function accountCommand(action,confirmed) {
  if (Object.hasOwn(biliPages,action)) return {ok:true,url:biliPages[action],message:'请在 B 站官网确认当前账号后操作。'};
  if (!['bili-mode','bili-space','bili-check','bili-bind','bili-auth','bili-callback'].includes(action)) throw Error('未知 B 站操作');
  const file=join(projectRoot,'.env');
  if (existsSync(file)) process.loadEnvFile(file);
  const settings=accountSettings();
  const personal=personalAccount(settings);
  if(action==='bili-space'){
    if(!personal.url) throw Error('请先设置目标账号的个人空间 UID。');
    return personal;
  }
  const hasApp=Boolean(process.env.BILI_CLIENT_ID?.trim() && process.env.BILI_CLIENT_SECRET?.trim());
  if(action==='bili-mode') return {...personal,hasApp};
  if(action==='bili-check' && !hasApp) return personal;
  if(existsSync(bindingFile)) settings.binding=JSON.parse(readFileSync(bindingFile,'utf8'));
  const env={...process.env};
  if(action==='bili-auth') return beginAuthorization(bindingDir,env);
  if(action==='bili-callback') return finishAuthorization(bindingDir,env,confirmed,e=>inspectAccount(settings,e));
  const tokenFile=join(bindingDir,'token.json');
  if(existsSync(tokenFile)){
    const saved=JSON.parse(readFileSync(tokenFile,'utf8'));
    if(saved.clientId!==env.BILI_CLIENT_ID) throw Error('本机凭证属于另一个开放平台应用，请重新授权。');
    env.BILI_ACCESS_TOKEN=saved.token;
  }
  const account=await inspectAccount(settings,env);
  if(action==='bili-bind'){
    if(!confirmed || confirmed!==account.openId) throw Error('本次确认与平台返回的账号不一致，请重新核验。');
    if(!account.verified){
      mkdirSync(bindingDir,{recursive:true});
      writeFileSync(bindingFile,JSON.stringify({openId:confirmed,clientId:process.env.BILI_CLIENT_ID}),{flag:'wx'});
      account.verified=true;
    }
  }
  return {ok:true,message:(account.verified?'已核对绑定账号':'已读取授权账号，待在本机核对并绑定 OpenID')+'：'+account.name+
    '。权限：'+account.scopes.join('、'),...account};
}

export function biliChatAction(conversation,settings,text) {
  if (conversation.proactive || conversation.id!==JSON.stringify(['qq-onebot',settings.accountId,'private',settings.ownerId])) return null;
  if (/公众号|推文|改稿|草稿箱/.test(text)) return null;
  if (!/(?:B\s*站|哔哩哔哩|bilibili)/i.test(text)) return null;
  if (/空间|主页/.test(text)) return 'bili-space';
  if (/注册|登录/.test(text)) return 'bili-login';
  if (/创作中心|管理稿件|投稿入口/.test(text)) return 'bili-studio';
  if (/改.{0,5}(昵称|头像|签名|简介)|个人中心|编辑资料/.test(text)) return 'bili-profile';
  if (/账号状态|哪个账号|核验账号|查.{0,6}(账号|权限)|账号.{0,4}(权限|连上|绑定)/.test(text)) return 'bili-check';
  return null;
}
