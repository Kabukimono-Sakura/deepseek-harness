import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHmac} from 'node:crypto';
import {inspectAccount,signedHeaders,biliChatAction,personalAccount} from '../scripts/bilibili-account.mjs';
import {beginAuthorization,finishAuthorization} from '../scripts/bilibili-oauth.mjs';

const env={BILI_CLIENT_ID:'demo-client',BILI_CLIENT_SECRET:'example',BILI_ACCESS_TOKEN:'example-token',BILI_REDIRECT_URI:'https://example.com/return'};
test('Bilibili signature follows the published header order and excludes bearer credentials',()=>{
  const headers=signedHeaders(env,'nonce',12345);
  const canonical=['x-bili-accesskeyid:demo-client','x-bili-content-md5:d41d8cd98f00b204e9800998ecf8427e',
    'x-bili-signature-method:HMAC-SHA256','x-bili-signature-nonce:nonce','x-bili-signature-version:2.0','x-bili-timestamp:12345'].join('\n');
  assert.equal(headers.Authorization,createHmac('sha256','example').update(canonical).digest('hex'));
});
test('Bilibili verification requires consistent app, identity and scopes',async()=>{
  const settings={binding:{clientId:'demo-client',openId:'one'}};
  const api=(other='one')=>async url=>Response.json({code:0,data:url.endsWith('/info')?{open_id:'one',name:'test'}:{openid:other,scopes:['USER_INFO']}});
  assert.equal((await inspectAccount(settings,env,api())).verified,true);
  assert.equal((await inspectAccount({},env,api())).verified,false);
  await assert.rejects(inspectAccount(settings,env,api('two')),/不一致/);
  await assert.rejects(inspectAccount({binding:{...settings.binding,openId:'two'}},env,api()),/不一致/);
  await assert.rejects(inspectAccount(settings,{},()=>assert.fail('unexpected request')),/凭证/);
});
test('Bilibili OAuth binds callback and one-use state and checks identity before saving tokens',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'bili-auth-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const start=()=>new URL(beginAuthorization(dir,env).url).searchParams;
  const first=start(),callback=state=>env.BILI_REDIRECT_URI+'?code=test&state='+state;
  const url=callback(first.get('state'));
  const response=async()=>Response.json({code:0,data:{access_token:'saved'}});
  const verify=e=>{assert.equal(e.BILI_ACCESS_TOKEN,'saved');return {name:'test'};};
  assert.equal(first.get('gourl'),env.BILI_REDIRECT_URI);
  await assert.rejects(finishAuthorization(dir,env,url.replace('example.com','invalid.com'),verify,response),/不匹配/);
  await assert.rejects(finishAuthorization(dir,env,url,()=>{throw Error('identity mismatch');},response),/mismatch/);
  assert.equal(existsSync(join(dir,'token.json')),false);
  await assert.rejects(finishAuthorization(dir,env,url,verify,response));
  await finishAuthorization(dir,env,callback(start().get('state')),verify,response);
  assert.equal(JSON.parse(readFileSync(join(dir,'token.json'))).token,'saved');
});
test('Bilibili QQ controls only match an owner private user message',()=>{
  const s={accountId:'account',ownerId:'owner'};
  const c={id:JSON.stringify(['qq-onebot','account','private','owner'])};
  assert.equal(biliChatAction(c,s,'帮我打开 B 站创作中心'),'bili-studio');
  assert.equal(biliChatAction(c,s,'查一下 B站账号权限'),'bili-check');
  assert.equal(biliChatAction(c,s,'帮我写篇介绍 B 站注册流程的公众号推文'),null);
  assert.equal(biliChatAction({...c,proactive:true},s,'查 B站账号'),null);
  assert.equal(biliChatAction({id:'someone else'},s,'查 B站账号'),null);
});
test('personal mode uses the configured public UID without claiming login verification',()=>{
  const account=personalAccount({uid:'12345',nickname:'一条鱼'});
  assert.equal(account.url,'https://space.bilibili.com/12345');
  assert.equal(account.verified,false);
  assert.equal(personalAccount({uid:'../login'}).url,null);
});
