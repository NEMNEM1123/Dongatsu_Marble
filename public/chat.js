// 게임 중 대화창과 이모티콘. 글자는 모두 텍스트 노드로 넣는다
import { $, h, store } from './dom.js';
import { EMOTES, CHAT_MAX_LENGTH } from './shared/tiles.js';

const KEEP = 60;

export const emoteImage = (id, props = {}) => {
  const emote = EMOTES.find((e) => e.id === id);
  return h('img', { src: `/assets/img/emote_${emote?.id ?? 'hi'}.webp`, alt: emote?.name ?? '', draggable: false, ...props });
};

/** 말 위에 띄울 말풍선의 내용 */
export const bubbleContent = (entry) => (entry.emote ? emoteImage(entry.emote) : h('span', {}, entry.text));

/**
 * send: 서버(또는 로컬)로 보낸다. onBubble: 새 말이 오면 보드에 말풍선을 띄운다.
 * local이면 한 기기를 같이 쓰므로 글 입력 없이 이모티콘만 쓴다.
 */
export function createChat({ send, onBubble, local }) {
  const root = $('#chat');
  const list = $('#chat-list');
  const form = $('#chat-form');
  const input = form.querySelector('input');
  const toggle = $('#emote-toggle');
  const picker = $('#emotes');
  input.maxLength = CHAT_MAX_LENGTH;

  picker.append(...EMOTES.map((emote) => h('button', {
    type: 'button',
    class: 'emote',
    title: emote.name,
    onclick: () => {
      send({ type: 'EMOTE', emote: emote.id });
      if (!local) open(false);
    },
  }, emoteImage(emote.id), h('small', {}, emote.name))));

  function open(value) {
    picker.hidden = !value;
    toggle.setAttribute('aria-expanded', String(value));
  }
  toggle.addEventListener('click', () => open(picker.hidden));
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !local) open(false);
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    send({ type: 'CHAT', text });
    input.value = '';
  });

  if (local) {
    root.classList.add('local');
    form.hidden = true;
    open(true);
  }

  // 말풍선은 끌 수 있다
  const mute = $('#bubble-toggle');
  let bubbles = store.get('dm:bubbles', true);
  const drawMute = () => {
    mute.textContent = bubbles ? '말풍선 끄기' : '말풍선 켜기';
  };
  mute.addEventListener('click', () => {
    bubbles = !bubbles;
    store.set('dm:bubbles', bubbles);
    drawMute();
  });
  drawMute();

  const line = (entry) => h('li', { class: entry.emote ? 'sticker' : '' },
    h('b', { style: { '--c': entry.color } }, entry.name),
    bubbleContent(entry));

  function append(entry) {
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    const el = line(entry);
    list.append(el);
    while (list.children.length > KEEP) list.firstChild.remove();
    const stick = () => {
      if (atBottom) list.scrollTop = list.scrollHeight;
    };
    stick();
    el.querySelector('img')?.addEventListener('load', stick, { once: true });
  }

  return {
    add(entry) {
      append(entry);
      if (bubbles) onBubble(entry);
    },
    /** 다시 접속했을 때 지난 대화. 말풍선은 띄우지 않는다 */
    reset(entries) {
      list.replaceChildren();
      for (const entry of entries) append(entry);
      list.scrollTop = list.scrollHeight;
    },
  };
}

/** 대기실 채팅. 대기실 화면은 다시 그려지므로 요소를 한 번만 만들어 계속 쓴다 */
export function createLobbyChat({ send }) {
  const list = h('ul', { class: 'lobby-chat-list', 'aria-live': 'polite' });
  const input = h('input', { name: 'text', 'aria-label': '채팅 입력', placeholder: '메시지 입력', maxLength: CHAT_MAX_LENGTH, autocomplete: 'off' });
  const picker = h('div', { class: 'emotes', role: 'group', 'aria-label': '이모티콘', hidden: true },
    EMOTES.map((emote) => h('button', {
      type: 'button', class: 'emote', title: emote.name,
      onclick: () => {
        send({ type: 'EMOTE', emote: emote.id });
        picker.hidden = true;
      },
    }, emoteImage(emote.id), h('small', {}, emote.name))));
  const toggle = h('button', {
    type: 'button', class: 'btn ghost emote-open', 'aria-label': '이모티콘',
    onclick: () => { picker.hidden = !picker.hidden; },
  }, emoteImage('laugh'));
  const form = h('form', {
    class: 'lobby-chat-form',
    onsubmit: (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      send({ type: 'CHAT', text });
      input.value = '';
    },
  }, toggle, input, h('button', { class: 'btn primary small' }, '보내기'));
  const el = h('section', { class: 'card lobby-chat' }, h('h2', {}, '대화'), list, picker, form);

  function append(entry) {
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    const item = h('li', { class: entry.emote ? 'sticker' : '' },
      h('b', { style: { '--c': entry.color } }, entry.name), bubbleContent(entry));
    list.append(item);
    while (list.children.length > KEEP) list.firstChild.remove();
    const stick = () => { if (atBottom) list.scrollTop = list.scrollHeight; };
    stick();
    item.querySelector('img')?.addEventListener('load', stick, { once: true });
  }

  return {
    el,
    add: append,
    reset(entries) {
      list.replaceChildren();
      for (const entry of entries) append(entry);
      list.scrollTop = list.scrollHeight;
    },
  };
}
