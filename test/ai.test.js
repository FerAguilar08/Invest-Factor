import test from 'node:test';
import assert from 'node:assert/strict';
import { Alpaca } from '../src/broker/alpaca.js';
import { brief } from '../src/brief.js';
import { AI, STRONG } from '../src/engine/config.js';
import { readDecisions, ticket, toOrders, withCritic } from '../src/engine/judge.js';
import { review } from '../src/phone.js';
import { fakeAlpaca, weekdays } from './fake-alpaca.js';

const dates = weekdays(420, new Date('2026-06-30'));
async function setup(t) {
  const prices = Object.fromEntries(['SPY', 'SGOV', ...AI.stocks].map((s, k) => [s, dates.map((_, i) => 100 * (1.0005 + k * 1e-5) ** i)]));
  const fake = await fakeAlpaca({ dates, prices, cash: 10_000 });
  t.after(fake.close);
  fake.state.day = 400;
  const broker = new Alpaca({ keyId: 'k', secret: 's', tradeUrl: fake.url, dataUrl: fake.url }), now = () => Date.parse(`${dates[fake.state.day]}T16:00:00Z`);
  const mem = { now: null };
  const go = async (choices, decisions, { critic, ...more } = {}) => {
    const r = await review({ broker, choices, memory: mem.now, brain: 'ai', wait: 1, now, critic: decisions && { id: ticket(decisions), reviews: decisions.map((x) => ({ symbol: x.symbol, verdict: 'yes', argument: 'aguanta' })), ...critic }, ai: decisions && { summary: 'prueba', decisions, ...more } });
    mem.now = JSON.parse(JSON.stringify(r.memory));
    return JSON.parse(JSON.stringify(r.state));
  };
  const weight = (s) => ((fake.state.qty[s] ?? 0) * prices[s][fake.state.day]) / fake.equity();
  return { fake, prices, broker, now, mem, go, weight };
}
const d = (symbol, weight, more) => ({ symbol, weight, reason: 'porque sí', expect: 'que suba', wrongIf: 'baja la venta', chance: 0.6, days: 90, ...more });
const near = (a, b, e = 0.003) => assert.ok(Math.abs(a - b) < e, `${a} no es ${b}`);

