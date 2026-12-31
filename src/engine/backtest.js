import { decide } from './strategy.js';
import { maxDrawdown } from './indicators.js';

/**
 * Decide con el cierre del día i y ejecuta al cierre del día i+1.
 * El freno se modela suponiendo que la persona reanuda tras `resumeDays` días de bolsa.
 */
export function backtest({ dates, closes, config, start = 253, initial = 100, slippage = 0.0005, resumeDays = 21 }) {
  let cash = initial, positions = {}, peak = initial, pausedAt = null, pending = [];
  let trades = 0, pauses = 0;
  const curve = [];
  for (let i = start; i < dates.length; i++) {
    for (const s of Object.keys(positions)) positions[s] *= closes[s][i] / closes[s][i - 1];
    for (const o of pending) {
      const now = positions[o.symbol] ?? 0;
      const amount = o.side === 'sell' ? (o.all ? now : Math.min(o.amount, now)) : Math.min(o.amount, cash / (1 + slippage));
      if (amount <= 0) continue;
      trades++;
      if (o.side === 'sell') {
        cash += amount * (1 - slippage);
        if (now - amount < 1e-9) delete positions[o.symbol]; else positions[o.symbol] = now - amount;
      } else {
        cash -= amount * (1 + slippage);
        positions[o.symbol] = now + amount;
      }
    }
    const equity = cash + Object.values(positions).reduce((a, b) => a + b, 0);
    curve.push(equity);
    if (pausedAt != null && i - pausedAt >= resumeDays) { pausedAt = null; peak = equity; }
    peak = Math.max(peak, equity);
    if (pausedAt == null && equity / peak - 1 <= -config.maxDrawdown) { pausedAt = i; pauses++; }
    pending = decide({ closes, positions, cash, config, paused: pausedAt != null, end: i + 1 }).orders;
  }
  return { ...summarize(dates.slice(start), curve), trades, pauses, curve, dates: dates.slice(start) };
}

export function summarize(dates, curve) {
  const years = (new Date(dates.at(-1)) - new Date(dates[0])) / (365.25 * 864e5);
  const byYear = new Map();
  dates.forEach((d, i) => byYear.set(d.slice(0, 4), curve[i]));
  let prev = curve[0], worstYear = { year: null, value: Infinity }, negative = 0;
  for (const [year, v] of byYear) {
    const value = v / prev - 1;
    if (value < 0) negative++;
    if (value < worstYear.value) worstYear = { year, value };
    prev = v;
  }
  return { years, final: curve.at(-1), annual: (curve.at(-1) / curve[0]) ** (1 / years) - 1, worstDrop: maxDrawdown(curve), worstYear, negativeYears: negative, totalYears: byYear.size };
}
