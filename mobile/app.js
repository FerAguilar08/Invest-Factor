// Página del cel. Lee "app/state" (lo escribe la revisión diaria) y guarda en "app/choices" lo que la persona elige.
import { $, clock, el, inText, pesos, setTimes, usd } from './util.js';
import { setupAsk } from './ask.js';
import { renderGoal, setupGoal } from './goal.js';
import { renderStats } from './stats.js';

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
  const have = choices.mine && choices.goal?.have;
  setTimes(have ? have / state.baseline.equity : 1);
  $('kind').textContent = have ? `Simulado con ${pesos(have)}` : 'Cuenta de práctica';
  const s = state, mode = modeNow(), on = mode !== 'off', diff = s.equity - s.baseline.equity;
  $('money').textContent = usd(s.equity);
  $('change').textContent = Math.abs(diff) < 0.5 ? 'Sin cambios todavía' : `${diff > 0 ? '+' : '−'}${usd(Math.abs(diff))} (${Math.abs((diff / s.baseline.equity) * 100).toFixed(1)}%)`;
  $('change').className = diff >= 0.5 ? 'up' : '';

  document.body.classList.toggle('off', !on); // apagada, también se apaga la luz del fondo
  $('power').setAttribute('aria-checked', on);
  $('power').disabled = !ready;
  $('power-text').textContent = !on ? 'Apagada' : mode === 'auto' ? 'Automático' : 'Con mi permiso';
  const pending = mode === 'manual' && s.mode === 'manual' ? s.proposals : [];
  const stale = Date.now() - s.checkedAt > 5 * 864e5;
  $('next').textContent = problem || (stale ? 'Lleva días sin revisar. Avísale a Claude.'
    : !on ? 'No compra ni vende'
    : pending.some((p) => !answerOf(p)) ? 'Espera tu respuesta'
    : pending.length ? `Se hace ${later()}`
    : s.preview.length ? `${mode === 'auto' ? 'Próxima operación:' : 'Te consulta'} ${later()}` : `Próxima revisión: ${later()}`);
  $('ask').hidden = !on;
  $('ask').disabled = !ready;
  $('ask').textContent = mode === 'manual' ? 'Volver a automático' : 'Pedir mi permiso antes';

  const resumed = choices.resumeAt > s.resumeAt;
  $('brake').hidden = !s.paused;
  $('brake-title').textContent = resumed ? `Vuelve a comprar ${later()}` : `Tu dinero cayó ${Math.round(-s.brakeAt * 100)}%. Las compras están en pausa.`;
  $('resume').hidden = resumed; $('resume').disabled = !ready;

  $('asks').hidden = !pending.length;
  $('cards').replaceChildren(...pending.map(card));
  holdings(on);
  decisions();
  fresh();
  week();
  drawGoal();
  drawStats();
}

function card(p) {
  const a = answerOf(p), title = el('h3', {}, el('button', { onclick: () => info(p) }, `${p.side === 'buy' ? 'Comprar' : 'Vender'} ${p.name}`, el('span', { textContent: usd(p.amount) })));
  if (a) return el('article', {}, title, el('button', { className: 'change', disabled: !ready, textContent: a.yes ? 'Aprobada. Cambiar' : 'Rechazada. Cambiar', onclick: () => answer(p, null) }));
  return el('article', {}, title, el('button', { textContent: 'No', disabled: !ready, onclick: () => answer(p, false) }), el('button', { className: 'yes', textContent: 'Aprobar', disabled: !ready, onclick: () => answer(p, true) }));
}

// Un solo verde, de más fuerte a más claro. Lo que no está invertido va en gris.
const shade = (i, n) => `color-mix(in oklab, #e9f8f0 ${n > 1 ? Math.round((i / (n - 1)) * 100) : 0}%, #1a9a5c)`, REST = '#ffffff40';

