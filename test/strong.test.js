import test from 'node:test';
import assert from 'node:assert/strict';
import { decideStrong, ranking } from '../src/engine/strong.js';
import { backtest } from '../src/engine/backtest.js';
import { STRONG } from '../src/engine/config.js';
import { weekdays } from './fake-alpaca.js';

const dates = weekdays(330, new Date('2026-06-19')), today = '2026-06-22';
const make = () => Object.fromEntries(['SPY', ...STRONG.stocks].map((s, k) => [s, dates.map((_, i) => 100 * (1 + k * 1e-4) ** i)]));
const run = (o) => decideStrong({ closes: make(), dates, today, positions: {}, cash: 100, config: STRONG, ...o });
const best = STRONG.stocks.slice(-5);

test('mitad al S&P 500 y 10% a cada una de las 5 más fuertes, sin gastar de más', () => {
  const { orders } = run();
  const got = Object.fromEntries(orders.map((o) => [o.symbol, o.amount]));
  assert.deepEqual(Object.keys(got).sort(), ['SPY', ...best].sort());
  assert.ok(Math.abs(got.SPY - 49.5) < 1e-9);
  assert.ok(best.every((s) => Math.abs(got[s] - 9.9) < 1e-9));
});
test('la lista solo cambia al empezar otro mes y no ve el mes actual', () => {
  const closes = make(), before = ranking({ closes, dates, today, stocks: STRONG.stocks });
  const june = dates.findIndex((d) => d >= '2026-06');
  for (let i = june; i < dates.length; i++) closes[STRONG.stocks[0]][i] *= 50;
  assert.deepEqual(ranking({ closes, dates, today, stocks: STRONG.stocks }), before);
  // Tampoco cuenta el último mes completo: se salta a propósito.
  for (let i = 0; i < june - 22; i++) closes[STRONG.stocks[0]][i] /= i < june - 100 ? 10 : 1;
  assert.equal(ranking({ closes, dates, today, stocks: STRONG.stocks })[0].symbol, STRONG.stocks[0]);
});
test('cambia la que salió de la lista y deja quietas a las demás', () => {
  const held = Object.fromEntries([['SPY', 50], ...best.slice(1).map((s) => [s, 10]), ['AAPL', 9]]);
  const { orders } = run({ positions: held, cash: 1 });
  assert.deepEqual(orders.map((o) => [o.symbol, o.side]), [['AAPL', 'sell'], [best[0], 'buy']]);
  assert.ok(orders[1].amount <= 10);
});
test('con el freno vende lo que sale, pero no compra', () => {
  const { orders } = run({ positions: { SPY: 50, AAPL: 9 }, cash: 41, paused: true });
  assert.deepEqual(orders.map((o) => [o.symbol, o.side]), [['AAPL', 'sell']]);
});
test('si todo creció y falta una, vende excedentes para comprarla', () => {
  const held = Object.fromEntries([['SPY', 58], ...best.slice(1).map((s) => [s, 10.5])]);
  const { orders } = run({ positions: held, cash: 0 });
  const buy = orders.find((o) => o.side === 'buy'), sold = orders.filter((o) => o.side === 'sell').reduce((a, o) => a + o.amount, 0);
  assert.equal(orders[0].symbol, 'SPY');
  assert.equal(buy.symbol, best[0]);
  assert.ok(buy.amount <= sold);
});
test('la prueba histórica no usa el futuro', () => {
  const a = make(), b = make();
  for (const s in b) for (let i = 310; i < 330; i++) b[s][i] *= 1 + (i % 4);
  const go = (closes) => backtest({ dates, closes, config: STRONG, start: 280 }).curve.slice(0, 30);
  assert.deepEqual(go(a), go(b));
});
