import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { UserError } from './service.js';
import { BrokerError } from './broker/alpaca.js';
import { DATA_DIR, ensureHistory } from './history.js';

const FILES = {
  '/': ['plan.html', 'text/html'], '/plan.js': ['plan.js', 'text/javascript'], '/plan.css': ['plan.css', 'text/css'],
  '/backtest.js': ['../src/engine/backtest.js', 'text/javascript'], '/strategy.js': ['../src/engine/strategy.js', 'text/javascript'],
  '/strong.js': ['../src/engine/strong.js', 'text/javascript'], '/indicators.js': ['../src/engine/indicators.js', 'text/javascript'],
  '/config.js': ['../src/engine/config.js', 'text/javascript'], '/sugerencias.html': ['sugerencias.html', 'text/html'], '/sugerencias.js': ['sugerencias.js', 'text/javascript'], '/sugerencias.css': ['sugerencias.css', 'text/css'],
  '/ideas.js': ['../src/engine/ideas.js', 'text/javascript'], '/cartera.html': ['cartera.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'],
  '/rapido.html': ['rapido.html', 'text/html'], '/rapido.js': ['rapido.js', 'text/javascript'], '/rapido.css': ['rapido.css', 'text/css'],
  '/fast.js': ['../src/engine/fast.js', 'text/javascript'],
};
const HEADERS = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store',
};
const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

export function createApp({ service, fast = null, ideas = null, setupError = null, password = null, demo = false }) {
  const sessions = new Map();
  let fails = [];

  const actions = {
    '/api/mode': (b) => service.setMode(b.mode),
    '/api/analyze': () => service.runCycle({ force: true }),
    '/api/approve': (b) => service.approve(String(b.id)),
    '/api/reject': (b) => service.reject(String(b.id)),
    '/api/stop': () => service.stop(),
    '/api/resume': () => service.resume(),
    '/api/ideas/mode': (b) => ideas.setMode(b.mode),
    '/api/ideas/take': (b) => ideas.take(String(b.key)),
    '/api/ideas/skip': (b) => ideas.skip(String(b.key)),
    '/api/ideas/sell': (b) => ideas.sell(String(b.key)),
    '/api/ideas/reset': () => ideas.reset(),
    '/api/fast/start': () => fast.start(),
    '/api/fast/pause': () => fast.pause(),
    '/api/fast/reset': () => fast.reset(),
  };

  return createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { ...HEADERS, 'content-type': 'application/json; charset=utf-8', ...headers });
      res.end(JSON.stringify(body));
    };
    try {
      const path = req.url.split('?')[0];
      // Sin contraseña solo se atiende a esta misma compu (también frena DNS rebinding).
      if (!password && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return send(403, { error: 'Pon APP_PASSWORD en .env para entrar desde otro aparato.' });
      if (req.method === 'GET' && FILES[path]) {
        const [name, type] = FILES[path];
        const file = await readFile(new URL(`../public/${name}`, import.meta.url));
        res.writeHead(200, { ...HEADERS, 'content-type': `${type}; charset=utf-8` });
        return res.end(file);
      }
      let body = {};
      if (req.method === 'POST') {
        // Exigir JSON impide que otra página web mande formularios a esta app.
        if (!/^application\/json/.test(req.headers['content-type'] ?? '')) return send(415, { error: 'Se esperaba JSON.' });
        let raw = '';
        for await (const chunk of req) if ((raw += chunk).length > 10_000) return send(413, { error: 'Muy grande.' }, { connection: 'close' });
        try { body = JSON.parse(raw || '{}') ?? {}; } catch { return send(400, { error: 'JSON inválido.' }); }
      }
      if (password) {
        if (req.method === 'POST' && path === '/api/login') {
          fails = fails.filter((t) => Date.now() - t < 60_000);
          if (fails.length >= 5) return send(429, { error: 'Demasiados intentos. Espera un minuto.' });
          if (!same(String(body.password ?? ''), password)) { fails.push(Date.now()); return send(401, { error: 'Contraseña incorrecta.' }); }
          const token = randomBytes(32).toString('hex');
          sessions.set(token, Date.now() + 7 * 864e5);
          const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
          return send(200, { ok: true }, { 'set-cookie': `s=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure}` });
        }
        const token = /(?:^|;\s*)s=([0-9a-f]{64})/.exec(req.headers.cookie ?? '')?.[1];
        if (!(sessions.get(token) > Date.now())) return send(401, { error: 'login' });
      }
      const csvName = { '/history.csv': 'sp500_dataset.csv', '/index.csv': 'sp500_index.csv' }[path];
      if (req.method === 'GET' && csvName) {
        try { await ensureHistory(csvName); } catch (e) { return send(502, { error: `No se pudo bajar el historial: ${e.message}` }); }
        const csv = await readFile(new URL(csvName, DATA_DIR));
        res.writeHead(200, { ...HEADERS, 'content-type': 'text/csv; charset=utf-8' });
        return res.end(csv);
      }
      const known = (req.method === 'GET' && ['/api/status', '/api/fast', '/api/ideas'].includes(path)) || (req.method === 'POST' && Object.hasOwn(actions, path));
      if (!known) return send(404, { error: 'No existe.' });
      if (setupError) return send(503, { error: 'setup', detail: setupError });
      if (path.startsWith('/api/fast') && !fast) return send(503, { error: 'setup' });
      if (path.startsWith('/api/ideas') && !ideas) return send(503, { error: 'setup' });
      if (path === '/api/ideas') return send(200, ideas.status());
      if (path === '/api/fast') return send(200, fast.status());
      if (path === '/api/status') return send(200, { ...(await service.status()), demo });
      await actions[path](body);
      send(200, { ok: true });
    } catch (e) {
      if (e instanceof UserError) return send(409, { error: e.message });
      if (e instanceof BrokerError) return send(502, { error: e.message });
      console.error(e);
      send(500, { error: 'Algo falló. Revisa tu conexión e inténtalo otra vez.' });
    }
  });
}

/** Revisa cada 5 minutos: actualiza el freno y, una vez al día con la bolsa abierta, analiza. */
export function schedule(service, every = 5 * 60_000) {
  let lastError = null;
  const tick = async () => {
    if (service.mode === 'off') return;
    try { await service.runCycle(); lastError = null; } catch (e) {
      if (e.message !== lastError) service.log('error', `No se pudo revisar: ${e.message}`);
      lastError = e.message;
    }
  };
  tick();
  return setInterval(tick, every);
}

/** La carrera y las sugerencias en vivo piden precios cada minuto y avanzan cuando termina un bloque de 5. */
export function scheduleTicks(fast, every = 60_000) {
  let lastError = null;
  const tick = () => fast.tick().then(() => { lastError = null; }, (e) => {
    if (e.message !== lastError) console.error(`En vivo: ${e.message}`);
    lastError = e.message;
  });
  tick();
  return setInterval(tick, every);
}
