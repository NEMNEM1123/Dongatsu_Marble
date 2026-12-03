// 칸·그룹·카드 정적 데이터

/** 고를 수 있는 보드 크기. 네 변의 길이가 같다 (칸 수 = 4 × 변 길이) */
export const BOARD_SIZES = Object.freeze([32, 36, 40]);
export const DEFAULT_BOARD_SIZE = 40;
export const BOARD_SIZE = DEFAULT_BOARD_SIZE; // 기본 보드 (옛 저장 게임과 테스트용)
export const SALARY = 20;
// 기본 보드의 모서리 칸. 다른 크기는 boardOf(size)로 구한다
export const ISLAND_TILE = 10;
export const FESTIVAL_TILE = 20;
export const BIKE_TILE = 30;
export const ISLAND_TURNS = 3;
export const ISLAND_FEE = 20;
export const BIKE_FEE = 5;
/** 보통 땅의 최고 단계(본점) */
export const MAX_LEVEL = 3;
/** 내 땅에 다시 왔을 때 한 번에 올릴 수 있는 가게 단계 */
export const REVISIT_BUILD_LEVELS = 2;
/** 남의 땅 매수가 = (땅값 + 지은 건설비) × 이 값 */
export const ACQUIRE_MULTIPLIER = 2;
export const LEVEL_MULTIPLIER = [1, 5, 12, 25, 50];
export const LEVEL_NAMES = ['땅', '1호점', '분점', '본점', '랜드마크'];
/** 본점(MAX_LEVEL) 다음에 랜드마크를 올릴 수 있는 특수 지역. 각 줄의 마지막 메뉴 칸 */
export const LANDMARK_TILES = Object.freeze([9, 19, 29, 39]); // 기본 보드
export const LANDMARK_LEVEL = MAX_LEVEL + 1;
/** 랜드마크 건설비 = 그룹 건설비 × 이 값 */
export const LANDMARK_COST_MULTIPLIER = 3;
export const FACTORY_RENT = [0, 5, 10, 20, 40];
export const UTIL_MULTIPLIER = [0, 1, 3];

export const GROUPS = [
  { name: '분식', color: '#e57373', buildCost: 5 },
  { name: '치즈', color: '#ffa94d', buildCost: 5 },
  { name: '일식', color: '#ffd43b', buildCost: 10 },
  { name: '덮밥', color: '#69db7c', buildCost: 10 },
  { name: '까스 패밀리', color: '#3bc9db', buildCost: 15 },
  { name: '간편식', color: '#5c9dff', buildCost: 15 },
  { name: '프리미엄', color: '#b197fc', buildCost: 20 },
  { name: '전설', color: '#f783ac', buildCost: 20 },
];

const prop = (name, group, price) => ({ type: 'prop', name, group, price });
const factory = (name) => ({ type: 'factory', name, price: 20 });
const util = (name) => ({ type: 'util', name, price: 15 });
const card = () => ({ type: 'card', name: '황금 소스' });

const BASE = [
  { type: 'start', name: '출발' },
  prop('경양식 돈가스', 0, 6),
  card(),
  prop('왕돈가스', 0, 8),
  prop('등심 돈가스', 0, 8),
  factory('빵가루 공장'),
  prop('치즈돈가스', 1, 10),
  card(),
  prop('고구마치즈', 1, 10),
  prop('모짜렐라 폭포', 1, 12),
  { type: 'island', name: '튀김기 수리중' },
  prop('히레카츠', 2, 14),
  util('식용유 공장'),
  prop('로스카츠', 2, 14),
  prop('카츠산도', 2, 16),
  factory('소스 공장'),
  prop('카츠동', 3, 18),
  card(),
  prop('카츠카레', 3, 18),
  prop('카츠나베', 3, 20),
  { type: 'festival', name: '돈가스 축제' },
  prop('치킨까스', 4, 22),
  card(),
  prop('생선까스', 4, 22),
  prop('함박까스', 4, 24),
  factory('양배추 농장'),
  prop('돈가스 버거', 5, 26),
  prop('돈가스 김밥', 5, 26),
  util('주방 설비 공장'),
  prop('돈가스 샌드위치', 5, 28),
  { type: 'bike', name: '배달 오토바이' },
  prop('흑돼지 돈가스', 6, 30),
  prop('이베리코 카츠', 6, 30),
  card(),
  prop('트러플 돈가스', 6, 32),
  factory('프랜차이즈 본사'),
  card(),
  prop('금가루 돈가스', 7, 35),
  { type: 'tax', name: '위생 점검 벌금', amount: 15 },
  prop('전설의 돈가스', 7, 40),
];

