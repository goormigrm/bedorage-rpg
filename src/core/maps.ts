// 맵 레지스트리. 맵을 추가하려면 MAPS 에 항목 하나를 넣으면 로비·프리뷰·네트워크가 자동으로 인식한다.
// rows 는 **크기와 테두리**만 정한다. 안쪽 구조물은 map.ts 가 매 판 시드로 생성한다(gen).

export type MapId = 'studio' | 'yard' | 'garage' | 'crypt' | 'town1' | 'fields' | 'cave' | 'cathedral' | 'butchery' | 'town2' | 'forest' | 'swamp' | 'hollow' | 'nest' | 'town3' | 'sewer' | 'cistern' | 'ruins' | 'rite' | 'archive' | 'wardroom' | 'town4' | 'rift' | 'ashen' | 'pit' | 'maze' | 'stair' | 'throne'

/** 맵의 색 (지도 · 부스러기 · 땅에서 튄 빛). 3D 모습은 render3d/hd/look.ts */
export interface MapTheme {
  floor: number
  wall: number
  crate: number
  /** 하늘빛 색 (3D) */
  ambientColor: number
  /** hemi = 하늘빛 세기 · lantern = 플레이어마다 드는 등불 세기 */
  dark: { hemi: number; lantern: number }
}

/**
 * 길이 있는 던전 (2026-12-24 사용자: "초기에 네모난 맵으로 단순하게 만들었지만 이제 맵마다 테마가 확실하니까 길이 있는 던전처럼"):
 * 맵을 cols × rows 구역으로 나눠 구역마다 방 하나, 입구에서 출구까지 구불구불한 한 줄로 잇는다. 나머지는 모두 벽(숲 · 바위 · 건물 속)이다
 */
export interface PathGen {
  cols: number
  rows: number
  /** 길 폭 (칸 — 7 이상: 거대한 보스 몸이 드나든다) */
  road: number
  /** 방 크기 [작게, 크게] — 구역의 몇 할 */
  room: [number, number]
  /** 방 모양: blob 숲 · 굴처럼 울퉁불퉁 · rect 건물 · round 둥근 방 */
  shape: 'blob' | 'rect' | 'round'
  /** 이웃 길끼리 하나 더 잇는 비율 (둘러 가는 길) */
  loop?: number
  /** 큰 네모 방 네 귀퉁이에 기둥 */
  pillars?: boolean
  /** 볼거리(3 × 2 벽 덩어리 — 집 · 묘 · 회전목마) 수 */
  marks?: number
}

/**
 * 안쪽 구조물 생성 규칙.
 * - path: 길이 있는 던전 (PathGen)
 * - rooms: 영역을 재귀로 갈라 방과 문을 만든다 (실내, 통로 싸움)
 * - scatter: 벽 덩어리와 상자를 흩뿌린다 (야외, 트인 시야)
 * - pillars: 기둥을 격자로 세운다 (주차장, 일정한 엄폐)
 */
export interface MapGen {
  /** fixed = rows 를 그대로 쓴다 (마을처럼 손으로 짠 곳: '#' 벽 · 'c' 상자 · '.' 바닥) */
  style: 'path' | 'rooms' | 'scatter' | 'pillars' | 'fixed'
  path?: PathGen
  /** rooms = 분할 깊이 · scatter = 벽 덩어리 수 · pillars = 기둥 간격(타일) */
  density: number
  /** 상자 군집 수 (40x30 기준, 맵이 넓어지면 비례) */
  crates: number
  /** 흩어진 모래주머니 줄 수 (중앙 진지는 항상 별도로 생긴다) */
  sandbags: number
  /** scatter 벽 덩어리 최대 길이 */
  maxLen: number
  /** 중앙 모래주머니 진지 (기본 true). 던전에는 없다 */
  forts?: boolean
  /** 보스 방: 가운데 둥근 결투장(안은 비어 있다 · 출입구 여섯) + 둘레 밖은 빈 바닥 — 뼈대 · 상자 설정은 쓰지 않는다 (map.ts carveArena) */
  arena?: boolean
}

export interface MapDef {
  id: MapId
  name: string
  desc: string
  /** 크기·테두리 전용 (안쪽은 생성된다) */
  rows: string[]
  /** 인원과 상관없이 이 크기 그대로 (던전 층은 거울로 늘리지 않는다 — 대칭이면 던전 같지 않다) */
  fixedScale?: boolean
  /** 모닥불 자리 (2×2 장애물의 왼쪽 위 타일) — 마을 */
  fire?: [number, number]
  gen: MapGen
  theme: MapTheme
}

