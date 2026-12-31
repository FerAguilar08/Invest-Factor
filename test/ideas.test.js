import test from 'node:test';
import assert from 'node:assert/strict';
import { DAILY, INTRADAY, SETUPS, createRecord, createWallet, enter, indicators, netGain, recommend, settle, signals, study, summary } from '../src/engine/ideas.js';
import { IdeasLive } from '../src/ideas-live.js';
import { Store } from '../src/store.js';
import { randomPrices } from './fake-alpaca.js';

const data = randomPrices(900);
const prices = Object.entries(data).filter(([s]) => s !== 'SGOV').map(([, p]) => p);
function run(prices, until, c = DAILY) {
  const ind = prices.map((p) => indicators(p, c)), record = createRecord(); let ideas = [];
  for (let i = 0; i < until; i++) { const f = signals(prices, ind, i, c); study(record, prices, i, f, false, c); ideas = recommend(record, f, c); }
  return { record, ideas };
}
test('las probabilidades no ven el futuro', () => {
  const changed = prices.map((p) => p.map((x, i) => (i >= 700 ? x * (1 + i % 3) : x)));
  assert.deepEqual(run(prices, 700), run(changed, 700));
});
test('no sugiere con pocos casos ni si la señal pierde', () => {
  const r = createRecord(), fill = (s, n, gain) => Object.assign(r.stats[s], { n, wins: gain > 0 ? n : 0, sum: n * gain, won: Math.max(0, n * gain), recent: Array(200).fill(gain), recentSum: 200 * gain });
  fill(SETUPS.length, 500, 0.001);
  fill(0, 50, 0.02); fill(1, 500, -0.01); fill(2, 500, 0.0005);
  assert.equal(recommend(r, [[0, 0], [1, 1], [2, 2]], DAILY).length, 0);
  fill(0, 500, 0.02);
  assert.deepEqual(recommend(r, [[0, 0], [1, 1]], DAILY).map((x) => x.k), [0]);
  r.stats[0].recentSum = 200 * 0.004;
  assert.ok(Math.abs(recommend(r, [[0, 0]], DAILY)[0].expected - 0.004) < 1e-9);
});
test('deja correr la ganancia y vende cuando empieza a bajar', () => {
  const c = { ...DAILY, trail: 0.05, stop: 0.08, maxSteps: 60 }, w = createWallet();
  enter(w, { key: 'A', s: 0, expected: 0.01 }, 100, 0, c);
  [110, 130, 125].forEach((p, i) => settle(w, i + 1, () => p, () => i + 1, false, c));
  assert.equal(w.open.length, 1);
  settle(w, 4, () => 123, () => 4, false, c);
  assert.equal(w.closed[0].reason, 'bajando');
  assert.ok(Math.abs(w.closed[0].gain - netGain(100, 123, 0.001)) < 1e-9);
});
test('la cartera vende en la meta, en el freno y por tiempo, y cobra costos', () => {
  const FIXED = { ...DAILY, trail: 0, target: 0.03, stop: 0.08, maxSteps: 5 };
  const idea = (key) => ({ key, s: 0, expected: 0.005 }), w = createWallet();
  assert.ok(enter(w, idea('A'), 100, 0, DAILY)); assert.ok(enter(w, idea('B'), 100, 0, DAILY)); assert.ok(enter(w, idea('C'), 100, 0, DAILY));
  assert.equal(enter(w, idea('A'), 100, 0, DAILY), false);
  const at = (t, p) => settle(w, t, (k) => p[k], (o) => t - o.t, false, FIXED);
  at(1, { A: 104, B: 90, C: 101 });
  assert.deepEqual(w.closed.map((x) => x.reason), ['freno', 'meta']);
  at(5, { C: 101 });
  assert.equal(w.closed[0].reason, 'tiempo');
  const expected = 100 + 20 * (netGain(100, 104, 0.001) + netGain(100, 90, 0.001) + netGain(100, 101, 0.001));
  assert.ok(Math.abs(w.cash - expected) < 1e-9 && Math.abs(w.value - expected) < 1e-9);
});

