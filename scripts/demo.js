// npm run demo -> abre la app con precios INVENTADOS, para ver cómo se siente sin claves.
import { Alpaca } from '../src/broker/alpaca.js';
import { Store } from '../src/store.js';
import { Service } from '../src/service.js';
import { createApp } from '../src/app.js';
import { fakeAlpaca, randomPrices, weekdays } from '../test/fake-alpaca.js';

const dates = weekdays(520);
const fake = await fakeAlpaca({ dates, prices: randomPrices(520) });
const broker = new Alpaca({ keyId: 'k', secret: 's', tradeUrl: fake.url, dataUrl: fake.url });
const service = new Service({ broker, store: new Store(), wait: 1, now: () => Date.parse(`${dates[fake.state.day]}T16:00:00Z`) });
fake.state.day = 400;
await service.setMode('auto');
for (; fake.state.day < dates.length - 1; fake.state.day++) await service.runCycle();
await service.setMode('manual');
// Se venden dos inversiones para que haya propuestas que mostrar.
for (const p of (await broker.positions()).filter((x) => !['SGOV', 'VXUS'].includes(x.symbol)).slice(0, 2)) {
  await broker.submit({ symbol: p.symbol, side: 'sell', qty: p.qty, clientId: `demo-${p.symbol}` });
}
await service.runCycle();
const port = Number(process.env.PORT || 3000);
createApp({ service, demo: true }).listen(port, '127.0.0.1', () => console.log(`DEMO con precios inventados: http://127.0.0.1:${port}/cartera.html`));
