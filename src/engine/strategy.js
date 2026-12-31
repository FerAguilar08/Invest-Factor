import { sma, momentum, volatility } from './indicators.js';

/**
 * El cerebro. Lo usan igual la app y la prueba histórica.
 * closes: { SYM: number[] }, positions: { SYM: dólares }, end: cuántos días puede ver.
 * Devuelve targets (peso ideal), signals (los números detrás) y orders.
 */
export function decide({ closes, positions, cash, config: c, paused = false, end = null }) {
  const held = (s) => (positions[s] ?? 0) > 0;
  const signals = {};
  const analyze = (s) => {
    const series = closes[s] ?? [];
    const e = end ?? series.length;
    const avg = sma(series, c.trendDays, e);
    if (avg == null || !(series[e - 1] > 0)) return null;
    const vsAverage = series[e - 1] / avg - 1;
    // Para entrar pide estar 1% arriba del promedio; para salir, 1% abajo.
    const up = held(s) ? vsAverage > -c.trendBuffer : vsAverage > c.trendBuffer;
    return (signals[s] = { vsAverage, up, momentum: momentum(series, e), volatility: volatility(series, 60, e) });
  };

  const targets = {};
  for (const [s, w] of Object.entries(c.core)) {
    const sig = analyze(s);
    if (!sig) throw new Error(`No hay suficientes precios de ${s}`);
    targets[s] = sig.up ? w : 0;
  }

  const ranked = c.stocks
    .filter((s) => {
      const sig = analyze(s);
      return sig && sig.up && sig.momentum > 0 && sig.volatility > 0 && sig.volatility < c.maxVolatility;
    })
    .sort((a, b) => signals[b].momentum / signals[b].volatility - signals[a].momentum / signals[a].volatility);
  ranked.forEach((s, i) => { signals[s].rank = i + 1; });
  // Conserva lo que ya tiene mientras siga entre las mejores, para no operar de más.
  const keep = ranked.slice(0, c.stockSlots * 3).filter(held).slice(0, c.stockSlots);
  const picks = [...keep, ...ranked.filter((s) => !keep.includes(s))].slice(0, c.stockSlots);
  for (const s of c.stocks) targets[s] = picks.includes(s) ? c.stockWeight : 0;

  const risky = Object.values(targets).reduce((a, b) => a + b, 0);
  targets[c.safe] = Math.max(0, 1 - risky - c.cashCushion);

  const equity = cash + Object.values(positions).reduce((a, b) => a + b, 0);
  const sells = [], buys = [];
  for (const [symbol, weight] of Object.entries(targets)) {
    const now = positions[symbol] ?? 0;
    const goal = weight * equity;
    const diff = goal - now;
    if (goal === 0) {
      if (now > 0) sells.push({ symbol, side: 'sell', amount: now, all: true });
      continue;
    }
    if (Math.abs(diff) < c.minOrder || (now > 0 && Math.abs(diff) < goal * c.driftBand)) continue;
    if (diff < 0) sells.push({ symbol, side: 'sell', amount: -diff, all: false });
    else if (!paused) buys.push({ symbol, side: 'buy', amount: diff, all: false });
  }

  // La base tranquila se usa como cartera: si falta efectivo para comprar, se vende un poco.
  let available = cash + sells.reduce((a, o) => a + o.amount, 0) - equity * c.cashCushion;
  const needed = buys.reduce((a, o) => a + o.amount, 0);
  const safeNow = positions[c.safe] ?? 0;
  if (needed - available >= c.minOrder && safeNow > 0 && !sells.some((o) => o.symbol === c.safe) && !buys.some((o) => o.symbol === c.safe)) {
    const extra = Math.min(needed - available, safeNow);
    sells.push({ symbol: c.safe, side: 'sell', amount: extra, all: extra === safeNow, funding: true });
    available += extra;
  }
  const orders = [...sells];
  for (const o of buys.sort((a, b) => (a.symbol === c.safe) - (b.symbol === c.safe))) {
    const amount = Math.min(o.amount, available);
    if (amount < c.minOrder) continue;
    available -= amount;
    orders.push({ ...o, amount });
  }
  return { targets, signals, orders, equity };
}
