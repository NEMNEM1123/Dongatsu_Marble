// 말 꾸미기(옷장) 항목. 서버가 검사하고 화면이 그린다. 모델은 art/avatar.py의 '부위_id'

export const SKIN_COLORS = ['#ffd9b3', '#f7c396', '#e0a272', '#b9784a', '#8a5532'];

export const HAIR_COLORS = [
  '#2b1b14', '#6b3f22', '#b36b2c', '#f0c04a', '#d6483a',
  '#ee7fb0', '#4a7bd6', '#58b368', '#8e5fc7', '#d8d8de',
];

export const CLOTH_COLORS = [
  '#fbf7ee', '#2d3340', '#d93640', '#f08c00', '#ffd43b',
  '#2f9e44', '#1c7ed6', '#7048e8', '#e64980', '#8d6239',
];

export const LOOK_PARTS = {
  hair: [
    { id: 'none', name: '민머리' }, { id: 'short', name: '단정한 머리' }, { id: 'bob', name: '단발' },
    { id: 'long', name: '긴 머리' }, { id: 'ponytail', name: '포니테일' }, { id: 'twin', name: '양갈래' },
    { id: 'curly', name: '뽀글머리' }, { id: 'spiky', name: '삐죽머리' },
  ],
  outfit: [
    { id: 'chef', name: '요리사복' }, { id: 'tshirt', name: '티셔츠' }, { id: 'hoodie', name: '후드티' },
    { id: 'suit', name: '정장' }, { id: 'dress', name: '원피스' }, { id: 'overall', name: '멜빵바지' },
    { id: 'hanbok', name: '한복' }, { id: 'cutlet', name: '돈가스 인형옷' },
  ],
  hat: [
    { id: 'none', name: '없음' }, { id: 'chef', name: '요리사 모자' }, { id: 'cap', name: '야구 모자' },
    { id: 'beanie', name: '비니' }, { id: 'crown', name: '왕관' }, { id: 'ribbon', name: '리본' },
    { id: 'headphones', name: '헤드폰' }, { id: 'straw', name: '밀짚모자' },
  ],
  face: [
    { id: 'none', name: '없음' }, { id: 'glasses', name: '안경' }, { id: 'sunglasses', name: '선글라스' },
    { id: 'mustache', name: '콧수염' },
  ],
};

export const LOOK_COLORS = { skin: SKIN_COLORS, hairColor: HAIR_COLORS, clothColor: CLOTH_COLORS };

export const DEFAULT_LOOK = Object.freeze({
  hair: 'short', outfit: 'chef', hat: 'chef', face: 'none', skin: 0, hairColor: 1, clothColor: 0,
});

/** 어떤 입력이 와도 고를 수 있는 값만 담은 모습을 돌려준다. 모르는 값은 기본값 */
export function normalizeLook(input) {
  const look = {};
  for (const [slot, items] of Object.entries(LOOK_PARTS)) {
    look[slot] = items.some((item) => item.id === input?.[slot]) ? input[slot] : DEFAULT_LOOK[slot];
  }
  for (const [slot, colors] of Object.entries(LOOK_COLORS)) {
    const index = input?.[slot];
    look[slot] = Number.isInteger(index) && index >= 0 && index < colors.length ? index : DEFAULT_LOOK[slot];
  }
  return look;
}

/** random: [0, 1) 값을 주는 함수 */
export function randomLook(random = Math.random) {
  const pick = (list) => Math.floor(random() * list.length);
  const look = {};
  for (const [slot, items] of Object.entries(LOOK_PARTS)) look[slot] = items[pick(items)].id;
  for (const [slot, colors] of Object.entries(LOOK_COLORS)) look[slot] = pick(colors);
  return look;
}

/** 한 화면 모드에서 처음에 서로 달라 보이게 나눠 주는 모습 */
export const PRESET_LOOKS = [
  {},
  { hair: 'ponytail', outfit: 'tshirt', hat: 'none', hairColor: 0, clothColor: 4 },
  { hair: 'bob', outfit: 'dress', hat: 'ribbon', hairColor: 4, clothColor: 8 },
  { hair: 'spiky', outfit: 'hoodie', hat: 'headphones', hairColor: 6, clothColor: 1 },
  { hair: 'twin', outfit: 'overall', hat: 'straw', hairColor: 3, clothColor: 6 },
  { hair: 'short', outfit: 'suit', hat: 'none', face: 'glasses', hairColor: 0, clothColor: 1 },
  { hair: 'long', outfit: 'hanbok', hat: 'none', hairColor: 0, clothColor: 2, skin: 1 },
  { hair: 'curly', outfit: 'cutlet', hat: 'crown', hairColor: 2 },
].map(normalizeLook);

/** 모습을 이루는 모델 이름들 */
export const lookModels = (look) => [
  'base', 'head', `outfit_${look.outfit}`,
  ...['hair', 'hat', 'face'].filter((slot) => look[slot] !== 'none').map((slot) => `${slot}_${look[slot]}`),
];
