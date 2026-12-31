// npm run phone -- <carpeta>
// Lee choices.json y memory.json de la carpeta (si existen), hace una revisión y escribe state.json y memory.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Alpaca } from '../src/broker/alpaca.js';
import { review } from '../src/phone.js';

const dir = process.argv[2];
if (!dir) throw new Error('Falta la carpeta.');
const read = (n) => { const f = join(dir, n); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; };
const { state, memory } = await review({ broker: Alpaca.fromEnv(), choices: read('choices.json'), memory: read('memory.json') });
writeFileSync(join(dir, 'state.json'), JSON.stringify(state));
writeFileSync(join(dir, 'memory.json'), JSON.stringify(memory));
const list = (name, items) => items.length && console.log(name, items.map((p) => `${p.side ?? ''} ${p.name} $${(p.amount ?? p.value).toFixed(2)}`).join(' | '));
console.log(`modo ${state.mode}, cuenta $${state.equity.toFixed(2)}, efectivo $${state.cash.toFixed(2)}${state.paused ? ', FRENO' : ''}`);
list('tiene:', state.positions); list('propone:', state.proposals); list('haría al abrir:', state.preview);
for (const e of state.events.slice(0, 10)) console.log('-', new Date(e.at).toISOString().slice(0, 16), e.text);
if (state.notes.length) console.log('avisos:', state.notes.join(' '));
