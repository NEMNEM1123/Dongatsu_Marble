// 게임 방법 안내. 한 장씩 넘겨 본다. 메인 메뉴와 게임 화면이 같이 쓴다
import { h, won, store } from './dom.js';
import { SALARY, ISLAND_FEE, BIKE_FEE, ACQUIRE_MULTIPLIER } from './shared/tiles.js';

const SEEN = 'dm:tutorial';

const PAGES = [
  {
    title: '돈가스 부루마블에 어서 오세요',
    image: 'mascot',
    lines: [
      '2~8명이 돌아가며 주사위를 굴리고, 메뉴 땅을 사서 통행료를 받는 게임이에요.',
      '끝까지 파산하지 않고 남거나, 정해진 라운드가 끝났을 때 총자산이 가장 많으면 이겨요.',
    ],
  },
  {
    title: '내 차례에 할 일',
    image: 'tile0',
    lines: [
      '"주사위 굴리기"를 누르면 말이 움직여요. 더블이면 한 번 더 굴려요.',
      `출발을 지나거나 도착하면 월급 ${won(SALARY)}을 받아요.`,
      '도착한 칸에서 할 일을 고른 뒤 "턴 종료"를 눌러요. 온라인 대전은 제한 시간이 있어요.',
    ],
  },
  {
    title: '땅 사기와 가게 짓기',
    image: 'store3',
    lines: [
      '빈 땅에 도착하면 살 수 있고, 메뉴 땅에는 가게를 지어 통행료를 올려요.',
      '같은 색 그룹을 모두 가지면 땅 통행료가 2배예요.',
      `남의 땅은 통행료를 낸 뒤 (땅값 + 건설비)의 ${ACQUIRE_MULTIPLIER}배로 매수할 수 있어요.`,
      '★ 특수 지역은 본점인 상태로 다시 오면 랜드마크를 지을 수 있어요.',
    ],
  },
  {
    title: '특별한 칸',
    image: 'card',
    lines: [
      '황금 소스: 카드를 한 장 뽑아요.',
      `튀김기 수리중: 더블, ${won(ISLAND_FEE)}, 탈출권으로 빠져나와요.`,
      `배달 오토바이: 다음 턴에 ${won(BIKE_FEE)}을 내고 원하는 칸으로 가요.`,
      '돈가스 축제: 쌓인 축제 기금을 모두 받아요.',
    ],
  },
  {
    title: '화면 조작',
    image: 'tile30',
    lines: [
      '키보드: WASD 이동 · Q/E 회전 · R/F 확대/축소 · 0 판 전체 보기.',
      '마우스: 왼쪽 끌기 회전 · 오른쪽 끌기 이동 · 휠 확대. 터치는 한 손가락 회전, 두 손가락 확대·이동.',
      '칸을 누르면 가격과 통행료를 볼 수 있어요.',
    ],
  },
];

let dialog = null;

export function openTutorial() {
  if (!dialog) {
    dialog = h('dialog', { class: 'tutorial', 'aria-label': '게임 방법' });
    // 어떻게 닫았든 본 것으로 친다
    dialog.addEventListener('close', () => store.set(SEEN, true));
    document.body.append(dialog);
  }
  let page = 0;
  const draw = () => {
    const { title, image, lines } = PAGES[page];
    const last = page === PAGES.length - 1;
    const next = h('button', {
      type: 'button', class: 'btn primary',
      onclick: () => {
        if (last) return dialog.close();
        page += 1;
        draw();
      },
    }, last ? '시작하기' : '다음');
    dialog.replaceChildren(h('div', { class: 'dialog-body' },
      h('img', { class: 'portrait', src: `/assets/img/${image}.webp`, alt: '' }),
      h('h2', {}, title),
      h('ul', {}, lines.map((line) => h('li', {}, line))),
      h('div', { class: 'dialog-buttons' },
        h('span', { class: 'hint' }, `${page + 1} / ${PAGES.length}`),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => dialog.close() }, '닫기'),
        page > 0 && h('button', { type: 'button', class: 'btn', onclick: () => { page -= 1; draw(); } }, '이전'),
        next)));
    next.focus();
  };
  draw();
  if (!dialog.open) dialog.showModal();
}

/** 처음 온 사람에게 한 번만 보여 준다 */
export function openTutorialOnce() {
  if (!store.get(SEEN)) openTutorial();
}
