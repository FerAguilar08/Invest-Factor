// npm run phone -- <carpeta>
// npm run phone -- <carpeta> --news   -> solo enseña las noticias que la IA debe leer antes
// Lee choices.json, memory.json y ai.json de la carpeta (si existen), hace una revisión y escribe state.json y memory.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Alpaca } from '../src/broker/alpaca.js';
import { headlines, review } from '../src/phone.js';

const dir = process.argv[2];
if (!dir) throw new Error('Falta la carpeta.');
const read = (n) => { const f = join(dir, n); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; };
if (process.argv.includes('--news')) {
  const saved = read('memory.json')?.state.find((r) => r.key === 'avoid');
  console.log(JSON.stringify(await headlines(Alpaca.fromEnv(), { avoid: saved ? JSON.parse(saved.value) : {} }), null, 1));
  process.exit();
}
const { state, memory } = await review({ broker: Alpaca.fromEnv(), ai: read('ai.json'), choices: read('choices.json'), memory: read('memory.json') });
writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
writeFileSync(join(dir, 'memory.json'), JSON.stringify(memory));
const list = (name, items) => items.length && console.log(name, items.map((p) => `${p.side ?? ''} ${p.name} $${(p.amount ?? p.value).toFixed(2)}`).join(' | '));
console.log(`modo ${state.mode}, cuenta $${state.equity.toFixed(2)}, efectivo $${state.cash.toFixed(2)}${state.paused ? ', FRENO' : ''}`);
list('tiene:', state.positions); list('propone:', state.proposals); list('haría al abrir:', state.preview);
for (const e of state.events.slice(0, 10)) console.log('-', new Date(e.at).toISOString().slice(0, 16), e.text);
if (state.notes.length) console.log('avisos:', state.notes.join(' '));
