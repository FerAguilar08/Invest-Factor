const PAPER = 'https://paper-api.alpaca.markets';
const DATA = 'https://data.alpaca.markets';
const local = (url) => /^http:\/\/127\.0\.0\.1:\d+$/.test(url);

export class BrokerError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

/** Cliente de Alpaca. Solo acepta la dirección de dinero simulado (o un servidor local de prueba). */
export class Alpaca {
  constructor({ keyId, secret, tradeUrl = PAPER, dataUrl = DATA }) {
    if (tradeUrl !== PAPER && !local(tradeUrl)) throw new Error('Esta versión solo permite dinero simulado.');
    if (dataUrl !== DATA && !local(dataUrl)) throw new Error('Dirección de datos no permitida.');
    Object.assign(this, { tradeUrl, dataUrl, retryWait: 15_000 });
    this.headers = { 'APCA-API-KEY-ID': keyId, 'APCA-API-SECRET-KEY': secret };
  }

  static fromEnv(env = process.env) {
    if (!env.ALPACA_KEY_ID || !env.ALPACA_SECRET_KEY) throw new Error('Faltan ALPACA_KEY_ID y ALPACA_SECRET_KEY en el archivo .env');
    return new Alpaca({ keyId: env.ALPACA_KEY_ID, secret: env.ALPACA_SECRET_KEY });
  }

  async request(base, path, { method = 'GET', body } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: { ...this.headers, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
      redirect: 'error',
    });
    const text = await res.text();
    if (!res.ok) {
      let detail = text.slice(0, 200);
      try { detail = JSON.parse(text).message ?? detail; } catch { /* no era JSON */ }
      if (res.status === 401) detail = 'Alpaca rechazó las claves. Revisa que sean de la cuenta paper.';
      throw new BrokerError(`Alpaca (${res.status}): ${detail}`, res.status);
    }
    return text ? JSON.parse(text) : null;
  }
  trade(path, opts) { return this.request(this.tradeUrl, path, opts); }
  data(path) { return this.request(this.dataUrl, path); }

  async account() {
    const a = await this.trade('/v2/account');
    return { id: a.id, cash: Number(a.cash), equity: Number(a.equity), blocked: a.trading_blocked || a.account_blocked || a.status !== 'ACTIVE' };
  }
  /** Cuánto valía la cuenta durante el día: { base, points: [{t, value}] }. `base` es el cierre anterior. */
  async equityHistory(period, timeframe) {
    const h = await this.trade(`/v2/account/portfolio/history?${new URLSearchParams({ period, timeframe, intraday_reporting: 'market_hours' })}`);
    return { base: h.base_value, points: (h.timestamp ?? []).map((t, i) => ({ t: t * 1000, value: h.equity[i] })) };
  }
  async positions() {
    return (await this.trade('/v2/positions')).map((p) => ({
      symbol: p.symbol, qty: p.qty, value: Number(p.market_value), cost: Number(p.cost_basis), gain: Number(p.unrealized_pl),
    }));
  }
  async clock() {
    const c = await this.trade('/v2/clock');
    return { open: c.is_open, date: c.timestamp.slice(0, 10), nextOpen: c.next_open };
  }
  openOrders() { return this.trade('/v2/orders?status=open&limit=500'); }
  cancelAll() { return this.trade('/v2/orders', { method: 'DELETE' }); }
  order(id) { return this.trade(`/v2/orders/${encodeURIComponent(id)}`); }

  /** Busca una orden por nuestro identificador; null si nunca llegó. */
  async findOrder(clientId) {
    try {
      return await this.trade(`/v2/orders:by_client_order_id?client_order_id=${encodeURIComponent(clientId)}`);
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }
  submit({ symbol, side, notional, qty, clientId }) {
    return this.trade('/v2/orders', {
      method: 'POST',
      body: {
        symbol, side, type: 'market', time_in_force: 'day', client_order_id: clientId,
        ...(qty ? { qty: String(qty) } : { notional: (Math.floor(notional * 100) / 100).toFixed(2) }),
      },
    });
  }

  /** Cierres diarios ajustados por splits y dividendos: { SYM: [{date, close}] } */
  async dailyBars(symbols, start) {
    try {
      return await this.#bars(symbols, start, 'sip');
    } catch (e) {
      // Las cuentas solo de práctica no tienen el feed completo (SIP), solo IEX.
      if (e.status !== 403) throw e;
      return this.#bars(symbols, start, 'iex');
    }
  }
  async #bars(symbols, start, feed) {
    // El plan gratis pide que los datos completos tengan al menos 15 minutos.
    const end = new Date(Date.now() - 16 * 60_000).toISOString();
    return this.#allBars(symbols, { timeframe: '1Day', start, end, adjustment: 'all', feed }, (b) => ({ date: b.t.slice(0, 10), close: b.c }));
  }
  /** Últimos precios, casi al momento (bolsa IEX, gratis): { SYM: precio } */
  async prices(symbols) {
    const { trades = {} } = await this.data(`/v2/stocks/trades/latest?${new URLSearchParams({ symbols: symbols.join(','), feed: 'iex' })}`);
    return Object.fromEntries(symbols.map((s) => [s, trades[s]?.p]).filter(([, p]) => p > 0));
  }
  async price(symbol) {
    const p = (await this.prices([symbol]))[symbol];
    if (!p) throw new BrokerError(`No hay precio de ${symbol}.`);
    return p;
  }
  /** Bloques de 5 minutos casi al momento, solo de la bolsa IEX (gratis): { SYM: [{t, close}] } */
  fiveMinuteBars(symbols, start, end = null) {
    return this.#allBars(symbols, { timeframe: '5Min', start, ...(end && { end }), adjustment: 'split', feed: 'iex' }, (b) => ({ t: Date.parse(b.t), close: b.c }));
  }
  async #allBars(symbols, params, map) {
    const out = Object.fromEntries(symbols.map((s) => [s, []]));
    let token = null;
    do {
      const q = new URLSearchParams({ symbols: symbols.join(','), limit: '10000', ...params });
      if (token) q.set('page_token', token);
      let page;
      for (let tries = 0; !page; tries++) {
        try {
          page = await this.data(`/v2/stocks/bars?${q}`);
        } catch (e) {
          // El plan gratis permite unas 200 peticiones por minuto: se espera y se sigue en la misma página.
          if (e.status !== 429 || tries >= 6) throw e;
          await new Promise((r) => setTimeout(r, this.retryWait));
        }
      }
      for (const [s, bars] of Object.entries(page.bars ?? {})) for (const b of bars) out[s]?.push(map(b));
      token = page.next_page_token;
    } while (token);
    return out;
  }
  async news(symbol) {
    const { news = [] } = await this.data(`/v1beta1/news?symbols=${encodeURIComponent(symbol)}&limit=3&sort=desc`);
    return news.map((n) => ({ title: n.headline, source: n.source, date: n.created_at?.slice(0, 10), url: /^https:\/\//.test(n.url) ? n.url : null }));
  }
  /** Noticias de varias empresas desde una fecha, de la más nueva a la más vieja. */
  async newsSince(symbols, start, max = 100) {
    const out = [];
    let token = null;
    do {
      const q = new URLSearchParams({ symbols: symbols.join(','), start, limit: '50', sort: 'desc' });
      if (token) q.set('page_token', token);
      const page = await this.data(`/v1beta1/news?${q}`);
      for (const n of page.news ?? []) out.push({ at: n.created_at, title: n.headline, text: n.summary ?? '', symbols: n.symbols ?? [], source: n.source });
      token = page.next_page_token;
    } while (token && out.length < max);
    return out.slice(0, max);
  }
}
