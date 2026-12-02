// 게임 화면. 서버(또는 로컬)가 준 상태를 그리고, 누른 행동만 보낸다
import { $, h, won, toast, store, api, colorPicker, settingsForm } from './dom.js';
import { createBoard, tileImage, landmarkImage, sleep } from './board.js';
import { localSession, onlineSession } from './session.js';
import { createChat, createLobbyChat, bubbleContent } from './chat.js';
import { createSidebar } from './sidebar.js';
import { createWardrobe } from './wardrobe.js';
import {
  GROUPS, CARDS, PLAYER_COLORS, SETTING_LIMITS, ISLAND_FEE, BIKE_FEE, boardOfGame,
  LEVEL_NAMES, LEVEL_MULTIPLIER, FACTORY_RENT, UTIL_MULTIPLIER, ACQUIRE_MULTIPLIER, isOwnable,
  LANDMARK_LEVEL, maxLevelOf, levelCost,
} from './shared/tiles.js';
import { rentFor, totalAssets, saleOf, liquidationValue, acquirePrice, isProtected } from './shared/rules.js';
import { cardEventText, targetSummary } from './card-text.js';

const params = new URLSearchParams(location.search);
const isLocal = params.has('local');
const roomCode = (params.get('room') ?? '').toUpperCase();

const sidebar = createSidebar();
const chat = createChat({
  local: isLocal,
  send: (message) => session.send(message), // 대화는 행동 대기(busy)와 상관없다
  onBubble: (entry) => {
    if (view?.game) board.speak(entry.seat, bubbleContent(entry), entry.emote ? 'sticker' : 'talk');
  },
});
const lobbyChat = createLobbyChat({ send: (message) => session.send(message) });
const dialog = $('#info');
let dialogSticky = false;
let view = null; // 화면에 그려진 상태
let latest = null;
let shownSeq = null;
let busy = false; // 행동을 보내고 답을 기다리는 중
let bikeTarget = null;
let clockOffset = 0;
let queue = Promise.resolve();

// ───────── 보드 ─────────

// 보드는 판의 칸 수(32·36·40)에 맞춰 만들므로 첫 게임 상태가 온 뒤에 띄우고,
// 다른 크기의 판이 시작되면 다시 만든다. 나머지 코드는 이 board만 부른다.
let current = null;
let currentSize = null;
let use3d = store.get('dm:view', '3d') === '3d';
const board = new Proxy({}, { get: (_, name) => (...args) => current?.[name](...args) });
const tilesOf = (game) => boardOfGame(game).tiles;

const toggle = $('#view-toggle');
toggle.textContent = use3d ? '2D 보기' : '3D 보기';
toggle.addEventListener('click', () => {
  store.set('dm:view', use3d ? '2d' : '3d');
  location.reload(); // 게임은 저장돼 있거나 서버에 있어서 이어진다
});

/** game에 맞는 보드를 준비한다. 새로 만들었으면 true */
async function ensureBoard(game) {
  const size = boardOfGame(game).size;
  if (current && currentSize === size) return false;
  current?.destroy?.();
  current = null;
  current = await openBoard(boardOfGame(game));
  currentSize = size;
  return true;
}

/** 3D 보드를 띄운다. 2D를 골랐거나 WebGL이 안 되면 평면 보드 */
async function openBoard(def) {
  const click = (id) => onTileClick(id);
  const center = $('#center');
  if (use3d) {
    const stage = $('#stage');
    document.body.classList.add('view-3d');
    stage.hidden = false;
    stage.append(center); // 넓은 화면에서는 보드 위에 뜨고, 좁은 화면에서는 아래에 붙는다
    $('#flat').hidden = true;
    $('#waiting').hidden = true;
    $('#play').hidden = false; // 크기를 알아야 카메라를 맞출 수 있다
    try {
      const { createBoard3D } = await import('./board3d.js');
      const created = await createBoard3D($('#view'), $('#dice'), click, def);
      created.setQuality(store.get('dm:quality', 'auto'));
      $('#loading')?.remove();
      return created;
    } catch (error) {
      console.error(error);
      toast('3D 보드를 불러오지 못해 2D로 보여 드려요.');
      use3d = false;
      document.body.classList.remove('view-3d');
      $('#board').append(center);
      stage.remove();
      toggle.textContent = '3D 보기';
      $('#flat').hidden = false;
    }
  }
  return createBoard($('#board'), $('#dice'), click, def);
}

