// Una sola revisión en automático con la cuenta paper, sin dejar la app prendida.
// npm run once             -> opera si la bolsa está abierta
// npm run once -- --plan   -> solo muestra qué haría; no manda órdenes ni guarda nada
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Alpaca } from '../src/broker/alpaca.js';
import { NAMES } from '../src/engine/config.js';
import { preview } from '../src/phone.js';
import { Service } from '../src/service.js';
import { Store } from '../src/store.js';

const broker = Alpaca.fromEnv();
if (process.argv.includes('--plan')) {
  const s = await preview(broker);
  console.log(`cuenta $${s.equity.toFixed(2)}, efectivo $${s.cash.toFixed(2)}`);
  for (const p of s.proposals) console.log(p.side === 'buy' ? 'Compraría' : 'Vendería', NAMES[p.symbol] ?? p.symbol, `$${p.amount.toFixed(2)}`, '|', p.card.why[0]);
} else {
  mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
  const service = new Service({ broker, store: new Store(process.env.DB_PATH || fileURLToPath(new URL('../data/app.db', import.meta.url))) });
  await service.setMode('auto');
  const result = await service.runCycle(), s = await service.status();
  console.log(JSON.stringify(result), `cuenta $${s.equity.toFixed(2)}, efectivo $${s.cash.toFixed(2)}`);
  for (const p of s.positions) console.log('Tiene', p.name, `$${p.value.toFixed(2)}`);
  for (const e of s.events.slice(0, 12)) console.log('-', e.text);
}
