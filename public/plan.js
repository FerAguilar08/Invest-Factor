import { parseCsv } from './fast.js';
import { backtest } from './backtest.js';
import { STRONG, NAMES } from './config.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const usd = (x) => `$${x.toLocaleString('es-MX', { minimumFractionDigits: x < 1000 ? 2 : 0, maximumFractionDigits: x < 1000 ? 2 : 0 })}`;
const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
const name = (s) => ({ ...NAMES, AMD: 'AMD', BBY: 'Best Buy', GE: 'General Electric', RRC: 'Range Resources' })[s] ?? s;

let data = null, sim = null, index = [], drops = [], at = 0, playing = false, lastFrame = 0;

function load(year, position = 0) {
  const start = data.dates.findIndex((d) => d >= year);
  sim = backtest({ ...data, start, slippage: 0.001, trace: true });
  index = sim.dates.map((_, i) => (data.closes.SPY[start + i] / data.closes.SPY[start]) * 100);
  let peak = 0, worst = 0;
  drops = sim.curve.map((v) => { peak = Math.max(peak, v); worst = Math.min(worst, v / peak - 1); return worst; });
  at = Math.min(position, sim.dates.length - 1);
  $('seek').max = sim.dates.length - 1;
  $('seek').value = at;
}

function render() {
  const i = Math.floor(at), v = sim.curve[i], diff = v - index[i];
  $('money').textContent = usd(v);
  $('holding').textContent = i === 0 ? 'Listo para empezar' : `${usd(Math.abs(diff))} ${diff >= 0 ? 'más' : 'menos'} que con puro S&P 500`;
  $('when').textContent = day(sim.dates[i]);
  $('index-now').textContent = usd(index[i]);
  const { cash, ...held } = sim.held[i];
  const rows = Object.entries(held).sort((a, b) => b[1] - a[1]);
  if (cash >= 0.01) rows.push(['', cash]);
  $('held').replaceChildren(...rows.map(([s, m]) => {
    const bar = el('span');
    bar.style.width = `${Math.max(0.5, (m / v) * 100)}%`;
    return el('li', { className: s === 'SPY' ? 'index' : '' }, el('span', { textContent: s ? name(s) : 'Efectivo' }), el('b', { textContent: usd(m) }), bar);
  }));
  // Solo entradas y salidas completas: los ajustes chiquitos no dicen nada.
  const moves = sim.moves.filter((m) => m.i <= i && (m.all || m.first)).slice(-6).reverse();
  $('moves').replaceChildren(...moves.map((m) => el('li', {}, el('span', {}, `${m.all ? 'Salió de' : 'Entró a'} ${name(m.symbol)}`, el('small', { textContent: day(sim.dates[m.i]) })), el('span', { textContent: usd(m.amount) }))));
  $('worst').textContent = drops[i] > -0.005 ? 'Todavía no ha tenido una caída importante.' : `Hasta aquí llegó a caer ${Math.round(-drops[i] * 100)}% desde su punto más alto.`;
  draw(i);
}

function draw(i) {
  const NS = 'http://www.w3.org/2000/svg', box = $('chart');
  const mk = (tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text) n.textContent = text; return n; };
  const svg = box.firstChild ?? box.appendChild(mk('svg', { role: 'img', 'aria-label': 'Tu dinero con el plan comparado con el S&P 500' }));
  const W = svg.clientWidth || 600, H = svg.clientHeight || 280, L = 62, R = 6, T = 10, B = 8;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const idx = [], every = Math.max(1, Math.ceil((i + 1) / 400));
  for (let j = 0; j <= i; j += every) idx.push(j);
  if (idx.at(-1) !== i) idx.push(i);
  let hi = 150;
  for (const j of idx) hi = Math.max(hi, sim.curve[j] * 1.05, index[j] * 1.05);
  const x = (j) => L + (j / (sim.dates.length - 1)) * (W - L - R), y = (v) => T + (1 - v / hi) * (H - T - B);
  const raw = hi / 4, mag = 10 ** Math.floor(Math.log10(raw)), gap = [1, 2, 5, 10].find((m) => m * mag >= raw) * mag, parts = [];
  for (let v = 0; v <= hi; v += gap) parts.push(mk('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }), mk('text', { class: 'axis', x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, `$${v.toLocaleString('es-MX')}`));
  for (const [c, s] of [['stay', index], ['sel', sim.curve]]) parts.push(mk('path', { class: c, d: idx.map((j, k) => `${k ? 'L' : 'M'}${x(j).toFixed(1)},${y(s[j]).toFixed(1)}`).join('') }));
  svg.replaceChildren(...parts);
}

function setPlaying(on) {
  playing = on;
  $('play').textContent = on ? 'Pausa' : at >= sim.dates.length - 1 ? 'Repetir' : 'Correr';
  if (on) { lastFrame = performance.now(); requestAnimationFrame(frame); }
}
function frame(now) {
  if (!playing) return;
  at = Math.min(sim.dates.length - 1, at + (Math.max(0, Math.min(now - lastFrame, 250)) / 1000) * Number($('speed').value));
  lastFrame = now;
  $('seek').value = Math.floor(at);
  render();
  if (at >= sim.dates.length - 1) setPlaying(false); else requestAnimationFrame(frame);
}
$('play').addEventListener('click', () => { if (!playing && at >= sim.dates.length - 1) at = 0; setPlaying(!playing); });
$('seek').addEventListener('input', (e) => { at = Number(e.target.value); setPlaying(false); render(); });
$('year').addEventListener('change', (e) => { load(e.target.value); setPlaying(true); render(); });
new ResizeObserver(() => { if (sim && !$('race').hidden) draw(Math.floor(at)); }).observe($('chart'));

async function text(path) {
  const res = await fetch(path);
  if (res.ok) return res.text();
  const e = await res.json().catch(() => ({}));
  throw new Error(e.error ?? 'No se pudieron cargar los precios.');
}
async function boot(saved) {
  try {
    const [stocks, spy] = await Promise.all([text('history.csv'), text('index.csv')]);
    const h = parseCsv(stocks), px = new Map(spy.trim().split(/\r?\n/).slice(1).map((l) => l.split(',')));
    const closes = { SPY: h.dates.map((d) => Number(px.get(d))) };
    h.symbols.forEach((s, k) => { closes[s] = h.prices.map((r) => r[k]); });
    data = { dates: h.dates, closes, config: { ...STRONG, stocks: h.symbols } };
  } catch (e) {
    if (e.message === 'login') { location.href = '/cartera.html'; return; }
    $('message').textContent = e.message;
    return;
  }
  const years = [...new Set(data.dates.map((d) => d.slice(0, 4)))].slice(2);
  $('year').append(...years.map((y) => el('option', { value: y, textContent: y })));
  $('year').value = years.includes(saved?.year) ? saved.year : '2010';
  load($('year').value, saved?.at ?? 0);
  $('message').hidden = true;
  $('race').hidden = false;
  $('nav').hidden = !!self.claude || !/^(localhost|127\.|\[|.*:\d+$)/.test(location.host);
  render();
  if (saved?.at == null && !matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(true);
  self.claude?.hot?.snapshot?.(() => ({ year: $('year').value, at }));
}
if (self.claude?.hot?.ready) self.claude.hot.ready(boot); else boot(self.claude?.hot?.data);
