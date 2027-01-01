// Puntos para la gráfica del día y de la semana: [hora, tu dinero, precio de SPY].
const WEEK = 7 * 864e5;

/** Junta el valor de la cuenta con el último precio de SPY conocido en ese momento. */
export function path({ equity, spy, from, base = null, last = null, price = null }) {
  const at = (t) => spy.findLast((b) => b.t + 300_000 <= t)?.close; // un bloque de 5 minutos se conoce cuando termina
  const points = equity.filter((p) => p.value > 0 && p.t > from).map((p) => [p.t, p.value, at(p.t)]);
  const before = equity.findLast((p) => p.value > 0 && p.t <= from)?.value ?? base;
  const first = before && [from, before, price ?? at(from) ?? spy.find((b) => b.t <= from && b.t + 300_000 > from)?.close];
  return [...(first ? [first] : []), ...points, ...(last && last[0] > (points.at(-1)?.[0] ?? from) ? [last] : [])].filter((p) => p[2] > 0);
}

/** `start`: hora y precio de SPY en la primera compra; antes de eso no hay nada que comparar. */
export async function charts({ broker, start, price, equity, now }) {
  const [day, week, bars] = await Promise.all([
    broker.equityHistory('1D', '5Min'), broker.equityHistory('1W', '15Min'),
    broker.fiveMinuteBars(['SPY'], new Date(now - 2 * WEEK).toISOString().slice(0, 19) + 'Z'),
  ]);
  const since = (from) => (from > start.at ? { from } : { from: start.at, price: start.price });
  const spy = bars.SPY, last = [now, equity, price], open = day.points[0]?.t ?? now;
  return {
    // El día se mide desde el cierre anterior, o desde la primera compra si fue ese mismo día.
    day: path({ equity: day.points, spy, ...since(open - 60_000), base: day.base, last }),
    week: path({ equity: week.points, spy, ...since(now - WEEK), last }),
  };
}
