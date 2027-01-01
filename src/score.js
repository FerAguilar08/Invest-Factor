// La calificación de la IA. Cada idea es una apuesta contra el S&P 500 con seguridad y plazo escritos antes.
// Al vencer se califica una sola vez con los precios de ese día; después ya no cambia.
import { growth } from './marks.js';

const DAY = 864e5, KEEP = 400;
export const ENOUGH = 30;
const dateOf = (t) => new Date(t).toISOString().slice(0, 10);

/** Apunta las decisiones nuevas y califica las vencidas. `journal` ya trae cómo terminó cada orden. */
export function stepBets(bets, { journal, history, today }) {
  const out = bets.map((b) => ({ ...b }));
  for (const j of journal) {
    // 50% es "no apuesto, solo bajo el riesgo"; el S&P 500 no puede ganarse a sí mismo.
    if (j.bet || !(j.chance > 0.5) || !j.days || j.symbol === 'SPY' || !j.mark || !j.spy || !['done', 'blocked'].includes(j.status)) continue;
    j.bet = true;
    const up = j.action !== 'sell', blocked = j.status === 'blocked';
    // Repetir la misma idea cada hora no la convierte en varias.
    if (out.some((b) => b.symbol === j.symbol && b.up === up && b.blocked === blocked && !b.result)) continue;
    out.push({ at: j.at, symbol: j.symbol, up, blocked, chance: j.chance, due: dateOf(j.at + j.days * DAY), mark: j.mark, spy: j.spy });
  }
  for (const b of out) {
    if (b.result || b.due >= today) continue;
    const end = { date: b.due, ratio: 1 }, own = growth(history[b.symbol], b.mark, end), market = growth(history.SPY, b.spy, end);
    if (!own || !market) continue;
    const edge = (own - market) * (b.up ? 1 : -1);
    b.result = { edge, hit: edge > 0 };
  }
  return out.slice(-KEEP);
}

/** Entre qué y qué puede estar su puntería real, con 95% de confianza (Wilson). */
export function range(hits, n) {
  const z = 1.96, p = hits / n, k = 1 + (z * z) / n, mid = (p + (z * z) / (2 * n)) / k, half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / k;
  return [mid - half, mid + half];
}
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

export function score(bets) {
  const done = bets.filter((b) => b.result && !b.blocked), stopped = bets.filter((b) => b.result && b.blocked), open = bets.filter((b) => !b.result && !b.blocked);
  const n = done.length, hits = done.filter((b) => b.result.hit).length, edge = mean(done.map((b) => b.result.edge)), [low, high] = n ? range(hits, n) : [0, 1];
  return {
    n, hits, enough: ENOUGH, open: open.length, next: open.map((b) => b.due).sort()[0] ?? null,
    believed: mean(done.map((b) => b.chance)), edge,
    verdict: n < ENOUGH ? 'early' : low > 0.5 && edge > 0 ? 'good' : high < 0.5 && edge < 0 ? 'bad' : 'luck',
    critic: { n: stopped.length, right: stopped.filter((b) => !b.result.hit).length },
    last: done.slice().sort((a, b) => b.due.localeCompare(a.due)).slice(0, 5).map(({ symbol, up, due, result }) => ({ symbol, up, due, ...result })),
  };
}
