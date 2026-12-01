// 실행 중인 로컬 서버(npm run dev)에 대한 통합 점검. 계정·게임·개발자 메뉴를 실제 요청으로 확인한다
//   node scripts/simulate.mjs [http://localhost:8787] [--timers]
// 관리자 항목은 .dev.vars의 ADMIN_KEY를 읽어 확인한다
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CLIENT_VERSION } from '../src/game/version.js';

const base = process.argv.slice(2).find((a) => a.startsWith('http')) ?? 'http://localhost:8787';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname)) {
  console.error('시험 계정과 기록이 남으므로 로컬 서버에서만 실행합니다.');
  process.exit(1);
}
const checkTimers = process.argv.includes('--timers');
const wsBase = base.replace(/^http/, 'ws');
const run = randomBytes(2).toString('hex'); // 다시 실행해도 닉네임이 겹치지 않게
const password = randomBytes(9).toString('hex');
const adminKey = /^ADMIN_KEY=(.+)$/m.exec(readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8'))?.[1].trim();
assert.ok(adminKey, '.dev.vars에 ADMIN_KEY가 필요합니다');

const step = (text) => console.log(`✔ ${text}`);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(path, { body, cookie, origin = base } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined && origin) headers.Origin = origin;
  const response = await fetch(`${base}/api/${path}`, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json().catch(() => null), cookie: response.headers.get('set-cookie') };
}

/** 성공해야 하는 요청 */
async function must(path, options) {
  const result = await request(path, options);
  assert.equal(result.status, 200, `${path}: ${result.status} ${JSON.stringify(result.data)}`);
  return result.data;
}

async function register(nickname) {
  const result = await request('register', { body: { nickname, password } });
  assert.equal(result.status, 200, `가입 ${nickname}: ${JSON.stringify(result.data)}`);
  assert.match(result.cookie, /HttpOnly; SameSite=Strict/);
  const cookie = result.cookie.split(';')[0];
  const me = await must('me', { cookie });
  return { cookie, id: me.id, nickname };
}

function client(code, user, join = {}, { hold = false } = {}) {
  const ws = new WebSocket(`${wsBase}/ws/${code}`, { headers: { Cookie: user.cookie, Origin: base } });
  const me = { ws, user, view: null, errors: [], announcements: [], closed: null, waiters: [] };
  const wake = () => me.waiters.splice(0).forEach((check) => check());
  me.join = () => ws.send(JSON.stringify({ type: 'JOIN', v: CLIENT_VERSION, ...join }));
  me.opened = new Promise((resolve) => ws.addEventListener('open', resolve));
  if (!hold) ws.addEventListener('open', () => me.join());
  ws.addEventListener('message', (event) => {
    if (event.data === 'pong') return;
    const data = JSON.parse(event.data);
    if (data.type === 'room') me.view = data;
    if (data.type === 'announce') me.announcements.push(data.message);
    if (data.type === 'error') me.errors.push(data);
    wake();
  });
  ws.addEventListener('close', (event) => {
    me.closed = event.code;
    wake();
  });
  me.send = (message) => ws.send(JSON.stringify({ v: CLIENT_VERSION, ...message }));
  me.until = (condition, label, ms = 5000) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`시간 초과: ${label} ${JSON.stringify(me.errors.at(-1) ?? '')}`)), ms);
      const check = () => {
        if (!condition()) return me.waiters.push(check);
        clearTimeout(timer);
        resolve(me);
      };
      check();
    });
  return me;
}

async function createRoom(host, settings) {
  return (await must('room', { cookie: host.cookie, body: { ...settings, v: CLIENT_VERSION } })).code;
}

async function joinAll(code, users) {
  const clients = [];
  for (const user of users) {
    const c = client(code, user);
    await c.until(() => c.view, '입장');
    clients.push(c);
  }
  await clients[0].until(() => clients[0].view.members.length === users.length, '전원 입장');
  return clients;
}

async function startGame(clients) {
  clients[0].send({ type: 'START' });
  await Promise.all(clients.map((c) => c.until(() => c.view?.game, '게임 시작')));
}

async function playToEnd(clients) {
  let turns = 0;
  while (clients[0].view.game.phase !== 'gameover') {
    const { game } = clients[0].view;
    const actor = clients[game.turn];
    await actor.until(() => actor.view.game.seq === game.seq, '동기화');
    let type = { roll: 'ROLL', island: 'ROLL', bike: 'ROLL', debt: 'AUTO_SELL' }[game.phase];
    if (game.phase === 'action') type = game.action.kind.toUpperCase(); // buy, build, acquire
    if (game.phase === 'end') type = game.again ? 'ROLL' : 'END';
    actor.send({ type, target: game.action?.targets?.[0] });
    await clients[0].until(() => clients[0].view.game.seq > game.seq, `${type} 처리`);
    assert.ok(++turns < 3000);
  }
  return turns;
}

