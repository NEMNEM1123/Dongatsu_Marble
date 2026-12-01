// 인사이트용 집계. Board의 SQLite를 사용한다
import { dayOf } from './accounts.js';
import { TILES, CARDS, isOwnable } from './game/tiles.js';

const DAY = 24 * 60 * 60_000;
const TREND_DAYS = 14;
const DAILY_FIELDS = ['signups', 'started', 'finished'];

export class InsightStore {
  constructor(ctx) {
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS match_log (
        game_id TEXT PRIMARY KEY,
        ended_at INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL,
        player_count INTEGER NOT NULL,
        rounds INTEGER NOT NULL,
        reason TEXT NOT NULL,
        monopoly_win INTEGER NOT NULL,
        manual_sell INTEGER NOT NULL,
        actions INTEGER NOT NULL,
        timeouts INTEGER NOT NULL,
        resigns INTEGER NOT NULL,
        bankrupts INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS match_players (
        game_id TEXT NOT NULL, user_id INTEGER NOT NULL, seat INTEGER NOT NULL,
        win INTEGER NOT NULL, assets INTEGER NOT NULL, bankrupt INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS match_players_user ON match_players (user_id);
      CREATE TABLE IF NOT EXISTS tile_stats (
        tile INTEGER PRIMARY KEY, buys INTEGER NOT NULL DEFAULT 0, builds INTEGER NOT NULL DEFAULT 0,
        rents INTEGER NOT NULL DEFAULT 0, rent_total INTEGER NOT NULL DEFAULT 0, winner_owned INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS card_stats (card INTEGER PRIMARY KEY, draws INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS daily (
        day TEXT PRIMARY KEY, signups INTEGER NOT NULL DEFAULT 0,
        started INTEGER NOT NULL DEFAULT 0, finished INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS active_users (day TEXT NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (day, user_id));
      CREATE TABLE IF NOT EXISTS usage (day TEXT PRIMARY KEY, worker INTEGER NOT NULL, durable INTEGER NOT NULL);
    `);
  }

  all(query, ...args) {
    return this.sql.exec(query, ...args).toArray();
  }

  bump(field) {
    if (!DAILY_FIELDS.includes(field)) throw new Error(`unknown field ${field}`);
    this.sql.exec(`INSERT INTO daily (day, ${field}) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET ${field} = ${field} + 1`, dayOf(Date.now()));
  }

  markActive(userId) {
    this.sql.exec('INSERT OR IGNORE INTO active_users (day, user_id) VALUES (?, ?)', dayOf(Date.now()), userId);
  }

  countRequests(worker, durable) {
    this.sql.exec(
      `INSERT INTO usage (day, worker, durable) VALUES (?, ?, ?)
       ON CONFLICT(day) DO UPDATE SET worker = worker + excluded.worker, durable = durable + excluded.durable`,
      // Cloudflare의 하루 한도는 UTC 기준으로 초기화된다
      new Date().toISOString().slice(0, 10), worker, durable,
    );
  }

  usageToday() {
    return this.all('SELECT worker, durable FROM usage WHERE day = ?', new Date().toISOString().slice(0, 10))[0] ?? { worker: 0, durable: 0 };
  }

  today() {
    const day = dayOf(Date.now());
    const row = this.all('SELECT signups, started, finished FROM daily WHERE day = ?', day)[0] ?? { signups: 0, started: 0, finished: 0 };
    return { ...row, active: this.all('SELECT COUNT(*) AS n FROM active_users WHERE day = ?', day)[0].n };
  }

  /** 새로 기록했으면 true */
  addMatch(m) {
    if (this.all('SELECT 1 FROM match_log WHERE game_id = ?', m.gameId).length) return false;
    this.sql.exec(
      `INSERT INTO match_log (game_id, ended_at, duration_ms, player_count, rounds, reason, monopoly_win, manual_sell, actions, timeouts, resigns, bankrupts)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      m.gameId, m.endedAt, m.endedAt - m.startedAt, m.players.length, m.rounds, m.reason,
      m.monopolyWin ? 1 : 0, m.manualSell ? 1 : 0, m.actions, m.timeouts, m.resigns, m.bankrupts,
    );
    for (const p of m.players) {
      this.sql.exec(
        'INSERT INTO match_players (game_id, user_id, seat, win, assets, bankrupt) VALUES (?, ?, ?, ?, ?, ?)',
        m.gameId, p.userId, p.seat, p.win ? 1 : 0, p.assets, p.bankrupt ? 1 : 0,
      );
    }
    const tile = (id, buys, builds, rents, rentTotal, winnerOwned) =>
      this.sql.exec(
        `INSERT INTO tile_stats (tile, buys, builds, rents, rent_total, winner_owned) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(tile) DO UPDATE SET buys = buys + excluded.buys, builds = builds + excluded.builds,
           rents = rents + excluded.rents, rent_total = rent_total + excluded.rent_total, winner_owned = winner_owned + excluded.winner_owned`,
        id, buys, builds, rents, rentTotal, winnerOwned,
      );
    for (const [id, s] of Object.entries(m.tiles)) tile(Number(id), s.buys, s.builds, s.rents, s.rentTotal, 0);
    for (const id of m.winnerTiles) tile(id, 0, 0, 0, 0, 1);
    for (const [card, draws] of Object.entries(m.cards)) {
      this.sql.exec(
        'INSERT INTO card_stats (card, draws) VALUES (?, ?) ON CONFLICT(card) DO UPDATE SET draws = draws + excluded.draws',
        Number(card), draws,
      );
    }
    this.bump('finished');
    return true;
  }

  deleteUser(userId) {
    this.sql.exec('DELETE FROM match_players WHERE user_id = ?', userId);
    this.sql.exec('DELETE FROM active_users WHERE user_id = ?', userId);
  }

  report() {
    const totals = this.all(
      `SELECT COUNT(*) AS finished, AVG(duration_ms) AS avgDurationMs, AVG(rounds) AS avgRounds, AVG(player_count) AS avgPlayers,
              SUM(actions) AS actions, SUM(timeouts) AS timeouts, SUM(resigns) AS resigns, SUM(bankrupts) AS bankrupts,
              SUM(monopoly_win) AS monopolyOn, SUM(manual_sell) AS manualSellOn
       FROM match_log`,
    )[0];
    const started = this.all('SELECT COALESCE(SUM(started), 0) AS n FROM daily')[0].n;

    const now = Date.now();
    const days = Array.from({ length: TREND_DAYS }, (_, i) => dayOf(now - (TREND_DAYS - 1 - i) * DAY));
    const daily = new Map(this.all('SELECT * FROM daily WHERE day >= ?', days[0]).map((r) => [r.day, r]));
    const active = new Map(this.all('SELECT day, COUNT(*) AS n FROM active_users WHERE day >= ? GROUP BY day', days[0]).map((r) => [r.day, r.n]));

    const tileRows = new Map(this.all('SELECT * FROM tile_stats').map((r) => [r.tile, r]));
    const cardRows = new Map(this.all('SELECT * FROM card_stats').map((r) => [r.card, r.draws]));

    return {
      totals: { ...totals, started },
      reasons: this.all('SELECT reason, COUNT(*) AS games FROM match_log GROUP BY reason ORDER BY games DESC'),
      playerCounts: this.all('SELECT player_count AS players, COUNT(*) AS games, AVG(duration_ms) AS avgDurationMs FROM match_log GROUP BY player_count ORDER BY player_count'),
      // expected: 실력이 같을 때의 승률 (참가한 판의 1/인원 평균)
      seats: this.all(
        `SELECT p.seat + 1 AS seat, COUNT(*) AS games, SUM(p.win) AS wins, AVG(1.0 / m.player_count) AS expected
         FROM match_players p JOIN match_log m ON m.game_id = p.game_id GROUP BY p.seat ORDER BY p.seat`,
      ),
      trend: days.map((day) => ({
        day,
        signups: daily.get(day)?.signups ?? 0,
        active: active.get(day) ?? 0,
        started: daily.get(day)?.started ?? 0,
        finished: daily.get(day)?.finished ?? 0,
      })),
      tiles: TILES.filter(isOwnable).map((t) => {
        const r = tileRows.get(t.id);
        return {
          name: t.name,
          buys: r?.buys ?? 0,
          builds: r?.builds ?? 0,
          rents: r?.rents ?? 0,
          rentTotal: r?.rent_total ?? 0,
          winnerOwned: r?.winner_owned ?? 0,
        };
      }),
      cards: CARDS.map((c, i) => ({ name: c.name, draws: cardRows.get(i) ?? 0 })),
    };
  }
}
