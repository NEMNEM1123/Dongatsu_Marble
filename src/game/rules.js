// 게임 규칙 순수 함수. applyAction(state, action) → newState (입력은 바꾸지 않는다)

import {
  GROUPS, CARDS, ESCAPE_CARD, SALARY, boardOfGame, destinationOf,
  ISLAND_TURNS, ISLAND_FEE, BIKE_FEE, MAX_LEVEL, LEVEL_MULTIPLIER, LEVEL_NAMES,
  FACTORY_RENT, UTIL_MULTIPLIER, REVISIT_BUILD_LEVELS, ACQUIRE_MULTIPLIER, LANDMARK_LEVEL,
  maxLevelOf, levelCost, isOwnable, normalizeSettings,
} from './tiles.js';
import { rollDie, randomInt, shuffle } from './rng.js';
import { normalizeLook } from './looks.js';

export class RuleError extends Error {}

const LOG_LIMIT = 80;

/** 이 판의 보드 (칸 수는 설정으로 정해진다) */
const boardOf = boardOfGame;
const tilesOf = (state) => boardOf(state).tiles;

// ───────── 생성 ─────────

/** players: [{ name, color, look? }] */
export function createGame(players, settings = {}, seed = 1) {
  if (players.length < 2 || players.length > 8) throw new RuleError('2~8명이 필요해요.');
  const opts = normalizeSettings(settings);
  const state = {
    settings: opts,
    players: players.map((p, id) => ({
      id,
      name: p.name,
      color: p.color,
      look: normalizeLook(p.look),
      money: opts.startMoney,
      pos: 0,
      island: 0,
      escapeCards: 0,
      bikePending: false,
      bankrupt: false,
    })),
    owner: Array(opts.boardSize).fill(-1),
    level: Array(opts.boardSize).fill(0),
    turn: 0,
    round: 1,
    maxRounds: opts.maxRounds,
    pool: 0,
    doubles: 0,
    again: false,
    dice: [0, 0],
    phase: 'roll',
    // { kind: 'buy', tile, cost } | { kind: 'build', tile, cost(1단계 값), max(단계 수) }
    // | { kind: 'acquire', tile, cost, owner } | { kind: 'target', card, targets: [플레이어 번호] }
    action: null,
    offer: null, // 통행료를 낸 뒤 매수를 물어볼 땅 { tile, owner }
    debt: null, // { player, payments: [{ to, amount }] }
    result: null,
    bankruptOrder: [],
    deck: [],
    seed: seed >>> 0,
    rng: seed >>> 0,
    seq: 0,
    events: [], // 마지막 행동에서 일어난 일 (화면 연출용)
    log: [],
  };
  state.deck = shuffle(state, CARDS.map((_, i) => i));
  addLog(state, `게임 시작! ${state.players[0].name}부터`);
  return state;
}

/** 클라이언트에 보낼 상태. 다음 주사위·카드를 알 수 있는 값은 뺀다. */
export function publicState(state) {
  const { seed, rng, deck, ...rest } = state;
  return rest;
}

// ───────── 조회 ─────────

const alive = (state) => state.players.filter((p) => !p.bankrupt);
const tilesOwnedBy = (state, p) => tilesOf(state).filter((t) => state.owner[t.id] === p);
const countType = (state, p, type) => tilesOwnedBy(state, p).filter((t) => t.type === type).length;

export function hasGroupMonopoly(state, p, group) {
  return tilesOf(state).every((t) => t.type !== 'prop' || t.group !== group || state.owner[t.id] === p);
}

/** 랜드마크를 지은 땅은 상대가 사거나 빼앗거나 낮출 수 없다 */
export const isProtected = (state, tileId) => state.level[tileId] === LANDMARK_LEVEL;

/** 지금까지 가게에 들인 돈. share를 주면 단계마다 그 비율(내림)로 친다 */
function buildingValue(state, tileId, share = 1) {
  let sum = 0;
  for (let level = 1; level <= state.level[tileId]; level++) {
    sum += Math.floor(levelCost(tilesOf(state)[tileId], level) * share);
  }
  return sum;
}

