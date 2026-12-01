import { describe, it, expect } from 'vitest';
import { nicknameProblem, passwordProblem, cleanText, hashPassword, safeEqual, randomHex, dayOf } from '../src/accounts.js';
import { newMatchStats, trackStats, summarizeMatch } from '../src/insights.js';
import { createGame, applyAction, timeoutAction } from '../src/game/rules.js';

describe('계정 검사', () => {
  it('닉네임은 2~12자의 한글·영문·숫자·_', () => {
    expect(nicknameProblem('돈가스_1')).toBeNull();
    for (const bad of ['a', 'a'.repeat(13), '띄 어', '<b>', '', null, 7]) expect(nicknameProblem(bad)).not.toBeNull();
  });

  it('운영자 사칭 닉네임은 거절', () => {
    for (const bad of ['Admin', 'ad_min1', '관리자', '진짜운영자']) expect(nicknameProblem(bad)).not.toBeNull();
  });

  it('비밀번호 길이', () => {
    expect(passwordProblem('x'.repeat(6))).toBeNull();
    expect(passwordProblem('x'.repeat(5))).not.toBeNull();
    expect(passwordProblem('x'.repeat(73))).not.toBeNull();
    expect(passwordProblem(undefined)).not.toBeNull();
  });

  it('해시는 salt에 따라 다르고 비교할 수 있다', async () => {
    const salt = randomHex(16);
    const password = randomHex(8);
    const a = await hashPassword(password, salt, 1000);
    expect(safeEqual(a, await hashPassword(password, salt, 1000))).toBe(true);
    expect(safeEqual(a, await hashPassword(password, randomHex(16), 1000))).toBe(false);
  });

  it('제어 문자를 지우고 줄바꿈은 남긴다', () => {
    expect(cleanText('  a\u0000b\r\n\n\n\nc ')).toBe('a b\n\nc');
    expect(cleanText(12)).toBe('');
  });

  it('날짜 경계는 한국 시간', () => {
    expect(dayOf(Date.parse('2026-12-01T14:59:00Z'))).toBe('2026-12-01');
    expect(dayOf(Date.parse('2026-12-01T15:00:00Z'))).toBe('2026-12-02');
  });
});

describe('판 통계', () => {
  it('끝까지 진행한 판의 구매·통행료·카드가 요약에 담긴다', () => {
    let game = createGame(['가', '나', '다'].map((name) => ({ name, color: '#000' })), { maxRounds: 20 }, 11);
    const stats = newMatchStats(1000);
    let buys = 0;
    let rentTotal = 0;
    for (let i = 0; i < 2000 && game.phase !== 'gameover'; i++) {
      const action = game.phase === 'action' ? { type: game.action.kind === 'buy' ? 'BUY' : 'BUILD' } : timeoutAction(game);
      if (action.type === 'BUY') buys += 1;
      game = applyAction(game, action);
      rentTotal += game.events.filter((e) => e.k === 'rent').reduce((sum, e) => sum + e.amount, 0);
      trackStats(stats, game.events, i % 10 === 0 ? 'timeout' : 'player');
    }
    expect(game.phase).toBe('gameover');
    const summary = summarizeMatch('id', stats, game, [101, 102, 103], 61_000);
    const sum = (key) => Object.values(summary.tiles).reduce((total, t) => total + t[key], 0);
    expect(sum('buys')).toBe(buys);
    expect(sum('rentTotal')).toBe(rentTotal);
    expect(summary.timeouts).toBeGreaterThan(0);
    expect(summary.actions + summary.timeouts).toBe(game.seq);
    expect(summary.players.filter((p) => p.win)).toHaveLength(1);
    expect(summary.players.map((p) => p.userId).sort()).toEqual([101, 102, 103]);
    for (const p of summary.players) expect(p.userId).toBe(101 + p.seat);
    expect(summary.winnerTiles.every((tile) => game.owner[tile] === game.result.winner)).toBe(true);
    expect(summary.endedAt - summary.startedAt).toBe(60_000);
  });
});
