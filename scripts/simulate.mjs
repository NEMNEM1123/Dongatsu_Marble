// 실행 중인 서버(npm run dev)에 8명이 접속해 한 판을 끝까지 진행하는 통합 점검
//   node scripts/simulate.mjs [http://localhost:8787] [--timers]
import assert from 'node:assert/strict';

const base = process.argv.slice(2).find((a) => a.startsWith('http')) ?? 'http://localhost:8787';
const checkTimers = process.argv.includes('--timers');
const wsBase = base.replace(/^http/, 'ws');

function client(code, join) {
  const ws = new WebSocket(`${wsBase}/ws/${code}`);
  const me = { ws, view: null, token: null, errors: [], closed: null, waiters: [] };
  const wake = () => me.waiters.splice(0).forEach((check) => check());
  ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'JOIN', ...join })));
  ws.addEventListener('message', (event) => {
    if (event.data === 'pong') return;
    const data = JSON.parse(event.data);
    if (data.type === 'welcome') me.token = data.token;
    if (data.type === 'room') me.view = data;
    if (data.type === 'error') me.errors.push(data);
    wake();
  });
  ws.addEventListener('close', (event) => {
    me.closed = event.code;
    wake();
  });
  me.send = (message) => ws.send(JSON.stringify(message));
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

async function createRoom(settings) {
  const response = await fetch(`${base}/api/room`, { method: 'POST', body: JSON.stringify(settings) });
  assert.equal(response.status, 200);
  return (await response.json()).code;
}

async function joinAll(code, count, prefix) {
  const clients = [];
  for (let i = 0; i < count; i++) {
    const c = client(code, { name: `${prefix}${i + 1}` });
    await c.until(() => c.token && c.view, '입장');
    clients.push(c);
  }
  await clients[0].until(() => clients[0].view.members.length === count, '전원 입장');
  return clients;
}

const step = (text) => console.log(`✔ ${text}`);

// 정적 자산과 API
for (const path of ['/', '/game.html?local=1', '/game.js', '/style.css', '/shared/rules.js', '/shared/tiles.js', '/shared/rng.js', '/api/leaderboard']) {
  assert.equal((await fetch(base + path)).status, 200, path);
}
assert.equal((await fetch(`${base}/api/nothing`)).status, 404);
step('정적 자산과 API 응답');

const missing = client('ZZZZ', { name: '손님' });
await missing.until(() => missing.errors.length, '없는 방');
assert.equal(missing.errors[0].fatal, true);
step('없는 방은 거절');

const code = await createRoom({ maxPlayers: 8, maxRounds: 5, startMoney: 200 });
const clients = await joinAll(code, 8, '손님');
step(`방 ${code}에 8명 입장`);

const ninth = client(code, { name: '아홉째' });
await ninth.until(() => ninth.errors.length, '9번째 거절');
assert.match(ninth.errors[0].message, /가득/);
step('9번째는 거절');

clients[1].send({ type: 'START' });
await clients[1].until(() => clients[1].errors.length, '방장 아닌 사람의 시작 거절');
clients[0].send({ type: 'START' });
await Promise.all(clients.map((c) => c.until(() => c.view.game, '게임 시작')));
assert.deepEqual(clients.map((c) => c.view.you), [0, 1, 2, 3, 4, 5, 6, 7]);
for (const secret of ['seed', 'rng', 'deck']) assert.ok(!(secret in clients[0].view.game), secret);
assert.ok(!JSON.stringify(clients[1].view).includes(clients[0].token), '남의 토큰 노출');
step('방장만 시작, 비밀값과 토큰은 전송되지 않음');

const wrong = clients[3];
wrong.errors.length = 0;
wrong.send({ type: 'ROLL' });
await wrong.until(() => wrong.errors.length, '남의 차례 거절');
assert.match(wrong.errors[0].message, /차례/);
step('내 차례가 아니면 거절');

// 재접속: 같은 토큰이면 같은 자리
const seat = clients[2].token;
clients[2].ws.close();
await clients[0].until(() => clients[0].view.members[2].connected === false, '끊김 표시');
clients[2] = client(code, { token: seat });
await clients[2].until(() => clients[2].view?.game, '재접속');
assert.equal(clients[2].view.you, 2);
await clients[0].until(() => clients[0].view.members[2].connected === true, '복귀 표시');
step('끊김 표시 후 같은 자리로 재접속');

const late = client(code, { name: '지각생' });
await late.until(() => late.errors.length, '진행 중 입장 거절');
step('게임 중에는 새로 들어올 수 없음');

let turns = 0;
while (clients[0].view.game.phase !== 'gameover') {
  const { game } = clients[0].view;
  const actor = clients[game.turn];
  await actor.until(() => actor.view.game.seq === game.seq, '동기화');
  let type = { roll: 'ROLL', island: 'ROLL', bike: 'ROLL', debt: 'AUTO_SELL' }[game.phase];
  if (game.phase === 'action') type = game.action.kind === 'buy' ? 'BUY' : 'BUILD';
  if (game.phase === 'end') type = game.again ? 'ROLL' : 'END';
  actor.send({ type });
  await clients[0].until(() => clients[0].view.game.seq > game.seq, `${type} 처리`);
  assert.ok(++turns < 3000);
}
const { result, players } = clients[0].view.game;
step(`8인 게임 완료: ${turns}번 행동, 우승 ${players[result.winner].name}`);

const winnerName = players[result.winner].name;
let top = [];
for (let i = 0; i < 20 && !top.some((r) => r.name === winnerName); i++) {
  await new Promise((resolve) => setTimeout(resolve, 100));
  top = (await (await fetch(`${base}/api/leaderboard`)).json()).top;
}
assert.ok(top.some((r) => r.name === winnerName && r.wins >= 1), '리더보드 기록');
step('리더보드에 우승 기록');

clients[0].send({ type: 'REMATCH' });
await Promise.all(clients.map((c) => c.until(() => !c.view.game, '다시 하기')));
step('같은 방에서 다시 하기');
for (const c of clients) c.send({ type: 'LEAVE' });

if (checkTimers) {
  const timerCode = await createRoom({ maxPlayers: 2 });
  const [a, b] = await joinAll(timerCode, 2, '타이머');
  a.send({ type: 'START' });
  await b.until(() => b.view.game, '시작');
  const left = b.view.deadline - b.view.now;
  assert.ok(left > 28_000 && left <= 30_000, `턴 제한 ${left}`);
  const seq = b.view.game.seq;
  await b.until(() => b.view.game.seq > seq, '30초 자동 행동', 36_000);
  step('30초 무응답이면 자동으로 주사위');

  await b.until(() => b.view.game.turn === 1, '자동 턴 종료', 40_000);
  step('후속 선택도 자동 처리되어 턴이 넘어감');

  const before = b.view.game.seq;
  b.ws.close();
  await a.until(() => a.view.members[1].connected === false, '끊김');
  const away = a.view.deadline - a.view.now;
  assert.ok(away <= 8_000, `끊긴 사람 제한 ${away}`);
  await a.until(() => a.view.game.seq > before, '끊긴 사람 자동 행동', 12_000);
  step('차례인 사람이 끊기면 8초 안에 자동 진행');

  a.send({ type: 'LEAVE' });
  a.ws.close();
}

console.log('모든 통합 점검 통과');
process.exit(0);
