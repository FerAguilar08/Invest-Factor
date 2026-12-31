// Modo rápido: varias estrategias compiten brincando entre empresas con dinero de mentiras.
// Este archivo corre igual en el servidor (en vivo) y en el navegador (repetición del pasado).
export const COST = 0.001; // 0.1% por cada compra y por cada venta
export const LOOKBACK = 20;

const best = (sign, ticks) => (hist, n) => {
  const now = hist.at(-1);
  const then = hist.at(-1 - ticks);
  let pick = null;
  let top = -Infinity;
  for (let k = 0; k < n; k++) {
    if (!(now[k] > 0 && then?.[k] > 0)) continue;
    const score = sign * (now[k] / then[k] - 1);
    if (score > top) {
      top = score;
      pick = k;
    }
  }
  return pick;
};

// `ticks` son días en la repetición y bloques de 5 minutos en vivo.
export const STRATEGIES = [
  { id: 'cohete', name: 'Cohete', dir: 'subió', ticks: 1, pick: best(1, 1) },
  { id: 'racha', name: 'Racha', dir: 'subió', ticks: 5, pick: best(1, 5) },
  { id: 'ola', name: 'Ola', dir: 'subió', ticks: 20, pick: best(1, 20) },
  { id: 'rebote', name: 'Rebote', dir: 'cayó', ticks: 1, pick: best(-1, 1) },
  { id: 'resorte', name: 'Resorte', dir: 'cayó', ticks: 5, pick: best(-1, 5) },
  { id: 'volado', name: 'Volado' }, // cambia al azar: muestra si las demás tienen algo más que suerte
  { id: 'quieto', name: 'Sin brincar' }, // compra todas parejo y no vuelve a mover nada
];

export function createRace(symbols, { initial = 100, cost = COST } = {}) {
  return {
    symbols,
    initial,
    cost,
    hist: [],
    ticks: 0,
    seed: 12345,
    racers: STRATEGIES.map((s) => ({ id: s.id, cash: initial, held: null, qty: 0, paid: 0, value: initial, hops: 0, moves: [] })),
  };
}

/** Agrega precios a la memoria sin competir todavía. */
export function warm(race, prices) {
  race.hist.push(prices);
  if (race.hist.length > LOOKBACK + 1) race.hist.shift();
}

function stayPut(race, r, prices) {
  if (!r.basket) {
    const each = r.cash / prices.filter((p) => p > 0).length;
    r.basket = prices.map((p) => (p > 0 ? (each * (1 - race.cost)) / p : 0));
    r.paid = r.cash * race.cost;
    r.cash = 0;
  }
  const value = r.basket.reduce((sum, qty, k) => sum + (qty ? qty * prices[k] : 0), 0);
  r.value = value;
}

/** Avanza un paso: actualiza el valor de cada quien y luego decide si brinca. */
export function step(race, t, prices, keepMoves = Infinity) {
  warm(race, prices);
  race.ticks++;
  const n = race.symbols.length;
  race.racers.forEach((r, i) => {
    const s = STRATEGIES[i];
    if (s.id === 'quieto') return stayPut(race, r, prices);
    if (r.held != null) {
      const value = r.qty * prices[r.held];
      r.value = value;
    }
    let pick;
    if (s.id === 'volado') {
      race.seed = (race.seed * 48271) % 2147483647;
      pick = race.seed % n;
      if (!(prices[pick] > 0)) pick = r.held;
    } else {
      pick = s.pick(race.hist, n);
    }
    if (pick == null || pick === r.held) return;

    const move = { t, from: r.held, to: pick, gain: null };
    if (r.held != null) {
      const fee = r.value * race.cost;
      r.cash = r.value - fee;
      r.paid += fee;
      move.gain = r.cash / r.entry - 1;
    }
    const fee = r.cash * race.cost;
    r.entry = r.cash;
    r.paid += fee;
    r.held = pick;
    r.qty = (r.cash - fee) / prices[pick];
    r.value = r.cash - fee;
    r.cash = 0;
    r.hops++;
    r.moves.push(move);
    if (r.moves.length > keepMoves) r.moves.shift();
  });
}

/** Si hubo un split, el precio cambia de escala; se ajusta para que nadie gane ni pierda por eso. */
export function rescale(race, k, ratio) {
  for (const p of race.hist) if (p[k]) p[k] *= ratio;
  for (const r of race.racers) {
    if (r.held === k) r.qty /= ratio;
    if (r.basket?.[k]) r.basket[k] /= ratio;
  }
}

export function parseCsv(text) {
  const [head, ...rows] = text.trim().split(/\r?\n/).map((l) => l.split(','));
  return { symbols: head.slice(1), dates: rows.map((r) => r[0]), prices: rows.map((r) => r.slice(1).map(Number)) };
}

/** Corre toda la carrera desde el primer día de `year`. Cada paso solo conoce lo que ya pasó. */
export function replay({ symbols, dates, prices }, year, options) {
  const start = Math.max(LOOKBACK, dates.findIndex((d) => d >= String(year)));
  const race = createRace(symbols, options);
  for (let i = start - LOOKBACK; i < start; i++) warm(race, prices[i]);
  const track = race.racers.map(() => ({ values: [], held: [], paid: [], hops: [] }));
  for (let i = start; i < dates.length; i++) {
    step(race, i - start, prices[i]);
    race.racers.forEach((r, k) => {
      track[k].values.push(r.value);
      track[k].held.push(r.held);
      track[k].paid.push(r.paid);
      track[k].hops.push(r.hops);
    });
  }
  return { dates: dates.slice(start), symbols, racers: race.racers.map((r, k) => ({ id: r.id, moves: r.moves, ...track[k] })) };
}
