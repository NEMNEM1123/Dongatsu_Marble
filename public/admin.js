// 개발자 메뉴: 운영 · 인사이트 · 유저 · 건의 · 시스템. 권한은 서버가 요청마다 확인한다
import { $, h, toast, api, won } from './dom.js';

const content = $('#content');
const num = (n) => Math.round(n ?? 0).toLocaleString('ko-KR');
const percent = (part, whole) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : '–');
const dateTime = (ms) => new Date(ms).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' });
const minutes = (ms) => (ms ? `${(ms / 60_000).toFixed(1)}분` : '–');

let tab = 'ops';
let drawId = 0; // 늦게 도착한 응답이 다른 탭을 덮지 않게
let refreshTimer = null;

// ───────── 공통 부품 ─────────

const panel = (title, ...children) => h('section', { class: 'card' }, title ? h('h2', {}, title) : null, ...children);
const hint = (text) => h('p', { class: 'hint' }, text);
const stat = (label, value, sub) =>
  h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, label), h('strong', {}, value), sub ? h('small', {}, sub) : null);

const table = (heads, rows, empty = '데이터가 없어요.') =>
  rows.length
    ? h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, heads.map((t) => h('th', {}, t)))),
      h('tbody', {}, rows.map((cells) => h('tr', {}, cells.map((c) => h('td', {}, c)))))))
    : hint(empty);

/** 한 계열 가로 막대. items: { label, value, text } */
function barList(items, max = Math.max(1, ...items.map((i) => i.value))) {
  if (!items.length) return hint('데이터가 없어요.');
  return h('ul', { class: 'bars' }, items.map((item) =>
    h('li', { title: `${item.label}: ${item.text}` },
      h('span', { class: 'bar-label' }, item.label),
      h('span', { class: 'bar-track' }, h('span', { class: 'bar-fill', style: { width: `${(item.value / max) * 100}%` } })),
      h('span', { class: 'bar-value' }, item.text))));
}

/** 날짜별 세로 막대 하나. 지표마다 축이 달라 따로 그린다 */
function trendChart(title, trend, key) {
  const max = Math.max(1, ...trend.map((d) => d[key]));
  const total = trend.at(-1)[key];
  const readout = h('small', {}, `오늘 ${num(total)} · 최대 ${num(Math.max(...trend.map((d) => d[key])))}`);
  const rest = readout.textContent;
  return h('figure', { class: 'trend' },
    h('figcaption', {}, h('b', {}, title), readout),
    h('div', { class: 'columns' }, trend.map((d) => {
      const text = `${d.day.slice(5)} · ${num(d[key])}`;
      return h('button', {
        type: 'button', class: 'column', title: text, 'aria-label': `${title} ${text}`,
        onpointerenter: () => { readout.textContent = text; },
        onfocus: () => { readout.textContent = text; },
        onpointerleave: () => { readout.textContent = rest; },
        onblur: () => { readout.textContent = rest; },
      }, h('span', { style: { height: `${(d[key] / max) * 100}%` } }));
    })),
    h('div', { class: 'axis' }, h('span', {}, trend[0].day.slice(5)), h('span', {}, trend.at(-1).day.slice(5))));
}

/** 되돌리기 어려운 버튼은 한 번 더 눌러야 실행 */
function confirmButton(label, run, cls = '') {
  let timer = null;
  const button = h('button', { type: 'button', class: `btn small ${cls}` }, label);
  const reset = () => { clearTimeout(timer); timer = null; button.textContent = label; };
  button.addEventListener('click', () => {
    if (timer) {
      reset();
      return run();
    }
    button.textContent = '한 번 더 눌러 확인';
    timer = setTimeout(reset, 3000);
  });
  return button;
}

let acting = false;
/** 관리자 작업 하나를 보내고 결과를 알린 뒤 after를 실행 */
async function act(path, body, done, after = draw) {
  if (acting) return;
  acting = true;
  try {
    const result = await api(`admin/${path}`, body);
    toast(typeof done === 'function' ? done(result) : done);
    await after();
  } catch (error) {
    toast(error.message);
    if (error.status === 401 || error.status === 403) await start();
  } finally {
    acting = false;
  }
}

