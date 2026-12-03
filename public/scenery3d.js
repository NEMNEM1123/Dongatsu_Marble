// 테마별 보드 밖 풍경과 보드 가운데 장식. 모델 파일 없이 기본 도형을 인스턴싱해 빼곡하게 세운다.
// 모든 좌표에서 y=0 은 풍경이 서는 땅바닥이다.
import * as THREE from 'three';

const REACH = 40; // 보드 중심에서 풍경을 채우는 거리
const TAU = Math.PI * 2;

// ───────── 도형 ─────────

/** 삼각 지붕: 폭 1, 높이 1, 길이 1, 밑면이 y=0, 용마루는 z축 방향 */
function roofGeometry() {
  const shape = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1)]);
  return new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
}

function makeGeometries() {
  return {
    box: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 12).translate(0, 0.5, 0),
    taper: new THREE.CylinderGeometry(0.34, 0.5, 1, 10).translate(0, 0.5, 0),
    cone: new THREE.ConeGeometry(0.5, 1, 8).translate(0, 0.5, 0),
    pyramid: new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0),
    roof: roofGeometry(),
    ball: new THREE.SphereGeometry(0.5, 10, 8), // 가운데가 원점
    rock: new THREE.IcosahedronGeometry(0.5, 0),
    dome: new THREE.SphereGeometry(0.5, 14, 6, 0, TAU, 0, Math.PI / 2),
    ring: new THREE.TorusGeometry(0.5, 0.07, 6, 24).rotateX(Math.PI / 2),
  };
}

// ───────── 보드를 가리지 않기 ─────────

/**
 * 시점을 눕히면 앞쪽 건물이 보드를 가린다. 카메라와 보드 사이에 있는 것은
 * 보드 가장자리에서 카메라로 가는 시선 아래로 눌러 낮춘다.
 */
