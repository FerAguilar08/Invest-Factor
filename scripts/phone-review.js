// npm run phone -- <carpeta>
// npm run phone -- <carpeta> --brief  -> solo enseña lo que la IA debe leer antes de decidir
// npm run phone -- <carpeta> --brief --study CSCO,XOM  -> además, las cuentas de esas empresas (--study all: todas)
// npm run phone -- <carpeta> --critic  -> lo que el crítico debe revisar, con su clave; él escribe critic.json
// Con --plan deciden las reglas fijas en vez de la IA (y --plan --news enseña sus noticias).
// Lee choices.json, memory.json, ai.json y critic.json de la carpeta (si existen), hace una revisión y escribe state.json y memory.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Alpaca } from '../src/broker/alpaca.js';
import { brief } from '../src/brief.js';
import { AI } from '../src/engine/config.js';
import { ticket } from '../src/engine/judge.js';
import { headlines, review } from '../src/phone.js';

const dir = process.argv[2];
if (!dir) throw new Error('Falta la carpeta.');
const read = (n) => { const f = join(dir, n); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; };
if (process.argv.includes('--brief')) {
  const i = process.argv.indexOf('--study'), list = i < 0 ? '' : process.argv[i + 1] ?? '';
  const deep = list === 'all' ? AI.stocks : list.split(',').filter((s) => AI.stocks.includes(s));
  console.log(await brief({ broker: Alpaca.fromEnv(), memory: read('memory.json'), deep }));
  process.exit();
}
if (process.argv.includes('--critic')) {
  const decisions = read('ai.json')?.decisions ?? [];
  console.log(JSON.stringify({ id: ticket(decisions), decisions }, null, 1));
  process.exit();
}
if (process.argv.includes('--news')) {
  const saved = read('memory.json')?.state.find((r) => r.key === 'avoid');
  console.log(JSON.stringify(await headlines(Alpaca.fromEnv(), { avoid: saved ? JSON.parse(saved.value) : {} }), null, 1));
  process.exit();
}
const { state, memory } = await review({ broker: Alpaca.fromEnv(), brain: process.argv.includes('--plan') ? 'plan' : 'ai', ai: read('ai.json'), critic: read('critic.json'), choices: read('choices.json'), memory: read('memory.json') });
writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
writeFileSync(join(dir, 'memory.json'), JSON.stringify(memory));
const list = (name, items) => items.length && console.log(name, items.map((p) => `${p.side ?? ''} ${p.name} $${(p.amount ?? p.value).toFixed(2)}`).join(' | '));
console.log(`modo ${state.mode}, cuenta $${state.equity.toFixed(2)}, efectivo $${state.cash.toFixed(2)}${state.paused ? ', FRENO' : ''}`);
list('tiene:', state.positions); list('propone:', state.proposals); list('haría al abrir:', state.preview);
const last = state.series.at(-1);
console.log(`app $${last.app.toFixed(0)} | S&P 500 $${last.sp500?.toFixed(0)} | plan de reglas $${last.plan?.toFixed(0)}${state.warning ? ` | ${state.warning}` : ''}`);
for (const e of state.events.slice(0, 10)) console.log('-', new Date(e.at).toISOString().slice(0, 16), e.text);
if (state.notes.length) console.log('avisos:', state.notes.join(' '));
