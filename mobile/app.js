// Página del cel. Lee "app/state" (lo escribe la revisión diaria) y guarda en "app/choices" lo que la persona elige.
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const usd = (x, cents = false) => x.toLocaleString('es-MX', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
const clock = (t) => new Date(t).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\./g, '').replace(/(\d)\s+([ap])\s*m/i, '$1 $2m');
const when = (t) => {
  const d = new Date(t), days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
  return `${days === 0 ? 'hoy' : days === 1 ? 'mañana' : `el ${d.toLocaleDateString('es-MX', { weekday: 'long' })}`} ${clock(t)}`;
};
let state = null, choices = {}, ready = false, db = null, saving = Promise.resolve(), problem = '';

const modeNow = () => choices.mode ?? state.mode;
const later = () => (state.nextReview > Date.now() ? when(state.nextReview) : 'en la próxima revisión');
const answerOf = (p) => { const a = choices.answers?.[`${p.side}:${p.symbol}`]; return a && a.at > state.answersAt ? a : null; };

function save(change) {
  const before = choices;
  choices = { ...choices, ...change }; problem = '';
  render();
  saving = saving.then(() => db.doc('app/choices').set(choices)).catch(() => { choices = before; problem = 'No se guardó. Revisa tu internet.'; render(); });
}
function answer(p, yes) {
  const answers = Object.fromEntries(Object.entries(choices.answers ?? {}).filter(([, x]) => x.at > state.answersAt));
  if (yes == null) delete answers[`${p.side}:${p.symbol}`];
  else answers[`${p.side}:${p.symbol}`] = { yes, amount: p.amount, at: Date.now() };
  save({ answers });
}

function render() {
  if (!state) return;
  const s = state, mode = modeNow(), on = mode !== 'off', diff = s.equity - s.baseline.equity;
  $('money').textContent = usd(s.equity);
  $('change').textContent = Math.abs(diff) < 0.5 ? 'Vas empezando' : `${diff > 0 ? '▲ Ganas' : '▼ Pierdes'} ${usd(Math.abs(diff))}`;

  $('power').setAttribute('aria-checked', on);
  $('power').disabled = !ready;
  $('power-text').textContent = !on ? 'Apagada' : mode === 'auto' ? 'Automático' : 'Con permiso';
  const pending = mode === 'manual' && s.mode === 'manual' ? s.proposals : [];
  const stale = Date.now() - s.checkedAt > 5 * 864e5;
  $('next').textContent = problem || (stale ? 'Lleva días sin revisar. Avísale a Claude.'
    : !on ? 'Pícale para prenderla'
    : pending.some((p) => !answerOf(p)) ? 'Te está preguntando'
    : pending.length ? `Se hace ${later()}`
    : s.preview.length ? `${mode === 'auto' ? 'Hace cambios' : 'Te pregunta'} ${later()}` : `Revisa ${later()}`);
  $('ask').hidden = !on;
  $('ask').disabled = !ready;
  $('ask').textContent = mode === 'manual' ? 'Que lo haga sola' : 'Que me pregunte antes';

  const resumed = choices.resumeAt > s.resumeAt;
  $('brake').hidden = !s.paused;
  $('brake-title').textContent = resumed ? `Vuelve a comprar ${later()}` : `Caíste ${Math.round(-s.brakeAt * 100)}%. Dejó de comprar.`;
  $('resume').hidden = resumed; $('resume').disabled = !ready;

  $('asks').hidden = !pending.length;
  $('cards').replaceChildren(...pending.map(card));
  tiles(on);
  $('events').replaceChildren(...s.events.slice(0, 6).map((e) => el('li', {}, el('span', { textContent: e.text }), el('small', { textContent: new Date(e.at).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) }))));
  $('checked').textContent = `Números de ${new Date(s.checkedAt).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })}, ${clock(s.checkedAt)}.`;
  versus();
}

function card(p) {
  const a = answerOf(p), title = el('h3', {}, el('button', { onclick: () => info(p) }, `${p.side === 'buy' ? 'Comprar' : 'Vender'} ${p.name}`, el('span', { textContent: usd(p.amount) })));
  if (a) return el('article', {}, title, el('button', { className: 'change', disabled: !ready, textContent: a.yes ? 'Cambiar mi sí' : 'Cambiar mi no', onclick: () => answer(p, null) }));
  return el('article', {}, title, el('button', { textContent: 'No', disabled: !ready, onclick: () => answer(p, false) }), el('button', { className: 'yes', textContent: 'Sí', disabled: !ready, onclick: () => answer(p, true) }));
}

