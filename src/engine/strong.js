// Plan principal: la mitad en el S&P 500 y la otra mitad en las 5 empresas con más fuerza del último año.
// La lista se decide con los precios del último día del mes anterior y no cambia hasta el mes siguiente.

/** Último día (exclusivo) del mes anterior a `today`, sin pasar de `end`. */
function monthStart(dates, today, end) {
  const month = today.slice(0, 7);
  let i = end;
  while (i > 0 && dates[i - 1].slice(0, 7) >= month) i--;
  return i;
}

/** Fuerza: cuánto subió en un año, sin contar el último mes. */
export function ranking({ closes, dates, today, end = dates.length, stocks }) {
  const e = monthStart(dates, today, end);
  if (e < 253) return [];
  return stocks
    .map((symbol) => ({ symbol, strength: closes[symbol] ? closes[symbol][e - 22] / closes[symbol][e - 253] - 1 : NaN }))
    .filter((x) => Number.isFinite(x.strength))
    .sort((a, b) => b.strength - a.strength);
}

/** Devuelve lo mismo que `decide` de strategy.js, para que la app y las pruebas lo usen igual. */
export function decideStrong({ closes, dates, today, positions, cash, config: c, paused = false, end = null, avoid = {} }) {
  const e = end ?? dates.length;
  const ranked = ranking({ closes, dates, today, end: e, stocks: c.stocks });
  const equity = cash + Object.values(positions).reduce((a, b) => a + b, 0);
  if (ranked.length < c.stockSlots) throw new Error('No hay suficientes precios para escoger empresas.');
  const signals = {};
  ranked.forEach((x, i) => { signals[x.symbol] = { momentum: x.strength, rank: i + 1, ...(avoid[x.symbol] && { avoid: avoid[x.symbol].reason }) }; });
  const targets = { ...c.core };
  // Lo que la IA apartó por una noticia grave no entra: toma su lugar la siguiente más fuerte.
  const picks = new Set(ranked.filter((x) => !avoid[x.symbol]).slice(0, c.stockSlots).map((x) => x.symbol));
  for (const s of c.stocks) targets[s] = picks.has(s) ? c.stockWeight : 0;

  const sells = [], buys = [];
  for (const [symbol, weight] of Object.entries(targets)) {
    const now = positions[symbol] ?? 0, goal = weight * (1 - c.cashCushion) * equity, diff = goal - now;
    if (weight === 0) {
      if (now > 0) sells.push({ symbol, side: 'sell', amount: now, all: true });
    } else if (Math.abs(diff) >= c.minOrder && (now === 0 || Math.abs(diff) >= goal * c.driftBand)) {
      if (diff < 0) sells.push({ symbol, side: 'sell', amount: -diff, all: false });
      else if (!paused) buys.push({ symbol, side: 'buy', amount: diff, all: false });
    }
  }
  // Si no alcanza el efectivo, sale de lo que más se pasó de su parte.
  const cushion = equity * c.cashCushion * 0.5;
  let available = cash + sells.reduce((a, o) => a + o.amount, 0) - cushion;
  let missing = buys.reduce((a, o) => a + o.amount, 0) - available;
  const extra = Object.keys(positions)
    .filter((s) => targets[s] > 0 && !sells.some((o) => o.symbol === s))
    .map((s) => ({ s, over: positions[s] - targets[s] * equity }))
    .sort((a, b) => b.over - a.over);
  for (const { s, over } of extra) {
    if (missing < c.minOrder || over < c.minOrder) break;
    const amount = Math.min(over, missing);
    sells.push({ symbol: s, side: 'sell', amount, all: false, funding: true });
    available += amount;
    missing -= amount;
  }
  const orders = [...sells];
  for (const o of buys) {
    const amount = Math.min(o.amount, available);
    if (amount < c.minOrder) continue;
    available -= amount;
    orders.push({ ...o, amount });
  }
  return { targets, signals, orders, equity };
}
