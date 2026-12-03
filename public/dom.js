// 작은 DOM 도우미. 문자열은 항상 텍스트로 넣는다 (닉네임에 HTML이 들어와도 안전)
import { BOARD_SIZES, BOARD_LABELS, DEFAULT_BOARD_SIZE, THEME_IDS, THEME_LABELS } from './shared/tiles.js';

export const $ = (selector, root = document) => root.querySelector(selector);

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'style') for (const [k, v] of Object.entries(value)) el.style.setProperty(k, v);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el) el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const won = (n) => `${n}만`;

/** body를 주면 POST. 실패하면 서버 문구와 status를 담아 던진다 */
export async function api(path, body) {
  let response;
  try {
    response = await fetch(`/api/${path}`, body === undefined
      ? undefined
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error('서버에 연결하지 못했어요.'), { status: 0 });
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error(data?.error ?? '요청에 실패했어요.'), { status: response.status });
  return data;
}

export function toast(message) {
  document.querySelector('.toast')?.remove();
  const el = h('div', { class: 'toast', role: 'status' }, message);
  document.body.append(el);
  setTimeout(() => el.remove(), 2800);
}

/** 저장소를 못 쓰는 환경(사생활 보호 모드 등)에서도 동작하게 감싼다 */
export const store = {
  get(key, fallback = null) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // 저장 못 해도 게임은 계속
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // 무시
    }
  },
};

/** 설정 입력 폼. read()로 값을 가져온다 */
export function settingsForm(limits, values = {}) {
  const number = (key, label, step) =>
    h('label', { class: 'field' }, h('span', {}, label),
      h('input', { type: 'number', name: key, min: limits[key].min, max: limits[key].max, step, value: values[key] ?? limits[key].def }));
  const select = (key, label, options, labels, fallback) =>
    h('label', { class: 'field' }, h('span', {}, label),
      h('select', { name: key }, options.map((option) =>
        h('option', { value: option, selected: option === (values[key] ?? fallback) }, labels[option] ?? String(option)))));
  const check = (key, label) =>
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: key, checked: Boolean(values[key]) }), h('span', {}, label));
  const el = h('div', { class: 'settings' },
    h('div', { class: 'fields' },
      number('maxPlayers', '최대 인원', 1),
      number('startMoney', '시작 자금(만)', 50),
      number('maxRounds', '라운드 제한', 5),
      select('boardSize', '보드 크기', BOARD_SIZES, BOARD_LABELS, DEFAULT_BOARD_SIZE),
      select('theme', '테마', THEME_IDS, THEME_LABELS, THEME_IDS[0])),
    check('monopolyWin', '독점 승리 (그룹 3개 또는 한 변 전부)'),
    check('manualSell', '돈이 모자라면 팔 땅 직접 고르기'));
  const read = () =>
    Object.fromEntries([...el.querySelectorAll('input, select')].map((i) => [i.name, i.type === 'checkbox' ? i.checked : i.type === 'number' || i.name === 'boardSize' ? Number(i.value) : i.value]));
  return { el, read };
}

export function colorPicker(colors, selected, taken, onPick) {
  return h('div', { class: 'swatches', role: 'group', 'aria-label': '색 선택' },
    colors.map((color, i) =>
      h('button', {
        type: 'button',
        class: `swatch${color === selected ? ' selected' : ''}`,
        style: { '--c': color },
        disabled: taken.has(color),
        'aria-label': `색 ${i + 1}`,
        'aria-pressed': String(color === selected),
        onclick: () => onPick(color),
      })));
}
