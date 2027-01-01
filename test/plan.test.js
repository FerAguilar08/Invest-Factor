import test from 'node:test';
import assert from 'node:assert/strict';
import { plan } from '../mobile/plan.js';
import { weekOf } from '../src/week.js';

test('meta: el caso malo pide más, y poniendo lo normal se llega la mitad de las veces', () => {
  const { monthly: m, fan } = plan({ have: 2000, target: 50_000, years: 3 });
  assert.ok(m.bad > m.normal && m.normal > m.good && m.good > 0);
  assert.ok(m.normal > 1100 && m.normal < 1330, String(m.normal)); // sin ganar nada serían 1,333
  assert.ok(Math.abs(fan.at(-1).normal / 50_000 - 1) < 0.01 && fan.at(-1).bad < 50_000 && fan.at(-1).good > 50_000);
  assert.deepEqual(plan({ have: 2000, target: 50_000, years: 3 }).monthly, m);
  assert.equal(plan({ have: 40_000, target: 41_000, years: 20 }).monthly.normal, 0);
});
test('semana: se mide contra el cierre de la semana anterior, o contra el arranque', () => {
  const series = [{ date: '2026-12-31', app: 99, sp500: 98 }, { date: '2027-01-08', app: 110, sp500: 101 }], at = Date.parse('2027-01-08T22:00:00Z');
  const d = [{ at, status: 'done', action: 'buy' }, { at, status: 'done', action: 'hold' }, { at, status: 'blocked', action: 'buy' }, { at: at - 9 * 864e5, status: 'done', action: 'buy' }];
  const w = weekOf({ series, baseline: { equity: 100 }, decisions: d, today: '2027-01-08', at, text: ' hola ' });
  assert.deepEqual([w.gain, w.done, w.stopped, w.text, Number(w.sp500.toFixed(4))], [11, 1, 1, 'hola', 0.0306]);
  const first = weekOf({ series: series.slice(0, 1), baseline: { equity: 100 }, decisions: [], today: '2027-01-01', at, text: 'x' });
  assert.deepEqual([first.gain, first.from], [-1, '2026-12-31']);
  assert.equal(weekOf({ series: [], baseline: { equity: 1 }, decisions: [], today: '2027-01-01', at, text: 'x' }), null);
});
