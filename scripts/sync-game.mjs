// src/game 을 public/shared 로 복사한다 (핫시트 모드와 화면 표시용). public/shared 는 직접 고치지 않는다.
// 3D 보드가 쓰는 three.js 도 node_modules 에서 public/vendor/three 로 복사한다.
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../src/game', import.meta.url));
const to = fileURLToPath(new URL('../public/shared', import.meta.url));
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });

const three = new URL('../node_modules/three/', import.meta.url);
const vendor = new URL('../public/vendor/three/', import.meta.url);
rmSync(fileURLToPath(vendor), { recursive: true, force: true });
// 애드온끼리 상대 경로로 부르므로 폴더 구조를 그대로 둔다
for (const [source, target] of [
  ['build/three.module.js', 'three.module.js'],
  ['build/three.core.js', 'three.core.js'],
  ['examples/jsm/loaders/GLTFLoader.js', 'addons/loaders/GLTFLoader.js'],
  ['examples/jsm/loaders/DRACOLoader.js', 'addons/loaders/DRACOLoader.js'],
  ['examples/jsm/utils/BufferGeometryUtils.js', 'addons/utils/BufferGeometryUtils.js'],
  ['examples/jsm/utils/SkeletonUtils.js', 'addons/utils/SkeletonUtils.js'],
  ['examples/jsm/controls/OrbitControls.js', 'addons/controls/OrbitControls.js'],
  ['examples/jsm/environments/RoomEnvironment.js', 'addons/environments/RoomEnvironment.js'],
  ['examples/jsm/geometries/RoundedBoxGeometry.js', 'addons/geometries/RoundedBoxGeometry.js'],
  ['examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js', 'draco/draco_wasm_wrapper.js'],
  ['examples/jsm/libs/draco/gltf/draco_decoder.wasm', 'draco/draco_decoder.wasm'],
  ['examples/jsm/libs/draco/gltf/draco_decoder.js', 'draco/draco_decoder.js'],
  ['LICENSE', 'LICENSE'],
]) {
  cpSync(fileURLToPath(new URL(source, three)), fileURLToPath(new URL(target, vendor)));
}
