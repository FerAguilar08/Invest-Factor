// El resumen de la semana. Los números los pone el código; la IA solo escribe qué pasó y por qué.
const DAY = 864e5;
export function weekOf({ series, baseline, decisions, today, at, text }) {
  const last = series.at(-1);
  if (!last) return null;
  const d = new Date(`${today}T12:00:00Z`), monday = new Date(d - ((d.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
  const before = series.findLast((r) => r.date < monday), start = before?.app ?? baseline.equity, market = before ? before.sp500 : baseline.equity;
  const mine = decisions.filter((j) => new Date(j.at).toISOString().slice(0, 10) >= monday), count = (f) => mine.filter(f).length;
  return {
    at, from: before ? monday : series[0].date, to: last.date, text: String(text).replace(/\s+/g, ' ').trim().slice(0, 500),
    gain: last.app - start, pct: last.app / start - 1, sp500: last.sp500 && market ? last.sp500 / market - 1 : null,
    done: count((j) => j.status === 'done' && j.action !== 'hold'), stopped: count((j) => j.status === 'blocked'),
  };
}
