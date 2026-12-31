import { parseCsv } from './fast.js';
import { DAILY, INTRADAY, SETUPS, close, createRecord, createWallet, enter, indicators, recommend, settle, signals, stake, study, summary } from './ideas.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const usd = (x) => `$${Math.abs(x).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signed = (x) => `${x >= 0 ? '+' : '−'}${usd(x)}`;
const pct = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}%`;
const of100 = (x) => `${Math.round(x * 100)} de 100`;
const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
const moment = (t) => new Date(t).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const COMPANY = {
  AAPL: 'Apple', AMD: 'AMD', BAC: 'Bank of America', BBY: 'Best Buy', CVX: 'Chevron', GE: 'General Electric', HD: 'Home Depot',
  JNJ: 'Johnson & Johnson', JPM: 'JPMorgan', KO: 'Coca-Cola', LLY: 'Eli Lilly', MRK: 'Merck', MSFT: 'Microsoft', PEP: 'PepsiCo',
  PFE: 'Pfizer', PG: 'Procter & Gamble', RRC: 'Range Resources', UNH: 'UnitedHealth', WMT: 'Walmart', XOM: 'ExxonMobil',
};
const REASON = { meta: 'Llegó a su meta', bajando: 'Subió y empezó a bajar', freno: 'Se activó el freno', tiempo: 'Se acabó su tiempo', 'tú': 'La vendiste tú' };

// ---------- Práctica: días reales del pasado, uno por uno ----------
const past = {
  load(csv) {
    const h = parseCsv(csv);
    this.symbols = h.symbols; this.dates = h.dates;
    this.prices = h.symbols.map((_, k) => h.prices.map((r) => r[k]));
    this.ind = this.prices.map((p) => indicators(p, DAILY));
  },
  start(year) {
    this.first = this.dates.findIndex((d) => d >= year);
    this.record = createRecord(); this.wallet = createWallet(); this.ideas = []; this.auto = false;
    // Estudia todo lo anterior para tener probabilidades desde el primer día.
    for (let i = 0; i < this.first; i++) study(this.record, this.prices, i, signals(this.prices, this.ind, i, DAILY), false, DAILY);
    this.i = this.first - 1;
    this.step();
  },
  get done() { return this.i >= this.dates.length - 1; },
  step() {
    if (this.done) return;
    const i = ++this.i;
    settle(this.wallet, i, (key) => this.prices[this.symbols.indexOf(key)][i], (o) => i - o.t, false, DAILY);
    const found = signals(this.prices, this.ind, i, DAILY);
    study(this.record, this.prices, i, found, false, DAILY);
    this.ideas = this.done ? [] : recommend(this.record, found, DAILY).map((x) => ({ ...x, key: this.symbols[x.k], price: this.prices[x.k][i] }));
    if (this.auto) for (const idea of this.ideas) enter(this.wallet, idea, idea.price, i, DAILY);
  },
  view() {
    const { wallet: w, i } = this;
    const still = this.prices.reduce((a, p) => a + p[i] / p[this.first], 0) / this.prices.length * 100;
    return {
      config: DAILY, wallet: w, auto: this.auto, on: true, when: day(this.dates[i]), stake: stake(w, DAILY), still,
      ideas: this.ideas.filter((x) => !w.open.some((o) => o.key === x.key)),
      name: (key) => COMPANY[key] ?? key, date: (t) => day(this.dates[t]),
      base: summary(this.record, SETUPS.length)?.chance,
      empty: this.done ? 'Se acabaron los días. Empieza en otro año.' : 'Hoy no hay nada que valga la pena. Pasa al siguiente día.',
    };
  },
  take(key) { const x = this.ideas.find((y) => y.key === key); return x && enter(this.wallet, x, x.price, this.i, DAILY); },
  skip(key) { this.ideas = this.ideas.filter((x) => x.key !== key); },
  sell(key) { const o = this.wallet.open.find((x) => x.key === key); if (o) { close(this.wallet, o, o.last, this.i, 'tú', DAILY); this.skip(key); } },
};

// ---------- En vivo: lo lleva el servidor ----------
async function api(path, body) {
  const res = await fetch(path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw Object.assign(new Error(json.error === 'setup' ? 'Para verlo en vivo falta conectar Alpaca.' : json.error), { status: res.status });
  return json;
}
let live = null;
function liveView() {
  const d = live, on = d.mode !== 'off';
  return {
    config: INTRADAY, wallet: d.wallet, auto: d.mode === 'auto', on, stake: d.stake, ideas: d.ideas, base: d.base,
    when: d.last ? `Precios de ${moment(d.last)}` : '', name: (k) => d.names[k] ?? k, date: moment,
    empty: !on ? 'Está apagado. Préndelo para que empiece a buscar.' : 'Buscando. Revisa cada 5 minutos con la bolsa abierta.',
  };
}

// ---------- Pantalla ----------
let mode = 'past', timer = null;
function say(text) { $('message').hidden = !text; $('message').textContent = text ?? ''; }

function render() {
  const v = mode === 'past' ? past.view() : liveView(), w = v.wallet, c = v.config, gain = w.value - w.initial;
  $('money').textContent = usd(w.value);
  $('change').textContent = w.n || w.open.length ? `${gain >= 0 ? '▲' : '▼'} ${signed(gain)} desde que empezaste` : 'Listo para empezar';
  $('when').textContent = v.when;
  $('auto').setAttribute('aria-pressed', v.auto);
  $('auto').textContent = v.auto ? 'Automático: prendido' : 'Automático';
  $('next').hidden = mode !== 'past' || v.auto;
  $('next').disabled = mode === 'past' && past.done;
  $('year-label').hidden = mode !== 'past';
  $('power').hidden = mode === 'past';
  $('power').textContent = v.on ? 'Apagar' : 'Prender';
  $('reset').hidden = mode === 'past';

  const free = v.stake >= 1 && w.open.length < c.slots, ideas = v.auto || !free ? [] : v.ideas.slice(0, 3);
  $('ideas-title').textContent = ideas.length ? (ideas.length === 1 ? 'Encontré una' : `Encontré ${ideas.length}`) : v.auto ? 'Está trabajando sola' : free ? 'Hoy no' : 'Todo tu dinero está trabajando';
  $('ideas-note').textContent = ideas.length ? 'Puede salir mal. Es una probabilidad, no una promesa.' : v.auto ? 'Compra lo que encuentra y vende sola. Pícale a Automático para parar.' : free ? v.empty : 'Espera a que venda algo, o véndelo tú.';
  $('ideas').replaceChildren(...ideas.map((x) => {
    const money = v.stake;
    const fact = (t, d) => el('div', {}, el('dt', { textContent: t }), el('dd', { textContent: d }));
    return el('article', {},
      el('h2', { textContent: v.name(x.key) }),
      el('p', { textContent: `${SETUPS[x.s].why[0].toUpperCase()}${SETUPS[x.s].why.slice(1)}.` }),
      el('dl', {}, fact('Mete', usd(money)), fact('Gana', of100(x.chance)), fact('Cuando gana', `${signed(money * x.whenWins)} (${pct(x.whenWins)})`), fact('Cuando pierde', `${signed(money * x.whenLoses)} (${pct(x.whenLoses)})`)),
      el('small', { textContent: `Juntando buenas y malas: ${pct(x.expected)} por jugada, ya con costos. Medido en ${x.cases.toLocaleString('es-MX')} casos anteriores.` }),
      el('div', { className: 'act' },
        el('button', { className: 'no', textContent: 'No', onclick: () => act('skip', x.key) }),
        el('button', { className: 'yes', textContent: 'Sí jalo', onclick: () => act('take', x.key) })));
  }));

  $('no-open').hidden = w.open.length > 0;
  $('open').replaceChildren(...w.open.map((o) => el('li', {},
    el('span', {}, v.name(o.key), el('small', { textContent: `Metiste ${usd(o.money)}` })),
    el('span', { className: 'num', textContent: pct(o.last / o.price - 1) }),
    el('button', { textContent: 'Vender', onclick: () => act('sell', o.key) }))));
  $('closed-title').hidden = !w.closed.length;
  $('closed').replaceChildren(...w.closed.slice(0, 6).map((x) => el('li', {},
    el('span', {}, v.name(x.key), el('small', { textContent: `${REASON[x.reason]} · ${v.date(x.t)}` })),
    el('span', { className: 'num' }, signed(x.money), el('small', { textContent: pct(x.gain) })))));

  const stat = (t, d) => el('div', {}, el('dt', { textContent: t }), el('dd', { textContent: d }));
  $('stats').replaceChildren(stat('Jugadas', w.n.toLocaleString('es-MX')), stat('Ganadas', w.n ? of100(w.wins / w.n) : '–'), stat('Por jugada', w.n ? pct(w.sum / w.n) : '–'));
  const parts = [];
  if (w.n) parts.push(`Había estimado ${pct(w.promised / w.n)} por jugada.`);
  if (w.n && w.n < 100) parts.push('Son pocas jugadas para saber si es bueno o suerte.');
  if (v.still != null && past.i > past.first) parts.push(`Si hubieras repartido los $100 entre las 20 empresas sin moverte, tendrías ${usd(v.still)}.`);
  $('verdict').textContent = parts.join(' ');
  const time = c.sameDay ? 'Vende todo antes de que cierre la bolsa.' : `A los ${c.maxSteps} días de bolsa vende, pase lo que pase.`;
  $('rules').replaceChildren(...[
    `Mientras siga subiendo, no vende.`, `Vende cuando baja ${c.trail * 100}% desde su punto más alto. Puede bajar más antes de alcanzar a vender.`, 'Pierde seguido, pero poquito. La idea es que las que suben mucho paguen por las demás.', time,
    `Mete máximo una quinta parte en cada empresa.`,
    'Solo sugiere si esa señal ha ganado después de costos y mejor que al tanteo.',
    mode === 'past' ? 'Cada día solo conoce lo que ya había pasado. Usa empresas que hoy sabemos que sobrevivieron, y eso lo ayuda.' : 'No revisa todavía noticias ni ganancias de las empresas, solo cómo se mueve su precio.',
  ].map((t) => el('li', { textContent: t })));
}

async function act(what, key) {
  say(null);
  if (mode === 'past') past[what](key);
  else {
    let error = null;
    try { await api(`/api/ideas/${what}`, { key }); } catch (e) { error = e.message; }
    await refresh(); say(error);
  }
  render();
}
async function refresh() { live = await api('/api/ideas'); }
async function setLive(next) {
  let error = null;
  try { say('Un momento, está estudiando los precios…'); await api('/api/ideas/mode', { mode: next }); } catch (e) { error = e.message; }
  try { await refresh(); } catch (e) { error ??= e.message; }
  say(error); render();
}
function run(on) {
  past.auto = on;
  clearInterval(timer);
  if (on) {
    // Al prenderlo también toma lo que ya estaba en pantalla.
    for (const x of past.ideas) enter(past.wallet, x, x.price, past.i, DAILY);
    timer = setInterval(() => { past.step(); if (past.done) run(false); render(); }, 120);
  }
}

$('auto').addEventListener('click', () => {
  if (mode === 'live') return void setLive(live.mode === 'auto' ? 'manual' : 'auto');
  run(!past.auto && !past.done); render();
});
$('next').addEventListener('click', () => { past.step(); render(); });
$('year').addEventListener('change', (e) => { run(false); past.start(e.target.value); render(); });
$('power').addEventListener('click', () => setLive(live.mode === 'off' ? 'manual' : 'off'));
let armed = null;
$('reset').addEventListener('click', async () => {
  // Pide confirmar porque borra lo que se lleva ganado o perdido.
  const calm = () => { clearTimeout(armed); armed = null; $('reset').textContent = 'Empezar de cero'; };
  if (!armed) { $('reset').textContent = '¿Borrar todo? Pica otra vez'; armed = setTimeout(calm, 4000); return; }
  calm();
  try { await api('/api/ideas/reset', {}); await refresh(); render(); } catch (e) { say(e.message); }
});
async function show(next) {
  if (next === 'live') { run(false); try { await refresh(); } catch (e) { return say(e.message); } }
  mode = next; say(null);
  $('tab-past').setAttribute('aria-pressed', mode === 'past'); $('tab-live').setAttribute('aria-pressed', mode === 'live');
  render();
}
$('tab-past').addEventListener('click', () => show('past'));
$('tab-live').addEventListener('click', () => show('live'));
setInterval(() => { if (mode === 'live' && !document.hidden) refresh().then(render, (e) => say(e.message)); }, 30_000);

async function boot(saved) {
  try {
    const res = await fetch('history.csv');
    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      if (e.error === 'login') { location.href = '/cartera.html'; return; }
      throw new Error(e.error ?? 'No se pudieron cargar los precios.');
    }
    past.load(await res.text());
  } catch (e) { return say(e.message); }
  const years = [...new Set(past.dates.map((d) => d.slice(0, 4)))].filter((y) => y >= '1995');
  $('year').append(...years.map((y) => el('option', { value: y, textContent: y })));
  $('year').value = '2020';
  past.start($('year').value);
  if (saved?.wallet && years.includes(saved.year)) {
    $('year').value = saved.year; past.start(saved.year);
    while (past.i < saved.i && !past.done) past.step();
    past.wallet = saved.wallet;
  } else {
    // Avanza hasta la primera sugerencia, para no empezar con la pantalla vacía.
    while (!past.ideas.length && !past.done) past.step();
  }
  say(null); $('app').hidden = false; render();
  self.claude?.hot?.snapshot?.(() => ({ year: $('year').value, i: past.i, wallet: past.wallet }));
  if (self.claude) return;
  try { await refresh(); $('tabs').hidden = false; $('nav').hidden = false; } catch (e) {
    if (e.status === 503) { $('tabs').hidden = false; $('nav').hidden = false; }
  }
}
if (self.claude?.hot?.ready) self.claude.hot.ready(boot); else boot(self.claude?.hot?.data);
