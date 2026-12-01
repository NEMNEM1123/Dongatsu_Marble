import { describe, it, expect } from 'vitest';
import {
  createGame, applyAction, publicState, timeoutAction, resign, rentFor, totalAssets,
  autoLiquidate, checkMonopolyWin, acquirePrice, RuleError,
} from '../src/game/rules.js';
import { TILES, GROUPS, CARDS, isOwnable } from '../src/game/tiles.js';
import { rollDie } from '../src/game/rng.js';

const names = ['가', '나', '다', '라', '마', '바', '사', '아'];
const game = (n = 2, settings = {}) =>
  createGame(names.slice(0, n).map((name) => ({ name, color: '#000' })), settings, 7);

/** 다음 주사위가 원하는 눈이 나오는 난수 상태를 찾아 넣는다 */
function rig(state, a, b) {
  for (let rng = 0; rng < 100_000; rng++) {
    const probe = { rng };
    if (rollDie(probe) === a && rollDie(probe) === b) return { ...state, rng };
  }
  throw new Error('주사위를 맞출 수 없음');
}
const act = (state, type, extra = {}) => applyAction(state, { type, ...extra });
const cardIndex = (name) => CARDS.findIndex((c) => c.name === name);
/** 7번 황금 소스에 도착해 원하는 카드를 뽑는다 */
function draw(state, name) {
  const s = structuredClone(state);
  s.players[s.turn].pos = 4;
  s.deck = [cardIndex(name)];
  return act(rig(s, 1, 2), 'ROLL');
}
function own(state, player, ids, level = 0) {
  for (const id of ids) {
    state.owner[id] = player;
    state.level[id] = level;
  }
  return state;
}

describe('데이터', () => {
  it('40칸이고 기획서의 배치와 같다', () => {
    expect(TILES).toHaveLength(40);
    expect(TILES[0].type).toBe('start');
    expect(TILES[10].type).toBe('island');
    expect(TILES[20].type).toBe('festival');
    expect(TILES[30].type).toBe('bike');
    expect(TILES.filter((t) => t.type === 'prop')).toHaveLength(23);
    expect(TILES.filter((t) => t.type === 'factory').map((t) => t.id)).toEqual([5, 15, 25, 35]);
    expect(TILES.filter((t) => t.type === 'util').map((t) => t.id)).toEqual([12, 28]);
    expect(TILES.filter((t) => t.type === 'card').map((t) => t.id)).toEqual([2, 7, 17, 22, 33, 36]);
    expect(CARDS).toHaveLength(12);
    expect(GROUPS).toHaveLength(8);
  });
});

describe('기본 흐름', () => {
  it('입력 상태를 바꾸지 않는다', () => {
    const before = rig(game(), 1, 2);
    const copy = structuredClone(before);
    act(before, 'ROLL');
    expect(before).toEqual(copy);
  });

  it('같은 시드면 결과가 같다', () => {
    expect(act(game(), 'ROLL')).toEqual(act(game(), 'ROLL'));
  });

  it('이동 → 구매 → 턴 종료', () => {
    let s = act(rig(game(), 1, 2), 'ROLL');
    expect(s.players[0].pos).toBe(3);
    expect(s.phase).toBe('action');
    s = act(s, 'BUY');
    expect(s.owner[3]).toBe(0);
    expect(s.players[0].money).toBe(192);
    s = act(act(s, 'PASS'), 'END');
    expect(s.turn).toBe(1);
    expect(s.phase).toBe('roll');
  });

  it('차례가 아니거나 phase가 맞지 않으면 거절', () => {
    expect(() => applyAction(game(), { type: 'ROLL' }, 1)).toThrow(RuleError);
    expect(() => act(game(), 'BUY')).toThrow(RuleError);
    expect(() => act(game(), 'END')).toThrow(RuleError);
    expect(() => act(game(), 'toString')).toThrow(RuleError);
  });

  it('출발을 지나면 월급', () => {
    const s = game();
    s.players[0].pos = 38;
    expect(act(rig(s, 1, 3), 'ROLL').players[0].money).toBe(220);
  });

  it('세금은 축제 기금으로 가고 축제 칸에서 받는다', () => {
    let s = game();
    s.players[0].pos = 35;
    s = act(rig(s, 1, 2), 'ROLL');
    expect(s.pool).toBe(15);
    s = act(s, 'END');
    s.players[1].pos = 17;
    s = act(rig(s, 1, 2), 'ROLL');
    expect(s.pool).toBe(0);
    expect(s.players[1].money).toBe(215);
  });

  it('라운드 제한이 지나면 총자산 1위가 우승', () => {
    let s = game(2, { maxRounds: 5 });
    s.round = 5;
    s.turn = 1;
    s.phase = 'end';
    s.players[0].money = 150;
    own(s, 0, [39]);
    s.players[1].money = 189;
    s = act(s, 'END');
    expect(s.phase).toBe('gameover');
    expect(s.result).toMatchObject({ reason: 'rounds', winner: 0 });
  });

  it('공개 상태에는 시드·난수·덱이 없다', () => {
    const view = publicState(game());
    expect(view).not.toHaveProperty('seed');
    expect(view).not.toHaveProperty('rng');
    expect(view).not.toHaveProperty('deck');
  });
});