/**
 * 1막 마을 "순례자 야영지" (46×34, 손으로 짠 배치). 목책 안에 천막(벽)·수레(상자)·가운데 모닥불.
 * 나가는 문은 출발 광장에(world.ts 의 TOWNS 에 자리 좌표가 있다)
 */
function town1Rows(): string[] {
  const W = 46
  const H = 34
  const g: string[][] = []
  for (let y = 0; y < H; y++) g.push(Array.from({ length: W }, (_, x) => (x === 0 || y === 0 || x === W - 1 || y === H - 1 ? '#' : '.')))
  const box = (x0: number, y0: number, w: number, h: number, ch: string) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) g[y][x] = ch
  }
  // 목책 안쪽 모서리를 조금 막아 둥근 야영지처럼
  box(1, 1, 3, 3, '#')
  box(W - 4, 1, 3, 3, '#')
  box(1, H - 4, 3, 3, '#')
  box(W - 4, H - 4, 3, 3, '#')
  // 천막 (4×3) — 상인 · 대장장이 · 도박꾼 · 촌장 · 용병 대장 자리 곁
  box(8, 5, 4, 3, '#')
  box(20, 4, 5, 3, '#')
  box(32, 5, 4, 3, '#')
  box(8, 25, 4, 3, '#')
  box(32, 25, 5, 3, '#')
  // 수레 · 짐 더미
  box(15, 8, 2, 1, 'c')
  box(28, 9, 1, 2, 'c')
  box(14, 24, 2, 1, 'c')
  box(27, 26, 2, 1, 'c')
  box(39, 11, 1, 2, 'c')
  box(39, 21, 1, 2, 'c')
  // 모닥불 (2×2)
  box(22, 16, 2, 2, 'c')
  return g.map((r) => r.join(''))
}

/**
 * 막마다 다른 마을 (2026-10-08 퀄리티 2차 7단계 D4 — 전에는 네 마을이 1막 야영지 배치를 그대로 썼다).
 * 크기는 같다(46×34). 테두리에 붙은 벽 덩어리는 목책, 안쪽 덩어리는 천막(밝게: 숙소)으로 그려진다(world3d). 자리는 world.ts TOWNS.
 */
function townRows(cut: number, build: (box: (x0: number, y0: number, w: number, h: number, ch: string) => void) => void): string[] {
  const W = 46
  const H = 34
  const g: string[][] = []
  for (let y = 0; y < H; y++) g.push(Array.from({ length: W }, (_, x) => (x === 0 || y === 0 || x === W - 1 || y === H - 1 ? '#' : '.')))
  const box = (x0: number, y0: number, w: number, h: number, ch: string) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) g[y][x] = ch
  }
  box(1, 1, cut, cut, '#')
  box(W - 1 - cut, 1, cut, cut, '#')
  box(1, H - 1 - cut, cut, cut, '#')
  box(W - 1 - cut, H - 1 - cut, cut, cut, '#')
  build(box)
  return g.map((r) => r.join(''))
}

/** 2막 숲 가장자리 야영지: 숲이 왼쪽 위 · 오른쪽 아래를 먹어 들어온 빈터. 모닥불은 왼쪽 · 출구는 위(숲길) */
const town2Rows = () =>
  townRows(4, (box) => {
    box(1, 1, 10, 6, '#')
    box(1, 1, 5, 10, '#')
    box(35, 25, 10, 8, '#')
    box(40, 20, 5, 13, '#')
    box(13, 4, 5, 3, '#')
    box(27, 4, 4, 3, '#')
    box(7, 13, 4, 3, '#')
    box(9, 25, 4, 3, '#')
    box(30, 18, 5, 3, '#')
    box(20, 6, 2, 1, 'c')
    box(34, 9, 1, 2, 'c')
    box(6, 21, 2, 1, 'c')
    box(24, 27, 2, 1, 'c')
    box(38, 14, 1, 2, 'c')
    box(16, 16, 2, 2, 'c')
  })

