import { STRATEGIES, parseCsv, replay } from './fast.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const usd = (x) => `$${x.toLocaleString('es-MX', { minimumFractionDigits: x < 1000 ? 2 : 0, maximumFractionDigits: x < 1000 ? 2 : 0 })}`;
const pct = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}%`;
const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
const moment = (t) => new Date(t).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const COMPANY = {
  AAPL: 'Apple', AMD: 'AMD', BAC: 'Bank of America', BBY: 'Best Buy', CVX: 'Chevron', GE: 'General Electric', HD: 'Home Depot',
  JNJ: 'Johnson & Johnson', JPM: 'JPMorgan', KO: 'Coca-Cola', LLY: 'Eli Lilly', MRK: 'Merck', MSFT: 'Microsoft', PEP: 'PepsiCo',
  PFE: 'Pfizer', PG: 'Procter & Gamble', RRC: 'Range Resources', UNH: 'UnitedHealth', WMT: 'Walmart', XOM: 'ExxonMobil',
};
const STAY = STRATEGIES.findIndex((s) => s.id === 'quieto');

let history = null, past = null, live = null;
let view = 'past', selected = 0, at = 0, playing = false, lastFrame = 0;

/** La misma forma para el pasado y para en vivo, cortada en el momento `at`. */
function scene() {
  if (view === 'live') {
    const n = live.times.length;
    return {
      total: Math.max(n, 2), shown: n, label: (i) => moment(live.times[i]), unit: 'live',
      name: (k) => live.symbols[k],
      racers: live.racers.map((r) => ({ values: r.values.length ? r.values : [100], held: r.held, paid: r.paid, hops: r.hops, moves: r.moves, when: (m) => moment(m.t) })),
    };
  }
  const i = Math.floor(at);
  return {
    total: past.dates.length, shown: i + 1, label: (k) => day(past.dates[k]), unit: 'past',
    name: (k) => COMPANY[past.symbols[k]] ?? past.symbols[k],
    racers: past.racers.map((r) => ({ values: r.values, held: r.held[i], paid: r.paid[i], hops: r.hops[i], moves: r.moves.slice(0, r.hops[i]), when: (m) => day(past.dates[m.t]) })),
  };
}

function rule(s, unit) {
  if (s.id === 'volado') return `Cambia al azar ${unit === 'live' ? 'cada 5 minutos' : 'cada día'}. Es la moneda contra la que se miden las demás.`;
  if (s.id === 'quieto') return 'Compra todas las empresas por partes iguales el primer día y no vuelve a tocar nada.';
  const time = unit === 'live' ? `${s.ticks * 5} minutos` : s.ticks === 1 ? 'el último día' : `${s.ticks} días`;
  return `Siempre está en la empresa que más ${s.dir} en ${time}.${s.dir === 'cayó' ? ' Le apuesta al rebote.' : ' Le apuesta a que siga.'}`;
}

function render() {
  const sc = scene(), last = sc.shown - 1;
  const value = (r) => r.values[Math.max(0, Math.min(last, r.values.length - 1))];
  const me = sc.racers[selected], s = STRATEGIES[selected];
  $('who').textContent = s.name;
  $('money').textContent = usd(value(me));
  $('holding').textContent = selected === STAY ? 'Tiene un poco de todas' : me.held == null ? 'Todavía no compra' : `Ahora está en ${sc.name(me.held)}`;
  $('when').textContent = last >= 0 ? sc.label(last) : '';
  $('key-name').textContent = s.name;
  $('key-name').parentNode.hidden = selected === STAY;

  const order = sc.racers.map((r, k) => ({ k, v: value(r) })).sort((a, b) => b.v - a.v), top = order[0].v;
  // Se reusan los botones para no perder el foco mientras avanza.
  const rows = $('board').children.length ? [...$('board').children] : STRATEGIES.map(() => {
    const b = el('button', {}, el('span', { className: 'place' }), el('span'), el('b'), el('span', { className: 'bar' }));
    b.addEventListener('click', () => { selected = Number(b.dataset.k); render(); });
    return el('li', {}, b);
  });
  if (!$('board').children.length) $('board').append(...rows);
  order.forEach(({ k, v }, i) => {
    const b = rows[i].firstChild;
    b.dataset.k = k;
    b.className = k === STAY ? 'stay' : '';
    b.setAttribute('aria-pressed', k === selected);
    b.children[0].textContent = i + 1; b.children[1].textContent = STRATEGIES[k].name; b.children[2].textContent = usd(v);
    b.children[3].style.width = `${Math.max(0.5, (v / top) * 100)}%`;
  });

  $('moves-title').textContent = `Qué hace ${s.name}`;
  $('rule').textContent = rule(s, sc.unit);
  const closed = me.moves.filter((m) => m.gain != null), won = closed.filter((m) => m.gain > 0).length;
  $('stats').replaceChildren(...[
    ['Brincos', me.hops.toLocaleString('es-MX')],
    ['Pagado en costos', usd(me.paid)],
    [sc.unit === 'live' ? 'Aciertos recientes' : 'Brincos ganadores', closed.length ? `${Math.round((won / closed.length) * 100)}%` : '–'],
  ].map(([t, v]) => el('div', {}, el('dt', { textContent: t }), el('dd', { textContent: v }))));
  $('moves').replaceChildren(...me.moves.slice(-6).reverse().map((m) => el('li', {},
    el('span', {}, m.from == null ? `Entró a ${sc.name(m.to)}` : `De ${sc.name(m.from)} a ${sc.name(m.to)}`, el('small', { textContent: me.when(m) })),
    el('span', { textContent: m.gain == null ? '' : pct(m.gain) }))));
  draw(sc);
}

function draw(sc) {
  const NS = 'http://www.w3.org/2000/svg', box = $('chart');
  const mk = (tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text) n.textContent = text; return n; };
  const svg = box.firstChild ?? box.appendChild(mk('svg', { role: 'img', 'aria-label': 'Dinero de cada estrategia a lo largo del tiempo' }));
  const W = svg.clientWidth || 600, H = svg.clientHeight || 280, L = 58, R = 6, T = 10, B = 8;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const every = Math.max(1, Math.ceil(sc.shown / 400)), idx = [];
  for (let i = 0; i < sc.shown; i += every) idx.push(i);
  if (sc.shown && idx.at(-1) !== sc.shown - 1) idx.push(sc.shown - 1);
  let hi = 101, lo = view === 'live' ? 99 : 0;
  for (const r of sc.racers) for (const i of idx) { hi = Math.max(hi, r.values[i]); lo = Math.min(lo, r.values[i]); }
  if (view !== 'live') hi = Math.max(hi * 1.05, 150);
  const x = (i) => L + (i / (sc.total - 1)) * (W - L - R), y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const raw = (hi - lo) / 4, mag = 10 ** Math.floor(Math.log10(raw)), gap = [1, 2, 5, 10].find((m) => m * mag >= raw) * mag;
  const parts = [];
  for (let v = Math.ceil(lo / gap) * gap; v <= hi; v += gap) {
    parts.push(mk('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }), mk('text', { class: 'axis', x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, `$${v.toLocaleString('es-MX', { maximumFractionDigits: gap < 1 ? 1 : 0 })}`));
  }
  const rank = (k) => (k === selected ? 2 : k === STAY ? 1 : 0);
  for (const k of [...STRATEGIES.keys()].sort((a, b) => rank(a) - rank(b))) {
    parts.push(mk('path', { class: k === selected && k !== STAY ? 'sel' : k === STAY ? 'stay' : '', d: idx.map((i, j) => `${j ? 'L' : 'M'}${x(i).toFixed(1)},${y(sc.racers[k].values[i]).toFixed(1)}`).join('') }));
  }
  svg.replaceChildren(...parts);
}

function setPlaying(on) {
  playing = on;
  const done = at >= past.dates.length - 1;
  $('play').textContent = on ? 'Pausa' : done ? 'Repetir' : 'Correr';
  if (on) { lastFrame = performance.now(); requestAnimationFrame(frame); }
}
function frame(now) {
  if (!playing || view !== 'past') return;
  at = Math.min(past.dates.length - 1, at + (Math.max(0, Math.min(now - lastFrame, 250)) / 1000) * Number($('speed').value));
  lastFrame = now;
  $('seek').value = Math.floor(at);
  render();
  if (at >= past.dates.length - 1) setPlaying(false); else requestAnimationFrame(frame);
}
function load(year, position = 0) {
  past = replay(history, year);
  at = Math.min(position, past.dates.length - 1);
  $('seek').max = past.dates.length - 1;
  $('seek').value = at;
}

$('play').addEventListener('click', () => {
  if (!playing && at >= past.dates.length - 1) at = 0;
  setPlaying(!playing);
});
$('seek').addEventListener('input', (e) => { at = Number(e.target.value); setPlaying(false); render(); });
$('year').addEventListener('change', (e) => { load(e.target.value); setPlaying(true); render(); });
new ResizeObserver(() => { if (!$('race').hidden) draw(scene()); }).observe($('chart'));

// En vivo: solo existe dentro de la app, no en la página suelta.
async function api(path, post) {
  const res = await fetch(path, post && { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const body = await res.json();
  if (!res.ok) throw Object.assign(new Error(body.error), { status: res.status });
  return body;
}
function say(text) { $('message').hidden = !text; $('message').textContent = text ?? ''; }
async function refreshLive() {
  live = await api('/api/fast');
  const s = live.state;
  if (s === 'off') Object.assign(live, { times: [], symbols: [], racers: STRATEGIES.map(() => ({ values: [], held: null, paid: 0, hops: 0, moves: [] })) });
  $('live-toggle').textContent = { off: 'Empezar', on: 'Pausar', paused: 'Continuar' }[s];
  $('live-reset').hidden = s === 'off';
  $('live-note').textContent = s === 'off' ? 'Usa los precios de hoy cada 5 minutos. La app tiene que quedarse prendida.'
    : s === 'paused' ? 'En pausa. Al continuar se pone al corriente con los precios que se perdió.'
      : live.times.length ? `Último precio: ${moment(live.last + 300000)}. Solo se mueve con la bolsa abierta.` : 'Lista. Empieza con el siguiente bloque de 5 minutos con la bolsa abierta.';
}
async function show(next) {
  try { if (next === 'live') await refreshLive(); } catch (e) { return say(e.message); }
  if (view === 'past' && past) setPlaying(false);
  view = next;
  say(null);
  $('tab-past').setAttribute('aria-pressed', view === 'past');
  $('tab-live').setAttribute('aria-pressed', view === 'live');
  $('controls').hidden = view !== 'past';
  $('live-controls').hidden = view !== 'live';
  $('survivors').hidden = view !== 'past';
  $('race').hidden = view === 'past' && !past;
  if (!$('race').hidden) render();
}
let armed = false;
async function liveAction(path) {
  $('live-toggle').disabled = true;
  let error = null;
  try { await api(path, true); } catch (e) { error = e.message; }
  try { await refreshLive(); render(); } catch (e) { error ??= e.message; }
  $('live-toggle').disabled = false;
  say(error);
}
$('tab-past').addEventListener('click', () => show('past'));
$('tab-live').addEventListener('click', () => show('live'));
$('live-toggle').addEventListener('click', () => liveAction(live.state === 'on' ? '/api/fast/pause' : '/api/fast/start'));
$('live-reset').addEventListener('click', () => {
  // Se pide dos veces porque borra lo que se lleva corrido.
  if (!armed) { armed = true; $('live-reset').textContent = '¿Borrar todo? Pica otra vez'; setTimeout(() => { armed = false; $('live-reset').textContent = 'Empezar de cero'; }, 4000); return; }
  armed = false; $('live-reset').textContent = 'Empezar de cero';
  liveAction('/api/fast/reset');
});
setInterval(() => { if (view === 'live' && !document.hidden) refreshLive().then(render).catch((e) => say(e.message)); }, 30_000);

async function boot(saved = {}) {
  try {
    const res = await fetch('history.csv');
    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      if (e.error === 'login') { location.href = '/cartera.html'; return; }
      throw new Error(e.error ?? 'No se pudieron cargar los precios.');
    }
    history = parseCsv(await res.text());
  } catch (e) { say(e.message); }
  if (history) {
    const years = [...new Set(history.dates.map((d) => d.slice(0, 4)))].slice(1, -1);
    $('year').append(...years.map((y) => el('option', { value: y, textContent: y })));
    $('year').value = years.includes(saved.year) ? saved.year : '2010';
    selected = saved.selected ?? 0;
    load($('year').value, saved.at ?? 0);
    say(null);
    $('race').hidden = false;
    render();
    if (saved.at == null && !matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(true);
  }
  self.claude?.hot?.snapshot?.(() => ({ year: $('year').value, selected, at }));
  if (self.claude) return;
  try { await refreshLive(); $('home').hidden = false; $('tabs').hidden = false; } catch (e) { $('home').hidden = e.status !== 503; }
}
if (self.claude?.hot?.ready) self.claude.hot.ready(boot); else boot(self.claude?.hot?.data);
