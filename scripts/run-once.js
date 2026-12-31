// Una sola revisión en automático con la cuenta paper, sin dejar la app prendida.
// npm run once             -> opera si la bolsa está abierta
// npm run once -- --plan   -> solo muestra qué haría; no manda órdenes ni guarda nada
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Alpaca } from '../src/broker/alpaca.js';
import { NAMES, STRONG } from '../src/engine/config.js';
import { Service } from '../src/service.js';
import { Store } from '../src/store.js';

const plan = process.argv.includes('--plan');
const broker = Alpaca.fromEnv();
if (plan) {
  // Se finge que la bolsa está abierta y se bloquea todo envío.
  const clock = broker.clock.bind(broker);
  broker.clock = async () => ({ ...(await clock()), open: true });
  broker.submit = broker.cancelAll = async () => { throw new Error('En --plan no se manda nada.'); };
}
mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
const store = plan ? new Store() : new Store(process.env.DB_PATH || fileURLToPath(new URL('../data/app.db', import.meta.url)));
const service = new Service({ broker, store, config: STRONG });
await service.setMode(plan ? 'manual' : 'auto');
const result = await service.runCycle();
const status = await service.status();
console.log(JSON.stringify(result), `cuenta $${status.equity.toFixed(2)}, efectivo $${status.cash.toFixed(2)}`);
if (plan) for (const p of status.proposals) console.log(p.side === 'buy' ? 'Compraría' : 'Vendería', NAMES[p.symbol] ?? p.symbol, `$${p.amount.toFixed(2)}`, '|', p.card.why[0]);
else {
  for (const p of status.positions) console.log('Tiene', p.name, `$${p.value.toFixed(2)}`);
  for (const e of status.events.slice(0, 12)) console.log('-', e.text);
}