export function rentFor(state, tileId, diceSum = 0) {
  const tile = tilesOf(state)[tileId];
  const owner = state.owner[tileId];
  if (owner < 0) return 0;
  if (tile.type === 'factory') return FACTORY_RENT[countType(state, owner, 'factory')];
  if (tile.type === 'util') return diceSum * UTIL_MULTIPLIER[countType(state, owner, 'util')];
  const level = state.level[tileId];
  const base = Math.ceil((tile.price * 12) / 100);
  if (level === 0 && hasGroupMonopoly(state, owner, tile.group)) return base * 2;
  return base * LEVEL_MULTIPLIER[level];
}

/** 땅과 가게를 제값으로 친 총자산 */
export function totalAssets(state, p) {
  return tilesOwnedBy(state, p).reduce((sum, t) => sum + investedIn(state, t.id), state.players[p].money);
}

const investedIn = (state, tileId) => tilesOf(state)[tileId].price + buildingValue(state, tileId);

/** 남의 땅을 사들일 때 주인에게 주는 돈 */
export const acquirePrice = (state, tileId) => investedIn(state, tileId) * ACQUIRE_MULTIPLIER;

/** 이 칸에서 지금 팔 수 있는 것 한 개와 받는 돈 */
export function saleOf(state, tileId) {
  const tile = tilesOf(state)[tileId];
  if (state.level[tileId] > 0) {
    return { what: 'level', value: Math.floor(levelCost(tile, state.level[tileId]) / 2) };
  }
  return { what: 'land', value: Math.floor(tile.price / 2) };
}

export function liquidationValue(state, p) {
  return tilesOwnedBy(state, p).reduce(
    (sum, t) => sum + buildingValue(state, t.id, 0.5) + Math.floor(t.price / 2), 0);
}

/** 독점 승리: 그룹 3개 독점, 또는 한 변의 살 수 있는 칸 전부 소유 */
export function checkMonopolyWin(state, p) {
  const groups = GROUPS.filter((_, g) => hasGroupMonopoly(state, p, g)).length;
  if (groups >= 3) return true;
  const { side: length, tiles } = boardOf(state);
  for (let side = 0; side < 4; side++) {
    const line = tiles.slice(side * length, (side + 1) * length).filter(isOwnable);
    if (line.every((t) => state.owner[t.id] === p)) return true;
  }
  return false;
}

// ───────── 내부 도구 ─────────

function addLog(state, text) {
  state.log.push(text);
  if (state.log.length > LOG_LIMIT) state.log.splice(0, state.log.length - LOG_LIMIT);
}

const nameOf = (state, p) => state.players[p].name;

function sellOne(state, tileId) {
  const p = state.owner[tileId];
  const { what, value } = saleOf(state, tileId);
  const label = what === 'land' ? '땅' : isProtected(state, tileId) ? '랜드마크' : '가게 1단계';
  if (what === 'level') state.level[tileId] -= 1;
  else state.owner[tileId] = -1;
  state.players[p].money += value;
  addLog(state, `${nameOf(state, p)}: ${tilesOf(state)[tileId].name} ${label} 매각 +${value}만`);
}

/** 가게 단계 → 땅 순서로, 각각 싼 것부터 amount를 채울 때까지 판다. 랜드마크는 다른 것을 다 판 뒤에 */
export function autoLiquidate(state, p, amount) {
  const player = state.players[p];
  while (player.money < amount) {
    const open = tilesOwnedBy(state, p).filter((t) => !isProtected(state, t.id));
    const stores = open
      .filter((t) => state.level[t.id] > 0)
      .sort((a, b) => GROUPS[a.group].buildCost - GROUPS[b.group].buildCost || a.price - b.price || a.id - b.id);
    const lands = open.sort((a, b) => a.price - b.price || a.id - b.id);
    const landmarks = tilesOwnedBy(state, p).filter((t) => isProtected(state, t.id))
      .sort((a, b) => levelCost(a, LANDMARK_LEVEL) - levelCost(b, LANDMARK_LEVEL));
    const target = stores[0] ?? lands[0] ?? landmarks[0];
    if (!target) return;
    sellOne(state, target.id);
  }
}

