// Prueba las sugerencias del mismo día con precios reales de 5 minutos. Primero: npm run intraday
// Las reglas se eligen con los primeros años ("elegir") y se comprueban en los siguientes ("comprobar").
import { readFileSync, readdirSync } from 'node:fs';
import { INTRADAY, SETUPS, createRecord, createWallet, enter, indicators, recommend, settle, signals, study, summary } from '../src/engine/ideas.js';

const dir = new URL('../data/intraday/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
const times = [], P = [];
let symbols;
for (const f of files) {
  const d = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
  symbols = d.symbols;
  for (const s in symbols) P[s] ??= [];
  for (const [t, row] of d.rows) {
    times.push(t);
    row.forEach((v, k) => P[k].push(v ?? P[k].at(-1) ?? NaN));
  }
}
const day = times.map((t) => new Date(t).toISOString().slice(0, 10)); // el horario de bolsa cae siempre en el mismo día UTC
const last = day.map((d, i) => d !== day[i + 1]);
const index = new Map(symbols.map((s, k) => [s, k]));
const ind = P.map((p) => (p[0] > 0 ? indicators(p, INTRADAY) : { avg: [], z: [] }));
const F = times.map((_, i) => signals(P, ind, i, INTRADAY));
const at = (d) => { const i = day.findIndex((x) => x >= d); return i < 0 ? times.length : i; };

export function run(c, from, to) {
  const rec = createRecord(), w = createWallet(), days = [];
  let peak = 100, dd = 0, before = 100;
  for (let i = 0; i < to; i++) {
    if (i >= from) {
      settle(w, i, (k) => P[index.get(k)][i], (o) => i - o.t, last[i], c);
      peak = Math.max(peak, w.value);
      dd = Math.min(dd, w.value / peak - 1);
      if (last[i]) { days.push(w.value / before - 1); before = w.value; }
    }
    study(rec, P, i, F[i], last[i], c);
    if (i >= from && !last[i]) for (const x of recommend(rec, F[i], c)) enter(w, { ...x, key: symbols[x.k] }, P[x.k][i], i, c);
  }
  return { w, dd, days, rec };
}
const line = ({ w, dd, days }) => `$${w.value.toFixed(0)} caída ${(dd * 100).toFixed(0)}% jugadas ${w.n} gana ${w.n ? ((w.wins / w.n) * 100).toFixed(0) : '-'}% prom ${w.n ? ((w.sum / w.n) * 100).toFixed(3) : '-'}% mejor día ${(Math.max(...days) * 100).toFixed(1)}%`;

const start = at('2021-04-01'), middle = at('2024-01-01'), end = times.length;
console.log(`${day[0]} a ${day.at(-1)}, ${new Set(day).size} días, ${times.length} bloques`);
const still = (a, b) => { const ok = P.filter((p) => p[a] > 0); return ((ok.reduce((s, p) => s + p[b - 1] / p[a], 0) / ok.length) * 100).toFixed(0); };
for (const cost of [0.001, 0.0002]) {
  console.log(`\nCosto por compra o venta: ${cost * 100}%`);
  for (const trail of [0.005, 0.0075, 0.015, 0.03]) {
    const c = { ...INTRADAY, cost, trail, stop: Math.max(0.01, trail) };
    console.log(`baja ${(trail * 100).toFixed(2)}%`.padEnd(12), '| elegir:', line(run(c, start, middle)).padEnd(85), '| comprobar:', line(run(c, middle, end)));
  }
}
console.log(`\nNo moverse: elegir $${still(start, middle)}, comprobar $${still(middle, end)}`);
const { rec } = run({ ...INTRADAY, cost: 0 }, end - 1, end);
console.log('\nCada señal sin ningún costo:');
[...SETUPS, { name: 'Al tanteo' }].forEach((s, k) => { const m = summary(rec, k); if (m) console.log(s.name.padEnd(30), m.cases, 'casos, gana', `${(m.chance * 100).toFixed(0)}%`, 'promedio', `${(m.expected * 100).toFixed(3)}%`); });