/** 3막 수문 야영지: 가운데를 가르는 수로 둑 둘 사이의 다리 — 위는 장터 · 아래는 숙소. 출구는 오른쪽 아래 수문 */
const town3Rows = () =>
  townRows(3, (box) => {
    box(1, 14, 16, 2, '#')
    box(29, 14, 16, 2, '#')
    box(6, 5, 4, 3, '#')
    box(18, 4, 5, 3, '#')
    box(33, 5, 4, 3, '#')
    box(6, 24, 4, 3, '#')
    box(33, 24, 5, 3, '#')
    box(20, 27, 4, 3, '#')
    box(26, 9, 2, 1, 'c')
    box(12, 10, 1, 2, 'c')
    box(39, 19, 1, 2, 'c')
    box(13, 20, 2, 1, 'c')
    box(28, 22, 1, 2, 'c')
    box(22, 19, 2, 2, 'c')
  })

/** 4막 심연의 문: 위가 좁고 아래가 넓은 마지막 진지 — 모닥불은 위 가운데 · 출구는 아래 가운데(심연으로 내려가는 문길) */
const town4Rows = () =>
  townRows(3, (box) => {
    box(1, 1, 12, 8, '#')
    box(33, 1, 12, 8, '#')
    box(1, 27, 18, 6, '#')
    box(27, 27, 18, 6, '#')
    box(15, 3, 4, 3, '#')
    box(27, 3, 4, 3, '#')
    box(5, 12, 4, 3, '#')
    box(37, 12, 4, 3, '#')
    box(6, 21, 5, 3, '#')
    box(35, 21, 5, 3, '#')
    box(21, 4, 2, 1, 'c')
    box(14, 18, 1, 2, 'c')
    box(31, 18, 1, 2, 'c')
    box(20, 25, 1, 1, 'c')
    box(25, 25, 1, 1, 'c')
    box(22, 11, 2, 2, 'c')
  })

/** 길이 있는 던전 (상자 군집 수 · 길 모양) */
const path = (crates: number, p: PathGen): MapGen => ({ style: 'path', density: 0, crates, sandbags: 0, maxLen: 0, forts: false, path: p })

/** 테두리만 있는 빈 격자 (크기 정의용) */
export function frame(w: number, h: number): string[] {
  const rows: string[] = []
  for (let y = 0; y < h; y++) {
    rows.push(y === 0 || y === h - 1 ? '#'.repeat(w) : `#${'.'.repeat(w - 2)}#`)
  }
  return rows
}

