import { decide } from './engine/strategy.js';
import { decideStrong } from './engine/strong.js';
import { readDecisions, ticket, toOrders, withCritic } from './engine/judge.js';
import { maxDrawdown } from './engine/indicators.js';
import { STRONG, NAMES, symbolsOf, maxWeight } from './engine/config.js';
import { aiCard, buildCard } from './cards.js';
import { growth, markOf } from './marks.js';
import { score, stepBets } from './score.js';
import { startShadow, stepShadow } from './shadow.js';

const DAY = 864e5, MAX_AVOID = 2, JOURNAL = 80;
const priceOf = (p) => p.value / Number(p.qty);
export class UserError extends Error {}

export class Service {
  #busy = null;
  #bars = null;
  constructor({ broker, store, user = 'me', config = STRONG, cetesRate = 6.5, now = Date.now, wait = 500 }) {
    Object.assign(this, { broker, store, user, config, cetesRate, now, wait });
  }
  get mode() { return this.store.get(this.user, 'mode', 'off'); }
  get paused() { return this.store.get(this.user, 'paused', false); }
  /** Empresas que la IA apartó y siguen vigentes: { SYM: { reason, until } } */
  get avoid() { return Object.fromEntries(Object.entries(this.store.get(this.user, 'avoid', {})).filter(([, a]) => a.until > this.now())); }
  /** La IA solo puede esto: apartar pocas empresas de la lista por un mes, o quitar ese aviso. No escoge ni decide cantidades. */
  applyAi({ avoid = [], clear = [] }) {
    const now = this.avoid;
    let changed = false;
    for (const s of clear) if (now[s]) { delete now[s]; changed = true; this.log('ai', `La IA volvió a permitir ${NAMES[s] ?? s}.`); }
    for (const { symbol, reason } of avoid) {
      if (now[symbol] || !this.config.stocks.includes(symbol) || typeof reason !== 'string' || !reason.trim() || Object.keys(now).length >= MAX_AVOID) continue;
      now[symbol] = { reason: reason.trim().slice(0, 160), until: this.now() + 30 * DAY };
      changed = true;
      this.log('ai', `La IA apartó ${NAMES[symbol] ?? symbol}: ${now[symbol].reason}`);
    }
    this.store.set(this.user, 'avoid', now);
    if (changed) this.store.set(this.user, 'lastRun', null); // se vuelve a calcular hoy mismo
  }
  log(kind, text) { this.store.log(this.user, kind, text, this.now()); }

