// 서버에 하나뿐인 Durable Object: 계정, 전적, 건의, 인사이트, 운영.
// 클래스 이름 Board는 wrangler.toml의 마이그레이션과 맞춘 것이라 바꾸지 않는다.
import { DurableObject } from 'cloudflare:workers';
import {
  AUTH, FEEDBACK, ADMIN, nicknameProblem, passwordProblem, cleanText, randomHex, sha256Hex, hashPassword, safeEqual, dayOf,
} from './accounts.js';
import { InsightStore } from './insight-store.js';
import { BOARD_SIZES, CARDS, SETTING_LIMITS } from './game/tiles.js';
import { CLIENT_VERSION } from './game/version.js';

const ok = (value = null) => ({ ok: true, value });
const fail = (status, error) => ({ ok: false, status, error });
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** Workers 무료 플랜의 하루 요청 한도 */
const FREE_DAILY_LIMIT = 100_000;

export class Board extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nickname TEXT NOT NULL,
        nick_key TEXT NOT NULL UNIQUE,
        pass_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        iterations INTEGER NOT NULL,
        is_admin INTEGER NOT NULL DEFAULT 0,
        games INTEGER NOT NULL DEFAULT 0,
        wins INTEGER NOT NULL DEFAULT 0,
        best_assets INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        last_seen INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS bans (user_id INTEGER PRIMARY KEY, reason TEXT NOT NULL, banned_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        category TEXT NOT NULL,
        body TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0,
        reply TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, info TEXT NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS admin_log (id INTEGER PRIMARY KEY AUTOINCREMENT, admin TEXT NOT NULL, action TEXT NOT NULL, at INTEGER NOT NULL);
    `);
    this.insights = new InsightStore(ctx);
  }

  // ───────── 작은 도구 ─────────

  one(query, ...args) {
    return this.sql.exec(query, ...args).toArray()[0] ?? null;
  }

  all(query, ...args) {
    return this.sql.exec(query, ...args).toArray();
  }

  count(query, ...args) {
    return this.one(query, ...args).n;
  }

  get(key, fallback) {
    const row = this.one('SELECT value FROM kv WHERE key = ?', key);
    return row ? JSON.parse(row.value) : fallback;
  }

  set(key, value) {
    this.sql.exec('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', key, JSON.stringify(value));
  }

  user(id) {
    return Number.isInteger(id) ? this.one('SELECT * FROM users WHERE id = ?', id) : null;
  }

  banOf(userId) {
    return this.one('SELECT reason FROM bans WHERE user_id = ?', userId)?.reason ?? null;
  }

  /** 제한 시간 안의 시도 횟수를 늘리고, 한도 안이면 true */
  countAttempt(key, max, windowMs) {
    const now = Date.now();
    this.sql.exec('DELETE FROM attempts WHERE reset_at <= ?', now);
    const row = this.one('SELECT count FROM attempts WHERE key = ?', key);
    if (row && row.count >= max) return false;
    if (row) this.sql.exec('UPDATE attempts SET count = count + 1 WHERE key = ?', key);
    else this.sql.exec('INSERT INTO attempts (key, count, reset_at) VALUES (?, 1, ?)', key, now + windowMs);
    return true;
  }

  clearAttempts(key) {
    this.sql.exec('DELETE FROM attempts WHERE key = ?', key);
  }

  room(code) {
    return this.env.ROOM.get(this.env.ROOM.idFromName(code));
  }

  // ───────── 계정 ─────────

  async createSession(userId) {
    const token = randomHex(32);
    const hash = await sha256Hex(token);
    this.sql.exec('DELETE FROM sessions WHERE expires_at <= ?', Date.now());
    this.sql.exec('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', hash, userId, Date.now() + AUTH.sessionMs);
    return token;
  }

  async register(nickname, password, ipKey) {
    const problem = nicknameProblem(nickname) ?? passwordProblem(password);
    if (problem) return fail(400, problem);
    const key = nickname.toLowerCase();
    if (this.one('SELECT id FROM users WHERE nick_key = ?', key)) return fail(409, '이미 있는 닉네임이에요.');
    if (ipKey && !this.countAttempt(`reg:${ipKey}`, AUTH.registerPerHour, HOUR)) {
      return fail(429, '계정을 너무 많이 만들었어요. 잠시 후 다시 시도해 주세요.');
    }
    const salt = randomHex(16);
    const hash = await hashPassword(password, salt);
    // 해시를 계산하는 동안 같은 닉네임이 생겼을 수 있다
    if (this.one('SELECT id FROM users WHERE nick_key = ?', key)) return fail(409, '이미 있는 닉네임이에요.');
    const now = Date.now();
    const { id } = this.one(
      `INSERT INTO users (nickname, nick_key, pass_hash, salt, iterations, created_at, last_seen)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      nickname, key, hash, salt, AUTH.pbkdf2Iterations, now, now,
    );
    this.insights.bump('signups');
    this.insights.markActive(id);
    return ok(await this.createSession(id));
  }

  async login(nickname, password) {
    const wrong = '닉네임 또는 비밀번호가 맞지 않아요.';
    if (typeof nickname !== 'string' || typeof password !== 'string' || password.length > AUTH.passwordMax) return fail(401, wrong);
    const key = nickname.toLowerCase();
    const user = this.one('SELECT * FROM users WHERE nick_key = ?', key);
    if (!user) return fail(401, wrong);
    // 해시를 계산하기 전에 횟수부터 올려야 동시에 보낸 시도도 제한에 걸린다
    if (!this.countAttempt(`login:${key}`, AUTH.loginMaxFailures, AUTH.loginLockMs)) {
      return fail(429, '로그인 시도가 너무 많아요. 잠시 후 다시 시도해 주세요.');
    }
    if (!safeEqual(await hashPassword(password, user.salt, user.iterations), user.pass_hash)) return fail(401, wrong);
    this.clearAttempts(`login:${key}`);
    // 비밀번호를 맞힌 본인에게만 정지 사실을 알린다
    const ban = this.banOf(user.id);
    if (ban !== null) return fail(403, ban ? `정지된 계정이에요 (사유: ${ban})` : '정지된 계정이에요.');
    this.insights.markActive(user.id);
    return ok(await this.createSession(user.id));
  }

  async logout(token) {
    this.sql.exec('DELETE FROM sessions WHERE token_hash = ?', await sha256Hex(token));
  }

  async authenticate(token) {
    const hash = await sha256Hex(token);
    this.insights.countRequests(1, 1);
    const row = this.one(
      `SELECT u.id, u.nickname, u.is_admin, u.last_seen FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND u.id NOT IN (SELECT user_id FROM bans)`,
      hash, Date.now(),
    );
    if (!row) return null;
    const now = Date.now();
    if (now - row.last_seen > 60_000 || dayOf(now) !== dayOf(row.last_seen)) {
      this.sql.exec('UPDATE users SET last_seen = ? WHERE id = ?', now, row.id);
      this.insights.markActive(row.id);
    }
    return { id: row.id, nickname: row.nickname, isAdmin: row.is_admin === 1 };
  }

  me(userId) {
    const u = this.user(userId);
    return {
      id: u.id,
      nickname: u.nickname,
      isAdmin: u.is_admin === 1,
      games: u.games,
      wins: u.wins,
      bestAssets: u.best_assets,
    };
  }

  // ───────── 공개 정보와 입장 검사 ─────────

  status() {
    return { maintenance: this.get('maintenance', { on: false, message: '' }), minVersion: this.get('minVersion', 0) };
  }

  /** 새 방·새 게임·새 입장을 막을 이유가 있으면 문구를 돌려준다 */
  gate({ isAdmin, version, userId }) {
    // 웹소켓은 열 때만 로그인을 확인하므로, 그 뒤에 정지·삭제된 계정은 여기서 막는다
    if (userId !== undefined && (!this.user(userId) || this.banOf(userId) !== null)) {
      return '이 계정은 더 이상 접속할 수 없어요.';
    }
    const { maintenance, minVersion } = this.status();
    if (!(Number(version) >= minVersion)) return '새 버전이 나왔어요. 새로고침해 주세요.';
    if (maintenance.on && !isAdmin) {
      return maintenance.message ? `점검 중이에요: ${maintenance.message}` : '점검 중이에요. 잠시 후 다시 이용해 주세요.';
    }
    return null;
  }

  top(limit = 20) {
    return this.all(
      `SELECT nickname AS name, games, wins, best_assets FROM users
       WHERE games > 0 AND id NOT IN (SELECT user_id FROM bans)
       ORDER BY wins DESC, best_assets DESC, id LIMIT ?`,
      limit,
    );
  }

  // ───────── 방이 알려주는 것 ─────────

  roomUpdate(code, info, messages = 0) {
    this.sql.exec('INSERT OR REPLACE INTO rooms (code, info, updated_at) VALUES (?, ?, ?)', code, JSON.stringify(info), Date.now());
    // 웹소켓 수신 메시지는 20개가 요청 1건으로 계산된다
    this.insights.countRequests(0, 1 + Math.ceil(messages / 20));
  }

  roomClosed(code) {
    this.sql.exec('DELETE FROM rooms WHERE code = ?', code);
  }

  gameStarted() {
    this.insights.bump('started');
  }

  recordMatch(summary) {
    this.ctx.storage.transactionSync(() => {
      if (!this.insights.addMatch(summary)) return; // 이미 기록한 판
      for (const p of summary.players) {
        // 그사이 삭제된 계정은 갱신되는 행이 없다
        this.sql.exec(
          'UPDATE users SET games = games + 1, wins = wins + ?, best_assets = MAX(best_assets, ?) WHERE id = ?',
          p.win ? 1 : 0, p.assets, p.userId,
        );
      }
    });
  }

  // ───────── 건의 ─────────

  myFeedback(userId) {
    return this.all('SELECT * FROM feedback WHERE user_id = ? ORDER BY id DESC LIMIT ?', userId, FEEDBACK.mineLimit).map(toFeedback);
  }

  sendFeedback(userId, category, body) {
    const text = cleanText(body);
    if (!FEEDBACK.categories.includes(category)) return fail(400, '분류를 골라 주세요.');
    if (text.length < FEEDBACK.bodyMin || text.length > FEEDBACK.bodyMax) {
      return fail(400, `내용은 ${FEEDBACK.bodyMin}~${FEEDBACK.bodyMax}자로 적어 주세요.`);
    }
    // 오늘(한국 시간) 0시 이후에 보낸 수
    const midnight = Date.parse(`${dayOf(Date.now())}T00:00:00+09:00`);
    if (this.count('SELECT COUNT(*) AS n FROM feedback WHERE user_id = ? AND created_at >= ?', userId, midnight) >= FEEDBACK.perDay) {
      return fail(429, `건의는 하루에 ${FEEDBACK.perDay}개까지예요.`);
    }
    this.sql.exec('INSERT INTO feedback (user_id, category, body, created_at) VALUES (?, ?, ?, ?)', userId, category, text, Date.now());
    return ok();
  }

  // ───────── 관리자 인증 ─────────

  adminKey() {
    const key = this.env.ADMIN_KEY?.trim();
    return key && key.length >= ADMIN.keyMin ? key : null;
  }

  async claimAdmin(userId, key) {
    const secret = this.adminKey();
    if (!secret) return fail(503, `관리자 키(ADMIN_KEY)가 설정되지 않았어요 (${ADMIN.keyMin}자 이상).`);
    if (!this.countAttempt(`admin:${userId}`, AUTH.loginMaxFailures, AUTH.loginLockMs)) return fail(429, '잠시 후 다시 시도해 주세요.');
    const matches = typeof key === 'string' && safeEqual(await sha256Hex(key.trim()), await sha256Hex(secret));
    if (!matches) return fail(403, '관리자 키가 맞지 않아요.');
    this.clearAttempts(`admin:${userId}`);
    this.sql.exec('UPDATE users SET is_admin = 1 WHERE id = ?', userId);
    this.log(userId, '관리자 인증');
    return ok();
  }

  log(adminId, action) {
    this.sql.exec('INSERT INTO admin_log (admin, action, at) VALUES (?, ?, ?)', this.user(adminId)?.nickname ?? '?', action, Date.now());
    this.sql.exec('DELETE FROM admin_log WHERE id <= (SELECT MAX(id) FROM admin_log) - ?', ADMIN.logLimit);
  }

  // ───────── 운영 ─────────

  /** 등록된 방을 직접 물어보고, 사라진 방은 목록에서 지운다 */
  async liveRooms() {
    const codes = this.all('SELECT code FROM rooms ORDER BY updated_at DESC LIMIT 100').map((r) => r.code);
    const rooms = await Promise.all(
      codes.map(async (code) => {
        try {
          const info = await this.room(code).summary();
          if (!info) this.roomClosed(code);
          return info;
        } catch (error) {
          console.error('room summary failed', code, error);
          return null;
        }
      }),
    );
    return rooms.filter(Boolean);
  }

  async adminOverview() {
    const rooms = await this.liveRooms();
    const usage = this.insights.usageToday();
    return {
      ...this.status(),
      clientVersion: CLIENT_VERSION,
      online: rooms.reduce((sum, r) => sum + r.members.filter((m) => m.connected).length, 0),
      playing: rooms.filter((r) => r.status === 'playing').length,
      users: this.count('SELECT COUNT(*) AS n FROM users'),
      banned: this.count('SELECT COUNT(*) AS n FROM bans'),
      openFeedback: this.count('SELECT COUNT(*) AS n FROM feedback WHERE done = 0'),
      today: this.insights.today(),
      usage: { ...usage, limit: FREE_DAILY_LIMIT },
      rooms,
    };
  }

  adminInsights() {
    return this.insights.report();
  }

  async adminCloseRoom(adminId, code) {
    if (!this.one('SELECT code FROM rooms WHERE code = ?', code)) return fail(404, '없는 방이에요.');
    await this.room(code).forceClose('운영자가 방을 닫았어요.');
    this.roomClosed(code);
    this.log(adminId, `방 ${code} 강제 종료`);
    return ok();
  }

  adminMaintenance(adminId, on, message) {
    if (typeof on !== 'boolean') return fail(400, 'on 값이 필요해요.');
    this.set('maintenance', { on, message: cleanText(message).slice(0, ADMIN.maintenanceMax) });
    this.log(adminId, on ? '점검 시작' : '점검 해제');
    return ok();
  }

  adminMinVersion(adminId, version) {
    // 서버보다 높게 잡으면 새로고침해도 들어올 수 없게 된다
    if (!Number.isInteger(version) || version < 0 || version > CLIENT_VERSION) {
      return fail(400, `0~${CLIENT_VERSION} 사이의 정수만 돼요.`);
    }
    this.set('minVersion', version);
    this.log(adminId, `최소 버전 ${version}`);
    return ok();
  }

  /** 방에 접속해 있는 사람의 화면에만 뜬다 */
  async adminAnnounce(adminId, message) {
    const text = cleanText(message);
    if (!text || text.length > ADMIN.announceMax) return fail(400, `공지는 1~${ADMIN.announceMax}자예요.`);
    const rooms = await this.liveRooms();
    const counts = await Promise.all(rooms.map((r) => this.room(r.code).announce(text).catch(() => 0)));
    this.log(adminId, `공지: ${text}`);
    return ok({ online: counts.reduce((a, b) => a + b, 0) });
  }

  // ───────── 유저 관리 ─────────

  adminUsers(query) {
    const like = `%${String(query ?? '').trim().toLowerCase().slice(0, 12).replace(/[\\%_]/g, '\\$&')}%`;
    return this.all(
      `SELECT u.id, u.nickname, u.is_admin, u.games, u.wins, u.best_assets, u.created_at, u.last_seen, b.reason
       FROM users u LEFT JOIN bans b ON b.user_id = u.id
       WHERE u.nick_key LIKE ? ESCAPE '\\' ORDER BY u.id DESC LIMIT ?`,
      like, ADMIN.userListLimit,
    ).map((u) => ({
      id: u.id,
      nickname: u.nickname,
      isAdmin: u.is_admin === 1,
      banReason: u.reason,
      games: u.games,
      wins: u.wins,
      bestAssets: u.best_assets,
      createdAt: u.created_at,
      lastSeen: u.last_seen,
    }));
  }

  /** 정지·삭제·이름 변경 대상. 자기 자신과 다른 관리자는 막을 수 없다 */
  target(adminId, userId) {
    const user = this.user(userId);
    if (!user) return fail(404, '없는 사용자예요.');
    if (user.id === adminId) return fail(409, '자기 계정은 정지·삭제·변경할 수 없어요.');
    if (user.is_admin) return fail(409, '관리자 계정은 정지·삭제·변경할 수 없어요.');
    return ok(user);
  }

  /** 접속을 먼저 막고(await 없이), 들어가 있는 방에서 내보낸다 */
  async block(adminId, userId, reason) {
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('INSERT OR REPLACE INTO bans (user_id, reason, banned_by, created_at) VALUES (?, ?, ?, ?)', userId, reason, adminId, Date.now());
      this.sql.exec('DELETE FROM sessions WHERE user_id = ?', userId);
    });
    const codes = this.all('SELECT code FROM rooms').map((r) => r.code);
    await Promise.all(codes.map((code) => this.room(code).kick(userId).catch((error) => console.error('kick failed', code, error))));
  }

  async adminBan(adminId, userId, reason) {
    const found = this.target(adminId, userId);
    if (!found.ok) return found;
    const text = cleanText(reason);
    if (text.length > ADMIN.banReasonMax) return fail(400, `사유는 ${ADMIN.banReasonMax}자까지예요.`);
    await this.block(adminId, userId, text);
    this.log(adminId, `정지: ${found.value.nickname}${text ? ` (${text})` : ''}`);
    return ok();
  }

  adminUnban(adminId, userId) {
    const user = this.user(userId);
    if (!user || this.banOf(userId) === null) return fail(404, '정지된 계정이 아니에요.');
    this.sql.exec('DELETE FROM bans WHERE user_id = ?', userId);
    this.log(adminId, `정지 해제: ${user.nickname}`);
    return ok();
  }

  /** 되돌릴 수 없으므로 닉네임을 그대로 입력해야 한다 */
  async adminDeleteUser(adminId, userId, confirm) {
    const found = this.target(adminId, userId);
    if (!found.ok) return found;
    const user = found.value;
    if (confirm !== user.nickname) return fail(400, '확인용 닉네임이 일치하지 않아요.');
    await this.block(adminId, user.id, this.banOf(user.id) ?? '삭제 처리 중');
    if (!this.user(user.id)) return ok(); // 내보내는 사이에 먼저 삭제됐다
    this.ctx.storage.transactionSync(() => {
      this.insights.deleteUser(user.id);
      for (const table of ['sessions', 'bans', 'feedback']) this.sql.exec(`DELETE FROM ${table} WHERE user_id = ?`, user.id);
      this.clearAttempts(`login:${user.nick_key}`);
      this.clearAttempts(`admin:${user.id}`);
      this.sql.exec('DELETE FROM users WHERE id = ?', user.id);
    });
    this.log(adminId, `삭제: ${user.nickname}`);
    return ok();
  }

  adminRename(adminId, userId, nickname) {
    const found = this.target(adminId, userId);
    if (!found.ok) return found;
    const problem = nicknameProblem(nickname);
    if (problem) return fail(400, problem);
    const key = nickname.toLowerCase();
    if (this.one('SELECT id FROM users WHERE nick_key = ? AND id != ?', key, userId)) return fail(409, '이미 있는 닉네임이에요.');
    this.sql.exec('UPDATE users SET nickname = ?, nick_key = ? WHERE id = ?', nickname, key, userId);
    this.log(adminId, `닉네임 변경: ${found.value.nickname} → ${nickname}`);
    return ok();
  }

  /** 전적 수정. 관리자 계정(본인 포함)에도 할 수 있다 */
  adminSetRecord(adminId, userId, games, wins, bestAssets) {
    const user = this.user(userId);
    if (!user) return fail(404, '없는 사용자예요.');
    const valid = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
    if (!valid(games, 1_000_000) || !valid(wins, games) || !valid(bestAssets, 1_000_000_000)) {
      return fail(400, '0 이상의 정수만 되고, 승수는 판수를 넘을 수 없어요.');
    }
    this.sql.exec('UPDATE users SET games = ?, wins = ?, best_assets = ? WHERE id = ?', games, wins, bestAssets, userId);
    this.log(adminId, `전적 수정: ${user.nickname} ${user.wins}승/${user.games}판 → ${wins}승/${games}판, 최고 ${bestAssets}만`);
    return ok();
  }

  // ───────── 건의 관리 ─────────

  /** 미처리는 오래된 것부터, 처리한 것은 최신부터 */
  adminFeedback(done) {
    return this.all(
      `SELECT f.*, u.nickname FROM feedback f JOIN users u ON u.id = f.user_id
       WHERE f.done = ? ORDER BY f.id ${done ? 'DESC' : 'ASC'} LIMIT ?`,
      done ? 1 : 0, FEEDBACK.adminLimit,
    ).map((r) => ({ ...toFeedback(r), nickname: r.nickname }));
  }

  adminUpdateFeedback(adminId, id, reply, done) {
    const text = cleanText(reply);
    if (!Number.isInteger(id) || typeof done !== 'boolean' || text.length > FEEDBACK.replyMax) return fail(400, '입력을 확인해 주세요.');
    const updated = this.all('UPDATE feedback SET reply = ?, done = ? WHERE id = ? RETURNING id', text, done ? 1 : 0, id);
    if (!updated.length) return fail(404, '없는 글이에요.');
    this.log(adminId, `건의 #${id} ${done ? '처리 완료' : '저장'}`);
    return ok();
  }

  adminDeleteFeedback(adminId, id) {
    if (!Number.isInteger(id) || !this.all('DELETE FROM feedback WHERE id = ? RETURNING id', id).length) return fail(404, '없는 글이에요.');
    this.log(adminId, `건의 #${id} 삭제`);
    return ok();
  }

  // ───────── 시스템 ─────────

  /** 읽기 전용. 비밀값은 설정 여부만 알려준다 */
  adminSystem() {
    const num = (n) => n.toLocaleString('ko-KR');
    const rows = (query) => num(this.count(query));
    const usage = this.insights.usageToday();
    return {
      sections: [
        {
          title: '서버',
          rows: [
            ['클라이언트 버전', String(CLIENT_VERSION)],
            ['관리자 키', this.adminKey() ? '설정됨' : '설정 안 됨'],
            ['DB 크기', `${(this.sql.databaseSize / 1024).toFixed(0)} KB`],
          ],
        },
        {
          title: '데이터',
          rows: [
            ['계정', rows('SELECT COUNT(*) AS n FROM users')],
            ['관리자', rows('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1')],
            ['정지 계정', rows('SELECT COUNT(*) AS n FROM bans')],
            ['로그인 세션', rows('SELECT COUNT(*) AS n FROM sessions')],
            ['기록된 판', rows('SELECT COUNT(*) AS n FROM match_log')],
            ['건의', rows('SELECT COUNT(*) AS n FROM feedback')],
          ],
        },
        {
          title: '게임 설정',
          rows: [
            ['보드', `${BOARD_SIZES.join('/')}칸 · 황금 소스 ${CARDS.length}장`],
            ...Object.entries(SETTING_LIMITS).map(([key, v]) => [
              { maxPlayers: '최대 인원', startMoney: '시작 자금', maxRounds: '라운드 제한' }[key],
              `${v.min}~${v.max} (기본 ${v.def})`,
            ]),
          ],
        },
        {
          title: '계정 제한',
          rows: [
            ['로그인 실패 잠금', `${AUTH.loginMaxFailures}회 → ${AUTH.loginLockMs / 60_000}분`],
            ['IP당 가입', `시간당 ${AUTH.registerPerHour}개`],
            ['세션 유지', `${AUTH.sessionMs / DAY}일`],
            ['건의', `하루 ${FEEDBACK.perDay}개`],
          ],
        },
        {
          title: '오늘 요청(추정)',
          rows: [
            ['Worker', `${num(usage.worker)} / ${num(FREE_DAILY_LIMIT)}`],
            ['Durable Object', `${num(usage.durable)} / ${num(FREE_DAILY_LIMIT)}`],
          ],
        },
      ],
      log: this.all('SELECT admin, action, at FROM admin_log ORDER BY id DESC LIMIT ?', ADMIN.logLimit),
    };
  }
}

const toFeedback = (r) => ({
  id: r.id,
  category: r.category,
  body: r.body,
  done: r.done === 1,
  reply: r.reply,
  createdAt: r.created_at,
});
