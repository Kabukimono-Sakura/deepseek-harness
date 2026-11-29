import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {NapcatLoginClient} from '../scripts/napcat-login-client.mjs';
test('separate panel processes reuse WebUI credentials instead of exhausting login rate',async t=>{
  const root=mkdtempSync(join(tmpdir(),'napcat-cache-'));
  t.after(()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));rmSync(root,{recursive:true,force:true});});
  let logins=0;
  const options={cacheFile:join(root,'session.json'),token:async()=>'local-test-token',request:async url=>{
    if(url.endsWith('auth/login'))logins++;
    return {ok:true,json:async()=>({code:0,data:url.endsWith('auth/login')?{Credential:'test-session'}:{isLogin:false}})};
  }};
  for(let i=0;i<12;i++)await new NapcatLoginClient(options).request('CheckLoginStatus');
  assert.equal(logins,1);
});
test('rate limiting persists cooldown across new clients without changing NapCat protection',async t=>{
  const root=mkdtempSync(join(tmpdir(),'napcat-cooldown-'));
  t.after(()=>{assert.equal(dirname(resolve(root)),resolve(tmpdir()));rmSync(root,{recursive:true,force:true});});
  let requests=0;
  const options={cacheFile:join(root,'session.json'),token:async()=>'test-token',request:async()=>{requests++;return {ok:true,json:async()=>({code:-1,message:'login rate limit'})};}};
  await assert.rejects(new NapcatLoginClient(options).request('CheckLoginStatus'),/频率受限/);
  await assert.rejects(new NapcatLoginClient(options).request('CheckLoginStatus'),/频率受限/);
  assert.equal(requests,1);
});
