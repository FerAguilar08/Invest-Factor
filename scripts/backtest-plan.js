// npm run backtest-plan               -> 1995 a 2022, 20 empresas, sin claves
// npm run backtest-plan -- --alpaca   -> 2017 a hoy, las 30 empresas de la app
import { readFileSync } from 'node:fs';
import { backtest, summarize } from '../src/engine/backtest.js';
import { STRONG } from '../src/engine/config.js';
import { DATA_DIR, ensureHistory } from '../src/history.js';

const csv = (n) => readFileSync(new URL(n, DATA_DIR), 'utf8').trim().split(/\r?\n/).map((l) => l.split(','));
async function load() {
  if (process.argv.includes('--alpaca')) {
    const { Alpaca } = await import('../src/broker/alpaca.js');
    const bars = await Alpaca.fromEnv().dailyBars([...STRONG.stocks, 'SPY'], '2016-01-01');
    const dates = bars.SPY.map((b) => b.date), closes = {};
    for (const [s, list] of Object.entries(bars)) { const m = new Map(list.map((b) => [b.date, b.close])); let v = NaN; closes[s] = dates.map((d) => (v = m.get(d) ?? v)); }
    return { dates, closes, config: STRONG, spans: [['2017-02-01', '2022-12-31'], ['2023-01-01', '2099'], ['2017-02-01', '2099']] };
  }
  await ensureHistory();
  const [head, ...rows] = csv('sp500_dataset.csv'), index = new Map(csv('sp500_index.csv').slice(1));
  const closes = { SPY: rows.map((r) => Number(index.get(r[0]))) };
  head.slice(1).forEach((s, k) => { closes[s] = rows.map((r) => Number(r[k + 1])); });
  return { dates: rows.map((r) => r[0]), closes, config: { ...STRONG, stocks: head.slice(1) }, spans: [['1995-01-01', '2009-12-31'], ['2010-01-01', '2022-12-31'], ['1995-01-01', '2022-12-31']] };
}
const { dates, closes, config, spans } = await load();
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const show = (name, r) => console.log(name.padEnd(26), `$${r.final.toFixed(0)}`.padEnd(8), pct(r.annual), 'al año, peor caída', pct(r.worstDrop), r.trades != null ? `, ${(r.trades / r.years).toFixed(0)} operaciones al año, ${r.pauses} frenos` : '');
for (const [x, y] of spans) {
  const a = dates.findIndex((d) => d >= x), b = dates.findLastIndex((d) => d <= y) + 1, D = dates.slice(0, b);
  const curve = (f) => summarize(D.slice(a), D.slice(a).map((_, i) => f(a + i)));
  console.log(`\n${D[a]} a ${D.at(-1)}`);
  show('Plan', backtest({ dates: D, closes, config, start: a, slippage: 0.001 }));
  show('Plan sin freno', backtest({ dates: D, closes, config: { ...config, maxDrawdown: 9 }, start: a, slippage: 0.001 }));
  show('S&P 500', curve((i) => (closes.SPY[i] / closes.SPY[a]) * 100));
  show('Todas y no moverse', curve((i) => (config.stocks.reduce((s, k) => s + closes[k][i] / closes[k][a], 0) / config.stocks.length) * 100));
}