/** La barra y la lista: lo que ya tienes o, si todavía no compra nada, lo que va a comprar. */
function holdings(on) {
  const own = state.positions.length > 0, plan = on ? state.preview.filter((p) => p.side === 'buy') : [];
  const items = (own ? state.positions.map((p) => ({ ...p, amount: p.value })) : plan).toSorted((a, b) => (b.symbol === 'SPY') - (a.symbol === 'SPY') || b.amount - a.amount)
    .map((p, i, all) => ({ ...p, color: shade(i, all.length) }));
  $('map-title').textContent = own || !items.length ? 'Tu dinero' : modeNow() === 'auto' ? 'Va a comprar' : 'Te va a proponer';
  const left = own || !items.length ? state.cash : state.equity - items.reduce((a, p) => a + p.amount, 0);
  const rest = { name: 'Sin invertir', amount: Math.max(0, left), color: REST };
  const rows = own || !items.length ? [...items, rest] : items;
  $('list').replaceChildren(...rows.map((p) => {
    const dot = el('i');
    dot.style.background = p.color;
    return el('button', { onclick: () => info(p) }, dot, el('span', { textContent: p.name }), el('b', { textContent: usd(p.amount) }));
  }));

  // La lista de abajo dice lo mismo que la barra.
  $('bar').replaceChildren(...[...items, rest].filter((p) => p.amount > 0).map((p) => {
    const part = el('i');
    part.style.background = p.color; part.style.flexGrow = p.amount;
    return part;
  }));
}

const part = (x) => `${Math.round(x * 100)}%`, change = (x) => `${x >= 1 ? 'subió' : 'bajó'} ${Math.abs((x - 1) * 100).toFixed(1)}%`;
const DONE = { buy: 'Compró', sell: 'Vendió', hold: 'Aguanta' }, WANTS = { buy: 'Quiere comprar', sell: 'Quiere vender' };
const title = (d) => `${d.status === 'done' ? DONE[d.action] : d.status === 'blocked' ? WANTS[d.action].replace('Quiere', 'Quería') : WANTS[d.action]} ${d.name}`;
const ENDED = { blocked: 'Frenada', failed: 'No se pudo', rejected: 'Dijiste que no', expired: 'Ya no aplica' };
function decisions() {
  const list = (state.decisions ?? []).slice(0, 5);
  $('moves').hidden = !list.length;
  $('decisions').replaceChildren(...list.map((d) => el('button', { onclick: () => explain(d) },
    el('span', { textContent: title(d) }),
    el('b', { textContent: ENDED[d.status] ?? (d.action === 'hold' ? part(d.to) : `${part(d.from)} → ${part(d.to)}`) }),
    el('small', { textContent: d.reason }))));
}
function explain(d) {
  const text = [d.reason];
  if (d.expect) text.push(`Espera: ${d.expect}`);
  if (d.chance > 0.5) text.push(`Está ${Math.round(d.chance * 100)}% segura de que ${d.action === 'sell' ? 'le perderá' : 'le ganará'} al S&P 500 en ${d.days} días.`);
  if (d.wrongIf) text.push(`Cambiaría de opinión si: ${d.wrongIf}`);
  if (d.critic) text.push(`${d.status === 'blocked' ? 'El crítico la frenó' : 'El crítico la dejó pasar'}: ${d.critic}`);
  if (d.since && d.market && d.status === 'done') text.push(`Desde entonces ${change(d.since)}. El S&P 500 ${change(d.market)}.`);
  $('info-name').textContent = new Date(d.at).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  $('info-amount').textContent = title(d);
  $('info-text').replaceChildren(...text.map((t) => el('p', { textContent: t })));
  $('info').showModal();
}

