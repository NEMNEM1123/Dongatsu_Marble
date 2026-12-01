// 시드 기반 난수 (mulberry32). 난수 상태를 게임 state에 담아 재현할 수 있게 한다.

/** state.rng를 한 칸 진행하고 [0, 1) 값을 돌려준다. */
export function random(state) {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** 0 이상 n 미만 정수 */
export const randomInt = (state, n) => Math.floor(random(state) * n);

export const rollDie = (state) => randomInt(state, 6) + 1;

export function shuffle(state, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(state, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