test('límites: 20% por empresa, sin desconocidas, sin razón no pasa, y nada raro', () => {
  const { good, bad } = readDecisions([d('NVDA', 0.9), d('TQQQ', 0.1), d('AAPL', 0.1, { reason: ' ' }), d('MSFT', -1), d('KO', '0.1'), d('V', NaN), d('NVDA', 0.1), null, d('SPY', 0.8), d('XOM', null)], AI);
  assert.deepEqual(good.map((x) => [x.symbol, x.weight]), [['NVDA', 0.2], ['SPY', 0.8], ['XOM', null]]);
  assert.equal(bad.length, 8);
  assert.deepEqual(readDecisions('hola', AI), { good: [], bad: [] });
});
test('límites: nunca gasta más de lo que hay, y con freno solo vende', () => {
  const decisions = [d('SPY', 1), d('NVDA', 0.2), d('XOM', 0)], input = { decisions, positions: { XOM: 50 }, cash: 50, config: AI };
  const a = toOrders(input);
  assert.deepEqual(a.orders.map((o) => o.side), ['sell', 'buy']);
  near(a.orders[1].amount, 99, 1e-9);
  assert.equal(a.skipped.length, 1);
  assert.deepEqual(toOrders({ ...input, paused: true }).orders.map((o) => o.symbol), ['XOM']);
});
test('IA: compra lo que decide, aguanta lo que no menciona y recuerda por qué', async (t) => {
  const { fake, go, weight } = await setup(t);
  await go({ mode: 'auto' }, [d('SPY', 0.5), d('NVDA', 0.1), d('XOM', 0.08)]);
  near(weight('SPY'), 0.5); near(weight('NVDA'), 0.1); near(weight('XOM'), 0.08);
  fake.state.day++;
  const n = fake.state.orders.length, quiet = await go({ mode: 'auto' });
  assert.equal(fake.state.orders.length, n);
  assert.deepEqual(quiet.decisions.map((x) => [x.symbol, x.action, x.status]), [['XOM', 'buy', 'done'], ['NVDA', 'buy', 'done'], ['SPY', 'buy', 'done']]);
  const s = await go({ mode: 'auto' }, [d('NVDA', 0, { reason: 'se rompió la idea' }), d('XOM', null, { reason: 'cayó por ruido' })]);
  assert.equal(weight('NVDA'), 0); near(weight('XOM'), 0.08);
  assert.deepEqual(s.decisions.slice(0, 2).map((x) => [x.symbol, x.action, x.reason]), [['XOM', 'hold', 'cayó por ruido'], ['NVDA', 'sell', 'se rompió la idea']]);
});
test('IA: puede aguantar una caída de 30%; el plan de reglas sigue por su lado', async (t) => {
  const { fake, prices, go, weight } = await setup(t);
  await go({ mode: 'auto' }, [d('SPY', 0.5), d('KO', 0.2)]);
  const first = await go({ mode: 'auto' });
  near(first.series.at(-1).plan, 10_000, 1);
  for (let i = 401; i < 420; i++) prices.KO[i] *= 0.7;
  fake.state.day++;
  const s = await go({ mode: 'auto' }, [d('KO', null, { reason: 'la empresa sigue bien' })]);
  assert.ok(weight('KO') > 0.14);
  const ko = s.decisions.find((x) => x.symbol === 'KO' && x.action === 'buy');
  near(ko.since, 0.7, 0.01); near(ko.market, 1, 0.01);
  const last = s.series.at(-1);
  near(last.app, 9_400, 20);
  assert.ok(last.plan > 10_000 && last.sp500 > 10_000); // ninguno de los dos traía Coca-Cola
  const expected = 0.01 + 0.99 * (0.5 * 1.0005 + 0.5 * 1.0008);
  near(last.plan / 10_000, expected, 0.0005);
});
test('IA: no opera apagada ni con la bolsa cerrada, y el freno detiene compras', async (t) => {
  const { fake, prices, go } = await setup(t);
  await go({ mode: 'off' }, [d('SPY', 0.5)]);
  fake.state.open = false;
  assert.match((await go({ mode: 'auto' }, [d('SPY', 0.5)])).notes[0], /cerrada/);
  assert.equal(fake.state.orders.length, 0);
  fake.state.open = true;
  await go({ mode: 'auto' }, [d('SPY', 0.9)]);
  for (let i = 401; i < 420; i++) prices.SPY[i] *= 0.6;
  fake.state.day++;
  const s = await go({ mode: 'auto' }, [d('NVDA', 0.05)]);
  assert.ok(s.paused && fake.state.orders.length === 1 && /freno/.test(s.notes.join()));
});
test('IA con permiso: propone, espera el "sí", lo hace una vez y el "no" la calla', async (t) => {
  const { fake, now, go } = await setup(t);
  const a = await go({ mode: 'manual' }, [d('SPY', 0.5), d('NVDA', 0.1)]);
  assert.deepEqual([a.proposals.length, a.decisions[0].status, fake.state.orders.length], [2, 'pending', 0]);
  const at = now() + 1000, amount = (s) => a.proposals.find((p) => p.symbol === s).amount;
  const choices = { mode: 'manual', answers: { 'buy:SPY': { yes: true, amount: amount('SPY'), at }, 'buy:NVDA': { yes: false, amount: amount('NVDA'), at } } };
  fake.state.open = false;
  assert.equal((await go(choices)).answersAt, 0);
  fake.state.open = true;
  const b = await go(choices, [d('NVDA', 0.1)]);
  assert.deepEqual([b.answersAt, b.proposals.length, fake.state.orders.map((o) => o.symbol)], [at, 0, ['SPY']]);
  assert.deepEqual(Object.fromEntries(b.decisions.map((x) => [x.symbol, x.status])), { SPY: 'done', NVDA: 'rejected' });
  await go(choices);
  assert.equal(fake.state.orders.length, 1);
});
test('IA: toma el mando de una cuenta del plan sin mover nada, y el rival empieza igual', async (t) => {
  const { fake, broker, now, mem, go } = await setup(t);
  mem.now = JSON.parse(JSON.stringify((await review({ broker, choices: { mode: 'auto' }, brain: 'plan', wait: 1, now })).memory));
  const n = fake.state.orders.length;
  assert.equal(n, STRONG.stockSlots + 1);
  fake.state.day++;
  const s = await go({ mode: 'auto' });
  assert.equal(fake.state.orders.length, n);
  near(s.series.at(-1).plan, s.series.at(-1).app, 0.01);
  assert.equal(s.series[0].plan, s.series[0].app);
});
test('IA: su informe trae cuenta, precios, noticias, notas y resultados', async (t) => {
  const { broker, now, mem, go } = await setup(t);
  await go({ mode: 'auto' }, [d('NVDA', 0.1)], { notes: 'ojo con los chips' });
  const text = await brief({ broker, memory: mem.now, now: now() });
  for (const x of [/NVDA 10\.0%/, /# Precios/, /Nada nuevo/, /ojo con los chips/, /buy NVDA 0%→10% \[done\]/]) assert.match(text, x);
});

const judge = (x, r, more) => withCritic({ decisions: [x], critic: { id: 'a', reviews: r ? [{ symbol: x.symbol, argument: 'ya está cara', ...r }] : [] }, id: 'a', positions: { XOM: 10 }, cash: 90, config: AI, ...more });
test('crítico: sin su visto bueno no se opera, y solo puede frenar o achicar', () => {
  const buy = d('NVDA', 0.1), sell = d('XOM', 0);
  const passed = (...x) => judge(...x).passed.map((p) => p.weight);
  assert.deepEqual(passed(buy, { verdict: 'yes' }), [0.1]);
  assert.deepEqual(passed(buy, { verdict: 'less', weight: 0.04 }), [0.04]);
  assert.deepEqual(passed(sell, { verdict: 'less', weight: 0.05 }), [0.05]);
  for (const r of [null, { verdict: 'yes', argument: ' ' }, { verdict: 'ok' }]) assert.match(judge(buy, r).notes[0], /no la revisó/);
  assert.match(judge(buy, { verdict: 'yes' }, { id: 'otra' }).notes[0], /no la revisó/);
  for (const r of [{ verdict: 'no' }, { verdict: 'less', weight: 0.2 }, { verdict: 'less' }]) assert.equal(judge(buy, r).stopped.length, 1);
  assert.equal(judge(sell, { verdict: 'less', weight: 0.2 }).stopped.length, 1);
  // Aguantar no necesita permiso. Insistir sí necesita un hecho nuevo.
  assert.deepEqual(passed(d('XOM', null), null), [null]);
  const blocked = [{ symbol: 'NVDA', side: 'buy' }];
  assert.deepEqual(passed(buy, { verdict: 'yes' }, { blocked }), []);
  assert.deepEqual(passed({ ...buy, newFact: 'subió su pronóstico' }, { verdict: 'yes' }, { blocked }), [0.1]);
});
test('crítico: lo que frena no se compra y queda anotado para medirlo', async (t) => {
  const { fake, go, weight } = await setup(t);
  const s = await go({ mode: 'auto' }, [d('NVDA', 0.1), d('KO', 0.1)], { critic: { reviews: [{ symbol: 'NVDA', verdict: 'no', argument: 'ya está en el precio' }, { symbol: 'KO', verdict: 'less', weight: 0.05, argument: 'va lenta' }] } });
  assert.equal(weight('NVDA'), 0); near(weight('KO'), 0.05);
  assert.deepEqual(s.decisions.map((x) => [x.symbol, x.status, x.critic]).sort(), [['KO', 'done', 'va lenta'], ['NVDA', 'blocked', 'ya está en el precio']]);
  const n = fake.state.orders.length, again = await go({ mode: 'auto' }, [d('NVDA', 0.1)]);
  assert.equal(fake.state.orders.length, n);
  assert.match(again.notes.join(), /ya la frenó/);
  assert.match((await go({ mode: 'auto' }, [d('V', 0.1)], { critic: { id: 'vieja' } })).notes.join(), /no la revisó/);
});
