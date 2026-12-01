// 게임 화면이 쓰는 두 가지 연결: 온라인(웹소켓)과 로컬 핫시트
import { store } from './dom.js';
import { applyAction, resign, publicState } from './shared/rules.js';

const PING_MS = 25_000;

/** 한 기기에서 돌려 가며 하는 모드. 차례인 사람이 곧 '나' */
export function localSession({ onView, onError, onFatal }) {
  let state = store.get('dm:local');
  const emit = () => {
    onView({
      local: true,
      you: state.turn,
      host: state.turn,
      game: publicState(state),
      members: state.players.map((p) => ({ name: p.name, color: p.color, connected: true })),
      deadline: null,
      settings: state.settings,
    });
  };
  const apply = (fn) => {
    try {
      state = fn(state);
      store.set('dm:local', state);
    } catch (error) {
      onError(error.message);
    }
    emit();
  };
  return {
    start() {
      if (!state) return onFatal('저장된 게임이 없어요.');
      emit();
    },
    send(message) {
      apply((s) => applyAction(s, message));
    },
    resign() {
      apply((s) => resign(s, s.turn));
    },
    leave() {
      if (state?.phase === 'gameover') store.remove('dm:local');
    },
  };
}

/**
 * 자리 토큰은 localStorage에 저장한다.
 * 탭마다 Web Lock을 잡아서, 같은 브라우저의 다른 탭은 새 플레이어로 들어간다.
 */
async function claimSeat(code) {
  const key = `dm:seat:${code}`;
  const lock = (token) =>
    new Promise((resolve) => {
      if (!navigator.locks) return resolve(true);
      navigator.locks.request(`${key}:${token}`, { ifAvailable: true }, (held) => {
        resolve(Boolean(held));
        return held ? new Promise(() => {}) : undefined; // 탭이 닫힐 때까지 유지
      });
    });

  let preferred = null;
  try {
    preferred = sessionStorage.getItem(key);
  } catch {
    // 무시
  }
  const saved = store.get(key, []);
  const candidates = preferred ? [preferred, ...saved.filter((t) => t !== preferred)] : saved;
  let mine = null;
  for (const token of candidates) {
    if (await lock(token)) {
      mine = token;
      break;
    }
  }
  return {
    get token() {
      return mine;
    },
    async save(token) {
      if (token !== mine) await lock(token);
      mine = token;
      store.set(key, [token, ...store.get(key, []).filter((t) => t !== token)].slice(0, 16));
      try {
        sessionStorage.setItem(key, token);
      } catch {
        // 무시
      }
    },
    forget() {
      store.set(key, store.get(key, []).filter((t) => t !== mine));
      try {
        sessionStorage.removeItem(key);
      } catch {
        // 무시
      }
      mine = null;
    },
  };
}

export function onlineSession(code, { onView, onError, onFatal, onStatus, getProfile }) {
  let socket;
  let seat;
  let retry = 0;
  let pingTimer;
  let stopped = false;

  function connect() {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    socket = new WebSocket(`${scheme}://${location.host}/ws/${code}`);

    socket.addEventListener('open', () => {
      retry = 0;
      onStatus('');
      socket.send(JSON.stringify({ type: 'JOIN', token: seat.token, ...getProfile() }));
      clearInterval(pingTimer);
      pingTimer = setInterval(() => socket.readyState === WebSocket.OPEN && socket.send('ping'), PING_MS);
    });

    socket.addEventListener('message', async (event) => {
      if (event.data === 'pong') return;
      const data = JSON.parse(event.data);
      if (data.type === 'welcome') await seat.save(data.token);
      else if (data.type === 'room') onView({ ...data, clockOffset: data.now - Date.now() });
      else if (data.type === 'error') {
        if (data.fatal) {
          stopped = true;
          onFatal(data.message);
        } else onError(data.message);
      }
    });

    socket.addEventListener('close', (event) => {
      clearInterval(pingTimer);
      if (stopped) return;
      if (event.code === 4001) {
        stopped = true;
        onFatal('다른 창에서 같은 자리로 접속했어요.');
        return;
      }
      onStatus('연결이 끊겼어요. 다시 연결하는 중…');
      retry += 1;
      setTimeout(connect, Math.min(10_000, 500 * 2 ** Math.min(retry, 5)));
    });
  }

  return {
    async start() {
      seat = await claimSeat(code);
      connect();
    },
    needsName: () => !seat?.token,
    send(message) {
      if (socket?.readyState !== WebSocket.OPEN) return onError('아직 연결 중이에요.');
      socket.send(JSON.stringify(message));
    },
    resign() {
      this.send({ type: 'LEAVE' });
    },
    leave({ inLobby }) {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'LEAVE' }));
      stopped = true;
      if (inLobby) seat?.forget();
    },
  };
}
