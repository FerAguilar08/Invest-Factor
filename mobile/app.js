// Página del cel. Lee "app/state" (lo escribe la revisión diaria) y guarda en "app/choices" lo que la persona elige.
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const usd = (x) => x.toLocaleString('es-MX', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' });
const pct = (x) => `${Math.abs(x * 100).toFixed(1)}%`;
const date = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
const time = (t) => {
  const d = new Date(t), h = d.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\./g, '').replace(/(\d)\s+([ap])\s*m/i, '$1 $2m');
  return `${d.toLocaleDateString('es-MX', { weekday: 'long' })} ${d.toLocaleDateString('es-MX', { day: 'numeric', month: 'long' })}, ${h}`;
};
const MODES = {
  auto: 'Compra y vende sola. Revisa cada día que abre la bolsa y cambia empresas una vez al mes.',
  manual: 'Te propone aquí mismo y tú dices si jalas. Sin tu sí, no hace nada.',
  off: 'No compra ni vende. Lo que ya tienes se queda como está.',
};
let state = null, choices = {}, ready = false, db = null, saving = Promise.resolve();

const later = () => (state.nextReview > Date.now() ? `el ${time(state.nextReview)}` : 'en la próxima revisión');
const answerOf = (p) => { const a = choices.answers?.[`${p.side}:${p.symbol}`]; return a && a.at > state.answersAt ? a : null; };

function save(change, text) {
  const before = choices;
  choices = { ...choices, ...change };
  render();
  saving = saving.then(() => db.doc('app/choices').set(choices)).then(
    () => note(text),
    () => { choices = before; render(); note('No se pudo guardar. Revisa tu internet e inténtalo otra vez.'); });
}
function note(text) { $('saved').textContent = text; $('saved').hidden = !text; }

function render() {
  if (!state) return;
  const s = state, diff = s.equity - s.baseline.equity, mode = choices.mode ?? s.mode;
  $('money').textContent = usd(s.equity);
  $('change').textContent = Math.abs(diff) < 0.005 ? 'Ni ganas ni pierdes todavía' : `${diff > 0 ? '▲ Ganas' : '▼ Pierdes'} ${usd(Math.abs(diff))} (${pct(diff / s.baseline.equity)}) desde el ${date(s.baseline.date)}`;
  const old = Date.now() - s.checkedAt > 5 * 864e5;
  $('checked').textContent = `Última revisión: ${time(s.checkedAt)}.${old ? ' Ya pasó mucho: avísale a Claude.' : s.nextReview > Date.now() ? ` La próxima: ${time(s.nextReview)}.` : ''}`;
  $('brake').hidden = !s.paused;
  $('brake-text').textContent = choices.resumeAt > s.resumeAt ? `Listo. Vuelve a comprar ${later()}.` : `Tu dinero cayó más de ${Math.round(-s.brakeAt * 100)}% desde su punto más alto. La app ya no compra hasta que tú digas. Tómate tu tiempo.`;
  $('resume').hidden = choices.resumeAt > s.resumeAt;
  document.querySelectorAll('#modes button').forEach((b) => { b.setAttribute('aria-pressed', b.dataset.mode === mode); b.disabled = !ready; });
  $('mode-text').textContent = MODES[mode] + (mode !== s.mode ? ` Este cambio empieza ${later()}.` : '');

  const asks = mode === 'manual' && s.mode === 'manual', list = mode === 'off' ? [] : asks && s.proposals.length ? s.proposals : s.preview;
  $('todo').hidden = mode === 'off';
  $('todo-title').textContent = asks && s.proposals.length ? '¿Jalas?' : list.length ? 'Lo que sigue' : 'Hoy no hay nada que mover';
  $('todo-text').textContent = asks && s.proposals.length ? `Lo que aceptes se hace ${later()}.`
    : list.length ? (mode === 'auto' ? `Con los precios de hoy, esto haría ${later()}. Puede cambiar un poco.` : `Con los precios de hoy, esto te va a proponer ${later()}.`)
    : 'Tu dinero ya está como dice el plan.';
  $('cards').replaceChildren(...list.map((p) => card(p, asks && s.proposals.length)));

  const rows = [...s.positions.map((p) => [p.name, p.value, p.gain, p.kind === 'etf' ? 'index' : '']), ['Efectivo', s.cash, null, 'cash']];
  $('held').replaceChildren(...rows.map(([n, v, g, c]) => {
    const bar = el('i');
    bar.style.width = `${Math.max(1, (v / s.equity) * 100)}%`;
    return el('li', { className: c }, el('span', { textContent: n }), el('b', { textContent: usd(v) }),
      el('small', { textContent: `${Math.round((v / s.equity) * 100)}% de tu dinero` }), el('small', { textContent: g == null ? '' : `${g >= 0 ? '+' : '−'}${usd(Math.abs(g))}` }), bar);
  }));
  $('events').replaceChildren(...s.events.map((e) => el('li', {}, el('span', { textContent: e.text }), el('small', { textContent: new Date(e.at).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) }))));
  versus();
}