/** to: 플레이어 번호 | 'pool' | 'bank' */
function credit(state, to, amount) {
  if (to === 'pool') state.pool += amount;
  else if (to !== 'bank') state.players[to].money += amount;
}

function releaseAssets(state, p) {
  for (let i = 0; i < state.owner.length; i++) {
    if (state.owner[i] === p) {
      state.owner[i] = -1;
      state.level[i] = 0;
    }
  }
}

function declareBankrupt(state, p) {
  const player = state.players[p];
  player.bankrupt = true;
  player.money = 0;
  player.island = 0;
  player.bikePending = false;
  player.escapeCards = 0;
  releaseAssets(state, p);
  state.bankruptOrder.push(p);
  state.events.push({ k: 'bankrupt', p });
  addLog(state, `💥 ${player.name} 파산!`);
}

/** 돈을 낸다. 모자라면 자동 정리하고, 그래도 모자라면 남은 현금을 나눠 주고 파산. */
function settle(state, p, payments) {
  const player = state.players[p];
  const total = payments.reduce((s, x) => s + x.amount, 0);
  if (player.money < total) autoLiquidate(state, p, total);
  if (player.money >= total) {
    player.money -= total;
    for (const { to, amount } of payments) credit(state, to, amount);
    return;
  }
  let cash = player.money;
  payments.forEach(({ to, amount }, i) => {
    // 채권자가 여럿이면 남은 돈을 순서대로 고르게 나눈다
    const share = Math.min(amount, Math.ceil(cash / (payments.length - i)));
    credit(state, to, share);
    cash -= share;
  });
  declareBankrupt(state, p);
}

/** 차례인 사람은 설정에 따라 직접 팔 땅을 고를 수 있다 */
function charge(state, p, payments) {
  const total = payments.reduce((s, x) => s + x.amount, 0);
  if (total <= 0) return;
  const { money } = state.players[p];
  if (state.settings.manualSell && p === state.turn && money < total && money + liquidationValue(state, p) >= total) {
    state.debt = { player: p, payments };
    addLog(state, `${nameOf(state, p)}: ${total}만을 내려면 팔아야 해요`);
    return;
  }
  settle(state, p, payments);
}

function roll(state) {
  state.dice = [rollDie(state), rollDie(state)];
  state.events.push({ k: 'dice', dice: [...state.dice] });
  return state.dice[0] + state.dice[1];
}

function paySalary(state, p) {
  state.players[p].money += SALARY;
  addLog(state, `${nameOf(state, p)}: 월급 +${SALARY}만`);
}

/** 앞으로 이동. 출발을 통과하거나 도착하면 월급 */
function advanceTo(state, p, to, style) {
  const player = state.players[p];
  const from = player.pos;
  player.pos = to;
  state.events.push({ k: 'move', p, from, to, style });
  if (to < from) paySalary(state, p);
}

function sendToIsland(state, p) {
  const player = state.players[p];
  const island = boardOf(state).islandTile;
  state.events.push({ k: 'move', p, from: player.pos, to: island, style: 'jump' });
  player.pos = island;
  player.island = ISLAND_TURNS;
  player.bikePending = false;
  state.again = false;
  state.doubles = 0;
  addLog(state, `${player.name}: 튀김기 수리중에 갇혔어요`);
}

/** 가게를 지을 수 있으면 건설 선택을 연다. 돈과 남은 단계 안에서 levels까지 */
function offerBuild(state, p, tileId, levels) {
  const tile = tilesOf(state)[tileId];
  if (tile.type !== 'prop') return;
  const level = state.level[tileId];
  if (level >= maxLevelOf(tileId, state.owner.length)) return;
  const cost = levelCost(tile, level + 1);
  // 랜드마크는 본점인 상태로 다시 왔을 때만. 아래 단계에서는 본점까지만 한 번에 오른다
  const room = level < MAX_LEVEL ? MAX_LEVEL - level : 1;
  const max = Math.min(levels, room, Math.floor(state.players[p].money / cost));
  if (max > 0) state.action = { kind: 'build', tile: tileId, cost, max };
}