const form = (onSubmit, ...children) =>
  h('form', { onsubmit: (event) => { event.preventDefault(); onSubmit(); } }, ...children);

// ───────── 운영 ─────────

async function opsTab() {
  const myDraw = drawId;
  const first = await api('admin/overview');
  const tiles = h('div', { class: 'stats' });
  const rooms = h('div', { class: 'stack' });
  const maintenanceTitle = h('h2', {});
  const maintenanceToggle = h('div', {});

  const messageInput = h('input', { maxLength: 150, placeholder: '유저에게 보일 안내 문구 (선택)', value: first.maintenance.message, 'aria-label': '점검 안내 문구' });
  const announceInput = h('input', { maxLength: 150, placeholder: '공지 내용', 'aria-label': '공지 내용' });
  const versionInput = h('input', { type: 'number', min: 0, max: first.clientVersion, value: first.minVersion, 'aria-label': '최소 버전' });
  const versionNote = h('p', { class: 'hint' });

  const reload = async () => {
    const data = await api('admin/overview');
    update(data);
  };

  function update(data) {
    const used = Math.max(data.usage.worker, data.usage.durable);
    tiles.replaceChildren(
      stat('접속자(방 안)', num(data.online), `방 ${data.rooms.length}개 · 게임 중 ${data.playing}개`),
      stat('가입자', num(data.users), `정지 ${num(data.banned)}`),
      stat('오늘 활동', num(data.today.active), `신규 ${num(data.today.signups)}`),
      stat('오늘 게임', num(data.today.started), `완료 ${num(data.today.finished)}`),
      stat('미처리 건의', num(data.openFeedback)),
      stat('오늘 요청(추정)', num(used), `무료 한도 ${num(data.usage.limit)}의 ${percent(used, data.usage.limit)}`));

    maintenanceTitle.textContent = `점검 모드: ${data.maintenance.on ? '켜짐' : '꺼짐'}`;
    // 3초 확인 중인 버튼을 지우지 않도록 상태가 바뀔 때만 다시 만든다
    if (maintenanceToggle.dataset.on !== String(data.maintenance.on)) {
      maintenanceToggle.dataset.on = String(data.maintenance.on);
      const on = !data.maintenance.on;
      maintenanceToggle.replaceChildren(confirmButton(on ? '점검 시작' : '점검 해제', () =>
        act('maintenance', { on, message: messageInput.value }, on ? '점검을 시작했어요.' : '점검을 해제했어요.', reload), 'primary'));
    }
    versionNote.textContent = `서버 버전 ${data.clientVersion} · 현재 최소 ${data.minVersion}. 호환이 깨지는 배포 뒤에 올리면 이전 화면에는 새로고침 안내가 떠요.`;

    if (!rooms.querySelector('[data-armed]')) {
      rooms.replaceChildren(...(data.rooms.length ? data.rooms.map((r) =>
        h('div', { class: 'entry row-between' },
          h('div', {},
            h('b', {}, r.code),
            h('span', { class: 'badge' }, { lobby: '대기실', playing: `${r.round}/${r.maxRounds} 라운드`, gameover: '결과 화면' }[r.status]),
            h('p', { class: 'hint' }, r.members.map((m) => `${m.name}${m.connected ? '' : '(끊김)'}`).join(', ') || '(비어 있음)')),
          closeButton(r.code))) : [hint('열린 방이 없어요.')]));
    }
  }

  function closeButton(code) {
    const button = confirmButton('강제 종료', () => act('rooms/close', { code }, `방 ${code}를 닫았어요.`, reload), 'danger');
    // 확인을 기다리는 동안에는 자동 새로고침이 목록을 다시 그리지 않는다
    button.addEventListener('click', () => {
      button.dataset.armed = '1';
      setTimeout(() => delete button.dataset.armed, 3000);
    });
    return button;
  }

  update(first);
  // 불러오는 사이에 다른 탭으로 갔으면 타이머를 걸지 않는다
  if (myDraw === drawId) refreshTimer = setInterval(() => { if (!document.hidden) reload().catch(() => {}); }, 10_000);

  return [
    panel('현황 (10초마다 갱신)', tiles),
    h('section', { class: 'card' }, maintenanceTitle,
      hint('켜면 관리자가 아닌 사람은 방을 만들거나 새로 들어오거나 게임을 시작할 수 없어요. 진행 중인 게임은 계속되고, 필요하면 아래에서 닫으세요.'),
      messageInput, maintenanceToggle),
    panel('전체 공지', hint('지금 방에 들어와 있는 사람의 화면에만 떠요.'), announceInput,
      confirmButton('공지 보내기', () => act('announce', { message: announceInput.value }, (r) => {
        announceInput.value = '';
        return `접속 중인 ${r.online}명에게 보냈어요.`;
      }, reload), 'primary')),
    panel('최소 클라이언트 버전', versionNote, form(
      () => act('min-version', { version: Number(versionInput.value) }, '최소 버전을 바꿨어요.', reload),
      versionInput, h('button', { class: 'btn small' }, '적용'))),
    panel('방 목록', rooms),
  ];
}

