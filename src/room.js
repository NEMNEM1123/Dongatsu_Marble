// Durable Object: 방 하나 = 게임 하나. 게임 상태의 단일 진실 원천
import { DurableObject } from 'cloudflare:workers';
import { createGame, applyAction, publicState, timeoutAction, resign, RuleError } from './game/rules.js';
import { PLAYER_COLORS, normalizeSettings } from './game/tiles.js';
import { normalizeLook } from './game/looks.js';
import { newMatchStats, trackStats, summarizeMatch } from './insights.js';
import { chatContent, allowChat, CHAT_HISTORY } from './chat.js';

const TURN_MS = 30_000;
const FOLLOWUP_MS = 10_000; // 시간 초과 뒤 이어지는 선택
const AWAY_MS = 8_000; // 차례인 사람이 끊긴 경우 (새로고침할 여유)
const IDLE_MS = 2 * 60 * 60 * 1000;
const MAX_MESSAGE = 1024;
const CLOSE_REPLACED = 4001;
const CLOSE_GONE = 4004;

const GAME_ACTIONS = new Set(['ROLL', 'PAY_ISLAND', 'USE_ESCAPE', 'BIKE', 'BUY', 'BUILD', 'ACQUIRE', 'TARGET', 'PASS', 'END', 'SELL', 'AUTO_SELL']);

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    this.messages = 0; // 요청량 추정용. 객체가 잠들면 사라져도 괜찮다
    this.reported = '';
    this.chat = []; // 최근 대화. 게임 상태와 따로 저장한다
    this.chatTimes = new Map(); // 계정별 보낸 시각 (도배 방지)
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get('room')) ?? null;
      this.chat = (await ctx.storage.get('chat')) ?? [];
    });
    // 핑은 객체를 깨우지 않고 응답한다
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async create(code, settings) {
    if (this.room) return false;
    this.room = {
      code,
      settings: normalizeSettings(settings),
      members: [], // { userId, name, color, look }. 게임 중에는 순서가 플레이어 번호와 같다
      host: null, // 방장 userId
      createdAt: Date.now(),
      game: null,
      gameId: null,
      stats: null,
      recorded: false,
      deadline: null,
      fullDeadline: null,
      lastActionAt: Date.now(),
    };
    await this.persist();
    return true;
  }

  /** Worker가 로그인을 확인하고 x-user 헤더를 붙여 보낸다 */
  async fetch(request) {
    const user = JSON.parse(decodeURIComponent(request.headers.get('x-user')));
    const [client, server] = Object.values(new WebSocketPair());
    if (!this.room) {
      server.accept();
      server.send(JSON.stringify({ type: 'error', message: '없는 방이에요. 코드를 확인해 주세요.', fatal: true }));
      server.close(CLOSE_GONE, 'no room');
    } else {
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ user, joined: false });
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  // ───────── 웹소켓 (Hibernation API) ─────────

  async webSocketMessage(ws, raw) {
    if (!this.room) return this.drop(ws, '방이 사라졌어요.', CLOSE_GONE);
    this.messages += 1;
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
    if (!this.room || this.userOf(ws) === null) return;
    this.updateTimer(Date.now(), ws);
    await this.persist(ws);
    this.broadcast(ws);
  }

  /** 방에 들어온 소켓의 계정 번호 */
  userOf(ws) {
    const attached = ws.deserializeAttachment();
    return attached?.joined ? attached.user.id : null;
  }

  connectedUsers(except) {
    return new Set(
      this.ctx
        .getWebSockets()
        .filter((s) => s !== except && s.readyState === WebSocket.OPEN)
        .map((s) => this.userOf(s))
        .filter((id) => id !== null),
    );
  }

  indexOf(userId) {
    return this.room.members.findIndex((m) => m.userId === userId);
  }

  hub() {
    return this.env.BOARD.get(this.env.BOARD.idFromName('global'));
  }

  // ───────── 입장 ─────────

  async join(ws, msg) {
    const attached = ws.deserializeAttachment();
    if (!attached?.user) return;
    const { user } = attached;
    // 점검 중이어도 이미 자리가 있는 사람은 돌아올 수 있다
    const returning = this.indexOf(user.id) !== -1;
    const blocked = await this.hub().gate({ userId: user.id, isAdmin: user.isAdmin || returning, version: msg.v });
    const { room } = this;
    if (!room) return this.drop(ws, '방이 사라졌어요.', CLOSE_GONE);
    if (blocked) return this.drop(ws, blocked, CLOSE_GONE);

    let index = this.indexOf(user.id);
    if (index === -1) {
      if (room.game) return this.drop(ws, '이미 게임이 시작된 방이에요.', CLOSE_GONE);
      if (room.members.length >= room.settings.maxPlayers) {
        const online = this.connectedUsers();
        const away = room.members.findIndex((m) => !online.has(m.userId));
        if (away === -1) return this.drop(ws, '방이 가득 찼어요.', CLOSE_GONE);
        room.members.splice(away, 1);
      }
      room.members.push({ userId: user.id, name: user.nickname, color: this.freeColor(msg.color), look: normalizeLook(msg.look) });
      index = room.members.length - 1;
    } else if (!room.game && msg.look) {
      // 대기실에 다시 들어오면 그사이 옷장에서 바꾼 모습을 반영한다
      room.members[index].look = normalizeLook(msg.look);
    }

    for (const other of this.ctx.getWebSockets()) {
      if (other !== ws && this.userOf(other) === user.id) {
        other.serializeAttachment(null);
        other.close(CLOSE_REPLACED, 'replaced');
      }
    }
    ws.serializeAttachment({ user, joined: true });
    if (this.indexOf(room.host) === -1) room.host = room.members[index].userId;
    room.lastActionAt = Date.now();
    this.updateTimer(Date.now());
    await this.persist();
    this.broadcast();
    this.send(ws, { type: 'chatLog', entries: this.chat });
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
    return members.findIndex((m) => online.has(m.userId));
  }

  // ───────── 행동 ─────────

  async handle(ws, msg) {
    const { room } = this;
    const userId = this.userOf(ws);
    const me = userId === null ? -1 : this.indexOf(userId);
    if (me === -1) throw new RuleError('먼저 방에 들어와 주세요.');
    const isHost = () => this.hostIndex(this.connectedUsers()) === me;

    // 대화는 게임과 타이머를 건드리지 않는다
    if (msg.type === 'CHAT' || msg.type === 'EMOTE') {
      await this.say(userId, me, msg);
      return;
    }

    if (GAME_ACTIONS.has(msg.type)) {
      if (!room.game) throw new RuleError('아직 게임 전이에요.');
      room.game = applyAction(room.game, { type: msg.type, to: msg.to, tile: msg.tile, levels: msg.levels, target: msg.target }, me);
      trackStats(room.stats, room.game.events);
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

      case 'LOOK':
        if (room.game) throw new RuleError('게임 중에는 바꿀 수 없어요.');
        room.members[me].look = normalizeLook(msg.look);
        break;

      case 'SETTINGS':
        if (room.game || !isHost()) throw new RuleError('방장만 바꿀 수 있어요.');
        room.settings = normalizeSettings(msg.settings);
        if (room.settings.maxPlayers < room.members.length) room.settings.maxPlayers = room.members.length;
        break;

      case 'START':
        await this.startGame(ws, userId, msg.v);
        break;

      case 'REMATCH': {
        if (room.game?.phase !== 'gameover' || !isHost()) throw new RuleError('게임이 끝난 뒤 방장만 할 수 있어요.');
        const online = this.connectedUsers();
        room.members = room.members.filter((m) => online.has(m.userId));
        room.game = null;
        break;
      }

      case 'LEAVE':
        if (!room.game) {
          room.members.splice(me, 1);
          ws.serializeAttachment(null);
          ws.close(1000, 'left');
        } else if (this.isAlive(me)) {
          this.forfeit(me);
        } else {
          return; // 바뀌는 게 없으면 타이머도 건드리지 않는다
        }
        break;

      default:
        throw new RuleError('알 수 없는 요청이에요.');
    }
    await this.afterAction();
  }

  async say(userId, seat, msg) {
    const content = chatContent(msg);
    if (!content) throw new RuleError('보낼 수 없는 내용이에요.');
    const now = Date.now();
    const times = allowChat(this.chatTimes.get(userId), now);
    if (!times) throw new RuleError('조금 천천히 보내 주세요.');
    this.chatTimes.set(userId, times);
    const { name, color } = this.room.members[seat];
    // 이름과 색은 서버가 붙인다. seat는 게임 중에는 플레이어 번호
    const entry = { id: (this.chat.at(-1)?.id ?? 0) + 1, seat, name, color, ...content };
    this.chat = [...this.chat, entry].slice(-CHAT_HISTORY);
    for (const ws of this.ctx.getWebSockets()) {
      if (this.userOf(ws) !== null) this.send(ws, { type: 'chat', entry });
    }
    await this.ctx.storage.put('chat', this.chat);
  }

  async startGame(ws, userId, version) {
    const blocked = await this.hub().gate({ userId, isAdmin: ws.deserializeAttachment().user.isAdmin, version });
    if (blocked) throw new RuleError(blocked);
    // 확인하는 사이에 방이 바뀌었을 수 있으니 여기서부터 다시 검사한다
    const { room } = this;
    const online = this.connectedUsers();
    if (!room || room.game || this.hostIndex(online) !== this.indexOf(userId)) throw new RuleError('방장만 시작할 수 있어요.');
    const players = room.members.filter((m) => online.has(m.userId));
    if (players.length < 2) throw new RuleError('2명 이상이어야 시작할 수 있어요.');
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    room.game = createGame(players, room.settings, seed);
    room.members = players;
    room.gameId = crypto.randomUUID();
    room.stats = newMatchStats(Date.now());
    room.recorded = false;
    await this.hub().gameStarted();
  }

  isAlive(index) {
    const { game } = this.room;
    return game.phase !== 'gameover' && !game.players[index].bankrupt;
  }

  forfeit(index) {
    this.room.game = resign(this.room.game, index);
    trackStats(this.room.stats, this.room.game.events, 'resign');
  }

  async afterAction({ auto = false } = {}) {
    const { room } = this;
    if (!room) return;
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
    if (!room || room.recorded || room.game?.phase !== 'gameover') return;
    const summary = summarizeMatch(room.gameId, room.stats, room.game, room.members.map((m) => m.userId), Date.now());
    try {
      await this.hub().recordMatch(summary);
      room.recorded = true;
      await this.persist();
    } catch (error) {
      console.error('match record failed', error);
    }
  }

  // ───────── 개발자 메뉴가 부르는 것 ─────────

  summary(except) {
    const { room } = this;
    if (!room) return null;
    const online = this.connectedUsers(except);
    return {
      code: room.code,
      createdAt: room.createdAt,
      status: !room.game ? 'lobby' : room.game.phase === 'gameover' ? 'gameover' : 'playing',
      round: room.game?.round ?? 0,
      maxRounds: room.settings.maxRounds,
      members: room.members.map((m) => ({ userId: m.userId, name: m.name, connected: online.has(m.userId) })),
    };
  }

  announce(message) {
    if (!this.room) return 0;
    const sockets = this.ctx.getWebSockets().filter((s) => this.userOf(s) !== null);
    for (const ws of sockets) this.send(ws, { type: 'announce', message });
    return sockets.length;
  }

  async forceClose(message) {
    for (const ws of this.ctx.getWebSockets()) this.drop(ws, message, CLOSE_GONE);
    this.room = null;
    this.chat = [];
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  /** 정지·삭제된 계정을 내보낸다. 게임 중이면 기권 처리 */
  async kick(userId) {
    const { room } = this;
    if (!room) return;
    const index = this.indexOf(userId);
    if (index === -1) return;
    for (const ws of this.ctx.getWebSockets()) {
      if (this.userOf(ws) !== userId) continue;
      this.drop(ws, '이 계정은 더 이상 접속할 수 없어요.', CLOSE_GONE);
      ws.serializeAttachment(null);
    }
    if (!room.game) room.members.splice(index, 1);
    else if (this.isAlive(index)) this.forfeit(index);
    await this.afterAction();
  }

  // ───────── 타이머와 정리 ─────────

  /** 아무도 없으면 타이머를 멈추고, 차례인 사람이 없으면 짧게 잡는다 */
  updateTimer(now, except, auto = false) {
    const { room } = this;
    const { game } = room;
    const online = this.connectedUsers(except);
    if (!game || game.phase === 'gameover' || online.size === 0) {
      room.deadline = null;
      room.fullDeadline = null;
      return;
    }
    if (!room.fullDeadline) {
      const sameTurnFollowup = auto && (game.phase === 'action' || game.phase === 'end' || game.phase === 'debt');
      room.fullDeadline = now + (sameTurnFollowup ? FOLLOWUP_MS : TURN_MS);
    }
    const present = online.has(room.members[game.turn]?.userId);
    if (present) {
      room.deadline = Math.max(room.fullDeadline, now + 3_000);
    } else {
      const away = Math.min(room.fullDeadline, now + AWAY_MS);
      // 이미 짧게 잡혀 있으면 다른 사람이 드나들어도 늦추지 않는다
      room.deadline = room.deadline && room.deadline > now && room.deadline < away ? room.deadline : away;
    }
  }

  async persist(except) {
    const { room } = this;
    if (!room) return; // 그사이 방이 닫혔다
    await this.ctx.storage.put('room', room);
    const cleanup = room.lastActionAt + IDLE_MS;
    await this.ctx.storage.setAlarm(room.deadline ? Math.min(room.deadline, cleanup) : cleanup);
    await this.report(except);
  }

  /** 방 목록이 바뀐 경우에만 알린다. 실패해도 게임은 계속 */
  async report(except) {
    const info = this.summary(except);
    if (!info) return;
    const signature = JSON.stringify(info);
    if (signature === this.reported) return;
    this.reported = signature;
    const messages = this.messages;
    this.messages = 0;
    try {
      await this.hub().roomUpdate(info.code, info, messages);
    } catch (error) {
      console.error('room report failed', error);
    }
  }

  async alarm() {
    const { room } = this;
    if (!room) return;
    const now = Date.now();
    if (now >= room.lastActionAt + IDLE_MS) {
      await this.forceClose('오래 쉬어서 방이 정리됐어요.');
      await this.hub().roomClosed(room.code);
      return;
    }
    if (room.deadline && now >= room.deadline - 50) {
      const action = room.game && timeoutAction(room.game);
      if (action) {
        room.game = applyAction(room.game, action);
        trackStats(room.stats, room.game.events, 'timeout');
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
    if (!room) return;
    const online = this.connectedUsers(except);
    const view = {
      type: 'room',
      code: room.code,
      settings: room.settings,
      host: this.hostIndex(online),
      members: room.members.map((m) => ({ name: m.name, color: m.color, look: m.look, connected: online.has(m.userId) })),
      game: room.game && publicState(room.game),
      deadline: room.deadline,
      now: Date.now(),
    };
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const userId = this.userOf(ws);
      const you = userId === null ? -1 : this.indexOf(userId);
      if (you !== -1) this.send(ws, { ...view, you });
    }
  }
}
