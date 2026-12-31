import test from 'node:test';
import assert from 'node:assert/strict';
import { createRace, replay, step, STRATEGIES } from '../src/engine/fast.js';
import { FastLive, regularHours } from '../src/fast-live.js';
import { Store } from '../src/store.js';
import { createApp } from '../src/app.js';

const id = (r, x) => r.racers.find((y) => y.id === x);
const dates = Array.from({ length: 80 }, (_, i) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10));

test('compra la que más subió y cobra las dos comisiones al brincar', () => {
  const race = createRace(['A', 'B']);
  step(race, 0, [100, 100]);
  step(race, 1, [110, 100]);
  const r = id(race, 'cohete');
  assert.equal(r.held, 0);
  assert.ok(Math.abs(r.value - 99.9) < 1e-9);
  step(race, 2, [110, 120]);
  assert.equal(r.held, 1);
  assert.ok(Math.abs(r.value - 100 * 0.999 ** 3) < 1e-9);
  assert.equal(r.hops, 2);
  assert.equal(id(race, 'rebote').held, 0);
});
test('con precios planos nadie gana, y quien brinca pierde por costos', () => {
  const r = replay({ symbols: ['A', 'B', 'C'], dates, prices: dates.map(() => [10, 20, 30]) }, 2020);
  assert.ok(id(r, 'volado').values.at(-1) < 95);
  assert.ok(Math.abs(id(r, 'quieto').values.at(-1) - 99.9) < 1e-9);
});
test('la carrera no ve el futuro', () => {
  const prices = dates.map((_, i) => [100 + (i % 7), 100 + (i % 5) * 2, 100 + i]);
  const other = prices.map((p, i) => (i > 50 ? p.map((x) => x * 9) : p));
  const a = replay({ symbols: ['A', 'B', 'C'], dates, prices }, 2020), b = replay({ symbols: ['A', 'B', 'C'], dates, prices: other }, 2020);
  for (const s of STRATEGIES) assert.deepEqual(id(a, s.id).values.slice(0, 31), id(b, s.id).values.slice(0, 31));
});
test('horario de la bolsa, con horario de verano e invierno', () => {
  assert.equal(regularHours(Date.parse('2026-07-01T13:30:00Z')), true);
  assert.equal(regularHours(Date.parse('2026-12-01T13:30:00Z')), false);
  assert.equal(regularHours(Date.parse('2026-12-01T20:55:00Z')), true);
  assert.equal(regularHours(Date.parse('2026-12-01T21:00:00Z')), false);
});

const OPEN = Date.parse('2026-12-01T14:30:00Z'), BAR = 300_000;
function live() {
  let scale = 1, calls = 0;
  const clock = { t: OPEN + 30 * BAR };
  const broker = {
    async fiveMinuteBars(symbols, start) {
      calls++;
      const out = {};
      symbols.forEach((s, k) => {
        out[s] = [];
        for (let i = 0; i < 70; i++) { const t = OPEN + i * BAR; if (t >= Date.parse(start) && t <= clock.t) out[s].push({ t, close: (100 + k + ((i * (k + 1)) % 5)) * (k === 0 ? scale : 1) }); }
      });
      return out;
    },
  };
  const store = new Store();
  return { clock, store, broker, split: () => { scale = 0.1; }, calls: () => calls, fast: new FastLive({ broker, store, symbols: ['A', 'B', 'C'], now: () => clock.t }) };
}
test('en vivo: calienta con lo anterior, avanza por bloques terminados y no repite', async () => {
  const { clock, fast } = live();
  await fast.start();
  assert.equal(fast.status().times.length, 0);
  clock.t += 3 * BAR;
  await fast.tick(); await fast.tick();
  assert.equal(fast.status().times.length, 3);
  await assert.rejects(fast.start(), /corriendo/);
});
test('en vivo: sobrevive un reinicio y se pone al corriente igual', async () => {
  const a = live(), b = live();
  await a.fast.start(); await b.fast.start();
  for (let i = 0; i < 12; i++) { a.clock.t += BAR; await a.fast.tick(); }
  b.clock.t += 12 * BAR;
  await new FastLive({ broker: b.broker, store: b.store, symbols: ['A', 'B', 'C'], now: () => b.clock.t }).tick();
  assert.deepEqual(a.fast.status().racers, b.fast.status().racers);
});
test('en vivo: un split no crea ni borra dinero', async () => {
  const a = live(), b = live();
  await a.fast.start(); await b.fast.start();
  for (const x of [a, b]) { x.clock.t += 10 * BAR; await x.fast.tick(); }
  b.split();
  for (const x of [a, b]) { x.clock.t += 5 * BAR; await x.fast.tick(); }
  a.fast.status().racers.forEach((r, k) => assert.ok(Math.abs(r.values.at(-1) - b.fast.status().racers[k].values.at(-1)) < 0.001));
});
test('en vivo: en pausa no avanza, y empezar de cero borra', async () => {
  const { clock, fast, calls } = live();
  await fast.start(); fast.pause();
  const n = calls(); clock.t += BAR; await fast.tick();
  assert.equal(calls(), n);
  fast.reset();
  assert.equal(fast.status().state, 'off');
});
test('web: la página rápida funciona sin claves y la parte en vivo avisa', async (t) => {
  const server = createApp({ setupError: 'faltan claves' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  for (const p of ['/', '/plan.js', '/plan.css', '/backtest.js', '/strategy.js', '/strong.js', '/indicators.js', '/config.js', '/sugerencias.html', '/sugerencias.js', '/sugerencias.css', '/ideas.js', '/cartera.html', '/rapido.html', '/rapido.js', '/rapido.css', '/fast.js']) assert.equal((await fetch(url + p)).status, 200, p);
  assert.equal((await fetch(`${url}/api/fast`)).status, 503);
});
