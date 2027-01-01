// Alpaca de mentiras para pruebas y demo. Los precios son INVENTADOS.
import { createServer } from 'node:http';
import { symbolsOf, MEDIUM } from '../src/engine/config.js';

export function randomPrices(days, seed = 7) {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const normal = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
  const market = Array.from({ length: days }, () => 0.0005 + normal() * 0.007);
  const make = (beta, own, drift = 0) => {
    let p = 100;
    return market.map((m) => (p *= 1 + m * beta + drift + normal() * own));
  };
  const out = { SPY: make(1, 0.0003), VTI: make(1, 0.0005), VXUS: make(0.8, 0.003), SGOV: Array.from({ length: days }, (_, i) => 100 * 1.00016 ** i) };
  for (const s of MEDIUM.stocks) out[s] = make(0.9, 0.009, (rnd() - 0.45) * 0.001);
  return out;
}

export async function fakeAlpaca({ dates, prices, cash = 100 }) {
  const state = { day: dates.length - 1, open: true, cash, qty: {}, orders: [], account: 'paper-1', dropNextResponse: false, fill: true, onlyIex: false };
  const price = (s) => (s === 'SPY' && state.spyNow) || prices[s][state.day];
  const equity = () => state.cash + Object.entries(state.qty).reduce((a, [s, q]) => a + q * price(s), 0);
  const cost = {};
  const fill = (o) => {
    const p = price(o.symbol), qty = o.qty ? Number(o.qty) : Number(o.notional) / p;
    const have = state.qty[o.symbol] ?? 0;
    if (o.side === 'buy') { state.cash -= qty * p; state.qty[o.symbol] = have + qty; cost[o.symbol] = (cost[o.symbol] ?? 0) + qty * p; }
    else {
      state.cash += qty * p; cost[o.symbol] *= (have - qty) / have; state.qty[o.symbol] = have - qty;
      if (state.qty[o.symbol] < 1e-8) { delete state.qty[o.symbol]; delete cost[o.symbol]; }
    }
    Object.assign(o, { status: 'filled', filled_qty: String(qty), filled_avg_price: String(p) });
  };
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const url = new URL(req.url, 'http://x');
    const json = (b, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (req.headers['apca-api-key-id'] !== 'k' || req.headers['apca-api-secret-key'] !== 's') return json({ message: 'unauthorized' }, 401);
    const path = url.pathname;
    if (path === '/v2/account') return json({ id: state.account, status: 'ACTIVE', cash: String(state.cash), equity: String(equity()), trading_blocked: false, account_blocked: false });
    if (path === '/v2/account/portfolio/history') return state.history ? json(state.history) : json({ message: 'no hay' }, 404);
    if (path === '/v2/clock') return json({ is_open: state.open, timestamp: `${dates[state.day]}T11:00:00-05:00`, next_open: `${dates[state.day]}T09:30:00-05:00` });
    if (path === '/v2/positions') return json(Object.entries(state.qty).map(([symbol, q]) => ({ symbol, qty: String(q), market_value: String(q * price(symbol)), cost_basis: String(cost[symbol]), unrealized_pl: String(q * price(symbol) - cost[symbol]) })));
    if (path === '/v2/orders:by_client_order_id') { const o = state.orders.find((x) => x.client_order_id === url.searchParams.get('client_order_id')); return o ? json(o) : json({ message: 'not found' }, 404); }
    if (path === '/v2/orders' && req.method === 'GET') return json(state.orders.filter((o) => o.status === 'new'));
    if (path === '/v2/orders' && req.method === 'DELETE') { state.orders.filter((o) => o.status === 'new').forEach((o) => { o.status = 'canceled'; }); return json([], 207); }
    if (path === '/v2/orders') {
      const o = { ...JSON.parse(raw), id: `o${state.orders.length + 1}`, status: 'new' };
      if (state.orders.some((x) => x.client_order_id === o.client_order_id)) return json({ message: 'client_order_id must be unique' }, 422);
      if (o.notional && Number(o.notional) < 1) return json({ message: 'notional must be >= 1.00' }, 422);
      state.orders.push(o);
      if (state.fill) fill(o);
      if (state.dropNextResponse) { state.dropNextResponse = false; return req.socket.destroy(); }
      return json(o);
    }
    if (path.startsWith('/v2/orders/')) return json(state.orders.find((o) => o.id === path.split('/').at(-1)));
    if (path === '/v2/stocks/bars') {
      if (state.onlyIex && url.searchParams.get('feed') !== 'iex') return json({ message: 'subscription does not permit querying SIP data' }, 403);
      const bars = {};
      for (const s of url.searchParams.get('symbols').split(',')) bars[s] = dates.slice(0, state.day + 1).map((d, i) => ({ t: `${d}T05:00:00Z`, c: prices[s][i] })).filter((b) => b.t.slice(0, 10) >= url.searchParams.get('start'));
      // Dos páginas, como hace Alpaca cuando hay muchos datos.
      const names = Object.keys(bars), half = Math.ceil(names.length / 2), second = url.searchParams.get('page_token');
      return json({ bars: Object.fromEntries((second ? names.slice(half) : names.slice(0, half)).map((n) => [n, bars[n]])), next_page_token: second ? null : 'p2' });
    }
    if (path === '/v2/stocks/trades/latest') return state.noPrice ? json({ message: 'sin datos' }, 500) : json({ trades: Object.fromEntries(url.searchParams.get('symbols').split(',').filter((s) => prices[s]).map((s) => [s, { p: price(s) }])) });
    if (path === '/v1beta1/news') return json({ news: [] });
    json({ message: `sin ruta ${path}` }, 404);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { state, equity, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

export function weekdays(count, end = new Date()) {
  const out = [];
  for (let t = Date.parse(end.toISOString().slice(0, 10)); out.length < count; t -= 864e5) {
    const d = new Date(t);
    if (d.getUTCDay() % 6) out.unshift(d.toISOString().slice(0, 10));
  }
  return out;
}
export const allSymbols = [...symbolsOf(MEDIUM), 'SPY'];
