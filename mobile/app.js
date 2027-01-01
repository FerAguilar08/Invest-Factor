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
  $('ai').hidden = !on || !s.ai?.summary;
  $('ai').textContent = s.ai?.summary ? `IA: ${s.ai.summary}` : '';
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
  $('events').replaceChildren(...s.events.slice(0, 6).map((e) => el('li', {}, el('span', { textContent: e.text }), el('small', { textContent: new Date(e.at).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) }))));
  $('checked').textContent = `Números de ${new Date(s.checkedAt).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })}, ${clock(s.checkedAt)}.`;
  versus();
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
const ENDED = { failed: 'No se pudo', rejected: 'Dijiste que no', expired: 'Ya no aplica' };
function decisions() {
  const list = (state.decisions ?? []).slice(0, 5);
  $('moves').hidden = !list.length;
  $('decisions').replaceChildren(...list.map((d) => el('button', { onclick: () => explain(d) },
    el('span', { textContent: `${(d.status === 'done' ? DONE : WANTS)[d.action]} ${d.name}` }),
    el('b', { textContent: ENDED[d.status] ?? (d.action === 'hold' ? part(d.to) : `${part(d.from)} → ${part(d.to)}`) }),
    el('small', { textContent: d.reason }))));
}
function explain(d) {
  const text = [d.reason];
  if (d.expect) text.push(`Espera: ${d.expect}`);
  if (d.wrongIf) text.push(`Cambiaría de opinión si: ${d.wrongIf}`);
  if (d.since && d.market && d.status === 'done') text.push(`Desde entonces ${change(d.since)}. El S&P 500 ${change(d.market)}.`);
  $('info-name').textContent = new Date(d.at).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  $('info-amount').textContent = `${(d.status === 'done' ? DONE : WANTS)[d.action]} ${d.name}`;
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
  if (p.loss) text.push(p.loss);
  const last = !p.why && state.decisions?.find((d) => d.symbol === p.symbol && d.status === 'done');
  if (last) text.push(`La IA dice: ${last.reason}`, ...(last.wrongIf ? [`Cambiaría de opinión si: ${last.wrongIf}`] : []));
  if (p.why && p.risks?.[0]) text.push(p.risks[0]);
  if (p.symbol === 'SGOV') text.push('Es deuda de Estados Unidos a muy corto plazo: la parte tranquila.');
  else if (p.symbol && p.symbol !== 'SPY') text.push('Es una sola empresa: puede caer de un día para otro.');
  if (!p.symbol) text.push('Está guardado, sin subir ni bajar.');
  $('info-text').replaceChildren(...text.map((t) => el('p', { textContent: t })));
  $('info').showModal();
}

function versus() {
  const rows = state.series.filter((r) => r.sp500 != null), box = $('chart');
  if (rows.length < 2) { $('verdict').textContent = state.warning ? 'Ahorita no se pudo comparar con el S&P 500.' : 'Mañana empieza tu gráfica.'; box.replaceChildren(); return; }
  const last = rows.at(-1), gap = last.app - last.sp500, keys = ['sp500', ...(rows.every((r) => r.plan != null) ? ['plan'] : []), 'app'];
  const against = (x, name) => (Math.abs(x) < 1 ? `igual que ${name}` : `${usd(Math.abs(x))} ${x > 0 ? 'arriba' : 'abajo'} de${name.startsWith('el ') ? name.slice(1) : ` ${name}`}`);
  $('verdict').textContent = `Vas ${against(gap, 'el S&P 500')}${keys.includes('plan') ? ` y la IA va ${against(last.app - last.plan, 'el plan de antes')}` : ''}.${rows.length < 250 ? ' Todavía es muy pronto.' : ''}`;
  const NS = 'http://www.w3.org/2000/svg', W = box.clientWidth || 340, H = 168, R = 62;
  const mk = (tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text) n.textContent = text; return n; };
  const all = rows.flatMap((r) => keys.map((k) => r[k])), lo = Math.min(...all), hi = Math.max(...all);
  const x = (i) => 3 + (i / (rows.length - 1)) * (W - R - 6), y = (v) => 14 + (1 - (v - lo) / (hi - lo || 1)) * (H - 28);
  const svg = mk('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Tu dinero comparado con el S&P 500 y con el plan de antes' });
  for (const k of keys) svg.append(mk('path', { class: `l-${k}`, d: rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r[k]).toFixed(1)}`).join('') }));
  // Los nombres nunca se enciman: se separan al menos 20 px, sin salirse de la gráfica.
  const names = keys.map((k) => ({ text: { app: 'Tú', sp500: 'S&P', plan: 'Antes' }[k], at: y(last[k]) + 5 })).sort((a, b) => a.at - b.at);
  names.forEach((n, i) => { n.at = Math.max(n.at, 14, i ? names[i - 1].at + 20 : 0); });
  names.toReversed().forEach((n, i, all) => { n.at = Math.min(n.at, H - 6, i ? all[i - 1].at - 20 : H); });
  svg.append(...names.map((n) => mk('text', { x: W - R + 8, y: n.at }, n.text)));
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