// ───────── 설정 ─────────

const QUALITIES = { auto: '자동', low: '낮음 (가벼움)', normal: '보통', high: '높음', ultra: '최고 (고사양)' };

$('#settings').addEventListener('click', () => {
  const saved = store.get('dm:quality', 'auto');
  const select = h('select', {
    onchange: () => {
      store.set('dm:quality', select.value);
      board.setQuality(select.value);
    },
  }, Object.entries(QUALITIES).map(([value, label]) => h('option', { value, selected: value === saved }, label)));
  showDialog(h('div', { class: 'stack' },
    h('h2', {}, '설정'),
    use3d
      ? h('label', { class: 'field' }, h('span', {}, '3D 화질 (해상도)'), select)
      : h('p', { class: 'hint' }, '화질 설정은 3D 보기에서 쓸 수 있어요.'),
    h('p', { class: 'hint' }, '시점 조작: WASD 이동 · Q/E 회전 · R/F 확대/축소 · 0 판 전체 보기. 마우스는 왼쪽 끌기로 회전, 오른쪽 끌기로 이동, 휠로 확대해요.')));
});

// ───────── 연결 ─────────

const handlers = {
  onView(next) {
    latest = next;
    busy = false;
    if (next.clockOffset !== undefined) clockOffset = next.clockOffset;
    queue = queue.then(() => present(next)).catch((error) => console.error(error));
  },
  onError(message) {
    busy = false;
    toast(message);
    if (view) render();
  },
  onFatal(message) {
    showDialog(h('p', {}, message), [h('a', { class: 'btn primary', href: '/' }, '처음으로')], { sticky: true });
  },
  onStatus(message) {
    $('#status').textContent = message || (isLocal ? '한 화면 모드' : `방 ${roomCode}`);
  },
  onAnnounce(message) {
    const banner = $('#announce');
    banner.querySelector('span').textContent = message;
    banner.hidden = false;
  },
  onLoggedOut: () => goToLogin(),
  onChat: (entry) => {
    chat.add(entry);
    lobbyChat.add(entry);
    sidebar.notify();
  },
  onChatLog: (entries) => {
    chat.reset(entries);
    lobbyChat.reset(entries);
  },
  getProfile: () => ({ color: store.get('dm:color'), look: store.get('dm:look') }),
};

let session;
if (isLocal) {
  session = localSession(handlers);
  handlers.onStatus('');
  session.start();
} else if (/^[A-Z]{4}$/.test(roomCode)) {
  session = onlineSession(roomCode, handlers);
  handlers.onStatus('연결하는 중…');
  startOnline();
} else {
  location.replace('/');
}

/** 로그인하고 나면 이 방으로 돌아온다 */
function goToLogin() {
  location.replace(`/?next=${roomCode}`);
}

async function startOnline() {
  try {
    await api('me');
  } catch (error) {
    if (error.status === 401) return goToLogin();
  }
  session.start();
}

function send(message) {
  if (busy) return;
  busy = true;
  for (const button of $('#actions').querySelectorAll('button')) button.disabled = true;
  session.send(message);
}

// ───────── 대화상자 ─────────

$('#announce button').addEventListener('click', () => { $('#announce').hidden = true; });

dialog.addEventListener('cancel', (event) => dialogSticky && event.preventDefault());
dialog.addEventListener('click', (event) => {
  if (event.target === dialog && !dialogSticky) dialog.close();
});

