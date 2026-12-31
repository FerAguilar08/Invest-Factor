import test from 'node:test';
import assert from 'node:assert/strict';
import { Alpaca } from '../src/broker/alpaca.js';
import { review } from '../src/phone.js';
import { fakeAlpaca, weekdays } from './fake-alpaca.js';
import { STRONG } from '../src/engine/config.js';

const dates = weekdays(420, new Date('2026-06-30'));
async function setup(t) {
  const prices = Object.fromEntries(['SPY', ...STRONG.stocks].map((s, k) => [s, dates.map((_, i) => 100 * (1.0005 + k * 1e-5) ** i)]));
  const fake = await fakeAlpaca({ dates, prices });
  t.after(fake.close);
  fake.state.day = 400;
  const broker = new Alpaca({ keyId: 'k', secret: 's', tradeUrl: fake.url, dataUrl: fake.url });
  const now = () => Date.parse(`${dates[fake.state.day]}T16:00:00Z`);
  let memory = null;
  // Cada revisión arranca de cero y solo recuerda lo guardado, como en la vida real.
  const go = async (choices) => { const r = await review({ broker, choices, memory, wait: 1, now }); memory = JSON.parse(JSON.stringify(r.memory)); return JSON.parse(JSON.stringify(r.state)); };
  return { fake, prices, now, go };
}

test('cel: con la bolsa cerrada enseña qué haría, sin mandar nada', async (t) => {
  const { fake, go } = await setup(t);
  fake.state.open = false;
  const s = await go({ mode: 'auto' });
  assert.equal(s.mode, 'auto');
  assert.equal(s.preview.length, 6);
  assert.equal(fake.state.orders.length, 0);
});
test('cel: automático compra una vez y recuerda entre revisiones', async (t) => {
  const { fake, go } = await setup(t);
  const a = await go({ mode: 'auto' });
  assert.equal(a.positions.length, 6);
  assert.equal(fake.state.orders.length, 6);
  await go({ mode: 'auto' });
  fake.state.day++;
  const b = await go({ mode: 'auto' });
  assert.equal(fake.state.orders.length, 6);
  assert.deepEqual([b.series.length, b.baseline.date], [2, dates[400]]);
});
test('cel: con permiso solo hace lo aceptado, una vez, y calla lo rechazado', async (t) => {
  const { fake, now, go } = await setup(t);
  const a = await go({ mode: 'manual' });
  assert.equal(a.proposals.length, 6);
  assert.equal(fake.state.orders.length, 0);
  const at = now() + 1000, best = a.proposals.find((p) => p.symbol !== 'SPY').symbol;
  const choices = { mode: 'manual', answers: { 'buy:SPY': { yes: true, amount: 49.5, at }, [`buy:${best}`]: { yes: false, amount: 9.9, at } } };
  fake.state.day++;
  const b = await go(choices);
  assert.deepEqual(fake.state.orders.map((o) => o.symbol), ['SPY']);
  assert.ok(!b.proposals.some((p) => p.symbol === best) && b.proposals.length === 4);
  assert.equal(b.answersAt, at);
  fake.state.day++;
  await go(choices);
  assert.equal(fake.state.orders.length, 1);
});
test('cel: si la bolsa está cerrada, el "sí" espera; si pide más de lo que viste, no se hace', async (t) => {
  const { fake, now, go } = await setup(t);
  await go({ mode: 'manual' });
  const at = now() + 1000;
  fake.state.open = false;
  const s = await go({ mode: 'manual', answers: { 'buy:SPY': { yes: true, amount: 49.5, at } } });
  assert.equal(s.answersAt, 0);
  fake.state.open = true;
  await go({ mode: 'manual', answers: { 'buy:SPY': { yes: true, amount: 20, at } } });
  assert.equal(fake.state.orders.length, 0);
});
test('cel: apagar no compra, y el freno se recuerda hasta reanudar', async (t) => {
  const { fake, prices, now, go } = await setup(t);
  await go({ mode: 'off' });
  assert.equal(fake.state.orders.length, 0);
  await go({ mode: 'auto' });
  for (const s in prices) for (let i = 401; i < 420; i++) prices[s][i] *= 0.6;
  fake.state.day++;
  assert.equal((await go({ mode: 'auto' })).paused, true);
  assert.equal((await go({ mode: 'auto' })).paused, true);
  const resumeAt = now();
  assert.equal((await go({ mode: 'auto', resumeAt })).paused, false);
});