function info(p) {
  $('info-name').textContent = p.name;
  $('info-amount').textContent = usd(p.amount, true);
  const text = [];
  if (p.gain != null) text.push(`${p.gain >= 0 ? 'Ganancia' : 'Pérdida'}: ${usd(Math.abs(p.gain), true)}`);
  if (p.symbol === 'SPY') text.push('Son las 500 empresas más grandes de Estados Unidos juntas.');
  else if (p.why) text.push(p.why[0]);
  if (p.loss) text.push(inText(p.loss));
  const last = !p.why && state.decisions?.find((d) => d.symbol === p.symbol && d.status === 'done');
  if (last) text.push(`La IA dice: ${last.reason}`, ...(last.wrongIf ? [`Cambiaría de opinión si: ${last.wrongIf}`] : []));
  if (p.why && p.risks?.[0]) text.push(p.risks[0]);
  if (p.symbol === 'SGOV') text.push('Es deuda de Estados Unidos a muy corto plazo: la parte tranquila.');
  else if (p.symbol && p.symbol !== 'SPY') text.push('Es una sola empresa: puede caer de un día para otro.');
  if (!p.symbol) text.push('Está guardado, sin subir ni bajar.');
  $('info-text').replaceChildren(...text.map((t) => el('p', { textContent: t })));
  $('info').showModal();
}

/** Lo que pasó desde la última vez que dijo "Entendido"; si nunca lo ha dicho, lo del último día. */
function fresh() {
  const since = choices.seenAt ?? state.checkedAt - 864e5, list = ready ? state.events.filter((e) => e.at > since && !['info', 'stop'].includes(e.kind)) : [];
  $('fresh').hidden = !list.length;
  $('fresh-list').replaceChildren(...list.slice(0, 3).map((e) => el('li', { textContent: inText(e.text) })), ...(list.length > 3 ? [el('li', { textContent: `Y ${list.length - 3} más, en Rendimiento.` })] : []));
}
function week() {
  const w = state.week;
  $('week').hidden = !w || state.checkedAt - w.at > 7 * 864e5;
  if (!w) return;
  const gap = w.sp500 == null ? null : w.pct - w.sp500, few = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  $('w-main').textContent = Math.abs(w.gain) < .5 ? 'Quedaste igual' : `${w.gain > 0 ? 'Ganaste' : 'Perdiste'} ${usd(Math.abs(w.gain))}`;
  $('w-text').textContent = w.text;
  $('w-foot').textContent = [gap == null ? '' : Math.abs(gap) < .0005 ? 'Igual que el S&P 500' : `${Math.abs(gap * 100).toFixed(1)}% ${gap > 0 ? 'mejor' : 'peor'} que el S&P 500`, few(w.done, 'movimiento', 'movimientos'), w.stopped ? few(w.stopped, 'frenado', 'frenados') : ''].filter(Boolean).join(' · ');
}

$('seen').addEventListener('click', () => save({ seenAt: Date.now() }));
setupGoal({ choices: () => choices, save });
setupAsk(() => state);
$('power').addEventListener('click', () => save({ mode: modeNow() === 'off' ? 'auto' : 'off' }));
$('ask').addEventListener('click', () => save({ mode: modeNow() === 'manual' ? 'auto' : 'manual' }));
$('resume').addEventListener('click', () => save({ resumeAt: Date.now() }));
$('close').addEventListener('click', () => $('info').close());
$('info').addEventListener('click', (e) => { if (e.target === $('info')) $('info').close(); });

// Las tres páginas.
const PAGES = ['home', 'stats', 'goal'];
function show(page) {
  for (const p of PAGES) {
    $(p).hidden = p !== page;
    document.body.classList.toggle(p, p === page);
    p === page ? $(`tab-${p}`).setAttribute('aria-current', 'page') : $(`tab-${p}`).removeAttribute('aria-current');
  }
  scrollTo(0, 0);
  drawStats(); drawGoal();
}
const drawGoal = () => state && !$('goal').hidden && renderGoal({ choices, ready });
const drawStats = () => state && !$('stats').hidden && renderStats({ state, info });
addEventListener('resize', () => { drawStats(); drawGoal(); });
for (const p of PAGES) $(`tab-${p}`).addEventListener('click', () => show(p));
show('home');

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
    $('message').hidden = true; $('app').hidden = false; $('tabs').hidden = false;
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