function showDialog(content, buttons = [], { sticky = false } = {}) {
  if (dialog.open) dialog.close();
  dialogSticky = sticky;
  const close = sticky ? null : h('button', { class: 'btn ghost', type: 'button', onclick: closeDialog }, '닫기');
  dialog.replaceChildren(h('div', { class: 'dialog-body' }, content, h('div', { class: 'dialog-buttons' }, buttons, close)));
  dialog.showModal();
}

function closeDialog() {
  dialogSticky = false;
  dialog.close();
}

$('#leave').addEventListener('click', () => {
  const game = view?.game;
  const playing = game && game.phase !== 'gameover' && !game.players[view.you].bankrupt;
  if (isLocal) {
    if (!playing) return exit();
    return showDialog(h('p', {}, '게임은 저장돼요. 처음 화면에서 이어서 할 수 있어요.'), [
      h('button', { class: 'btn primary', type: 'button', onclick: exit }, '나가기'),
      h('button', {
        class: 'btn', type: 'button',
        onclick: () => { closeDialog(); session.resign(); },
      }, `${game.players[view.you].name} 기권`),
    ]);
  }
  if (!playing) return exit();
  showDialog(h('p', {}, '지금 나가면 기권(파산) 처리돼요.'), [
    h('button', { class: 'btn primary', type: 'button', onclick: exit }, '기권하고 나가기'),
  ]);
});

function exit() {
  session.leave();
  location.href = '/';
}

// ───────── 표시 ─────────

async function present(next) {
  const game = next.game;
  if (!game) {
    shownSeq = null;
    view = next;
    renderWaiting();
    return;
  }
  if (dialog.classList.contains('wide')) closeDialog();
  $('#waiting').hidden = true;
  $('#play').hidden = false;

  const rebuilt = await ensureBoard(game); // 칸 수가 다른 판이면 보드를 새로 만든다
  const fresh = !rebuilt && shownSeq !== null && game.seq > shownSeq;
  if (rebuilt || shownSeq === null || game.seq < shownSeq) board.reset();
  if (fresh && !document.hidden) {
    bikeTarget = null;
    await animate(next);
  }
  shownSeq = game.seq;
  view = next;
  render();
}

async function animate(next) {
  const { game } = next;
  $('#actions').replaceChildren();
  $('#timer').hidden = true;
  for (const event of game.events) {
    if (event.k === 'dice') {
      $('#message').replaceChildren();
      await board.rollDice(event.dice);
    } else if (event.k === 'move') {
      await board.move(game.players[event.p], event.from, event.to, event.style);
    } else if (event.k === 'card') {
      const card = CARDS[event.card];
      $('#message').replaceChildren(
        h('div', { class: 'gold-card' },
          h('img', { src: '/assets/img/card.webp', alt: '' }),
          h('small', {}, `${game.players[event.p].name}의 황금 소스`), h('b', {}, card.name), h('span', {}, card.text)));
      await sleep(1600);
    } else if (event.k === 'rent') {
      $('#message').textContent = `${game.players[event.p].name} → ${game.players[event.to].name} 통행료 ${won(event.amount)}`;
      board.effect(event.tile, `-${won(event.amount)}`, 'bad');
      await sleep(900);
    } else if (event.k === 'build' && game.level[event.tile] === LANDMARK_LEVEL) {
      const landmark = tilesOf(game)[event.tile];
      const name = landmark.name;
      $('#message').replaceChildren(
        h('div', { class: 'gold-card' },
          h('img', { src: landmarkImage(landmark), alt: '' }),
          h('small', {}, `${game.players[event.p].name}의 ${name}`), h('b', {}, '랜드마크 완공!')));
      board.effect(event.tile, '랜드마크 완공!', 'good');
      await sleep(2000);
    } else if (event.k === 'buy' || event.k === 'build') {
      board.effect(event.tile, event.k === 'buy' ? '구매!' : `${LEVEL_NAMES[game.level[event.tile]]} 오픈!`, 'good');
      await sleep(500);
    } else if (event.k === 'acquire') {
      $('#message').textContent = `${game.players[event.p].name}님이 ${game.players[event.from].name}의 ${tilesOf(game)[event.tile].name}을(를) 매수! ${won(event.amount)}`;
      board.effect(event.tile, '매수!', 'good');
      await sleep(1100);
    } else if (['transfer', 'upgrade', 'downgrade'].includes(event.k)) {
      const { message, popup, tone } = cardEventText(game, event);
      $('#message').textContent = message;
      board.effect(event.tile, popup, tone);
      await sleep(1400);
    } else if (event.k === 'bankrupt') {
      $('#message').textContent = `💥 ${game.players[event.p].name} 파산!`;
      await sleep(1200);
    }
  }
}

