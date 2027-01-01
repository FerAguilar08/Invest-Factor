// Página de rendimiento: la gráfica, contra quién compites, tus números y los movimientos.
import { $, clock, el, usd } from './util.js';

const NS = 'http://www.w3.org/2000/svg', H = 216;
const mk = (tag, attrs, ...kids) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); n.append(...kids); return n; };
const money = (x) => (Math.abs(x) < .5 ? usd(0) : `${x > 0 ? '+' : '−'}${usd(Math.abs(x))}`);
const pct = (x, d = 1) => (Math.abs(x) < .5 / 10 ** (d + 2) ? `${(0).toFixed(d)}%` : `${x > 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(d)}%`);
const day = (t, o = { day: 'numeric', month: 'short' }) => new Date(t).toLocaleDateString('es-MX', o);
const noon = (date) => Date.parse(`${date}T18:00:00Z`); // la fecha de la bolsa, sin que la zona horaria la mueva de día

const RANGES = { day: 'Día', week: 'Semana', month: 'Mes', all: 'Todo' };
const WHO = { app: 'Tú', sp500: 'S&P 500', plan: 'Plan de antes' };
let range = 'day', whole = false, drawn = '';

/** Los puntos del periodo, todos arrancando con tu mismo dinero. */
function pointsOf(state) {
  const daily = state.series.filter((r) => r.sp500 != null), cut = range === 'month' ? state.checkedAt - 31 * 864e5 : 0;
  const long = daily.filter((r) => noon(r.date) >= cut), few = range === 'day' ? state.chart?.day : state.chart?.week;
  // Con menos de 8 días, la semana ya trae toda la historia y con más detalle.
  const fine = (range === 'day' || range === 'week' || daily.length < 8) && few?.length > 1;
  const hasPlan = !fine && long.every((r) => r.plan != null);
  const rows = fine ? few.map(([t, app, sp500]) => ({ t, app, sp500 })) : long.map((r) => ({ t: noon(r.date), app: r.app, sp500: r.sp500, ...(hasPlan && { plan: r.plan }), daily: true }));
  const first = rows[0];
  return rows.map((r) => ({ ...r, sp500: (first.app * r.sp500) / first.sp500, ...(r.plan != null && { plan: (first.app * r.plan) / first.plan }) }));
}

export function renderStats({ state, info }) {
  const rows = pointsOf(state), keys = ['app', 'sp500', ...(rows[0]?.plan != null ? ['plan'] : [])];
  $('ranges').replaceChildren(...Object.entries(RANGES).map(([k, name]) => {
    const b = el('button', { textContent: name, onclick: () => { range = k; renderStats({ state, info }); } });
    b.setAttribute('aria-pressed', k === range);
    return b;
  }));

  /** Los números de arriba y de la lista, en el punto `i`. Al pasar el dedo cambian con él. */
  const read = (i, touching) => {
    const r = rows[i], first = rows[0], gain = r.app - first.app;
    $('s-label').textContent = touching ? (r.daily ? day(r.t, { weekday: 'long', day: 'numeric', month: 'long' }) : `${day(r.t)}, ${clock(r.t)}`)
      : range === 'day' ? `Tu rendimiento, ${day(rows.at(-1).t, { day: 'numeric', month: 'long' })}` : `Tu rendimiento desde el ${day(first.t, { day: 'numeric', month: 'long' })}`;
    $('s-gain').textContent = money(gain);
    $('s-gain').classList.toggle('up', gain >= .5);
    $('s-sub').textContent = `${pct(gain / first.app, 2)} · Total ${usd(r.app)}`;
    $('rivals').replaceChildren(...keys.map((k) => el('p', {},
      mk('svg', { viewBox: '0 0 24 8', 'aria-hidden': 'true' }, mk('line', { class: `l-${k}`, x1: 2, x2: 22, y1: 4, y2: 4 })),
      el('span', { textContent: WHO[k] }), el('span', { textContent: money(r[k] - first.app) }), el('b', { textContent: pct(r[k] / first.app - 1, 2) }))));
  };

  const enough = rows.length > 1;
  for (const id of ['extent', 'chart', 'ends', 'rivals']) $(id).hidden = !enough;
  if (enough) { read(rows.length - 1); draw(rows, keys, read); } else {
    $('s-label').textContent = 'Tu rendimiento'; $('s-gain').textContent = money(state.equity - state.baseline.equity); $('s-sub').textContent = `Total ${usd(state.equity)}`;
  }

  const last = state.series.filter((r) => r.sp500 != null).at(-1), against = (x, name) => (Math.abs(x) < 5 ? `igual que ${name}` : `${usd(Math.abs(x))} ${x > 0 ? 'arriba' : 'abajo'} ${name.replace(/^el /, 'del ')}`);
  $('verdict').textContent = state.warning || !last ? 'Ahorita no se pudo comparar con el S&P 500.'
    : `Desde que empezaste vas ${against(last.app - last.sp500, 'el S&P 500')}${last.plan != null ? ` y ${against(last.app - last.plan, 'el plan de antes')}`.replace(' y igual', ' e igual') : ''}.${state.series.length < 250 ? ' Todavía es muy pronto.' : ''}`;

  grade(state.score);
  tiles(state);
  parts(state, info);

  const drop = Math.min(0, state.drop ?? 0);
  $('gauge').firstElementChild.style.width = `${Math.min(100, (drop / state.brakeAt) * 100)}%`;
  $('gauge-text').textContent = state.paused ? 'El freno está puesto: no se compra nada.'
    : `Vas ${Math.abs(drop * 100).toFixed(1)}% abajo de tu punto más alto. Si llega a ${Math.round(-state.brakeAt * 100)}%, se dejan de hacer compras.`;

  const moves = state.events.filter((e) => e.kind !== 'info');
  $('events').replaceChildren(...moves.slice(0, whole ? 40 : 5).map((e) => el('li', {},
    el('span', { textContent: e.text.replace(/\$(\d+(?:\.\d+)?)/g, (_, x) => usd(Number(x))) }), el('small', { textContent: day(e.at) }))));
  if (!moves.length) $('events').append(el('li', { textContent: 'Todavía no hay movimientos.' }));
  $('all').hidden = moves.length <= 5;
  $('all').textContent = whole ? 'Ver menos' : `Ver los ${moves.length}`;
  $('all').onclick = () => { whole = !whole; renderStats({ state, info }); };
  $('checked').textContent = `Actualizado el ${day(state.checkedAt, { weekday: 'long', day: 'numeric', month: 'long' })}, ${clock(state.checkedAt)}.`;
}

