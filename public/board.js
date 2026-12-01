// 11×11 격자 보드 렌더링과 말 애니메이션
import { h, won } from './dom.js';
import { TILES, GROUPS, BOARD_SIZE, LEVEL_NAMES, isOwnable } from './shared/tiles.js';

const ICONS = { start: '🏁', card: '🟡', factory: '🏭', util: '🔧', island: '🍳', festival: '🎉', bike: '🛵', tax: '🧾' };
const STEP_MS = 120;

/** 0번이 오른쪽 아래, 반시계 방향. [행, 열] (1부터) */
export function gridPosition(i) {
  if (i < 10) return [11 - i, 11];
  if (i < 20) return [1, 11 - (i - 10)];
  if (i < 30) return [1 + (i - 20), 1];
  return [11, 1 + (i - 30)];
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createBoard(root, onTileClick) {
  const cells = TILES.map((tile) => {
    const [row, column] = gridPosition(tile.id);
    const group = tile.type === 'prop' ? GROUPS[tile.group] : null;
    const stores = h('span', { class: 'stores' });
    const price = h('span', { class: 'price' });
    const tokens = h('span', { class: 'tokens' });
    const el = h('button', {
      type: 'button',
      class: `tile type-${tile.type}${tile.id % 10 === 0 ? ' corner' : ''}`,
      style: { 'grid-row': String(row), 'grid-column': String(column), '--group': group?.color ?? 'transparent' },
      onclick: () => onTileClick(tile.id),
    },
    h('span', { class: 'band' }),
    h('span', { class: 'name' }, ICONS[tile.type] ? h('i', {}, ICONS[tile.type]) : null, tile.name),
    price, stores, tokens);
    root.append(el);
    return { el, stores, price, tokens };
  });

  const pieces = new Map(); // 플레이어 번호 → 말 요소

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

  return {
    reset() {
      for (const el of pieces.values()) el.remove();
      pieces.clear();
    },

    render(game, { pickable, picked } = {}) {
      for (const tile of TILES) {
        const cell = cells[tile.id];
        const owner = game.owner[tile.id];
        const ownerColor = owner >= 0 ? game.players[owner].color : null;
        cell.el.classList.toggle('owned', Boolean(ownerColor));
        cell.el.style.setProperty('--owner', ownerColor ?? 'transparent');
        cell.el.classList.toggle('pickable', Boolean(pickable?.has(tile.id)));
        cell.el.classList.toggle('picked', picked === tile.id);
        const level = game.level[tile.id];
        cell.stores.textContent = level ? LEVEL_NAMES[level] : '';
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
      }
    },

    async move(player, from, to, style) {
      if (style === 'jump') {
        place(player, to);
        await sleep(350);
        return;
      }
      const direction = style === 'back' ? -1 : 1;
      let at = from;
      while (at !== to) {
        at = (at + direction + BOARD_SIZE) % BOARD_SIZE;
        place(player, at);
        await sleep(STEP_MS);
      }
    },

    place,
  };
}
