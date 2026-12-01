// 게임 화면이 쓰는 두 가지 연결: 온라인(웹소켓)과 로컬 핫시트
import { store, api } from './dom.js';
import { applyAction, resign, publicState } from './shared/rules.js';
import { CLIENT_VERSION } from './shared/version.js';

const PING_MS = 25_000;

/** 한 기기에서 돌려 가며 하는 모드. 차례인 사람이 곧 '나' */
export function localSession({ onView, onError, onFatal, onChat }) {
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
      // 한 화면 모드의 이모티콘은 차례인 사람이 보낸 것으로 보여 주기만 한다
      if (message.type === 'EMOTE') {
        const { name, color } = state.players[state.turn];
        return onChat({ seat: state.turn, name, color, emote: message.emote });
      }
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

/** 자리는 로그인한 계정으로 구분한다 */
export function onlineSession(code, { onView, onError, onFatal, onStatus, onAnnounce, onLoggedOut, onChat, onChatLog, getProfile }) {
  let socket;
  let retry = 0;
  let pingTimer;
  let stopped = false;

  function connect() {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    socket = new WebSocket(`${scheme}://${location.host}/ws/${code}`);

    socket.addEventListener('open', () => {
      retry = 0;
      onStatus('');
      socket.send(JSON.stringify({ type: 'JOIN', v: CLIENT_VERSION, ...getProfile() }));
      clearInterval(pingTimer);
      pingTimer = setInterval(() => socket.readyState === WebSocket.OPEN && socket.send('ping'), PING_MS);
    });

    socket.addEventListener('message', (event) => {
      if (event.data === 'pong') return;
      const data = JSON.parse(event.data);
      if (data.type === 'room') onView({ ...data, clockOffset: data.now - Date.now() });
      else if (data.type === 'announce') onAnnounce(data.message);
      else if (data.type === 'chat') onChat(data.entry);
      else if (data.type === 'chatLog') onChatLog(data.entries);
      else if (data.type === 'error') {
        if (data.fatal) {
          stopped = true;
          onFatal(data.message);
        } else onError(data.message);
      }
    });

    socket.addEventListener('close', async (event) => {
      clearInterval(pingTimer);
      if (stopped) return;
      if (event.code === 4001) {
        stopped = true;
        onFatal('다른 창에서 같은 계정으로 접속했어요.');
        return;
      }
      onStatus('연결이 끊겼어요. 다시 연결하는 중…');
      // 로그인이 풀려서 거절된 것이라면 계속 시도해도 소용없다
      try {
        await api('me');
      } catch (error) {
        if (error.status === 401) {
          stopped = true;
          onLoggedOut();
          return;
        }
      }
      retry += 1;
      setTimeout(connect, Math.min(10_000, 500 * 2 ** Math.min(retry, 5)));
    });
  }

  return {
    start: connect,
    send(message) {
      if (socket?.readyState !== WebSocket.OPEN) return onError('아직 연결 중이에요.');
      socket.send(JSON.stringify({ ...message, v: CLIENT_VERSION }));
    },
    resign() {
      this.send({ type: 'LEAVE' });
    },
    leave() {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'LEAVE' }));
      stopped = true;
    },
  };
}
