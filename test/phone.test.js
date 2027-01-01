import test from 'node:test';
import assert from 'node:assert/strict';
import { Alpaca } from '../src/broker/alpaca.js';
import { nextReview, review } from '../src/phone.js';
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
  const go = async (choices, ai) => { const r = await review({ broker, choices, ai, memory, wait: 1, now }); memory = JSON.parse(JSON.stringify(r.memory)); return JSON.parse(JSON.stringify(r.state)); };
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
test('cel: el S&P 500 se compara desde la primera compra y con el precio del momento', async (t) => {
  const { fake, prices, go } = await setup(t);
  const sp = (s) => s.series.map((r) => Math.round(r.sp500 * 1000) / 1000), close = prices.SPY;
  fake.state.open = false;
  assert.deepEqual(sp(await go({ mode: 'auto' })), [100]);
  // Abre 5% abajo del cierre y ahí compra: esa caída no cuenta para nadie.
  fake.state.open = true; fake.state.day = 401; fake.state.spyNow = close[400] * 0.95;
  assert.deepEqual(sp(await go({ mode: 'auto' })), [100, 100]);
  // El mismo día el S&P sube 2%: se ve de inmediato, sin esperar al cierre.
  fake.state.spyNow = close[400] * 0.95 * 1.02;
  assert.deepEqual(sp(await go({ mode: 'auto' })), [100, 102]);
  // Otro día: lo de ayer se queda como se vio ayer.
  fake.state.day = 402; fake.state.spyNow = close[400] * 0.95 * 1.1;
  assert.deepEqual(sp(await go({ mode: 'auto' })), [100, 102, 110]);
  // Un dividendo ajusta los cierres pasados: la compra queda más abajo, y hoy el precio real no cambia.
  for (let i = 0; i <= 400; i++) close[i] *= 0.99;
  assert.equal(sp(await go({ mode: 'auto' })).at(-1), Math.round(110 / 0.99 * 1000) / 1000);
  // Si ya se tiene SPY, su precio sale de la cuenta aunque falle la otra consulta.
  fake.state.noPrice = true;
  assert.ok((await go({ mode: 'auto' })).series.at(-1).sp500 > 110);
});
test('cel: sin precio del momento no inventa: avisa y no compara', async (t) => {
  const { fake, go } = await setup(t);
  fake.state.noPrice = true;
  const s = await go({ mode: 'manual' });
  assert.ok(s.series.every((r) => r.sp500 === null) && /S&P 500/.test(s.warning));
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
test('IA: aparta una empresa el mismo día, entra la siguiente, y no puede hacer más que eso', async (t) => {
  const { fake, go } = await setup(t);
  const a = await go({ mode: 'auto' });
  const top = a.positions.filter((p) => p.symbol !== 'SPY').map((p) => p.symbol);
  const n = fake.state.orders.length;
  const b = await go({ mode: 'auto' }, { summary: 'Aparté una.', avoid: [{ symbol: top[0], reason: 'Fraude contable' }, { symbol: 'SPY', reason: 'x' }, { symbol: 'NOPE', reason: 'x' }, { symbol: top[1], reason: '' }] });
  assert.deepEqual(b.avoid.map((x) => x.symbol), [top[0]]);
  assert.deepEqual(fake.state.orders.slice(n).map((o) => o.side), ['sell', 'buy']);
  assert.ok(b.positions.length === 6 && !b.positions.some((p) => p.symbol === top[0]));
  assert.equal(b.ai.summary, 'Aparté una.');
  const c = await go({ mode: 'auto' }, { summary: 'Muchas.', avoid: top.slice(1).map((symbol) => ({ symbol, reason: 'x' })) });
  assert.equal(c.avoid.length, 2);
});
test('IA: lo apartado se recuerda y no vuelve a comprarse', async (t) => {
  const { fake, go } = await setup(t);
  fake.state.open = false;
  const a = await go({ mode: 'auto' }), out = a.preview.find((p) => p.symbol !== 'SPY').symbol;
  const b = await go({ mode: 'auto' }, { summary: '', avoid: [{ symbol: out, reason: 'Quiebra' }] });
  assert.ok(b.preview.length === 6 && !b.preview.some((p) => p.symbol === out));
  fake.state.open = true;
  assert.ok(!(await go({ mode: 'auto' })).positions.some((p) => p.symbol === out));
});
test('la siguiente revisión es la que sigue del día, o la del próximo día hábil', () => {
  const nextOpen = '2027-01-04T09:30:00-05:00', at = (x) => new Date(nextReview({ open: true, nextOpen }, Date.parse(x))).toISOString();
  assert.equal(at('2026-12-31T09:48:00-05:00'), '2026-12-31T15:47:00.000Z');
  assert.equal(at('2026-12-31T15:48:00-05:00'), '2027-01-04T14:47:00.000Z');
});
