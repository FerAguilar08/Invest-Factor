import { createRace, rescale, step, warm, LOOKBACK } from './engine/fast.js';
import { MEDIUM, NAMES } from './engine/config.js';
import { UserError } from './service.js';

const BAR = 5 * 60_000;
const KEY = 'fast';
const ny = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });

/** Horario normal de la bolsa: 9:30 a 16:00 de Nueva York. */
export function regularHours(t) {
  const { hour, minute } = Object.fromEntries(ny.formatToParts(t).map((p) => [p.type, Number(p.value)]));
  const m = hour * 60 + minute;
  return m >= 570 && m < 960;
}

/**
 * Carrera en vivo. Todo pasa en la base de datos de la app: NO manda órdenes, ni siquiera simuladas, a Alpaca.
 * Solo usa sus precios, en bloques de 5 minutos.
 */
export class FastLive {
  #busy = null;
  constructor({ broker, store, user = 'me', symbols = MEDIUM.stocks, now = Date.now }) {
    Object.assign(this, { broker, store, user, symbols, now });
  }
  get state() { return this.store.get(this.user, KEY); }
  save(s) { this.store.set(this.user, KEY, s); }

  tick() {
    // Si ya hay una revisión en curso, se espera esa en vez de duplicarla.
    return (this.#busy ??= this.#tick().finally(() => { this.#busy = null; }));
  }
  async #tick() {
    let s = this.state;
    if (!s?.running) return;
    const id = s.id;
    const since = s.last ?? s.started - 5 * 864e5;
    const bars = await this.broker.fiveMinuteBars(this.symbols, new Date(since).toISOString());
    s = this.state;
    if (!s?.running || s.id !== id) return; // la pararon o reiniciaron mientras llegaban los precios
    const { race } = s;
    const byTime = new Map();
    this.symbols.forEach((sym, k) => {
      for (const { t, close } of bars[sym] ?? []) {
        if (t === s.last && s.known.includes(k) && close !== s.prices[k]) {
          rescale(race, k, close / s.prices[k]);
          s.prices[k] = close;
        }
        if ((s.last && t <= s.last) || t + BAR > this.now() || !regularHours(t)) continue;
        if (!byTime.has(t)) byTime.set(t, []);
        byTime.get(t).push([k, close]);
      }
    });
    for (const t of [...byTime.keys()].sort((a, b) => a - b)) {
      s.known = byTime.get(t).map(([k]) => k);
      for (const [k, close] of byTime.get(t)) s.prices[k] = close;
      s.last = t;
      const prices = [...s.prices];
      if (t + BAR <= s.started || race.hist.length < LOOKBACK) { warm(race, prices); continue; }
      step(race, t, prices, 30);
      s.curve.push([t, ...race.racers.map((r) => Number(r.value.toFixed(4)))]);
      // Con meses de datos se guarda un punto de cada dos, pero siempre el último.
      if (s.curve.length > 1500) s.curve = s.curve.filter((_, i) => i % 2 === 0 || i === s.curve.length - 1);
    }
    this.save(s);
  }

  async start() {
    if (this.state?.running) throw new UserError('La carrera ya está corriendo.');
    const old = this.state;
    if (old) {
      this.save({ ...old, running: true });
    } else {
      this.save({ id: this.now(), running: true, started: this.now(), last: null, prices: this.symbols.map(() => null), known: [], curve: [], race: createRace(this.symbols) });
    }
    await this.tick();
  }
  pause() { if (this.state) this.save({ ...this.state, running: false }); }
  reset() { this.save(null); }

  status() {
    const s = this.state;
    if (!s) return { state: 'off' };
    return {
      state: s.running ? 'on' : 'paused', started: s.started, last: s.last,
      times: s.curve.map((c) => c[0]),
      symbols: this.symbols.map((x) => NAMES[x] ?? x),
      racers: s.race.racers.map((r, k) => ({ id: r.id, values: s.curve.map((c) => c[k + 1]), held: r.held, paid: r.paid, hops: r.hops, moves: r.moves })),
    };
  }
}