function landOn(state, p) {
  const player = state.players[p];
  const tile = tilesOf(state)[player.pos];

  if (isOwnable(tile)) {
    const owner = state.owner[tile.id];
    if (owner === -1) {
      if (player.money >= tile.price) state.action = { kind: 'buy', tile: tile.id, cost: tile.price };
      else addLog(state, `${player.name}: ${tile.name}을 살 돈이 모자라요`);
    } else if (owner === p) {
      offerBuild(state, p, tile.id, REVISIT_BUILD_LEVELS);
    } else {
      const rent = rentFor(state, tile.id, state.dice[0] + state.dice[1]);
      addLog(state, `${player.name} → ${nameOf(state, owner)}: ${tile.name} 통행료 ${rent}만`);
      state.events.push({ k: 'rent', p, to: owner, tile: tile.id, amount: rent });
      charge(state, p, [{ to: owner, amount: rent }]);
      state.offer = { tile: tile.id, owner };
    }
    return;
  }

  switch (tile.type) {
    case 'card':
      drawCard(state, p);
      break;
    case 'tax':
      addLog(state, `${player.name}: ${tile.name} ${tile.amount}만`);
      charge(state, p, [{ to: 'pool', amount: tile.amount }]);
      break;
    case 'festival':
      if (state.pool > 0) {
        addLog(state, `🎉 ${player.name}: 축제 기금 ${state.pool}만 수령!`);
        player.money += state.pool;
        state.pool = 0;
      }
      break;
    case 'island':
      sendToIsland(state, p);
      break;
    case 'bike':
      player.bikePending = true;
      state.again = false; // 오토바이는 다음 턴에 타므로 더블이어도 턴을 마친다
      addLog(state, `${player.name}: 다음 턴에 배달 오토바이를 탈 수 있어요`);
      break;
  }
}

function drawCard(state, p) {
  if (state.deck.length === 0) {
    // 누군가 들고 있는 탈출권은 덱에서 빼고 다시 섞는다
    const held = state.players.some((x) => x.escapeCards > 0);
    state.deck = shuffle(state, CARDS.map((_, i) => i).filter((i) => !(held && i === ESCAPE_CARD)));
  }
  applyCard(state, p, state.deck.shift());
}

// ───────── 땅을 건드리는 카드 ─────────

const pickOne = (state, list) => list[randomInt(state, list.length)];
/** 카드가 건드릴 수 있는 땅과 가게. 랜드마크는 빠진다 */
export const exposedTiles = (state, p) => tilesOwnedBy(state, p).filter((t) => !isProtected(state, t.id));
export const exposedShops = (state, p) => exposedTiles(state, p).filter((t) => state.level[t.id] > 0);

/** 상대를 골라 쓰는 카드에서 지금 고를 수 있는 상대 */
export function cardTargets(state, p, effect) {
  if (effect === 'swap' && !exposedTiles(state, p).length) return [];
  const has = effect === 'sabotage' ? exposedShops : exposedTiles;
  return alive(state).map((x) => x.id).filter((id) => id !== p && has(state, id).length > 0);
}

function changeLevel(state, tile, delta) {
  state.level[tile.id] += delta;
  state.events.push({ k: delta > 0 ? 'upgrade' : 'downgrade', p: state.owner[tile.id], tile: tile.id });
}

/** 가게째 넘긴다 */
function transfer(state, tile, to) {
  const from = state.owner[tile.id];
  state.owner[tile.id] = to;
  state.events.push({ k: 'transfer', p: to, from, tile: tile.id });
}

