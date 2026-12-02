import { boardOfGame } from './game/tiles.js';

// 한 판 동안의 통계를 모은다 (순수 함수). 방이 들고 있다가 끝날 때 한 번에 기록한다

export function newMatchStats(now) {
  return { startedAt: now, actions: 0, timeouts: 0, resigns: 0, bankrupts: 0, tiles: {}, cards: {} };
}

function tileEntry(stats, id) {
  stats.tiles[id] ??= { buys: 0, builds: 0, rents: 0, rentTotal: 0 };
  return stats.tiles[id];
}

/** 행동 하나가 만든 state.events를 누적한다. kind: 'player' | 'timeout' | 'resign' */
export function trackStats(stats, events, kind = 'player') {
  if (kind === 'timeout') stats.timeouts += 1;
  else if (kind === 'resign') stats.resigns += 1;
  else stats.actions += 1;
  for (const event of events) {
    if (event.k === 'buy') tileEntry(stats, event.tile).buys += 1;
    else if (event.k === 'build') tileEntry(stats, event.tile).builds += event.levels;
    else if (event.k === 'rent') {
      const entry = tileEntry(stats, event.tile);
      entry.rents += 1;
      entry.rentTotal += event.amount;
    } else if (event.k === 'card') stats.cards[event.card] = (stats.cards[event.card] ?? 0) + 1;
    else if (event.k === 'bankrupt') stats.bankrupts += 1;
  }
}

/** 리더보드·인사이트에 남길 한 판의 요약. userIds는 플레이어 번호 순서 */
export function summarizeMatch(gameId, stats, game, userIds, now) {
  const { result } = game;
  // 칸 통계는 보드 크기와 상관없이 쌓이도록 기본 보드의 칸 번호(key)로 모은다
  const { tiles } = boardOfGame(game);
  const tileStats = {};
  for (const [id, entry] of Object.entries(stats.tiles)) tileStats[tiles[id].key] = entry;
  return {
    gameId,
    ...stats,
    tiles: tileStats,
    endedAt: now,
    rounds: game.round,
    reason: result.reason,
    monopolyWin: game.settings.monopolyWin,
    manualSell: game.settings.manualSell,
    players: result.ranking.map((row) => ({
      userId: userIds[row.player],
      seat: row.player,
      win: row.player === result.winner,
      assets: row.assets,
      bankrupt: row.bankrupt,
    })),
    winnerTiles: game.owner.flatMap((owner, tile) => (owner === result.winner ? [tiles[tile].key] : [])),
  };
}