describe('가게 건설', () => {
  const arrive = (state) => act(rig(state, 1, 2), 'ROLL'); // 3번 왕돈가스 (땅값 8, 건설비 5)

  it('처음 땅을 사면 바로 1호점까지 열 수 있다', () => {
    let s = act(arrive(game()), 'BUY');
    expect(s.phase).toBe('action');
    expect(s.action).toEqual({ kind: 'build', tile: 3, cost: 5, max: 1 });
    expect(() => act(s, 'BUILD', { levels: 2 })).toThrow(RuleError);
    s = act(s, 'BUILD');
    expect(s.level[3]).toBe(1);
    expect(s.players[0].money).toBe(187);
    expect(s.phase).toBe('end');
  });

  it('건설비가 없거나 가게를 못 짓는 땅이면 묻지 않는다', () => {
    const poor = game();
    poor.players[0].money = 12;
    expect(act(arrive(poor), 'BUY').phase).toBe('end');
    const factory = act(act(rig(game(), 2, 3), 'ROLL'), 'BUY'); // 5번 공장
    expect(factory.phase).toBe('end');
  });

  it('다시 오면 한 번에 두 단계까지', () => {
    const s = arrive(own(game(), 0, [3]));
    expect(s.action).toEqual({ kind: 'build', tile: 3, cost: 5, max: 2 });
    const two = act(s, 'BUILD', { levels: 2 });
    expect(two.level[3]).toBe(2);
    expect(two.players[0].money).toBe(190);
    expect(two.events).toContainEqual({ k: 'build', p: 0, tile: 3, levels: 2 });
    expect(act(s, 'BUILD', { levels: 1 }).level[3]).toBe(1);
    for (const levels of [0, 3, 1.5, '2', null]) expect(() => act(s, 'BUILD', { levels })).toThrow(RuleError);
  });

  it('돈과 남은 단계만큼만, 본점이면 묻지 않는다', () => {
    const poor = own(game(), 0, [3]);
    poor.players[0].money = 9;
    expect(arrive(poor).action.max).toBe(1);
    expect(arrive(own(game(), 0, [3], 2)).action.max).toBe(1);
    expect(arrive(own(game(), 0, [3], 3)).phase).toBe('end');
  });
});