/** 주사위를 굴리기를 기다리는 때. 이때만 앞의 칸 수를 보여 준다 */
const awaitingRoll = (game) => ['roll', 'island', 'bike'].includes(game.phase) || (game.phase === 'end' && game.again);

const isMyTurn = () => view.game.phase !== 'gameover' && view.game.turn === view.you;

function render() {
  const { game } = view;
  if (!game) return renderWaiting();
  const mine = isMyTurn();
  let pickable;
  if (mine && game.phase === 'bike' && game.players[view.you].money >= BIKE_FEE) {
    const here = game.players[view.you].pos;
    pickable = new Set(tilesOf(game).map((t) => t.id).filter((id) => id !== here && id !== boardOfGame(game).bikeTile));
  } else {
    bikeTarget = null;
    if (mine && game.phase === 'debt') {
      pickable = new Set(tilesOf(game).map((t) => t.id).filter((id) => game.owner[id] === view.you));
    }
  }
  board.render(game, { pickable, picked: bikeTarget ?? (game.phase === 'action' ? game.action.tile : null) });
  board.showSteps(awaitingRoll(game) ? game.players[game.turn] : null);
  $('#round').textContent = `${game.round} / ${game.maxRounds} 라운드 · 축제 기금 ${won(game.pool)}`;
  $('#dice').hidden = game.phase === 'gameover';
  board.showDice(game.dice);
  renderCenter();
  renderPlayers();
  sidebar.chips(game, view.you, view.local);
  renderLog();
  tickTimer();
}

function actionButton(label, message, { primary = false, disabled = false } = {}) {
  return h('button', {
    type: 'button',
    class: `btn${primary ? ' primary' : ''}`,
    disabled: disabled || busy,
    onclick: () => send(message),
  }, label);
}

