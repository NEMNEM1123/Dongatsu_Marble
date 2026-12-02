// 땅을 건드리는 황금 소스 카드의 화면 문구
import { boardOfGame, LEVEL_NAMES } from './shared/tiles.js';
import { exposedTiles, exposedShops } from './shared/rules.js';

/** 상대를 고를 때 버튼에 붙이는 요약. 카드가 건드릴 수 있는 것(랜드마크 제외)만 센다 */
export function targetSummary(game, player, effect) {
  if (effect !== 'sabotage') return `땅 ${exposedTiles(game, player).length}칸`;
  return `가게 ${exposedShops(game, player).length}곳`;
}

/** transfer·upgrade·downgrade 사건 → 안내 문구, 칸 위에 띄울 글자 */
export function cardEventText(game, event) {
  const tile = boardOfGame(game).tiles[event.tile].name;
  const name = game.players[event.p].name;
  if (event.k === 'transfer') {
    return { message: `${tile}: ${game.players[event.from].name} → ${name}`, popup: `${name} 차지!`, tone: 'good' };
  }
  // 한 행동에서 같은 칸이 두 번 바뀌지 않으므로 지금 단계가 바뀐 뒤의 단계다
  const level = LEVEL_NAMES[game.level[event.tile]];
  return event.k === 'upgrade'
    ? { message: `${name}의 ${tile} 업그레이드! (${level})`, popup: `${level} 오픈!`, tone: 'good' }
    : { message: `${name}의 ${tile} 단계 하락 (${level})`, popup: '1단계 하락', tone: 'bad' };
}
