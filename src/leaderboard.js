// 온라인 대전 전적. 계정이 없으므로 닉네임 기준이다.
import { DurableObject } from 'cloudflare:workers';

export class Board extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS records (
      name TEXT PRIMARY KEY,
      games INTEGER NOT NULL DEFAULT 0,
      wins INTEGER NOT NULL DEFAULT 0,
      best_assets INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    )`);
    this.sql.exec('CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, at INTEGER NOT NULL)');
  }

  /** gameId로 중복 기록을 막는다. results: [{ name, win, assets }] */
  record(gameId, results) {
    this.ctx.storage.transactionSync(() => {
      if (this.sql.exec('SELECT 1 FROM games WHERE id = ?', gameId).toArray().length) return;
      const now = Date.now();
      this.sql.exec('INSERT INTO games (id, at) VALUES (?, ?)', gameId, now);
      for (const r of results) {
        this.sql.exec(
          `INSERT INTO records (name, games, wins, best_assets, updated_at) VALUES (?, 1, ?, ?, ?)
           ON CONFLICT(name) DO UPDATE SET games = games + 1, wins = wins + excluded.wins,
             best_assets = MAX(best_assets, excluded.best_assets), updated_at = excluded.updated_at`,
          r.name, r.win ? 1 : 0, r.assets, now,
        );
      }
    });
  }

  top(limit = 20) {
    return this.sql
      .exec('SELECT name, games, wins, best_assets FROM records ORDER BY wins DESC, best_assets DESC, name LIMIT ?', limit)
      .toArray();
  }
}
