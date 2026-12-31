// Sugerencias rápidas: "sube y ya sacas". Corre igual en el servidor (en vivo) y en el navegador (repetición).
// Un paso (`i`) es un día en la repetición y un bloque de 5 minutos en vivo.
//
// La regla más importante: la probabilidad que se enseña se mide solo con jugadas que ya habían terminado
// en ese momento. Nunca se usa lo que pasó después.
// `trail`: deja subir y vende cuando baja esa parte desde su punto más alto.
// El 5% y los 60 días se eligieron con 1995-2009 y se comprobaron aparte con 2010-2022.
export const DAILY = { cost: 0.001, trail: 0.05, stop: 0.08, maxSteps: 60, slots: 5, minCases: 200, short: 5, long: 200, sameDay: false };
// Estos números del día todavía no se han comprobado con precios reales.
export const INTRADAY = { cost: 0.001, trail: 0.0075, stop: 0.01, maxSteps: 78, slots: 5, minCases: 200, short: 12, long: 390, sameDay: true };

export const SETUPS = [
  { id: 'oferta', name: 'Viene subiendo y se abarató', why: 'viene subiendo desde hace tiempo y acaba de bajar más de lo normal' },
  { id: 'rebote', name: 'Cayó mucho de golpe', why: 'cayó mucho más de lo normal y puede rebotar' },
  { id: 'impulso', name: 'Va subiendo con fuerza', why: 'viene subiendo desde hace tiempo y acaba de acelerar' },
  { id: 'lider', name: 'Es la más fuerte', why: 'es la que más ha subido de todas y sigue arriba de su promedio' },
];

/** Calcula los indicadores poco a poco, para no repetir trabajo en cada paso. */
export function indicators(series, c) {
  const n = series.length, avg = new Float64Array(n).fill(NaN), z = new Float64Array(n).fill(NaN);
  let sum = 0, sq = 0;
  const change = (i) => (i > 0 ? Math.log(series[i] / series[i - 1]) : 0);
  for (let i = 0; i < n; i++) {
    sum += series[i];
    sq += change(i) ** 2;
    if (i >= c.long) { sum -= series[i - c.long]; sq -= change(i - c.long) ** 2; }
    if (i < c.long) continue;
    avg[i] = sum / c.long;
    const usual = Math.sqrt((Math.max(sq, 0) / c.long) * c.short);
    // Cuántas veces más grande que lo normal fue el último movimiento.
    if (usual > 0) z[i] = Math.log(series[i] / series[i - c.short]) / usual;
  }
  return { avg, z };
}

/** ¿Qué señales da cada empresa en el paso i? Devuelve pares [señal, empresa]. */
export function signals(prices, ind, i, c) {
  const found = [];
  let leader = -1, top = 0;
  for (let k = 0; k < prices.length; k++) {
    const p = prices[k][i], { avg, z } = ind[k];
    if (!(avg[i] > 0) || Number.isNaN(z[i])) continue;
    const up = p > avg[i];
    if (up && z[i] < -1.5) found.push([0, k]);
    if (z[i] < -2.5) found.push([1, k]);
    if (up && z[i] > 1.5) found.push([2, k]);
    const strength = p / prices[k][i - c.long] - 1;
    if (up && strength > top) { top = strength; leader = k; }
  }
  if (leader >= 0) found.push([3, leader]);
  return found;
}

/**
 * ¿Ya hay que salir? Devuelve el motivo o null. `steps` es cuánto lleva dentro y `top` lo más alto que llegó a ganar.
 * Con `trail` no hay meta: deja correr la ganancia y vende cuando baja esa parte desde su punto más alto.
 */
export function exitReason(gain, steps, lastOfDay, c, top = gain) {
  if (gain <= -c.stop) return 'freno';
  if (c.trail) {
    if ((1 + gain) / (1 + Math.max(top, 0)) - 1 <= -c.trail) return gain > 0 ? 'bajando' : 'freno';
  } else if (gain >= c.target) return 'meta';
  if (steps >= c.maxSteps || (c.sameDay && lastOfDay)) return 'tiempo';
  return null;
}
export const netGain = (from, to, cost) => (to / from) * (1 - cost) ** 2 - 1;

/** Marcador de cada señal, hecho solo con jugadas terminadas. */
export function createRecord() {
  return { open: [], stats: [...SETUPS, 'base'].map(() => ({ n: 0, wins: 0, sum: 0, won: 0, recent: [], recentSum: 0 })) };
}
const RECENT = 200;
function add(s, gain) {
  s.n++; s.sum += gain;
  if (gain > 0) { s.wins++; s.won += gain; }
  s.recent.push(gain); s.recentSum += gain;
  if (s.recent.length > RECENT) s.recentSum -= s.recent.shift();
}

