import { $, h, toast, store, settingsForm, colorPicker, won } from './dom.js';
import { PLAYER_COLORS, SETTING_LIMITS, normalizeSettings } from './shared/tiles.js';
import { createGame } from './shared/rules.js';

const nameInput = $('#name');
nameInput.value = store.get('dm:name', '');
nameInput.addEventListener('input', () => store.set('dm:name', nameInput.value.trim()));

let color = store.get('dm:color', PLAYER_COLORS[0]);
function drawColors() {
  $('#colors').replaceChildren(colorPicker(PLAYER_COLORS, color, new Set(), (picked) => {
    color = picked;
    store.set('dm:color', picked);
    drawColors();
  }));
}
drawColors();

function requireName() {
  const name = nameInput.value.trim();
  if (!name) {
    toast('닉네임을 먼저 입력해 주세요.');
    nameInput.focus();
    return false;
  }
  store.set('dm:name', name);
  return true;
}

const goToRoom = (code) => { location.href = `/game.html?room=${code}`; };

$('#join').addEventListener('submit', (event) => {
  event.preventDefault();
  const code = $('#code').value.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) return toast('방 코드는 영문 4글자예요.');
  if (requireName()) goToRoom(code);
});

const createSettings = settingsForm(SETTING_LIMITS, store.get('dm:settings', {}));
$('#create-settings').append(createSettings.el);
$('#create').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!requireName()) return;
  const button = event.submitter;
  button.disabled = true;
  try {
    const settings = normalizeSettings(createSettings.read());
    store.set('dm:settings', settings);
    const response = await fetch('/api/room', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    goToRoom(data.code);
  } catch (error) {
    toast(error.message || '방을 만들지 못했어요.');
    button.disabled = false;
  }
});

const localSettings = settingsForm(SETTING_LIMITS);
localSettings.el.querySelector('[name=maxPlayers]').closest('label').remove();
$('#local-settings').append(localSettings.el);
$('#local').addEventListener('submit', (event) => {
  event.preventDefault();
  const names = $('#local-names').value.split(',').map((s) => s.trim().slice(0, 10)).filter(Boolean);
  if (names.length < 2 || names.length > 8) return toast('이름을 2~8개 적어 주세요.');
  const players = names.map((name, i) => ({ name, color: PLAYER_COLORS[i] }));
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
    const response = await fetch('/api/leaderboard');
    if (!response.ok) throw new Error();
    const { top } = await response.json();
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
loadLeaderboard();