function draw(rows, keys, read) {
  const box = $('chart'), W = box.clientWidth, all = rows.flatMap((r) => keys.map((k) => r[k])), lo = Math.min(...all), hi = Math.max(...all);
  const x = (i) => 24 + (i / (rows.length - 1)) * (W - 48), y = (v) => 12 + (1 - (v - lo) / (hi - lo || 1)) * (H - 24);
  const line = (k) => rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r[k]).toFixed(1)}`).join('');
  const mine = rows.map((r) => r.app), end = rows.length - 1, base = y(rows[0].app).toFixed(1);
  const cross = mk('path', { class: 'cross' }), dots = mk('g', {});
  const svg = mk('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0, 'aria-label': `Gráfica de tu dinero contra el S&P 500. Usa las flechas para recorrerla.` },
    mk('defs', {}, mk('linearGradient', { id: 'fill', x2: 0, y2: 1 }, mk('stop', { 'stop-color': '#2fae72', 'stop-opacity': .38 }), mk('stop', { offset: 1, 'stop-color': '#2fae72', 'stop-opacity': 0 }))),
    mk('path', { class: 'base', d: `M24,${base}H${W - 24}` }),
    mk('path', { class: 'area', d: `${line('app')}L${x(end)},${H}L24,${H}Z` }),
    ...keys.toReversed().map((k) => mk('path', { class: `l-${k}`, d: line(k), ...(k === 'app' && { pathLength: 1 }) })), cross, dots);
  const rest = () => {
    cross.removeAttribute('d');
    dots.replaceChildren(mk('circle', { class: 'halo', cx: x(end), cy: y(mine[end]), r: 12 }), mk('circle', { cx: x(end), cy: y(mine[end]), r: 5 }));
  };
  // La animación solo corre al cambiar de periodo o de datos, no en cada repaso.
  const now = `${range}${rows[end].t}`;
  if (now === drawn) for (const p of svg.querySelectorAll('.area, .l-app')) p.style.animation = 'none';
  drawn = now;
  rest();
  box.replaceChildren(svg);

  let at = end;
  const go = (i) => {
    at = Math.max(0, Math.min(end, i));
    cross.setAttribute('d', `M${x(at)},0V${H}`);
    dots.replaceChildren(...keys.toReversed().map((k) => { const c = mk('circle', { cx: x(at), cy: y(rows[at][k]), r: k === 'app' ? 6 : 4 }); if (k !== 'app') c.style.fill = k === 'plan' ? '#e2e9e5' : '#98a39d'; return c; }));
    read(at, true);
  };
  const leave = () => { at = end; rest(); read(end); };
  const move = (e) => go(Math.round(((e.clientX - box.getBoundingClientRect().left - 24) / (W - 48)) * end));
  Object.assign(box, { onpointerdown: move, onpointermove: move, onpointerleave: leave, onpointercancel: leave, onpointerup: (e) => e.pointerType !== 'mouse' && leave() });
  svg.addEventListener('keydown', (e) => { const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (step) { e.preventDefault(); go(at + step); } });
  svg.addEventListener('blur', leave);

  const [a, b] = $('extent').children, [c, d] = $('ends').children, label = (r) => (range === 'day' && !r.daily ? clock(r.t) : day(r.t));
  a.textContent = `Máx ${usd(Math.max(...mine))}`; b.textContent = `Mín ${usd(Math.min(...mine))}`;
  c.textContent = label(rows[0]); d.textContent = label(rows[end]);
}

function grade(g) {
  $('grade').hidden = !g;
  if (!g) return;
  const tens = (x) => `${Math.round(x * 100)}%`, left = g.enough - g.n;
  $('g-main').textContent = g.n ? `Acertó ${g.hits} de ${g.n}` : 'Aún sin calificación';
  $('g-bar').firstElementChild.style.width = `${Math.min(100, (g.n / g.enough) * 100)}%`;
  $('g-text').textContent = { good: 'Le está ganando al S&P 500 y no parece suerte.', bad: 'Le está yendo peor que al S&P 500.', luck: 'Por ahora no se distingue de la suerte.' }[g.verdict]
    ?? `${left === 1 ? 'Falta 1 idea calificada' : `Faltan ${left} ideas calificadas`} para saber si es buena o tuvo suerte.${g.next ? ` La próxima se califica el ${day(noon(g.next), { day: 'numeric', month: 'long' })}.` : ''}`;
  const rows = [];
  if (g.n) rows.push(['Creía que acertaría', tens(g.believed)], ['Acertó', tens(g.hits / g.n)], ['Ventaja contra el S&P 500', pct(g.edge)]);
  if (g.critic.n) rows.push(['El crítico frenó bien', `${g.critic.right} de ${g.critic.n}`]);
  for (const b of g.last) rows.push([`${b.hit ? 'Acertó' : 'Falló'}: ${b.up ? 'confiar en' : 'vender'} ${b.name}`, pct(b.edge)]);
  $('g-rows').replaceChildren(...rows.map(([a, b]) => el('p', {}, el('span', { textContent: a }), el('b', { textContent: b }))));
}

function tiles(state) {
  // Un día sin cambio es un día sin bolsa.
  const days = state.series.slice(1).map((r, i) => ({ date: r.date, gain: r.app - state.series[i].app })).filter((d) => Math.abs(d.gain) > .005);
  const best = days.reduce((a, d) => (!a || d.gain > a.gain ? d : a), null), worst = days.reduce((a, d) => (!a || d.gain < a.gain ? d : a), null), up = days.filter((d) => d.gain > 0).length;
  const list = [
    ['Mejor día', days.length > 1 ? money(best.gain) : '—', days.length > 1 ? day(noon(best.date)) : 'Desde el segundo día'],
    ['Peor día', days.length > 1 ? money(worst.gain) : '—', days.length > 1 ? day(noon(worst.date)) : 'Desde el segundo día'],
    ['Días ganados', days.length ? `${up} de ${days.length}` : '—', days.length ? 'Con la bolsa abierta' : 'Aún no empieza'],
    ['Peor caída', pct(Math.min(0, state.worstDrop ?? 0)), 'Desde su punto más alto'],
  ];
  $('tiles').replaceChildren(...list.map(([name, value, note]) => el('div', { className: 'glass' }, el('h3', { textContent: name }), el('p', { textContent: value }), el('small', { textContent: note }))));
}

function parts(state, info) {
  const list = state.positions.toSorted((a, b) => b.gain - a.gain), top = Math.max(1, ...list.map((p) => Math.abs(p.gain)));
  $('parts').hidden = !list.length;
  $('gains').replaceChildren(...list.map((p) => {
    const bar = el('i');
    bar.style.setProperty('--w', `${(Math.abs(p.gain) / top) * 100}%`);
    return el('button', { className: p.gain < 0 ? 'down' : '', onclick: () => info({ ...p, amount: p.value }) }, el('span', { textContent: p.name }), el('b', { textContent: money(p.gain) }), bar);
  }));
}
