import test from 'node:test';
import assert from 'node:assert/strict';
import { range, score, stepBets } from '../src/score.js';
import { readDecisions } from '../src/engine/judge.js';
import { AI } from '../src/engine/config.js';

const bars = (a, b) => [{ date: '2026-01-01', close: 100 }, { date: '2026-01-31', close: a }, { date: '2026-02-02', close: b }];
const history = { SPY: bars(105, 50), NVDA: bars(110, 1), KO: bars(101, 900) }, mark = { date: '2026-01-01', ratio: 1 };
const j = (symbol, action, more) => ({ at: Date.parse('2026-01-02T15:00:00Z'), symbol, action, status: 'done', chance: 0.6, days: 30, mark, spy: mark, ...more });

test('calificación: se decide con el precio del día que vence y ya no cambia', () => {
  const journal = [j('NVDA', 'buy'), j('KO', 'sell'), j('KO', 'buy', { status: 'blocked' })];
  const open = stepBets([], { journal, history, today: '2026-02-01' });
  assert.ok(open.every((b) => b.due === '2026-02-01' && !b.result)); // todavía no termina el día
  const done = stepBets(open, { journal, history, today: '2026-02-03' });
  assert.deepEqual(done.map((b) => [b.symbol, b.result.hit, Number(b.result.edge.toFixed(4))]), [['NVDA', true, 0.05], ['KO', true, 0.04], ['KO', false, -0.04]]);
  const later = { SPY: bars(1, 1), NVDA: bars(1, 1), KO: bars(1, 1) };
  assert.deepEqual(stepBets(done, { journal, history: later, today: '2026-06-01' }), done);
  const s = score(done);
  assert.deepEqual([s.n, s.hits, s.verdict, s.critic], [2, 2, 'early', { n: 1, right: 1 }]);
});
test('calificación: no se infla repitiendo, ni cuenta lo que no es apuesta o no se hizo', () => {
  const journal = [j('NVDA', 'buy'), j('NVDA', 'hold'), j('SPY', 'buy'), j('KO', 'sell', { chance: 0.5 }), j('KO', 'buy', { status: 'rejected' }), j('KO', 'buy', { status: 'pending' }), j('KO', 'hold', { chance: undefined })];
  const bets = stepBets([], { journal, history, today: '2026-01-05' });
  assert.deepEqual(bets.map((b) => b.symbol), ['NVDA']);
  journal[5].status = 'done'; // después la persona dijo que sí
  assert.deepEqual(stepBets(bets, { journal, history, today: '2026-01-06' }).map((b) => b.symbol), ['NVDA', 'KO']);
});
test('calificación: con 30 distingue habilidad, suerte y pérdida', () => {
  const many = (hits, n) => Array.from({ length: n }, (_, i) => ({ symbol: 'KO', up: true, blocked: false, chance: 0.6, due: '2026-02-01', result: { hit: i < hits, edge: i < hits ? 0.02 : -0.02 } }));
  assert.deepEqual([[29, 29], [24, 30], [17, 30], [5, 30]].map(([h, n]) => score(many(h, n)).verdict), ['early', 'good', 'luck', 'bad']);
  const [lo, hi] = range(15, 30);
  assert.ok(Math.abs(lo - 0.3315) < 0.001 && Math.abs(hi - 0.6685) < 0.001);
  assert.equal(score([]).verdict, 'early');
});
test('sin pronóstico no se opera; aguantar y el S&P 500 no lo necesitan', () => {
  const x = (symbol, weight, more) => ({ symbol, weight, reason: 'r', ...more });
  const { good, bad } = readDecisions([x('NVDA', 0.1), x('KO', 0.1, { chance: 0.99, days: 30 }), x('V', 0.1, { chance: 0.6, days: 2 }), x('SPY', 0.5), x('XOM', null), x('CVX', 0, { chance: 0.5, days: 60 })], AI);
  assert.deepEqual([good.map((g) => g.symbol), bad.length], [['SPY', 'XOM', 'CVX'], 3]);
});
