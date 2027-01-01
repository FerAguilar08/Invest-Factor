// Una revisión para la página del cel. La página guarda lo que la persona elige ("choices") y muestra "state".
// "memory" es lo que la app necesita recordar entre una revisión y otra, porque aquí no se queda prendida.
import { Service, UserError } from './service.js';
import { Store } from './store.js';

const DAY = 864e5;
const slim = (p) => ({ symbol: p.symbol, side: p.side, amount: p.amount, name: p.card.name, why: p.card.why, risks: p.card.risks, loss: p.card.loss ?? null });

/** Qué haría si la bolsa estuviera abierta. No manda órdenes ni guarda nada. */
export async function preview(broker, { avoid = {}, ...options } = {}) {
  // Solo se copian las consultas: comprar, vender y cancelar ni siquiera existen aquí.
  const dry = { clock: async () => ({ ...(await broker.clock()), open: true }) };
  for (const m of ['account', 'positions', 'openOrders', 'findOrder', 'dailyBars', 'price', 'news']) dry[m] = (...x) => broker[m](...x);
  const service = new Service({ ...options, broker: dry, store: new Store() });
  service.store.set(service.user, 'avoid', avoid);
  await service.setMode('manual');
  await service.runCycle();
  return service.status();
}

/** Las revisiones son a las 9:47, 12:47 y 15:47 de Nueva York. */
export function nextReview(market, now) {
  if (market.open) {
    const [h, m] = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now).split(':').map(Number);
    const next = [587, 767, 947].find((x) => x > h * 60 + m + 5);
    if (next) return now + (next - h * 60 - m) * 60_000;
  }
  return new Date(market.nextOpen).getTime() + 17 * 60_000;
}

/** Noticias de lo que ya se tiene y de las primeras de la lista, para que la IA las lea. */
export async function headlines(broker, options = {}) {
  const plan = await preview(broker, options);
  const symbols = new Set([...plan.positions, ...plan.proposals].map((p) => p.symbol).filter((s) => s !== 'SPY'));
  const out = {};
  for (const s of symbols) out[s] = (await broker.news(s)).map((n) => `${n.date} ${n.title}`);
  return out;
}

export async function review({ broker, choices = null, memory = null, ai = null, ...options }) {
  const store = new Store(), service = new Service({ ...options, broker, store }), user = service.user;
  if (memory) store.restore(user, memory);
  const now = service.now(), notes = [];
  const attempt = async (fn) => { try { return await fn(); } catch (e) { if (!(e instanceof UserError)) throw e; notes.push(e.message); return null; } };

  if (ai) {
    service.applyAi(ai);
    store.set(user, 'ai', { at: now, summary: String(ai.summary ?? '').slice(0, 120) });
  }

  const mode = ['auto', 'manual', 'off'].includes(choices?.mode) ? choices.mode : service.mode;
  if (mode === 'off') { if (service.mode !== 'off') await service.stop(); } else await service.setMode(mode);
  if (choices?.resumeAt > store.get(user, 'resumeAt', 0)) {
    await service.resume();
    store.set(user, 'resumeAt', choices.resumeAt);
  }

  const since = store.get(user, 'answersAt', 0);
  const answers = Object.entries(choices?.answers ?? {}).filter(([, a]) => a?.at > since);
  const seen = Math.max(since, ...answers.map(([, a]) => a.at));
  if (mode === 'manual' && answers.length) {
    const find = (key) => store.proposals(user, ['pending']).find((p) => `${p.side}:${p.symbol}` === key);
    for (const [key, a] of answers) { const p = !a.yes && find(key); if (p) service.reject(p.id); }
    // Los precios ya cambiaron: se calcula otra vez y solo se hace lo que la persona aceptó, sin pasar de lo que vio.
    const ran = await attempt(() => service.runCycle({ force: true }));
    if (ran) {
      const yes = answers.filter(([, a]) => a.yes).sort(([a], [b]) => (a < b ? 1 : -1)); // "sell" antes que "buy"
      for (const [key, a] of yes) {
        const p = find(key);
        if (now - a.at > 5 * DAY || !p || !(p.amount <= a.amount * 1.1)) notes.push(`${key.split(':')[1]}: cambió desde que dijiste que sí, así que no se hizo.`);
        else await attempt(() => service.approve(p.id));
      }
      store.set(user, 'answersAt', seen);
    }
  } else {
    if (mode !== 'off') await attempt(() => service.runCycle());
    store.set(user, 'answersAt', seen);
  }

  const s = await service.status();
  const next = s.mode !== 'off' && !s.paused && !s.market.open && !s.proposals.length ? (await preview(broker, { ...options, avoid: service.avoid })).proposals : [];
  const state = {
    checkedAt: now, nextReview: nextReview(s.market, now), notes,
    ai: store.get(user, 'ai'), avoid: Object.entries(service.avoid).map(([symbol, a]) => ({ symbol, ...a })),
    answersAt: store.get(user, 'answersAt', 0), resumeAt: store.get(user, 'resumeAt', 0),
    mode: s.mode, paused: s.paused, brakeAt: s.brakeAt, equity: s.equity, cash: s.cash, baseline: s.baseline, worstDrop: s.worstDrop, warning: s.warning,
    series: s.series.slice(-500), sending: s.sending, events: s.events.slice(0, 15),
    positions: s.positions.map(({ symbol, name, kind, value, gain }) => ({ symbol, name, kind, value, gain })),
    proposals: s.proposals.map(slim), preview: next.map(slim),
  };
  return { state, memory: store.dump(user) };
}