/** Cierra las jugadas de estudio que ya terminaron y abre las nuevas. */
export function study(record, prices, i, found, lastOfDay, c) {
  record.open = record.open.filter((o) => {
    const gain = prices[o.k][i] / o.price - 1;
    o.top = Math.max(o.top, gain);
    if (!exitReason(gain, i - o.i, lastOfDay, c, o.top)) return true;
    add(record.stats[o.s], netGain(o.price, prices[o.k][i], c.cost));
    return false;
  });
  if (c.sameDay && lastOfDay) return;
  const start = (s, k) => {
    // Una empresa no cuenta dos veces la misma señal mientras sigue abierta: inflaría los casos.
    if (prices[k][i] > 0 && !record.open.some((o) => o.s === s && o.k === k)) record.open.push({ s, k, i, price: prices[k][i], top: 0 });
  };
  for (const [s, k] of found) start(s, k);
  start(SETUPS.length, i % prices.length); // "base": entrar al tanteo
}

export function summary(record, s) {
  const x = record.stats[s];
  if (!x.n) return null;
  const sorted = [...x.recent].sort((a, b) => a - b);
  return { cases: x.n, chance: x.wins / x.n, expected: x.sum / x.n, whenWins: x.wins ? x.won / x.wins : 0, whenLoses: x.n > x.wins ? (x.sum - x.won) / (x.n - x.wins) : 0, recent: x.recentSum / x.recent.length, bad: sorted[Math.floor(sorted.length * 0.1)] };
}

/** Solo recomienda si la señal gana después de costos, también últimamente, y mejor que al tanteo. */
export function recommend(record, found, c) {
  const base = summary(record, SETUPS.length);
  const ideas = [];
  for (const [s, k] of found) {
    const m = summary(record, s);
    if (!m || !base || m.cases < c.minCases || base.cases < c.minCases) continue;
    if (m.expected <= 0 || m.recent <= 0 || m.expected <= base.expected) continue;
    const same = ideas.find((x) => x.k === k);
    // Se enseña el estimado más prudente de los dos: el de siempre o el reciente.
    const idea = { s, k, ...m, expected: Math.min(m.expected, m.recent), base: base.chance };
    if (!same) ideas.push(idea);
    else if (idea.expected > same.expected) Object.assign(same, idea);
  }
  return ideas.sort((a, b) => b.expected - a.expected);
}

/** Cartera de mentiras. `key` identifica a la empresa; `t` es el momento de la compra. */
export function createWallet(initial = 100) {
  return { initial, cash: initial, open: [], value: initial, n: 0, wins: 0, sum: 0, promised: 0, closed: [] };
}
export function stake(w, c) {
  return Math.floor(Math.min(w.value / c.slots, w.cash) * 100) / 100;
}
export function enter(w, idea, price, t, c) {
  const money = stake(w, c);
  if (w.open.length >= c.slots || money < 1 || !(price > 0) || w.open.some((o) => o.key === idea.key)) return false;
  w.cash -= money;
  w.open.push({ key: idea.key, setup: SETUPS[idea.s].id, price, last: price, top: 0, t, money, promised: idea.expected });
  return true;
}
export function close(w, o, price, t, reason, c) {
  const gain = netGain(o.price, price, c.cost);
  w.cash += o.money * (1 + gain);
  w.open = w.open.filter((x) => x !== o);
  w.n++; w.sum += gain; w.promised += o.promised;
  if (gain > 0) w.wins++;
  w.closed.unshift({ key: o.key, t, from: o.t, gain, money: o.money * gain, reason });
  w.closed.length = Math.min(w.closed.length, 30);
}
/** Actualiza precios y vende lo que ya llegó a su meta, su freno o su tiempo. */
export function settle(w, t, priceOf, stepsOf, lastOfDay, c) {
  for (const o of [...w.open]) {
    o.last = priceOf(o.key) ?? o.last;
    const gain = o.last / o.price - 1;
    o.top = Math.max(o.top ?? 0, gain);
    const reason = exitReason(gain, stepsOf(o), lastOfDay, c, o.top);
    if (reason) close(w, o, o.last, t, reason, c);
  }
  w.value = w.cash + w.open.reduce((a, o) => a + (o.money * o.last) / o.price, 0);
}
