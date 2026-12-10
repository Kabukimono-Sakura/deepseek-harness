import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { PetClient, PetPresenter } from '../src/channels/pet.ts';

test('desktop sling reflects off all four edges and places the pig away from its anchor', () => {
  const context = {};
  runInNewContext(readFileSync(new URL('../src/pet/companion-sling-physics.js',import.meta.url),'utf8'),context);
  const {step,randomPig} = context.CompanionSlingPhysics;
  const bounds = {width:1200,height:800};
  const cases = [
    [{x:22,y:300,vx:-500,vy:0},'x',20,'vx',1],
    [{x:1178,y:300,vx:500,vy:0},'x',1180,'vx',-1],
    [{x:400,y:22,vx:0,vy:-500},'y',20,'vy',1],
    [{x:400,y:778,vx:0,vy:500},'y',780,'vy',-1],
  ];
  for (const [start, axis, edge, velocity, sign] of cases) {
    const ball = step({...start,r:20},.01,bounds);
    assert.equal(ball[axis],edge);
    assert.equal(Math.sign(ball[velocity]),sign);
  }
  const anchor = {x:55,y:90};
  const nearOneCorner = randomPig(bounds,anchor,()=>0);
  assert.ok(Math.hypot(nearOneCorner.x-anchor.x,nearOneCorner.y-anchor.y)>260);
  const another = randomPig(bounds,anchor,()=>.5);
  assert.notEqual(another.x,nearOneCorner.x);
  assert.ok(another.y>86 && another.y<bounds.height-50);
});

function fixture() {
  const calls = [];
  let failBroadcast = false;
  const client = new PetClient('http://127.0.0.1:3847', { fetch: async (url, options) => {
    const path = url.pathname.split('/').at(-1);
    calls.push({ url, options, body: options.body && JSON.parse(options.body) });
    if (options.method === 'DELETE') return new Response(null, { status: 204 });
    if (path === 'lock') return Response.json({ ok: true, lockId: 'our-lease' });
    if (path === 'broadcast' && failBroadcast) return Response.json({ ok: false, reason: 'lock-lost' });
    return Response.json({ ok: true });
  } });
  return { client, calls, loseLock: () => { failBroadcast = true; } };
}

test('pet output is restricted to explicit loopback origins', () => {
  for (const origin of ['https://example.com', 'http://localhost:3847', 'http://127.0.0.1/a', 'http://user:pass@127.0.0.1', 'http://127.0.0.1/?x=1']) {
    assert.throws(() => new PetClient(origin), /loopback/);
  }
});

test('reply uses a scoped lock and broadcasts without another model call', async () => {
  const { client, calls } = fixture();
  const presenter = new PetPresenter(client);
  await presenter.thinking();
  await presenter.reply('你好');
  await presenter.close();
  const broadcast = calls.find(call => call.url.pathname.endsWith('/broadcast'));
  assert.equal(broadcast.url.searchParams.get('lock'), 'our-lease');
  assert.equal(broadcast.url.searchParams.get('pet'), 'main');
  assert.equal(broadcast.url.searchParams.get('surface'), 'desktop');
  assert.equal(broadcast.body.text, '你好');
  assert.equal(broadcast.options.redirect, 'error');
  assert.equal(calls.some(call => /\/(chat|whisper)$/.test(call.url.pathname)), false);
  assert.deepEqual(calls.find(call => call.url.pathname.endsWith('/release')).body, { lockId: 'our-lease' });
});

test('user takeover stops the reply; it does not force release or reacquire', async () => {
  const { client, calls, loseLock } = fixture();
  let warnings = 0;
  const presenter = new PetPresenter(client, () => { warnings++; });
  loseLock();
  await presenter.reply('reply');
  assert.equal(warnings, 1);
  assert.equal(calls.filter(call => call.url.pathname.endsWith('/lock')).length, 1);
  assert.equal(calls.some(call => call.body?.force), false);
  await presenter.close();
});

test('an unavailable pet does not reject a completed conversation reply', async () => {
  const client = new PetClient('http://127.0.0.1:3847', { fetch: async () => { throw new Error('offline'); } });
  let warnings = 0;
  const presenter = new PetPresenter(client, () => { warnings++; });
  await presenter.thinking();
  await presenter.reply('still available in the CLI');
  await presenter.close();
  assert.equal(warnings, 2);
});