function renderCenter() {
  const { game } = view;
  const message = $('#message');
  const actions = $('#actions');
  actions.replaceChildren();
  if (game.phase === 'gameover') return renderResult();

  const current = game.players[game.turn];
  const me = game.players[view.you];
  const title = view.local ? `${current.name} 차례` : isMyTurn() ? '내 차례!' : `${current.name} 차례`;
  const parts = [h('b', { class: 'turn-name', style: { '--c': current.color } }, title)];
  const lastCard = game.events.findLast((e) => e.k === 'card');
  // 상대를 고르는 동안은 아래에서 카드를 크게 보여 주므로 요약 줄을 뺀다
  if (game.phase === 'action' && game.action.kind === 'target') {
    // 요약 없음
  } else if (lastCard) parts.push(h('span', { class: 'note' }, `황금 소스 「${CARDS[lastCard.card].name}」 ${CARDS[lastCard.card].text}`));
  else if (game.log.length) parts.push(h('span', { class: 'note' }, game.log.at(-1)));

  if (!isMyTurn()) {
    if (!view.local && me.bankrupt) parts.push(h('span', { class: 'note' }, '파산했어요. 끝까지 구경할 수 있어요.'));
    message.replaceChildren(...parts);
    return;
  }

  const add = (...buttons) => actions.append(...buttons.filter(Boolean));
  switch (game.phase) {
    case 'roll':
      add(actionButton('🎲 주사위 굴리기', { type: 'ROLL' }, { primary: true }));
      break;
    case 'island':
      parts.push(h('span', {}, `튀김기 수리중 (남은 시도 ${me.island}번)`));
      add(
        actionButton('🎲 더블 도전', { type: 'ROLL' }, { primary: true }),
        actionButton(`${won(ISLAND_FEE)} 내고 탈출`, { type: 'PAY_ISLAND' }, { disabled: me.money < ISLAND_FEE }),
        me.escapeCards > 0 && actionButton(`탈출권 사용 (${me.escapeCards})`, { type: 'USE_ESCAPE' }));
      break;
    case 'bike': {
      const affordable = me.money >= BIKE_FEE;
      parts.push(h('span', {}, affordable ? `🛵 갈 칸을 보드에서 고르세요 (배달비 ${won(BIKE_FEE)})` : '배달비가 모자라요.'));
      add(
        bikeTarget !== null && actionButton(`${tilesOf(game)[bikeTarget].name}(으)로 배달`, { type: 'BIKE', to: bikeTarget }, { primary: true }),
        actionButton('그냥 주사위', { type: 'ROLL' }));
      break;
    }
    case 'action': {
      if (game.action.kind === 'target') {
        const { card, targets } = game.action;
        const { name, text, effect } = CARDS[card];
        parts.push(
          h('img', { class: 'offer', src: '/assets/img/card.webp', alt: '' }),
          h('b', {}, `「${name}」`),
          h('span', {}, `${text}. 상대를 고르세요.`));
        add(...targets.map((id) => {
          const button = actionButton(`${game.players[id].name} (${targetSummary(game, id, effect)})`, { type: 'TARGET', target: id });
          button.classList.add('target');
          button.style.setProperty('--c', game.players[id].color);
          return button;
        }), actionButton('쓰지 않기', { type: 'PASS' }));
        break;
      }
      const { kind, tile, cost, max = 1, owner } = game.action;
      const info = tilesOf(game)[tile];
      const landmarkNext = kind === 'build' && game.level[tile] + 1 === LANDMARK_LEVEL;
      parts.push(h('img', { class: 'offer', src: landmarkNext ? landmarkImage(info) : tileImage(info), alt: '' }));
      if (kind === 'buy') {
        parts.push(h('span', {}, `${info.name} · ${won(cost)}`));
        add(actionButton(`구매 (${won(cost)})`, { type: 'BUY' }, { primary: true }));
      } else if (kind === 'acquire') {
        parts.push(h('span', {}, `${game.players[owner].name}의 ${info.name}(${LEVEL_NAMES[game.level[tile]]})을 매수할까요?`));
        add(actionButton(`매수 (${won(cost)})`, { type: 'ACQUIRE' }, { primary: true }));
      } else {
        const level = game.level[tile];
        parts.push(h('span', {}, landmarkNext
          ? `${info.name}에 랜드마크를 세울까요? 통행료 50배, 남이 사거나 빼앗을 수 없어요.`
          : `${info.name}에 가게 열기`));
        // 많이 올리는 쪽을 앞에 둔다
        for (let levels = max; levels >= 1; levels--) {
          add(actionButton(
            `${LEVEL_NAMES[level + levels]}${levels > 1 ? `까지 ${levels}단계` : landmarkNext ? ' 건설' : ' 오픈'} (${won(cost * levels)})`,
            { type: 'BUILD', levels }, { primary: levels === max }));
        }
      }
      add(actionButton('패스', { type: 'PASS' }),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => showTile(tile) }, '통행료 보기'));
      break;
    }
    case 'debt': {
      const due = game.debt.payments.reduce((sum, p) => sum + p.amount, 0);
      parts.push(h('span', {}, `낼 돈 ${won(due)} · 가진 돈 ${won(me.money)} · 팔 수 있는 돈 ${won(liquidationValue(game, view.you))}`));
      add(
        h('div', { class: 'sell-list' }, tilesOf(game).filter((t) => game.owner[t.id] === view.you).map((t) => {
          const { what, value } = saleOf(game, t.id);
          const label = what === 'land' ? '땅' : isProtected(game, t.id) ? '랜드마크' : '가게 1단계';
          return actionButton(`${t.name} ${label} +${won(value)}`, { type: 'SELL', tile: t.id });
        })),
        actionButton('알아서 팔기', { type: 'AUTO_SELL' }, { primary: true }));
      break;
    }
    case 'end':
      add(game.again
        ? actionButton('🎲 더블! 한 번 더', { type: 'ROLL' }, { primary: true })
        : actionButton('턴 종료', { type: 'END' }, { primary: true }));
      break;
  }
  message.replaceChildren(...parts);
}

