// npm run backtest                         -> datos de 1990 a 2022
// npm run backtest -- --alpaca              -> los ETFs y acciones reales de la app
import { readFileSync } from 'node:fs';
import { backtest, summarize } from '../src/engine/backtest.js';
import { ensureHistory } from '../src/history.js';
import { MEDIUM, symbolsOf } from '../src/engine/config.js';

const csv = (name) => {
  const [head, ...rows] = readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8').trim().split(/\r?\n/).map((l) => l.split(','));
  return { head, rows };
};

async function packaged() {
  await ensureHistory();
  const index = csv('sp500_index.csv'), stocks = csv('sp500_dataset.csv'), french = csv('frenchdata.csv');
  const rf = new Map(french.rows.map((r) => [r[0], Number(r.at(-1)) / 100]));
  const px = new Map(index.rows.map((r) => [r[0], Number(r[1])]));
  const rows = stocks.rows.filter((r) => px.has(r[0]));
  const dates = rows.map((r) => r[0]);
  const closes = { SP500: dates.map((d) => px.get(d)), TBILL: [] };
  stocks.head.slice(1).forEach((s, i) => { closes[s] = rows.map((r) => Number(r[i + 1])); });
  let bill = 100;
  // Después de nov-2018 no hay tasa en el archivo: se cuenta como 0%.
  for (const d of dates) closes.TBILL.push((bill *= (1 + (rf.get(d.slice(0, 7).replace('-', '')) ?? 0)) ** (1 / 21)));
  const config = { ...MEDIUM, safe: 'TBILL', core: { SP500: 0.45 }, stocks: stocks.head.slice(1) };
  return { dates, closes, config, index: 'SP500' };
}

async function fromAlpaca() {
  const { Alpaca } = await import('../src/broker/alpaca.js');
  const broker = Alpaca.fromEnv();
  // SGOV existe desde 2020; BIL es equivalente y tiene más historia.
  const config = { ...MEDIUM, safe: 'BIL' };
  const bars = await broker.dailyBars([...symbolsOf(config), 'SPY'], '2016-01-01');
  const dates = bars.SPY.map((b) => b.date);
  const closes = {};
  for (const [s, list] of Object.entries(bars)) {
    const map = new Map(list.map((b) => [b.date, b.close]));
    let last = null;
    const series = dates.map((d) => (last = map.get(d) ?? last));
    if (series[0] == null) { console.log(`(sin historia completa: ${s})`); continue; }
    closes[s] = series;
  }
  return { dates, closes, config: { ...config, stocks: config.stocks.filter((s) => closes[s]) }, index: 'SPY' };
}

const pct = (x) => `${(x * 100).toFixed(1)}%`;
const { dates, closes, config, index } = process.argv.includes('--alpaca') ? await fromAlpaca() : await packaged();

function report(from, to) {
  // Deja un año antes de `from` para que las señales tengan historia.
  const a = Math.max(253, dates.findIndex((d) => d >= from));
  const b = to ? dates.findLastIndex((d) => d <= to) + 1 : dates.length;
  const D = dates.slice(0, b);
  const run = (cfg) => backtest({ dates: D, closes, config: cfg, start: a });
  const hold = (s) => summarize(D.slice(a), closes[s].slice(a, b));
  const mix = () => {
    // 60% bolsa y 40% base, rebalanceado cada mes y sin señales.
    let e = 100 * 0.6, t = 40; const curve = [100];
    for (let i = a + 1; i < b; i++) {
      e *= closes[index][i] / closes[index][i - 1]; t *= closes[config.safe][i] / closes[config.safe][i - 1];
      if (D[i].slice(0, 7) !== D[i - 1].slice(0, 7)) { const v = e + t; e = v * 0.6; t = v * 0.4; }
      curve.push(e + t);
    }
    return summarize(D.slice(a), curve);
  };
  const line = (name, r) => `| ${name} | ${pct(r.annual)} | $${r.final.toFixed(0)} | ${pct(r.worstDrop)} | ${r.worstYear.year}: ${pct(r.worstYear.value)} | ${r.negativeYears}/${r.totalYears} | ${r.trades != null ? (r.trades / r.years).toFixed(0) : '-'} | ${r.pauses ?? '-'} |`;
  const scale = (r) => ({ ...r, final: (100 * r.final) / closes[index][a] });
  console.log(`\n### ${D[a]} a ${D.at(-1)}\n`);
  console.log('| | Al año | $100 acaban en | Peor caída | Peor año | Años en rojo | Operaciones/año | Frenos |\n|---|---|---|---|---|---|---|---|');
  console.log(line('App sin acciones sueltas', run({ ...config, stocks: [] })));
  console.log(line('App completa*', run(config)));
  console.log(line('60% bolsa / 40% base, sin señales', mix()));
  console.log(line(`100% ${index}`, scale(hold(index))));
  const s = hold(config.safe);
  console.log(line('Solo base tranquila', { ...s, final: (100 * s.final) / closes[config.safe][a] }));
}

report(dates[253]);
if (!process.argv.includes('--alpaca')) { report('1991-01-01', '1999-12-31'); report('2000-01-01', '2009-12-31'); report('2010-01-01'); }