const TARGET_EFFECTS = {
  steal(state, p, target) {
    const tile = pickOne(state, exposedTiles(state, target));
    transfer(state, tile, p);
    addLog(state, `${nameOf(state, p)}: ${nameOf(state, target)}의 ${tile.name}을(를) 빼앗았어요`);
  },
  sabotage(state, p, target) {
    const tile = pickOne(state, exposedShops(state, target));
    changeLevel(state, tile, -1);
    addLog(state, `${nameOf(state, p)}: 제보로 ${nameOf(state, target)}의 ${tile.name} 1단계 하락 (지금 ${LEVEL_NAMES[state.level[tile.id]]})`);
  },
  swap(state, p, target) {
    // 둘 다 먼저 고른 뒤에 넘겨야 방금 받은 땅이 다시 뽑히지 않는다
    const mine = pickOne(state, exposedTiles(state, p));
    const theirs = pickOne(state, exposedTiles(state, target));
    transfer(state, mine, target);
    transfer(state, theirs, p);
    addLog(state, `${nameOf(state, p)} ↔ ${nameOf(state, target)}: ${mine.name} · ${theirs.name} 맞바꿈`);
  },
};

function applyCard(state, p, index) {
  const card = CARDS[index];
  const player = state.players[p];
  const others = alive(state).filter((x) => x.id !== p);
  state.events.push({ k: 'card', p, card: index });
  addLog(state, `${player.name}: 황금 소스 「${card.name}」`);

  switch (card.effect) {
    case 'gain':
      player.money += card.amount;
      break;
    case 'toPool':
      charge(state, p, [{ to: 'pool', amount: card.amount }]);
      break;
    case 'goto':
      advanceTo(state, p, destinationOf(boardOf(state), card.to), 'walk');
      landOn(state, p);
      break;
    case 'island':
      sendToIsland(state, p);
      break;
    case 'back': {
      const from = player.pos;
      player.pos = (from - card.amount + state.owner.length) % state.owner.length;
      state.events.push({ k: 'move', p, from, to: player.pos, style: 'back' });
      landOn(state, p);
      break;
    }
    case 'collect':
      for (const other of others) settle(state, other.id, [{ to: p, amount: card.amount }]);
      break;
    case 'payEach':
      charge(state, p, others.map((o) => ({ to: o.id, amount: card.amount })));
      break;
    case 'remodel': {
      const levels = tilesOwnedBy(state, p).reduce((s, t) => s + state.level[t.id], 0);
      charge(state, p, [{ to: 'bank', amount: levels * card.amount }]);
      break;
    }
    case 'escape':
      player.escapeCards += 1;
      break;
    case 'perLand':
      player.money += tilesOwnedBy(state, p).length * card.amount;
      break;
    case 'upgrade': {
      const options = tilesOwnedBy(state, p).filter((t) => t.type === 'prop' && state.level[t.id] < MAX_LEVEL);
      if (!options.length) {
        addLog(state, `${player.name}: 업그레이드할 땅이 없어요`);
        break;
      }
      const tile = pickOne(state, options);
      changeLevel(state, tile, 1);
      addLog(state, `${player.name}: ${tile.name} ${LEVEL_NAMES[state.level[tile.id]]} 무료 오픈`);
      break;
    }
    case 'fire': {
      const shops = exposedShops(state, p);
      if (!shops.length) {
        addLog(state, `${player.name}: 불탈 가게가 없어요`);
        break;
      }
      const tile = pickOne(state, shops);
      changeLevel(state, tile, -1);
      addLog(state, `${player.name}: ${tile.name}에 불! 1단계 하락 (지금 ${LEVEL_NAMES[state.level[tile.id]]})`);
      break;
    }
    case 'steal':
    case 'sabotage':
    case 'swap': {
      const targets = cardTargets(state, p, card.effect);
      if (targets.length) state.action = { kind: 'target', card: index, targets };
      else addLog(state, `${player.name}: 「${card.name}」을 쓸 상대가 없어요`);
      break;
    }
  }
}

// ───────── 턴 흐름 ─────────