function renderResult() {
  const { game } = view;
  const reason = { survivor: '마지막까지 살아남았어요', rounds: '라운드 종료, 총자산 1위', monopoly: '독점 승리' }[game.result.reason];
  $('#message').replaceChildren(h('div', { class: 'result' },
    h('b', { class: 'winner' }, `🏆 ${game.players[game.result.winner].name} 우승`),
    h('small', {}, reason),
    h('ol', {}, game.result.ranking.map((r) =>
      h('li', {}, h('span', {}, game.players[r.player].name), h('span', {}, r.bankrupt ? '파산' : won(r.assets)))))));
  if (!view.local && view.host === view.you) {
    $('#actions').append(actionButton('같은 방에서 다시 하기', { type: 'REMATCH' }, { primary: true }));
  }
  $('#actions').append(h('button', { type: 'button', class: 'btn', onclick: exit }, '처음으로'));
}

function renderPlayers() {
  const { game, members } = view;
  $('#players').replaceChildren(...game.players.map((p) => {
    const tiles = game.owner.filter((o) => o === p.id).length;
    const tags = [
      p.bankrupt && '파산',
      p.island > 0 && '🍳 수리중',
      p.bikePending && '🛵',
      p.escapeCards > 0 && `🔑${p.escapeCards}`,
      !members[p.id]?.connected && '끊김',
    ].filter(Boolean).join(' ');
    return h('li', {
      class: [game.turn === p.id && game.phase !== 'gameover' && 'current', p.bankrupt && 'out'].filter(Boolean).join(' '),
      style: { '--c': p.color },
    },
    h('span', { class: 'dot' }),
    h('b', {}, p.name, !view.local && p.id === view.you ? ' (나)' : ''),
    h('strong', {}, won(p.money)),
    h('small', {}, `땅 ${tiles}칸 · 총자산 ${won(totalAssets(game, p.id))} ${tags}`));
  }));
}

function renderLog() {
  $('#log').replaceChildren(...view.game.log.slice(-40).reverse().map((line) => h('li', {}, line)));
}

function tickTimer() {
  const timer = $('#timer');
  const deadline = view?.deadline;
  if (!deadline || view.game?.phase === 'gameover') {
    timer.hidden = true;
    return;
  }
  const left = Math.max(0, deadline - (Date.now() + clockOffset));
  timer.hidden = false;
  timer.classList.toggle('urgent', left < 8000);
  timer.querySelector('i').style.width = `${Math.min(100, (left / 30000) * 100)}%`;
  timer.querySelector('span').textContent = `${Math.ceil(left / 1000)}초`;
}
setInterval(() => {
  // 애니메이션 중에는 숨겨 둔다
  if (view?.game && latest?.game?.seq === shownSeq) tickTimer();
}, 250);

// ───────── 칸 정보 ─────────

