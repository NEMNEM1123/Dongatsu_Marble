// 라우팅: /api/room, /api/leaderboard, /ws/:roomId. 그 외는 정적 자산
import { Room } from './room.js';
import { Board } from './leaderboard.js';
import { normalizeSettings } from './game/tiles.js';

export { Room, Board };

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_PATTERN = new RegExp(`^[${CODE_LETTERS}]{4}$`);

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

function randomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join('');
}

async function createRoom(request, env) {
  const body = await request.json().catch(() => ({}));
  const settings = normalizeSettings(body);
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = randomCode();
    const stub = env.ROOM.get(env.ROOM.idFromName(code));
    if (await stub.create(code, settings)) return json({ code });
  }
  return json({ error: '방을 만들지 못했어요. 다시 시도해 주세요.' }, 503);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/api/room' && request.method === 'POST') return createRoom(request, env);
    if (pathname === '/api/leaderboard' && request.method === 'GET') {
      return json({ top: await env.BOARD.get(env.BOARD.idFromName('global')).top() });
    }
    if (pathname.startsWith('/api/')) return json({ error: '없는 API예요.' }, 404);

    if (pathname.startsWith('/ws/')) {
      const code = pathname.slice(4).toUpperCase();
      if (!CODE_PATTERN.test(code)) return json({ error: '방 코드가 올바르지 않아요.' }, 400);
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: '웹소켓 요청이 필요해요.' }, 426);
      // 다른 사이트에서 몰래 붙는 것을 막는다
      const origin = request.headers.get('Origin');
      if (origin && new URL(origin).host !== url.host) return json({ error: '허용되지 않은 출처예요.' }, 403);
      return env.ROOM.get(env.ROOM.idFromName(code)).fetch(request);
    }

    return env.ASSETS.fetch(request);
  },
};
