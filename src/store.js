import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

// Todo lleva user_id para poder agregar más usuarios después.
export class Store {
  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS state (user_id TEXT, key TEXT, value TEXT, PRIMARY KEY (user_id, key));
      CREATE TABLE IF NOT EXISTS proposals (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, symbol TEXT NOT NULL, side TEXT NOT NULL, amount REAL NOT NULL,
        sell_all INTEGER NOT NULL, card TEXT NOT NULL, status TEXT NOT NULL, note TEXT, mode TEXT NOT NULL,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS proposals_user ON proposals (user_id, status);
      CREATE TABLE IF NOT EXISTS snapshots (user_id TEXT, date TEXT, equity REAL, PRIMARY KEY (user_id, date));
      CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, user_id TEXT, at INTEGER, kind TEXT, text TEXT);`);
  }
  get(user, key, fallback = null) {
    const row = this.db.prepare('SELECT value FROM state WHERE user_id=? AND key=?').get(user, key);
    return row ? JSON.parse(row.value) : fallback;
  }
  set(user, key, value) {
    this.db.prepare('INSERT INTO state VALUES (?,?,?) ON CONFLICT DO UPDATE SET value=excluded.value').run(user, key, JSON.stringify(value));
  }
  addProposal(user, p, mode, now) {
    const id = randomUUID();
    this.db.prepare('INSERT INTO proposals VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, user, p.symbol, p.side, p.amount, p.all ? 1 : 0, JSON.stringify(p.card), 'pending', null, mode, now, now);
    return this.proposal(user, id);
  }
  #row(r) { return r && { ...r, all: !!r.sell_all, card: JSON.parse(r.card) }; }
  proposal(user, id) { return this.#row(this.db.prepare('SELECT * FROM proposals WHERE user_id=? AND id=?').get(user, id)); }
  proposals(user, statuses, limit = 100) {
    return this.db.prepare(`SELECT * FROM proposals WHERE user_id=? AND status IN (${statuses.map(() => '?').join(',')}) ORDER BY created_at DESC, rowid LIMIT ?`)
      .all(user, ...statuses, limit).map((r) => this.#row(r));
  }
  /** Cambia el estado solo si sigue en `from`: evita mandar dos veces la misma orden. */
  move(user, id, from, to, now, note = null) {
    return this.db.prepare('UPDATE proposals SET status=?, note=?, updated_at=? WHERE user_id=? AND id=? AND status=?').run(to, note, now, user, id, from).changes === 1;
  }
  closePending(user, now, note, side = null) {
    this.db.prepare("UPDATE proposals SET status='expired', note=?, updated_at=? WHERE user_id=? AND status='pending' AND (? IS NULL OR side=?)").run(note, now, user, side, side);
  }
  snapshot(user, date, equity) {
    this.db.prepare('INSERT INTO snapshots VALUES (?,?,?) ON CONFLICT DO UPDATE SET equity=excluded.equity').run(user, date, equity);
  }
  snapshots(user) { return this.db.prepare('SELECT date, equity FROM snapshots WHERE user_id=? ORDER BY date').all(user); }
  log(user, kind, text, now) { this.db.prepare('INSERT INTO events (user_id, at, kind, text) VALUES (?,?,?,?)').run(user, now, kind, text); }
  events(user) { return this.db.prepare('SELECT at, kind, text FROM events WHERE user_id=? ORDER BY id DESC LIMIT 40').all(user); }
  resetAccount(user) {
    this.db.prepare('DELETE FROM snapshots WHERE user_id=?').run(user);
    this.db.prepare("DELETE FROM state WHERE user_id=? AND key IN ('peak','paused','baseline','lastRun')").run(user);
  }
}