describe('남의 땅 매수', () => {
  const arrive = (state) => act(rig(state, 1, 2), 'ROLL');

  it('가격은 땅값과 건설비의 2배', () => {
    expect(acquirePrice(own(game(), 1, [3]), 3)).toBe(16);
    expect(acquirePrice(own(game(), 1, [3], 3), 3)).toBe(46);
    expect(acquirePrice(own(game(), 1, [5]), 5)).toBe(40);
  });

  it('통행료를 낸 뒤 매수하면 가게째 넘어오고 돈은 주인이 받는다', () => {
    let s = arrive(own(game(), 1, [3], 1)); // 통행료 5
    expect(s.action).toEqual({ kind: 'acquire', tile: 3, owner: 1, cost: 26 });
    expect(s.players.map((p) => p.money)).toEqual([195, 205]);
    s = act(s, 'ACQUIRE');
    expect(s.owner[3]).toBe(0);
    expect(s.level[3]).toBe(1);
    expect(s.players.map((p) => p.money)).toEqual([169, 231]);
    expect(s.phase).toBe('end');
    expect(s.offer).toBeNull();
  });

  it('패스할 수 있고, 시간 초과면 사지 않는다', () => {
    const s = arrive(own(game(), 1, [3]));
    expect(timeoutAction(s)).toEqual({ type: 'PASS' });
    const next = act(s, 'PASS');
    expect(next.owner[3]).toBe(1);
    expect(next.phase).toBe('end');
  });

  it('통행료를 낸 뒤 돈이 모자라면 묻지 않는다', () => {
    const s = own(game(), 1, [3]);
    s.players[0].money = 16; // 통행료 1을 내면 15
    expect(arrive(s).phase).toBe('end');
  });

  it('해당하지 않는 선택에는 쓸 수 없다', () => {
    expect(() => act(arrive(game()), 'ACQUIRE')).toThrow(RuleError);
    expect(() => act(arrive(own(game(), 1, [3])), 'BUY')).toThrow(RuleError);
    expect(() => act(arrive(own(game(), 1, [3])), 'BUILD')).toThrow(RuleError);
  });

  it('직접 매각으로 통행료를 낸 다음에 묻는다', () => {
    const s = own(own(game(2, { manualSell: true }), 1, [3], 2), 0, [37, 39]);
    s.players[0].money = 40;
    s.level[3] = 3; // 통행료 25
    s.players[0].money = 20;
    let next = arrive(s);
    expect(next.phase).toBe('debt');
    expect(next.action).toBeNull();
    next = act(next, 'SELL', { tile: 39 }); // +20 → 40, 25 지불 후 15
    expect(next.phase).toBe('end'); // 매수가 46에는 모자란다
    const rich = structuredClone(arrive(s));
    rich.players[0].money = 100;
    expect(act(rich, 'AUTO_SELL').action).toMatchObject({ kind: 'acquire', cost: 46 });
  });

  it('주인이 기권하면 제안이 사라진다', () => {
    const s = arrive(own(game(3), 1, [3]));
    const next = resign(s, 1);
    expect(next.action).toBeNull();
    expect(next.phase).toBe('end');
    expect(next.turn).toBe(0);
    expect(resign(s, 2).action).toMatchObject({ kind: 'acquire' });
  });

  it('매수로도 독점 승리가 된다', () => {
    const s = own(own(game(2, { monopolyWin: true }), 0, [1, 4, 5, 6, 8, 9]), 1, [3]);
    expect(act(arrive(s), 'ACQUIRE').result).toMatchObject({ reason: 'monopoly', winner: 0 });
  });
});

describe('통행료', () => {
  it('전설의 돈가스: 기본 5만, 본점 125만', () => {
    const s = own(game(), 1, [39]);
    expect(rentFor(s, 39)).toBe(5);
    s.level[39] = 3;
    expect(rentFor(s, 39)).toBe(125);
  });

  it('그룹 독점이면 땅 통행료만 2배', () => {
    const s = own(game(), 1, [37, 39]);
    expect(rentFor(s, 39)).toBe(10);
    s.level[39] = 1;
    expect(rentFor(s, 39)).toBe(25);
  });

  it('공장은 보유 수, 설비는 주사위 합', () => {
    const s = game();
    [5, 10, 20, 40].forEach((rent, i) => {
      own(s, 1, [[5, 15, 25, 35][i]]);
      expect(rentFor(s, 5)).toBe(rent);
    });
    own(s, 1, [12]);
    expect(rentFor(s, 12, 9)).toBe(9);
    own(s, 1, [28]);
    expect(rentFor(s, 12, 9)).toBe(27);
  });

  it('남의 땅에 도착하면 낸다', () => {
    const s = act(rig(own(game(), 1, [3]), 1, 2), 'ROLL');
    expect(s.players[0].money).toBe(199);
    expect(s.players[1].money).toBe(201);
  });
});

