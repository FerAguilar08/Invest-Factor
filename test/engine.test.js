import test from 'node:test';
import assert from 'node:assert/strict';
import { decide } from '../src/engine/strategy.js';
import { backtest } from '../src/engine/backtest.js';
import { sma, momentum, maxDrawdown } from '../src/engine/indicators.js';
import { MEDIUM, maxWeight } from '../src/engine/config.js';
import { randomPrices, weekdays } from './fake-alpaca.js';

const line = (days, daily) => Array.from({ length: days }, (_, i) => 100 * (1 + daily) ** i * (1 + (i % 2) * 0.002));
const market = (daily) => Object.fromEntries(['SGOV', 'VTI', 'VXUS', ...MEDIUM.stocks].map((s) => [s, line(300, s === 'SGOV' ? 0.0001 : daily)]));
const run = (o) => decide({ positions: {}, cash: 100, config: MEDIUM, ...o });

test('indicadores', () => {
  assert.equal(sma([1, 2, 3, 4], 2), 3.5);
  assert.equal(sma([1], 2), null);
  assert.equal(maxDrawdown([100, 120, 90, 130]), -0.25);
  const c = Array(253).fill(100); c[231] = 150;
  assert.equal(momentum(c), 0.5);
});
test('con todo subiendo reparte según el plan y no gasta de más', () => {
  const { orders } = run({ closes: market(0.001) });
  const got = Object.fromEntries(orders.map((o) => [o.symbol, o.amount]));
  assert.ok(Math.abs(got.VTI - 35) < 1e-9 && Math.abs(got.VXUS - 10) < 1e-9);
  assert.equal(orders.filter((o) => MEDIUM.stocks.includes(o.symbol)).length, 3);
  assert.ok(orders.reduce((a, o) => a + o.amount, 0) <= 99 + 1e-9);
  assert.equal(orders.at(-1).symbol, 'SGOV');
});
test('con todo bajando solo compra la base tranquila', () => {
  assert.deepEqual(run({ closes: market(-0.001) }).orders.map((o) => o.symbol), ['SGOV']);
});
test('si la tendencia se rompe vende todo, aunque el freno esté activo, y no compra', () => {
  const { orders } = run({ closes: market(-0.001), positions: { VTI: 35, AAPL: 5 }, cash: 60, paused: true });
  assert.deepEqual(orders.map((o) => [o.symbol, o.side, o.all]), [['VTI', 'sell', true], ['AAPL', 'sell', true]]);
});
test('no hace nada si la cartera ya está bien', () => {
  const closes = market(0.001);
  const { targets } = run({ closes });
  const positions = Object.fromEntries(Object.entries(targets).filter(([, w]) => w).map(([s, w]) => [s, w * 100]));
  assert.deepEqual(run({ closes, positions, cash: 1 }).orders, []);
});
test('vende base tranquila para pagar compras cuando vuelve la tendencia', () => {
  const { orders } = run({ closes: market(0.001), positions: { SGOV: 99 }, cash: 1 });
  assert.equal(orders[0].symbol, 'SGOV'); assert.equal(orders[0].side, 'sell');
  const buys = orders.filter((o) => o.side === 'buy').reduce((a, o) => a + o.amount, 0);
  assert.ok(buys <= orders[0].amount + 1e-9 && buys > 59);
});
test('no puede ver el futuro', () => {
  const closes = randomPrices(400), changed = structuredClone(closes);
  for (const s in changed) for (let i = 300; i < 400; i++) changed[s][i] *= 5;
  assert.deepEqual(run({ closes, end: 300 }), run({ closes: changed, end: 300 }));
});
test('la prueba histórica no crea dinero de la nada', () => {
  const dates = weekdays(600), closes = Object.fromEntries(Object.keys(randomPrices(1)).map((s) => [s, Array(600).fill(100)]));
  const r = backtest({ dates, closes, config: MEDIUM });
  assert.ok(r.final <= 100 && r.final > 99);
});
test('máximos por inversión', () => {
  assert.equal(maxWeight(MEDIUM, 'AAPL'), 0.05); assert.equal(maxWeight(MEDIUM, 'GME'), 0);
});