function keepBoardVisible(material, edge) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.boardEdge = { value: edge };
    shader.vertexShader = `uniform float boardEdge;
${shader.vertexShader}`.replace('#include <project_vertex>', `
      vec4 world = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
      vec2 toward = normalize(cameraPosition.xz + vec2(1e-4));
      float extent = boardEdge * (abs(toward.x) + abs(toward.y));
      float front = dot(world.xz, toward) - extent;
      if (front > 0.0) {
        float aside = max(0.0, abs(dot(world.xz, vec2(-toward.y, toward.x))) - extent);
        float slope = max(0.0, cameraPosition.y) / max(1.0, length(cameraPosition.xz) - extent);
        float limit = 0.15 + front * slope + aside * 0.6;
        // 완전히 겹치면 면이 깜빡이므로 높낮이를 조금 남긴다
        if (world.y > limit) world.y = limit + (world.y - limit) * 0.03;
      }
      vec4 mvPosition = viewMatrix * world;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  return material;
}

// ───────── 모아 그리기 ─────────

/**
 * 도형을 하나씩 놓으면 (도형, 재질)마다 InstancedMesh 하나로 묶어 준다.
 * at()으로 묶음의 위치·방향을 정하면 안쪽 좌표는 그 기준이 된다.
 */
function createKit(geometries, materials, shadowRange) {
  const buckets = new Map();
  const stack = [new THREE.Matrix4()];
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const compose = (x, y, z, sx, sy, sz, rx, ry, rz) => new THREE.Matrix4().compose(
    position.set(x, y, z), rotation.setFromEuler(euler.set(rx, ry, rz)), scale.set(sx, sy, sz));

  function add(shape, color, x, y, z, sx, sy = sx, sz = sx, { ry = 0, rx = 0, rz = 0, mat = 'matte' } = {}) {
    const matrix = compose(x, y, z, sx, sy, sz, rx, ry, rz).premultiply(stack.at(-1));
    const e = matrix.elements;
    const near = mat === 'matte' && Math.max(Math.abs(e[12]), Math.abs(e[14])) < shadowRange;
    const key = `${shape}|${mat}|${near}`;
    if (!buckets.has(key)) buckets.set(key, { shape, mat, near, items: [] });
    buckets.get(key).items.push([matrix, color]);
  }

  return {
    add,
    at(x, y, z, ry, scaleBy, build) {
      stack.push(compose(x, y, z, scaleBy, scaleBy, scaleBy, 0, ry, 0).premultiply(stack.at(-1)));
      build();
      stack.pop();
    },
    build() {
      const group = new THREE.Group();
      const color = new THREE.Color();
      for (const { shape, mat, near, items } of buckets.values()) {
        const mesh = new THREE.InstancedMesh(geometries[shape], materials[mat], items.length);
        items.forEach(([matrix, tint], i) => {
          mesh.setMatrixAt(i, matrix);
          mesh.setColorAt(i, color.set(tint));
        });
        mesh.castShadow = near;
        mesh.receiveShadow = mat === 'matte';
        group.add(mesh);
      }
      buckets.clear();
      return group;
    },
  };
}

/** 같은 모양이 여럿 움직일 때. parts는 [도형, 색, x,y,z, sx,sy,sz, 재질], place는 i번째의 위치를 정한다 */
function createFleet(geometries, materials, count, parts, place) {
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const matrix = new THREE.Matrix4();
  const meshes = parts.map(([shape, tint, x, y, z, sx, sy, sz, mat = 'matte']) => {
    const mesh = new THREE.InstancedMesh(geometries[shape], materials[mat], count);
    mesh.frustumCulled = false; // 움직이므로 처음 자리의 경계로 잘라내지 않는다
    for (let i = 0; i < count; i++) mesh.setColorAt(i, color.set(Array.isArray(tint) ? tint[i % tint.length] : tint));
    group.add(mesh);
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz));
    return { mesh, local };
  });
  const update = (seconds) => {
    for (let i = 0; i < count; i++) {
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      place(dummy, i, seconds);
      dummy.updateMatrix();
      for (const { mesh, local } of meshes) mesh.setMatrixAt(i, matrix.multiplyMatrices(dummy.matrix, local));
    }
    for (const { mesh } of meshes) mesh.instanceMatrix.needsUpdate = true;
  };
  update(0);
  return { group, update };
}

// ───────── 난수와 배치 ─────────

/** 새로 열어도 같은 마을이 되도록 정해진 난수 */
function random(seed) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.between = (min, max) => min + next() * (max - min);
  next.pick = (list) => list[Math.floor(next() * list.length)];
  return next;
}

/** 보드 가장자리에서 떨어진 거리 */
const gapFrom = (x, z, edge) => Math.max(Math.abs(x), Math.abs(z)) - edge;
/** 보드를 가리지 않게, 가까울수록 낮게 */
const heightLimit = (gap) => Math.min(9, 0.8 + gap * 0.5);

/** 보드 둘레를 step 간격으로 흔들어 가며 훑는다 */
function scatter(rand, edge, step, visit, { from = 0.5, to = REACH } = {}) {
  for (let gx = -REACH; gx <= REACH; gx += step) {
    for (let gz = -REACH; gz <= REACH; gz += step) {
      const x = gx + rand.between(-0.35, 0.35) * step;
      const z = gz + rand.between(-0.35, 0.35) * step;
      const gap = gapFrom(x, z, edge);
      if (gap >= from && gap <= to) visit(x, z, gap);
    }
  }
}

// ───────── 여러 테마가 쓰는 물건 ─────────

function tree(k, x, z, size, leaf, trunk = '#7a5232') {
  k.add('cyl', trunk, x, 0, z, 0.16 * size, 0.55 * size, 0.16 * size);
  k.add('rock', leaf, x, 0.82 * size, z, 0.85 * size);
  k.add('rock', leaf, x + 0.2 * size, 1.12 * size, z + 0.06 * size, 0.52 * size, 0.52 * size, 0.52 * size, { ry: 1 });
}

function pine(k, x, z, size, leaf, cap) {
  k.add('cyl', '#6b4a2f', x, 0, z, 0.16 * size, 0.35 * size, 0.16 * size);
  for (let i = 0; i < 3; i++) {
    const width = (0.95 - i * 0.22) * size;
    k.add('cone', leaf, x, (0.25 + i * 0.36) * size, z, width, 0.62 * size, width);
    if (cap) k.add('cone', cap, x, (0.62 + i * 0.36) * size, z, width * 0.45, 0.27 * size, width * 0.45);
  }
}

function lamp(k, x, z, size, glow = '#ffe08a') {
  k.add('cyl', '#3f4750', x, 0, z, 0.09 * size, 1.15 * size, 0.09 * size);
  k.add('ball', glow, x, 1.22 * size, z, 0.24 * size, 0.24 * size, 0.24 * size, { mat: 'glow' });
}

function person(k, x, z, shirt, rand) {
  k.add('taper', shirt, x, 0, z, 0.22, 0.34, 0.22);
  k.add('ball', rand.pick(['#f2c9a0', '#d9a577', '#ffdcb8']), x, 0.44, z, 0.19);
}

function car(k, x, z, ry, color) {
  k.at(x, 0, z, ry, 1, () => {
    k.add('box', color, 0, 0.1, 0, 0.45, 0.2, 0.85);
    k.add('box', '#cfe8ff', 0, 0.3, -0.04, 0.4, 0.18, 0.42, { mat: 'gloss' });
    for (const [wx, wz] of [[-0.22, 0.26], [0.22, 0.26], [-0.22, -0.26], [0.22, -0.26]]) {
      k.add('box', '#22252b', wx, 0, wz, 0.09, 0.17, 0.18);
    }
  });
}

const CAR_COLORS = ['#e03131', '#1c7ed6', '#f8f9fa', '#fab005', '#343a40', '#2f9e44', '#9c36b5'];

// ───────── 돈가스 식탁 ─────────

function cutlet(k, rand) {
  k.add('cyl', '#fdfbf5', 0, 0, 0, 2.1, 0.12, 2.1, { mat: 'gloss' });
  k.add('ring', '#d9480f', 0, 0.13, 0, 1.75, 1, 1.75);
  for (let i = 0; i < 4; i++) {
    k.add('box', rand.pick(['#c9791f', '#d98c2b', '#b86a18']), -0.45 + i * 0.27, 0.12, 0.05, 0.22, 0.24, 1.05, { ry: 0.12 });
  }
  for (let i = 0; i < 9; i++) {
    k.add('rock', rand.pick(['#a9d65c', '#d3eb9a', '#7fbf3f']), rand.between(0.3, 0.7), 0.24, rand.between(-0.6, 0.3), 0.3);
  }
  k.add('ball', '#e8432e', 0.55, 0.28, 0.5, 0.28);
  k.add('cyl', '#7a3b12', -0.55, 0.12, -0.5, 0.45, 0.14, 0.45, { mat: 'gloss' });
}

function classic(k, { rand, edge }) {
  scatter(rand, edge, 2.05, (x, z, gap) => {
    const ry = rand() * TAU;
    const kind = Math.floor(rand() * 9);
    const tall = Math.min(1.5, heightLimit(gap) * 0.7);
    k.at(x, 0, z, ry, rand.between(0.85, 1.1), () => {
      if (kind <= 1) cutlet(k, rand);
      else if (kind === 2) { // 밥그릇
        k.add('taper', '#3b5b92', 0, 0, 0, 1.3, 0.6, 1.3, { rx: Math.PI, mat: 'gloss' });
        k.add('cyl', '#3b5b92', 0, 0, 0, 1.3, 0.55, 1.3, { mat: 'gloss' });
        k.add('dome', '#fffdf2', 0, 0.55, 0, 1.15, 0.7, 1.15);
        k.add('box', '#8a4f22', 0.9, 0, 0, 0.08, 0.07, 1.8);
        k.add('box', '#8a4f22', 1.05, 0, 0, 0.08, 0.07, 1.8);
      } else if (kind === 3) { // 국그릇
        k.add('cyl', '#2b2b2f', 0, 0, 0, 1.15, 0.55, 1.15, { mat: 'gloss' });
        k.add('cyl', '#d89a43', 0, 0.56, 0, 1.02, 0.01, 1.02, { mat: 'gloss' });
        for (let i = 0; i < 5; i++) k.add('box', rand.pick(['#4c9a2a', '#fff5df']), rand.between(-0.3, 0.3), 0.57, rand.between(-0.3, 0.3), 0.13, 0.08, 0.13, { ry: rand() });
      } else if (kind === 4) { // 소스병들
        for (const [i, color] of ['#6b2f0f', '#e03131', '#f2b705'].entries()) {
          k.add('cyl', color, (i - 1) * 0.65, 0, 0, 0.52, tall, 0.52, { mat: 'gloss' });
          k.add('taper', '#fdfbf5', (i - 1) * 0.65, tall, 0, 0.4, 0.25, 0.4);
          k.add('cyl', '#fff7e6', (i - 1) * 0.65, tall * 0.3, 0, 0.54, tall * 0.35, 0.54);
        }
      } else if (kind === 5) { // 컵
        k.add('cyl', rand.pick(['#e8590c', '#1c7ed6', '#2f9e44']), 0, 0, 0, 0.9, tall * 0.85, 0.9, { mat: 'gloss' });
        k.add('cyl', '#9fd8ff', 0, tall * 0.86, 0, 0.74, 0.01, 0.74, { mat: 'gloss' });
        k.add('ring', '#fdfbf5', 0.5, tall * 0.45, 0, 0.55, 2, 0.55, { rx: Math.PI / 2 });
      } else if (kind === 6) { // 포크와 숟가락, 냅킨
        k.add('box', rand.pick(['#e5484d', '#3f7fd0', '#7bc04f']), 0, 0, 0, 1.6, 0.05, 2);
        k.add('box', '#d5dbe2', -0.3, 0.05, 0.2, 0.14, 0.08, 1.35, { mat: 'gloss' });
        for (let i = -1; i <= 1; i++) k.add('box', '#d5dbe2', -0.3 + i * 0.12, 0.05, -0.68, 0.06, 0.07, 0.5, { mat: 'gloss' });
        k.add('box', '#d5dbe2', 0.3, 0.05, 0.25, 0.14, 0.08, 1.25, { mat: 'gloss' });
        k.add('ball', '#d5dbe2', 0.3, 0.1, -0.55, 0.45, 0.14, 0.62, { mat: 'gloss' });
      } else if (kind === 7) { // 채소 바구니
        k.add('taper', '#b07a3c', 0, 0, 0, 1.7, 0.5, 1.7, { rx: Math.PI });
        k.add('cyl', '#b07a3c', 0, 0, 0, 1.6, 0.4, 1.6);
        for (let i = 0; i < 12; i++) {
          k.add('ball', rand.pick(['#e8432e', '#8cc63f', '#fab005', '#9c36b5']), rand.between(-0.5, 0.5), rand.between(0.4, 0.75), rand.between(-0.5, 0.5), 0.42);
        }
      } else { // 빵가루 포대와 달걀
        k.add('taper', '#e8d3a8', -0.35, 0, 0, 1.1, tall, 1.1);
        k.add('rock', '#f2c14e', -0.35, tall, 0, 0.55);
        for (let i = 0; i < 5; i++) k.add('ball', '#fbeede', rand.between(0.35, 0.95), 0.17, rand.between(-0.6, 0.6), 0.32, 0.4, 0.32);
      }
    });
  }, { from: 1.3 });
  // 사이사이를 채우는 부스러기와 방울토마토
  scatter(rand, edge, 0.75, (x, z) => {
    if (rand() < 0.6) k.add('rock', rand.pick(['#f2c14e', '#e0a030', '#8cc63f', '#e8432e']), x, 0.06, z, rand.between(0.07, 0.2));
  });
}

// ───────── 도시 ─────────

const WALLS = ['#dfe7ee', '#c9d3dd', '#e8d8c3', '#c97b5a', '#8fa6bf', '#f1ece2', '#6d7f96', '#b8c9a9', '#d9a9a0', '#4f6d8f'];
const GLASS = ['#7fc6ee', '#4d94c9', '#ffe29a', '#a8e0e8', '#35597d'];

function building(k, rand, w, d, limit) {
  const height = Math.max(0.8, rand.between(0.45, 1) * limit);
  const wall = rand.pick(WALLS);
  const glass = rand.pick(GLASS);
  k.add('box', wall, 0, 0, 0, w, height, d);
  k.add('box', '#5b6470', 0, 0, 0, w + 0.05, 0.12, d + 0.05);
  // 층마다 두르는 창문 띠와 세로 기둥
  for (let y = 0.45; y < height - 0.25; y += 0.46) k.add('box', glass, 0, y, 0, w + 0.025, 0.24, d + 0.025, { mat: 'gloss' });
  const columns = rand() < 0.5 ? [-0.5, -0.17, 0.17, 0.5] : [-0.5, 0, 0.5];
  for (const c of columns) {
    k.add('box', wall, c * (w - 0.06), 0, 0, 0.07, height, d + 0.05);
    k.add('box', wall, 0, 0, c * (d - 0.06), w + 0.05, height, 0.07);
  }
  k.add('box', '#7c8794', 0, height, 0, w + 0.08, 0.1, d + 0.08);
  const roof = Math.floor(rand() * 5);
  if (roof === 0) { // 물탱크
    k.add('cyl', '#a66b3f', w * 0.15, height + 0.3, 0, w * 0.4, 0.4, w * 0.4);
    k.add('cone', '#6f4527', w * 0.15, height + 0.7, 0, w * 0.44, 0.2, w * 0.44);
    k.add('box', '#444', w * 0.15, height + 0.1, 0, w * 0.2, 0.2, w * 0.2);
  } else if (roof === 1) { // 안테나
    k.add('cyl', '#aab2bd', 0, height, 0, 0.06, 1, 0.06);
    k.add('ball', '#ff4d4d', 0, height + 1.05, 0, 0.13, 0.13, 0.13, { mat: 'glow' });
  } else if (roof === 2) { // 층을 하나 더
    k.add('box', wall, 0, height + 0.1, 0, w * 0.6, 0.55, d * 0.6);
    k.add('box', glass, 0, height + 0.25, 0, w * 0.62, 0.22, d * 0.62, { mat: 'gloss' });
  } else if (roof === 3) { // 옥상 정원
    for (let i = 0; i < 3; i++) k.add('rock', '#4f9d45', rand.between(-0.3, 0.3) * w, height + 0.22, rand.between(-0.3, 0.3) * d, 0.3);
  } else { // 실외기
    for (let i = 0; i < 3; i++) k.add('box', '#d5dbe2', rand.between(-0.3, 0.3) * w, height + 0.1, rand.between(-0.3, 0.3) * d, 0.28, 0.18, 0.28);
  }
  // 간판
  if (rand() < 0.45) {
    k.add('box', rand.pick(['#ff6b6b', '#ffd43b', '#51cf66', '#4dabf7', '#f783ac']), 0, 0.42, d / 2 + 0.06, w * 0.8, 0.22, 0.08, { mat: 'glow' });
  }
}

/** 도로가 지나는 좌표. 보드를 감싸는 순환 도로에서 5칸 간격으로 퍼진다 */
function roadLines(edge) {
  const ring = edge + 1;
  const inner = Math.max(1, Math.round((ring * 2) / 5));
  const lines = Array.from({ length: inner + 1 }, (_, i) => -ring + (i * ring * 2) / inner);
  for (let c = ring + 5; c <= REACH; c += 5) lines.push(c, -c);
  return { ring, lines: lines.sort((a, b) => a - b) };
}

function city(k, { rand, edge, fleet }) {
  const { ring, lines } = roadLines(edge);
  const end = lines.at(-1);
  const road = '#4a505a';
  for (const c of lines) {
    const outer = Math.abs(c) >= ring - 0.01;
    // 보드를 가로지르는 길은 순환 도로에서 끊는다
    const spans = outer ? [[-end, end]] : [[-end, -ring], [ring, end]];
    for (const [from, to] of spans) {
      const mid = (from + to) / 2;
      const length = to - from;
      k.add('box', road, c, 0, mid, 1.3, 0.025, length);
      k.add('box', road, mid, 0, c, length, 0.026, 1.3);
      for (let t = from + 0.6; t < to; t += 1.3) {
        k.add('box', '#ffe066', c, 0.027, t, 0.06, 0.004, 0.55);
        k.add('box', '#ffe066', t, 0.028, c, 0.55, 0.004, 0.06);
      }
    }
  }

  // 남산타워처럼 높은 탑이 설 구획
  let tower = null;
  const blocks = [];
  for (let i = 0; i < lines.length - 1; i++) {
    for (let j = 0; j < lines.length - 1; j++) {
      const x = (lines[i] + lines[i + 1]) / 2;
      const z = (lines[j] + lines[j + 1]) / 2;
      if (gapFrom(x, z, ring) <= 0) continue;
      const block = { x, z, w: lines[i + 1] - lines[i] - 1.3, d: lines[j + 1] - lines[j] - 1.3 };
      blocks.push(block);
      const score = Math.abs(x - (ring + 7)) + Math.abs(z + ring + 7);
      if (!tower || score < tower.score) tower = { block, score };
    }
  }

  for (const block of blocks) {
    const { x, z, w, d } = block;
    const gap = gapFrom(x, z, edge);
    k.add('box', '#c9ced6', x, 0, z, w + 0.3, 0.07, d + 0.3);
    // 길가의 가로수·가로등·사람
    for (const side of [-1, 1]) {
      for (let t = -w / 2 + 0.3; t <= w / 2; t += 1.1) {
        if (rand() < 0.6) tree(k, x + t, z + side * (d / 2 + 0.03), 0.45, rand.pick(['#4f9d45', '#6ab04c']));
        else person(k, x + t, z + side * (d / 2 + 0.05), rand.pick(CAR_COLORS), rand);
      }
      lamp(k, x + side * (w / 2 + 0.04), z + side * (d / 2 + 0.04), 0.75);
    }
    k.at(x, 0.07, z, 0, 1, () => {
      if (block === tower.block) {
        k.add('cone', '#6f9f58', 0, 0, 0, w, 1.4, d);
        k.add('cyl', '#e9ecef', 0, 1, 0, 0.45, 6, 0.45);
        k.add('cyl', '#4dabf7', 0, 5.6, 0, 1.3, 0.8, 1.3, { mat: 'gloss' });
        k.add('cyl', '#e9ecef', 0, 6.4, 0, 1, 0.35, 1);
        k.add('cyl', '#e03131', 0, 6.7, 0, 0.14, 2, 0.14);
        return;
      }
      const roll = rand();
      if (roll < 0.1) { // 공원과 분수
        k.add('box', '#7cbf5a', 0, 0, 0, w - 0.2, 0.04, d - 0.2);
        k.add('cyl', '#dee2e6', 0, 0, 0, 1.1, 0.2, 1.1);
        k.add('cyl', '#74c0fc', 0, 0.2, 0, 0.9, 0.03, 0.9, { mat: 'gloss' });
        k.add('cone', '#a5d8ff', 0, 0.2, 0, 0.3, 0.7, 0.3, { mat: 'gloss' });
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * TAU;
          tree(k, Math.cos(a) * w * 0.38, Math.sin(a) * d * 0.38, rand.between(0.6, 0.9), rand.pick(['#4f9d45', '#6ab04c', '#8fce6a']));
        }
        return;
      }
      if (roll < 0.16) { // 주차장
        k.add('box', '#6c737d', 0, 0, 0, w - 0.2, 0.03, d - 0.2);
        for (let px = -w / 2 + 0.55; px < w / 2 - 0.3; px += 0.65) {
          for (const pz of [-d / 4, d / 4]) if (rand() < 0.75) car(k, px, pz, 0, rand.pick(CAR_COLORS));
        }
        return;
      }
      // 구획을 쪼개 건물을 빽빽이 세운다
      const nx = Math.max(1, Math.round(w / 1.5));
      const nz = Math.max(1, Math.round(d / 1.5));
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < nz; j++) {
          k.at(-w / 2 + ((i + 0.5) * w) / nx, 0, -d / 2 + ((j + 0.5) * d) / nz, 0, 1, () => {
            building(k, rand, (w / nx) * 0.82, (d / nz) * 0.82, heightLimit(gap) * (rand() < 0.1 ? 1.3 : 1));
          });
        }
      }
    });
  }

  // 달리는 차
  const lanes = lines.filter((c) => Math.abs(c) >= ring - 0.01 && Math.abs(c) < ring + 16);
  const drivers = Array.from({ length: 70 }, (_, i) => ({
    lane: rand.pick(lanes), alongX: i % 2 === 0, way: rand() < 0.5 ? 1 : -1, start: rand() * end * 2, speed: rand.between(1.2, 2.6),
  }));
  fleet(drivers.length, [
    ['box', CAR_COLORS, 0, 0.12, 0, 0.42, 0.2, 0.82],
    ['box', '#cfe8ff', 0, 0.32, -0.04, 0.36, 0.17, 0.4, 'gloss'],
    ['box', '#22252b', 0, 0.04, 0.24, 0.47, 0.14, 0.16],
    ['box', '#22252b', 0, 0.04, -0.24, 0.47, 0.14, 0.16],
  ], (dummy, i, t) => {
    const { lane, alongX, way, start, speed } = drivers[i];
    const p = (((start + t * speed) % (end * 2)) - end) * way;
    const side = lane + 0.31 * way * (alongX ? 1 : -1);
    dummy.position.set(alongX ? p : side, 0, alongX ? side : p);
    dummy.rotation.y = alongX ? way * Math.PI / 2 : way > 0 ? 0 : Math.PI;
  });
}

// ───────── 바닷가 ─────────

function palm(k, x, z, size, rand) {
  const lean = rand() * TAU;
  let [px, pz] = [x, z];
  for (let i = 0; i < 5; i++) {
    k.add('taper', i % 2 ? '#9c6b3c' : '#8a5c31', px, i * 0.3 * size, pz, 0.2 * size, 0.33 * size, 0.2 * size);
    px += Math.cos(lean) * 0.035 * i * size;
    pz += Math.sin(lean) * 0.035 * i * size;
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + lean;
    k.add('ball', i % 2 ? '#3f9b4a' : '#56b35a', px + Math.cos(a) * 0.45 * size, 1.52 * size, pz - Math.sin(a) * 0.45 * size,
      1 * size, 0.1 * size, 0.28 * size, { ry: a, rz: -0.25 });
  }
  k.add('ball', '#6b4424', px, 1.45 * size, pz, 0.26 * size);
}

function beach(k, { rand, edge, fleet }) {
  const shore = edge + 11;
  k.add('box', '#f3d99b', 0, 0, 0, shore * 2, 0.06, shore * 2);
  k.add('box', '#fff6d8', 0, 0, 0, shore * 2 + 0.7, 0.04, shore * 2 + 0.7);
  k.add('box', '#d8f6ff', 0, 0, 0, shore * 2 + 1.6, 0.025, shore * 2 + 1.6);
  // 보드를 두르는 산책로
  for (const s of [-1, 1]) {
    for (let t = -edge - 0.9; t <= edge + 0.9; t += 0.34) {
      k.add('box', '#b98552', t, 0.06, s * (edge + 0.75), 0.3, 0.05, 0.9);
      k.add('box', '#b98552', s * (edge + 0.75), 0.06, t, 0.9, 0.05, 0.3);
    }
  }

  scatter(rand, edge, 1.55, (x, z, gap) => {
    const roll = rand();
    k.at(x, 0.06, z, rand() * TAU, 1, () => {
      if (roll < 0.3) {
        palm(k, 0, 0, rand.between(0.8, Math.min(1.7, 0.7 + gap * 0.2)), rand);
      } else if (roll < 0.5) { // 파라솔과 비치 타월
        const color = rand.pick(['#ff6b6b', '#4dabf7', '#ffd43b', '#f783ac', '#63e6be']);
        k.add('cyl', '#f8f9fa', 0, 0, 0, 0.07, 1, 0.07);
        k.add('cone', color, 0, 0.85, 0, 1.5, 0.4, 1.5);
        k.add('cone', '#ffffff', 0, 1.03, 0, 0.83, 0.23, 0.83);
        k.add('box', rand.pick(CAR_COLORS), 0.55, 0, 0.4, 0.5, 0.04, 1);
        person(k, -0.45, 0.45, color, rand);
        k.add('ball', '#ff8787', -0.6, 0.15, -0.35, 0.3);
      } else if (roll < 0.62 && gap > 3) { // 방갈로
        const wall = rand.pick(['#ffffff', '#ffe3e3', '#d0ebff', '#fff3bf']);
        k.add('box', wall, 0, 0, 0, 1.4, 0.8, 1.2);
        k.add('roof', rand.pick(['#e8590c', '#c92a2a', '#1971c2', '#a67c3d']), 0, 0.8, 0, 1.75, 0.7, 1.5);
        k.add('box', '#8a5c31', 0, 0, 0.61, 0.32, 0.5, 0.05);
        for (const wx of [-0.45, 0.45]) k.add('box', '#74c0fc', wx, 0.32, 0.61, 0.28, 0.26, 0.04, { mat: 'gloss' });
      } else if (roll < 0.7) { // 모래성
        k.add('box', '#e5c47a', 0, 0, 0, 0.8, 0.3, 0.8);
        for (const [cx, cz] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4], [0, 0]]) {
          const h = cx || cz ? 0.45 : 0.7;
          k.add('cyl', '#e5c47a', cx, 0, cz, 0.26, h, 0.26);
          k.add('cone', '#d4ad5c', cx, h, cz, 0.32, 0.24, 0.32);
        }
      } else {
        for (let i = 0; i < 5; i++) {
          k.add(rand() < 0.5 ? 'rock' : 'cone', rand.pick(['#ffb3a7', '#ffffff', '#c9a27e', '#9aa4ad', '#ffa94d']),
            rand.between(-0.8, 0.8), 0.05, rand.between(-0.8, 0.8), rand.between(0.1, 0.35), 0.15, rand.between(0.1, 0.3));
        }
      }
    });
  }, { from: 1.8, to: 10 });

  // 모래밭의 조개·돌·풀과 사람들
  scatter(rand, edge, 0.8, (x, z) => {
    const roll = rand();
    if (roll < 0.3) k.add('rock', rand.pick(['#ffb3a7', '#ffffff', '#c9a27e', '#9aa4ad']), x, 0.08, z, rand.between(0.08, 0.18));
    else if (roll < 0.42) for (let i = 0; i < 3; i++) k.add('cone', '#6ab04c', x + i * 0.09, 0.06, z + (i % 2) * 0.09, 0.1, rand.between(0.2, 0.4), 0.1);
    else if (roll < 0.47) person(k, x, z, rand.pick(CAR_COLORS), rand);
  }, { from: 1.4, to: 10.6 });

  // 바다: 파도, 작은 섬, 부표
  scatter(rand, edge, 1.9, (x, z) => {
    if (rand() < 0.55) k.add('box', '#9be3f5', x, 0.01, z, rand.between(0.4, 1.2), 0.015, 0.07, { mat: 'glow' });
  }, { from: 12.3 });
  scatter(rand, edge, 8, (x, z) => {
    if (rand() < 0.55) {
      k.add('dome', '#f3d99b', x, 0, z, rand.between(2.2, 4), 0.8, rand.between(2.2, 4));
      palm(k, x, z, rand.between(1, 1.6), rand);
      palm(k, x + 0.6, z - 0.4, 0.9, rand);
      k.add('rock', '#8d969e', x - 0.9, 0.2, z + 0.5, 0.8);
    } else {
      k.add('cyl', '#ff5a36', x, 0, z, 0.35, 0.5, 0.35);
      k.add('cone', '#ffffff', x, 0.5, z, 0.35, 0.3, 0.35);
    }
  }, { from: 15 });
  // 등대
  const l = shore - 1.8;
  k.add('rock', '#8d969e', -l, 0.2, -l, 3, 1, 3);
  for (let i = 0; i < 6; i++) k.add('cyl', i % 2 ? '#e03131' : '#f8f9fa', -l, 0.4 + i * 0.8, -l, 1.4 - i * 0.1, 0.8, 1.4 - i * 0.1);
  k.add('cyl', '#ffe066', -l, 5.2, -l, 0.8, 0.6, 0.8, { mat: 'glow' });
  k.add('cone', '#c92a2a', -l, 5.8, -l, 1.1, 0.7, 1.1);

  const boats = Array.from({ length: 22 }, (_, i) => ({
    radius: shore + 2.5 + (i % 6) * 2.4, angle: rand() * TAU, speed: rand.between(0.015, 0.05) * (i % 2 ? 1 : -1),
  }));
  fleet(boats.length, [
    ['box', ['#c92a2a', '#1864ab', '#f8f9fa', '#e8590c'], 0, 0.05, 0, 0.6, 0.32, 1.5],
    ['cyl', '#6b4424', 0, 0.35, 0, 0.07, 1.5, 0.07],
    ['pyramid', ['#ffffff', '#fff3bf', '#ffe3e3'], 0, 0.6, -0.25, 0.08, 1.2, 0.8],
  ], (dummy, i, t) => {
    const { radius, angle, speed } = boats[i];
    const a = angle + t * speed;
    // 네모난 섬을 따라 네모나게 돈다
    const fit = radius / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
    dummy.position.set(Math.cos(a) * fit, Math.sin(t * 1.4 + i) * 0.05, Math.sin(a) * fit);
    dummy.rotation.y = -a + (speed > 0 ? 0 : Math.PI);
  });
}

// ───────── 눈 마을 ─────────

/** 하늘에서 천천히 흩날리는 것들 */
function falling(fleet, rand, count, parts, speed) {
  const flakes = Array.from({ length: count }, () => ({
    x: rand.between(-24, 24), z: rand.between(-24, 24), y: rand() * 10, v: rand.between(0.6, 1.4) * speed, p: rand() * TAU,
  }));
  fleet(count, parts, (dummy, i, t) => {
    const { x, z, y, v, p } = flakes[i];
    dummy.position.set(x + Math.sin(t * 0.7 + p) * 0.6, (((y - t * v) % 10) + 10) % 10, z + Math.cos(t * 0.5 + p) * 0.4);
    dummy.rotation.set(t * v + p, p, t * 0.8);
  });
}

function snow(k, { rand, edge, fleet }) {
  scatter(rand, edge, 1.55, (x, z, gap) => {
    const roll = rand();
    const size = Math.min(1.8, heightLimit(gap) * 0.75) * rand.between(0.7, 1);
    k.at(x, 0, z, rand.pick([0, 1, 2, 3]) * Math.PI / 2, 1, () => {
      if (roll < 0.46) {
        pine(k, 0, 0, size, rand.pick(['#2f6b4f', '#3b7d5c', '#285a45']), '#ffffff');
        if (rand() < 0.5) pine(k, 0.55, 0.4, size * 0.65, '#3b7d5c', '#ffffff');
      } else if (roll < 0.68 && gap > 1.2) { // 눈 덮인 집
        const wall = rand.pick(['#c0563f', '#d9a066', '#5c7ea8', '#8f6a4a', '#e6d3b1']);
        const h = Math.min(1.5, heightLimit(gap) * 0.65);
        k.add('box', wall, 0, 0, 0, 1.2, h, 1.1);
        k.add('roof', '#7a4a38', 0, h, 0, 1.5, 0.75, 1.3);
        k.add('roof', '#ffffff', 0, h + 0.14, 0, 1.38, 0.72, 1.34);
        k.add('box', '#8a3b2a', 0.32, h + 0.2, -0.2, 0.2, 0.65, 0.2);
        k.add('ball', '#ffffff', 0.32, h + 0.9, -0.2, 0.26, 0.14, 0.26);
        k.add('box', '#5a3418', 0, 0, 0.56, 0.3, 0.5, 0.05);
        for (const wx of [-0.38, 0.38]) k.add('box', '#ffd866', wx, h * 0.42, 0.56, 0.26, 0.26, 0.04, { mat: 'glow' });
        for (const s of [-1, 1]) k.add('box', '#ffd866', s * 0.61, h * 0.42, 0, 0.04, 0.26, 0.3, { mat: 'glow' });
      } else if (roll < 0.75) { // 눈사람
        k.add('ball', '#ffffff', 0, 0.3, 0, 0.65);
        k.add('ball', '#ffffff', 0, 0.76, 0, 0.45);
        k.add('cone', '#ff7a1a', 0, 0.78, 0.2, 0.09, 0.28, 0.09, { rx: Math.PI / 2 });
        k.add('cyl', '#2b2b2f', 0, 0.94, 0, 0.32, 0.28, 0.32);
        k.add('cyl', rand.pick(['#e03131', '#2f9e44', '#1c7ed6']), 0, 0.52, 0, 0.42, 0.1, 0.42);
        for (const s of [-1, 1]) k.add('box', '#2b2b2f', s * 0.08, 0.84, 0.2, 0.05, 0.05, 0.04);
      } else if (roll < 0.81) { // 울타리와 가로등
        for (let i = -3; i <= 3; i++) {
          k.add('box', '#8a5c31', i * 0.24, 0, 0, 0.09, 0.4, 0.09);
          k.add('ball', '#ffffff', i * 0.24, 0.42, 0, 0.13);
        }
        k.add('box', '#8a5c31', 0, 0.22, 0, 1.6, 0.07, 0.05);
        lamp(k, 0.9, 0.3, 1);
      } else if (roll < 0.85) { // 얼음 연못
        k.add('cyl', '#a9dcf5', 0, 0, 0, 1.7, 0.04, 1.4, { mat: 'gloss' });
        person(k, 0.2, 0.1, '#e03131', rand);
        person(k, -0.35, -0.2, '#1c7ed6', rand);
      } else if (roll < 0.89) { // 선물 상자
        for (let i = 0; i < 4; i++) {
          const [gx, gz, s] = [rand.between(-0.5, 0.5), rand.between(-0.5, 0.5), rand.between(0.25, 0.45)];
          k.add('box', rand.pick(['#e03131', '#2f9e44', '#1c7ed6', '#f783ac']), gx, 0, gz, s, s, s);
          k.add('box', '#ffd43b', gx, 0, gz, s * 0.18, s + 0.02, s + 0.02);
        }
      } else {
        k.add('dome', '#ffffff', 0, 0, 0, rand.between(0.7, 1.5), rand.between(0.3, 0.7), rand.between(0.7, 1.5));
      }
    });
  });
  // 큰 트리
  const c = edge + 4;
  k.add('cyl', '#ffffff', c, 0, -c, 3.2, 0.12, 3.2);
  for (let i = 0; i < 5; i++) {
    const w = 3 - i * 0.5;
    k.add('cone', '#1f6b45', c, 0.5 + i * 0.75, -c, w, 1.3, w);
    for (let j = 0; j < 9; j++) {
      const a = (j / 9) * TAU + i;
      k.add('ball', rand.pick(['#ff4d4d', '#ffd43b', '#4dabf7', '#f783ac']),
        c + Math.cos(a) * w * 0.42, 0.7 + i * 0.75, -c + Math.sin(a) * w * 0.42, 0.18, 0.18, 0.18, { mat: 'glow' });
    }
  }
  k.add('rock', '#ffd43b', c, 5.1, -c, 0.7, 0.7, 0.7, { mat: 'glow' });
  // 먼 산
  scatter(rand, edge, 6, (x, z) => {
    const w = rand.between(5, 9);
    const h = rand.between(3, 7);
    k.add('cone', '#8ea3bd', x, 0, z, w, h, w);
    k.add('cone', '#ffffff', x, h * 0.62, z, w * 0.4, h * 0.4, w * 0.4);
  }, { from: 22 });
  falling(fleet, rand, 650, [['rock', '#ffffff', 0, 0, 0, 0.09, 0.09, 0.09, 'glow']], 0.9);
}

// ───────── 한옥 마을 ─────────

function hanok(k, rand, w) {
  const d = w * 0.6;
  k.add('box', '#b9b2a4', 0, 0, 0, w + 0.25, 0.18, d + 0.25);
  k.add('box', '#f4ecd8', 0, 0.18, 0, w * 0.88, 0.7, d * 0.82);
  for (let i = 0; i <= 4; i++) {
    for (const s of [-1, 1]) k.add('box', '#7a4f2c', -w * 0.44 + (i * w * 0.88) / 4, 0.18, s * d * 0.42, 0.09, 0.72, 0.09);
  }
  for (const s of [-1, 1]) {
    k.add('box', '#7a4f2c', 0, 0.78, s * d * 0.42, w * 0.9, 0.09, 0.08);
    k.add('box', '#d8b98a', -w * 0.2, 0.25, s * d * 0.42, w * 0.18, 0.5, 0.04);
    k.add('box', '#d8b98a', w * 0.2, 0.25, s * d * 0.42, w * 0.18, 0.5, 0.04);
  }
  // 기와지붕: 용마루는 x축, 처마 끝은 살짝 들린다
  const tile = rand.pick(['#3d4652', '#47515d', '#353c46']);
  k.add('roof', tile, 0, 0.88, 0, d + 0.45, 0.55, w + 0.15, { ry: Math.PI / 2 });
  k.add('box', '#252a31', 0, 1.38, 0, w + 0.2, 0.12, 0.14);
  for (const s of [-1, 1]) {
    k.add('box', '#252a31', s * (w / 2 + 0.1), 1.4, 0, 0.14, 0.24, 0.16);
    k.add('box', tile, s * (w / 2 + 0.1), 0.9, 0, 0.18, 0.08, d + 0.5);
    for (let t = -w / 2 + 0.12; t < w / 2; t += 0.22) {
      k.add('box', '#2b313a', t, 1.14, s * d * 0.31, 0.06, 0.05, d * 0.74, { rx: s * Math.atan(0.55 / ((d + 0.45) / 2)) });
    }
  }
}

function hanokVillage(k, { rand, edge, fleet }) {
  // 돌길
  scatter(rand, edge, 0.62, (x, z) => {
    k.add('cyl', rand.pick(['#cfc6b4', '#bdb4a2', '#d9d1c0']), x, 0, z, rand.between(0.4, 0.55), 0.04, rand.between(0.4, 0.55));
  }, { from: 0.4, to: 1.7 });

  scatter(rand, edge, 2.05, (x, z, gap) => {
    const roll = rand();
    k.at(x, 0, z, rand.pick([0, 1, 2, 3]) * Math.PI / 2, 1, () => {
      if (roll < 0.4) {
        hanok(k, rand, rand.between(1.6, 2.1));
      } else if (roll < 0.54) { // 단풍과 은행나무
        const leaf = rand.pick(['#e8590c', '#d9480f', '#f59f00', '#fcc419', '#c92a2a']);
        const size = Math.min(1.5, 0.7 + gap * 0.15);
        tree(k, -0.4, -0.3, size, leaf);
        tree(k, 0.55, 0.4, size * 0.75, leaf);
        for (let i = 0; i < 10; i++) k.add('box', leaf, rand.between(-1, 1), 0.01, rand.between(-1, 1), 0.1, 0.02, 0.13, { ry: rand() * TAU });
      } else if (roll < 0.64) { // 소나무
        const size = Math.min(1.5, 0.8 + gap * 0.12);
        k.add('cyl', '#6e4a30', 0, 0, 0, 0.22 * size, 1.1 * size, 0.22 * size, { rz: 0.14 });
        for (const [px, py, pw] of [[-0.5, 0.85, 0.9], [0.25, 1.05, 1], [-0.15, 1.35, 0.8]]) {
          k.add('ball', '#2f6b45', px * size, py * size, 0, pw * size, 0.32 * size, pw * 0.8 * size);
        }
      } else if (roll < 0.73) { // 장독대
        k.add('box', '#a9a294', 0, 0, 0, 1.8, 0.14, 1.4);
        for (const jx of [-0.55, 0, 0.55]) {
          for (const jz of [-0.34, 0.34]) {
            const s = rand.between(0.35, 0.5);
            k.add('ball', '#6b3a24', jx, 0.14 + s * 0.5, jz, s, s * 1.1, s, { mat: 'gloss' });
            k.add('cyl', '#54301f', jx, 0.14 + s, jz, s * 0.6, 0.09, s * 0.6, { mat: 'gloss' });
          }
        }
      } else if (roll < 0.83) { // 돌담
        for (let i = -4; i <= 4; i++) {
          for (let row = 0; row < 2; row++) {
            k.add('rock', rand.pick(['#a79f90', '#8f887b', '#bdb5a5']), i * 0.25 + row * 0.1, 0.12 + row * 0.22, 0, 0.3);
          }
          k.add('roof', '#3d4652', i * 0.25, 0.47, 0, 0.45, 0.17, 0.27, { ry: Math.PI / 2 });
        }
        person(k, 0.3, 0.55, rand.pick(['#e64980', '#4c6ef5', '#f8f9fa']), rand);
      } else if (roll < 0.9) { // 연못과 연잎
        k.add('cyl', '#a79f90', 0, 0, 0, 2, 0.08, 1.7);
        k.add('cyl', '#5fa8a0', 0, 0.02, 0, 1.8, 0.07, 1.5, { mat: 'gloss' });
        for (let i = 0; i < 6; i++) {
          const [px, pz] = [rand.between(-0.55, 0.55), rand.between(-0.45, 0.45)];
          k.add('cyl', '#4f9d45', px, 0.09, pz, 0.28, 0.02, 0.28);
          if (i < 2) k.add('cone', '#f783ac', px, 0.1, pz, 0.17, 0.2, 0.17);
        }
      } else { // 청사초롱
        for (const s of [-1, 1]) k.add('box', '#7a4f2c', s * 0.8, 0, 0, 0.09, 1.2, 0.09);
        k.add('box', '#7a4f2c', 0, 1.2, 0, 1.75, 0.07, 0.07);
        for (let i = -2; i <= 2; i++) {
          k.add('cyl', '#e03131', i * 0.32, 0.85, 0, 0.22, 0.15, 0.22, { mat: 'glow' });
          k.add('cyl', '#4c6ef5', i * 0.32, 1, 0, 0.22, 0.15, 0.22, { mat: 'glow' });
        }
      }
    });
  }, { from: 2.3 });
  // 마당의 풀포기·낙엽·자갈
  scatter(rand, edge, 0.72, (x, z) => {
    const roll = rand();
    if (roll < 0.22) k.add('cone', rand.pick(['#7f9a4a', '#9aae58']), x, 0, z, 0.24, rand.between(0.15, 0.35), 0.24);
    else if (roll < 0.4) k.add('box', rand.pick(['#e8590c', '#f59f00', '#c92a2a']), x, 0.01, z, 0.13, 0.015, 0.1, { ry: rand() * TAU });
    else if (roll < 0.5) k.add('rock', '#a79f90', x, 0.04, z, rand.between(0.1, 0.26));
  }, { from: 1.8 });
  // 오층 석탑과 큰 누각
  const c = edge + 4;
  k.add('box', '#b9b2a4', -c, 0, -c, 3, 0.4, 3);
  for (let i = 0; i < 5; i++) {
    const w = 1.6 - i * 0.2;
    k.add('box', '#cbc5b8', -c, 0.4 + i * 0.75, -c, w * 0.65, 0.55, w * 0.65);
    k.add('pyramid', '#9f988a', -c, 0.95 + i * 0.75, -c, w * 1.15, 0.22, w * 1.15);
  }
  k.add('cyl', '#9f988a', -c, 4.15, -c, 0.12, 0.8, 0.12);
  k.at(c + 1, 0, -c - 1, 0, 2.1, () => hanok(k, rand, 2.1));
  // 먼 산
  scatter(rand, edge, 5.5, (x, z) => {
    const w = rand.between(6, 10);
    k.add('cone', rand.pick(['#6f8f5a', '#8a9a55', '#a67c45', '#5d7f5c']), x, 0, z, w, rand.between(2.5, 5.5), w);
  }, { from: 20 });
  falling(fleet, rand, 260, [['box', ['#e8590c', '#f59f00', '#c92a2a'], 0, 0, 0, 0.14, 0.015, 0.11]], 0.55);
}

// ───────── 우주 기지 ─────────

function space(k, { rand, edge, fleet }) {
  scatter(rand, edge, 1.85, (x, z, gap) => {
    const roll = rand();
    k.at(x, 0, z, rand() * TAU, 1, () => {
      if (roll < 0.2) { // 거주 돔
        const w = rand.between(1.2, Math.min(2.3, 1.2 + gap * 0.3));
        k.add('cyl', '#aab4c4', 0, 0, 0, w + 0.15, 0.22, w + 0.15);
        k.add('dome', rand.pick(['#e9ecf5', '#8fd3ff', '#ffd8a8']), 0, 0.2, 0, w, w, w, { mat: 'gloss' });
        k.add('ring', '#ff922b', 0, 0.23, 0, w, 1, w, { mat: 'glow' });
        k.add('box', '#c5cddb', 0, 0, w / 2, 0.4, 0.4, 0.5);
        k.add('box', '#66f0ff', 0, 0.08, w / 2 + 0.26, 0.24, 0.24, 0.03, { mat: 'glow' });
      } else if (roll < 0.4) { // 크레이터
        const w = rand.between(0.9, 2.2);
        k.add('cyl', '#3d3f5c', 0, 0, 0, w, 0.02, w);
        k.add('ring', '#9a9cb8', 0, 0.02, 0, w, 2.2, w);
      } else if (roll < 0.5) { // 태양광 패널
        for (const px of [-0.5, 0.5]) {
          for (const pz of [-0.45, 0.45]) {
            k.add('cyl', '#8a93a6', px, 0, pz, 0.07, 0.4, 0.07);
            k.add('box', '#2257c4', px, 0.42, pz, 0.85, 0.05, 0.6, { rx: 0.45, mat: 'gloss' });
          }
        }
      } else if (roll < 0.57) { // 로켓
        const h = Math.min(2.8, heightLimit(gap) * 0.8);
        k.add('cyl', '#565d70', 0, 0, 0, 1.5, 0.1, 1.5);
        k.add('cyl', '#f1f3f9', 0, 0.5, 0, 0.6, h, 0.6, { mat: 'gloss' });
        k.add('cone', '#fa5252', 0, 0.5 + h, 0, 0.6, 0.7, 0.6);
        k.add('ball', '#66d9ff', 0, 0.5 + h * 0.7, 0.28, 0.24, 0.24, 0.1, { mat: 'glow' });
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * TAU;
          k.add('box', '#fa5252', Math.cos(a) * 0.34, 0.1, Math.sin(a) * 0.34, 0.34, 0.8, 0.09, { ry: -a });
        }
        k.add('cone', '#ffb020', 0, 0.1, 0, 0.42, 0.4, 0.42, { mat: 'glow' });
      } else if (roll < 0.66) { // 수정 군락
        const color = rand.pick(['#b197fc', '#63e6be', '#66d9e8', '#f783ac']);
        for (let i = 0; i < 6; i++) {
          k.add('cone', color, rand.between(-0.45, 0.45), 0, rand.between(-0.45, 0.45), rand.between(0.18, 0.36), rand.between(0.4, 1.2), 0.25,
            { rz: rand.between(-0.4, 0.4), rx: rand.between(-0.4, 0.4), mat: 'glow' });
        }
      } else if (roll < 0.73) { // 접시 안테나
        k.add('taper', '#8a93a6', 0, 0, 0, 0.5, 0.9, 0.5);
        k.add('dome', '#e9ecf5', 0, 1.35, 0, 1.2, 0.7, 1.2, { rx: Math.PI * 0.82 });
        k.add('cyl', '#fa5252', 0, 1.1, 0, 0.05, 0.75, 0.05, { rx: -0.55 });
      } else if (roll < 0.8) { // 연결 통로와 우주인
        k.add('cyl', '#c5cddb', -0.9, 0.28, 0, 0.45, 1.8, 0.45, { rz: -Math.PI / 2, mat: 'gloss' });
        for (const px of [-0.5, 0, 0.5]) k.add('box', '#66f0ff', px, 0.26, 0.22, 0.2, 0.12, 0.03, { mat: 'glow' });
        k.add('taper', '#f1f3f9', 0.2, 0, 0.7, 0.28, 0.38, 0.28);
        k.add('ball', '#f1f3f9', 0.2, 0.52, 0.7, 0.3);
        k.add('ball', '#ffa94d', 0.2, 0.52, 0.8, 0.18, 0.15, 0.12, { mat: 'glow' });
      } else {
        for (let i = 0; i < 4; i++) k.add('rock', rand.pick(['#767894', '#5c5e7a', '#8d8fa8']), rand.between(-0.8, 0.8), 0.1, rand.between(-0.8, 0.8), rand.between(0.2, 0.8));
      }
    });
  });
  scatter(rand, edge, 0.75, (x, z) => {
    const roll = rand();
    if (roll < 0.5) k.add('rock', '#6b6d8c', x, 0.03, z, rand.between(0.06, 0.24));
    else if (roll < 0.57) k.add('ball', rand.pick(['#66f0ff', '#ffd43b', '#f783ac']), x, 0.08, z, 0.1, 0.1, 0.1, { mat: 'glow' });
  });
  // 하늘에 뜬 행성
  const sky = edge + 14;
  for (const [x, y, z, size, color, ringed] of [
    [-sky, 5, -sky, 6, '#e8a25a', true], [sky + 4, 7, -sky + 6, 3.5, '#5aa9e8', false],
    [sky, 4, sky, 2.5, '#d9718a', true], [-sky - 5, 6, sky - 8, 4.5, '#8c7ae6', false],
  ]) {
    k.add('ball', color, x, y, z, size, size, size);
    if (ringed) k.add('ring', '#ffe8b0', x, y, z, size * 1.7, 1.5, size * 1.7, { rz: 0.35 });
  }
  scatter(rand, edge, 2.8, (x, z) => {
    k.add('rock', '#ffffff', x, rand.between(0.2, 7), z, rand.between(0.04, 0.12), undefined, undefined, { mat: 'glow' });
  }, { from: 9 });

  const ufos = Array.from({ length: 10 }, (_, i) => ({
    radius: edge + 2.5 + i * 1.4, angle: rand() * TAU, speed: rand.between(0.08, 0.22) * (i % 2 ? 1 : -1), height: 2 + rand() * 2.5,
  }));
  fleet(ufos.length, [
    ['ball', '#aab4c4', 0, 0, 0, 1.3, 0.3, 1.3, 'gloss'],
    ['dome', '#7df9c2', 0, 0.07, 0, 0.62, 0.7, 0.62, 'glow'],
    ['ring', '#ffd43b', 0, -0.04, 0, 1.05, 1, 1.05, 'glow'],
  ], (dummy, i, t) => {
    const { radius, angle, speed, height } = ufos[i];
    const a = angle + t * speed;
    dummy.position.set(Math.cos(a) * radius, height + Math.sin(t * 2 + i) * 0.2, Math.sin(a) * radius);
    dummy.rotation.y = t * 2;
  });
}

// ───────── 테마 ─────────

/** 보드 가운데의 네 귀퉁이와 양옆 장식. size는 40칸 보드 기준 */
const CENTER_SPOTS = [-1, 1].flatMap((side) => [
  [side * 4.45, -4.35, 1.35], [side * 3.45, -4.6, 0.9], [side * 4.5, 4.4, 0.75], [side * 4.55, -1.35, 0, true],
]);

const THEMES = {
  classic: {
    sky: '#d99a55', ground: '#b5713a', light: ['#fff6e6', '#b98a5e', 1.05], sun: ['#fff1d8', 2.1],
    table: '#8a4f22', face: ['#fffdf6', '#fbeccb'], build: classic,
    floor: { base: '#f8e7c4', accent: 'rgba(214, 96, 52, .11)', line: 'rgba(150, 82, 30, .55)', pattern: 'check' },
    logo: ['#ffab2e', '#d9480f', '#5a2e12'],
    prop: (k, rand, size) => tree(k, 0, 0, size * 0.8, '#6ab04c'),
  },
  city: {
    sky: '#bcdcf5', ground: '#9aa7a0', light: ['#f4f9ff', '#8c8f96', 1.1], sun: ['#fff4e0', 2],
    table: '#46505c', face: ['#ffffff', '#e8eef5'], build: city,
    floor: { base: '#cfd8e1', accent: '#7b8794', line: 'rgba(40, 60, 90, .6)', pattern: 'streets' },
    logo: ['#4dabf7', '#1864ab', '#10243d'],
    prop: (k, rand, size) => building(k, rand, 0.5 * size, 0.5 * size, 1.7 * size),
  },
  beach: {
    sky: '#aee4f7', ground: '#2fb4cf', light: ['#f2fbff', '#d9b878', 1.15], sun: ['#fff0cc', 2.1],
    table: '#a8713f', face: ['#fffef8', '#fff0cc'], build: beach,
    floor: { base: '#f7e2ab', accent: 'rgba(30, 160, 200, .3)', line: 'rgba(20, 130, 170, .6)', pattern: 'waves' },
    logo: ['#3bc9db', '#0b7285', '#08414d'],
    prop: (k, rand, size) => palm(k, 0, 0, size * 0.75, rand),
  },
  snow: {
    sky: '#c3d5ea', ground: '#eef4fb', light: ['#eaf2ff', '#8fa3c0', 1], sun: ['#fff2e0', 1.55],
    table: '#6d4a37', face: ['#ffffff', '#e4effa'], build: snow,
    floor: { base: '#eef5fc', accent: 'rgba(90, 150, 210, .35)', line: 'rgba(60, 100, 160, .55)', pattern: 'dots' },
    logo: ['#ff6b6b', '#c92a2a', '#5c1414'],
    prop: (k, rand, size) => pine(k, 0, 0, size * 0.85, '#2f6b4f', '#ffffff'),
  },
  hanok: {
    sky: '#f2dcc0', ground: '#c4a675', light: ['#fff4e2', '#9c7a52', 1.05], sun: ['#ffe2b8', 2],
    table: '#5b3a22', face: ['#fffaf0', '#f3e4c6'], build: hanokVillage,
    floor: { base: '#d9ad74', accent: 'rgba(110, 66, 28, .22)', line: 'rgba(90, 48, 20, .65)', pattern: 'planks' },
    logo: ['#e8590c', '#9b2c12', '#3d1a0a'],
    prop: (k, rand, size) => tree(k, 0, 0, size * 0.8, rand.pick(['#e8590c', '#fcc419', '#c92a2a'])),
  },
  space: {
    sky: '#0d0f2b', ground: '#4a4c6e', light: ['#c9d2ff', '#4b3f72', 1.15], sun: ['#e8ecff', 1.8],
    table: '#262a4a', face: ['#f8f9ff', '#dde2fa'], build: space,
    floor: { base: '#242852', accent: 'rgba(255, 255, 255, .75)', line: 'rgba(130, 220, 255, .7)', pattern: 'stars' },
    logo: ['#ffe066', '#ff922b', '#1b1038'],
    prop: (k, rand, size) => {
      for (let i = 0; i < 4; i++) {
        k.add('cone', rand.pick(['#b197fc', '#63e6be', '#66d9e8']), rand.between(-0.25, 0.25), 0, rand.between(-0.25, 0.25),
          0.24 * size, rand.between(0.4, 1) * size, 0.24 * size, { rz: rand.between(-0.35, 0.35), mat: 'glow' });
      }
    },
  },
};

export const themeOf = (id) => THEMES[id] ?? THEMES.classic;

/**
 * 테마의 풍경을 만든다. edge는 보드(식탁) 반폭, fit은 가운데 장식 비율.
 * surroundings는 보드 밖, center는 보드 안(y=0이 보드 바닥)에 넣는다.
 */
export function createScenery(id, { edge, fit, coarse, shadowRange }) {
  const theme = themeOf(id);
  const geometries = makeGeometries();
  const materials = {
    matte: new THREE.MeshStandardMaterial({ roughness: 0.82 }),
    gloss: new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.15 }),
    glow: new THREE.MeshBasicMaterial({ toneMapped: false }),
  };
  for (const material of Object.values(materials)) keepBoardVisible(material, edge);
  const kit = createKit(geometries, materials, shadowRange);
  const rand = random(7);
  const movers = [];
  const fleets = new THREE.Group();
  const fleet = (count, parts, place) => {
    // 약한 기기에서는 움직이는 것을 줄인다
    const made = createFleet(geometries, materials, Math.ceil(count * (coarse ? 0.55 : 1)), parts, place);
    fleets.add(made.group);
    movers.push(made.update);
  };

  theme.build(kit, { rand, edge, fleet });
  const surroundings = kit.build();
  surroundings.add(fleets);

  for (const [x, z, size, isLamp] of CENTER_SPOTS) {
    kit.at(x * fit, 0, z * fit, 0, fit, () => {
      if (isLamp) lamp(kit, 0, 0, 1.2);
      else theme.prop(kit, rand, size);
    });
  }
  const center = kit.build();
  center.traverse((child) => {
    child.castShadow = child.receiveShadow = child.isInstancedMesh;
  });

  const meshes = [surroundings, center];
  return {
    theme,
    surroundings,
    center,
    update(seconds) {
      for (const move of movers) move(seconds);
    },
    dispose() {
      for (const root of meshes) root.traverse((child) => child.isInstancedMesh && child.dispose());
      for (const geometry of Object.values(geometries)) geometry.dispose();
      for (const material of Object.values(materials)) material.dispose();
    },
  };
}
