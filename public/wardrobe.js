// 옷장: 3D 미리보기와 고르기 화면. 3D를 못 쓰면 고르기만 된다
import { h } from './dom.js';
import {
  LOOK_PARTS, SKIN_COLORS, HAIR_COLORS, CLOTH_COLORS, normalizeLook, randomLook, DEFAULT_LOOK,
} from './shared/looks.js';

const TABS = [
  { id: 'outfit', name: '옷', colors: { slot: 'clothColor', label: '옷 색', list: CLOTH_COLORS } },
  { id: 'hair', name: '머리', colors: { slot: 'hairColor', label: '머리 색', list: HAIR_COLORS } },
  { id: 'hat', name: '모자' },
  { id: 'face', name: '얼굴', colors: { slot: 'skin', label: '피부 색', list: SKIN_COLORS } },
];

/** 회전하는 3D 미리보기. 끌면 돌아간다 */
async function createPreview(host) {
  const [THREE, { RoomEnvironment }, avatar] = await Promise.all([
    import('three'),
    import('three/addons/environments/RoomEnvironment.js'),
    import('./avatar3d.js'),
  ]);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  const parts = await avatar.loadAvatarParts();

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.4;
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight('#fff6e6', '#b98a5e', 1.1));
  const sun = new THREE.DirectionalLight('#fff1d8', 2);
  sun.position.set(-1.5, 2.5, 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -1, right: 1, top: 1.4, bottom: -0.6, near: 0.5, far: 7 });
  sun.shadow.normalBias = 0.01;
  scene.add(sun);

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 20);
  camera.position.set(0, 0.78, 2.5);
  camera.lookAt(0, 0.43, 0);
  const turntable = new THREE.Group();
  scene.add(turntable);

  const cache = new Map();
  let figure = null;
  let angle = -0.25;
  let drag = null;
  let idleSince = 0;
  let alive = true;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const canvas = renderer.domElement;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '내 말 미리보기. 좌우로 끌면 돌아갑니다.');
  canvas.addEventListener('pointerdown', (event) => {
    drag = event.clientX;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (drag === null) return;
    angle += (event.clientX - drag) * 0.012;
    drag = event.clientX;
  });
  for (const type of ['pointerup', 'pointercancel']) {
    canvas.addEventListener(type, () => {
      drag = null;
      idleSince = performance.now();
    });
  }
  host.replaceChildren(canvas);

  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const delta = Math.min(0.05, (now - last) / 1000);
    last = now;
    const { clientWidth: width, clientHeight: height } = host;
    if (!width || !height) return; // 가려진 동안은 그리지 않는다
    if (canvas.width !== Math.round(width * renderer.getPixelRatio())
      || canvas.height !== Math.round(height * renderer.getPixelRatio())) {
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    if (!still && drag === null && now - idleSince > 1500) angle += delta * 0.55;
    turntable.rotation.y = angle;
    renderer.render(scene, camera);
  });

  return {
    show(look, color) {
      if (!alive) return;
      if (figure) turntable.remove(figure);
      figure = avatar.buildAvatar(parts, look, color, cache);
      turntable.add(figure);
    },
    destroy() {
      alive = false;
      renderer.setAnimationLoop(null);
      scene.environment.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

/**
 * look: 처음 모습, color: 플레이어 색, onChange(look): 바꿀 때마다 부른다.
 * { el, setColor, destroy }를 돌려준다. el을 화면에 붙인 뒤에 쓴다.
 */
export function createWardrobe({ look, color, onChange }) {
  let current = normalizeLook(look);
  let playerColor = color;
  let tab = TABS[0].id;
  let preview = null;
  let destroyed = false;

  const stage = h('div', { class: 'wardrobe-stage' }, h('p', { class: 'hint' }, '말을 불러오는 중…'));
  const tabBar = h('div', { class: 'side-tabs', role: 'tablist' });
  const colorRow = h('div', { class: 'wardrobe-colors' });
  const grid = h('div', { class: 'wardrobe-grid' });

  function set(next) {
    current = normalizeLook(next);
    draw();
    preview?.show(current, playerColor);
    onChange(current);
  }

  function draw() {
    const active = TABS.find((t) => t.id === tab);
    tabBar.replaceChildren(...TABS.map((t) => h('button', {
      type: 'button', role: 'tab', 'aria-selected': String(t.id === tab),
      onclick: () => {
        tab = t.id;
        draw();
      },
    }, t.name)));

    colorRow.hidden = !active.colors;
    if (active.colors) {
      const { slot, label, list } = active.colors;
      colorRow.replaceChildren(h('span', {}, label), h('div', { class: 'swatches', role: 'group', 'aria-label': label },
        list.map((value, i) => h('button', {
          type: 'button',
          class: `swatch small${current[slot] === i ? ' selected' : ''}`,
          style: { '--c': value },
          'aria-label': `${label} ${i + 1}`,
          'aria-pressed': String(current[slot] === i),
          onclick: () => set({ ...current, [slot]: i }),
        }))));
    }

    grid.replaceChildren(...LOOK_PARTS[tab].map((item) => h('button', {
      type: 'button',
      class: `wear${current[tab] === item.id ? ' selected' : ''}`,
      'aria-pressed': String(current[tab] === item.id),
      onclick: () => set({ ...current, [tab]: item.id }),
    },
    item.id === 'none'
      ? h('span', { class: 'wear-none', 'aria-hidden': 'true' }, '✕')
      : h('img', { src: `/assets/img/av_${tab}_${item.id}.webp`, alt: '', loading: 'lazy' }),
    h('small', {}, item.name))));
  }

  const el = h('div', { class: 'wardrobe' },
    h('div', { class: 'wardrobe-left' },
      stage,
      h('div', { class: 'wardrobe-tools' },
        h('button', { type: 'button', class: 'btn small', onclick: () => set(randomLook()) }, '🎲 랜덤'),
        h('button', { type: 'button', class: 'btn small ghost', onclick: () => set({ ...DEFAULT_LOOK }) }, '처음 모습'))),
    h('div', { class: 'wardrobe-right' }, tabBar, colorRow, grid));
  draw();

  createPreview(stage).then((created) => {
    if (destroyed) return created.destroy();
    preview = created;
    preview.show(current, playerColor);
  }).catch((error) => {
    console.error(error);
    stage.replaceChildren(h('p', { class: 'hint' }, '이 기기에서는 3D 미리보기를 볼 수 없어요. 고른 모습은 저장돼요.'));
  });

  return {
    el,
    setColor(next) {
      playerColor = next;
      preview?.show(current, playerColor);
    },
    destroy() {
      destroyed = true;
      preview?.destroy();
    },
  };
}