describe('더블', () => {
  it('더블이면 한 번 더', () => {
    let s = act(rig(game(), 3, 3), 'ROLL');
    expect(s.again).toBe(true);
    s = act(act(s, 'PASS'), 'END');
    expect(s.turn).toBe(0);
    expect(s.phase).toBe('roll');
  });

  it('end phase에서 바로 다시 굴릴 수 있다', () => {
    let s = act(act(rig(game(), 3, 3), 'ROLL'), 'PASS');
    s = act(rig(s, 1, 2), 'ROLL');
    expect(s.players[0].pos).toBe(9);
  });

  it('3연속 더블이면 이동하지 않고 무인도', () => {
    const s = game();
    s.doubles = 2;
    s.players[0].pos = 22;
    const next = act(rig(s, 2, 2), 'ROLL');
    expect(next.players[0]).toMatchObject({ pos: 10, island: 3 });
    expect(next.again).toBe(false);
    expect(act(next, 'END').turn).toBe(1);
  });

  it('더블로 무인도 칸에 도착해도 턴이 끝난다', () => {
    const s = game();
    s.players[0].pos = 6;
    const next = act(rig(s, 2, 2), 'ROLL');
    expect(next.players[0].island).toBe(3);
    expect(next.again).toBe(false);
  });

  it('더블로 오토바이 칸에 도착하면 다음 턴으로 넘어간다', () => {
    const s = game();
    s.players[0].pos = 26;
    const next = act(rig(s, 2, 2), 'ROLL');
    expect(next.players[0].bikePending).toBe(true);
    expect(next.again).toBe(false);
  });
});

describe('튀김기 수리중', () => {
  const jailed = () => {
    const s = game();
    Object.assign(s.players[0], { pos: 10, island: 3 });
    s.phase = 'island';
    return s;
  };

  it('더블이면 탈출해 이동하고, 추가 턴은 없다', () => {
    const s = act(rig(jailed(), 2, 2), 'ROLL');
    expect(s.players[0]).toMatchObject({ island: 0, pos: 14 });
    expect(s.again).toBe(false);
  });

  it('3번 실패하면 풀려난다', () => {
    let s = jailed();
    for (let left = 2; left >= 0; left--) {
      s = act(rig(s, 1, 2), 'ROLL');
      expect(s.players[0]).toMatchObject({ island: left, pos: 10 });
      s = act(s, 'END');
      s = act(rig(s, 1, 2), 'ROLL'); // 상대 턴
      if (s.phase === 'action') s = act(s, 'PASS');
      s = act(s, 'END');
      s.players[1].pos = 0;
    }
    expect(s.phase).toBe('roll');
  });

  it('20만을 내면 바로 굴릴 수 있다', () => {
    const s = act(jailed(), 'PAY_ISLAND');
    expect(s.players[0]).toMatchObject({ money: 180, island: 0 });
    expect(s.phase).toBe('roll');
  });

  it('돈이 모자라면 낼 수 없다', () => {
    const s = jailed();
    s.players[0].money = 19;
    expect(() => act(s, 'PAY_ISLAND')).toThrow(RuleError);
  });

  it('탈출권을 쓰면 한 장 줄어든다', () => {
    const s = jailed();
    expect(() => act(s, 'USE_ESCAPE')).toThrow(RuleError);
    s.players[0].escapeCards = 1;
    expect(act(s, 'USE_ESCAPE').players[0]).toMatchObject({ escapeCards: 0, island: 0 });
  });
});

describe('배달 오토바이', () => {
  const riding = () => {
    const s = game();
    Object.assign(s.players[0], { pos: 30, bikePending: true });
    s.phase = 'bike';
    return s;
  };

  it('5만을 내고 이동하며 출발을 지나면 월급', () => {
    const s = act(riding(), 'BIKE', { to: 3 });
    expect(s.players[0]).toMatchObject({ pos: 3, money: 215, bikePending: false });
    expect(s.phase).toBe('action');
  });

  it('잘못된 목적지는 거절', () => {
    for (const to of [30, -1, 40, 1.5, '3', undefined]) {
      expect(() => act(riding(), 'BIKE', { to })).toThrow(RuleError);
    }
  });

  it('그냥 주사위를 굴리면 대기가 사라진다', () => {
    const s = act(rig(riding(), 1, 3), 'ROLL');
    expect(s.players[0]).toMatchObject({ pos: 34, bikePending: false });
  });
});

