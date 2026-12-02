// 격자 보드 렌더링과 말 애니메이션 (칸 수에 따라 9×9 · 10×10 · 11×11)
import { h, won } from './dom.js';
import { tilesAhead } from './tiles-ahead.js';
import { GROUPS, LEVEL_NAMES, LANDMARK_LEVEL, isOwnable } from './shared/tiles.js';

const DIE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

/** 칸의 렌더 이미지. 황금 소스 칸은 모두 같은 그림 */
export const tileImage = (tile) => `/assets/img/${tile.type === 'card' ? 'card' : `tile${tile.key}`}.webp`;
/** 랜드마크 그림. 칸 번호는 보드 크기와 상관없이 기본 보드의 번호(key)를 쓴다 */
export const landmarkImage = (tile) => `/assets/img/landmark${tile.key}.webp`;
const STEP_MS = 120;

/** 0번이 오른쪽 아래, 반시계 방향. [행, 열] (1부터). side는 한 변의 칸 수 */
export function gridPosition(i, side) {
  const last = side + 1;
  if (i < side) return [last - i, last];
  if (i < side * 2) return [1, last - (i - side)];
  if (i < side * 3) return [1 + (i - side * 2), 1];
  return [last, 1 + (i - side * 3)];
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createBoard(root, diceRoot, onTileClick, board) {
  const { side, size, tiles, landmarkTiles } = board;
  root.style.setProperty('--mid', String(side - 1));
  const cells = tiles.map((tile) => {
    const [row, column] = gridPosition(tile.id, side);
    const group = tile.type === 'prop' ? GROUPS[tile.group] : null;
    const stores = h('span', { class: 'stores' });
    const price = h('span', { class: 'price' });
    const tokens = h('span', { class: 'tokens' });
    const art = h('img', { class: 'art', src: tileImage(tile), alt: '', draggable: false, decoding: 'async' });
    const el = h('button', {
      type: 'button',
      class: `tile type-${tile.type}${tile.id % side === 0 ? ' corner' : ''}${landmarkTiles.includes(tile.id) ? ' special' : ''}`,
      style: { 'grid-row': String(row), 'grid-column': String(column), '--group': group?.color ?? 'transparent' },
      onclick: () => onTileClick(tile.id),
    },
    h('span', { class: 'band' }),
    art,
    h('span', { class: 'name' }, landmarkTiles.includes(tile.id) ? `★ ${tile.name}` : tile.name),
    price, stores, tokens);
    root.append(el);
    return { el, art, stores, price, tokens };
  });

  const pieces = new Map(); // 플레이어 번호 → 말 요소
  const speaking = new Map(); // 플레이어 번호 → 말풍선

  function piece(player) {
    let el = pieces.get(player.id);
    if (!el) {
      el = h('span', { class: 'token' });
      pieces.set(player.id, el);
    }
    el.style.setProperty('--c', player.color);
    el.title = player.name;
    el.textContent = [...player.name][0] ?? '';
    return el;
  }

  const place = (player, tileId) => cells[tileId].tokens.append(piece(player));

  /** player 앞의 칸에 1~12를 붙인다. null이면 지운다 */
  function showSteps(player) {
    for (const cell of cells) cell.el.querySelector('.step')?.remove();
    if (!player) return;
    for (const { steps, tile, reachable } of tilesAhead(player.pos, size)) {
      cells[tile].el.append(h('span', {
        class: `step${reachable ? '' : ' faded'}`,
        style: { '--c': player.color },
        title: `${steps}칸 앞`,
      }, String(steps)));
    }
  }

  const showDice = (values) => diceRoot.replaceChildren(
    ...(values[0] ? values.map((v) => h('span', { title: String(v) }, DIE_FACES[v - 1])) : []));

  return {
    showDice,
    showSteps,

    async rollDice(values) {
      showSteps(null);
      diceRoot.classList.add('rolling');
      for (let i = 0; i < 6; i++) {
        showDice([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]);
        await sleep(70);
      }
      diceRoot.classList.remove('rolling');
      showDice(values);
      await sleep(350);
    },

    effect() {}, // 3D 보드에만 있는 연출
    setQuality() {}, // 화질 설정도 3D 보드만

    /** 말 위에 말풍선. 말이 화면에 없으면(파산 등) 대화창에만 남는다 */
    speak(playerId, content, tone) {
      speaking.get(playerId)?.remove();
      const token = pieces.get(playerId);
      if (!token?.isConnected) return;
      const el = h('div', { class: `bubble floating ${tone}` }, content);
      document.body.append(el);
      const half = (tone === 'sticker' ? 100 : 180) / 2;
      // 말이 움직이거나 화면 배치가 바뀌어도 머리 위를 따라간다
      const follow = () => {
        if (!el.isConnected) return;
        el.style.visibility = token.isConnected ? '' : 'hidden';
        if (token.isConnected) {
          const rect = token.getBoundingClientRect();
          el.style.left = `${Math.min(window.innerWidth - half - 4, Math.max(half + 4, rect.x + rect.width / 2))}px`;
          el.style.top = `${Math.max(el.offsetHeight + 4, rect.y)}px`;
        }
        requestAnimationFrame(follow);
      };
      follow();
      speaking.set(playerId, el);
      setTimeout(() => el.remove(), tone === 'sticker' ? 2800 : 4000);
    },

    reset() {
      for (const el of pieces.values()) el.remove();
      pieces.clear();
    },

    render(game, { pickable, picked } = {}) {
      for (const tile of tiles) {
        const cell = cells[tile.id];
        const owner = game.owner[tile.id];
        const ownerColor = owner >= 0 ? game.players[owner].color : null;
        cell.el.classList.toggle('owned', Boolean(ownerColor));
        cell.el.style.setProperty('--owner', ownerColor ?? 'transparent');
        cell.el.classList.toggle('pickable', Boolean(pickable?.has(tile.id)));
        cell.el.classList.toggle('picked', picked === tile.id);
        const level = game.level[tile.id];
        cell.stores.textContent = level ? LEVEL_NAMES[level] : '';
        const picture = level === LANDMARK_LEVEL ? landmarkImage(tile) : tileImage(tile);
        if (cell.art.getAttribute('src') !== picture) cell.art.setAttribute('src', picture);
        let label = '';
        if (isOwnable(tile) && owner < 0) label = won(tile.price);
        else if (tile.type === 'tax') label = won(tile.amount);
        else if (tile.type === 'festival' && game.pool) label = `기금 ${won(game.pool)}`;
        cell.price.textContent = label;
        const ownerText = owner >= 0 ? `, ${game.players[owner].name} 소유 ${LEVEL_NAMES[level]}` : '';
        cell.el.setAttribute('aria-label', `${tile.name}${label ? ` ${label}` : ''}${ownerText}`);
      }
      for (const player of game.players) {
        if (player.bankrupt) pieces.get(player.id)?.remove();
        else place(player, player.pos);
        pieces.get(player.id)?.classList.toggle('turn', game.phase !== 'gameover' && game.turn === player.id);
      }
    },

    async move(player, from, to, style) {
      showSteps(null);
      if (style === 'jump') {
        place(player, to);
        await sleep(350);
        return;
      }
      const direction = style === 'back' ? -1 : 1;
      let at = from;
      while (at !== to) {
        at = (at + direction + size) % size;
        place(player, at);
        await sleep(STEP_MS);
      }
    },

    place,

    /** 다른 크기의 보드로 바꿀 때 칸과 말을 치운다 */
    destroy() {
      for (const el of pieces.values()) el.remove();
      for (const el of speaking.values()) el.remove();
      for (const cell of cells) cell.el.remove();
      root.style.removeProperty('--mid');
    },
  };
}
