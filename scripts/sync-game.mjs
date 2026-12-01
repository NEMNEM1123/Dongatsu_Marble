// src/game 을 public/shared 로 복사한다 (핫시트 모드와 화면 표시용). public/shared 는 직접 고치지 않는다.
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../src/game', import.meta.url));
const to = fileURLToPath(new URL('../public/shared', import.meta.url));
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