export function ranking(state, first = null) {
  const survivors = alive(state)
    .map((p) => p.id)
    .sort((a, b) => {
      if (a === first) return -1;
      if (b === first) return 1;
      return totalAssets(state, b) - totalAssets(state, a) || state.players[b].money - state.players[a].money || a - b;
    });
  return [...survivors, ...[...state.bankruptOrder].reverse()].map((id) => ({
    player: id,
    assets: totalAssets(state, id),
    bankrupt: state.players[id].bankrupt,
  }));
}

function finish(state, reason, winner = null) {
  const table = ranking(state, winner);
  state.result = { reason, winner: table[0].player, ranking: table };
  state.phase = 'gameover';
  state.action = null;
  state.offer = null;
  state.debt = null;
  state.again = false;
  const why = { survivor: '마지막 생존', rounds: '총자산 1위', monopoly: '독점 승리' }[reason];
  addLog(state, `🏆 ${nameOf(state, table[0].player)} 우승! (${why})`);
}

const turnPhase = (player) => (player.island > 0 ? 'island' : player.bikePending ? 'bike' : 'roll');

function nextTurn(state) {
  let next = state.turn;
  let wrapped = false;
  do {
    next = (next + 1) % state.players.length;
    if (next === 0) wrapped = true;
  } while (state.players[next].bankrupt);

  state.doubles = 0;
  state.again = false;
  state.action = null;
  state.offer = null;
  state.debt = null;
  if (wrapped) {
    if (state.round >= state.maxRounds) return finish(state, 'rounds');
    state.round += 1;
  }
  state.turn = next;
  state.phase = turnPhase(state.players[next]);
}

/** 통행료를 다 낸 뒤에도 주인이 그대로고 돈이 되면 매수를 물어본다 */
function openAcquire(state) {
  const { offer } = state;
  state.offer = null;
  if (!offer || state.owner[offer.tile] !== offer.owner || isProtected(state, offer.tile)) return;
  const cost = acquirePrice(state, offer.tile);
  if (state.players[state.turn].money >= cost) state.action = { kind: 'acquire', ...offer, cost };
}

/** 도착 처리 뒤 다음 phase를 정한다 */
function resolve(state) {
  if (alive(state).length <= 1) return finish(state, 'survivor');
  if (state.players[state.turn].bankrupt) return nextTurn(state);
  if (!state.debt) openAcquire(state);
  if (state.debt) state.phase = 'debt';
  else if (state.action) state.phase = 'action';
  else state.phase = 'end';
}

function moveByDice(state, p, sum) {
  advanceTo(state, p, (state.players[p].pos + sum) % state.owner.length, 'walk');
  landOn(state, p);
}

function rollTurn(state) {
  const p = state.turn;
  const player = state.players[p];
  player.bikePending = false;
  const sum = roll(state);
  const isDouble = state.dice[0] === state.dice[1];
  addLog(state, `${player.name}: 🎲 ${state.dice[0]}+${state.dice[1]}${isDouble ? ' 더블!' : ''}`);
  state.doubles = isDouble ? state.doubles + 1 : 0;
  state.again = isDouble;
  if (state.doubles >= 3) {
    addLog(state, `${player.name}: 3연속 더블!`);
    sendToIsland(state, p);
  } else {
    moveByDice(state, p, sum);
  }
  resolve(state);
}

function rollOnIsland(state) {
  const p = state.turn;
  const player = state.players[p];
  const sum = roll(state);
  state.again = false;
  if (state.dice[0] === state.dice[1]) {
    addLog(state, `${player.name}: 더블로 탈출!`);
    player.island = 0;
    moveByDice(state, p, sum);
  } else {
    player.island -= 1;
    addLog(state, `${player.name}: 🎲 ${state.dice[0]}+${state.dice[1]} 탈출 실패${player.island ? ` (남은 ${player.island}턴)` : ', 다음 턴에 풀려나요'}`);
  }
  resolve(state);
}