describe('황금 소스 카드', () => {
  it('길 잃음: 뒤로 3칸 가서 도착 효과', () => {
    const s = draw(game(), '길 잃음');
    expect(s.players[0].pos).toBe(4);
    expect(s.phase).toBe('action');
    expect(s.players[0].money).toBe(200);
  });

  it('출발로 이동하면 월급', () => {
    expect(draw(game(), '출발로 이동').players[0]).toMatchObject({ pos: 0, money: 220 });
  });

  it('생일 축하: 모두에게 5만, 못 내면 파산', () => {
    const s = game(3);
    s.players[2].money = 2;
    const next = draw(s, '생일 축하');
    expect(next.players[0].money).toBe(207);
    expect(next.players[1].money).toBe(195);
    expect(next.players[2].bankrupt).toBe(true);
  });

  it('리뷰 이벤트: 모두에게 3만 지급', () => {
    const next = draw(game(3), '리뷰 이벤트');
    expect(next.players.map((p) => p.money)).toEqual([194, 203, 203]);
  });

  it('리뷰 이벤트를 못 내면 남은 돈을 나눠 주고 파산', () => {
    const s = game(3);
    s.players[0].money = 5;
    const next = draw(s, '리뷰 이벤트');
    expect(next.players[0].bankrupt).toBe(true);
    expect(next.players[1].money + next.players[2].money).toBe(405);
    expect(next.turn).toBe(1);
  });

  it('가게 리모델링: 단계 1개당 3만', () => {
    expect(draw(own(game(), 0, [1, 3], 2), '가게 리모델링').players[0].money).toBe(188);
  });

  it('탈출권 보관, 보유 중에는 덱을 다시 섞어도 안 나온다', () => {
    const s = draw(game(), '수리 기사 호출권');
    expect(s.players[0].escapeCards).toBe(1);
    const again = structuredClone(s);
    again.turn = 1;
    again.phase = 'roll';
    again.players[1].pos = 4;
    again.deck = [];
    const next = act(rig(again, 1, 2), 'ROLL');
    expect(next.deck).not.toContain(cardIndex('수리 기사 호출권'));
  });
});

describe('매각과 파산', () => {
  it('가게 단계(건설비 절반)를 먼저, 싼 것부터 판다', () => {
    const s = own(game(), 0, [1, 39], 1);
    s.players[0].money = 0;
    autoLiquidate(s, 0, 3);
    expect(s.level[1]).toBe(0);
    expect(s.level[39]).toBe(0);
    expect(s.owner[1]).toBe(0);
    expect(s.players[0].money).toBe(12); // 2 + 10
    autoLiquidate(s, 0, 13);
    expect(s.owner[1]).toBe(-1);
    expect(s.owner[39]).toBe(0);
    expect(s.players[0].money).toBe(15);
  });

  it('정리해서 낼 수 있으면 파산하지 않는다', () => {
    const s = own(own(game(), 1, [3], 3), 0, [39]);
    s.players[0].money = 10;
    const next = act(rig(s, 1, 2), 'ROLL');
    expect(next.players[0]).toMatchObject({ bankrupt: false, money: 5 });
    expect(next.owner[39]).toBe(-1);
  });

  it('모자라면 파산: 현금은 채권자, 땅은 은행', () => {
    const s = own(own(game(3), 1, [3], 3), 0, [6]);
    s.players[0].money = 4;
    const next = act(rig(s, 1, 2), 'ROLL');
    expect(next.players[0]).toMatchObject({ bankrupt: true, money: 0 });
    expect(next.players[1].money).toBe(209); // 4 + 땅 매각 5
    expect(next.owner[6]).toBe(-1);
    expect(next.turn).toBe(1);
  });

  it('한 명만 남으면 게임 종료', () => {
    const s = own(game(), 1, [3], 3);
    s.players[0].money = 1;
    const next = act(rig(s, 1, 2), 'ROLL');
    expect(next.phase).toBe('gameover');
    expect(next.result).toMatchObject({ reason: 'survivor', winner: 1 });
    expect(() => act(next, 'ROLL')).toThrow(RuleError);
  });

  const inDebt = () => {
    const s = own(own(game(2, { manualSell: true }), 1, [3], 2), 0, [37, 39]);
    s.players[0].money = 0;
    return act(rig(s, 1, 2), 'ROLL'); // 통행료 12
  };

  it('직접 매각: 고른 땅을 팔고, 다 모이면 지불', () => {
    let s = inDebt();
    expect(s.phase).toBe('debt');
    expect(() => act(s, 'END')).toThrow(RuleError);
    expect(() => act(s, 'SELL', { tile: 3 })).toThrow(RuleError);
    s = act(s, 'SELL', { tile: 39 });
    expect(s.phase).toBe('end');
    expect(s.owner[37]).toBe(0);
    expect(s.players[0].money).toBe(8);
    expect(s.players[1].money).toBe(212);
  });

  it('직접 매각: 알아서 팔기와 시간 초과', () => {
    const s = inDebt();
    expect(timeoutAction(s)).toEqual({ type: 'AUTO_SELL' });
    expect(act(s, 'AUTO_SELL').phase).toBe('end');
  });

  it('직접 매각 중 받을 사람이 기권하면 은행에 낸다', () => {
    const s = own(own(game(3, { manualSell: true }), 1, [3], 2), 0, [39]);
    s.players[0].money = 0;
    const next = resign(act(rig(s, 1, 2), 'ROLL'), 1);
    expect(next.debt.payments).toEqual([{ to: 'bank', amount: 12 }]);
  });

  it('총자산은 현금 + 땅값 + 건설비', () => {
    expect(totalAssets(own(game(), 0, [39], 2), 0)).toBe(280);
  });
});