  // Una sola operación a la vez: así dos clics o dos revisiones no se pisan.
  async #exclusive(fn) {
    while (this.#busy) await this.#busy.catch(() => {});
    const run = fn();
    this.#busy = run;
    try { return await run; } finally { if (this.#busy === run) this.#busy = null; }
  }

  /** Lee la cuenta, guarda el valor del día y revisa el freno. */
  async #refresh() {
    const { store, user, broker } = this;
    const [account, positions, clock] = await Promise.all([broker.account(), broker.positions(), broker.clock()]);
    if (store.get(user, 'account') !== account.id) {
      if (store.get(user, 'account')) this.log('info', 'Se conectó otra cuenta: el historial empieza de nuevo.');
      store.resetAccount(user);
      store.closePending(user, this.now(), 'Era de otra cuenta');
      store.set(user, 'account', account.id);
    }
    if (!(account.equity > 0)) throw new UserError('La cuenta no tiene dinero.');
    const peak = Math.max(store.get(user, 'peak', account.equity), account.equity);
    store.set(user, 'peak', peak);
    if (!store.get(user, 'baseline')) store.set(user, 'baseline', { date: clock.date, equity: account.equity });
    store.snapshot(user, clock.date, account.equity);
    const drop = account.equity / peak - 1;
    if (!this.paused && drop <= -this.config.maxDrawdown) {
      store.set(user, 'paused', true);
      store.closePending(user, this.now(), 'Se activó el freno', 'buy');
      this.log('brake', `Freno activado: tu dinero cayó ${(-drop * 100).toFixed(1)}% desde su punto más alto. Ya no se compra nada hasta que tú reanudes.`);
    }
    return { account, positions, clock, drop };
  }

  async #history(today) {
    if (this.#bars?.day === today && this.now() - this.#bars.at < 3600_000) return this.#bars.data;
    const base = this.store.get(this.user, 'baseline')?.date ?? today;
    const twoYears = new Date(this.now() - 730 * DAY).toISOString().slice(0, 10);
    // Un margen de 10 días para tener el cierre anterior al arranque.
    const start = [twoYears, new Date(new Date(base) - 10 * DAY).toISOString().slice(0, 10)].sort()[0];
    const raw = await this.broker.dailyBars([...new Set([...symbolsOf(this.config), 'SPY'])], start);
    // El día de hoy todavía no cierra, así que no cuenta.
    const data = Object.fromEntries(Object.entries(raw).map(([s, b]) => [s, b.filter((x) => x.date < today)]));
    this.#bars = { day: today, at: this.now(), data };
    return data;
  }

  /** Termina de averiguar qué pasó con órdenes que quedaron a medias. */
  async #reconcile() {
    for (const p of this.store.proposals(this.user, ['sending'])) {
      const order = await this.broker.findOrder(p.id);
      if (!order) this.store.move(this.user, p.id, 'sending', 'failed', this.now(), 'La orden no llegó a Alpaca');
      else this.#settle(p, order);
    }
  }
  #settle(p, order) {
    const finish = (status, note) => this.store.move(this.user, p.id, 'sending', status, this.now(), note);
    const name = NAMES[p.symbol] ?? p.symbol;
    const filled = Number(order.filled_qty ?? 0) * Number(order.filled_avg_price ?? 0);
    if (order.status === 'filled' || (filled > 0 && ['canceled', 'expired', 'done_for_day'].includes(order.status))) {
      if (finish('done', `$${filled.toFixed(2)}`)) this.log(p.side, `${p.side === 'buy' ? 'Compra' : 'Venta'} de ${name}: $${filled.toFixed(2)}`);
      return true;
    }
    if (['canceled', 'expired', 'rejected', 'done_for_day'].includes(order.status)) {
      if (finish('failed', `Alpaca: ${order.status}`)) this.log('error', `No se completó la orden de ${name} (${order.status}).`);
      return true;
    }
    return false;
  }

  async #execute(p) {
    const { store, user, broker, config } = this;
    const { account, positions, clock } = await this.#refresh();
    if (this.mode === 'off') throw new UserError('La app está apagada.');
    if (account.blocked) throw new UserError('Alpaca tiene bloqueada la cuenta.');
    if (!clock.open) throw new UserError('La bolsa está cerrada. Inténtalo cuando abra.');
    if (p.side === 'buy' && this.paused) throw new UserError('El freno está activo: no se puede comprar.');
    const pos = positions.find((x) => x.symbol === p.symbol);
    const order = { symbol: p.symbol, side: p.side, clientId: p.id };
    if (p.side === 'sell') {
      if (!pos) throw new UserError('Ya no tienes esta inversión.');
      if (p.all || p.amount >= pos.value * 0.99) order.qty = pos.qty;
      else order.notional = p.amount;
    } else {
      // Nunca pasa del máximo del plan ni usa dinero prestado.
      const room = maxWeight(config, p.symbol) * account.equity - (pos?.value ?? 0);
      const spendable = account.cash - account.equity * config.cashCushion * 0.5;
      order.notional = Math.min(p.amount, room, spendable);
      if (room < config.minOrder) throw new UserError('Ya tienes el máximo permitido de esta inversión.');
      if (order.notional < config.minOrder) throw new UserError('No hay suficiente efectivo. Aprueba primero las ventas.');
    }
    if (!store.move(user, p.id, 'pending', 'sending', this.now())) throw new UserError('Esta propuesta ya se atendió.');
    let sent;
    try {
      sent = await broker.submit(order);
    } catch (e) {
      // Un 4xx es un "no" claro. Con cualquier otra falla no sabemos si llegó: se revisa después.
      if (e.status >= 400 && e.status < 500) {
        store.move(user, p.id, 'sending', 'failed', this.now(), e.message);
        throw new UserError(e.message);
      }
      throw new UserError('No supe si la orden llegó a Alpaca. La app lo revisa sola antes de operar otra vez.');
    }
    for (let i = 0; i < 40; i++) {
      if (this.#settle(p, sent)) break;
      await new Promise((r) => setTimeout(r, this.wait));
      sent = await broker.order(sent.id);
    }
    return store.proposal(user, p.id);
  }

  /** Analiza y propone. En automático, además ejecuta. */
  runCycle({ force = false } = {}) {
    return this.#exclusive(async () => {
      const { store, user, config } = this;
      const mode = this.mode;
      if (mode === 'off') throw new UserError('Primero elige un modo.');
      const { account, positions, clock } = await this.#refresh();
      await this.#reconcile();
      if (!clock.open) { if (force) throw new UserError('La bolsa está cerrada. La app analiza cuando abra.'); return { skipped: 'closed' }; }
      if (!force && store.get(user, 'lastRun') === clock.date) return { skipped: 'done' };
      if (account.blocked) throw new UserError('Alpaca tiene bloqueada la cuenta.');
      if (store.proposals(user, ['sending']).length || (await this.broker.openOrders()).length) {
        if (force) throw new UserError('Hay órdenes en camino. Espera a que terminen.');
        return { skipped: 'orders' };
      }
      const history = await this.#history(clock.date);
      const last = history[Object.keys(config.core)[0]].at(-1)?.date;
      const fresh = (date) => date && new Date(clock.date) - new Date(date) <= 6 * DAY;
      if (!fresh(last)) throw new UserError('Los precios están atrasados. No se opera con datos viejos.');
      // Todas las series usan el mismo calendario. Si a una le falta un día, repite su último precio:
      // un hueco no debe mover los cálculos ni provocar ventas.
      const calendar = history[Object.keys(config.core)[0]].map((b) => b.date);
      const closes = {};
      for (const [s, bars] of Object.entries(history)) {
        if (!fresh(bars.at(-1)?.date)) continue;
        const byDate = new Map(bars.map((b) => [b.date, b.close]));
        let price;
        closes[s] = calendar.map((d) => (price = byDate.get(d) ?? price ?? NaN));
        if (config.plan !== 'strong') closes[s] = closes[s].filter((x) => x > 0);
      }
      const known = new Set(symbolsOf(config));
      const mine = Object.fromEntries(positions.filter((p) => known.has(p.symbol)).map((p) => [p.symbol, p.value]));
      const input = { closes, positions: mine, cash: account.cash, config, paused: this.paused };
      const plan = config.plan === 'strong' ? decideStrong({ ...input, dates: calendar, today: clock.date, avoid: this.avoid }) : decide(input);

      store.closePending(user, this.now(), 'Llegó un análisis más nuevo');
      const rejected = store.proposals(user, ['rejected']).filter((p) => this.now() - p.updated_at < 7 * DAY);
      const created = [];
      for (const o of plan.orders) {
        if (mode === 'manual' && rejected.some((r) => r.symbol === o.symbol && r.side === o.side)) continue;
        const news = config.stocks.includes(o.symbol) ? await this.broker.news(o.symbol).catch(() => []) : [];
        const card = buildCard(o, { signal: plan.signals[o.symbol], closes: (closes[o.symbol] ?? []).filter((x) => x > 0), config, news });
        created.push(store.addProposal(user, { ...o, card }, mode, this.now()));
      }
      this.log('info', created.length ? `Análisis listo: ${created.length} ${created.length === 1 ? 'movimiento' : 'movimientos'}.` : 'Análisis listo: hoy no hay nada que mover.');
      if (mode === 'auto') {
        for (const p of created) {
          if (this.mode !== 'auto') break; // apagaron a medio camino
          try { await this.#execute(p); } catch (e) {
            store.move(user, p.id, 'pending', 'failed', this.now(), e.message);
            this.log('error', `${NAMES[p.symbol] ?? p.symbol}: ${e.message}`);
          }
        }
      }
      store.set(user, 'lastRun', clock.date);
      return { created: created.length };
    });
  }

  /**
   * La IA manda: recibe lo que quiere tener y lo convierte en órdenes dentro de los límites.
   * Apunta cada decisión con su razón y el precio, para medir después si acertó.
   */
  runAi(raw, critic = null) {
    return this.#exclusive(async () => {
      const { store, user, config } = this, mode = this.mode;
      if (mode === 'off') throw new UserError('La app está apagada.');
      const { account, positions, clock } = await this.#refresh();
      await this.#reconcile();
      if (!clock.open) throw new UserError('La bolsa está cerrada: la IA decide cuando abra.');
      if (account.blocked) throw new UserError('Alpaca tiene bloqueada la cuenta.');
      if (store.proposals(user, ['sending']).length || (await this.broker.openOrders()).length) throw new UserError('Hay órdenes en camino. Espera a que terminen.');
      const { good, bad } = readDecisions(raw, config);
      if (!good.length) return { notes: bad };
      const history = await this.#history(clock.date), marks = await this.#marks(history, [...new Set([...good.map((d) => d.symbol), 'SPY'])]);
      // Sin un precio de ahora no se opera esa empresa: puede estar suspendida.
      const priced = good.filter((d) => marks[d.symbol] || !bad.push(`${d.symbol}: no hay precio de este momento.`));
      await this.#followPlan(history, clock, account, positions); // el rival arranca antes de que la IA mueva algo
      const mine = Object.fromEntries(positions.map((p) => [p.symbol, p.value]));
      const journal = store.get(user, 'journal', []), created = [];
      const blocked = journal.filter((j) => j.status === 'blocked' && this.now() - j.at < 3 * DAY).map((j) => ({ symbol: j.symbol, side: j.action }));
      const { passed: ready, stopped, notes } = withCritic({ decisions: priced, critic, id: ticket(raw), positions: mine, cash: account.cash, config, blocked });
      const { orders, skipped, equity } = toOrders({ decisions: ready, positions: mine, cash: account.cash, config, paused: this.paused });

      const redo = new Set(priced.map((d) => d.symbol));
      for (const p of store.proposals(user, ['pending'])) if (redo.has(p.symbol)) store.move(user, p.id, 'pending', 'expired', this.now(), 'Llegó un análisis más nuevo');
      const quiet = mode === 'manual' ? store.proposals(user, ['rejected']).filter((p) => this.now() - p.updated_at < 7 * DAY) : [];
      const entry = (d, more) => journal.push({
        at: this.now(), symbol: d.symbol, action: 'hold', from: (mine[d.symbol] ?? 0) / equity, to: (mine[d.symbol] ?? 0) / equity,
        reason: d.reason, expect: d.expect, wrongIf: d.wrongIf, mark: marks[d.symbol], spy: marks.SPY, status: 'done', ...(d.chance && { chance: d.chance, days: d.days }), ...(d.critic && { critic: d.critic }), ...more,
      });
      for (const o of orders) {
        if (quiet.some((r) => r.symbol === o.symbol && r.side === o.side)) continue;
        const d = ready.find((x) => x.symbol === o.symbol);
        const p = store.addProposal(user, { ...o, card: aiCard(o, { decision: d, closes: (history[o.symbol] ?? []).map((b) => b.close) }) }, mode, this.now());
        created.push(p);
        entry(d, { action: o.side, to: ((mine[o.symbol] ?? 0) + (o.side === 'buy' ? o.amount : -o.amount)) / equity, status: 'pending', id: p.id });
      }
      for (const d of stopped) this.log('critic', `El crítico frenó la ${d.side === 'buy' ? 'compra' : 'venta'} de ${NAMES[d.symbol] ?? d.symbol}.`);
      for (const d of stopped) entry(d, { action: d.side, to: d.weight, status: 'blocked' });
      for (const d of ready) if (d.weight === null || !orders.some((o) => o.symbol === d.symbol)) if (mine[d.symbol]) entry(d);
      store.set(user, 'journal', journal.slice(-JOURNAL));
      if (mode === 'auto') {
        for (const p of created) {
          if (this.mode !== 'auto') break; // apagaron a medio camino
          try { await this.#execute(p); } catch (e) {
            store.move(user, p.id, 'pending', 'failed', this.now(), e.message);
            this.log('error', `${NAMES[p.symbol] ?? p.symbol}: ${e.message}`);
          }
        }
      }
      return { created: created.length, notes: [...bad, ...notes, ...skipped] };
    });
  }
  async #marks(history, symbols) {
    const prices = await this.broker.prices(symbols);
    return Object.fromEntries(symbols.map((s) => [s, markOf(history[s], prices[s])]).filter(([, m]) => m));
  }
  /** Lleva la cuenta de qué habría hecho el plan de reglas desde que la IA tomó el mando. */
  async #followPlan(history, clock, account, positions) {
    const { store, user } = this, old = store.get(user, 'shadow');
    const symbols = [...new Set([...symbolsOf(STRONG), ...positions.map((p) => p.symbol), ...Object.keys(old?.held ?? {})])].filter((s) => history[s]);
    // Lo que ya se tiene se mide con el precio de Alpaca, el mismo de la cuenta: así la diferencia es solo de decisiones.
    const marks = { ...(await this.#marks(history, symbols)), ...Object.fromEntries(positions.filter((p) => history[p.symbol]?.length).map((p) => [p.symbol, markOf(history[p.symbol], priceOf(p))])) };
    const start = old ?? startShadow({ cash: account.cash, positions: positions.filter((p) => marks[p.symbol]), marks, today: clock.date });
    const next = stepShadow(start, { history, marks, today: clock.date, open: clock.open });
    store.set(user, 'shadow', next);
    return next;
  }
  /** Las decisiones de la IA, con cómo terminó cada orden y cuánto se movió desde entonces contra el S&P 500. */
  async #journal(history, today) {
    const { store, user } = this, journal = store.get(user, 'journal', []);
    if (!journal.length) return [];
    for (const j of journal) if (j.status === 'pending' || j.status === 'sending') j.status = store.proposal(user, j.id)?.status ?? j.status;
    // Antes de pedir precios: así la calificación no depende de que esa consulta salga bien.
    store.set(user, 'bets', stepBets(store.get(user, 'bets', []), { journal, history, today }));
    const marks = await this.#marks(history, [...new Set([...journal.map((j) => j.symbol), 'SPY'])]);
    for (const j of journal) {
      j.since = growth(history[j.symbol], j.mark, marks[j.symbol]);
      j.market = growth(history.SPY, j.spy, marks.SPY);
    }
    store.set(user, 'journal', journal.map(({ since, market, ...j }) => j));
    return journal.toReversed();
  }

  approve(id) {
    return this.#exclusive(async () => {
      const p = this.store.proposal(this.user, id);
      if (!p || p.status !== 'pending') throw new UserError('Esta propuesta ya no está disponible.');
      if (this.now() - p.created_at > DAY) {
        this.store.move(this.user, id, 'pending', 'expired', this.now(), 'Pasó más de un día');
        throw new UserError('Esta propuesta ya venció. Pide un análisis nuevo.');
      }
      return this.#execute(p);
    });
  }
  reject(id) {
    if (!this.store.move(this.user, id, 'pending', 'rejected', this.now())) throw new UserError('Esta propuesta ya no está disponible.');
  }
  setMode(mode) {
    if (!['manual', 'auto'].includes(mode)) throw new UserError('Modo no válido.');
    return this.#exclusive(async () => {
      if (mode === this.mode) return;
      this.store.closePending(this.user, this.now(), 'Cambiaste de modo');
      this.store.set(this.user, 'mode', mode);
      this.store.set(this.user, 'lastRun', null);
      this.log('info', mode === 'auto' ? 'Modo automático activado.' : 'Modo con permiso activado.');
    });
  }
  /** Apaga al instante, sin esperar a lo que esté corriendo, y cancela lo pendiente. */
  async stop() {
    this.store.set(this.user, 'mode', 'off');
    this.store.closePending(this.user, this.now(), 'Apagaste la app');
    this.log('stop', 'App apagada. Tus inversiones se quedan como están.');
    await this.broker.cancelAll();
  }
  resume() {
    return this.#exclusive(async () => {
      const { account } = await this.#refresh();
      this.store.set(this.user, 'paused', false);
      this.store.set(this.user, 'peak', account.equity);
      this.store.set(this.user, 'lastRun', null);
      this.log('info', `Reanudaste las compras. El freno ahora cuenta desde $${account.equity.toFixed(2)}.`);
    });
  }

  /**
   * Cuánto ha cambiado el S&P 500 desde la primera compra. Antes de comprar nada no hay qué comparar: vale 1.
   * Cada precio se guarda contra el último cierre, a la misma hora que el valor de la cuenta. Así la comparación
   * es pareja y los dividendos, que Alpaca descuenta después de los cierres pasados, no la mueven.
   */
  async #index(today, positions) {
    const { store, user } = this;
    const spy = (await this.#history(today)).SPY, ref = spy.at(-1);
    if (!ref) throw new Error('no hay precios.');
    const own = positions.find((p) => p.symbol === 'SPY'), price = own ? priceOf(own) : await this.broker.price('SPY'), mark = markOf(spy, price);
    const saved = store.get(user, 'index') ?? { start: null, days: {} };
    if (positions.length && !saved.start) saved.start = { ...mark, day: today, at: this.now(), price };
    saved.days[today] = mark;
    store.set(user, 'index', saved);
    const close = (date) => spy.findLast((b) => b.date <= date)?.close, value = (m) => close(m.date) * m.ratio;
    return (date) => {
      if (!saved.start || date < saved.start.day) return 1;
      return (saved.days[date] ? value(saved.days[date]) : close(date)) / value(saved.start) || null;
    };
  }

  status() {
    return this.#exclusive(async () => {
      const { account, positions, clock, drop } = await this.#refresh();
      const { store, user } = this;
      const baseline = store.get(user, 'baseline');
      const snaps = store.snapshots(user);
      let index = () => null, warning = null, plan = null, journal = [];
      try { index = await this.#index(clock.date, positions); } catch (e) { warning = `No se pudo comparar con el S&P 500: ${e.message}`; }
      if (this.config.plan === 'ai') {
        try {
          const history = await this.#history(clock.date);
          journal = await this.#journal(history, clock.date);
          plan = await this.#followPlan(history, clock, account, positions);
        } catch (e) { warning ??= `No se pudo comparar con el plan de reglas: ${e.message}`; }
      }
      const series = snaps.map((s) => ({
        date: s.date,
        app: s.equity,
        cetes: baseline.equity * (1 + (this.cetesRate / 100) * ((new Date(s.date) - new Date(baseline.date)) / DAY / 360)),
        sp500: index(s.date) && baseline.equity * index(s.date),
        ...(plan && { plan: s.date < plan.start ? s.equity : plan.days[s.date] ?? null }),
      }));
      return {
        mode: this.mode, paused: this.paused, warning, cetesRate: this.cetesRate,
        market: { open: clock.open, nextOpen: clock.nextOpen },
        equity: account.equity, cash: account.cash, baseline, drop, brakeAt: -this.config.maxDrawdown,
        worstDrop: maxDrawdown(snaps.map((s) => s.equity)), series,
        positions: positions.map((p) => ({ ...p, name: NAMES[p.symbol] ?? p.symbol, kind: p.symbol === this.config.safe ? 'safe' : p.symbol in this.config.core ? 'etf' : 'stock' })).sort((a, b) => b.value - a.value),
        proposals: store.proposals(user, ['pending']),
        sending: store.proposals(user, ['sending']).length,
        events: store.events(user), journal, score: score(store.get(user, 'bets', [])), planSince: plan?.start ?? null,
      };
    });
  }
}
