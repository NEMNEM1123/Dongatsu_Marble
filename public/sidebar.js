// 게임 화면 사이드바: 접고 펴기, 채팅/기록 탭, 접혀 있을 때의 안 읽은 채팅 수
import { $, h, won, store } from './dom.js';

const NARROW = '(max-width: 820px)';
const WIDE_ENOUGH = 1000; // 이보다 넓으면 처음에는 펴 둔다

export function createSidebar() {
  const play = $('#play');
  const side = $('#side');
  const toggle = $('#side-toggle');
  const close = $('#side-close');
  const chips = $('#chips');
  const tabs = [...side.querySelectorAll('[role=tab]')];
  const narrow = window.matchMedia(NARROW);

  // 좁은 화면에서는 보드를 덮으므로 항상 접힌 채로 시작한다
  let open = !narrow.matches && store.get('dm:side', window.innerWidth >= WIDE_ENOUGH);
  let tab = 'chat';
  let unread = 0;

  const chatVisible = () => open && tab === 'chat';

  function draw() {
    if (chatVisible()) unread = 0;
    play.classList.toggle('side-open', open);
    side.inert = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.querySelector('span').textContent = open ? '접기 ▶' : '◀ 현황·채팅';
    for (const badge of play.querySelectorAll('.badge-unread')) {
      badge.hidden = !unread;
      badge.textContent = unread > 9 ? '9+' : String(unread);
    }
    for (const button of tabs) {
      const selected = button.dataset.tab === tab;
      button.setAttribute('aria-selected', String(selected));
      $(`#${button.dataset.tab === 'chat' ? 'chat' : 'log'}`).hidden = !selected;
    }
    if (chatVisible()) {
      const list = $('#chat-list');
      list.scrollTop = list.scrollHeight;
    }
  }

  function setOpen(value) {
    open = value;
    if (!narrow.matches) store.set('dm:side', value);
    draw();
  }

  toggle.addEventListener('click', () => setOpen(!open));
  close.addEventListener('click', () => setOpen(false));
  side.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || !$('#emotes').hidden) return;
    setOpen(false);
    toggle.focus();
  });
  for (const button of tabs) {
    button.addEventListener('click', () => {
      tab = button.dataset.tab;
      draw();
    });
  }
  draw();

  return {
    /** 새 채팅이 왔다 */
    notify() {
      if (chatVisible()) return;
      unread += 1;
      draw();
    },

    /** 접혀 있을 때 보드 위에 남기는 이름·금액 */
    chips(game, you, local) {
      chips.replaceChildren(...game.players.map((p) => h('li', {
        class: [game.turn === p.id && game.phase !== 'gameover' && 'current', p.bankrupt && 'out'].filter(Boolean).join(' '),
        style: { '--c': p.color },
      },
      h('span', { class: 'dot' }),
      h('b', {}, p.name, !local && p.id === you ? ' (나)' : ''),
      h('strong', {}, p.bankrupt ? '파산' : won(p.money)))));
    },
  };
}