const HANDLERS = {
  ROLL(state) {
    if (state.phase === 'island') return rollOnIsland(state);
    if (state.phase === 'roll' || state.phase === 'bike') return rollTurn(state);
    if (state.phase === 'end' && state.again) return rollTurn(state);
    throw new RuleError('지금은 주사위를 굴릴 수 없어요.');
  },

  PAY_ISLAND(state) {
    need(state, 'island');
    const player = state.players[state.turn];
    if (player.money < ISLAND_FEE) throw new RuleError('돈이 모자라요.');
    player.money -= ISLAND_FEE;
    player.island = 0;
    state.phase = 'roll';
    addLog(state, `${player.name}: ${ISLAND_FEE}만 내고 탈출`);
  },

  USE_ESCAPE(state) {
    need(state, 'island');
    const player = state.players[state.turn];
    if (player.escapeCards < 1) throw new RuleError('탈출권이 없어요.');
    player.escapeCards -= 1;
    player.island = 0;
    state.phase = 'roll';
    addLog(state, `${player.name}: 탈출권 사용`);
  },

  BIKE(state, { to }) {
    need(state, 'bike');
    const p = state.turn;
    const player = state.players[p];
    const board = boardOf(state);
    if (!Number.isInteger(to) || to < 0 || to >= board.size || to === player.pos || to === board.bikeTile) {
      throw new RuleError('갈 수 없는 칸이에요.');
    }
    if (player.money < BIKE_FEE) throw new RuleError('배달비가 모자라요.');
    player.money -= BIKE_FEE;
    player.bikePending = false;
    state.again = false;
    state.doubles = 0;
    addLog(state, `${player.name}: 🛵 ${board.tiles[to].name}(으)로 배달`);
    // 설비 통행료는 주사위 합이 필요하므로 도착할 때 따로 굴린다
    if (board.tiles[to].type === 'util' && state.owner[to] >= 0 && state.owner[to] !== p) roll(state);
    advanceTo(state, p, to, 'jump');
    landOn(state, p);
    resolve(state);
  },

  BUY(state) {
    need(state, 'action');
    const { kind, tile, cost } = state.action;
    if (kind !== 'buy') throw new RuleError('살 수 있는 땅이 아니에요.');
    const p = state.turn;
    state.players[p].money -= cost;
    state.owner[tile] = p;
    state.action = null;
    state.events.push({ k: 'buy', p, tile });
    addLog(state, `${nameOf(state, p)}: ${tilesOf(state)[tile].name} 구매 (-${cost}만)`);
    if (state.settings.monopolyWin && checkMonopolyWin(state, p)) return finish(state, 'monopoly', p);
    offerBuild(state, p, tile, 1); // 처음 살 때는 1호점까지
    resolve(state);
  },

  /** levels를 안 주면 1단계 */
  BUILD(state, { levels = 1 }) {
    need(state, 'action');
    const { kind, tile, cost, max = 1 } = state.action;
    if (kind !== 'build') throw new RuleError('지을 수 있는 가게가 없어요.');
    if (!Number.isInteger(levels) || levels < 1 || levels > max) throw new RuleError('그만큼은 지을 수 없어요.');
    const p = state.turn;
    state.players[p].money -= cost * levels;
    state.level[tile] += levels;
    state.action = null;
    state.events.push({ k: 'build', p, tile, levels });
    addLog(state, `${nameOf(state, p)}: ${tilesOf(state)[tile].name} ${LEVEL_NAMES[state.level[tile]]} 오픈 (-${cost * levels}만)`);
    resolve(state);
  },

  ACQUIRE(state) {
    need(state, 'action');
    const { kind, tile, cost, owner } = state.action;
    if (kind !== 'acquire') throw new RuleError('매수할 수 있는 땅이 아니에요.');
    const p = state.turn;
    state.players[p].money -= cost;
    credit(state, owner, cost);
    state.owner[tile] = p;
    state.action = null;
    state.events.push({ k: 'acquire', p, from: owner, tile, amount: cost });
    addLog(state, `${nameOf(state, p)} → ${nameOf(state, owner)}: ${tilesOf(state)[tile].name} 매수 (-${cost}만)`);
    if (state.settings.monopolyWin && checkMonopolyWin(state, p)) return finish(state, 'monopoly', p);
    resolve(state);
  },

  TARGET(state, { target }) {
    need(state, 'action');
    const { kind, card, targets } = state.action;
    if (kind !== 'target') throw new RuleError('상대를 고르는 때가 아니에요.');
    if (!targets.includes(target)) throw new RuleError('고를 수 없는 상대예요.');
    const p = state.turn;
    state.action = null;
    TARGET_EFFECTS[CARDS[card].effect](state, p, target);
    if (state.settings.monopolyWin) {
      // 맞바꾸기는 상대도 독점이 될 수 있다. 둘 다면 카드를 쓴 사람이 이긴다
      const winner = [p, target].find((id) => checkMonopolyWin(state, id));
      if (winner !== undefined) return finish(state, 'monopoly', winner);
    }
    resolve(state);
  },

  PASS(state) {
    need(state, 'action');
    state.action = null;
    resolve(state);
  },

  END(state) {
    need(state, 'end');
    if (state.again) state.phase = 'roll';
    else nextTurn(state);
  },

  SELL(state, { tile }) {
    need(state, 'debt');
    const { player: p, payments } = state.debt;
    if (!Number.isInteger(tile) || state.owner[tile] !== p) throw new RuleError('내 땅만 팔 수 있어요.');
    sellOne(state, tile);
    if (state.players[p].money >= payments.reduce((s, x) => s + x.amount, 0)) {
      state.debt = null;
      settle(state, p, payments);
      resolve(state);
    }
  },

  AUTO_SELL(state) {
    need(state, 'debt');
    const { player: p, payments } = state.debt;
    state.debt = null;
    settle(state, p, payments);
    resolve(state);
  },
};

