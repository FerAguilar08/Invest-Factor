import test from 'node:test';
import assert from 'node:assert/strict';
import { Alpaca } from '../src/broker/alpaca.js';
import { Store } from '../src/store.js';
import { Service } from '../src/service.js';
import { MEDIUM } from '../src/engine/config.js';
import { createApp } from '../src/app.js';
import { fakeAlpaca, randomPrices, weekdays } from './fake-alpaca.js';

const dates = weekdays(420, new Date('2026-06-30'));
async function setup(t, { mode = 'auto' } = {}) {
  const prices = randomPrices(420);
  // Tendencia clara para que siempre haya compras.
  for (const s in prices) if (s !== 'SGOV') prices[s] = prices[s].map((_, i) => 100 * 1.001 ** i * (1 + (i % 2) * 0.002));
  const fake = await fakeAlpaca({ dates, prices });
  t.after(fake.close);
  fake.state.day = 400;
  const broker = new Alpaca({ keyId: 'k', secret: 's', tradeUrl: fake.url, dataUrl: fake.url });
  const store = new Store();
  const service = new Service({ broker, store, wait: 1, now: () => Date.parse(`${dates[fake.state.day]}T16:00:00Z`) });
  if (mode) await service.setMode(mode);
  return { fake, broker, store, service, prices };
}