// ───────── 인사이트 ─────────

const REASON = { survivor: '마지막 생존', rounds: '라운드 종료', monopoly: '독점 승리' };

async function insightsTab() {
  const data = await api('admin/insights');
  const t = data.totals;

  const tileColumns = [
    ['buys', '구매'], ['builds', '건설'], ['rents', '통행료 횟수'], ['rentTotal', '통행료 합계'], ['winnerOwned', '우승자 보유'],
  ];
  let sortKey = 'rentTotal';
  const tileArea = h('div', { class: 'stack' });
  function drawTiles() {
    const sorted = [...data.tiles].sort((a, b) => b[sortKey] - a[sortKey]);
    const label = tileColumns.find(([key]) => key === sortKey)[1];
    tileArea.replaceChildren(
      h('div', { class: 'chips', role: 'group', 'aria-label': '정렬 기준' }, tileColumns.map(([key, name]) =>
        h('button', { type: 'button', class: `btn small${key === sortKey ? ' primary' : ''}`, 'aria-pressed': String(key === sortKey), onclick: () => { sortKey = key; drawTiles(); } }, name))),
      h('h3', {}, `${label} 상위 10칸`),
      barList(sorted.slice(0, 10).filter((r) => r[sortKey] > 0).map((r) => ({
        label: r.name, value: r[sortKey], text: sortKey === 'rentTotal' ? won(num(r[sortKey])) : num(r[sortKey]),
      }))),
      h('details', {}, h('summary', {}, '전체 표'),
        table(['칸', '구매', '건설', '통행료 횟수', '통행료 합계', '우승자 보유율'], sorted.map((r) => [
          r.name, num(r.buys), num(r.builds), num(r.rents), won(num(r.rentTotal)), percent(r.winnerOwned, t.finished),
        ]))));
  }
  drawTiles();

  return [
    panel('전체 요약',
      h('div', { class: 'stats' },
        stat('시작한 판', num(t.started)),
        stat('끝까지 한 판', num(t.finished), `완주율 ${percent(t.finished, t.started)}`),
        stat('평균 플레이 시간', minutes(t.avgDurationMs)),
        stat('평균 라운드', t.finished ? t.avgRounds.toFixed(1) : '–'),
        stat('평균 인원', t.finished ? t.avgPlayers.toFixed(1) : '–'),
        stat('시간 초과 비율', percent(t.timeouts, (t.actions ?? 0) + (t.timeouts ?? 0)), `자동 처리 ${num(t.timeouts)}번`),
        stat('판당 파산', t.finished ? (t.bankrupts / t.finished).toFixed(2) : '–', `기권 ${num(t.resigns)}번`),
        stat('옵션 사용', percent(t.monopolyOn, t.finished), `독점 승리 · 직접 매각 ${percent(t.manualSellOn, t.finished)}`)),
      hint('완료한 판의 기록만 집계해요(시작 수 제외). 중간에 닫히거나 버려진 판은 완주율에만 반영돼요. 한 화면 모드는 세지 않아요.')),
    panel('최근 14일 (한국 시간)',
      h('div', { class: 'trends' },
        trendChart('활동 유저', data.trend, 'active'),
        trendChart('신규 가입', data.trend, 'signups'),
        trendChart('시작한 판', data.trend, 'started'),
        trendChart('끝낸 판', data.trend, 'finished')),
      h('details', {}, h('summary', {}, '표로 보기'),
        table(['날짜', '활동', '가입', '시작', '완료'], [...data.trend].reverse().map((d) => [d.day, num(d.active), num(d.signups), num(d.started), num(d.finished)])))),
    panel('종료 사유', barList(data.reasons.map((r) => ({ label: REASON[r.reason] ?? r.reason, value: r.games, text: `${num(r.games)}판 (${percent(r.games, t.finished)})` })))),
    panel('인원별',
      table(['인원', '판수', '평균 시간'], data.playerCounts.map((r) => [`${r.players}명`, num(r.games), minutes(r.avgDurationMs)]))),
    panel('차례 순서별 승률',
      hint('‘기대’는 모두 실력이 같을 때의 승률이에요. 판수가 적으면 차이가 커 보일 수 있어요.'),
      barList(data.seats.map((s) => ({
        label: `${s.seat}번째`,
        value: s.wins / s.games,
        text: `${percent(s.wins, s.games)} (기대 ${(s.expected * 100).toFixed(1)}%, ${num(s.games)}판)`,
      })), 1)),
    panel('칸별 밸런스', tileArea),
    panel('황금 소스 카드', barList(data.cards.map((c) => ({ label: c.name, value: c.draws, text: `${num(c.draws)}번` })))),
    h('button', { type: 'button', class: 'btn', onclick: () => draw() }, '새로고침'),
  ];
}

