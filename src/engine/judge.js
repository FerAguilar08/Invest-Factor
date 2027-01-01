// La IA decide; esto pone los límites. Recibe cuánto quiere tener de cada cosa y devuelve órdenes que los respetan.
import { createHash } from 'node:crypto';
import { maxWeight, symbolsOf } from './config.js';

const text = (x, max) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Qué tan segura está de ganarle al S&P 500 (al vender: de que lo vendido le pierda) y en cuántos días. */
const forecast = (d) => (typeof d.chance === 'number' && d.chance >= 0.5 && d.chance <= 0.95 && Number.isInteger(d.days) && d.days >= 5 && d.days <= 365 ? { chance: d.chance, days: d.days } : null);

/** Solo pasa lo que tiene sentido y trae su razón. `weight` es la parte de toda la cuenta (0 a 1); sin él, se aguanta. */
export function readDecisions(raw, config) {
  const good = [], bad = [], seen = new Set(), known = new Set(symbolsOf(config));
  for (const d of Array.isArray(raw) ? raw : []) {
    const symbol = text(d?.symbol, 10), reason = text(d?.reason, 400), weight = d?.weight ?? null;
    const no = !known.has(symbol) ? 'no está en la lista' : seen.has(symbol) ? 'viene dos veces' : !reason ? 'no trae razón'
      : weight !== null && !(typeof weight === 'number' && weight >= 0 && weight <= 1) ? 'la cantidad no es válida'
      : weight !== null && symbol !== 'SPY' && !forecast(d) ? 'no trae pronóstico (chance de 0.5 a 0.95 y days de 5 a 365)' : null;
    if (no) { bad.push(`${symbol || '?'}: ${no}.`); continue; }
    seen.add(symbol);
    const max = maxWeight(config, symbol);
    if (weight > max) bad.push(`${symbol}: pidió ${Math.round(weight * 100)}% y el máximo es ${max * 100}%.`);
    good.push({ ...forecast(d), symbol, weight: weight === null ? null : Math.min(weight, max), reason, expect: text(d.expect, 300), wrongIf: text(d.wrongIf, 300), ...(text(d.newFact, 300) && { newFact: text(d.newFact, 300) }) });
  }
  return { good, bad };
}

const dustOf = (c, equity) => Math.max(c.minOrder, equity * 0.005);
/** La clave de un grupo de decisiones. Si cambia una letra, lo que dijo el crítico ya no vale. */
export const ticket = (raw) => createHash('sha256').update(JSON.stringify(raw ?? null)).digest('hex').slice(0, 12);

/**
 * El crítico revisa cada compra o venta antes de hacerla. Solo puede frenarla o achicarla: el resultado
 * siempre queda entre lo que ya se tiene y lo que la IA pidió. Sin su revisión, no se opera.
 * `blocked`: lo que frenó antes [{ symbol, side, at }]; para volver a pedirlo hace falta un hecho nuevo.
 */
export function withCritic({ decisions, critic, id, positions, cash, config: c, blocked = [] }) {
  const equity = cash + Object.values(positions).reduce((a, b) => a + b, 0), passed = [], stopped = [], notes = [];
  const reviews = critic?.id === id && Array.isArray(critic.reviews) ? critic.reviews : [];
  for (const d of decisions) {
    const now = (positions[d.symbol] ?? 0) / equity, diff = d.weight === null ? 0 : d.weight - now;
    if (!(d.weight === 0 && now > 0) && Math.abs(diff) * equity < dustOf(c, equity)) { passed.push(d); continue; }
    const side = diff > 0 ? 'buy' : 'sell';
    if (!d.newFact && blocked.some((b) => b.symbol === d.symbol && b.side === side)) { notes.push(`${d.symbol}: el crítico ya la frenó y no hay un hecho nuevo.`); continue; }
    const mine = reviews.filter((r) => r?.symbol === d.symbol), argument = text(mine[0]?.argument, 400);
    if (mine.length !== 1 || !argument || !['yes', 'less', 'no'].includes(mine[0].verdict)) { notes.push(`${d.symbol}: no se hizo porque el crítico no la revisó.`); continue; }
    const { verdict, weight } = mine[0], inside = Number.isFinite(weight) && weight >= Math.min(now, d.weight) && weight <= Math.max(now, d.weight);
    if (verdict === 'no' || (verdict === 'less' && !inside)) { stopped.push({ ...d, side, critic: argument }); notes.push(`${d.symbol}: la frenó el crítico.`); continue; }
    passed.push({ ...d, weight: verdict === 'less' ? weight : d.weight, critic: argument });
  }
  return { passed, stopped, notes };
}

/** Ventas primero. Nunca gasta más de lo que hay ni compra con el freno puesto. */
export function toOrders({ decisions, positions, cash, config: c, paused = false }) {
  const equity = cash + Object.values(positions).reduce((a, b) => a + b, 0), dust = dustOf(c, equity);
  const sells = [], buys = [], skipped = [];
  for (const d of decisions) {
    const now = positions[d.symbol] ?? 0, diff = d.weight === null ? 0 : d.weight * equity - now;
    if (d.weight === 0 && now > 0) sells.push({ symbol: d.symbol, side: 'sell', amount: now, all: true });
    else if (Math.abs(diff) < dust) continue;
    else if (diff < 0) sells.push({ symbol: d.symbol, side: 'sell', amount: -diff, all: false });
    else if (paused) skipped.push(`${d.symbol}: no se compra porque el freno está activo.`);
    else buys.push({ symbol: d.symbol, side: 'buy', amount: diff, all: false });
  }
  let available = cash + sells.reduce((a, o) => a + o.amount, 0) - equity * c.cashCushion;
  const orders = [...sells];
  for (const o of buys) {
    const amount = Math.min(o.amount, available);
    if (amount < dust) { skipped.push(`${o.symbol}: no alcanzó el efectivo.`); continue; }
    available -= amount;
    orders.push({ ...o, amount });
  }
  return { orders, skipped, equity };
}
