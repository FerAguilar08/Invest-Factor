// Cuánto ahorrar al mes para una meta. Prueba muchos futuros posibles y toma uno malo, uno normal y uno bueno.
// No es una promesa: 7% al año de ganancia típica y sacudidas de 16%, parecidas a las de la bolsa de EE.UU.
const YEAR = Math.log(1.07), SHAKE = .16, PATHS = 1000;

function random(seed) { // siempre los mismos futuros, para que el resultado no brinque
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const at = (sorted, q) => sorted[Math.round(q * (sorted.length - 1))];

/** `monthly`: lo que habría que poner cada mes en cada caso. `fan`: cómo iría creciendo si pones lo del caso normal. */
export function plan({ have, target, years }) {
  const n = Math.round(years * 12), rnd = random(7), paths = [];
  for (let k = 0; k < PATHS; k++) {
    const grow = [];
    for (let m = 0; m < n; m++) grow.push(Math.exp(YEAR / 12 + (SHAKE / Math.sqrt(12)) * Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd())));
    paths.push(grow);
  }
  // Al final: lo que ya tenías × su crecimiento + cada mes × el suyo. Se despeja el mes.
  const need = paths.map((g) => { let one = 1, each = 0; for (const x of g) { one *= x; each = (each + 1) * x; } return Math.max(0, (target - have * one) / each); }).sort((a, b) => a - b);
  const monthly = { bad: at(need, .9), normal: at(need, .5), good: at(need, .1) };
  const now = paths.map(() => have), step = Math.max(1, Math.round(n / 48)), fan = [{ m: 0, bad: have, normal: have, good: have }];
  for (let m = 0; m < n; m++) {
    for (let k = 0; k < PATHS; k++) now[k] = (now[k] + monthly.normal) * paths[k][m];
    if ((m + 1) % step === 0 || m === n - 1) { const s = now.toSorted((a, b) => a - b); fan.push({ m: m + 1, bad: at(s, .1), normal: at(s, .5), good: at(s, .9) }); }
  }
  return { monthly, fan };
}