function onTileClick(id) {
  const game = view?.game;
  if (!game) return;
  if (isMyTurn() && game.phase === 'bike' && game.players[view.you].money >= BIKE_FEE
    && id !== game.players[view.you].pos && id !== boardOfGame(game).bikeTile) {
    bikeTarget = id;
    render();
    return;
  }
  showTile(id);
}

function showTile(id) {
  const { game } = view;
  const board = boardOfGame(game);
  const tile = board.tiles[id];
  const isLandmark = board.landmarkTiles.includes(id);
  const rows = [];
  const row = (label, value) => rows.push(h('tr', {}, h('th', {}, label), h('td', {}, value)));
  if (tile.type === 'prop') {
    const group = GROUPS[tile.group];
    const base = Math.ceil((tile.price * 12) / 100);
    row('그룹', group.name);
    row('땅값', won(tile.price));
    row('건설비 (1단계)', won(group.buildCost));
    if (isLandmark) row('랜드마크 건설비', won(levelCost(tile, LANDMARK_LEVEL)));
    LEVEL_NAMES.slice(0, maxLevelOf(id, board.size) + 1).forEach((name, i) => row(`통행료 · ${name}`, won(base * LEVEL_MULTIPLIER[i])));
    row('그룹 독점', '땅 통행료 2배');
  } else if (tile.type === 'factory') {
    row('땅값', won(tile.price));
    FACTORY_RENT.slice(1).forEach((rent, i) => row(`공장 ${i + 1}개 보유`, won(rent)));
  } else if (tile.type === 'util') {
    row('땅값', won(tile.price));
    UTIL_MULTIPLIER.slice(1).forEach((m, i) => row(`설비 ${i + 1}개 보유`, `주사위 합 × ${won(m)}`));
  }
  const descriptions = {
    start: '지나가거나 도착하면 월급 20만',
    card: '황금 소스 카드를 한 장 뽑아요',
    island: `최대 3턴 대기. 더블, ${won(ISLAND_FEE)}, 탈출권으로 탈출`,
    festival: '쌓인 축제 기금을 모두 받아요',
    bike: `다음 턴에 ${won(BIKE_FEE)}을 내고 원하는 칸으로 이동`,
    tax: `${won(tile.amount ?? 0)}을 축제 기금에 내요`,
  };
  if (isOwnable(tile)) {
    const owner = game.owner[id];
    if (owner >= 0) {
      row('주인', `${game.players[owner].name} (${LEVEL_NAMES[game.level[id]]})`);
      row('지금 통행료', tile.type === 'util' ? '주사위 합에 따라' : won(rentFor(game, id)));
      row('지금 매수가', isProtected(game, id) ? '매수 불가 (랜드마크)' : won(acquirePrice(game, id)));
    }
  }
  const built = game.level[id] === LANDMARK_LEVEL;
  showDialog(h('div', {},
    h('img', { class: 'portrait', src: built ? landmarkImage(tile) : tileImage(tile), alt: `${tile.name} 3D 이미지` }),
    h('h2', {}, isLandmark ? `★ ${tile.name}` : tile.name),
    isLandmark ? h('div', { class: 'landmark-info' },
      built ? null : h('img', { src: landmarkImage(tile), alt: '완공하면 이 모습' }),
      h('p', {}, h('b', {}, '특수 지역'), ' · 본점인 상태로 다시 오면 랜드마크를 지을 수 있어요. ',
        '랜드마크는 남이 사거나, 황금 소스로 빼앗거나 낮출 수 없어요.')) : null,
    descriptions[tile.type] ? h('p', {}, descriptions[tile.type]) : null,
    h('table', {}, h('tbody', {}, rows)),
    isOwnable(tile) ? h('p', { class: 'hint rule' },
      `남의 땅은 통행료를 낸 뒤 (땅값 + 건설비)의 ${ACQUIRE_MULTIPLIER}배로 매수할 수 있어요.`
      + (tile.type === 'prop' ? ' 가게는 살 때 1호점까지, 다시 왔을 때 한 번에 2단계까지 올릴 수 있어요.' : '')) : null));
}

