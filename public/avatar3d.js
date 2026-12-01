// 부품 모델로 말을 조립한다. 게임 보드와 옷장이 같이 쓴다
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { normalizeLook, lookModels, SKIN_COLORS, HAIR_COLORS, CLOTH_COLORS } from './shared/looks.js';

let loading = null;

/** 부품 파일은 한 번만 받는다. 실패하면 다음에 다시 시도한다 */
export function loadAvatarParts() {
  loading ??= (async () => {
    const draco = new DRACOLoader().setDecoderPath('/vendor/three/draco/');
    try {
      const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync('/assets/avatar.glb');
      return gltf.scene;
    } finally {
      draco.dispose();
    }
  })().catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}

/**
 * look과 플레이어 색으로 말 하나를 만든다. 발판 바닥이 y=0, 정면이 +z.
 * cache에 색을 입힌 재질을 모아 두면 같은 색끼리 같이 쓴다.
 */
export function buildAvatar(parts, look, playerColor, cache = new Map()) {
  const worn = normalizeLook(look);
  const colors = {
    dm_skin: SKIN_COLORS[worn.skin],
    dm_hair: HAIR_COLORS[worn.hairColor],
    dm_cloth: CLOTH_COLORS[worn.clothColor],
    dm_tint: playerColor,
  };
  const figure = new THREE.Group();
  for (const name of lookModels(worn)) {
    const source = parts.getObjectByName(`av_${name}`);
    if (!source) throw new Error(`부품이 없어요: ${name}`);
    const part = source.clone(true);
    part.position.set(0, 0, 0);
    part.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;
      const color = colors[child.material.name];
      if (!color) return;
      const key = `${child.material.uuid}:${color}`;
      if (!cache.has(key)) {
        const material = child.material.clone();
        material.color.set(color);
        cache.set(key, material);
      }
      child.material = cache.get(key);
    });
    figure.add(part);
  }
  return figure;
}
