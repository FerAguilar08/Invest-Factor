// Prueba las sugerencias de varios días con precios diarios reales de Alpaca y las 30 empresas de la app.
// npm run backtest-ideas
import { Alpaca } from '../src/broker/alpaca.js';
import { MEDIUM } from '../src/engine/config.js';
import { DAILY, createRecord, createWallet, enter, indicators, recommend, settle, signals, study } from '../src/engine/ideas.js';

const bars = await Alpaca.fromEnv().dailyBars([...MEDIUM.stocks, 'SPY'], '2016-01-01');
const dates = bars.SPY.map((b) => b.date);
const fill = (list) => { const m = new Map(list.map((b) => [b.date, b.close])); let v = NaN; return dates.map((d) => (v = m.get(d) ?? v)); };
const symbols = MEDIUM.stocks.filter((s) => bars[s][0]?.date === dates[0]);
const P = symbols.map((s) => fill(bars[s])), spy = fill(bars.SPY);
const ind = P.map((p) => indicators(p, DAILY));
const at = (d) => { const i = dates.findIndex((x) => x >= d); return i < 0 ? dates.length : i; };
console.log(`${dates[0]} a ${dates.at(-1)}, ${symbols.length} empresas`);

function run(from, to, c = DAILY) {
  const rec = createRecord(), w = createWallet();
  let peak = 100, dd = 0;
  for (let i = 0; i < to; i++) {
    if (i >= from) {
      settle(w, i, (k) => P[symbols.indexOf(k)][i], (o) => i - o.t, false, c);
      peak = Math.max(peak, w.value);
      dd = Math.min(dd, w.value / peak - 1);
    }
    const f = signals(P, ind, i, c);
    study(rec, P, i, f, false, c);
    if (i >= from) for (const x of recommend(rec, f, c)) enter(w, { ...x, key: symbols[x.k] }, P[x.k][i], i, c);
  }
  return { w, dd };
}
const still = (a, b) => (P.reduce((s, p) => s + p[b - 1] / p[a], 0) / P.length) * 100;
const spans = [['2020-01-01', '2027-01-01'], ['2023-01-01', '2027-01-01'], ...['2020', '2021', '2022', '2023', '2024', '2025', '2026'].map((y) => [`${y}-01-01`, `${Number(y) + 1}-01-01`])];
for (const [a, b] of spans) {
  const { w, dd } = run(at(a), at(b));
  console.log(`${a.slice(0, 4)}-${Number(b.slice(0, 4)) - 1}`, `app $${w.value.toFixed(0)}`, `caída ${(dd * 100).toFixed(0)}%`, `jugadas ${w.n}`, `gana ${((w.wins / w.n) * 100).toFixed(0)}%`, `prom ${((w.sum / w.n) * 100).toFixed(2)}%`, `| las 30 sin moverse $${still(at(a), at(b)).toFixed(0)} | S&P 500 $${((spy[at(b) - 1] / spy[at(a)]) * 100).toFixed(0)}`);
}
