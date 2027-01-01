// Lo que un inversionista revisa además del precio: las cuentas de la empresa (SEC), la economía (FRED) y la Fed.
// Todo es público y gratis. Si una fuente falla lo dice y sigue: aquí nunca se inventa un número.
const DAY = 864e5, UA = { 'User-Agent': 'InvestFactor/0.1 (personal research tool)' };
const SEC = { AAPL: 320193, MSFT: 789019, GOOGL: 1652044, AMZN: 1018724, NVDA: 1045810, META: 1326801, JPM: 19617, BAC: 70858, V: 1403161, MA: 1141391, JNJ: 200406, UNH: 731766, LLY: 59478, MRK: 310158, PFE: 78003, PG: 80424, KO: 21344, PEP: 77476, WMT: 104169, COST: 909832, HD: 354950, MCD: 63908, XOM: 2115436, CVX: 93410, CAT: 18230, HON: 773840, DIS: 1744489, CSCO: 858877, ORCL: 1341439, TXN: 97476, AVGO: 1730168, TSLA: 1318605, AMD: 2488, NFLX: 1065280, CRM: 1108524, INTC: 50863, QCOM: 804328, IBM: 51143, PLTR: 1321655, UBER: 1543151, 'BRK.B': 1067983, GS: 886982, WFC: 72971, ABBV: 1551152, TMO: 97745, GE: 40545, BA: 12927, NEE: 753308, LIN: 1707925, VZ: 732712 };
// Exxon pasó a una empresa controladora en 2026: lo de antes está con el número viejo.
const BEFORE = { XOM: 34088 };
const TAGS = {
  sales: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'RevenuesNetOfInterestExpense', 'SalesRevenueNet', 'RevenueFromContractWithCustomerIncludingAssessedTax'],
  profit: ['NetIncomeLoss', 'ProfitLoss'],
  cash: ['NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'],
  capex: ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'],
  shares: ['WeightedAverageNumberOfDilutedSharesOutstanding'],
};
// Avisos 8-K que suelen importar. El código viene de la SEC.
const ITEMS = { 1.01: 'contrato importante', 1.03: 'quiebra', 1.05: 'ciberataque', 2.01: 'compra o venta de negocio', 2.02: 'resultados', 2.05: 'recortes', 2.06: 'pérdida de valor', 4.02: 'cuentas pasadas no confiables', 5.02: 'cambio de directivos', 7.01: 'información a inversionistas', 8.01: 'otro aviso' };
const MACRO = [['DFF', 'Tasa de la Fed', '%'], ['DGS2', 'Bono a 2 años', '%'], ['DGS10', 'Bono a 10 años', '%'], ['BAMLH0A0HYM2', 'Extra que pagan empresas riesgosas', '%'], ['VIXCLS', 'Nerviosismo (VIX)', ''], ['DCOILWTICO', 'Petróleo WTI', ' USD'], ['UNRATE', 'Desempleo', '%'], ['CPIAUCSL', 'Inflación anual', '%']];

const get = async (url, kind, io) => {
  const r = await io(url, { headers: UA, signal: AbortSignal.timeout(25_000) });
  if (!r.ok) throw new Error(`${r.status}`);
  return r[kind]();
};
const pct = (x) => (Number.isFinite(x) && Math.abs(x) < 10 ? `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%` : '—');
const bn = (x) => (Number.isFinite(x) ? `$${(x / 1e9).toFixed(1)} mil M` : '—');
const days = (r) => Math.round((Date.parse(r.end) - Date.parse(r.start)) / DAY) + 1;
const near = (a, b, n = 12) => Math.abs(Date.parse(a) - Date.parse(b)) <= n * DAY;
const yearBefore = (d) => new Date(Date.parse(d) - 365 * DAY).toISOString().slice(0, 10);

/** Un renglón por periodo; si se corrigió después, queda la cifra más nueva. */
function rowsOf(facts, tags) {
  const lists = tags.map((t) => {
    const m = new Map();
    for (const f of facts) for (const r of Object.values(f[t]?.units ?? {})[0] ?? []) {
      const key = r.start + r.end, old = m.get(key);
      if (r.start && (old?.filed ?? '') <= r.filed) m.set(key, { ...r, redone: old?.redone || (old && Math.abs(r.val / old.val - 1) > 0.15) });
    }
    return [...m.values()].sort((a, b) => a.end.localeCompare(b.end) || days(a) - days(b));
  }).filter((l) => l.length);
  // La etiqueta que la empresa usa hoy; si usa dos, la que incluye más.
  return lists.sort((a, b) => b.at(-1).end.localeCompare(a.at(-1).end) || b.at(-1).val - a.at(-1).val)[0] ?? [];
}
/** Suma de los últimos 12 meses terminados en `end`: el último año completo + lo que va de este − lo mismo del anterior. */
export function lastYear(rows, end) {
  const year = rows.filter((r) => days(r) > 340 && days(r) < 385), full = year.find((r) => near(r.end, end, 10));
  if (full) return full.val;
  const base = year.filter((r) => r.end < end).at(-1);
  if (!base) return NaN;
  const now = rows.find((r) => near(r.end, end, 10) && near(r.start, base.end, 5));
  const then = now && rows.find((r) => near(r.end, yearBefore(now.end)) && near(r.start, yearBefore(now.start)));
  return then ? base.val + now.val - then.val : NaN;
}