// ───────── 유저 ─────────

async function usersTab() {
  const me = await api('me');
  const search = h('input', { type: 'search', maxLength: 12, placeholder: '닉네임 검색 (비우면 최근 가입순)', 'aria-label': '유저 검색' });
  const list = h('div', { class: 'stack' });
  let users = [];
  let open = null; // { id, kind }

  async function load() {
    users = await api(`admin/users?q=${encodeURIComponent(search.value)}`);
    paint();
  }

  const run = (path, body, done) => act(path, body, done, async () => { open = null; await load(); });

  const toggle = (id, kind) => {
    open = open?.id === id && open.kind === kind ? null : { id, kind };
    paint();
  };

  const forms = {
    ban(user) {
      const reason = h('input', { maxLength: 100, placeholder: '사유 (선택, 본인에게 보여요)', 'aria-label': '정지 사유' });
      return form(() => run('users/ban', { userId: user.id, reason: reason.value }, `${user.nickname} 계정을 정지했어요.`),
        hint('바로 로그아웃되고, 게임 중이면 기권 처리돼요. 나중에 해제할 수 있어요.'),
        reason, h('button', { class: 'btn small danger' }, '정지하기'));
    },
    delete(user) {
      const confirm = h('input', { maxLength: 12, placeholder: user.nickname, autocomplete: 'off', 'aria-label': '삭제 확인용 닉네임' });
      const button = h('button', { class: 'btn small danger', disabled: true }, '영구 삭제');
      confirm.addEventListener('input', () => { button.disabled = confirm.value !== user.nickname; });
      return form(() => { if (confirm.value === user.nickname) run('users/delete', { userId: user.id, confirm: confirm.value }, `${user.nickname} 계정을 삭제했어요.`); },
        hint(`계정과 전적, 건의가 지워지고 되돌릴 수 없어요. 확인하려면 ${user.nickname} 을(를) 입력하세요.`),
        confirm, button);
    },
    rename(user) {
      const name = h('input', { maxLength: 12, placeholder: '새 닉네임', 'aria-label': '새 닉네임' });
      return form(() => run('users/rename', { userId: user.id, nickname: name.value.trim() }, '닉네임을 바꿨어요.'),
        hint('로그인할 때도 새 닉네임을 써야 해요. 진행 중인 방에는 이전 이름이 남아요.'),
        name, h('button', { class: 'btn small' }, '변경'));
    },
    record(user) {
      const field = (label, value) => {
        const input = h('input', { type: 'number', min: 0, step: 1, value, required: true });
        return { input, el: h('label', { class: 'field' }, h('span', {}, label), input) };
      };
      const games = field('판수', user.games);
      const wins = field('승수', user.wins);
      const best = field('최고 총자산(만)', user.bestAssets);
      return form(() => run('users/record', {
        userId: user.id, games: Number(games.input.value), wins: Number(wins.input.value), bestAssets: Number(best.input.value),
      }, '전적을 수정했어요.'),
      hint('리더보드에 바로 반영돼요. 인사이트의 판 기록은 바뀌지 않아요.'),
      h('div', { class: 'fields' }, games.el, wins.el, best.el), h('button', { class: 'btn small' }, '저장'));
    },
  };

  function row(user) {
    const banned = user.banReason !== null;
    const protectedUser = user.isAdmin || user.id === me.id;
    const button = (label, kind, cls = '') =>
      h('button', { type: 'button', class: `btn small ${cls}`, 'aria-expanded': String(open?.id === user.id && open.kind === kind), onclick: () => toggle(user.id, kind) }, label);
    return h('div', { class: 'entry' },
      h('div', {},
        h('b', {}, user.nickname),
        user.isAdmin ? h('span', { class: 'badge' }, '관리자') : null,
        banned ? h('span', { class: 'badge bad' }, '정지') : null),
      hint(`#${user.id} · ${user.wins}승/${user.games}판 · 최고 ${won(num(user.bestAssets))} · 가입 ${dateTime(user.createdAt)} · 최근 접속 ${dateTime(user.lastSeen)}`),
      banned && user.banReason ? h('p', {}, `정지 사유: ${user.banReason}`) : null,
      h('div', { class: 'chips' },
        button('전적 수정', 'record'),
        protectedUser ? null : button('닉네임 변경', 'rename'),
        protectedUser ? null : banned
          ? h('button', { type: 'button', class: 'btn small', onclick: () => run('users/unban', { userId: user.id }, `${user.nickname} 계정의 정지를 해제했어요.`) }, '정지 해제')
          : button('정지', 'ban'),
        protectedUser ? null : button('삭제', 'delete', 'danger')),
      open?.id === user.id && !(open.kind === 'ban' && banned) ? forms[open.kind](user) : null);
  }

  function paint() {
    list.replaceChildren(
      ...(users.length ? users.map(row) : [hint('검색 결과가 없어요.')]),
      ...(users.length >= 50 ? [hint('50명까지만 보여요. 검색으로 좁혀 보세요.')] : []));
  }

  await load();
  return [panel('유저 관리',
    form(() => { open = null; load().catch((error) => toast(error.message)); }, search, h('button', { class: 'btn small' }, '검색')),
    list)];
}

