import { $, h, toast, store, api, settingsForm, colorPicker, won } from './dom.js';
import { PLAYER_COLORS, SETTING_LIMITS, normalizeSettings } from './shared/tiles.js';
import { createGame } from './shared/rules.js';
import { normalizeLook, PRESET_LOOKS } from './shared/looks.js';
import { createWardrobe } from './wardrobe.js';
import { viewSettings } from './view-settings.js';
import { openTutorial, openTutorialOnce } from './tutorial.js';
import { CLIENT_VERSION } from './shared/version.js';

// 초대 링크로 왔다가 로그인하러 온 경우 돌아갈 방
const nextRoom = /^[A-Z]{4}$/.exec(new URLSearchParams(location.search).get('next') ?? '')?.[0] ?? null;

const goToRoom = (code) => { location.href = `/game.html?room=${code}`; };

// ───────── 설정 ─────────

$('#settings').addEventListener('click', () => {
  const dialog = $('#info');
  dialog.replaceChildren(h('div', { class: 'dialog-body' },
    viewSettings(),
    h('div', { class: 'dialog-buttons' },
      h('button', { type: 'button', class: 'btn ghost', onclick: () => dialog.close() }, '닫기'))));
  dialog.showModal();
});

$('#help').addEventListener('click', openTutorial);

// ───────── 메뉴 탭 ─────────

const tabs = [...document.querySelectorAll('.menu-tabs [role=tab]')];
const TAB_NAMES = tabs.map((t) => t.dataset.tab);
let loggedIn = false;

function showTab(name) {
  for (const tab of tabs) {
    const selected = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    $(`#panel-${tab.dataset.tab}`).hidden = !selected;
  }
  // 새로고침해도 보던 메뉴가 남는다
  history.replaceState(null, '', `${location.pathname}${location.search}#${name}`);
  if (name === 'wardrobe') openMyWardrobe();
  if (name === 'rank') loadLeaderboard();
  if (name === 'me' && loggedIn) loadFeedback();
}

for (const tab of tabs) tab.addEventListener('click', () => showTab(tab.dataset.tab));
$('.menu-tabs').addEventListener('keydown', (event) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (!step) return;
  const next = tabs[(tabs.indexOf(document.activeElement) + step + tabs.length) % tabs.length];
  next.focus();
  showTab(next.dataset.tab);
});
$('#go-login').addEventListener('click', () => showTab('online'));

// ───────── 로그인 ─────────

let registering = false;

function drawAuthMode() {
  $('#auth-title').textContent = registering ? '가입하기' : '로그인';
  $('#auth-submit').textContent = registering ? '가입하고 시작' : '로그인';
  $('#auth-switch').textContent = registering ? '계정이 있어요 (로그인)' : '처음이에요 (가입하기)';
  $('#auth-form [name=password]').autocomplete = registering ? 'new-password' : 'current-password';
  $('#auth-hint').hidden = !registering;
  $('#auth-error').textContent = '';
}

$('#auth-switch').addEventListener('click', () => {
  registering = !registering;
  drawAuthMode();
});

$('#auth-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('#auth-submit');
  const { nickname, password } = event.target.elements;
  button.disabled = true;
  $('#auth-error').textContent = '';
  try {
    await api(registering ? 'register' : 'login', { nickname: nickname.value.trim(), password: password.value });
    password.value = '';
    if (nextRoom) goToRoom(nextRoom);
    else await loadMe();
  } catch (error) {
    $('#auth-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

$('#logout').addEventListener('click', async () => {
  try {
    await api('logout', {});
    await loadMe();
  } catch (error) {
    toast(error.message);
  }
});

async function loadMe() {
  let me = null;
  try {
    me = await api('me');
  } catch (error) {
    if (error.status !== 401) toast(error.message);
  }
  loggedIn = Boolean(me);
  for (const el of document.querySelectorAll('[data-guest]')) el.hidden = loggedIn;
  for (const el of document.querySelectorAll('[data-member]')) el.hidden = !loggedIn;
  if (!me) {
    if (nextRoom) $('#auth-error').textContent = `방 ${nextRoom}에 들어가려면 로그인해 주세요.`;
    return;
  }
  $('#me-name').textContent = me.nickname;
  $('#me-record').textContent = me.games ? `${me.wins}승 / ${me.games}판 · 최고 총자산 ${won(me.bestAssets)}` : '아직 전적이 없어요.';
  $('#admin-link').hidden = !me.isAdmin;
  if (!$('#panel-me').hidden) loadFeedback();
}

async function loadStatus() {
  try {
    const { maintenance } = await api('status');
    const banner = $('#maintenance');
    banner.hidden = !maintenance.on;
    banner.textContent = `🛠 점검 중이에요${maintenance.message ? `: ${maintenance.message}` : ''}`;
  } catch {
    // 상태를 못 읽어도 서버가 요청마다 다시 검사한다
  }
}

// ───────── 방 ─────────

let color = store.get('dm:color', PLAYER_COLORS[0]);
let myWardrobe = null;

function drawColors() {
  $('#colors').replaceChildren(colorPicker(PLAYER_COLORS, color, new Set(), (picked) => {
    color = picked;
    store.set('dm:color', picked);
    myWardrobe?.setColor(picked);
    drawColors();
  }));
}
drawColors();

/** 옷장은 처음 열 때 만든다 (3D 부품을 그때 받는다) */
function openMyWardrobe() {
  if (myWardrobe) return;
  myWardrobe = createWardrobe({
    look: store.get('dm:look'),
    color,
    onChange: (look) => store.set('dm:look', look),
  });
  $('#wardrobe').append(myWardrobe.el);
}

$('#join').addEventListener('submit', (event) => {
  event.preventDefault();
  const code = $('#code').value.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) return toast('방 코드는 영문 4글자예요.');
  goToRoom(code);
});

const createSettings = settingsForm(SETTING_LIMITS, store.get('dm:settings', {}));
$('#create-settings').append(createSettings.el);
$('#create').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  try {
    const settings = normalizeSettings(createSettings.read());
    store.set('dm:settings', settings);
    const { code } = await api('room', { ...settings, v: CLIENT_VERSION });
    goToRoom(code);
  } catch (error) {
    toast(error.message);
    button.disabled = false;
    if (error.status === 401) loadMe();
  }
});

