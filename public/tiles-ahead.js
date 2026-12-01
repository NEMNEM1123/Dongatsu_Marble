// 주사위를 굴리기 전에 보여 주는 앞의 칸 수
import { BOARD_SIZE } from './shared/tiles.js';

export const STEP_COUNT = 12;

/** from에서 1~12칸 앞. 주사위 두 개로는 1이 안 나와서 reachable로 구분한다 */
export const tilesAhead = (from) => Array.from({ length: STEP_COUNT }, (_, i) => ({
  steps: i + 1,
  tile: (from + i + 1) % BOARD_SIZE,
  reachable: i > 0,
}));