function need(state, phase) {
  if (state.phase !== phase) throw new RuleError('지금은 할 수 없는 행동이에요.');
}

function begin(state) {
  const next = structuredClone(state);
  next.events = [];
  next.seq += 1;
  return next;
}

/** 차례인 플레이어의 행동. by를 주면 차례인지 확인한다. */
export function applyAction(state, action, by = state.turn) {
  if (state.phase === 'gameover') throw new RuleError('이미 끝난 게임이에요.');
  if (by !== state.turn) throw new RuleError('내 차례가 아니에요.');
  const type = action?.type;
  if (!Object.hasOwn(HANDLERS, type)) throw new RuleError('알 수 없는 행동이에요.');
  const next = begin(state);
  HANDLERS[type](next, action);
  return next;
}

/** 시간 초과 때 대신 하는 행동 (구매 안 함, 턴 종료) */
export function timeoutAction(state) {
  const type = { roll: 'ROLL', island: 'ROLL', bike: 'ROLL', action: 'PASS', end: 'END', debt: 'AUTO_SELL' }[state.phase];
  return type ? { type } : null;
}

/** 기권: 차례와 상관없이 파산 처리하고 땅은 은행으로 */
export function resign(state, p) {
  if (state.phase === 'gameover') throw new RuleError('이미 끝난 게임이에요.');
  if (!state.players[p] || state.players[p].bankrupt) throw new RuleError('기권할 수 없어요.');
  const next = begin(state);
  addLog(next, `${nameOf(next, p)}: 기권`);
  declareBankrupt(next, p);
  if (alive(next).length <= 1) finish(next, 'survivor');
  else if (next.turn === p) nextTurn(next);
  else if (next.action?.kind === 'acquire' && next.action.owner === p) {
    // 팔 사람이 나가서 땅이 은행으로 돌아갔다
    next.action = null;
    resolve(next);
  } else if (next.action?.kind === 'target') {
    next.action.targets = next.action.targets.filter((id) => id !== p);
    if (!next.action.targets.length) {
      next.action = null;
      resolve(next);
    }
  } else if (next.debt) {
    // 받을 사람이 나갔으면 그 몫은 은행으로
    next.debt.payments = next.debt.payments.map((x) => (x.to === p ? { ...x, to: 'bank' } : x));
  }
  return next;
}