test('solo acepta dinero simulado', () => {
  assert.throws(() => new Alpaca({ tradeUrl: 'https://api.alpaca.markets' }), /simulado/);
  assert.throws(() => new Alpaca({ tradeUrl: 'http://127.0.0.1:1@evil.com' }), /simulado/);
});
test('automático: invierte una vez al día, sin deuda', async (t) => {
  const { fake, service } = await setup(t);
  await service.runCycle();
  assert.ok(fake.state.cash > 0 && fake.state.cash < 3, `efectivo ${fake.state.cash}`);
  assert.ok(Math.abs(fake.state.qty.SPY * 100 * 1.001 ** 400 - 49.5) < 0.1);
  const n = fake.state.orders.length;
  assert.deepEqual(await service.runCycle(), { skipped: 'done' });
  fake.state.day++;
  await service.runCycle();
  assert.equal(fake.state.orders.length, n);
});
test('cuenta solo de práctica: usa IEX, y un día sin precio no provoca ventas', async (t) => {
  const { fake, broker, service, prices } = await setup(t);
  // Cada empresa sube un poco distinto, para que el orden sea claro.
  MEDIUM.stocks.forEach((s, k) => { prices[s] = prices[s].map((v, i) => v * (1 - k * 1e-5) ** i); });
  fake.state.onlyIex = true;
  await service.runCycle();
  const n = fake.state.orders.length;
  assert.ok(n > 0);
  const real = broker.dailyBars.bind(broker);
  broker.dailyBars = async (...a) => { const b = await real(...a); for (const s of Object.keys(fake.state.qty)) if (s !== 'SPY') b[s].splice(-2, 1); return b; };
  fake.state.day++;
  await service.runCycle();
  assert.equal(fake.state.orders.length, n);
});
test('bolsa cerrada: no opera', async (t) => {
  const { fake, service } = await setup(t);
  fake.state.open = false;
  assert.deepEqual(await service.runCycle(), { skipped: 'closed' });
  assert.equal(fake.state.orders.length, 0);
});
test('manual: nada se compra sin permiso, y dos clics mandan una sola orden', async (t) => {
  const { fake, service } = await setup(t, { mode: 'manual' });
  await service.runCycle();
  assert.equal(fake.state.orders.length, 0);
  const vti = (await service.status()).proposals.find((p) => p.symbol === 'SPY');
  assert.ok(vti.card.why.length && vti.card.risks.length && vti.card.loss);
  const r = await Promise.allSettled([service.approve(vti.id), service.approve(vti.id)]);
  assert.deepEqual(r.map((x) => x.status), ['fulfilled', 'rejected']);
  assert.equal(fake.state.orders.length, 1);
});
test('manual: lo rechazado no se vuelve a proponer luego luego', async (t) => {
  const { service } = await setup(t, { mode: 'manual' });
  await service.runCycle();
  service.reject((await service.status()).proposals.find((p) => p.symbol === 'SPY').id);
  await service.runCycle({ force: true });
  const { proposals } = await service.status();
  assert.ok(proposals.length && !proposals.some((p) => p.symbol === 'SPY'));
});
test('una propuesta vieja vence', async (t) => {
  const { fake, service } = await setup(t, { mode: 'manual' });
  await service.runCycle();
  const [p] = (await service.status()).proposals;
  fake.state.day += 3;
  await assert.rejects(service.approve(p.id), /venció/);
  assert.equal(fake.state.orders.length, 0);
});
test('el freno para las compras hasta que la persona reanuda', async (t) => {
  const { fake, service, prices } = await setup(t);
  await service.runCycle();
  for (const s in prices) if (s !== 'SGOV') prices[s][401] *= 0.6;
  fake.state.day = 401;
  const n = fake.state.orders.length;
  const s = await service.status();
  assert.equal(s.paused, true);
  await service.runCycle();
  assert.ok(!fake.state.orders.slice(n).some((o) => o.side === 'buy'));
  await service.resume();
  assert.equal((await service.status()).paused, false);
});
test('si se corta la conexión al mandar, no duplica la orden', async (t) => {
  const { fake, service, store } = await setup(t, { mode: 'manual' });
  await service.runCycle();
  const p = (await service.status()).proposals.find((x) => x.symbol === 'SPY');
  fake.state.dropNextResponse = true;
  await assert.rejects(service.approve(p.id), /No supe/);
  assert.equal(store.proposal('me', p.id).status, 'sending');
  await service.runCycle({ force: true });
  assert.equal(store.proposal('me', p.id).status, 'done');
  assert.ok(!(await service.status()).proposals.some((x) => x.symbol === 'SPY'));
});
test('apagar cancela lo pendiente y bloquea aprobaciones', async (t) => {
  const { fake, service } = await setup(t, { mode: 'manual' });
  await service.runCycle();
  const [p] = (await service.status()).proposals;
  await service.stop();
  await assert.rejects(service.approve(p.id));
  await assert.rejects(service.runCycle());
  assert.equal(fake.state.orders.length, 0);
});
test('otra cuenta empieza su historial de cero', async (t) => {
  const { fake, service } = await setup(t);
  await service.runCycle();
  Object.assign(fake.state, { account: 'paper-2', qty: {}, cash: 50 });
  const s = await service.status();
  assert.equal(s.baseline.equity, 50); assert.equal(s.paused, false);
});

async function web(t, opts) {
  const server = createApp(opts);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}
const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('web: rechaza formularios de otras páginas y pide contraseña', async (t) => {
  const { service } = await setup(t, { mode: 'manual' });
  const open = await web(t, { service });
  assert.equal((await fetch(`${open}/api/stop`, { method: 'POST', body: 'x' })).status, 415);
  assert.equal((await post(`${open}/api/stop`, null)).status, 200);
  const locked = await web(t, { service, password: 'contraseña-larga' });
  assert.equal((await fetch(`${locked}/api/status`)).status, 401);
  assert.equal((await post(`${locked}/api/login`, { password: 'no' })).status, 401);
  const ok = await post(`${locked}/api/login`, { password: 'contraseña-larga' });
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(`${locked}/api/status`, { headers: { cookie } })).status, 200);
});
test('web: sin claves explica qué falta', async (t) => {
  const url = await web(t, { setupError: 'Faltan claves' });
  const res = await fetch(`${url}/api/status`);
  assert.equal(res.status, 503); assert.equal((await res.json()).error, 'setup');
});
