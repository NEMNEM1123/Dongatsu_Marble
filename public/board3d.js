// Three.js 3D 보드. board.js(2D)와 같은 인터페이스를 낸다.
// 모델은 art/build_assets.py(Blender)가 만든 assets/models.glb 를 쓴다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { tilesAhead, STEP_COUNT } from './tiles-ahead.js';
import { loadAvatarParts, buildAvatar } from './avatar3d.js';
import { h, won } from './dom.js';
import { GROUPS, LANDMARK_LEVEL, isOwnable } from './shared/tiles.js';
import { rentFor } from './shared/rules.js';
import { createScenery, themeOf } from './scenery3d.js';

// ───────── 배치 ─────────

const W = 1.2; // 변에 놓인 칸의 폭
const D = 1.85; // 변에 놓인 칸의 깊이이자 모서리 한 변
const BASE_INNER = 5.4; // 40칸 보드의 안쪽 바닥 반폭. 가운데 장식은 이 크기에 맞춰 놓았다
const TILE_H = 0.24;
const TOP = TILE_H; // 칸 윗면 높이
const GAP = 0.045;
// 터치 기기(대개 작은 화면·약한 GPU)는 텍스처와 그림자를 낮춰 가볍게 돌린다
const COARSE = window.matchMedia('(pointer: coarse)').matches;
const PPU = 240; // 칸 글자 텍스처의 해상도 (단위당 픽셀). 확대해도 읽히게
const IDLE_FRAME_MS = 30; // 움직임이 없을 때는 초당 약 30번만 그린다
const UP = new THREE.Vector3(0, 1, 0);
// 화질 설정: 화면 1px을 몇 배로 그릴지. 'auto'는 기기에 맞춘다
const QUALITY_RATIO = { low: 1, normal: 1.5, high: 2, ultra: 3 };
const MAX_PIXELS = COARSE ? 6e6 : 16e6; // 큰 화면에서 높은 화질을 골라도 메모리가 넘치지 않게
// 드론 시점 키. 한글 입력 상태에서도 되도록 글자가 아니라 자판 위치(code)로 본다
const DRONE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyF']);
const QUARTER = Math.PI / 2;
const STEP_MS = 150;
const DICE_SIZE = 0.78;
const SHADOW_RANGE = 15; // 그림자를 드리우는 범위 (40칸 보드 기준)
const GROUND_Y = -0.57; // 식탁 밑면, 풍경이 서는 높이
const VIEW_MARGIN = 1.2; // 처음 시점에서 둘레 풍경이 보이도록 물러서는 정도
const LANDMARK_WIDTH = 1.3;
const LANDMARK_HEIGHT = 2.2;
const FONT = '"Pretendard", "Malgun Gothic", "Apple SD Gothic Neo", system-ui, sans-serif';
const TYPE_COLORS = {
  start: '#7bc04f', card: '#f2b705', factory: '#8d6e63', util: '#607d8b', island: '#7b8494',
  festival: '#e5484d', bike: '#3f7fd0', tax: '#5f6b7a',
};

/**
 * 칸 하나의 위치와 영역(앞에서 본 기준). 글자는 모두 화면 아래쪽을 향하게 두고,
 * 모델이 글자를 가리지 않도록 위·아래 변은 글자를 앞(+z)에, 좌우 변은 글자를 안쪽에 둔다.
 */
function layout(i, length, HALF) {
  const side = Math.floor(i / length);
  const k = i % length;
  const edge = HALF - D / 2;
  const along = HALF - D - W * (k - 0.5);
  if (k === 0) {
    const [x, z] = [[edge, edge], [-edge, edge], [-edge, -edge], [edge, -edge]][side];
    return { x, z, w: D, d: D, label: [0, 0.62, D, 0.61], art: [0, -0.26, 1.5, 1.14] };
  }
  if (side === 0 || side === 2) {
    return {
      x: side === 0 ? along : -along, z: side === 0 ? edge : -edge, w: W, d: D,
      label: [0, 0.47, W, 0.91], art: [0, -0.45, 0.95, 0.92],
    };
  }
  const outer = side === 1 ? -1 : 1; // 왼쪽 변은 바깥이 -x
  return {
    x: outer * edge, z: side === 1 ? along : -along, w: D, d: W,
    label: [-outer * 0.39, 0, 1.07, W], art: [outer * 0.55, 0, 0.7, 1.0],
  };
}

// ───────── 작은 도우미 ─────────

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function canvasTexture(canvas, anisotropy) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  return canvas;
}

/** 폭에 맞춰 글자 크기를 줄여 쓴다 */
function fitText(ctx, text, x, y, maxWidth, size, weight = 800, outline = false) {
  let px = size;
  ctx.font = `${weight} ${px}px ${FONT}`;
  while (ctx.measureText(text).width > maxWidth && px > 12) {
    px -= 1;
    ctx.font = `${weight} ${px}px ${FONT}`;
  }
  if (outline) ctx.strokeText(text, x, y);
  else ctx.fillText(text, x, y);
}

/** 칸 이름을 최대 두 줄로 */
function splitName(ctx, name, maxWidth, size) {
  ctx.font = `800 ${size}px ${FONT}`;
  if (ctx.measureText(name).width <= maxWidth || !name.includes(' ')) return [name];
  const words = name.split(' ');
  let best = null;
  for (let cut = 1; cut < words.length; cut++) {
    const lines = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
    const longest = Math.max(...lines.map((line) => ctx.measureText(line).width));
    if (!best || longest < best.longest) best = { lines, longest };
  }
  return best.lines;
}