// ───────── 정적 자산, 계정 ─────────

for (const path of ['/', '/game.html?local=1', '/admin.html', '/game.js', '/admin.js', '/admin.css', '/style.css',
  '/tiles-ahead.js', '/sidebar.js', '/wardrobe.js', '/avatar3d.js', '/assets/avatar.glb', '/card-text.js', '/shared/rules.js', '/shared/tiles.js', '/shared/rng.js', '/shared/version.js']) {
  assert.equal((await fetch(base + path)).status, 200, path);
}
assert.equal((await request('me')).status, 401);
assert.equal((await request('room', { body: {} })).status, 401);
assert.equal((await request('register', { body: { nickname: 'x', password }, origin: null })).status, 403);
assert.equal((await request('register', { body: { nickname: 'x', password }, origin: 'https://evil.example' })).status, 403);
step('정적 자산, 로그인 필수, 다른 출처 차단');

const players = [];
for (let i = 0; i < 9; i++) players.push(await register(`손님${i}_${run}`));
assert.equal((await request('register', { body: { nickname: players[0].nickname, password } })).status, 409);
assert.equal((await request('register', { body: { nickname: '관리자123', password } })).status, 400);
assert.equal((await request('login', { body: { nickname: players[0].nickname, password: `${password}x` } })).status, 401);
await must('login', { body: { nickname: players[0].nickname, password } });
step('가입·로그인, 중복·사칭 닉네임·틀린 비밀번호 거절');

const victim = await register(`잠금_${run}`);
let locked = 0;
for (let i = 0; i < 10; i++) {
  const r = await request('login', { body: { nickname: victim.nickname, password: 'wrong-password' } });
  if (r.status === 429) locked++;
}
assert.ok(locked >= 1);
step('로그인 실패가 반복되면 잠금');

const admin = await register(`운영${run}`);
for (const path of ['admin/overview', 'admin/users', 'admin/insights', 'admin/system', 'admin/feedback']) {
  assert.equal((await request(path, { cookie: admin.cookie })).status, 403, path);
}
assert.equal((await request('admin/maintenance', { cookie: admin.cookie, body: { on: true } })).status, 403);
assert.equal((await request('admin/claim', { cookie: admin.cookie, body: { key: 'not-the-key-123456' } })).status, 403);
await must('admin/claim', { cookie: admin.cookie, body: { key: adminKey } });
assert.equal((await must('me', { cookie: admin.cookie })).isAdmin, true);
const asAdmin = (path, body) => must(`admin/${path}`, { cookie: admin.cookie, body });
step('관리자 API는 키 인증 전에는 거절');

// ───────── 게임 ─────────

const forged = await fetch(`${base}/api/me`, { headers: { 'x-user': JSON.stringify({ id: admin.id, isAdmin: true }) } });
assert.equal(forged.status, 401);

const nobody = client('ZZZZ', players[0]);
await nobody.until(() => nobody.errors.length, '없는 방');
assert.equal(nobody.errors[0].fatal, true);

const code = await createRoom(players[0], { maxPlayers: 8, maxRounds: 5 });
const clients = await joinAll(code, players.slice(0, 8));
const ninth = client(code, players[8]);
await ninth.until(() => ninth.errors.length, '9번째 거절');
assert.match(ninth.errors[0].message, /가득/);
step(`방 ${code}에 8명 입장, 9번째는 거절`);

let overview = await asAdmin('overview');
const listed = overview.rooms.find((r) => r.code === code);
assert.equal(listed.members.filter((m) => m.connected).length, 8);
assert.ok(overview.online >= 8);
const sent = await asAdmin('announce', { message: `점검 예정 ${run}` });
assert.ok(sent.online >= 8);
await clients[5].until(() => clients[5].announcements.includes(`점검 예정 ${run}`), '공지 수신');
step('운영 현황에 방과 접속자가 보이고 공지가 전달됨');

clients[1].send({ type: 'START' });
await clients[1].until(() => clients[1].errors.length, '방장 아닌 사람의 시작 거절');
await startGame(clients);
assert.deepEqual(clients.map((c) => c.view.you), [0, 1, 2, 3, 4, 5, 6, 7]);
for (const secret of ['seed', 'rng', 'deck']) assert.ok(!(secret in clients[0].view.game), secret);
assert.ok(!JSON.stringify(clients[1].view).includes('userId'));
clients[3].errors.length = 0;
clients[3].send({ type: 'ROLL' });
await clients[3].until(() => clients[3].errors.length, '남의 차례 거절');
step('방장만 시작, 비밀값 미전송, 남의 차례 거절');