// ───────── 대기실 ─────────

/** 대기실의 옷장. 닫을 때 한 번만 서버에 알린다 */
function openWardrobe(me) {
  let picked = null;
  const wardrobe = createWardrobe({
    look: me.look ?? store.get('dm:look'),
    color: me.color,
    onChange: (look) => { picked = look; },
  });
  dialog.classList.add('wide');
  showDialog(h('div', {}, h('h2', {}, '옷장'), wardrobe.el), [
    h('button', { type: 'button', class: 'btn primary', onclick: closeDialog }, '이 모습으로 하기'),
  ], { sticky: true });
  const content = wardrobe.el;
  const finish = () => {
    // close는 늦게 오므로, 직전 대화상자의 것이면 이 옷장은 아직 열려 있다
    if (dialog.open && dialog.contains(content)) return;
    dialog.removeEventListener('close', finish);
    wardrobe.destroy();
    dialog.classList.remove('wide');
    if (!picked) return;
    store.set('dm:look', picked);
    if (!view.game) session.send({ type: 'LOOK', look: picked });
  };
  dialog.addEventListener('close', finish);
}

function renderWaiting() {
  $('#play').hidden = true;
  const root = $('#waiting');
  root.hidden = false;
  const { members, you, host, settings, code } = view;
  const isHost = you === host;
  const online = members.filter((m) => m.connected).length;
  const taken = new Set(members.filter((_, i) => i !== you).map((m) => m.color));
  const link = `${location.origin}/game.html?room=${code}`;

  const form = isHost ? settingsForm(SETTING_LIMITS, settings) : null;
  form?.el.addEventListener('change', () => session.send({ type: 'SETTINGS', settings: form.read() }));

  const summary = `최대 ${settings.maxPlayers}명 · 시작 ${won(settings.startMoney)} · ${settings.maxRounds}라운드 · ${settings.boardSize ?? 40}칸`
    + `${settings.monopolyWin ? ' · 독점 승리' : ''}${settings.manualSell ? ' · 직접 매각' : ''}`;

  root.replaceChildren(
    h('section', { class: 'card' },
      h('p', { class: 'hint' }, '방 코드'),
      h('div', { class: 'room-code' }, code),
      h('button', {
        type: 'button', class: 'btn wide',
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(link);
            toast('초대 링크를 복사했어요.');
          } catch {
            toast(link);
          }
        },
      }, '초대 링크 복사')),
    h('section', { class: 'card' },
      h('h2', {}, `참가자 ${members.length} / ${settings.maxPlayers}`),
      h('ul', { class: 'rows' }, members.map((m, i) =>
        h('li', {},
          h('span', { class: 'dot', style: { '--c': m.color } }),
          h('b', {}, m.name, i === you ? ' (나)' : ''),
          h('small', {}, [i === host && '방장', !m.connected && '끊김'].filter(Boolean).join(' · '))))),
      colorPicker(PLAYER_COLORS, members[you].color, taken, (color) => {
        store.set('dm:color', color);
        session.send({ type: 'COLOR', color });
      }),
      h('button', { type: 'button', class: 'btn wide', onclick: () => openWardrobe(members[you]) }, '👕 옷장 열기')),
    h('section', { class: 'card' }, h('h2', {}, '게임 설정'), form ? form.el : h('p', {}, summary)),
    isHost
      ? h('button', { type: 'button', class: 'btn primary wide', disabled: online < 2, onclick: () => session.send({ type: 'START' }) },
        online < 2 ? '2명 이상이면 시작할 수 있어요' : `${online}명으로 시작`)
      : h('p', { class: 'hint center-text' }, '방장이 시작하기를 기다리는 중…'),
    lobbyChat.el);
}