/** Cuadros de colores: lo que ya tienes o, si todavía no compra nada, lo que va a comprar. */
function tiles(on) {
  const own = state.positions.length > 0, plan = state.preview.filter((p) => p.side === 'buy');
  const items = own ? state.positions.map((p) => ({ ...p, amount: p.value, big: p.kind === 'etf' })) : on ? plan.map((p) => ({ ...p, big: p.symbol === 'SPY' })) : [];
  $('map-title').textContent = own ? 'Tu dinero' : items.length ? (modeNow() === 'auto' ? 'Va a comprar' : 'Te va a proponer') : 'Tu dinero';
  items.sort((a, b) => b.big - a.big || (a.symbol < b.symbol ? -1 : 1));
  let color = 0;
  const nodes = items.map((p) => el('button', { className: p.big ? 'big' : `c${color++ % 5}`, onclick: () => info(p) }, el('span', { textContent: p.name }), el('b', { textContent: usd(p.amount) })));
  if ((own && state.cash / state.equity > 0.05) || !items.length) nodes.push(el('button', { className: 'cash', onclick: () => info({ name: 'Sin invertir', amount: state.cash }) }, el('span', { textContent: 'Sin invertir' }), el('b', { textContent: usd(state.cash) })));
  $('tiles').replaceChildren(...nodes);
}

function info(p) {
  $('info-name').textContent = p.name;
  $('info-amount').textContent = usd(p.amount, true);
  const text = [];
  if (p.gain != null) text.push(`${p.gain >= 0 ? 'Ganas' : 'Pierdes'} ${usd(Math.abs(p.gain), true)} aquí.`);
  if (p.symbol === 'SPY') text.push('Son las 500 empresas más grandes de Estados Unidos juntas.');
  else if (p.why) text.push(p.why[0]);
  if (p.loss) text.push(p.loss);
  if (p.symbol && p.symbol !== 'SPY') text.push('Es una sola empresa: puede caer de un día para otro.');
  if (!p.symbol) text.push('Está guardado, sin subir ni bajar.');
  $('info-text').replaceChildren(...text.map((t) => el('p', { textContent: t })));
  $('info').showModal();
}

function versus() {
  const rows = state.series.filter((r) => r.sp500 != null), box = $('chart');
  if (rows.length < 2) { $('verdict').textContent = 'Mañana empieza tu gráfica.'; box.replaceChildren(); return; }
  const last = rows.at(-1), gap = last.app - last.sp500;
  $('verdict').textContent = `Vas ${usd(Math.abs(gap))} ${gap >= 0 ? 'arriba' : 'abajo'} del S&P 500.${rows.length < 250 ? ' Todavía es muy pronto.' : ''}`;
  const NS = 'http://www.w3.org/2000/svg', W = box.clientWidth || 340, H = 170, R = 62;
  const mk = (tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text) n.textContent = text; return n; };
  const all = rows.flatMap((r) => [r.app, r.sp500]), lo = Math.min(...all), hi = Math.max(...all);
  const x = (i) => 3 + (i / (rows.length - 1)) * (W - R - 6), y = (v) => 14 + (1 - (v - lo) / (hi - lo || 1)) * (H - 28);
  const svg = mk('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Tu dinero comparado con el S&P 500' });
  for (const k of ['sp500', 'app']) svg.append(mk('path', { class: `l-${k}`, d: rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r[k]).toFixed(1)}`).join('') }));
  // Los dos nombres nunca se enciman.
  let a = y(last.app) + 5, b = y(last.sp500) + 5;
  if (Math.abs(a - b) < 20) { const m = Math.min(H - 14, Math.max(24, (a + b) / 2)), up = a <= b ? -10 : 10; a = m + up; b = m - up; }
  svg.append(mk('text', { x: W - R + 8, y: a }, 'Tú'), mk('text', { x: W - R + 8, y: b }, 'S&P'));
  box.replaceChildren(svg);
}

$('power').addEventListener('click', () => save({ mode: modeNow() === 'off' ? 'auto' : 'off' }));
$('ask').addEventListener('click', () => save({ mode: modeNow() === 'manual' ? 'auto' : 'manual' }));
$('resume').addEventListener('click', () => save({ resumeAt: Date.now() }));
$('close').addEventListener('click', () => $('info').close());
$('info').addEventListener('click', (e) => { if (e.target === $('info')) $('info').close(); });
$('more').addEventListener('toggle', () => state && versus());
addEventListener('resize', () => state && versus());

const fail = (text) => { if (!state) $('message').textContent = text; };
const timer = setTimeout(() => fail('Está tardando. Revisa tu internet.'), 10_000);
db = (await globalThis.claude?.use?.('db')) ?? null;
if (!db) { clearTimeout(timer); fail('Entra a claude.ai con tu cuenta y abre la página otra vez.'); }
else {
  const lost = () => { clearTimeout(timer); ready = false; problem = 'Se perdió la conexión. Abre la página otra vez.'; fail(problem); render(); };
  db.doc('app/state').onSnapshot((snap) => {
    if (!snap.exists) { if (!snap.metadata.fromCache) { clearTimeout(timer); fail('Todavía no hay datos de tu cuenta.'); } return; }
    clearTimeout(timer);
    state = snap.data();
    $('message').hidden = true; $('app').hidden = false;
    render();
  }, lost);
  // Los botones se prenden hasta saber qué había guardado, para no borrarlo.
  db.doc('app/choices').onSnapshot((snap) => {
    if (snap.metadata.hasPendingWrites) return;
    if (snap.exists) choices = snap.data();
    if (!snap.metadata.fromCache) ready = true;
    render();
  }, lost);
}