export const MAPS: Record<MapId, MapDef> = {
  studio: {
    id: 'studio',
    name: '스튜디오',
    desc: '실내. 방과 복도로 갈려 있어 문 앞 싸움이 잦다.',
    rows: frame(40, 30),
    gen: { style: 'rooms', density: 4, crates: 8, sandbags: 1, maxLen: 6 },
    theme: {
      floor: 0xd8d3bf,
      wall: 0x5c6347, crate: 0x8c6a3e,
      ambientColor: 0x9aa48c,
      dark: { hemi: 1.7, lantern: 3 },
    },
  },
  yard: {
    id: 'yard',
    name: '마당',
    desc: '야외. 벽이 적고 상자·모래주머니로 엄폐한다. 시야가 트여 저격이 강하다.',
    rows: frame(40, 30),
    gen: { style: 'scatter', density: 7, crates: 14, sandbags: 2, maxLen: 5 },
    theme: {
      floor: 0x9fb26a,
      wall: 0x6e6a60, crate: 0xa87b45,
      ambientColor: 0x8fb0c8,
      dark: { hemi: 1.7, lantern: 3 },
    },
  },
  crypt: {
    id: 'crypt',
    name: '지하 묘지',
    desc: '무너진 성당 아래. 방과 복도마다 굶주린 것들이 잠들어 있다.',
    rows: frame(92, 68),
    fixedScale: true,
    gen: path(6, { cols: 5, rows: 4, road: 7, room: [0.6, 0.85], shape: 'rect', loop: 0.4 }),
    theme: {
      // 젖은 돌바닥 · 이끼 낀 벽 · 달빛 같은 푸른 기운. 따뜻한 빛은 플레이어의 등불뿐
      floor: 0x3a3631,
      // crate = 돌 관·무너진 돌무더기 (갈색 나무 상자는 어둠 속에서 새까만 덩어리로 보였다)
      wall: 0x4b463f, crate: 0x77706a,
      ambientColor: 0x4a4868,
      dark: { hemi: 0.5, lantern: 2.6 },
    },
  },
  // ---------------- 1막 무너진 성당 (GUIDE 5.1) ----------------
  town1: {
    id: 'town1',
    name: '순례자 야영지',
    desc: '성당 아래에서 도망쳐 나온 사람들의 야영지. 모닥불만이 밤을 버틴다.',
    rows: town1Rows(),
    fixedScale: true,
    fire: [22, 16],
    gen: { style: 'fixed', density: 0, crates: 0, sandbags: 0, maxLen: 0, forts: false },
    theme: {
      floor: 0x6a5d4a,
      wall: 0x4a3a2a, crate: 0x6e5236,
      ambientColor: 0x8a8498,
      // 마을은 안전지대라 훤하게 (2026-09-19 — 시야 밖 어둠 0.8 이면 등불 둘레만 보여 마을이 비어 보였다)
      dark: { hemi: 1.3, lantern: 2.8 },
    },
  },
  fields: {
    id: 'fields',
    name: '핏빛 들판',
    desc: '야영지 밖 들판. 마른 풀과 무너진 돌담 사이로 시체들이 떼 지어 떠돈다.',
    rows: frame(92, 69),
    fixedScale: true,
    gen: path(6, { cols: 4, rows: 3, road: 10, room: [0.72, 0.9], shape: 'blob', loop: 0.5, marks: 4 }),
    theme: {
      floor: 0x3a3428,
      wall: 0x49443c, crate: 0x5a534a,
      ambientColor: 0x464a5a,
      dark: { hemi: 0.85, lantern: 2.6 },
    },
  },
  cave: {
    id: 'cave',
    name: '굶주린 굴',
    desc: '들판 옆 바위굴. 좁고 굽은 굴마다 굶주린 것들이 웅크리고 있다.',
    rows: frame(68, 52),
    fixedScale: true,
    gen: path(4, { cols: 3, rows: 3, road: 7, room: [0.6, 0.85], shape: 'blob', loop: 0.3 }),
    theme: {
      floor: 0x3a3026,
      wall: 0x4a3b2c, crate: 0x6a5a48,
      ambientColor: 0x4a3e38,
      dark: { hemi: 0.45, lantern: 2.6 },
    },
  },
  cathedral: {
    id: 'cathedral',
    name: '무너진 성당',
    desc: '종이 멈춘 성당. 줄지은 기둥 사이로 해골 궁수들이 겨눈다.',
    rows: frame(80, 58),
    fixedScale: true,
    gen: path(5, { cols: 3, rows: 3, road: 8, room: [0.68, 0.88], shape: 'rect', loop: 0.4, pillars: true }),
    theme: {
      floor: 0x3c3a40,
      wall: 0x4e4a55, crate: 0x6b6470,
      ambientColor: 0x4a4868,
      dark: { hemi: 0.5, lantern: 2.6 },
    },
  },
  butchery: {
    id: 'butchery',
    name: '도살장',
    desc: '피 냄새가 가장 짙은 곳. 갈고리에 걸린 것들 사이로 무언가 칼을 간다.',
    rows: frame(44, 34),
    fixedScale: true,
    gen: { style: 'rooms', density: 3, crates: 6, sandbags: 0, maxLen: 4, forts: false, arena: true },
    theme: {
      floor: 0x3a2c28,
      wall: 0x4b3530, crate: 0x6a4a40,
      ambientColor: 0x503838,
      dark: { hemi: 0.45, lantern: 2.6 },
    },
  },
  // ---------------- 2막 안개 숲 ----------------
  town2: {
    id: 'town2',
    name: '숲 가장자리 야영지',
    desc: '안개 숲 어귀의 사냥꾼 야영지. 늑대 울음이 밤새 목책을 두드린다.',
    rows: town2Rows(),
    fixedScale: true,
    fire: [16, 16],
    gen: { style: 'fixed', density: 0, crates: 0, sandbags: 0, maxLen: 0, forts: false },
    theme: {
      floor: 0x56603f,
      wall: 0x3e3424, crate: 0x5e4a30,
      ambientColor: 0x7e9488,
      dark: { hemi: 1.25, lantern: 2.8 },
    },
  },
  forest: {
    id: 'forest',
    name: '안개 숲',
    desc: '빽빽한 전나무 사이로 길이 갈라지고, 안개 너머에서 무언가 따라온다.',
    rows: frame(94, 70),
    fixedScale: true,
    gen: path(5, { cols: 4, rows: 4, road: 8, room: [0.6, 0.9], shape: 'blob', loop: 0.4, marks: 4 }),
    theme: {
      floor: 0x3a4430,
      wall: 0x2a3a26, crate: 0x5e6458,
      ambientColor: 0x506a60,
      dark: { hemi: 1.0, lantern: 2.6 },
    },
  },
  swamp: {
    id: 'swamp',
    name: '포자 늪',
    desc: '사람 키만 한 버섯이 늪을 덮었다. 포자가 안개처럼 떠다닌다.',
    rows: frame(84, 62),
    fixedScale: true,
    gen: path(5, { cols: 4, rows: 3, road: 8, room: [0.65, 0.9], shape: 'blob', loop: 0.6, marks: 3 }),
    theme: {
      floor: 0x33402e,
      wall: 0x2e3e2a, crate: 0x7a6a8a,
      ambientColor: 0x4a6a58,
      dark: { hemi: 0.95, lantern: 2.6 },
    },
  },
  hollow: {
    id: 'hollow',
    name: '버섯 동굴',
    desc: '뿌리가 천장을 뚫고 내려온 굴. 빛나는 버섯이 길을 밝힌다.',
    rows: frame(80, 58),
    fixedScale: true,
    gen: path(4, { cols: 4, rows: 3, road: 7, room: [0.6, 0.85], shape: 'blob', loop: 0.3 }),
    theme: {
      floor: 0x2e2a26,
      wall: 0x3a3428, crate: 0x5a4a6a,
      ambientColor: 0x3a4a44,
      dark: { hemi: 0.5, lantern: 2.6 },
    },
  },
  nest: {
    id: 'nest',
    name: '거미 둥지',
    desc: '숲의 심장은 거미줄로 덮여 있다. 알을 품은 여왕이 실을 당기며 기다린다.',
    rows: frame(48, 38),
    fixedScale: true,
    gen: { style: 'rooms', density: 3, crates: 6, sandbags: 0, maxLen: 4, forts: false, arena: true },
    theme: {
      floor: 0x2a2a2a,
      wall: 0x3a3a38, crate: 0xc8c8c0,
      ambientColor: 0x44444e,
      dark: { hemi: 0.5, lantern: 2.6 },
    },
  },
  // ---------------- 3막 잠긴 지하도 (누런 등불) ----------------
  town3: {
    id: 'town3',
    name: '수문 야영지',
    desc: '지하도로 내려가는 수문 옆 야영지. 누런 등불 아래 물 떨어지는 소리만 들린다.',
    rows: town3Rows(),
    fixedScale: true,
    fire: [22, 19],
    gen: { style: 'fixed', density: 0, crates: 0, sandbags: 0, maxLen: 0, forts: false },
    theme: {
      floor: 0x686052,
      wall: 0x4a4238, crate: 0x6a5a40,
      ambientColor: 0xa09078,
      dark: { hemi: 1.3, lantern: 2.8 },
    },
  },
  sewer: {
    id: 'sewer',
    name: '잠긴 수로',
    desc: '도시의 물길이 흐르던 굽은 굴. 방패를 든 것들이 줄지어 거슬러 올라온다.',
    rows: frame(90, 64),
    fixedScale: true,
    gen: path(6, { cols: 5, rows: 3, road: 8, room: [0.6, 0.8], shape: 'rect', loop: 0.6 }),
    theme: {
      floor: 0x3a3a32,
      wall: 0x4e4a3e, crate: 0x6a6250,
      ambientColor: 0x5a5444,
      dark: { hemi: 0.65, lantern: 2.7 },
    },
  },
  cistern: {
    id: 'cistern',
    name: '저수조',
    desc: '고인 물이 부글거리는 저수조. 벽마다 산이 흘러내린다.',
    rows: frame(70, 51),
    fixedScale: true,
    gen: path(4, { cols: 3, rows: 3, road: 7, room: [0.75, 0.9], shape: 'round', loop: 0.4 }),
    theme: {
      floor: 0x34382c,
      wall: 0x444a38, crate: 0x5a6a48,
      ambientColor: 0x4e5a40,
      dark: { hemi: 0.6, lantern: 2.6 },
    },
  },
  ruins: {
    id: 'ruins',
    name: '무너진 시장',
    desc: '도시 밑에 묻힌 옛 시장. 무너진 기둥 사이로 방패가 줄지어 섰다.',
    rows: frame(88, 64),
    fixedScale: true,
    gen: path(7, { cols: 4, rows: 3, road: 9, room: [0.7, 0.9], shape: 'rect', loop: 0.6, pillars: true }),
    theme: {
      floor: 0x403a30,
      wall: 0x564c3e, crate: 0x74644a,
      ambientColor: 0x5e5444,
      dark: { hemi: 0.7, lantern: 2.7 },
    },
  },
  rite: {
    id: 'rite',
    name: '의식의 회랑',
    desc: '검은 사제들이 의식을 올리던 회랑. 촛불 사이로 쓰러진 것들이 다시 일어난다.',
    rows: frame(82, 58),
    fixedScale: true,
    gen: path(5, { cols: 4, rows: 3, road: 8, room: [0.65, 0.85], shape: 'rect', loop: 0.4, pillars: true }),
    theme: {
      floor: 0x3a3438,
      wall: 0x4e4448, crate: 0x6a5a60,
      ambientColor: 0x564a4e,
      dark: { hemi: 0.55, lantern: 2.6 },
    },
  },
  archive: {
    id: 'archive',
    name: '봉인된 문서고',
    desc: '의식의 기록을 봉인해 둔 방들. 누군가 봉인을 뜯었다.',
    rows: frame(80, 58),
    fixedScale: true,
    gen: path(6, { cols: 4, rows: 3, road: 7, room: [0.65, 0.85], shape: 'rect', loop: 0.5 }),
    theme: {
      floor: 0x3c3630,
      wall: 0x50463a, crate: 0x6e5a40,
      ambientColor: 0x5a5040,
      dark: { hemi: 0.55, lantern: 2.6 },
    },
  },
  wardroom: {
    id: 'wardroom',
    name: '관리인의 방',
    desc: '지하도의 모든 문 열쇠가 걸린 방. 열쇠 꾸러미가 짤랑거린다.',
    rows: frame(46, 36),
    fixedScale: true,
    gen: { style: 'rooms', density: 3, crates: 6, sandbags: 0, maxLen: 4, forts: false, arena: true },
    theme: {
      floor: 0x3a3430,
      wall: 0x4e443a, crate: 0x6a5846,
      ambientColor: 0x5a4a3a,
      dark: { hemi: 0.5, lantern: 2.6 },
    },
  },
  // ---------------- 4막 심연 (붉은 균열) ----------------
  town4: {
    id: 'town4',
    name: '심연의 문',
    desc: '심연으로 내려가는 문 앞의 마지막 야영지. 문틈으로 붉은 빛이 샌다.',
    rows: town4Rows(),
    fixedScale: true,
    fire: [22, 11],
    gen: { style: 'fixed', density: 0, crates: 0, sandbags: 0, maxLen: 0, forts: false },
    theme: {
      floor: 0x6a5850,
      wall: 0x4a3230, crate: 0x6a4a3a,
      ambientColor: 0xa07870,
      dark: { hemi: 1.3, lantern: 2.7 },
    },
  },
  rift: {
    id: 'rift',
    name: '불타는 균열',
    desc: '땅이 갈라져 불을 토하는 벌판. 균열 사이로 그림자가 미끄러진다.',
    rows: frame(94, 70),
    fixedScale: true,
    gen: path(6, { cols: 4, rows: 3, road: 9, room: [0.7, 0.9], shape: 'blob', loop: 0.5, marks: 3 }),
    theme: {
      floor: 0x3a2c28,
      wall: 0x4e3430, crate: 0x6a3a2a,
      ambientColor: 0x5a3430,
      dark: { hemi: 0.85, lantern: 2.7 },
    },
  },
  ashen: {
    id: 'ashen',
    name: '재의 들판',
    desc: '하늘에서 재가 내리는 들판. 포격 악마들이 불덩이를 쏘아 올린다.',
    rows: frame(96, 70),
    fixedScale: true,
    gen: path(6, { cols: 4, rows: 3, road: 10, room: [0.72, 0.9], shape: 'blob', loop: 0.5, marks: 4 }),
    theme: {
      floor: 0x3a3434,
      wall: 0x4a4040, crate: 0x5a4a48,
      ambientColor: 0x5a4444,
      dark: { hemi: 0.85, lantern: 2.7 },
    },
  },
  pit: {
    id: 'pit',
    name: '끓는 구덩이',
    desc: '바닥이 끓는 굴. 벽마다 붉은 불빛이 번진다.',
    rows: frame(70, 51),
    fixedScale: true,
    gen: path(4, { cols: 3, rows: 3, road: 7, room: [0.7, 0.9], shape: 'round', loop: 0.4 }),
    theme: {
      floor: 0x3a2a24,
      wall: 0x4e3028, crate: 0x6a3a28,
      ambientColor: 0x5a302a,
      dark: { hemi: 0.6, lantern: 2.7 },
    },
  },
  maze: {
    id: 'maze',
    name: '그림자 미궁',
    desc: '벽이 숨을 쉬는 미궁. 모퉁이마다 그림자가 기다린다.',
    rows: frame(82, 60),
    fixedScale: true,
    gen: path(5, { cols: 5, rows: 4, road: 7, room: [0.6, 0.8], shape: 'rect', loop: 0.7 }),
    theme: {
      floor: 0x322c34,
      wall: 0x443a48, crate: 0x5a4a60,
      ambientColor: 0x4a3a50,
      dark: { hemi: 0.55, lantern: 2.7 },
    },
  },
  stair: {
    id: 'stair',
    name: '군주의 계단',
    desc: '끝없이 아래로 이어지는 계단 회랑. 기둥마다 불꽃이 매달렸다.',
    rows: frame(82, 58),
    fixedScale: true,
    gen: path(5, { cols: 3, rows: 3, road: 9, room: [0.65, 0.85], shape: 'rect', loop: 0, pillars: true }),
    theme: {
      floor: 0x3a2c2c,
      wall: 0x4e3434, crate: 0x6a4040,
      ambientColor: 0x5a3434,
      dark: { hemi: 0.55, lantern: 2.7 },
    },
  },
  throne: {
    id: 'throne',
    name: '심연의 옥좌',
    desc: '종이 처음 울린 곳. 옥좌 위에서 군주가 눈을 뜬다.',
    rows: frame(50, 40),
    fixedScale: true,
    gen: { style: 'pillars', density: 3, crates: 4, sandbags: 0, maxLen: 3, forts: false, arena: true },
    theme: {
      floor: 0x3a2828,
      wall: 0x503030, crate: 0x6a3a30,
      ambientColor: 0x603030,
      dark: { hemi: 0.6, lantern: 2.7 },
    },
  },
  garage: {
    id: 'garage',
    name: '주차장',
    desc: '지하 주차장. 기둥이 줄지어 서 있어 숨었다 나오는 싸움이 된다.',
    rows: frame(44, 28),
    gen: { style: 'pillars', density: 5, crates: 10, sandbags: 2, maxLen: 4 },
    theme: {
      floor: 0x8f9298,
      wall: 0x4a4d54, crate: 0x8a6a3c,
      ambientColor: 0x7d8894,
      dark: { hemi: 1.7, lantern: 3 },
    },
  },
}

