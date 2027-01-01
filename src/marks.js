// Una "marca" es un precio guardado contra el último cierre: { date, ratio }. Sirve para medir cambios después
// sin que los muevan los dividendos ni los splits, que Alpaca descuenta de los cierres pasados.
const close = (bars, date) => bars?.findLast((b) => b.date <= date)?.close;

export function markOf(bars, price) {
  const ref = bars?.at(-1);
  return ref && price > 0 ? { date: ref.date, ratio: price / ref.close } : null;
}
/** Cuántas veces creció entre dos marcas (1 = igual), o null si faltan precios. */
export function growth(bars, from, to) {
  return from && to ? (close(bars, to.date) * to.ratio) / (close(bars, from.date) * from.ratio) || null : null;
}
/** Todas las series con el mismo calendario. Un día faltante repite el último precio. */
export function align(history, calendar) {
  return Object.fromEntries(Object.entries(history).map(([s, bars]) => {
    const byDate = new Map(bars.map((b) => [b.date, b.close]));
    let price;
    return [s, calendar.map((d) => (price = byDate.get(d) ?? price ?? NaN))];
  }));
}