function drawTileFace(canvas, tile, spec, { label, owner, corner, landmark, tones }) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const accent = tile.type === 'prop' ? GROUPS[tile.group].color : TYPE_COLORS[tile.type];
  const base = ctx.createLinearGradient(0, 0, 0, height);
  base.addColorStop(0, tones[0]);
  base.addColorStop(1, tones[1]);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  // 모델이 놓이는 자리의 은은한 색 받침
  const [ax, az, aw, ad] = spec.art;
  const cx = (ax + spec.w / 2) * PPU;
  const cy = (az + spec.d / 2) * PPU;
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, (Math.max(aw, ad) / 2) * PPU);
  glow.addColorStop(0, `${accent}40`);
  glow.addColorStop(1, `${accent}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const [lx, lz, lw, ld] = spec.label;
  // 아래의 픽셀 값들은 단위당 200px 기준이라 배율을 걸어 그린다
  const zoom = PPU / 200;
  ctx.save();
  ctx.scale(zoom, zoom);
  const x = (lx - lw / 2 + spec.w / 2) * 200 + 9;
  const y = (lz - ld / 2 + spec.d / 2) * 200 + 7;
  const w = lw * 200 - 18;
  const hgt = ld * 200 - 16;
  ctx.beginPath();
  ctx.roundRect(x, y, w, hgt, 18);
  ctx.fillStyle = owner ?? '#ffffff';
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = accent;
  ctx.fillRect(x, y, w, 24);
  ctx.restore();
  ctx.lineWidth = 4;
  ctx.strokeStyle = owner ? '#ffffff' : accent;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const middle = x + w / 2;
  const size = corner ? 62 : 58;
  const lines = splitName(ctx, landmark ? `★ ${tile.name}` : tile.name, w - 12, size);
  const rows = [...lines.map((text) => ({ text, size, weight: 800 })), ...(label ? [{ text: label, size: 50, weight: 900 }] : [])];
  const room = hgt - 30;
  const wanted = rows.reduce((sum, row) => sum + row.size * 1.14, 0);
  if (wanted > room) for (const row of rows) row.size = Math.floor((row.size * room) / wanted);
  const total = rows.reduce((sum, row) => sum + row.size * 1.14, 0);
  let cursor = y + 24 + (hgt - 24 - total) / 2;
  for (const row of rows) {
    // 가장자리를 둘러 배경이 어떻든 또렷하게
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(4, row.size * 0.14);
    ctx.strokeStyle = owner ? 'rgba(30, 12, 0, .75)' : '#ffffff';
    ctx.fillStyle = owner ? '#ffffff' : '#2b1203';
    fitText(ctx, row.text, middle, cursor + row.size * 0.6, w - 12, row.size, row.weight, true);
    fitText(ctx, row.text, middle, cursor + row.size * 0.6, w - 12, row.size, row.weight);
    cursor += row.size * 1.14;
  }
  ctx.restore();
}

/** 보드 안쪽 바닥의 무늬 */
function drawPattern(ctx, size, { accent, pattern }) {
  ctx.fillStyle = ctx.strokeStyle = accent;
  const step = size / 16;
  const dot = (x, y, r) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  // 정해진 자리에 흩뿌리기
  const spread = (i, k) => ((Math.sin(i * k) * 43758.5453) % 1 + 1) % 1 * size;
  if (pattern === 'check') {
    for (let i = 0; i < 16; i += 2) {
      ctx.fillRect(i * step, 0, step, size);
      ctx.fillRect(0, i * step, size, step);
    }
  } else if (pattern === 'streets') {
    for (let i = 2; i < 16; i += 4) {
      ctx.fillStyle = accent;
      ctx.fillRect(i * step, 0, step * 0.8, size);
      ctx.fillRect(0, i * step, size, step * 0.8);
    }
    ctx.fillStyle = 'rgba(255, 255, 255, .85)';
    for (let i = 2; i < 16; i += 4) {
      for (let t = 0; t < size; t += 70) {
        ctx.fillRect(i * step + step * 0.38, t, 8, 36);
        ctx.fillRect(t, i * step + step * 0.38, 36, 8);
      }
    }
  } else if (pattern === 'waves') {
    ctx.lineWidth = 10;
    for (let y = 60; y < size; y += 120) {
      ctx.beginPath();
      for (let x = 0; x <= size; x += 20) ctx.lineTo(x, y + Math.sin(x / 55) * 20);
      ctx.stroke();
    }
  } else if (pattern === 'planks') {
    ctx.lineWidth = 7;
    for (let row = 0; row < 12; row++) {
      const y = (row * size) / 12;
      if (row % 2) ctx.fillRect(0, y, size, size / 12);
      ctx.strokeRect(-10, y, size + 20, size / 12);
      for (let x = (row % 3) * 230; x < size; x += 690) ctx.strokeRect(x, y, 2, size / 12);
    }
  } else {
    // 눈송이와 별
    for (let i = 1; i <= 340; i++) dot(spread(i, 12.9898), spread(i, 78.233), pattern === 'stars' ? 2 + (i % 4) : 6 + (i % 9));
  }
}

/** 보드 안쪽 바닥: 테마 무늬와 로고 */
function floorTexture(anisotropy, theme) {
  const size = 2048; // 그리는 좌표 기준. 실제 픽셀은 기기에 맞춰 줄인다
  const pixels = COARSE ? 1024 : size;
  const canvas = makeCanvas(pixels, pixels);
  const ctx = canvas.getContext('2d');
  ctx.scale(pixels / size, pixels / size);
  ctx.fillStyle = theme.floor.base;
  ctx.fillRect(0, 0, size, size);
  drawPattern(ctx, size, theme.floor);
  ctx.strokeStyle = theme.floor.line;
  ctx.lineWidth = 12;
  ctx.strokeRect(46, 46, size - 92, size - 92);
  ctx.lineWidth = 4;
  ctx.setLineDash([22, 18]);
  ctx.strokeRect(78, 78, size - 156, size - 156);
  ctx.setLineDash([]);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const logo = (text, y, px) => {
    ctx.font = `900 ${px}px ${FONT}`;
    ctx.lineWidth = px * 0.2;
    ctx.strokeStyle = theme.logo[2];
    ctx.strokeText(text, size / 2, y + px * 0.05);
    ctx.lineWidth = px * 0.11;
    ctx.strokeStyle = '#fffaf0';
    ctx.strokeText(text, size / 2, y);
    const fill = ctx.createLinearGradient(0, y - px / 2, 0, y + px / 2);
    fill.addColorStop(0, theme.logo[0]);
    fill.addColorStop(1, theme.logo[1]);
    ctx.fillStyle = fill;
    ctx.fillText(text, size / 2, y);
  };
  logo('돈가스 부루마블', size * 0.45, 214);
  return canvasTexture(canvas, anisotropy);
}

function dieMaterials(anisotropy) {
  const spots = {
    1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
    6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
  };
  // BoxGeometry 면 순서: +x, -x, +y, -y, +z, -z
  return [1, 6, 2, 5, 3, 4].map((value) => {
    const canvas = makeCanvas(256, 256);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = value === 1 ? '#e0452c' : '#5a2e12';
    for (const [dx, dy] of spots[value]) {
      ctx.beginPath();
      ctx.arc(128 + dx * 62, 128 + dy * 62, value === 1 ? 36 : 25, 0, Math.PI * 2);
      ctx.fill();
    }
    return new THREE.MeshStandardMaterial({ map: canvasTexture(canvas, anisotropy), roughness: 0.3 });
  });
}

/** 값 v의 면이 위를 보는 회전 */
const DIE_UP = {
  1: [0, 0, Math.PI / 2], 6: [0, 0, -Math.PI / 2], 2: [0, 0, 0],
  5: [Math.PI, 0, 0], 3: [-Math.PI / 2, 0, 0], 4: [Math.PI / 2, 0, 0],
};

// ───────── 보드 ─────────

export async function createBoard3D(stage, diceRoot, onTileClick, def, themeId) {
  const theme = themeOf(themeId);
  const { side: length, size: boardSize, tiles, landmarkTiles } = def;
  // 칸 수에 따라 보드 크기가 달라진다
  const HALF = (2 * D + (length - 1) * W) / 2;
  const INNER = HALF - D;
  const LAYOUT = Array.from({ length: boardSize }, (_, i) => layout(i, length, HALF));
  const fit = Math.min(1, INNER / BASE_INNER); // 가운데 장식을 줄이는 비율
  const isLandmarkTile = (id) => landmarkTiles.includes(id);

  // WebGL을 못 쓰면 여기서 예외가 나고 2D 보드로 넘어간다
  const deviceRatio = window.devicePixelRatio || 1;
  // 브라우저를 줌 아웃해 화면 배율이 1보다 작아져도 흐려지지 않게 아래를 받친다
  const autoRatio = () => THREE.MathUtils.clamp(window.devicePixelRatio || 1, COARSE ? 1 : 1.5, COARSE ? 1.75 : 2);
  // 화소가 촘촘한 터치 화면은 안티앨리어싱 없이도 매끈하므로 끈다
  const renderer = new THREE.WebGLRenderer({
    antialias: !(COARSE && deviceRatio >= 2), alpha: true, stencil: true, powerPreference: 'high-performance',
  });
  let quality = 'auto';
  let slowDrop = 0; // 자동 화질에서 느려서 낮춘 만큼
  let pixelRatio = autoRatio();
  renderer.setPixelRatio(pixelRatio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  const anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), COARSE ? 8 : 16);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const draco = new DRACOLoader().setDecoderPath('/vendor/three/draco/');
  const loader = new GLTFLoader().setDRACOLoader(draco);
  let gltf;
  let avatarParts;
  try {
    [gltf, avatarParts] = await Promise.all([
      loader.loadAsync('/assets/models.glb'),
      loadAvatarParts(),
      document.fonts?.ready,
    ]);
  } catch (error) {
    renderer.dispose();
    throw error;
  } finally {
    draco.dispose();
  }

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.38;
  pmrem.dispose();

  scene.background = new THREE.Color(theme.sky);
  // 먼 풍경은 하늘빛에 녹아든다. 거리는 카메라를 놓을 때 정한다
  scene.fog = new THREE.Fog(theme.sky, 60, 120);
  scene.add(new THREE.HemisphereLight(...theme.light));
  const sun = new THREE.DirectionalLight(...theme.sun);
  sun.position.set(-7, 15, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(COARSE ? 1024 : 2048, COARSE ? 1024 : 2048);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -SHADOW_RANGE * fit;
  sun.shadow.camera.right = sun.shadow.camera.top = SHADOW_RANGE * fit;
  sun.shadow.camera.near = 4;
  sun.shadow.camera.far = 36;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 3;
  scene.add(sun);

  const shadowed = (object, { cast = true, receive = true } = {}) => {
    object.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = cast;
      child.receiveShadow = receive;
    });
    return object;
  };

  // ── 모델 ──
  const sizes = new Map();
  function model(name) {
    const source = gltf.scene.getObjectByName(name);
    if (!source) throw new Error(`모델이 없어요: ${name}`);
    if (!sizes.has(name)) sizes.set(name, new THREE.Box3().setFromObject(source).getSize(new THREE.Vector3()));
    const object = shadowed(source.clone(true));
    object.position.set(0, 0, 0);
    return { object, size: sizes.get(name) };
  }

  const tints = new Map();
  /** 'tint' 재질 부분만 주인 색으로 바꾼다 */
  function paint(object, color) {
    object.traverse((child) => {
      if (!child.isMesh) return;
      const original = child.userData.original ?? child.material;
      if (original.name !== 'dm_tint') return;
      child.userData.original = original;
      const key = `${original.uuid}:${color}`;
      if (!tints.has(key)) {
        const material = original.clone();
        material.color.set(color);
        tints.set(key, material);
      }
      child.material = tints.get(key);
    });
  }

  // ── 식탁과 바닥 ──
  const table = new THREE.Mesh(
    new RoundedBoxGeometry(HALF * 2 + 0.7, 0.55, HALF * 2 + 0.7, 4, 0.22),
    new THREE.MeshStandardMaterial({ color: theme.table, roughness: 0.55 }));
  table.position.y = -0.285;
  table.receiveShadow = true;
  scene.add(table);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: theme.ground, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = GROUND_Y - 0.01;
  ground.receiveShadow = true;
  scene.add(ground);

  const scenery = createScenery(themeId, { edge: HALF + 0.35, fit, coarse: COARSE, shadowRange: SHADOW_RANGE * fit });
  scenery.surroundings.position.y = GROUND_Y;
  scene.add(scenery.surroundings);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(INNER * 2 - 0.1, INNER * 2 - 0.1),
    new THREE.MeshStandardMaterial({ map: floorTexture(anisotropy, theme), roughness: 0.92 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.002;
  floor.receiveShadow = true;
  // 로고·마스코트·주사위는 어느 쪽에서 봐도 정면이 되게 함께 돌린다
  const middle = new THREE.Group();
  scene.add(middle);
  middle.add(floor);

  // ── 가운데 장식 ──
  function decorate(name, x, z, scale, yaw = 0) {
    const { object } = model(name);
    const group = new THREE.Group();
    group.add(object);
    group.position.set(x * fit, 0, z * fit);
    group.scale.setScalar(scale * fit);
    group.rotation.y = yaw;
    middle.add(group);
    return group;
  }
  const mascot = decorate('mascot', 0, -2.5, 1.5);
  decorate('card', -2.4, -2.2, 1.15, 0.2);
  decorate('tile39', 2.4, -2.2, 1.1, -0.2);
  middle.add(scenery.center);

  // ── 칸 ──
  const hitTargets = [];
  const frameGeometry = (w, d, thickness) => {
    const rect = (path, hw, hd) => {
      path.moveTo(-hw, -hd);
      path.lineTo(hw, -hd);
      path.lineTo(hw, hd);
      path.lineTo(-hw, hd);
      path.closePath();
      return path;
    };
    const shape = rect(new THREE.Shape(), w / 2, d / 2);
    shape.holes.push(rect(new THREE.Path(), w / 2 - thickness, d / 2 - thickness));
    const geometry = new THREE.ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  };

  const shapes = new Map(); // 칸 모양 캐시
  let quadrant = 0; // 카메라가 보드를 보는 방향 (0: 처음 앞쪽, 1~3: 90도씩)

  const cells = tiles.map((tile) => {
    const group = new THREE.Group();
    group.position.set(LAYOUT[tile.id].x, 0, LAYOUT[tile.id].z);
    scene.add(group);

    const accent = tile.type === 'prop' ? GROUPS[tile.group].color : TYPE_COLORS[tile.type];
    const body = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: accent, roughness: 0.5 }));
    body.position.y = TILE_H / 2;
    body.castShadow = body.receiveShadow = true;

    const face = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.85 }));
    face.position.y = TOP + 0.003;
    face.receiveShadow = true;

    const ownerFrame = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ toneMapped: false }));
    ownerFrame.position.y = TOP + 0.009;
    ownerFrame.visible = false;

    const pickFrame = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: '#1c7ed6', transparent: true, depthWrite: false, toneMapped: false }));
    pickFrame.position.y = TOP + 0.018;
    pickFrame.visible = false;

    group.add(body, face, ownerFrame, pickFrame);

    let gold = null;
    if (isLandmarkTile(tile.id)) {
      // 특수 지역은 주인이 있어도 보이는 금색 테
      gold = new THREE.Mesh(
        new THREE.BufferGeometry(),
        new THREE.MeshStandardMaterial({ color: '#ffc814', metalness: 0.55, roughness: 0.3, emissive: '#8a5a00', emissiveIntensity: 0.55 }));
      gold.position.y = TOP + 0.014;
      group.add(gold);
    }

    // 칸 위의 모형
    const { object, size } = model(tile.type === 'card' ? 'card' : `tile${tile.key}`);
    const art = new THREE.Group();
    art.add(object);
    group.add(art);

    for (const target of [body, face, art]) {
      target.traverse((child) => {
        child.userData.tileId = tile.id;
      });
      hitTargets.push(target);
    }
    const cell = {
      tile, group, body, accent, face, ownerFrame, pickFrame, gold, art, artSize: size,
      spec: null, canvas: null, texture: null, fit: 1, store: null, signature: '', picked: false,
    };
    shapeCell(cell);
    return cell;
  });

  /** 지금 보는 방향에서의 배치로 칸의 모양을 잡는다. 칸이 차지하는 자리는 그대로다 */
  function shapeCell(cell) {
    const { tile } = cell;
    // 90도 돌려 보면 이 칸은 앞에서 볼 때의 한 변(length칸) 뒤 자리처럼 보인다
    const spec = LAYOUT[(tile.id + quadrant * length) % boardSize];
    cell.spec = spec;
    cell.group.rotation.y = quadrant * QUARTER;
    const w = spec.w - GAP;
    const d = spec.d - GAP;
    // 칸의 크기는 모서리·위아래 변·좌우 변 세 가지뿐이라 모양을 나눠 쓴다
    const reshape = (mesh, kind, make) => {
      const key = `${kind}:${w.toFixed(3)}x${d.toFixed(3)}`;
      if (!shapes.has(key)) shapes.set(key, make());
      mesh.geometry = shapes.get(key);
    };
    reshape(cell.body, 'body', () => new RoundedBoxGeometry(w, TILE_H, d, 3, 0.07));
    reshape(cell.face, 'face', () => new THREE.PlaneGeometry(w - 0.09, d - 0.09).rotateX(-Math.PI / 2));
    reshape(cell.ownerFrame, 'owner', () => frameGeometry(w - 0.06, d - 0.06, 0.085));
    reshape(cell.pickFrame, 'pick', () => frameGeometry(w + 0.03, d + 0.03, 0.11));
    if (cell.gold) reshape(cell.gold, 'gold', () => frameGeometry(w + 0.02, d + 0.02, 0.06));

    cell.texture?.dispose();
    cell.canvas = makeCanvas(spec.w * PPU, spec.d * PPU);
    cell.texture = canvasTexture(cell.canvas, anisotropy);
    cell.face.material.map = cell.texture;
    cell.face.material.needsUpdate = true;

    const [ax, az, aw, ad] = spec.art;
    const size = cell.artSize;
    cell.fit = Math.min((aw * 0.97) / size.x, (ad * 0.97) / size.z, (tile.id % length === 0 ? 1.45 : 1) / size.y);
    cell.art.position.set(ax, TOP, az);
    cell.art.scale.setScalar(cell.fit);

    if (cell.store) cell.group.remove(cell.store);
    cell.store = null;
    cell.signature = ''; // 글자와 가게를 다시 그리게 한다
  }

  /** 칸 안의 좌표(보는 방향 기준)를 보드 좌표로 */
  const tilePoint = (tileId, x, y, z) => new THREE.Vector3(x, y, z)
    .applyAxisAngle(UP, quadrant * QUARTER)
    .add(new THREE.Vector3(LAYOUT[tileId].x, 0, LAYOUT[tileId].z));

  /** 가게를 지으면 요리는 앞으로 줄이고 뒤에 가게를 세운다. grow면 솟아오르는 연출을 한다 */
  function setStore(cell, level, color, grow = true) {
    const [ax, az, aw, ad] = cell.spec.art;
    if (cell.store && cell.store.userData.level !== level) {
      cell.group.remove(cell.store);
      cell.store = null;
    }
    const landmark = level === LANDMARK_LEVEL;
    cell.art.visible = !landmark; // 랜드마크는 그 자체가 이 칸의 얼굴이라 요리를 치운다
    if (!level) {
      cell.art.position.set(ax, TOP, az);
      cell.art.scale.setScalar(cell.fit);
      return;
    }
    if (!cell.store) {
      const { object, size } = model(landmark ? `landmark${cell.tile.key}` : `store${level}`);
      const scale = landmark
        ? Math.min(LANDMARK_WIDTH / size.x, LANDMARK_HEIGHT / size.y) // 눈에 띄게 칸을 살짝 넘친다
        : Math.min((aw * (0.7 + level * 0.1)) / size.x, (0.62 + level * 0.22) / size.y);
      const store = new THREE.Group();
      store.add(object);
      store.scale.setScalar(scale);
      // 좌우 변에서는 글자를 덮지 않게 바깥쪽으로 민다
      const outward = landmark ? Math.sign(ax) * 0.1 : 0;
      store.position.set(ax + outward, TOP, az - ad * (landmark ? 0.1 : 0.18));
      store.userData = { level, scale, born: grow ? performance.now() : 0 };
      store.traverse((child) => {
        child.userData.tileId = cell.tile.id;
      });
      cell.group.add(store);
      cell.store = store;
    }
    paint(cell.store, color);
    cell.art.position.set(ax + aw * 0.17, TOP, az + ad * 0.27);
    cell.art.scale.setScalar(cell.fit * 0.54);
  }

  // ───────── 움직임 ─────────

  const tweens = new Set();
  /** update(0..1)를 ms 동안 부른다. 탭이 가려져 화면 갱신이 멈춰도 끝난다 */
  function tween(ms, update, key) {
    for (const other of tweens) if (key && other.key === key) other.finish(false);
    return new Promise((resolve) => {
      const item = {
        key,
        start: performance.now(),
        step(now) {
          const t = Math.min(1, (now - item.start) / ms);
          update(t);
          if (t >= 1) item.finish(false);
        },
        finish(complete = true) {
          if (!tweens.delete(item)) return;
          clearTimeout(item.timer);
          if (complete) update(1);
          resolve();
        },
      };
      item.timer = setTimeout(() => item.finish(), ms + 250);
      tweens.add(item);
    });
  }

  // ───────── 말의 발광 테두리 ─────────

  const hulls = new Map(); // 원래 지오메트리 → 테두리용 지오메트리
  /** 같은 자리의 꼭짓점을 합쳐 법선을 고르게 해야 테두리가 끊기지 않는다 */
  function hullGeometry(source) {
    if (!hulls.has(source)) {
      const bare = new THREE.BufferGeometry();
      bare.setAttribute('position', source.getAttribute('position').clone());
      bare.setIndex(source.index?.clone() ?? null);
      const merged = mergeVertices(bare, 1e-3);
      merged.computeVertexNormals();
      hulls.set(source, merged);
    }
    return hulls.get(source);
  }

  /** 모형을 width만큼 부풀려 뒷면만 그린다. 모형 둘레에만 띠가 남는다 */
  const outlineMaterial = (color, width, opacity) => new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, width: { value: width }, opacity: { value: opacity } },
    vertexShader: `
      uniform float width;
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normal * width, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 color;
      uniform float opacity;
      void main() {
        gl_FragColor = vec4(color, opacity);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
  });

  /** 발밑에 퍼지는 빛 */
  const haloTexture = (() => {
    const canvas = makeCanvas(256, 256);
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [stop, alpha] of [[0, 0.95], [0.5, 0.85], [0.66, 0.55], [1, 0]]) {
      gradient.addColorStop(stop, `rgba(255, 255, 255, ${alpha})`);
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
    return canvasTexture(canvas, anisotropy);
  })();

  /**
   * 말에 흰 테두리, 주인 색 빛, 발밑 빛을 두른다.
   * 말마다 다른 ref를 스텐실에 남기고 테두리는 그 밖에만 그려서, 몸 안쪽에는 선이 생기지 않는다.
   */
  function addGlow(figure, object, color, ref) {
    const bright = new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.12);
    const layers = [
      // 바깥의 옅은 빛부터 안쪽의 흰 선까지. 렌더 순서가 겹치는 순서다
      { material: outlineMaterial(bright, 0.13, 0.28), order: 1 },
      { material: outlineMaterial(bright, 0.085, 0.95), order: 2 },
      { material: outlineMaterial('#ffffff', 0.035, 1), order: 3 },
    ];
    for (const { material } of layers) {
      Object.assign(material, { stencilWrite: true, stencilFunc: THREE.NotEqualStencilFunc, stencilRef: ref });
    }
    const meshes = [];
    object.traverse((child) => {
      if (child.isMesh) meshes.push(child);
    });
    const bodies = new Map(); // 같은 재질은 말 하나 안에서 같이 쓴다
    for (const mesh of meshes) {
      if (!bodies.has(mesh.material)) {
        bodies.set(mesh.material, Object.assign(mesh.material.clone(), {
          stencilWrite: true, stencilRef: ref, stencilZPass: THREE.ReplaceStencilOp,
        }));
      }
      mesh.material = bodies.get(mesh.material);
      for (const { material, order } of layers) {
        const shell = new THREE.Mesh(hullGeometry(mesh.geometry), material);
        shell.renderOrder = order;
        mesh.add(shell);
      }
    }
    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(0.86, 0.86),
      new THREE.MeshBasicMaterial({ map: haloTexture, color: bright, transparent: true, depthWrite: false, toneMapped: false }));
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.014;
    figure.add(halo);
    return { outer: layers[0].material, halo };
  }

  // ───────── 말 ─────────

  const pieces = new Map(); // 플레이어 번호 → 말
  const avatarMaterials = new Map();

  function nameTag(name, color) {
    const canvas = makeCanvas(384, 96);
    const ctx = canvas.getContext('2d');
    ctx.font = `800 46px ${FONT}`;
    const width = Math.min(372, ctx.measureText(name).width + 52);
    ctx.beginPath();
    ctx.roundRect((384 - width) / 2, 10, width, 76, 38);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fitText(ctx, name, 192, 51, width - 30, 46);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: canvasTexture(canvas, anisotropy), depthTest: false, transparent: true, toneMapped: false,
    }));
    sprite.scale.set(1.9, 0.475, 1);
    sprite.renderOrder = 10;
    return sprite;
  }

  const arrow = new THREE.Mesh(
    new THREE.ConeGeometry(0.17, 0.32, 4),
    new THREE.MeshStandardMaterial({ roughness: 0.3, emissiveIntensity: 0.35 }));
  arrow.rotation.x = Math.PI;
  arrow.visible = false;
  scene.add(arrow);
  let turnPiece = null;

  function piece(player) {
    let item = pieces.get(player.id);
    const label = `${player.name}\n${player.color}\n${JSON.stringify(player.look ?? null)}`;
    if (item && item.label !== label) {
      scene.remove(item.root);
      item = null;
    }
    if (!item) {
      const object = buildAvatar(avatarParts, player.look, player.color, avatarMaterials);
      const figure = new THREE.Group();
      figure.add(object);
      const glow = addGlow(figure, object, player.color, player.id + 1);
      const tag = nameTag(player.name, player.color);
      tag.position.y = 1.3;
      tag.visible = false;
      const root = new THREE.Group();
      root.add(figure, tag);
      scene.add(root);
      item = { root, figure, tag, glow, label, tile: null, slot: new THREE.Vector3(), color: player.color, moving: false };
      pieces.set(player.id, item);
    }
    return item;
  }

  /** 한 칸에 모인 말들의 자리. 여럿이면 4개씩 두 줄 */
  function slot(tileId, index, count) {
    const [ax, az, aw, ad] = cells[tileId].spec.art;
    const columns = Math.min(count, count > 4 ? Math.ceil(count / 2) : count);
    const rows = Math.ceil(count / columns);
    const row = Math.floor(index / columns);
    const inRow = row === rows - 1 ? count - row * columns : columns;
    const dx = (index % columns - (inRow - 1) / 2) * Math.min(0.38, (aw - 0.12) / Math.max(1, columns - 1));
    const dz = ad * 0.3 - (rows - 1 - row) * 0.42;
    const scale = count > 4 ? 0.62 : count > 2 ? 0.74 : 0.86;
    return { position: tilePoint(tileId, ax + dx, TOP, az + dz), scale };
  }

  /** 말들을 지금 칸의 자리로 보낸다 */
  function arrange(instant = false) {
    const byTile = new Map();
    for (const [id, item] of [...pieces].sort((a, b) => a[0] - b[0])) {
      if (item.tile === null || !item.root.visible) continue;
      if (!byTile.has(item.tile)) byTile.set(item.tile, []);
      byTile.get(item.tile).push([id, item]);
    }
    for (const [tileId, list] of byTile) {
      list.forEach(([id, item], index) => {
        if (item.moving) return;
        const { position, scale } = slot(tileId, index, list.length);
        item.slot.copy(position);
        const from = item.root.position.clone();
        const fromScale = item.figure.scale.x;
        if (instant || !item.placed) {
          item.root.position.copy(position);
          item.figure.scale.setScalar(scale);
          item.placed = true;
        } else if (from.distanceToSquared(position) > 1e-6 || fromScale !== scale) {
          tween(220, (t) => {
            item.root.position.lerpVectors(from, position, ease(t));
            item.figure.scale.setScalar(THREE.MathUtils.lerp(fromScale, scale, ease(t)));
          }, `piece${id}`);
        }
      });
    }
  }

  function place(player, tileId) {
    const item = piece(player);
    item.tile = tileId;
    item.root.visible = true;
    arrange();
  }

  async function hop(player, to, height, ms) {
    const item = piece(player);
    const from = item.root.position.clone();
    const fromScale = item.figure.scale.x;
    const target = slot(to, 0, 1);
    item.moving = true;
    item.tile = to;
    await tween(ms, (t) => {
      item.root.position.lerpVectors(from, target.position, t);
      item.root.position.y += Math.sin(Math.PI * t) * height;
      const squash = reducedMotion ? 0 : Math.max(0, Math.abs(t - 0.5) * 2 - 0.7) * 0.5;
      const scale = THREE.MathUtils.lerp(fromScale, target.scale, t);
      item.figure.scale.set(scale * (1 + squash * 0.6), scale * (1 - squash), scale * (1 + squash * 0.6));
    }, `piece${player.id}`);
    item.figure.scale.setScalar(target.scale);
    item.moving = false;
  }

  // ───────── 앞의 칸 수 ─────────

  function stepBadge(steps, color, reachable) {
    const canvas = makeCanvas(128, 128);
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
    ctx.arc(64, 64, 54, 0, Math.PI * 2);
    ctx.fillStyle = reachable ? '#ffffff' : '#e6e1d8';
    ctx.fill();
    ctx.lineWidth = 13;
    ctx.strokeStyle = reachable ? color : '#a8a095';
    ctx.stroke();
    ctx.fillStyle = reachable ? '#3b1d08' : '#8d857a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${steps > 9 ? 56 : 66}px ${FONT}`;
    ctx.fillText(String(steps), 64, 68);
    return canvasTexture(canvas, anisotropy);
  }

  const badges = Array.from({ length: STEP_COUNT }, () => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true, toneMapped: false }));
    sprite.renderOrder = 8; // 모형보다 위, 이름표보다 아래
    sprite.visible = false;
    scene.add(sprite);
    return sprite;
  });
  let stepsKey = '';
  let aheadSteps = new Map(); // 칸 번호 → 몇 칸 앞인지

  /** player 앞의 칸 위에 1~12를 띄운다. null이면 지운다 */
  function showSteps(player) {
    const key = player ? `${player.pos}|${player.color}` : '';
    if (key === stepsKey) return;
    stepsKey = key;
    const ahead = player ? tilesAhead(player.pos, boardSize) : [];
    aheadSteps = new Map(ahead.map((a) => [a.tile, a.steps]));
    badges.forEach((sprite, i) => {
      sprite.visible = Boolean(ahead[i]);
      if (!ahead[i]) return;
      const { steps, tile, reachable } = ahead[i];
      sprite.material.map?.dispose();
      sprite.material.map = stepBadge(steps, player.color, reachable);
      sprite.material.needsUpdate = true;
      sprite.userData = { tile, size: reachable ? 0.58 : 0.46 };
      sprite.scale.setScalar(sprite.userData.size);
    });
  }

  /** 말이 서 있는 칸의 번호는 말을 가리지 않게 더 높이 띄운다 */
  function placeBadges() {
    if (!stepsKey) return; // 숫자를 띄우는 때만
    const grow = stage.clientWidth < 520 ? 1.3 : 1; // 좁은 화면에서는 숫자를 키운다
    const occupiedTiles = new Set();
    for (const item of pieces.values()) if (item.root.visible) occupiedTiles.add(item.tile);
    for (const sprite of badges) {
      if (!sprite.visible) continue;
      const { tile, size } = sprite.userData;
      sprite.scale.setScalar(size * grow);
      const occupied = occupiedTiles.has(tile);
      // 랜드마크가 선 칸은 건물을 가리지 않게 앞쪽 아래에 둔다
      const landmark = cells[tile].store?.userData.level === LANDMARK_LEVEL;
      const [ax, az] = cells[tile].spec.art;
      sprite.position.copy(tilePoint(tile, ax, TOP + (landmark ? 0.3 : occupied ? 1.25 : 0.62), az + (landmark ? 0.48 : 0)));
    }
  }

  // ───────── 주사위 ─────────

  const dieGeometry = new RoundedBoxGeometry(DICE_SIZE, DICE_SIZE, DICE_SIZE, 4, 0.13);
  const faces = dieMaterials(anisotropy);
  // RoundedBoxGeometry 는 BoxGeometry 의 면 묶음을 그대로 쓴다
  const dice = [-1, 1].map((side) => {
    const die = new THREE.Mesh(dieGeometry, faces);
    die.castShadow = die.receiveShadow = true;
    die.visible = false;
    die.userData.rest = new THREE.Vector3(side * 0.72, DICE_SIZE / 2 + 0.01, 0.75);
    middle.add(die);
    return die;
  });

  const restRotation = (value, yaw) => new THREE.Quaternion()
    .setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...DIE_UP[value])));

  let shownDice = '';
  function diceText(values) {
    diceRoot.textContent = values[0] ? `🎲 ${values[0]} + ${values[1]} = ${values[0] + values[1]}` : '';
  }

  function showDice(values) {
    diceText(values);
    const key = values.join();
    if (key === shownDice) return;
    shownDice = key;
    dice.forEach((die, i) => {
      die.visible = Boolean(values[i]);
      if (!die.visible) return;
      die.position.copy(die.userData.rest);
      die.quaternion.copy(restRotation(values[i], (i ? 1 : -1) * 0.22));
    });
  }

  async function rollDice(values) {
    showSteps(null);
    diceRoot.textContent = '';
    shownDice = values.join();
    await Promise.all(dice.map((die, i) => {
      const rest = die.userData.rest;
      const final = restRotation(values[i], (Math.random() - 0.5) * 0.9);
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.4, Math.random() - 0.5).normalize();
      const turns = (reducedMotion ? 0 : 2.5 + Math.random()) * Math.PI * 2;
      const start = new THREE.Vector3(rest.x + (i ? 2.6 : -2.6), 3.4, rest.z + 1.8);
      die.visible = true;
      return tween(950 + i * 90, (t) => {
        const glide = 1 - (1 - t) ** 3;
        die.position.lerpVectors(start, rest, glide);
        // 두 번 튕기며 가라앉는다
        const bounce = t < 0.45 ? (1 - (t / 0.45) ** 2) * start.y
          : t < 0.78 ? Math.sin(((t - 0.45) / 0.33) * Math.PI) * 0.75
            : Math.sin(((t - 0.78) / 0.22) * Math.PI) * 0.2;
        die.position.y = rest.y + Math.max(0, bounce);
        const spin = new THREE.Quaternion().setFromAxisAngle(axis, turns * (1 - glide));
        die.quaternion.copy(spin.multiply(final));
      }, `die${i}`);
    }));
    diceText(values);
    await new Promise((resolve) => setTimeout(resolve, 380));
  }

  // ───────── 카메라 ─────────

  const camera = new THREE.PerspectiveCamera(27, 1, 0.5, 300);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  // 어느 쪽에서든, 거의 눕혀서도 볼 수 있다. 오른쪽 끌기(터치는 두 손가락)로 옮긴다
  controls.minPolarAngle = 0.02;
  controls.maxPolarAngle = Math.PI * 0.43;
  controls.screenSpacePanning = false;
  // 터치: 한 손가락은 돌리기, 두 손가락은 확대·이동. 손가락 끌기는 조금 느리게 해서 놓치지 않게 한다
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  controls.rotateSpeed = COARSE ? 0.7 : 1;
  controls.zoomSpeed = COARSE ? 0.8 : 1;
  let interacting = false; // 손가락·마우스로 시점을 잡고 있는 동안은 끊김 없이 그린다
  controls.addEventListener('start', () => { interacting = true; });
  controls.addEventListener('end', () => { interacting = false; });

  let topView = false;
  const home = { position: new THREE.Vector3(), target: new THREE.Vector3() };
  let free = false; // 사용자가 시점을 바꿨는지

  function setFree(value) {
    if (free === value) return;
    free = value;
    // 시점을 바꾸면 조작 패널을 맨 아래로 내려 보드를 덜 가리게 한다
    stage.parentElement.classList.toggle('camera-free', value);
  }

  const boardPoints = [-1, 1].flatMap((sx) => [-1, 1].flatMap((sz) =>
    [-0.5, 0.45].map((y) => new THREE.Vector3(sx * (HALF + 0.3), y, sz * (HALF + 0.3)))));
  // 뒷줄의 랜드마크 꼭대기도 화면에 들어오게
  boardPoints.push(...[-1, 1].map((sx) => new THREE.Vector3(sx * (HALF - D - W), TOP + LANDMARK_HEIGHT, -HALF + 0.9)));

  /** 보드 전체가 화면에 꽉 차는 위치로 카메라를 놓는다 */
  function frameBoard() {
    for (const item of [...tweens]) if (item.key === 'camera') item.finish(false);
    held.clear();
    const portrait = camera.aspect < 1.05;
    const polar = topView ? 0.02 : portrait ? 0.42 : 0.57;
    const back = new THREE.Vector3(0, Math.cos(polar), Math.sin(polar));
    const up = new THREE.Vector3(0, Math.sin(polar), -Math.cos(polar));
    const forward = back.clone().negate();
    const target = new THREE.Vector3();
    const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanX = tanY * camera.aspect;
    let distance = 40;
    const probe = new THREE.Vector3();
    for (let pass = 0; pass < 8; pass++) {
      const eye = target.clone().addScaledVector(back, distance);
      let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const point of boardPoints) {
        probe.subVectors(point, eye);
        const depth = probe.dot(forward);
        const x = probe.x / depth / tanX;
        const y = probe.dot(up) / depth / tanY;
        [minX, maxX, minY, maxY] = [Math.min(minX, x), Math.max(maxX, x), Math.min(minY, y), Math.max(maxY, y)];
      }
      target.addScaledVector(up, ((minY + maxY) / 2) * tanY * distance);
      distance *= Math.max((maxX - minX) / 2, (maxY - minY) / 2) * 1.015;
    }
    // 남아 있는 관성을 없앤 뒤에 놓아야 정확히 그 자리에 선다
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
    distance *= VIEW_MARGIN;
    scene.fog.near = distance + 14;
    scene.fog.far = distance + 55;
    controls.target.copy(target);
    camera.position.copy(target).addScaledVector(back, distance);
    controls.minDistance = distance * 0.14;
    controls.maxDistance = distance * 2.2;
    controls.update();
    home.position.copy(camera.position);
    home.target.copy(controls.target);
    setFree(false);
    applyQuadrant(0);
    anchorHud();
  }

  /** 보는 방향이 90도 넘어가면 칸의 글자와 모형을 새 방향에 맞춰 다시 세운다 */
  function applyQuadrant(next) {
    if (next === quadrant) return;
    quadrant = next;
    middle.rotation.y = quadrant * QUARTER;
    for (const cell of cells) {
      shapeCell(cell);
      if (game) updateCell(cell, false);
    }
    arrange(true);
  }

  function followCamera() {
    // 옮기다가 보드를 놓치지 않게 중심을 보드 안에 붙잡는다
    const { target } = controls;
    const limit = HALF * 0.9;
    const clamped = new THREE.Vector3(
      THREE.MathUtils.clamp(target.x, -limit, limit), target.y, THREE.MathUtils.clamp(target.z, -limit, limit));
    camera.position.add(clamped.clone().sub(target));
    target.copy(clamped);

    const azimuth = controls.getAzimuthalAngle();
    const off = Math.atan2(Math.sin(azimuth - quadrant * QUARTER), Math.cos(azimuth - quadrant * QUARTER));
    // 경계에서 왔다 갔다 하지 않게 여유를 둔다
    if (Math.abs(off) > Math.PI / 4 + 0.08) applyQuadrant(((Math.round(azimuth / QUARTER) % 4) + 4) % 4);
  }

  controls.addEventListener('change', () => {
    if (camera.position.distanceTo(home.position) > 0.6 || controls.target.distanceTo(home.target) > 0.4) setFree(true);
  });

  /** 버튼으로 돌리고 당긴다. turn은 라디안, zoom은 거리 배수 */
  function nudge({ turn = 0, zoom = 1 }) {
    const offset = camera.position.clone().sub(controls.target);
    const from = new THREE.Spherical().setFromVector3(offset);
    const radius = THREE.MathUtils.clamp(from.radius * zoom, controls.minDistance, controls.maxDistance);
    tween(reducedMotion ? 1 : 320, (t) => {
      const k = ease(t);
      const next = new THREE.Spherical(THREE.MathUtils.lerp(from.radius, radius, k), from.phi, from.theta + turn * k);
      camera.position.setFromSpherical(next).add(controls.target);
    }, 'camera');
  }

  // ── 드론 시점 (WASD) ──
  const held = new Set();
  const typing = (target) => Boolean(target.closest?.('input, textarea, select, [contenteditable]'));
  function onKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return;
    if (!stage.clientWidth || document.querySelector('dialog[open]')) return;
    if (DRONE_KEYS.has(event.code)) held.add(event.code);
    else if (event.code === 'Digit0' || event.code === 'Home') resetView();
    else return;
    event.preventDefault();
  }
  const onKeyUp = (event) => held.delete(event.code);
  const releaseKeys = () => held.clear();
  const onFocus = (event) => typing(event.target) && held.clear();
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', releaseKeys);
  document.addEventListener('focusin', onFocus);

  /** 눌린 키만큼 카메라를 옮긴다. seconds는 지난 프레임부터 흐른 시간 */
  function fly(seconds) {
    const axis = (plus, minus) => Number(held.has(plus)) - Number(held.has(minus));
    const offset = camera.position.clone().sub(controls.target);
    const sphere = new THREE.Spherical().setFromVector3(offset);
    // 보는 방향을 바닥에 눕힌 앞·오른쪽. 높이 날수록 빨리 움직인다
    const forward = new THREE.Vector3(-Math.sin(sphere.theta), 0, -Math.cos(sphere.theta));
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    const move = forward.multiplyScalar(axis('KeyW', 'KeyS')).addScaledVector(right, axis('KeyD', 'KeyA'));
    if (move.lengthSq()) controls.target.addScaledVector(move.normalize(), Math.max(4, sphere.radius * 0.6) * seconds);
    sphere.theta += axis('KeyE', 'KeyQ') * 1.6 * seconds;
    sphere.radius = THREE.MathUtils.clamp(
      sphere.radius * Math.exp(axis('KeyF', 'KeyR') * 1.3 * seconds), controls.minDistance, controls.maxDistance);
    camera.position.setFromSpherical(sphere).add(controls.target);
  }

  /** 판 전체가 보이는 처음 시점으로 */
  function resetView() {
    topView = false;
    topButton.classList.remove('on');
    frameBoard();
  }

  /** 조작 패널의 아랫변을 안쪽 바닥의 앞 가장자리에 맞춘다. 가까운 줄의 칸을 가리지 않는다 */
  function anchorHud() {
    camera.updateMatrixWorld();
    const { y } = screenOf(new THREE.Vector3(0, TOP, INNER - 0.85));
    stage.parentElement.style.setProperty('--hud-floor', `${Math.round(stage.clientHeight - y)}px`);
  }

  const cameraButton = (label, name, onclick) =>
    h('button', { type: 'button', class: 'btn', title: name, 'aria-label': name, onclick }, label);
  const topButton = cameraButton('⬒', '위에서 보기', () => {
    topView = !topView;
    topButton.classList.toggle('on', topView);
    frameBoard();
  });
  const cameraButtons = h('div', { class: 'camera-buttons', role: 'group', 'aria-label': '시점' },
    cameraButton('＋', '확대', () => nudge({ zoom: 0.72 })),
    cameraButton('－', '축소', () => nudge({ zoom: 1.38 })),
    cameraButton('↺', '왼쪽으로 돌리기', () => nudge({ turn: -QUARTER })),
    cameraButton('↻', '오른쪽으로 돌리기', () => nudge({ turn: QUARTER })),
    topButton,
    cameraButton('⌂', '판 전체 보기 (0)', resetView));
  const tip = h('div', { class: 'stage-tip', hidden: true });
  stage.append(renderer.domElement, cameraButtons, tip);
  renderer.domElement.setAttribute('role', 'img');
  renderer.domElement.setAttribute('aria-label', '3D 게임 보드. WASD로 이동, Q·E로 회전, R·F로 확대·축소, 0으로 판 전체 보기. 끌어서 돌리고, 휠로 확대하고, 오른쪽 끌기로 옮깁니다. 키보드로 칸을 고르려면 2D 보기를 사용하세요.');

  /** 지금 화질 설정과 화면 크기에 맞는 해상도로 그림판을 잡는다 */
  function applyResolution() {
    const { clientWidth: width, clientHeight: height } = stage;
    if (!width || !height) return;
    const wanted = QUALITY_RATIO[quality] ?? Math.max(1, autoRatio() - slowDrop);
    const side = renderer.capabilities.maxTextureSize / Math.max(width, height);
    pixelRatio = Math.min(wanted, side, Math.sqrt(MAX_PIXELS / (width * height)));
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
  }

  let lastSize = '';
  function resize() {
    const { clientWidth: width, clientHeight: height } = stage;
    const key = `${width}x${height}@${window.devicePixelRatio}`;
    if (!width || !height || key === lastSize) return;
    lastSize = key;
    applyResolution();
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    // 사용자가 잡은 시점은 화면 크기가 바뀌어도(사이드바 접기 등) 그대로 둔다
    if (!free) frameBoard();
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  window.addEventListener('resize', resize); // 모니터를 옮겨 화면 배율만 바뀐 때

  /** 3D 좌표를 stage 안의 픽셀 좌표로 */
  function screenOf(position) {
    const v = position.clone().project(camera);
    return { x: ((v.x + 1) / 2) * stage.clientWidth, y: ((1 - v.y) / 2) * stage.clientHeight };
  }

  // ───────── 말풍선 ─────────

  const speaking = new Map(); // 플레이어 번호 → { el, until }

  function silence(playerId) {
    speaking.get(playerId)?.el.remove();
    speaking.delete(playerId);
  }

  function followBubbles(now) {
    camera.updateMatrixWorld(); // 방금 옮긴 카메라 기준으로 재야 말풍선이 뒤처지지 않는다
    const placed = []; // 먼저 놓은 말풍선의 자리
    // 최근 것을 말 바로 위에 두고, 겹치는 이전 것은 위로 밀어 올린다
    for (const [playerId, bubble] of [...speaking].reverse()) {
      const item = pieces.get(playerId);
      if (now > bubble.until || !item?.root.visible) {
        silence(playerId);
        continue;
      }
      const head = item.root.position.clone();
      head.y += 1.05;
      const { x, y } = screenOf(head);
      // 말이 화면 밖이면 가장자리에 붙여 두지 않고 숨긴다
      const outside = x < 0 || x > stage.clientWidth || y < 0 || y > stage.clientHeight;
      bubble.el.style.visibility = outside ? 'hidden' : '';
      if (outside) continue;
      const { offsetWidth: width, offsetHeight: height } = bubble.el;
      const half = width / 2;
      // 화면 밖으로 나가지 않게
      const left = Math.min(stage.clientWidth - half - 4, Math.max(half + 4, x));
      let bottom = Math.max(height + 4, y);
      for (const other of [...placed].sort((a, b) => b.bottom - a.bottom)) {
        const overlaps = Math.abs(other.left - left) < (other.width + width) / 2
          && bottom > other.bottom - other.height && bottom - height < other.bottom;
        if (overlaps) bottom = other.bottom - other.height - 4;
      }
      bottom = Math.max(height + 4, bottom);
      placed.push({ left, bottom, width, height });
      bubble.el.style.left = `${left}px`;
      bubble.el.style.top = `${bottom}px`;
    }
  }

  // ───────── 고르기 ─────────

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  function tileAt(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(hitTargets.concat(cells.flatMap((c) => c.store ?? [])), true)[0];
    return hit?.object.userData.tileId ?? null;
  }

  let hovered = null;
  let pressed = null;
  let game = null;
  const activePointers = new Set();
  let lastEmptyTap = null; // 빈 곳을 두 번 두드리면 처음 시점으로

  /** 손가락은 굵어서 칸을 살짝 빗나가기 쉽다. 가까운 칸을 대신 고른다 */
  function nearestTile(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    let best = null;
    let bestDistance = 30; // 픽셀
    for (const cell of cells) {
      const spec = LAYOUT[cell.tile.id];
      const { x, y } = screenOf(new THREE.Vector3(spec.x, TOP, spec.z));
      const distance = Math.hypot(x - px, y - py);
      if (distance < bestDistance) {
        best = cell.tile.id;
        bestDistance = distance;
      }
    }
    return best;
  }

  function tipText(id) {
    const ahead = aheadSteps.has(id) ? ` · ${aheadSteps.get(id)}칸 앞` : '';
    return `${tileSummary(id)}${ahead}`;
  }

  function tileSummary(id) {
    const tile = tiles[id];
    const owner = game?.owner[id] ?? -1;
    if (owner >= 0) return `${tile.name} · ${game.players[owner].name} 소유`;
    if (isOwnable(tile)) return `${tile.name} · ${won(tile.price)}`;
    return tile.name;
  }

  renderer.domElement.addEventListener('pointerdown', (event) => {
    activePointers.add(event.pointerId);
    // 두 손가락 동작(확대·이동)은 칸을 누른 것으로 치지 않는다
    pressed = activePointers.size === 1
      ? { x: event.clientX, y: event.clientY, id: event.pointerId, at: performance.now() }
      : null;
  });
  const release = (event) => activePointers.delete(event.pointerId);
  renderer.domElement.addEventListener('pointercancel', (event) => {
    release(event);
    pressed = null;
  });
  renderer.domElement.addEventListener('pointerup', (event) => {
    release(event);
    const tap = pressed;
    pressed = null;
    const touch = event.pointerType !== 'mouse';
    // 끌어서 돌린 것, 오래 누른 것은 클릭으로 치지 않는다
    if (event.button !== 0 || !tap || tap.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > (touch ? 12 : 7)) return;
    if (touch && performance.now() - tap.at > 650) return;
    const id = tileAt(event) ?? (touch ? nearestTile(event) : null);
    if (id !== null) {
      lastEmptyTap = null;
      onTileClick(id);
      return;
    }
    const now = performance.now();
    if (lastEmptyTap && now - lastEmptyTap.at < 350 && Math.hypot(event.clientX - lastEmptyTap.x, event.clientY - lastEmptyTap.y) < 40) {
      lastEmptyTap = null;
      resetView();
    } else {
      lastEmptyTap = { x: event.clientX, y: event.clientY, at: now };
    }
  });
  renderer.domElement.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    hovered = event.buttons ? null : tileAt(event);
    renderer.domElement.classList.toggle('hovering', hovered !== null);
    tip.hidden = hovered === null;
    if (hovered === null) return;
    const rect = stage.getBoundingClientRect();
    tip.textContent = tipText(hovered);
    tip.style.left = `${event.clientX - rect.left}px`;
    tip.style.top = `${event.clientY - rect.top}px`;
  });
  renderer.domElement.addEventListener('pointerleave', () => {
    hovered = null;
    tip.hidden = true;
  });

  // ───────── 칸 갱신 ─────────

  let marks = {}; // 고를 수 있는 칸과 고른 칸

  /** 게임 상태를 칸 하나에 반영한다. grow가 false면 가게를 연출 없이 세운다 */
  function updateCell(cell, grow = true) {
    const { tile } = cell;
    const owner = game.owner[tile.id];
    const color = owner >= 0 ? game.players[owner].color : null;
    const level = game.level[tile.id];
    let label = '';
    if (color && tile.type === 'util') label = '설비';
    else if (color) label = `통행료 ${won(rentFor(game, tile.id))}`;
    else if (isOwnable(tile)) label = won(tile.price);
    else if (tile.type === 'tax') label = won(tile.amount);
    else if (tile.type === 'festival' && game.pool) label = `기금 ${won(game.pool)}`;
    const signature = `${label}|${color}|${level}`;
    if (signature !== cell.signature) {
      cell.signature = signature;
      drawTileFace(cell.canvas, tile, cell.spec, {
        label, owner: color, corner: tile.id % length === 0, landmark: isLandmarkTile(tile.id), tones: theme.face,
      });
      cell.texture.needsUpdate = true;
      cell.body.material.color.set(color ?? cell.accent);
      cell.ownerFrame.visible = Boolean(color);
      if (color) cell.ownerFrame.material.color.set(color);
      setStore(cell, level, color, grow);
    }
    cell.picked = marks.picked === tile.id;
    cell.pickFrame.visible = cell.picked || Boolean(marks.pickable?.has(tile.id));
    cell.pickFrame.material.color.set(cell.picked ? '#0b5cc2' : '#2f9bff');
    cell.pickFrame.scale.setScalar(cell.picked ? 1.04 : 1);
  }

  // ───────── 그리기 ─────────

  let lastDraw = 0;
  let moving = false; // 지난 프레임에 카메라가 움직였는지 (관성 포함)
  let slowFrames = 0;
  let lastTick = 0;

  /** 느린 기기에서는 해상도를 조금씩 낮춰 프레임을 지킨다 */
  function watchSpeed(now, busy) {
    const gap = now - lastTick;
    lastTick = now;
    if (!busy || gap > 250) return; // 멈췄다 다시 시작한 첫 프레임은 재지 않는다
    slowFrames = gap > 36 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
    // 직접 고른 화질은 건드리지 않는다
    if (slowFrames < 40 || quality !== 'auto' || pixelRatio <= 1) return;
    slowFrames = 0;
    slowDrop += 0.25;
    applyResolution();
  }

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    if (!stage.clientWidth) return; // 대기실 등으로 가려져 있으면 그리지 않는다
    const busy = tweens.size > 0 || interacting || moving || held.size > 0;
    // 가만히 있을 때는 프레임을 줄여 배터리와 열을 아낀다
    if (!busy && now - lastDraw < IDLE_FRAME_MS) return;
    const seconds = Math.min(0.05, (now - lastDraw) / 1000);
    lastDraw = now;
    watchSpeed(now, busy);
    if (tweens.size) for (const item of [...tweens]) item.step(now);
    for (const cell of cells) {
      const lift = hovered === cell.tile.id ? 0.1 : 0;
      const gap = lift - cell.group.position.y;
      if (Math.abs(gap) > 0.001) cell.group.position.y += gap * 0.25;
      else if (gap !== 0) cell.group.position.y = lift;
      if (cell.pickFrame.visible) {
        cell.pickFrame.material.opacity = cell.picked ? 1 : 0.35 + 0.35 * (0.5 + 0.5 * Math.sin(now / 220));
      }
      if (cell.store) {
        const age = Math.min(1, (now - cell.store.userData.born) / 450);
        const pop = 1 + Math.sin(age * Math.PI) * 0.22 - (1 - age) ** 2;
        cell.store.scale.setScalar(cell.store.userData.scale * Math.max(0.01, pop));
      }
    }
    if (!reducedMotion) {
      mascot.position.y = Math.abs(Math.sin(now / 620)) * 0.13;
      mascot.rotation.y = Math.sin(now / 1500) * 0.16;
    }
    arrow.visible = Boolean(turnPiece?.root.visible);
    if (arrow.visible) {
      arrow.position.copy(turnPiece.root.position);
      arrow.position.y += 1.72 + (reducedMotion ? 0 : Math.sin(now / 240) * 0.09);
      arrow.rotation.y = now / 600;
    }
    if (!reducedMotion) scenery.update(now / 1000);
    if (held.size) fly(seconds);
    moving = controls.update();
    followCamera();
    // 차례인 말은 테두리와 발밑 빛이 숨 쉬듯 커진다
    const beat = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(now / 230);
    for (const item of pieces.values()) {
      const active = item === turnPiece;
      item.glow.outer.uniforms.width.value = active ? 0.14 + beat * 0.07 : 0.125;
      item.glow.outer.uniforms.opacity.value = active ? 0.3 + beat * 0.3 : 0.24;
      item.glow.halo.scale.setScalar(active ? 1.12 + beat * 0.28 : 1);
    }
    placeBadges();
    if (speaking.size) followBubbles(now);
    renderer.render(scene, camera);
  });

  resize();

  return {
    showDice,
    showSteps,
    rollDice,

    setQuality(value) {
      quality = value in QUALITY_RATIO ? value : 'auto';
      slowDrop = 0;
      slowFrames = 0;
      applyResolution();
    },

    reset() {
      showSteps(null);
      for (const item of pieces.values()) scene.remove(item.root);
      pieces.clear();
      for (const id of [...speaking.keys()]) silence(id);
      turnPiece = null;
      shownDice = '';
    },

    render(next, { pickable, picked } = {}) {
      game = next;
      resize();
      marks = { pickable, picked };
      for (const cell of cells) updateCell(cell);
      for (const player of next.players) {
        const item = piece(player);
        item.root.visible = !player.bankrupt;
        item.tile = player.pos;
        item.tag.visible = false;
      }
      arrange();
      turnPiece = next.phase === 'gameover' ? null : pieces.get(next.turn);
      if (turnPiece) {
        turnPiece.tag.visible = true;
        arrow.material.color.set(turnPiece.color);
        arrow.material.emissive.set(turnPiece.color);
      }
    },

    async move(player, from, to, style) {
      showSteps(null);
      const item = piece(player);
      if (item.tile === null) place(player, from);
      item.root.visible = true;
      for (const other of pieces.values()) other.tag.visible = false;
      item.tag.visible = true;
      turnPiece = item;
      arrow.material.color.set(item.color);
      arrow.material.emissive.set(item.color);
      if (style === 'jump') {
        await hop(player, to, reducedMotion ? 0 : 3, 700);
      } else {
        const direction = style === 'back' ? -1 : 1;
        let at = from;
        while (at !== to) {
          at = (at + direction + boardSize) % boardSize;
          const passing = hop(player, at, reducedMotion ? 0 : 0.55, STEP_MS);
          arrange(); // 떠난 칸의 말들을 다시 정렬
          await passing;
        }
      }
      arrange();
    },

    speak(playerId, content, tone) {
      silence(playerId);
      if (!pieces.get(playerId)?.root.visible) return;
      const el = h('div', { class: `bubble ${tone}` }, content);
      stage.append(el);
      speaking.set(playerId, { el, until: performance.now() + (tone === 'sticker' ? 2800 : 4000) });
      followBubbles(performance.now());
    },

    /** 칸 위로 떠오르는 글자 */
    effect(tileId, text, tone) {
      const spec = LAYOUT[tileId];
      const { x, y } = screenOf(new THREE.Vector3(spec.x, 1, spec.z));
      const el = h('div', { class: `popup ${tone}` }, text);
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      stage.append(el);
      setTimeout(() => el.remove(), 1600);
    },

    place,

    /** 다른 크기의 보드로 바꾸거나 화면을 떠날 때 자원을 돌려준다 */
    destroy() {
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseKeys);
      document.removeEventListener('focusin', onFocus);
      controls.dispose();
      for (const item of [...tweens]) item.finish(false);
      for (const id of [...speaking.keys()]) silence(id);
      for (const el of stage.querySelectorAll('.popup')) el.remove();
      stage.classList.remove('camera-free');
      stage.parentElement?.classList.remove('camera-free');
      renderer.domElement.remove();
      cameraButtons.remove();
      tip.remove();
      for (const geometry of shapes.values()) geometry.dispose();
      for (const cell of cells) {
        cell.texture?.dispose();
        cell.body.material.dispose();
        cell.face.material.dispose();
        cell.ownerFrame.material.dispose();
        cell.pickFrame.material.dispose();
        cell.gold?.material.dispose();
      }
      scenery.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
