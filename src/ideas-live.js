import { INTRADAY, SETUPS, close, createRecord, createWallet, enter, indicators, recommend, settle, signals, stake, study, summary } from './engine/ideas.js';
import { MEDIUM, NAMES } from './engine/config.js';
import { regularHours } from './fast-live.js';
import { UserError } from './service.js';

const BAR = 5 * 60_000, DAY = 864e5, KEY = 'ideas';
const nyDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
const nyTime = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const lateBar = (t) => nyTime.format(t) >= '15:50';

/**
 * Sugerencias del día con precios reales cada 5 minutos. El dinero solo existe aquí: no manda órdenes a Alpaca.
 * Cada día estudia de nuevo los últimos 90 días para medir qué tan seguido gana cada señal.
 */
export class IdeasLive {
  #busy = null;
  #market = null;
  #ideas = [];
  #skipped = new Set();
  constructor({ broker, store, user = 'me', symbols = MEDIUM.stocks, now = Date.now, config = INTRADAY, days = 90 }) {
    Object.assign(this, { broker, store, user, symbols, now, config, days });
  }
  get state() { return this.store.get(this.user, KEY) ?? { mode: 'off', wallet: createWallet() }; }
  save(s) { this.store.set(this.user, KEY, s); }

  tick() { return (this.#busy ??= this.#tick().finally(() => { this.#busy = null; })); }

  async #tick() {
    const before = this.state;
    if (before.mode === 'off' && !before.wallet.open.length) return;
    const today = nyDay.format(this.now());
    // Se vuelve a empezar cada día para que un split no descuadre los precios viejos.
    let m = this.#market?.day === today ? this.#market : null;
    const since = m ? m.times.at(-1) + 1 : this.now() - this.days * DAY;
    const bars = await this.broker.fiveMinuteBars(this.symbols, new Date(since).toISOString());
    const byTime = new Map();
    this.symbols.forEach((sym, k) => {
      for (const { t, close: price } of bars[sym] ?? []) {
        if (t < since || t + BAR > this.now() || !regularHours(t)) continue;
        if (!byTime.has(t)) byTime.set(t, []);
        byTime.get(t).push([k, price]);
      }
    });
    if (!m) {
      if (!byTime.size) return;
      m = { day: today, times: [], prices: this.symbols.map(() => []), record: createRecord() };
    }
    const first = m.times.length;
    for (const t of [...byTime.keys()].sort((a, b) => a - b)) {
      m.times.push(t);
      const seen = new Map(byTime.get(t));
      m.prices.forEach((p, k) => p.push(seen.get(k) ?? p.at(-1) ?? NaN));
    }
    this.#market = m;
    if (first === m.times.length) return;

    // Una empresa sin precio al inicio de la ventana no se analiza.
    const ind = m.prices.map((p) => (p[0] > 0 ? indicators(p, this.config) : { avg: [], z: [] }));
    const s = this.state, w = s.wallet;
    for (let i = first; i < m.times.length; i++) {
      const t = m.times[i], next = m.times[i + 1];
      const last = lateBar(t) || (next != null && nyDay.format(next) !== nyDay.format(t));
      const found = signals(m.prices, ind, i, this.config);
      study(m.record, m.prices, i, found, last, this.config);
      // Al arrancar solo se cuidan las jugadas abiertas: no se compran cosas del pasado.
      for (const o of [...w.open]) {
        if (t <= o.t) continue;
        const price = m.prices[this.symbols.indexOf(o.key)]?.[i];
        if (price > 0) o.last = price;
        if (nyDay.format(o.t) !== nyDay.format(t)) close(w, o, o.last, t, 'tiempo', this.config);
      }
      if (w.open.every((o) => o.t < t)) {
        settle(w, t, (key) => { const p = m.prices[this.symbols.indexOf(key)]?.[i]; return p > 0 ? p : null; },
          (o) => m.times.filter((x) => x > o.t && x <= t).length, last, this.config);
      }
      if (i < m.times.length - 1) continue;
      this.#skipped.clear();
      const fresh = this.now() - (t + BAR) < 3 * BAR;
      this.#ideas = fresh && !last ? recommend(m.record, found, this.config).map((x) => ({ ...x, key: this.symbols[x.k], price: m.prices[x.k][i], t })) : [];
      if (s.mode === 'auto') for (const idea of this.#ideas) enter(w, idea, idea.price, t, this.config);
    }
    this.save(s);
  }

  #current() {
    const { wallet } = this.state;
    return this.#ideas.filter((x) => this.now() - (x.t + BAR) < 3 * BAR && !this.#skipped.has(x.key) && !wallet.open.some((o) => o.key === x.key));
  }
  async setMode(mode) {
    if (!['off', 'manual', 'auto'].includes(mode)) throw new UserError('Modo no válido.');
    const s = this.state;
    this.save({ ...s, mode });
    if (mode !== 'off') await this.tick();
  }
  take(key) {
    const s = this.state, idea = this.#current().find((x) => x.key === key);
    if (s.mode === 'off') throw new UserError('Primero prende las sugerencias.');
    if (!idea) throw new UserError('Esta sugerencia ya pasó.');
    if (!enter(s.wallet, idea, idea.price, idea.t, this.config)) throw new UserError('Ya no tienes dinero libre para otra jugada.');
    this.save(s);
  }
  skip(key) { this.#skipped.add(key); }
  sell(key) {
    const s = this.state, o = s.wallet.open.find((x) => x.key === key);
    if (!o) throw new UserError('Ya no tienes esta jugada.');
    close(s.wallet, o, o.last, this.#market?.times.at(-1) ?? this.now(), 'tú', this.config);
    this.save(s);
  }
  reset() { this.save({ mode: 'off', wallet: createWallet() }); this.#ideas = []; }

  status() {
    const { mode, wallet } = this.state, m = this.#market;
    return {
      mode, wallet, names: Object.fromEntries(this.symbols.map((s) => [s, NAMES[s] ?? s])),
      stake: stake(wallet, this.config),
      ideas: mode === 'off' ? [] : this.#current().map(({ k, ...x }) => x),
      last: m ? m.times.at(-1) + BAR : null,
      base: m ? summary(m.record, SETUPS.length)?.chance ?? null : null,
      setups: m ? SETUPS.map((x, s) => ({ name: x.name, ...summary(m.record, s) })) : [],
    };
  }
}