// Días de bolsa inventados: el precio cae de golpe a media mañana y siempre rebota.
const START = Date.parse('2026-10-05T13:30:00Z'), BAR = 300_000;
function market() {
  const bars = [];
  for (let d = 0; d < 45; d++) {
    if ([5, 6].includes(d % 7)) continue;
    const winter = d >= 27 ? 3600_000 : 0; // cambio de horario
    for (let i = 0; i < 78; i++) bars.push({ t: START + d * 864e5 + winter + i * BAR, dip: (i >= 30 && i < 33) ? 0.985 : 1, n: bars.length });
  }
  return bars;
}
function live(mode = 'auto') {
  const bars = market(), clock = { t: bars.at(-79).t + BAR };
  const broker = { async fiveMinuteBars(symbols, start) { return Object.fromEntries(symbols.map((s, k) => [s, bars.filter((b) => b.t >= Date.parse(start) && b.t <= clock.t).map((b) => ({ t: b.t, close: (100 + k) * 1.0001 ** b.n * b.dip * (1 + ((b.n * (k + 3)) % 7) * 1e-4) }))])); } };
  const store = new Store(), ideas = new IdeasLive({ broker, store, symbols: ['A', 'B', 'C', 'D', 'E', 'F'], now: () => clock.t, config: { ...INTRADAY, minCases: 30 } });
  return { bars, clock, store, broker, ideas, mode };
}
test('en vivo automático: compra, vende y termina el día sin nada abierto', async () => {
  const { bars, clock, ideas } = live();
  await ideas.setMode('auto');
  assert.equal(ideas.status().wallet.n + ideas.status().wallet.open.length, 0, 'no compra cosas del pasado');
  let most = 0;
  for (const b of bars.slice(-78)) { clock.t = b.t + BAR; await ideas.tick(); most = Math.max(most, ideas.status().wallet.open.length); }
  const { wallet } = ideas.status();
  assert.ok(most > 0 && most <= 5); assert.ok(wallet.n > 0); assert.equal(wallet.open.length, 0);
  assert.ok(wallet.value > 100);
});
test('en vivo con permiso: solo compra lo que aceptas, y lo viejo vence', async () => {
  const { bars, clock, ideas } = live();
  await ideas.setMode('manual');
  for (const b of bars.slice(-78)) { clock.t = b.t + BAR; await ideas.tick(); if (ideas.status().ideas.length) break; }
  const [first, second] = ideas.status().ideas;
  assert.equal(ideas.status().wallet.open.length, 0);
  ideas.take(first.key);
  assert.throws(() => ideas.take(first.key), /ya pasó/);
  assert.equal(ideas.status().wallet.open.length, 1);
  clock.t += 4 * BAR;
  assert.throws(() => ideas.take(second.key), /ya pasó/);
  ideas.sell(first.key);
  assert.equal(ideas.status().wallet.open.length, 0);
});
test('en vivo: si se apagó con algo comprado, al volver otro día lo vende', async () => {
  const a = live();
  const bars = a.bars;
  await a.ideas.setMode('manual');
  const s = a.ideas.state;
  enter(s.wallet, { key: 'A', s: 0, expected: 0.01 }, 100, bars.at(-79).t, INTRADAY);
  a.ideas.save(s);
  a.clock.t = bars.at(-70).t + BAR;
  const again = new IdeasLive({ broker: a.broker, store: a.store, symbols: ['A', 'B', 'C', 'D', 'E', 'F'], now: () => a.clock.t });
  await again.tick();
  assert.equal(again.status().wallet.open.length, 0); assert.equal(again.status().wallet.n, 1);
});
test('resumen vacío', () => assert.equal(summary(createRecord(), 0), null));
