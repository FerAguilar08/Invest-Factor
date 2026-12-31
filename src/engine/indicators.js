// Todas miran solo closes[0..end-1]: nunca pueden ver el futuro.
export function sma(closes, days, end = closes.length) {
  if (end < days) return null;
  let sum = 0;
  for (let i = end - days; i < end; i++) sum += closes[i];
  return sum / days;
}

// Rendimiento de los últimos 12 meses sin contar el más reciente.
export function momentum(closes, end = closes.length) {
  if (end < 253) return null;
  return closes[end - 22] / closes[end - 253] - 1;
}

export function volatility(closes, days = 60, end = closes.length) {
  if (end < days + 1) return null;
  let sum = 0, sq = 0;
  for (let i = end - days; i < end; i++) {
    const r = Math.log(closes[i] / closes[i - 1]);
    sum += r; sq += r * r;
  }
  return Math.sqrt(Math.max(0, (sq - (sum * sum) / days) / (days - 1)) * 252);
}

export function maxDrawdown(values) {
  let peak = -Infinity, worst = 0;
  for (const v of values) {
    peak = Math.max(peak, v);
    worst = Math.min(worst, v / peak - 1);
  }
  return worst;
}

// Cómo le ha ido en un mes malo (1 de cada 20) y en su peor caída.
export function riskStats(closes) {
  const months = [];
  for (let i = 21; i < closes.length; i++) months.push(closes[i] / closes[i - 21] - 1);
  if (!months.length) return null;
  months.sort((a, b) => a - b);
  return { badMonth: Math.min(0, months[Math.floor(months.length * 0.05)]), worstDrop: maxDrawdown(closes) };
}