/** 크기별 칸 배치. 숫자는 기본(40칸) 보드의 칸 번호이고, 모서리 넷은 자동으로 넣는다.
 *  마지막 칸은 항상 살 수 있는 땅(랜드마크 자리)이다. */
const SIDES = {
  40: [[1, 2, 3, 4, 5, 6, 7, 8, 9], [11, 12, 13, 14, 15, 16, 17, 18, 19], [21, 22, 23, 24, 25, 26, 27, 28, 29], [31, 32, 33, 34, 35, 36, 37, 38, 39]],
  36: [[1, 2, 3, 5, 6, 7, 8, 9], [11, 12, 13, 15, 16, 17, 18, 19], [21, 22, 23, 25, 26, 27, 28, 29], [31, 32, 33, 35, 36, 37, 38, 39]],
  32: [[1, 2, 3, 5, 6, 7, 9], [11, 12, 13, 15, 16, 17, 19], [21, 22, 23, 25, 26, 28, 29], [31, 32, 33, 35, 37, 38, 39]],
};

function buildBoard(size) {
  const side = size / 4;
  const keys = [0, ...SIDES[size][0], 10, ...SIDES[size][1], 20, ...SIDES[size][2], 30, ...SIDES[size][3]];
  // key는 그림·모델·통계가 쓰는 기본 보드의 칸 번호
  const tiles = keys.map((key, id) => Object.freeze({ id, key, ...BASE[key] }));
  const corner = (n) => n * side;
  const landmarks = Object.freeze([1, 2, 3, 4].map((n) => corner(n) - 1));
  return Object.freeze({
    size, side, tiles,
    islandTile: corner(1), festivalTile: corner(2), bikeTile: corner(3),
    landmarkTiles: landmarks,
  });
}

const BOARDS = Object.fromEntries(BOARD_SIZES.map((size) => [size, buildBoard(size)]));

/** 크기에 맞는 보드. 모르는 크기는 기본 보드 */
export const boardOf = (size) => BOARDS[size] ?? BOARDS[DEFAULT_BOARD_SIZE];

/** 저장된 게임·상태에서 그 판의 보드를 꺼낸다 (옛 저장본에는 크기가 없다) */
export const boardOfGame = (game) => boardOf(game?.settings?.boardSize ?? DEFAULT_BOARD_SIZE);

export const TILES = BOARDS[DEFAULT_BOARD_SIZE].tiles;

export const CARDS = [
  { name: '단골 손님 팁', text: '+10만', effect: 'gain', amount: 10 },
  { name: '맛집 프로그램 출연', text: '+20만', effect: 'gain', amount: 20 },
  { name: '식자재 값 폭등', text: '10만을 축제 기금으로', effect: 'toPool', amount: 10 },
  { name: '출발로 이동', text: '출발 칸으로 이동하고 월급을 받아요', effect: 'goto', to: 'start' },
  { name: '튀김기 고장', text: '튀김기 수리중으로 즉시 이동', effect: 'island' },
  { name: '배달 호출', text: '배달 오토바이로 이동', effect: 'goto', to: 'bike' },
  { name: '길 잃음', text: '뒤로 3칸', effect: 'back', amount: 3 },
  { name: '축제 초대장', text: '돈가스 축제로 이동', effect: 'goto', to: 'festival' },
  { name: '생일 축하', text: '모두에게 5만씩 받아요', effect: 'collect', amount: 5 },
  { name: '리뷰 이벤트', text: '모두에게 3만씩 지급해요', effect: 'payEach', amount: 3 },
  { name: '가게 리모델링', text: '가게 단계 1개당 3만 지급', effect: 'remodel', amount: 3 },
  { name: '수리 기사 호출권', text: '튀김기 탈출권 1장 보관', effect: 'escape' },
  // 카드 통계와 저장된 덱이 순번을 쓰므로 새 카드는 뒤에만 붙인다
  { name: '레시피 스카우트', text: '고른 상대의 땅 하나를 무작위로 빼앗아요', effect: 'steal' },
  { name: '신메뉴 대박', text: '내 메뉴 땅 하나가 무작위로 1단계 업그레이드', effect: 'upgrade' },
  { name: '위생 불량 제보', text: '고른 상대의 가게 하나를 무작위로 1단계 낮춰요', effect: 'sabotage' },
  { name: '간판 바꿔 달기', text: '내 땅과 고른 상대의 땅을 하나씩 무작위로 맞바꿔요', effect: 'swap' },
  { name: '튀김 기름 화재', text: '내 가게 하나가 무작위로 1단계 낮아져요', effect: 'fire' },
  { name: '임대 수익 정산', text: '가진 땅 1칸마다 2만을 받아요', effect: 'perLand', amount: 2 },
];

