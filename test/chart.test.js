import test from 'node:test';
import assert from 'node:assert/strict';
import { path } from '../src/chart.js';

const M = 60_000, spy = [0, 5, 10, 15, 20].map((m, i) => ({ t: m * M, close: 500 + i }));
test('gráfica: empieza en la primera compra y no adelanta precios que aún no se conocían', () => {
  const equity = [0, 5, 10, 15, 20].map((m, i) => ({ t: m * M, value: i < 2 ? 100 : 100 + i }));
  const p = path({ equity, spy, from: 7 * M, last: [30 * M, 110, 510] });
  assert.deepEqual(p, [[7 * M, 100, 500], [10 * M, 102, 501], [15 * M, 103, 502], [20 * M, 104, 503], [30 * M, 110, 510]]);
});
test('gráfica: otro día se mide desde el cierre anterior, y los ceros de Alpaca no cuentan', () => {
  const equity = [{ t: 20 * M, value: 0 }, { t: 25 * M, value: 105 }];
  assert.deepEqual(path({ equity, spy, from: 19 * M, base: 103 }), [[19 * M, 103, 502], [25 * M, 105, 504]]);
  assert.deepEqual(path({ equity: [], spy: [], from: 0 }), []);
});
