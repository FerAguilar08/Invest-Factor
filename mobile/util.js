// Lo que comparten las dos páginas.
export const $ = (id) => document.getElementById(id);
export const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
export const mk = (tag, attrs, ...kids) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) n.setAttribute(k, attrs[k]); n.append(...kids); return n; };
const cash = (x, digits) => `${x < 0 ? '-' : ''}$${Math.abs(x).toLocaleString('es-MX', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export const pesos = (x) => cash(x, 0);
// La cuenta vive en dólares de práctica. Si la persona pone su cantidad, todo se ve en esa proporción.
let times = 1;
export const setTimes = (x) => { times = x; };
export const usd = (x, cents = false) => { const v = x * times; return cash(v, cents || (times !== 1 && Math.abs(v) < 100) ? 2 : 0); };
/** Pasa a la vista elegida las cantidades de la cuenta que vienen dentro de un texto. */
export const inText = (t) => t.replace(/\$(\d[\d,]*(?:\.\d+)?)/g, (_, x) => usd(Number(x.replace(/,/g, ''))));
export const clock = (t) => new Date(t).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\./g, '').replace(/(\d)\s+([ap])\s*m/i, '$1 $2m');
