import { riskStats } from './engine/indicators.js';
import { NAMES } from './engine/config.js';

const pct = (x) => `${Math.abs(x * 100).toFixed(1)}%`;
const usd = (x) => `$${x.toFixed(2)}`;

/** La tarjeta cuando decide la IA: su razón, cuándo cambiaría de opinión y cuánto se podría perder. */
export function aiCard(o, { decision, closes }) {
  const r = o.side === 'buy' ? riskStats(closes) : null;
  return {
    name: NAMES[o.symbol] ?? o.symbol, why: [decision.reason], news: [],
    risks: [decision.wrongIf ? `Cambiaría de opinión si: ${decision.wrongIf}` : 'La IA se puede equivocar.'],
    ...(r && { loss: `En un mes malo (1 de cada 20) perderías unos ${usd(-r.badMonth * o.amount)}. Puede ser peor.` }),
  };
}

/** Explica una orden en español: por qué sí, qué puede salir mal y cuánto se podría perder. */
export function buildCard(o, { signal, closes, config, news = [] }) {
  const card = { name: NAMES[o.symbol] ?? o.symbol, why: [], risks: [], news };
  const isSafe = o.symbol === config.safe, isStock = config.stocks.includes(o.symbol);
  if (config.plan === 'strong') {
    const top = config.stockSlots;
    if (o.side === 'sell') {
      if (o.funding) card.why.push('Se vende un poco de lo que más creció para pagar las otras compras.');
      else if (o.all && signal?.avoid) card.why.push(`La IA la apartó por una noticia: ${signal.avoid}`);
      else if (o.all) card.why.push(signal ? `Bajó al lugar ${signal.rank} de ${config.stocks.length}. El plan solo tiene las ${top} más fuertes.` : 'Ya no hay suficientes datos para analizarla, así que sale del plan.');
      else card.why.push('Creció más que las demás y ya pesa de más. Se vende el excedente.');
      card.risks.push('Puede volver a subir después de venderla.', 'Vender puede generar impuestos cuando sea dinero real.');
      return card;
    }
    if (isStock) {
      card.why.push(`Es la número ${signal.rank} de ${config.stocks.length} en fuerza: cambió ${signal.momentum < 0 ? '-' : '+'}${pct(signal.momentum)} en un año, sin contar el último mes.`);
      card.risks.push('Es una sola empresa: una mala noticia la puede tirar de un día para otro.', 'La app todavía no revisa sus ganancias ni su deuda.');
    } else {
      card.why.push('Son las 500 empresas más grandes de EE.UU. juntas. Es la base del plan: la mitad de tu dinero.');
      card.risks.push('Si toda la bolsa cae, esto también cae. En 2008 perdió más de la mitad.');
    }
    const r = riskStats(closes);
    if (r) card.loss = `En un mes malo (1 de cada 20) perderías unos ${usd(-r.badMonth * o.amount)}. Su peor caída reciente fue de ${pct(r.worstDrop)}, o sea ${usd(-r.worstDrop * o.amount)}. Puede ser peor.`;
    return card;
  }
  if (o.side === 'sell') {
    if (o.funding) card.why.push('Se vende un poco de la base tranquila para pagar las otras compras.');
    else if (isSafe) card.why.push('La base tranquila ya pesa más de lo que toca en tu plan.');
    else if (!signal) card.why.push('Ya no hay suficientes datos para analizarla, así que sale del plan.');
    else if (!o.all) card.why.push('Subió tanto que ya pesa más de lo que toca. Se vende el excedente.');
    else if (!signal.up) card.why.push(`Su precio está ${pct(signal.vsAverage)} abajo de su promedio de 200 días: la tendencia se rompió.`);
    else card.why.push('Ya no está entre las mejores de la lista o se volvió demasiado movida.');
    card.risks.push('Puede volver a subir después de venderla.');
    if (!isSafe) card.risks.push('Vender puede generar impuestos cuando sea dinero real.');
    return card;
  }
  if (isSafe) {
    card.why.push('Es deuda del gobierno de EE.UU. a muy corto plazo: la parte tranquila de tu dinero.');
    card.risks.push('Está en dólares: si el peso se fortalece, vale menos en pesos.', 'Gana poco, y puede quedar por debajo de la inflación.');
  } else {
    card.why.push(`Su precio está ${pct(signal.vsAverage)} arriba de su promedio de 200 días: la tendencia es positiva.`);
    if (isStock) {
      card.why.push(`Subió ${pct(signal.momentum)} en 12 meses (sin contar el último).`);
      card.why.push(`Quedó en el lugar ${signal.rank} de ${config.stocks.length} al comparar subida contra qué tan movida es.`);
      card.risks.push('Es una sola empresa: una mala noticia la puede tirar de un día para otro.', 'La app todavía no revisa sus ganancias ni su deuda.');
    } else {
      card.why.push('Reparte tu dinero entre miles de empresas en vez de apostarle a una.');
      card.risks.push('Si toda la bolsa cae, esto también cae.');
    }
    card.risks.push('Una tendencia positiva se puede romper mañana.');
  }
  const r = riskStats(closes);
  if (r) card.loss = isSafe
    ? `Casi no se mueve: su peor caída reciente fue de ${pct(r.worstDrop)}.`
    : `En un mes malo (1 de cada 20) perderías unos ${usd(-r.badMonth * o.amount)}. Su peor caída reciente fue de ${pct(r.worstDrop)}, o sea ${usd(-r.worstDrop * o.amount)}. Puede ser peor.`;
  return card;
}
