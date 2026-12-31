// Baja precios de 5 minutos (IEX, gratis) a data/intraday/, un archivo por trimestre. Si se corta, sigue donde iba.
// npm run intraday
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { Alpaca } from '../src/broker/alpaca.js';
import { MEDIUM } from '../src/engine/config.js';
import { regularHours } from '../src/fast-live.js';

const dir = new URL('../data/intraday/', import.meta.url);
mkdirSync(dir, { recursive: true });
const broker = Alpaca.fromEnv(), symbols = MEDIUM.stocks;
const jobs = [];
for (let d = new Date('2021-01-01'); d < new Date(); d.setUTCMonth(d.getUTCMonth() + 3)) {
  const end = new Date(d);
  end.setUTCMonth(end.getUTCMonth() + 3);
  jobs.push({ start: d.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10), current: end > new Date() });
}
async function patient(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= 6 || (e.status && e.status !== 429 && e.status < 500)) throw e;
      await new Promise((r) => setTimeout(r, 5000 * (i + 1)));
    }
  }
}
async function worker() {
  for (let job; (job = jobs.shift());) {
    const file = new URL(`${job.start}.json`, dir);
    if (existsSync(file) && !job.current) continue;
    const rows = new Map();
    // De 5 en 5 empresas: si una petición falla, se repite poco.
    for (let at = 0; at < symbols.length; at += 5) {
      const bars = await patient(() => broker.fiveMinuteBars(symbols.slice(at, at + 5), `${job.start}T00:00:00Z`, `${job.end}T00:00:00Z`));
      for (const [s, list] of Object.entries(bars)) {
        for (const { t, close } of list) {
          if (!regularHours(t)) continue;
          if (!rows.has(t)) rows.set(t, Array(symbols.length).fill(null));
          rows.get(t)[symbols.indexOf(s)] = close;
        }
      }
    }
    const tmp = new URL(`${job.start}.tmp`, dir);
    writeFileSync(tmp, JSON.stringify({ symbols, rows: [...rows].sort((a, b) => a[0] - b[0]) }));
    renameSync(tmp, file);
    console.log(job.start, rows.size, 'bloques');
  }
}
await Promise.all([worker(), worker()]);
