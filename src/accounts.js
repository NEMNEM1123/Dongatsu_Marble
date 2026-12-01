// 계정·입력 검증과 비밀번호 해시 (순수 함수)

export const AUTH = {
  nicknamePattern: /^[A-Za-z0-9가-힣_]{2,12}$/,
  passwordMin: 6,
  passwordMax: 72,
  /** Cloudflare Workers의 PBKDF2 반복 횟수 상한 */
  pbkdf2Iterations: 100_000,
  sessionMs: 30 * 24 * 60 * 60_000,
  loginMaxFailures: 8,
  loginLockMs: 5 * 60_000,
  /** 한 IP에서 한 시간에 만들 수 있는 계정 수 */
  registerPerHour: 20,
};

export const FEEDBACK = {
  categories: ['bug', 'idea', 'etc'],
  bodyMin: 5,
  bodyMax: 500,
  replyMax: 300,
  perDay: 5,
  mineLimit: 20,
  adminLimit: 100,
};

export const ADMIN = {
  keyMin: 12,
  userListLimit: 50,
  banReasonMax: 100,
  announceMax: 150,
  maintenanceMax: 150,
  logLimit: 50,
};

const RESERVED = ['admin', '관리자', '운영자'];

/** 문제가 있으면 안내 문구, 없으면 null */
export function nicknameProblem(nickname) {
  if (typeof nickname !== 'string' || !AUTH.nicknamePattern.test(nickname)) {
    return '닉네임은 2~12자의 한글, 영문, 숫자, _ 만 쓸 수 있어요.';
  }
  const flat = nickname.toLowerCase().replace(/[_0-9]/g, '');
  return RESERVED.some((word) => flat.includes(word)) ? '쓸 수 없는 닉네임이에요.' : null;
}

export function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < AUTH.passwordMin || password.length > AUTH.passwordMax) {
    return `비밀번호는 ${AUTH.passwordMin}~${AUTH.passwordMax}자예요.`;
  }
  return null;
}

/** 줄바꿈은 남기고 그 밖의 제어 문자는 지운다 */
export function cleanText(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]/gu, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

const toHex = (buffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex) => Uint8Array.from(hex.match(/../g), (b) => parseInt(b, 16));
const encode = (text) => new TextEncoder().encode(text);

export const randomHex = (bytes) => toHex(crypto.getRandomValues(new Uint8Array(bytes)));

export const sha256Hex = async (text) => toHex(await crypto.subtle.digest('SHA-256', encode(text)));

export async function hashPassword(password, saltHex, iterations = AUTH.pbkdf2Iterations) {
  const key = await crypto.subtle.importKey('raw', encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations }, key, 256);
  return toHex(bits);
}

export function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** 날짜 경계는 한국 시간 */
export const dayOf = (ms) => new Date(ms + 9 * 60 * 60_000).toISOString().slice(0, 10);
