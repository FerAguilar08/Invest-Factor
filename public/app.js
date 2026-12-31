const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const usd = (x) => x.toLocaleString('es-MX', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' });
const pct = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`;
const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
const SERIES = [['app', 'Tu dinero'], ['sp500', 'S&P 500'], ['cetes', 'Cetes']];
let data = null, working = false;

async function api(path, body) {
  const res = await fetch(path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: 'La app no respondió bien.' }));
  if (!res.ok) throw Object.assign(new Error(json.error), json);
  return json;
}
function show(id) { for (const x of ['login', 'setup', 'app']) $(x).hidden = x !== id; }
function say(text) { $('message').hidden = !text; $('message').textContent = text ?? ''; }

async function load() {
  try {
    data = await api('/api/status');
    show('app'); render();
    return true;
  } catch (e) {
    if (e.error === 'login') { show('login'); say(null); }
    else if (e.error === 'setup') { show('setup'); $('setup-detail').textContent = e.detail; }
    else say(e instanceof TypeError ? 'No hay conexión con la app. ¿Sigue prendida?' : e.message);
    return false;
  }
}
async function act(path, body = {}) {
  if (working) return;
  working = true; toggle(); say(null);
  let error = null;
  try { await api(path, body); } catch (e) { error = e.message; }
  working = false;
  await load(); toggle();
  if (error) say(error);
}
// "Apagar" nunca se bloquea, aunque haya otra cosa corriendo.
const toggle = () => document.querySelectorAll('#app button').forEach((b) => { b.disabled = working; });

function render() {
  const d = data, change = d.equity - d.baseline.equity;
  $('badge').textContent = d.demo ? 'DEMO: precios inventados' : 'Dinero simulado';
  $('badge').classList.toggle('demo', d.demo);
  $('stop').hidden = d.mode === 'off';
  $('equity').textContent = usd(d.equity);
  $('change').textContent = `${change >= 0 ? '▲' : '▼'} ${usd(Math.abs(change))} (${pct(change / d.baseline.equity)}) desde el ${day(d.baseline.date)}`;
  $('change').className = change >= 0 ? 'up' : 'down';
  $('market').textContent = (d.market.open ? 'La bolsa está abierta.' : `La bolsa está cerrada. Abre el ${new Date(d.market.nextOpen).toLocaleString('es-MX', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.`) + (d.sending ? ' Hay una orden en camino.' : '');
  $('brake').hidden = !d.paused;
  $('brake-at').textContent = `${Math.round(-d.brakeAt * 100)}%`;
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === d.mode));
  $('analyze').hidden = d.mode === 'off';
  $('no-proposals').hidden = d.proposals.length > 0;
  $('no-proposals').textContent = d.mode === 'off' ? 'La app está apagada. Elige un modo para empezar.' : d.mode === 'auto' ? 'En automático no te pregunta. Abajo ves todo lo que hizo.' : 'Nada por ahora. Te aviso aquí cuando encuentre algo.';
  $('proposals').replaceChildren(...d.proposals.map(card));
  $('positions').replaceChildren(...d.positions.map((p) => el('li', {},
    el('span', {}, p.name, el('small', { textContent: { safe: 'Base tranquila', etf: 'ETF', stock: 'Acción' }[p.kind] })),
    el('span', { className: 'num' }, usd(p.value), el('small', { textContent: `${p.gain >= 0 ? '+' : '−'}${usd(Math.abs(p.gain))}` })))),
  el('li', {}, el('span', { textContent: 'Efectivo' }), el('span', { className: 'num', textContent: usd(d.cash) })));
  $('events').replaceChildren(...d.events.slice(0, 12).map((e) => el('li', {}, el('span', { textContent: e.text }),
    el('span', { className: 'num muted', textContent: new Date(e.at).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) }))));
  comparison();
}

function card(p) {
  const list = (title, items) => items.length ? [el('h4', { textContent: title }), el('ul', {}, ...items)] : [];
  const li = (t) => el('li', { textContent: t });
  const news = p.card.news.map((n) => el('li', {}, n.url ? el('a', { href: n.url, target: '_blank', rel: 'noopener noreferrer', textContent: n.title }) : n.title));
  return el('article', { className: 'panel card' },
    el('h3', { textContent: `${p.side === 'buy' ? 'Comprar' : 'Vender'} ${usd(p.amount)} de ${p.card.name}` }),
    ...list('Por qué sí', p.card.why.map(li)), ...list('Qué puede salir mal', p.card.risks.map(li)),
    ...(p.card.loss ? [el('h4', { textContent: 'Cuánto podrías perder' }), el('p', { textContent: p.card.loss })] : []),
    ...list('Noticias recientes (en inglés; no influyen en la decisión)', news),
    el('div', { className: 'actions' },
      el('button', { textContent: 'No, gracias', onclick: () => act('/api/reject', { id: p.id }) }),
      el('button', { className: 'primary', textContent: 'Sí jalo', onclick: () => act('/api/approve', { id: p.id }) })));
}

function comparison() {
  const s = data.series, last = s.at(-1), base = data.baseline.equity;
  const names = SERIES.filter(([k]) => s.every((x) => x[k] != null));
  $('legend').replaceChildren(...names.map(([k, n]) => el('li', {}, el('i', { className: `k-${k}` }), `${n}: ${usd(last[k])} (${pct(last[k] / base - 1)})`)));
  const beats = names.filter(([k]) => k !== 'app').map(([k]) => `${last.app >= last[k] ? (k === 'cetes' ? 'le va ganando a Cetes' : 'le va ganando al S&P 500') : `va perdiendo contra ${k === 'cetes' ? 'Cetes' : 'el S&P 500'}`}`);
  $('verdict').textContent = s.length < 2 ? 'La comparación empieza mañana, cuando haya dos días de datos.' : `Hasta hoy, la app ${beats.join(' y ')}.${s.length < 250 ? ' Es muy poco tiempo para sacar conclusiones.' : ''}`;
  $('chart-note').textContent = `${data.warning ? data.warning + ' ' : ''}Cetes: ${data.cetesRate}% anual antes de impuestos, sin contar el cambio peso-dólar. Peor caída de tu dinero: ${pct(data.worstDrop)}.`;
  $('table').replaceChildren(el('tr', {}, el('th', { textContent: 'Día' }), ...names.map(([, n]) => el('th', { textContent: n }))),
    ...s.toReversed().map((r) => el('tr', {}, el('td', { textContent: day(r.date) }), ...names.map(([k]) => el('td', { textContent: usd(r[k]) })))));
  chart(s, names);
}

function chart(rows, names) {
  const box = $('chart');
  if (rows.length < 2) return box.replaceChildren();
  const NS = 'http://www.w3.org/2000/svg', W = box.clientWidth || 600, H = 220, L = 52, R = 8, T = 10, B = 24;
  const mk = (tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text) n.textContent = text; return n; };
  const all = rows.flatMap((r) => names.map(([k]) => r[k])), lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo) * 0.08 || 1;
  const x = (i) => L + (i / (rows.length - 1)) * (W - L - R), y = (v) => T + (1 - (v - lo + pad) / (hi - lo + 2 * pad)) * (H - T - B);
  const svg = mk('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Tu dinero comparado con el S&P 500 y Cetes' });
  for (let g = 0; g < 4; g++) {
    const v = lo + ((hi - lo) * g) / 3;
    svg.append(mk('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }), mk('text', { class: 'axis', x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, `$${v.toFixed(hi - lo < 4 ? 1 : 0)}`));
  }
  svg.append(mk('text', { class: 'axis', x: L, y: H - 6 }, day(rows[0].date)), mk('text', { class: 'axis', x: W - R, y: H - 6, 'text-anchor': 'end' }, day(rows.at(-1).date)));
  for (const [k] of names.toReversed()) svg.append(mk('path', { class: `l l-${k}`, d: rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r[k]).toFixed(1)}`).join('') }));
  const cross = mk('line', { class: 'cross', y1: T, y2: H - B, visibility: 'hidden' }); svg.append(cross);
  const tip = el('div', { className: 'tip', hidden: true });
  svg.addEventListener('pointermove', (e) => {
    const px = e.clientX - svg.getBoundingClientRect().left;
    const i = Math.max(0, Math.min(rows.length - 1, Math.round(((px - L) / (W - L - R)) * (rows.length - 1))));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    tip.replaceChildren(day(rows[i].date), ...names.map(([k, n]) => el('div', {}, el('i', { className: `k-${k}` }), el('b', { textContent: usd(rows[i][k]) }), ` ${n}`)));
    tip.hidden = false;
    const left = x(i) > W / 2 ? x(i) - tip.offsetWidth - 10 : x(i) + 10;
    tip.style.left = `${left}px`;
  });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
  box.replaceChildren(svg, tip);
}

document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.mode === data.mode) return;
  if (b.dataset.mode === 'auto' && !confirm('En automático la app compra y vende sola, sin preguntarte. Puedes apagarla cuando quieras. ¿Activar?')) return;
  act('/api/mode', { mode: b.dataset.mode });
}));
$('analyze').addEventListener('click', () => act('/api/analyze'));
$('resume').addEventListener('click', () => confirm('La app volverá a comprar y el freno contará desde lo que tienes hoy. ¿Reanudar?') && act('/api/resume'));
$('stop').addEventListener('click', async () => {
  try { await api('/api/stop', {}); say(null); await load(); } catch (e) { await load(); say(`Se apagó, pero no pude cancelar las órdenes en camino: ${e.message}`); }
});
$('login').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await api('/api/login', { password: e.target.password.value }); e.target.reset(); say(null); load(); } catch (err) { say(err.message); }
});
addEventListener('resize', () => data && !$('app').hidden && comparison());
load();
setInterval(() => { if (!working && !document.hidden && !$('app').hidden) load(); }, 60_000);