describe('기권', () => {
  it('차례인 사람이 기권하면 다음 사람', () => {
    const s = resign(game(3), 0);
    expect(s.turn).toBe(1);
    expect(s.players[0].bankrupt).toBe(true);
  });

  it('차례가 아닌 사람이 기권해도 차례는 그대로', () => {
    expect(resign(game(3), 2).turn).toBe(0);
  });
});

describe('독점 승리', () => {
  it('그룹 3개 또는 한 변 전부', () => {
    expect(checkMonopolyWin(own(game(), 0, [1, 3, 4, 6, 8, 9]), 0)).toBe(false);
    expect(checkMonopolyWin(own(game(), 0, [1, 3, 4, 6, 8, 9, 37, 39]), 0)).toBe(true);
    const line = TILES.slice(0, 10).filter(isOwnable).map((t) => t.id);
    expect(checkMonopolyWin(own(game(), 0, line), 0)).toBe(true);
  });

  it('옵션을 켠 경우에만 구매 즉시 승리', () => {
    for (const monopolyWin of [true, false]) {
      const s = own(game(2, { monopolyWin }), 0, [1, 4, 5, 6, 8, 9]);
      const next = act(act(rig(s, 1, 2), 'ROLL'), 'BUY');
      expect(next.phase === 'gameover').toBe(monopolyWin);
    }
  });
});

describe('무작위 대전', () => {
  it('어떤 선택을 해도 게임이 끝나고 불변식이 유지된다', () => {
    let finished = 0;
    for (let seed = 1; seed <= 400; seed++) {
      let pick = seed;
      const chance = (n) => (pick = (pick * 48271) % 2147483647) % n;
      const count = 2 + (seed % 7);
      let s = createGame(
        names.slice(0, count).map((name) => ({ name, color: '#000' })),
        { maxRounds: 5 + (seed % 60), manualSell: seed % 2 === 0, monopolyWin: seed % 3 === 0 },
        seed,
      );
      for (let step = 0; step < 6000 && s.phase !== 'gameover'; step++) {
        let action = timeoutAction(s);
        if (s.phase === 'action' && chance(4) > 0) {
          action = { type: s.action.kind.toUpperCase() };
          if (s.action.kind === 'build') action.levels = 1 + chance(s.action.max);
        }
        if (s.phase === 'bike' && s.players[s.turn].money >= 5 && chance(2)) action = { type: 'BIKE', to: chance(30) };
        if (s.phase === 'debt' && chance(2)) action = { type: 'SELL', tile: s.owner.indexOf(s.turn) };
        if (s.phase === 'island' && s.players[s.turn].money >= 20 && chance(3) === 0) action = { type: 'PAY_ISLAND' };
        s = applyAction(s, action);
        for (const p of s.players) {
          expect(p.money).toBeGreaterThanOrEqual(0);
          expect(Number.isInteger(p.money)).toBe(true);
        }
        s.owner.forEach((o, i) => {
          if (o >= 0) expect(s.players[o].bankrupt).toBe(false);
          else expect(s.level[i]).toBe(0);
        });
        if (s.phase !== 'gameover') expect(s.players[s.turn].bankrupt).toBe(false);
      }
      if (s.phase === 'gameover') finished++;
    }
    expect(finished).toBe(400);
  }, 60_000);
});