// ───────── 건의 ─────────

const CATEGORY = { bug: '버그', idea: '아이디어', etc: '기타' };
let showDone = false;
const drafts = new Map(); // 다시 그려도 쓰던 답변이 남도록

async function feedbackTab() {
  const entries = await api(`admin/feedback?done=${showDone ? 1 : 0}`);
  const row = (e) => {
    const reply = h('textarea', { rows: 2, maxLength: 300, placeholder: '답변 (선택, 보낸 사람에게 보여요)', 'aria-label': '답변', value: drafts.get(e.id) ?? e.reply });
    reply.addEventListener('input', () => drafts.set(e.id, reply.value));
    const update = (done, message) => act('feedback/update', { id: e.id, reply: reply.value, done }, message, async () => { drafts.delete(e.id); await draw(); });
    return h('div', { class: 'entry' },
      h('div', {}, h('b', {}, e.nickname), h('span', { class: 'badge' }, CATEGORY[e.category])),
      hint(dateTime(e.createdAt)),
      h('p', { class: 'pre' }, e.body),
      reply,
      h('div', { class: 'chips' },
        h('button', { type: 'button', class: 'btn small', onclick: () => update(e.done, '답변을 저장했어요.') }, '답변 저장'),
        h('button', { type: 'button', class: 'btn small primary', onclick: () => update(!e.done, e.done ? '미처리로 옮겼어요.' : '처리 완료했어요.') }, e.done ? '다시 열기' : '처리 완료'),
        confirmButton('삭제', () => act('feedback/delete', { id: e.id }, '삭제했어요.'), 'danger')));
  };
  const choose = (done) => () => { showDone = done; draw(); };
  return [panel('건의 사항',
    h('div', { class: 'chips' },
      h('button', { type: 'button', class: `btn small${showDone ? '' : ' primary'}`, onclick: choose(false) }, '미처리'),
      h('button', { type: 'button', class: `btn small${showDone ? ' primary' : ''}`, onclick: choose(true) }, '처리 완료'),
      h('button', { type: 'button', class: 'btn small ghost', onclick: () => draw() }, '새로고침')),
    ...(entries.length ? entries.map(row) : [hint(showDone ? '처리한 글이 없어요.' : '새 건의가 없어요.')]),
    entries.length >= 100 ? hint('100개까지만 보여요.') : null)];
}

