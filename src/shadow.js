// El rival de la IA: qué habría pasado si el plan de reglas (strong.js) hubiera seguido con la misma cuenta.
// No manda órdenes. Compra y vende al precio del momento, sin costos, igual que la cuenta paper.
import { decideStrong } from './engine/strong.js';
import { STRONG, symbolsOf } from './engine/config.js';
import { align, growth } from './marks.js';

export const shadowValue = (s) => s.cash + Object.values(s.held).reduce((a, h) => a + h.value, 0);

export function startShadow({ cash, positions, marks, today }) {
  return { start: today, cash, held: Object.fromEntries(positions.map((p) => [p.symbol, { value: p.value, mark: marks[p.symbol] }])), ran: null, days: {} };
}

export function stepShadow(old, { history, marks, today, open }) {
  const s = structuredClone(old);
  for (const [symbol, h] of Object.entries(s.held)) {
    const g = growth(history[symbol], h.mark, marks[symbol]);
    if (!g) throw new Error(`no hay precio de ${symbol}.`);
    Object.assign(h, { value: h.value * g, mark: marks[symbol] });
  }
  if (open && s.ran !== today) {
    const dates = history.SPY.map((b) => b.date), mine = new Set(symbolsOf(STRONG));
    const { orders } = decideStrong({
      closes: align(Object.fromEntries(Object.entries(history).filter(([k]) => mine.has(k))), dates), dates, today, config: STRONG,
      positions: Object.fromEntries(Object.entries(s.held).map(([k, h]) => [k, h.value])), cash: s.cash,
    });
    for (const o of orders) {
      const h = (s.held[o.symbol] ??= { value: 0, mark: marks[o.symbol] }), sign = o.side === 'buy' ? 1 : -1;
      h.value += sign * o.amount; s.cash -= sign * o.amount;
      if (o.all || h.value < 0.01) delete s.held[o.symbol];
    }
    s.ran = today;
  }
  s.days[today] = shadowValue(s);
  return s;
}
