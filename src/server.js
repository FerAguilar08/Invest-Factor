import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Alpaca } from './broker/alpaca.js';
import { Store } from './store.js';
import { Service } from './service.js';
import { FastLive } from './fast-live.js';
import { IdeasLive } from './ideas-live.js';
import { createApp, schedule, scheduleTicks } from './app.js';

const { HOST = '127.0.0.1', PORT = '3000', APP_PASSWORD, CETES_RATE = '6.5', DB_PATH } = process.env;
if (!['127.0.0.1', 'localhost'].includes(HOST) && !(APP_PASSWORD?.length >= 10)) {
  console.error('Para abrir la app a otros aparatos pon APP_PASSWORD (mínimo 10 caracteres) en .env');
  process.exit(1);
}
let service = null, fast = null, ideas = null, setupError = null;
try {
  const broker = Alpaca.fromEnv();
  const cetesRate = Number(CETES_RATE);
  if (!Number.isFinite(cetesRate)) throw new Error('CETES_RATE debe ser un número, por ejemplo 6.5');
  mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
  const store = new Store(DB_PATH || fileURLToPath(new URL('../data/app.db', import.meta.url)));
  service = new Service({ broker, store, cetesRate });
  fast = new FastLive({ broker, store });
  schedule(service);
  ideas = new IdeasLive({ broker, store });
  scheduleTicks(fast);
  scheduleTicks(ideas);
} catch (e) { setupError = e.message; }

createApp({ service, fast, ideas, setupError, password: APP_PASSWORD || null })
  .listen(Number(PORT), HOST, () => console.log(`Lista en http://${HOST}:${PORT}${setupError ? `  (falta: ${setupError})` : ''}`));