function card(p, asks) {
  const a = asks && answerOf(p), buy = p.side === 'buy';
  const answer = (yes) => save({ answers: { ...Object.fromEntries(Object.entries(choices.answers ?? {}).filter(([, x]) => x.at > state.answersAt)), [`${p.side}:${p.symbol}`]: { yes, amount: p.amount, at: Date.now() } } },
    yes ? `Guardado. Se ${buy ? 'compra' : 'vende'} ${later()}.` : 'Guardado. No se hace, y no te lo vuelve a proponer en una semana.');
  const undo = () => { const answers = { ...choices.answers }; delete answers[`${p.side}:${p.symbol}`]; save({ answers }, 'Listo, quité tu respuesta.'); };
  const box = el('article', {}, el('h3', { textContent: `${buy ? 'Comprar' : 'Vender'} ${usd(p.amount)} de ${p.name}` }), el('p', { className: 'why', textContent: p.why[0] }),
    el('details', {}, el('summary', { textContent: 'Qué puede salir mal' }), el('ul', {}, ...p.risks.map((t) => el('li', { textContent: t }))), ...(p.loss ? [el('p', { textContent: p.loss })] : [])));
  if (a) box.append(el('div', { className: 'told' }, el('p', { textContent: a.yes ? 'Dijiste que sí.' : 'Dijiste que no.' }), el('button', { textContent: 'Cambiar', disabled: !ready, onclick: undo })));
  else if (asks) box.append(el('div', { className: 'answer' }, el('button', { textContent: 'No, gracias', disabled: !ready, onclick: () => answer(false) }), el('button', { className: 'yes', textContent: 'Sí jalo', disabled: !ready, onclick: () => answer(true) })));
  return box;
}

function versus() {
  const rows = state.series.filter((r) => r.sp500 != null), box = $('chart');
  if (rows.length < 2) {
    $('verdict').textContent = 'Aquí vas a ver si le ganas al S&P 500. Empieza cuando haya dos días de datos.';
    $('key').replaceChildren(); box.replaceChildren();
    return;
  }
  const last = rows.at(-1), gap = last.app - last.sp500;
  $('verdict').textContent = `${Math.abs(gap) < 0.005 ? 'Vas igual que' : `Llevas ${usd(Math.abs(gap))} ${gap > 0 ? 'más' : 'menos'} que`} con puro S&P 500.${rows.length < 250 ? ' Es muy poco tiempo para sacar conclusiones.' : ''}`;
  $('key').replaceChildren(...[['app', 'Tu dinero'], ['sp500', 'S&P 500']].map(([k, n]) => el('li', {}, el('i', { className: `k-${k}` }), `${n}: ${usd(last[k])}`)));
  const NS = 'http://www.w3.org/2000/svg', W = box.clientWidth || 340, H = 200, L = 74, R = 6, T = 10, B = 26;
  const mk = (tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text) n.textContent = text; return n; };
  const all = rows.flatMap((r) => [r.app, r.sp500]), lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo) * 0.08 || 1;
  const x = (i) => L + (i / (rows.length - 1)) * (W - L - R), y = (v) => T + (1 - (v - lo + pad) / (hi - lo + 2 * pad)) * (H - T - B);
  const svg = mk('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Tu dinero comparado con el S&P 500' });
  for (const v of [lo, (lo + hi) / 2, hi]) svg.append(mk('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }), mk('text', { class: 'axis', x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, `$${Math.round(v).toLocaleString('es-MX')}`));
  svg.append(mk('text', { class: 'axis', x: L, y: H - 6 }, date(rows[0].date)), mk('text', { class: 'axis', x: W - R, y: H - 6, 'text-anchor': 'end' }, date(last.date)));
  for (const k of ['sp500', 'app']) svg.append(mk('path', { class: `l-${k}`, d: rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r[k]).toFixed(1)}`).join('') }));
  box.replaceChildren(svg);
}

document.querySelectorAll('#modes button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.mode !== (choices.mode ?? state.mode)) save({ mode: b.dataset.mode }, b.dataset.mode === 'off' ? 'Guardado. Ya no va a comprar ni vender.' : 'Guardado.');
}));
$('resume').addEventListener('click', () => save({ resumeAt: Date.now() }, 'Guardado.'));
new ResizeObserver(() => state && versus()).observe($('versus'));

const fail = (text) => { if (!state) $('message').textContent = text; };
const timer = setTimeout(() => fail('Está tardando. Revisa tu internet; en cuanto conecte, aparece sola.'), 10_000);
db = (await globalThis.claude?.use?.('db')) ?? null;
if (!db) { clearTimeout(timer); fail('No se pudo abrir tu cuenta. Entra a claude.ai con tu usuario y abre la página otra vez.'); }
else {
  const lost = () => { clearTimeout(timer); ready = false; render(); fail('Se perdió la conexión. Cierra la página y ábrela otra vez.'); if (state) note('Se perdió la conexión. Cierra la página y ábrela otra vez.'); };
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
