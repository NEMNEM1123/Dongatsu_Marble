// 이 기기의 화면 설정. 메인 메뉴와 게임 화면의 "설정" 창이 같이 쓴다
import { h, store } from './dom.js';

const QUALITIES = { auto: '자동', low: '낮음 (가벼움)', normal: '보통', high: '높음', ultra: '최고 (고사양)' };

/** 설정 창의 내용. use3d가 false면 화질을 고를 수 없다. onQuality는 고르는 즉시 불린다 */
export function viewSettings({ use3d = true, onQuality } = {}) {
  const saved = store.get('dm:quality', 'auto');
  const select = h('select', {
    onchange: () => {
      store.set('dm:quality', select.value);
      onQuality?.(select.value);
    },
  }, Object.entries(QUALITIES).map(([value, label]) => h('option', { value, selected: value === saved }, label)));
  return h('div', { class: 'stack' },
    h('h2', {}, '설정'),
    use3d
      ? h('label', { class: 'field' }, h('span', {}, '3D 화질 (해상도)'), select)
      : h('p', { class: 'hint' }, '화질 설정은 3D 보기에서 쓸 수 있어요.'),
    h('p', { class: 'hint' }, '시점 조작: WASD 이동 · Q/E 회전 · R/F 확대/축소 · 0 판 전체 보기. 마우스는 왼쪽 끌기로 회전, 오른쪽 끌기로 이동, 휠로 확대해요.'));
}
