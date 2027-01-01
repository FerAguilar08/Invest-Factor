# Invest-Factor

Asistente de inversión en español. Analiza, explica cada movimiento y opera **solo con dinero simulado** (cuenta paper de Alpaca). No garantiza ganancias.

## Verla sin claves

Necesitas [Node.js](https://nodejs.org) 22.13 o más nuevo. No hay nada más que instalar.

```bash
npm run demo
```

Abre http://127.0.0.1:3000/cartera.html. Los precios de esa demo son inventados.

## Usarla con precios reales

1. Crea en [Alpaca](https://alpaca.markets) una cuenta paper, de preferencia con $100.
2. Copia `.env.example` como `.env` y pon ahí tus claves. **Nunca subas `.env`: este repo es público.**
3. Corre `npm start` y abre http://127.0.0.1:3000/cartera.html.

Si la cuenta es solo de práctica, los precios vienen únicamente de la bolsa IEX y pueden variar un poco del cierre oficial.

La app tiene que estar prendida para trabajar. Revisa cada 5 minutos y analiza una vez al día con la bolsa abierta.

## Plan principal

- La mitad en el S&P 500 (SPY).
- La otra mitad en las 5 empresas de la lista con más fuerza: las que más cambiaron hacia arriba en un año, sin contar el último mes. Se escogen una vez al mes.
- **Freno:** si el dinero cae 25% desde su punto más alto, deja de comprar hasta que reanudes. No evita que siga bajando lo que ya tienes.
- **Apagar** no vende tus inversiones. **Rechazar** una propuesta la calla 7 días.
- No usa dinero prestado ni acepta la dirección de dinero real de Alpaca.
- No analiza ganancias, deuda ni noticias. Muestra noticias, pero no influyen.

Se practica con el pasado en `/` y se usa con la cuenta paper en `/cartera.html`. Está en `src/engine/strong.js` y `src/engine/config.js`.

Sin dejar la app prendida: `npm run once -- --plan` muestra qué haría y `npm run once` hace una sola revisión en automático.

### En el cel

`mobile/` es una página que se publica como artefacto privado de Claude con base de datos. Guarda lo que la persona elige en `app/choices` y muestra `app/state`. Una tarea programada baja `app/choices` y `app/memory` a una carpeta, corre la revisión y sube `state.json` y `memory.json`. Los cambios hechos en el cel se aplican en la siguiente revisión, no al momento.

El fondo sale de `scripts/make-earth.py` con la imagen nocturna de la Tierra de la NASA (dominio público) y las nubes del paquete `three-globe` (MIT). `mobile/globe.js` lo hace girar; si el teléfono no puede, se queda la foto fija.

### La IA que decide

En el cel manda una IA (Claude, en una tarea programada, cada hora con la bolsa abierta y una vez en la noche), no las reglas del plan principal.

1. `npm run phone -- <carpeta> --brief` le enseña la cuenta, los precios de 50 empresas, las noticias nuevas, la economía (FRED y Fed), los avisos oficiales (SEC), sus notas y cómo le fue con lo que ya decidió. Su manual es `docs/inversor.md`. Con `--study CSCO,XOM` agrega las cuentas de esas empresas. Para junta de resultados, analistas y calendario usa el conector de Bigdata.com.
2. Escribe `ai.json`: `{ "summary": "...", "notes": "...", "decisions": [{ "symbol": "CVX", "weight": 0.08, "reason": "...", "chance": 0.6, "days": 120, "expect": "...", "wrongIf": "..." }] }`. `weight` es la parte de toda la cuenta; `0` vende todo y `null` es aguantar y decir por qué. Lo que no menciona se queda igual.
3. Otra IA, el crítico (`docs/critico.md`), revisa lo que imprime `npm run phone -- <carpeta> --critic` y escribe `critic.json`. Solo puede frenar o achicar. Sin su visto bueno, esa orden no sale.
4. `npm run phone -- <carpeta>` lo convierte en órdenes dentro de los límites de `src/engine/judge.js`: solo empresas de la lista, máximo 20% en cada una, sin deuda, y sin compras con el freno de 25% puesto.

La app del cel también trae avisos, el resumen de la semana (`src/week.js`; los números los pone el código y el texto la IA), una meta con cuánto ahorrar al mes (`mobile/plan.js`) y un chat que contesta con los datos de la última revisión y no puede operar (`mobile/ask.js`).

`src/score.js` la califica: cada idea vence en la fecha que ella misma puso, y acierta si le ganó al S&P 500. Con menos de 30 no se saca ninguna conclusión. También mide si el crítico frenó bien.

`src/shadow.js` calcula cuánto llevaría el plan de reglas con la misma cuenta, para saber si la IA aporta algo. No se puede probar con años pasados, porque la IA ya sabe qué pasó. Con `--plan` vuelven a decidir las reglas.

### Prueba histórica

`npm run backtest-plan`, y con claves `npm run backtest-plan -- --alpaca`. $100, con 0.1% de costo por operación:

| | Plan | S&P 500 | Todas y no moverse | Peor caída del plan |
|---|---|---|---|---|
| 1995-2009 (20 empresas) | $858 | $243 | $620 | -48% |
| 2010-2022 (20 empresas) | $516 | $334 | $660 | -31% |
| feb 2017-2022 (30 empresas) | $228 | $186 | $254 | -31% |
| 2023-2026 (30 empresas) | $225 | $202 | $231 | -22% |

**Está inflado.** Las listas son de empresas que hoy sabemos que les fue bien. En las dos primeras filas el S&P 500 va sin dividendos. No cuenta impuestos.

La estrategia anterior (`MEDIUM`, con `npm run backtest`) sigue en el código para comparar.

## Sugerencias rápidas (para jugar, en `/sugerencias.html`)

"Encontré esta empresa, mete tanto, gana 6 de cada 10". Se acepta una por una o se deja en automático. El dinero es de mentiras y vive en la app: no manda órdenes a Alpaca.

- **Practicar:** días reales de 1995 a 2022, sin claves ni cuenta. Deja subir y vende cuando baja 5% desde su punto más alto, o a los 60 días de bolsa.
- **En vivo:** precios de Alpaca cada 5 minutos. Vende cuando baja 0.75% desde su punto más alto y cierra todo antes del cierre. Necesita claves y la app prendida. Esos números no se han comprobado con precios reales.
- Las probabilidades se miden solo con jugadas que ya habían terminado en ese momento. Solo sugiere señales con 200 casos o más, que ganen después de costos, también últimamente, y más que al tanteo.
- No usa noticias ni datos de las empresas. Las señales están en `src/engine/ideas.js`.

**No ganan.** Con precios de 5 minutos de 2021 a 2026 (`npm run intraday` y `npm run backtest-intraday`), con 0.1% de costo la app no encontró nada que valiera la pena, y con 0.02% perdió. Las de varios días tampoco superaron al azar con las 30 empresas (`npm run backtest-ideas`).

## Carrera de estrategias

En http://127.0.0.1:3000/rapido.html, sin claves ni cuenta. Seis estrategias brincan de empresa en empresa con $100 de mentiras cada una, y se comparan contra comprar todas parejo y no moverse.

- **Repetición:** precios diarios reales de 20 empresas, de 1990 a 2022. Se bajan solos la primera vez.
- **En vivo:** precios de Alpaca cada 5 minutos con las 30 empresas de la app. Necesita claves. No manda órdenes a Alpaca: el dinero solo existe en la app.
- Cada compra y cada venta cuesta 0.1%. Está en `src/engine/fast.js`.
- Supone que siempre se compra justo al precio visto, y las empresas del archivo son sobrevivientes. Las dos cosas hacen que se vea mejor que la realidad.

## Código

- `src/engine`: estrategia y prueba histórica. La app y la prueba usan el mismo `decide()`.
- `src/service.js`: modos, frenos, aprobaciones y órdenes.
- `src/engine/ideas.js`, `src/ideas-live.js`: sugerencias.
- `src/engine/fast.js`, `src/fast-live.js`: carrera de estrategias.
- `src/broker/alpaca.js`: conexión con Alpaca.
- `src/app.js`, `public/`: servidor y pantalla.

`npm test` corre las pruebas.