clients[2].ws.close();
await clients[0].until(() => clients[0].view.members[2].connected === false, '끊김 표시');
clients[2] = client(code, players[2]);
await clients[2].until(() => clients[2].view?.game, '재접속');
assert.equal(clients[2].view.you, 2);
step('같은 계정으로 같은 자리에 재접속');

const turns = await playToEnd(clients);
const { result, players: seats } = clients[0].view.game;
const winnerName = seats[result.winner].name;
await wait(500);
const { top } = await must('leaderboard');
assert.ok(top.some((r) => r.name === winnerName && r.wins >= 1), '리더보드 기록');
assert.equal((await must('me', { cookie: players[0].cookie })).games, 1);
step(`8인 게임 완료: ${turns}번 행동, 우승 ${winnerName}, 전적 반영`);

const insights = await asAdmin('insights');
assert.ok(insights.totals.finished >= 1 && insights.totals.started >= 1);
assert.ok(insights.tiles.reduce((s, t) => s + t.buys, 0) > 0, '구매 집계');
assert.ok(insights.reasons.length > 0);
assert.equal(insights.seats.length >= 8, true);
assert.equal(insights.trend.length, 14);
assert.ok(insights.trend.at(-1).signups >= 11 && insights.trend.at(-1).active >= 11);
step('인사이트에 판·칸·순서·일별 집계');

clients[0].send({ type: 'REMATCH' });
await Promise.all(clients.map((c) => c.until(() => !c.view.game, '다시 하기')));
for (const c of clients) c.send({ type: 'LEAVE' });
await wait(500);
step('같은 방에서 다시 하기');

// ───────── 건의 ─────────

await must('feedback', { cookie: players[1].cookie, body: { category: 'bug', body: `버그 제보 ${run}` } });
assert.equal((await request('feedback', { cookie: players[1].cookie, body: { category: 'x', body: '다섯 글자 이상' } })).status, 400);
const open = await must('admin/feedback?done=0', { cookie: admin.cookie });
const entry = open.find((f) => f.body === `버그 제보 ${run}`);
assert.equal(entry.nickname, players[1].nickname);
await asAdmin('feedback/update', { id: entry.id, reply: '고칠게요', done: true });
const mine = await must('feedback', { cookie: players[1].cookie });
assert.equal(mine[0].reply, '고칠게요');
assert.equal(mine[0].done, true);
await asAdmin('feedback/delete', { id: entry.id });
step('건의 작성 → 답변·처리 → 삭제');

// ───────── 점검, 버전, 강제 종료 ─────────

await asAdmin('maintenance', { on: true, message: '시험 점검' });
const blocked = await request('room', { cookie: players[0].cookie, body: { v: CLIENT_VERSION } });
assert.equal(blocked.status, 503);
assert.match(blocked.data.error, /시험 점검/);
const adminRoom = await createRoom(admin, {});
const refused = client(adminRoom, players[0]);
await refused.until(() => refused.errors.length, '점검 중 입장 거절');
assert.match(refused.errors[0].message, /점검/);
await asAdmin('maintenance', { on: false });
step('점검 모드: 일반 유저는 막고 관리자는 허용');

await asAdmin('min-version', { version: CLIENT_VERSION });
assert.equal((await request('room', { cookie: players[0].cookie, body: { v: CLIENT_VERSION - 1 } })).status, 503);
assert.equal((await request('admin/min-version', { cookie: admin.cookie, body: { version: CLIENT_VERSION + 1 } })).status, 400);
await asAdmin('min-version', { version: 0 });
step('최소 버전보다 낮으면 거절, 서버 버전보다 높게는 설정 불가');

const [inside] = await joinAll(adminRoom, [players[0]]);
await asAdmin('rooms/close', { code: adminRoom });
await inside.until(() => inside.errors.some((e) => e.fatal), '강제 종료');
overview = await asAdmin('overview');
assert.ok(!overview.rooms.some((r) => r.code === adminRoom));
step('방 강제 종료');

// ───────── 유저 관리 ─────────

const found = await must(`admin/users?q=${encodeURIComponent(players[3].nickname)}`, { cookie: admin.cookie });
assert.deepEqual(found.map((u) => u.id), [players[3].id]);
assert.equal((await must('admin/users?q=%25', { cookie: admin.cookie })).length, 0);

