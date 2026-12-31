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

## Reglas (perfil medio)

| Parte | Peso | Cuándo la tiene |
|---|---|---|
| ETFs (VTI y VXUS) | hasta 45% | Si su precio va arriba de su promedio de 200 días |
| Hasta 3 empresas de una lista de 30 | 5% máximo cada una | Tendencia positiva, subida en 12 meses y volatilidad razonable |
| Deuda de EE.UU. a corto plazo (SGOV) | el resto | Siempre |

- **Freno:** si el dinero cae 10% desde su punto más alto, deja de comprar hasta que reanudes. No evita que siga bajando lo que ya tienes.
- **Apagar:** deja de operar y cancela órdenes pendientes. No vende tus inversiones.
- **Rechazar** una propuesta la calla 7 días, también si es una venta.
- No usa dinero prestado ni acepta la dirección de dinero real de Alpaca.
- **Todavía no analiza** ganancias, deuda ni noticias. Muestra noticias, pero no influyen.

Se ajustan en `src/engine/config.js`.

## Prueba histórica

`npm run backtest`. Del 2 de enero de 1991 al 28 de diciembre de 2022:

| | Al año | $100 acaban en | Peor caída |
|---|---|---|---|
| App sin acciones sueltas | 4.8% | $441 | -9.1% |
| App completa (inflada, ver abajo) | 6.4% | $735 | -11.6% |
| 60% bolsa / 40% base, sin señales | 6.0% | $636 | -37.9% |
| 100% S&P 500 | 8.0% | $1,159 | -56.8% |
| Solo base tranquila | 2.2% | $203 | 0.0% |

Cómo leerla:

- **La app cayó mucho menos, pero ganó menos que el S&P 500.** Desde 2010 también ganó menos que un 60/40 sin señales.
- **"App completa" hace trampa sin querer:** las 20 empresas del archivo son grandes hoy, así que ya sabíamos que sobrevivieron. El renglón más creíble es "sin acciones sueltas".
- El S&P 500 va sin dividendos, tanto en la app como en la comparación. Eso baja todos los renglones con bolsa.
- La base usa la tasa de Treasuries hasta noviembre de 2018 y 0% después, por falta de datos.
- Usa S&P 500 en lugar de VTI y VXUS, 0.05% de costo por operación, sin impuestos, y supone que reanudas 21 días de bolsa después de cada freno.
- El pasado no asegura el futuro.

`npm run backtest -- --alpaca` hace la prueba con los ETFs y empresas de la app desde 2016, y necesita claves.

## Sugerencias rápidas (pantalla principal)

"Encontré esta empresa, mete tanto, gana 6 de cada 10". Se acepta una por una o se deja en automático. El dinero es de mentiras y vive en la app: no manda órdenes a Alpaca.

- **Practicar:** días reales de 1995 a 2022, sin claves ni cuenta. Deja subir y vende cuando baja 5% desde su punto más alto, o a los 60 días de bolsa.
- **En vivo:** precios de Alpaca cada 5 minutos. Vende cuando baja 0.75% desde su punto más alto y cierra todo antes del cierre. Necesita claves y la app prendida. Esos números no se han comprobado con precios reales.
- Las probabilidades se miden solo con jugadas que ya habían terminado en ese momento. Solo sugiere señales con 200 casos o más, que ganen después de costos, también últimamente, y más que al tanteo.
- No usa noticias ni datos de las empresas. Las señales están en `src/engine/ideas.js`.

La inversión tranquila con Alpaca está en `/cartera.html`.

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