// ───────── 시스템 ─────────

async function systemTab() {
  const data = await api('admin/system');
  return [
    ...data.sections.map((s) => panel(s.title,
      h('dl', { class: 'rows-dl' }, s.rows.flatMap(([label, value]) => [h('dt', {}, label), h('dd', {}, value)])))),
    panel('최근 관리자 작업', table(['시각', '관리자', '작업'], data.log.map((l) => [dateTime(l.at), l.admin, l.action]), '기록이 없어요.')),
    hint('읽기 전용이에요. 게임 수치는 코드를 고쳐 배포해야 바뀌어요.'),
    h('button', { type: 'button', class: 'btn', onclick: () => draw() }, '새로고침'),
  ];
}

// ───────── 화면 전환과 인증 ─────────

const TABS = {
  ops: ['운영', opsTab],
  insights: ['인사이트', insightsTab],
  users: ['유저', usersTab],
  feedback: ['건의', feedbackTab],
  system: ['시스템', systemTab],
};

function drawTabs() {
  $('#tabs').hidden = false;
  $('#tabs').replaceChildren(...Object.entries(TABS).map(([key, [label]]) =>
    h('button', { type: 'button', class: key === tab ? 'active' : '', 'aria-current': key === tab ? 'page' : 'false', onclick: () => { tab = key; draw(); } }, label)));
}

async function draw() {
  const id = ++drawId;
  clearInterval(refreshTimer);
  drawTabs();
  try {
    const nodes = await TABS[tab][1]();
    // 그사이 다른 탭으로 갔으면 버린다
    if (id !== drawId) return;
    content.replaceChildren(...nodes);
  } catch (error) {
    if (id !== drawId) return;
    if (error.status === 401 || error.status === 403) return start();
    content.replaceChildren(panel(null, h('p', {}, error.message), h('button', { type: 'button', class: 'btn', onclick: () => draw() }, '다시 시도')));
  }
}

function claimForm() {
  const key = h('input', { type: 'password', placeholder: '관리자 키', autocomplete: 'off', 'aria-label': '관리자 키' });
  return panel('관리자 인증',
    hint('Cloudflare에 설정한 ADMIN_KEY를 입력하면 지금 로그인한 계정이 관리자가 돼요.'),
    form(async () => {
      try {
        await api('admin/claim', { key: key.value });
        await start();
      } catch (error) {
        key.value = '';
        toast(error.message);
      }
    }, key, h('button', { class: 'btn primary' }, '확인')));
}

async function start() {
  clearInterval(refreshTimer);
  drawId++;
  try {
    const me = await api('me');
    if (me.isAdmin) return draw();
    $('#tabs').hidden = true;
    content.replaceChildren(claimForm());
  } catch (error) {
    $('#tabs').hidden = true;
    content.replaceChildren(panel(null,
      h('p', {}, error.status === 401 ? '먼저 로비에서 로그인해 주세요.' : error.message),
      h('a', { class: 'btn primary', href: '/' }, '로비로')));
  }
}

start();
