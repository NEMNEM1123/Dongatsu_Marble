// Durable Object: 방 하나 = 게임 하나. 게임 상태의 단일 진실 원천
import { DurableObject } from 'cloudflare:workers';
import { createGame, applyAction, publicState, timeoutAction, resign, RuleError } from './game/rules.js';
import { PLAYER_COLORS, normalizeSettings } from './game/tiles.js';

const TURN_MS = 30_000;
const FOLLOWUP_MS = 10_000; // 시간 초과 뒤 이어지는 선택
const AWAY_MS = 8_000; // 차례인 사람이 끊긴 경우 (새로고침할 여유)
const IDLE_MS = 2 * 60 * 60 * 1000;
const MAX_MESSAGE = 1024;
const NAME_LIMIT = 10;
const CLOSE_REPLACED = 4001;
const CLOSE_GONE = 4004;

const GAME_ACTIONS = new Set(['ROLL', 'PAY_ISLAND', 'USE_ESCAPE', 'BIKE', 'BUY', 'BUILD', 'PASS', 'END', 'SELL', 'AUTO_SELL']);

function cleanName(raw) {
  return [...String(raw ?? '').replace(/[\p{C}]/gu, '').trim()].slice(0, NAME_LIMIT).join('');
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get('room')) ?? null;
    });
    // 핑은 객체를 깨우지 않고 응답한다
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async create(code, settings) {
    if (this.room) return false;
    this.room = {
      code,
      settings: normalizeSettings(settings),
      members: [], // 게임 중에는 순서가 플레이어 번호와 같다
      host: null, // 방장 token
      game: null,
      gameId: null,
      recorded: false,
      deadline: null,
      fullDeadline: null,
      lastActionAt: Date.now(),
    };
    await this.persist();
    return true;
  }

  async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    if (!this.room) {
      server.accept();
      server.send(JSON.stringify({ type: 'error', message: '없는 방이에요. 코드를 확인해 주세요.', fatal: true }));
      server.close(CLOSE_GONE, 'no room');
    } else {
      this.ctx.acceptWebSocket(server);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  // ───────── 웹소켓 (Hibernation API) ─────────

  async webSocketMessage(ws, raw) {
    if (!this.room) return this.drop(ws, '방이 사라졌어요.', CLOSE_GONE);
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE) return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    try {
      if (msg.type === 'JOIN') await this.join(ws, msg);
      else await this.handle(ws, msg);
    } catch (error) {
      if (!(error instanceof RuleError)) console.error(error);
      this.send(ws, { type: 'error', message: error instanceof RuleError ? error.message : '서버 오류가 발생했어요.' });
    }
  }

  async webSocketClose(ws, code) {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code);
    } catch {
      // 이미 닫힌 경우
    }
    await this.left(ws);
  }

  async webSocketError(ws) {
    await this.left(ws);
  }

  async left(ws) {
    if (!this.room || !this.tokenOf(ws)) return;
    this.updateTimer(Date.now(), ws);
    await this.persist();
    this.broadcast(ws);
  }

  tokenOf(ws) {
    return ws.deserializeAttachment()?.token ?? null;
  }

  connectedTokens(except) {
    return new Set(
      this.ctx
        .getWebSockets()
        .filter((s) => s !== except && s.readyState === WebSocket.OPEN)
        .map((s) => this.tokenOf(s))
        .filter(Boolean),
    );
  }

  indexOf(token) {
    return this.room.members.findIndex((m) => m.token === token);
  }

  // ───────── 입장 ─────────

  async join(ws, msg) {
    const { room } = this;
    let index = typeof msg.token === 'string' ? this.indexOf(msg.token) : -1;

    if (index === -1) {
      if (room.game) return this.drop(ws, '이미 게임이 시작된 방이에요.', CLOSE_GONE);
      const name = cleanName(msg.name);
      if (!name) return this.drop(ws, '닉네임을 입력해 주세요.', CLOSE_GONE);
      if (room.members.length >= room.settings.maxPlayers) {
        const online = this.connectedTokens();
        const away = room.members.findIndex((m) => !online.has(m.token));
        if (away === -1) return this.drop(ws, '방이 가득 찼어요.', CLOSE_GONE);
        room.members.splice(away, 1);
      }
      const member = { token: crypto.randomUUID(), name: this.uniqueName(name), color: this.freeColor(msg.color) };
      room.members.push(member);
      index = room.members.length - 1;
    }

    const { token } = room.members[index];
    for (const other of this.ctx.getWebSockets()) {
      if (other !== ws && this.tokenOf(other) === token) {
        other.serializeAttachment(null);
        other.close(CLOSE_REPLACED, 'replaced');
      }
    }
    ws.serializeAttachment({ token });
    if (!room.host || this.indexOf(room.host) === -1) room.host = token;
    room.lastActionAt = Date.now();
    this.updateTimer(Date.now());
    await this.persist();
    this.send(ws, { type: 'welcome', token });
    this.broadcast();
  }

  uniqueName(name) {
    const taken = new Set(this.room.members.map((m) => m.name));
    let candidate = name;
    for (let n = 2; taken.has(candidate); n++) candidate = `${[...name].slice(0, NAME_LIMIT - 1).join('')}${n}`;
    return candidate;
  }

  freeColor(wanted) {
    const used = new Set(this.room.members.map((m) => m.color));
    if (PLAYER_COLORS.includes(wanted) && !used.has(wanted)) return wanted;
    return PLAYER_COLORS.find((c) => !used.has(c));
  }

  /** 방장이 나가 있으면 접속 중인 첫 사람이 방장 권한을 갖는다 */
  hostIndex(online) {
    const { members, host } = this.room;
    if (online.has(host)) return this.indexOf(host);
    return members.findIndex((m) => online.has(m.token));
  }

  // ───────── 행동 ─────────

  async handle(ws, msg) {
    const { room } = this;
    const token = this.tokenOf(ws);
    const me = token ? this.indexOf(token) : -1;
    if (me === -1) throw new RuleError('먼저 방에 들어와 주세요.');
    const isHost = () => this.hostIndex(this.connectedTokens()) === me;

    if (GAME_ACTIONS.has(msg.type)) {
      if (!room.game) throw new RuleError('아직 게임 전이에요.');
      room.game = applyAction(room.game, { type: msg.type, to: msg.to, tile: msg.tile }, me);
      await this.afterAction();
      return;
    }

    switch (msg.type) {
      case 'COLOR':
        if (room.game) throw new RuleError('게임 중에는 바꿀 수 없어요.');
        if (!PLAYER_COLORS.includes(msg.color) || room.members.some((m, i) => i !== me && m.color === msg.color)) {
          throw new RuleError('다른 사람이 쓰는 색이에요.');
        }
        room.members[me].color = msg.color;
        break;

      case 'SETTINGS':
        if (room.game || !isHost()) throw new RuleError('방장만 바꿀 수 있어요.');
        room.settings = normalizeSettings(msg.settings);
        if (room.settings.maxPlayers < room.members.length) room.settings.maxPlayers = room.members.length;
        break;

      case 'START': {
        if (room.game || !isHost()) throw new RuleError('방장만 시작할 수 있어요.');
        const online = this.connectedTokens();
        const players = room.members.filter((m) => online.has(m.token));
        if (players.length < 2) throw new RuleError('2명 이상이어야 시작할 수 있어요.');
        const seed = crypto.getRandomValues(new Uint32Array(1))[0];
        room.game = createGame(players, room.settings, seed);
        room.members = players;
        room.gameId = crypto.randomUUID();
        room.recorded = false;
        break;
      }

      case 'REMATCH': {
        if (room.game?.phase !== 'gameover' || !isHost()) throw new RuleError('게임이 끝난 뒤 방장만 할 수 있어요.');
        const online = this.connectedTokens();
        room.members = room.members.filter((m) => online.has(m.token));
        room.game = null;
        break;
      }

      case 'LEAVE':
        if (!room.game) {
          room.members.splice(me, 1);
          ws.serializeAttachment(null);
          ws.close(1000, 'left');
        } else if (room.game.phase !== 'gameover' && !room.game.players[me].bankrupt) {
          room.game = resign(room.game, me);
        } else {
          return; // 바뀌는 게 없으면 타이머도 건드리지 않는다
        }
        break;

      default:
        throw new RuleError('알 수 없는 요청이에요.');
    }
    await this.afterAction();
  }

  async afterAction({ auto = false } = {}) {
    const { room } = this;
    const now = Date.now();
    if (!auto) room.lastActionAt = now;
    room.fullDeadline = null;
    this.updateTimer(now, undefined, auto);
    await this.persist();
    this.broadcast();
    await this.recordResult();
  }

  async recordResult() {
    const { room } = this;
    if (room.recorded || room.game?.phase !== 'gameover') return;
    const results = room.game.result.ranking.map((r) => ({
      name: room.game.players[r.player].name,
      win: r.player === room.game.result.winner,
      assets: r.assets,
    }));
    try {
      await this.env.BOARD.get(this.env.BOARD.idFromName('global')).record(room.gameId, results);
      room.recorded = true;
      await this.persist();
    } catch (error) {
      console.error('leaderboard record failed', error);
    }
  }

  // ───────── 타이머와 정리 ─────────

  /** 아무도 없으면 타이머를 멈추고, 차례인 사람이 없으면 짧게 잡는다 */
  updateTimer(now, except, auto = false) {
    const { room } = this;
    const { game } = room;
    const online = this.connectedTokens(except);
    if (!game || game.phase === 'gameover' || online.size === 0) {
      room.deadline = null;
      room.fullDeadline = null;
      return;
    }
    if (!room.fullDeadline) {
      const sameTurnFollowup = auto && (game.phase === 'action' || game.phase === 'end' || game.phase === 'debt');
      room.fullDeadline = now + (sameTurnFollowup ? FOLLOWUP_MS : TURN_MS);
    }
    const present = online.has(room.members[game.turn]?.token);
    if (present) {
      room.deadline = Math.max(room.fullDeadline, now + 3_000);
    } else {
      const away = Math.min(room.fullDeadline, now + AWAY_MS);
      // 이미 짧게 잡혀 있으면 다른 사람이 드나들어도 늦추지 않는다
      room.deadline = room.deadline && room.deadline > now && room.deadline < away ? room.deadline : away;
    }
  }

  async persist() {
    const { room } = this;
    await this.ctx.storage.put('room', room);
    const cleanup = room.lastActionAt + IDLE_MS;
    await this.ctx.storage.setAlarm(room.deadline ? Math.min(room.deadline, cleanup) : cleanup);
  }

  async alarm() {
    const { room } = this;
    if (!room) return;
    const now = Date.now();
    if (now >= room.lastActionAt + IDLE_MS) {
      for (const ws of this.ctx.getWebSockets()) this.drop(ws, '오래 쉬어서 방이 정리됐어요.', CLOSE_GONE);
      this.room = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    if (room.deadline && now >= room.deadline - 50) {
      const action = room.game && timeoutAction(room.game);
      if (action) {
        room.game = applyAction(room.game, action);
        await this.afterAction({ auto: true });
        return;
      }
    }
    await this.persist();
  }

  // ───────── 전송 ─────────

  send(ws, data) {
    try {
      ws.send(JSON.stringify(data));
    } catch {
      // 닫히는 중인 소켓
    }
  }

  drop(ws, message, code) {
    this.send(ws, { type: 'error', message, fatal: true });
    try {
      ws.close(code, 'closed');
    } catch {
      // 이미 닫힌 경우
    }
  }

  broadcast(except) {
    const { room } = this;
    const online = this.connectedTokens(except);
    const view = {
      type: 'room',
      code: room.code,
      settings: room.settings,
      host: this.hostIndex(online),
      members: room.members.map((m) => ({ name: m.name, color: m.color, connected: online.has(m.token) })),
      game: room.game && publicState(room.game),
      deadline: room.deadline,
      now: Date.now(),
    };
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const you = this.indexOf(this.tokenOf(ws));
      if (you !== -1) this.send(ws, { ...view, you });
    }
  }
}
