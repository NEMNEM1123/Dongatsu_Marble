// 채팅·이모티콘 검사와 도배 방지 (순수 함수)
import { cleanText } from './accounts.js';
import { CHAT_MAX_LENGTH, EMOTES } from './game/tiles.js';

export const CHAT_HISTORY = 40; // 다시 들어온 사람에게 보여 줄 개수
const BURST = 5; // WINDOW_MS 동안 보낼 수 있는 개수
const WINDOW_MS = 6_000;

/** 보낼 수 있는 내용이면 { text } 또는 { emote }, 아니면 null */
export function chatContent(msg) {
  if (msg.type === 'EMOTE') {
    return EMOTES.some((e) => e.id === msg.emote) ? { emote: msg.emote } : null;
  }
  const text = cleanText(msg.text).replace(/\s+/g, ' ').trim();
  return text && text.length <= CHAT_MAX_LENGTH ? { text } : null;
}

/**
 * 보낸 시각 목록(recent)으로 도배를 막는다.
 * 보내도 되면 새 목록을, 너무 빠르면 null을 돌려준다.
 */
export function allowChat(recent = [], now) {
  const live = recent.filter((at) => now - at < WINDOW_MS);
  return live.length < BURST ? [...live, now] : null;
}