export async function study(symbol, { price = NaN, now: today = Date.now(), io = fetch } = {}) {
  if (!SEC[symbol]) return `${symbol}: no presenta cuentas de empresa.`;
  try {
    const facts = await Promise.all([BEFORE[symbol], SEC[symbol]].filter(Boolean).map(async (id) => (await get(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(id).padStart(10, '0')}.json`, 'json', io)).facts['us-gaap']));
    const rows = Object.fromEntries(Object.entries(TAGS).map(([k, t]) => [k, rowsOf(facts, t)])), end = (rows.sales.at(-1) ?? rows.profit.at(-1)).end;
    const now = (k) => lastYear(rows[k], end), before = (k) => lastYear(rows[k], yearBefore(end)), growth = (k) => (before(k) > 0 ? now(k) / before(k) - 1 : NaN);
    const free = now('cash') - now('capex'), quarter = rows.shares.filter((r) => days(r) < 100).at(-1) ?? rows.shares.at(-1);
    const count = quarter && (quarter.val < 1e5 ? quarter.val * 1e6 : quarter.val); // McDonald's lo reporta en millones
    const warn = [Date.parse(end) < today - 150 * DAY && 'DATO VIEJO: buscar el último reporte', rows.sales.some((r) => r.redone && r.end > yearBefore(yearBefore(end))) && 'CUENTAS REHECHAS (separó o vendió un negocio): no comparar sin confirmar'].filter(Boolean);
    // Berkshire reporta en acciones A, que no son las que se compran aquí.
    const value = symbol === 'BRK.B' ? NaN : price * (count ?? NaN), times = (x) => (value > 0 && x > 0 ? `${(value / x).toFixed(1)}x` : '—');
    return `${symbol} (12 meses al ${end}): ventas ${bn(now('sales'))} (${pct(growth('sales'))}) | ganancia ${bn(now('profit'))} (${pct(growth('profit'))}) | margen ${pct(now('profit') / now('sales'))} (antes ${pct(before('profit') / before('sales'))}) | efectivo libre ${bn(free)} | precio/ganancia ${times(now('profit'))} | precio/efectivo libre ${times(free)}${warn.length ? ` | OJO: ${warn.join('; ')}` : ''}`;
  } catch (e) { return `${symbol}: la SEC no dio sus cuentas (${e.message}).`; }
}

/** Avisos oficiales (8-K) y reportes de los últimos `back` días. */
export async function filings(symbols, { now = Date.now(), back = 10, io = fetch } = {}) {
  const from = new Date(now - back * DAY).toISOString().slice(0, 10);
  return (await Promise.all(symbols.filter((s) => SEC[s]).map(async (s) => {
    try {
      const f = (await get(`https://data.sec.gov/submissions/CIK${String(SEC[s]).padStart(10, '0')}.json`, 'json', io)).filings.recent;
      return f.form.flatMap((form, i) => (f.filingDate[i] >= from && /^(8-K|10-K|10-Q)/.test(form)
        ? [`- ${f.filingDate[i]} ${s} ${form}: ${(f.items?.[i] ?? '').split(',').map((x) => ITEMS[Number(x)]).filter(Boolean).join(', ') || 'reporte'}`] : []));
    } catch (e) { return [`- ${s}: la SEC no respondió (${e.message})`]; }
  }))).flat();
}

export async function economy({ now = Date.now(), io = fetch } = {}) {
  const from = new Date(now - 500 * DAY).toISOString().slice(0, 10);
  const out = await Promise.all(MACRO.map(async ([id, name, unit]) => {
    try {
      const rows = (await get(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${from}`, 'text', io)).trim().split('\n').slice(1).map((l) => l.split(',')).filter(([, v]) => v && v !== '.').map(([d, v]) => [d, Number(v)]);
      const at = (d) => rows.findLast(([x]) => x <= d)?.[1], [d, v] = rows.at(-1), month = new Date(Date.parse(d) - 30 * DAY).toISOString().slice(0, 10);
      if (id === 'CPIAUCSL') {
        const yearAgo = (day) => rows.find(([x]) => x === `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`)?.[1];
        const [d0, v0] = rows.at(-2);
        return `- ${name}: ${((v / yearAgo(d) - 1) * 100).toFixed(1)}% (${yearAgo(d0) ? `mes anterior ${((v0 / yearAgo(d0) - 1) * 100).toFixed(1)}%` : 'mes anterior sin dato'}), dato de ${d.slice(0, 7)}`;
      }
      return `- ${name}: ${v.toFixed(2)}${unit} (hace un mes ${at(month)?.toFixed(2) ?? '—'}), ${d}`;
    } catch (e) { return `- ${name}: sin dato (${e.message})`; }
  }));
  try {
    const xml = await get('https://www.federalreserve.gov/feeds/press_monetary.xml', 'text', io);
    for (const m of [...xml.matchAll(/<item>.*?<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/gs)].slice(0, 3)) out.push(`- Fed: ${m[1].slice(0, 140)}`);
  } catch (e) { out.push(`- Fed: sin comunicados (${e.message})`); }
  return out;
}
export const hasAccounts = (symbol) => symbol in SEC;