const banRoom = await createRoom(players[0], { maxRounds: 30 });
const banClients = await joinAll(banRoom, [players[0], players[3], players[4]]);
await startGame(banClients);
// 정지 전에 소켓만 열어 두고, 정지 뒤에 입장을 시도한다
const sneakRoom = await createRoom(players[0], {});
const sneak = client(sneakRoom, players[3], {}, { hold: true });
await sneak.opened;
await asAdmin('users/ban', { userId: players[3].id, reason: '시험 정지' });
await banClients[1].until(() => banClients[1].errors.some((e) => e.fatal), '정지된 사람 내보내기');
await banClients[0].until(() => banClients[0].view.game.players[1].bankrupt, '게임 중 정지 → 기권');
assert.equal((await request('me', { cookie: players[3].cookie })).status, 401);
const denied = await request('login', { body: { nickname: players[3].nickname, password } });
assert.equal(denied.status, 403);
assert.match(denied.data.error, /시험 정지/);
sneak.join();
await sneak.until(() => sneak.errors.length || sneak.view, '미리 연 소켓의 입장');
assert.equal(sneak.view, null, '정지된 계정이 미리 열어 둔 소켓으로 입장함');
await asAdmin('rooms/close', { code: sneakRoom });
step('정지 전에 열어 둔 소켓으로도 입장할 수 없음');
await asAdmin('users/unban', { userId: players[3].id });
await must('login', { body: { nickname: players[3].nickname, password } });
await asAdmin('rooms/close', { code: banRoom });
step('정지: 즉시 로그아웃·기권, 해제하면 다시 로그인');

await asAdmin('users/rename', { userId: players[4].id, nickname: `새이름${run}` });
await must('login', { body: { nickname: `새이름${run}`, password } });
await asAdmin('users/record', { userId: players[4].id, games: 99, wins: 98, bestAssets: 1234 });
assert.ok((await must('leaderboard')).top.some((r) => r.name === `새이름${run}` && r.wins === 98));
assert.equal((await request('admin/users/record', { cookie: admin.cookie, body: { userId: players[4].id, games: 1, wins: 2, bestAssets: 0 } })).status, 400);
await asAdmin('users/record', { userId: players[4].id, games: 0, wins: 0, bestAssets: 0 });
step('닉네임 변경, 전적 수정');

for (const action of ['ban', 'delete']) {
  const self = await request(`admin/users/${action}`, { cookie: admin.cookie, body: { userId: admin.id, confirm: admin.nickname } });
  assert.equal(self.status, 409, action);
}
assert.equal((await request('admin/users/delete', { cookie: admin.cookie, body: { userId: players[8].id, confirm: '틀림' } })).status, 400);
await asAdmin('users/delete', { userId: players[8].id, confirm: players[8].nickname });
assert.equal((await request('me', { cookie: players[8].cookie })).status, 401);
assert.equal((await request('login', { body: { nickname: players[8].nickname, password } })).status, 401);
step('삭제는 닉네임 확인 필요, 자기 계정은 불가');

const system = await must('admin/system', { cookie: admin.cookie });
assert.ok(system.log.length >= 8);
assert.ok(!JSON.stringify(system).includes(adminKey), '관리자 키 노출');
step('시스템 정보와 작업 기록 (비밀값 미노출)');

await must('logout', { cookie: players[1].cookie, body: {} });
assert.equal((await request('me', { cookie: players[1].cookie })).status, 401);
step('로그아웃');

// ───────── 타이머 ─────────

if (checkTimers) {
  const timerCode = await createRoom(players[5], { maxPlayers: 2 });
  const [a, b] = await joinAll(timerCode, [players[5], players[6]]);
  await startGame([a, b]);
  const left = b.view.deadline - b.view.now;
  assert.ok(left > 28_000 && left <= 30_000, `턴 제한 ${left}`);
  const seq = b.view.game.seq;
  await b.until(() => b.view.game.seq > seq, '30초 자동 행동', 36_000);
  step('30초 무응답이면 자동으로 주사위');

  // 자동으로 굴린 것이 더블이면 같은 사람이 30초를 더 받으므로 넉넉히 기다린다
  await b.until(() => b.view.game.turn === 1, '자동 턴 종료', 150_000);
  step('후속 선택도 자동 처리되어 턴이 넘어감');

  const before = b.view.game.seq;
  b.ws.close();
  await a.until(() => a.view.members[1].connected === false, '끊김');
  const away = a.view.deadline - a.view.now;
  assert.ok(away <= 8_000, `끊긴 사람 제한 ${away}`);
  await a.until(() => a.view.game.seq > before, '끊긴 사람 자동 행동', 12_000);
  step('차례인 사람이 끊기면 8초 안에 자동 진행');
  await asAdmin('rooms/close', { code: timerCode });
}

console.log('모든 통합 점검 통과');
process.exit(0);
