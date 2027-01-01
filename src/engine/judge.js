// La IA decide; esto pone los límites. Recibe cuánto quiere tener de cada cosa y devuelve órdenes que los respetan.
import { maxWeight, symbolsOf } from './config.js';

const text = (x, max) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Solo pasa lo que tiene sentido y trae su razón. `weight` es la parte de toda la cuenta (0 a 1); sin él, se aguanta. */
export function readDecisions(raw, config) {
  const good = [], bad = [], seen = new Set(), known = new Set(symbolsOf(config));
  for (const d of Array.isArray(raw) ? raw : []) {
    const symbol = text(d?.symbol, 10), reason = text(d?.reason, 400), weight = d?.weight ?? null;
    const no = !known.has(symbol) ? 'no está en la lista' : seen.has(symbol) ? 'viene dos veces' : !reason ? 'no trae razón'
      : weight !== null && !(typeof weight === 'number' && weight >= 0 && weight <= 1) ? 'la cantidad no es válida' : null;
    if (no) { bad.push(`${symbol || '?'}: ${no}.`); continue; }
    seen.add(symbol);
    const max = maxWeight(config, symbol);
    if (weight > max) bad.push(`${symbol}: pidió ${Math.round(weight * 100)}% y el máximo es ${max * 100}%.`);
    good.push({ symbol, weight: weight === null ? null : Math.min(weight, max), reason, expect: text(d.expect, 300), wrongIf: text(d.wrongIf, 300) });
  }
  return { good, bad };
}

/** Ventas primero. Nunca gasta más de lo que hay ni compra con el freno puesto. */
export function toOrders({ decisions, positions, cash, config: c, paused = false }) {
  const equity = cash + Object.values(positions).reduce((a, b) => a + b, 0), dust = Math.max(c.minOrder, equity * 0.005);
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
