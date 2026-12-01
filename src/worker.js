// 라우팅: /api/*, /ws/:roomId. 그 외는 정적 자산
import { Room } from './room.js';
import { Board } from './hub.js';
import { AUTH, sha256Hex } from './accounts.js';
import { normalizeSettings } from './game/tiles.js';

export { Room, Board };

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_PATTERN = new RegExp(`^[${CODE_LETTERS}]{4}$`);
const MAX_BODY = 4096;

const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const errorJson = (status, error) => json({ error }, status);
const valueOf = (result) => (result.ok ? json(result.value ?? { ok: true }) : errorJson(result.status, result.error));

const board = (env) => env.BOARD.get(env.BOARD.idFromName('global'));

function readToken(request) {
  return /(?:^|;\s*)session=([0-9a-f]{64})(?:;|$)/.exec(request.headers.get('Cookie') ?? '')?.[1] ?? null;
}

function sessionCookie(url, token, maxAgeSeconds) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSeconds}${secure}`;
}

/** 다른 사이트에서 보낸 요청(CSRF, 웹소켓 가로채기)을 막는다 */
function sameOrigin(request, url) {
  try {
    return new URL(request.headers.get('Origin')).host === url.host;
  } catch {
    return false;
  }
}

async function readBody(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) return {};
  try {
    const body = JSON.parse(text || '{}');
    return body && typeof body === 'object' ? body : {};
  } catch {
    return {};
  }
}

function randomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join('');
}

async function createRoom(env, user, body) {
  const blocked = await board(env).gate({ isAdmin: user.isAdmin, version: body.v });
  if (blocked) return errorJson(503, blocked);
  const settings = normalizeSettings(body);
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = randomCode();
    if (await env.ROOM.get(env.ROOM.idFromName(code)).create(code, settings)) return json({ code });
  }
  return errorJson(503, '방을 만들지 못했어요. 다시 시도해 주세요.');
}

/** 관리자 전용 API. 권한 확인은 호출하는 쪽에서 끝냈다 */
async function handleAdmin(request, hub, url, admin) {
  const route = `${request.method} ${url.pathname.slice('/api/admin/'.length)}`;
  if (request.method === 'GET') {
    if (route === 'GET overview') return json(await hub.adminOverview());
    if (route === 'GET insights') return json(await hub.adminInsights());
    if (route === 'GET users') return json(await hub.adminUsers(url.searchParams.get('q') ?? ''));
    if (route === 'GET feedback') return json(await hub.adminFeedback(url.searchParams.get('done') === '1'));
    if (route === 'GET system') return json(await hub.adminSystem());
    return errorJson(404, '없는 API예요.');
  }
  const b = await readBody(request);
  const actions = {
    'POST maintenance': () => hub.adminMaintenance(admin.id, b.on, b.message),
    'POST announce': () => hub.adminAnnounce(admin.id, b.message),
    'POST min-version': () => hub.adminMinVersion(admin.id, b.version),
    'POST rooms/close': () => hub.adminCloseRoom(admin.id, b.code),
    'POST users/ban': () => hub.adminBan(admin.id, b.userId, b.reason),
    'POST users/unban': () => hub.adminUnban(admin.id, b.userId),
    'POST users/delete': () => hub.adminDeleteUser(admin.id, b.userId, b.confirm),
    'POST users/rename': () => hub.adminRename(admin.id, b.userId, b.nickname),
    'POST users/record': () => hub.adminSetRecord(admin.id, b.userId, b.games, b.wins, b.bestAssets),
    'POST feedback/update': () => hub.adminUpdateFeedback(admin.id, b.id, b.reply, b.done),
    'POST feedback/delete': () => hub.adminDeleteFeedback(admin.id, b.id),
  };
  return Object.hasOwn(actions, route) ? valueOf(await actions[route]()) : errorJson(404, '없는 API예요.');
}

async function handleApi(request, env, url) {
  const route = `${request.method} ${url.pathname}`;
  if (request.method !== 'GET' && !sameOrigin(request, url)) return errorJson(403, '허용되지 않은 출처예요.');
  const hub = board(env);

  if (route === 'GET /api/leaderboard') return json({ top: await hub.top() });
  if (route === 'GET /api/status') return json(await hub.status());

  const token = readToken(request);
  if (route === 'POST /api/register' || route === 'POST /api/login') {
    const { nickname, password } = await readBody(request);
    let result;
    if (route === 'POST /api/register') {
      const ip = request.headers.get('CF-Connecting-IP');
      // IP는 해시로만 잠깐 보관한다. 로컬 개발에는 제한을 두지 않는다
      const ipKey = ip && ip !== '127.0.0.1' && ip !== '::1' ? await sha256Hex(ip) : null;
      result = await hub.register(nickname, password, ipKey);
    } else {
      result = await hub.login(nickname, password);
    }
    if (!result.ok) return errorJson(result.status, result.error);
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(url, result.value, AUTH.sessionMs / 1000) });
  }
  if (route === 'POST /api/logout') {
    if (token) await hub.logout(token);
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(url, '', 0) });
  }

  const user = token ? await hub.authenticate(token) : null;
  if (!user) return errorJson(401, '로그인이 필요해요.');

  if (route === 'GET /api/me') return json(await hub.me(user.id));
  if (route === 'POST /api/room') return createRoom(env, user, await readBody(request));
  if (route === 'GET /api/feedback') return json(await hub.myFeedback(user.id));
  if (route === 'POST /api/feedback') {
    const { category, body } = await readBody(request);
    return valueOf(await hub.sendFeedback(user.id, category, body));
  }
  if (route === 'POST /api/admin/claim') {
    const { key } = await readBody(request);
    return valueOf(await hub.claimAdmin(user.id, key));
  }
  if (url.pathname.startsWith('/api/admin/')) {
    if (!user.isAdmin) return errorJson(403, '관리자만 할 수 있어요.');
    return handleAdmin(request, hub, url, user);
  }
  return errorJson(404, '없는 API예요.');
}

/** 로그인을 확인한 뒤 방 Durable Object로 웹소켓을 넘긴다 */
async function handleSocket(request, env, url) {
  const code = url.pathname.slice('/ws/'.length).toUpperCase();
  if (!CODE_PATTERN.test(code)) return errorJson(400, '방 코드가 올바르지 않아요.');
  if (request.headers.get('Upgrade') !== 'websocket') return errorJson(426, '웹소켓 요청이 필요해요.');
  if (!sameOrigin(request, url)) return errorJson(403, '허용되지 않은 출처예요.');
  const token = readToken(request);
  const user = token ? await board(env).authenticate(token) : null;
  if (!user) return errorJson(401, '로그인이 필요해요.');

  const forwarded = new Request(request);
  // 클라이언트가 같은 이름의 헤더를 보냈더라도 덮어쓴다
  forwarded.headers.set('x-user', encodeURIComponent(JSON.stringify(user)));
  return env.ROOM.get(env.ROOM.idFromName(code)).fetch(forwarded);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) return await handleApi(request, env, url);
      if (url.pathname.startsWith('/ws/')) return await handleSocket(request, env, url);
    } catch (error) {
      console.error(error);
      return errorJson(500, '서버 오류가 발생했어요.');
    }
    return env.ASSETS.fetch(request);
  },
};