// ───────── 건의 ─────────

const CATEGORY = { bug: '버그', idea: '아이디어', etc: '기타' };

async function loadFeedback() {
  try {
    const entries = await api('feedback');
    $('#feedback-list').replaceChildren(...entries.map((e) =>
      h('article', { class: 'entry' },
        h('p', { class: 'hint' }, `${CATEGORY[e.category]} · ${new Date(e.createdAt).toLocaleDateString('ko-KR')} · ${e.done ? '처리 완료' : '확인 전·처리 중'}`),
        h('p', { class: 'pre' }, e.body),
        e.reply ? h('p', { class: 'pre reply' }, `↳ ${e.reply}`) : null)));
  } catch (error) {
    toast(error.message);
  }
}

$('#feedback-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const { category, body } = event.target.elements;
  const button = event.submitter;
  button.disabled = true;
  try {
    await api('feedback', { category: category.value, body: body.value });
    body.value = '';
    toast('보냈어요. 고마워요!');
    await loadFeedback();
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
});

// ───────── 한 화면 모드 ─────────

// 자리마다 고른 모습과 색. 색은 자리 순서로 정해진다
const localLooks = Array.from({ length: 8 }, (_, i) => normalizeLook(store.get('dm:localLooks', [])[i] ?? PRESET_LOOKS[i]));
const localNames = () => $('#local-names').value.split(',').map((s) => s.trim().slice(0, 10)).filter(Boolean);

function drawLocalPlayers() {
  $('#local-players').replaceChildren(...localNames().slice(0, 8).map((name, i) =>
    h('li', {},
      h('button', {
        type: 'button', class: 'local-player', style: { '--c': PLAYER_COLORS[i] },
        'aria-label': `${name} 옷 입히기`, onclick: () => dressLocal(i, name),
      },
      h('img', { src: `/assets/img/av_outfit_${localLooks[i].outfit}.webp`, alt: '' }),
      h('b', {}, name),
      h('small', {}, '👕 꾸미기')))));
}

function dressLocal(index, name) {
  const dialog = $('#wear-dialog');
  const wardrobe = createWardrobe({
    look: localLooks[index],
    color: PLAYER_COLORS[index],
    onChange: (look) => {
      localLooks[index] = look;
      store.set('dm:localLooks', localLooks);
      drawLocalPlayers();
    },
  });
  dialog.replaceChildren(h('div', { class: 'dialog-body' },
    h('h2', {}, `${name}의 옷장`),
    wardrobe.el,
    h('div', { class: 'dialog-buttons' },
      h('button', { type: 'button', class: 'btn primary', onclick: () => dialog.close() }, '다 골랐어요'))));
  dialog.addEventListener('close', () => {
    wardrobe.destroy();
    dialog.replaceChildren();
  }, { once: true });
  dialog.showModal();
}

$('#local-names').addEventListener('input', drawLocalPlayers);
drawLocalPlayers();

const localSettings = settingsForm(SETTING_LIMITS);
localSettings.el.querySelector('[name=maxPlayers]').closest('label').remove();
$('#local-settings').append(localSettings.el);
$('#local').addEventListener('submit', (event) => {
  event.preventDefault();
  const names = localNames();
  if (names.length < 2 || names.length > 8) return toast('이름을 2~8개 적어 주세요.');
  const players = names.map((name, i) => ({ name, color: PLAYER_COLORS[i], look: localLooks[i] }));
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  store.set('dm:local', createGame(players, localSettings.read(), seed));
  location.href = '/game.html?local=1';
});

if (store.get('dm:local') && store.get('dm:local').phase !== 'gameover') {
  const resume = $('#local-resume');
  resume.hidden = false;
  resume.addEventListener('click', () => { location.href = '/game.html?local=1'; });
}

async function loadLeaderboard() {
  const list = $('#leaderboard');
  try {
    const { top } = await api('leaderboard');
    if (!top.length) return list.replaceChildren(h('li', { class: 'empty' }, '아직 기록이 없어요.'));
    list.replaceChildren(...top.map((row, i) =>
      h('li', {},
        h('span', { class: 'rank' }, String(i + 1)),
        h('b', {}, row.name),
        h('span', {}, `${row.wins}승 / ${row.games}판`),
        h('small', {}, `최고 ${won(row.best_assets)}`))));
  } catch {
    list.replaceChildren(h('li', { class: 'empty' }, '리더보드를 불러오지 못했어요.'));
  }
}

loadStatus();
loadMe();
// 초대 링크로 왔으면 로그인부터
const wanted = location.hash.slice(1);
showTab(!nextRoom && TAB_NAMES.includes(wanted) ? wanted : 'online');
if (!nextRoom) openTutorialOnce(); // 초대받아 온 사람은 바로 들어가게 둔다