export const ESCAPE_CARD = CARDS.findIndex((c) => c.effect === 'escape');

export const PLAYER_COLORS = [
  '#e03131', '#1c7ed6', '#2f9e44', '#f08c00',
  '#9c36b5', '#0c8599', '#e64980', '#495057',
];

export const isLandmarkTile = (tileId, size = DEFAULT_BOARD_SIZE) => boardOf(size).landmarkTiles.includes(tileId);
export const maxLevelOf = (tileId, size = DEFAULT_BOARD_SIZE) => (isLandmarkTile(tileId, size) ? LANDMARK_LEVEL : MAX_LEVEL);

/** 카드의 이동 목적지 이름 → 이 보드의 칸 번호 */
export const destinationOf = (board, to) =>
  ({ start: 0, bike: board.bikeTile, festival: board.festivalTile })[to] ?? to;

/** 메뉴 땅을 level 단계로 올리는 그 한 단계의 건설비 */
export const levelCost = (tile, level) =>
  GROUPS[tile.group].buildCost * (level === LANDMARK_LEVEL ? LANDMARK_COST_MULTIPLIER : 1);

/** 살 수 있는 칸인지 */
export const isOwnable = (tile) => tile.type === 'prop' || tile.type === 'factory' || tile.type === 'util';

// 채팅과 이모티콘. 서버가 검사하고 화면이 그린다
export const CHAT_MAX_LENGTH = 100;
export const EMOTES = [
  { id: 'hi', name: '안녕' },
  { id: 'laugh', name: '크크' },
  { id: 'love', name: '좋아' },
  { id: 'wow', name: '헉' },
  { id: 'cry', name: '흑흑' },
  { id: 'angry', name: '부글' },
  { id: 'sweat', name: '아차' },
  { id: 'money', name: '대박' },
];

export const SETTING_LIMITS = {
  maxPlayers: { min: 2, max: 8, def: 8 },
  startMoney: { min: 100, max: 1000, def: 200 },
  maxRounds: { min: 5, max: 100, def: 30 },
};

export const BOARD_LABELS = { 32: '32칸 (빠르게)', 36: '36칸', 40: '40칸 (기본)' };

/** 보드와 주변 풍경의 테마. 2D·3D 보드가 같은 id를 쓴다 */
export const THEME_LABELS = Object.freeze({
  classic: '돈가스 식탁', city: '도시', beach: '바닷가', snow: '눈 마을', hanok: '한옥 마을', space: '우주 기지',
});
export const THEME_IDS = Object.freeze(Object.keys(THEME_LABELS));

export function normalizeSettings(input = {}) {
  const out = {};
  for (const [key, { min, max, def }] of Object.entries(SETTING_LIMITS)) {
    const n = Math.round(Number(input?.[key] ?? def));
    out[key] = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
  }
  const size = Number(input?.boardSize);
  out.boardSize = BOARD_SIZES.includes(size) ? size : DEFAULT_BOARD_SIZE;
  out.theme = THEME_IDS.includes(input?.theme) ? input.theme : THEME_IDS[0];
  out.monopolyWin = input?.monopolyWin === true;
  out.manualSell = input?.manualSell === true;
  return out;
}
