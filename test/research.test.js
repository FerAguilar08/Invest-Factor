import test from 'node:test';
import assert from 'node:assert/strict';
import { AI } from '../src/engine/config.js';
import { economy, filings, hasAccounts, lastYear, study } from '../src/research.js';

const row = (start, end, val, filed = end) => ({ start, end, val, filed });
const sales = [row('2024-01-01', '2024-12-31', 400), row('2024-01-01', '2024-09-30', 290), row('2025-01-01', '2025-09-30', 330), row('2025-01-01', '2025-12-31', 450), row('2026-01-01', '2026-09-30', 420), row('2026-07-01', '2026-09-30', 150)].sort((a, b) => a.end.localeCompare(b.end));
const reply = (body, ok = true) => ({ ok, status: ok ? 200 : 503, json: async () => body, text: async () => body });

test('cuentas: los últimos 12 meses salen del año completo, más lo que va, menos lo mismo de antes', () => {
  assert.equal(lastYear(sales, '2026-09-30'), 540);
  assert.equal(lastYear(sales, '2025-09-30'), 440);
  assert.equal(lastYear(sales, '2025-12-31'), 450);
  assert.ok(Number.isNaN(lastYear([sales.at(-1)], '2026-09-30')));
});
test('cuentas: crecimiento, margen y qué tan cara está; usa la cifra corregida', async () => {
  const u = (rows, unit = 'USD') => ({ units: { [unit]: rows } }), scale = (k) => sales.map((r) => ({ ...r, val: r.val * k * 1e9 }));
  const facts = { 'us-gaap': { Revenues: u([...scale(1), row('2026-01-01', '2026-09-30', 1, '2026-10-01')].map((r) => (r.val === 1 ? { ...r, val: 420e9 } : r))), SalesRevenueNet: u([row('2015-01-01', '2015-12-31', 9e12)]),
    NetIncomeLoss: u(scale(0.1)), NetCashProvidedByUsedInOperatingActivities: u(scale(0.2)), PaymentsToAcquirePropertyPlantAndEquipment: u(scale(0.1)),
    WeightedAverageNumberOfDilutedSharesOutstanding: u([row('2026-07-01', '2026-09-30', 1e9)], 'shares') } };
  const s = await study('CSCO', { price: 1080, now: Date.parse('2026-12-01'), io: async () => reply({ facts }) });
  assert.match(s, /ventas \$540\.0 mil M \(\+22\.7%\).*margen \+10\.0%.*efectivo libre \$54\.0 mil M \| precio\/ganancia 20\.0x/);
  assert.doesNotMatch(s, /OJO/);
  facts['us-gaap'].Revenues.units.USD.push(row('2026-01-01', '2026-09-30', 200e9, '2026-11-01'));
  const late = await study('CSCO', { price: 1080, now: Date.parse('2027-04-01'), io: async () => reply({ facts }) });
  assert.match(late, /OJO: DATO VIEJO.*CUENTAS REHECHAS/);
  assert.match(await study('CSCO', { io: async () => reply('', false) }), /no dio sus cuentas \(503\)/);
  assert.match(await study('SPY'), /no presenta/);
});
test('todas las empresas de la lista tienen su número de la SEC', () => assert.deepEqual(AI.stocks.filter((s) => !hasAccounts(s)), []));
test('avisos: solo los recientes y que importan', async () => {
  const recent = { form: ['8-K', '4', '10-Q', '8-K'], filingDate: ['2026-12-30', '2026-12-30', '2026-12-28', '2026-01-02'], items: ['5.02,9.01', '', '', '2.02'] };
  assert.deepEqual(await filings(['SPY', 'CSCO'], { now: Date.parse('2027-01-01'), io: async () => reply({ filings: { recent } }) }), ['- 2026-12-30 CSCO 8-K: cambio de directivos', '- 2026-12-28 CSCO 10-Q: reporte']);
});
test('economía: inflación a 12 meses, y si una fuente falla sigue con las demás', async () => {
  const months = [['2025-10-01', 100], ['2025-11-01', 101], ['2026-10-01', 103], ['2026-11-01', 105.04]];
  const io = async (url) => (/CPIAUCSL/.test(url) ? reply(`d,v\n${months.map((m) => m.join()).join('\n')}`) : /DGS10/.test(url) ? reply('d,v\n2026-11-30,4.5\n2026-12-30,5.06\n2026-12-31,.') : reply('', false));
  const out = await economy({ now: Date.parse('2027-01-01'), io });
  assert.ok(out.includes('- Inflación anual: 4.0% (mes anterior 3.0%), dato de 2026-11'));
  assert.ok(out.includes('- Bono a 10 años: 5.06% (hace un mes 4.50), 2026-12-30'));
  assert.ok(out.some((l) => /VIX.*sin dato \(503\)/.test(l)) && out.some((l) => /Fed: sin/.test(l)));
});
