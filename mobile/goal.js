// Página de la meta: con cuánto empezarías, a cuánto quieres llegar y cuánto poner cada mes.
import { $, el, mk, pesos } from './util.js';
import { plan } from './plan.js';

const number = (v) => Math.min(1e9, Number(String(v).replace(/[^\d]/g, '')) || 0);
const fields = { have: 'f-have', target: 'f-target', years: 'f-years' };
let last = '';

export function setupGoal({ choices, save }) {
  const read = () => ({ have: number($('f-have').value), target: number($('f-target').value), years: Math.max(0, Math.min(40, number($('f-years').value))) });
  for (const id of Object.values(fields)) {
    $(id).addEventListener('input', (e) => { const n = number(e.target.value); e.target.value = n ? n.toLocaleString('es-MX') : ''; draw(read()); });
    $(id).addEventListener('change', () => { const g = read(); save({ goal: g, ...(!g.have && { mine: false }) }); });
    $(id).addEventListener('keydown', (e) => e.key === 'Enter' && e.target.blur());
  }
  $('mine').addEventListener('click', () => save({ goal: read(), mine: !choices().mine }));
}

export function renderGoal({ choices, ready }) {
  const g = choices.goal ?? {};
  for (const [k, id] of Object.entries(fields)) { $(id).disabled = !ready; if (document.activeElement !== $(id)) $(id).value = g[k] ? g[k].toLocaleString('es-MX') : ''; }
  const have = number($('f-have').value);
  $('mine').disabled = !ready || !have;
  $('mine').setAttribute('aria-checked', !!(choices.mine && have));
  draw({ have, target: number($('f-target').value), years: number($('f-years').value) });
}

function draw(g) {
  const ok = g.target > 0 && g.years > 0, key = JSON.stringify([g, innerWidth]);
  $('mine').disabled ||= !g.have;
  $('result').hidden = !ok || g.have >= g.target;
  if (!ok || g.have >= g.target) {
    last = '';
    $('m-label').textContent = 'Tu meta'; $('m-big').textContent = ok ? 'Ya llegaste' : '¿Cuánto?'; $('m-sub').textContent = ok ? 'Tienes lo que querías juntar.' : 'Escribe cuánto quieres juntar y en cuántos años.';
    $('m-big').classList.add('words');
    return;
  }
  if (key === last) return;
  last = key;
  const { monthly, fan } = plan(g), time = g.years === 1 ? '1 año' : `${g.years} años`;
  $('m-big').classList.remove('words');
  $('m-label').textContent = `Para juntar ${pesos(g.target)} en ${time}`;
  $('m-big').textContent = pesos(monthly.normal);
  $('m-sub').textContent = 'al mes, si le va normal a la bolsa';
  $('cases').replaceChildren(...[['Si le va mal', monthly.bad], ['Normal', monthly.normal], ['Si le va bien', monthly.good]].map(([a, b]) => el('p', {}, el('span', { textContent: a }), el('b', { textContent: `${pesos(b)} al mes` }))));
  const end = fan.at(-1);
  $('fan-text').textContent = `Poniendo ${pesos(monthly.normal)} al mes, en ${time} podrías tener entre ${pesos(end.bad)} y ${pesos(end.good)}. Habrás puesto ${pesos(g.have + monthly.normal * g.years * 12)} de tu bolsa.`;

  const W = $('fan').clientWidth || 300, H = 168, top = Math.max(end.good, g.target) * 1.04, x = (r) => ((r.m / end.m) * W).toFixed(1), y = (v) => (H - (v / top) * (H - 8)).toFixed(1);
  const line = (k, rows = fan) => rows.map((r, i) => `${i ? 'L' : 'M'}${x(r)},${y(r[k])}`).join('');
  $('fan').replaceChildren(mk('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Cómo podría crecer tu dinero, del caso malo al bueno' },
    mk('path', { class: 'cone', d: `${line('good')}${line('bad', fan.toReversed()).replace('M', 'L')}Z` }),
    mk('path', { class: 'base', d: `M0,${y(g.target)}H${W}` }), mk('path', { class: 'l-app', pathLength: 1, d: line('normal') })));
}