export const MAP_LIST: MapDef[] = Object.values(MAPS)
/** 던전 층 (M1 은 지하 묘지 하나). 덕의 맵 셋은 생성기 시험용으로 남겨 둔다 */
export const DEFAULT_MAP: MapId = 'crypt'

export function isMapId(s: string): s is MapId {
  return s in MAPS
}

// ---------- 인원별 맵 확장 ----------
// 2명 = 원본, 3명 = 가로 2배(거울), 4명 = 가로·세로 2배(4배). 거울로 붙이므로 어느 쪽에서 시작해도 공평하다.
// 이음새는 테두리 벽을 한 줄 빼고 붙여 열린 통로가 된다.

export type MapScale = 1 | 2 | 4

export function scaleForPlayers(n: number): MapScale {
  // 사람이 많을수록 넓게. 5~6명도 4배를 쓴다(그 이상 배율은 없다)
  return n >= 4 ? 4 : n === 3 ? 2 : 1
}

export function isMapScale(v: number): v is MapScale {
  return v === 1 || v === 2 || v === 4
}

export function expandRows(rows: string[], scale: MapScale): string[] {
  if (scale === 1) return rows
  const mirrorX = (r: string) => {
    const inner = r.slice(0, -1)
    return inner + inner.split('').reverse().join('')
  }
  let out = rows.map(mirrorX)
  if (scale === 4) {
    const top = out.slice(0, -1)
    out = [...top, ...[...top].reverse()]
  }
  return out
}
