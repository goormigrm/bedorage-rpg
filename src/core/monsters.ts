// 몬스터 정의표. 수치는 틱(60Hz)·px 단위. 겉모습은 render3d/monsters3d.ts 가 kind 로 고른다.
// 분위기는 디아블로·다키스트 던전풍 고딕 호러(2026-09-18 사용자 결정) — 이름도 그쪽으로.
//
// 원형(archetype)이 행동을 정하고, 수치가 난이도를 정한다. 지역이 바뀌면 원형은 같고 겉모습·수치만 바꾼다(PLAN 5.3).

import { angleDiff, atan2A } from './fixedmath'
import type { WeaponId } from './weapons'

export type MonsterKindId = 'ghoul' | 'archer' | 'bloater' | 'butcher' | 'goblin' | 'wolf' | 'spider' | 'shaman' | 'queen' | 'shield' | 'necro' | 'spitter' | 'warden' | 'shade' | 'demon' | 'lord' | 'gunner' | 'hunter' | 'trooper' | 'sniper'

/** 공격 방식. melee = 예고 뒤 부채꼴 · ranged = 예고 뒤 느린 투사체 · explode = 붙으면 부풀었다가 터짐 */
export type Attack = 'melee' | 'ranged' | 'explode' | 'flee' | 'heal' | 'lob'

/** 보스 특수 패턴 (MS_CHASE 에서 특수 재사용 대기 scd 가 0 이면) */
export type Special = 'charge' | 'queen' | 'raise' | 'warden' | 'blink' | 'lord'

export interface MonsterDef {
  id: MonsterKindId
  /** 배열 순서 = GameState 의 kind 번호 (바꾸면 안 된다 — 스냅샷에 번호로 들어간다) */
  idx: number
  name: string
  hp: number
  /** px/tick */
  speed: number
  /** 몸 반지름 px */
  r: number
  attack: Attack
  dmg: number
  /**
   * 공격 거리. melee = 몸 가장자리끼리의 틈(px), ranged = 쏘기 시작하는 거리,
   * explode = 부풀기 시작하는 거리(중심 사이)
   */
  range: number
  /** 예고(휘두르기 전 · 조준 · 부풀기) 틱. 이 동안 구르면 피한다 */
  windup: number
  /** 공격 뒤 멈춰 있는 틱 */
  recover: number
  /** 다음 공격까지 틱 */
  cooldown: number
  /** melee 부채꼴 반각 (1024 단위) */
  arc?: number
  /** ranged: 투사체 속도·수명·반지름 */
  shotSpeed?: number
  shotLife?: number
  shotR?: number
  /** ranged: 이만큼 떨어져 쏘려고 한다 (너무 붙으면 물러선다) */
  keepDist?: number
  /** explode: 폭발 반경 · lob: 있으면 산성 웅덩이 대신 이 반경의 폭발 예고(ZONE_FUSE) */
  blast?: number
  /** 넉백 저항 0..1 (1 이면 안 밀린다) */
  knockRes: number
  /** 쓰러뜨리면 떨어지는 회복 구슬 확률 */
  globe: number
  /** 경험치 */
  xp: number
  /** 쓰러뜨렸을 때 파티원마다 전리품이 떨어질 확률 (개인 전리품 — 각자 굴린다) */
  loot: number
  /** 보스: 화면 위 체력 바 · 무리에 섞이지 않는다 */
  boss?: boolean
  /** 보스 특수 패턴 */
  special?: Special
  /** ranged: 맞으면 이만큼(틱) 느려진다 (거미줄 — 다리 부상과 같은 0.7배) */
  shotSlow?: number
  /** 투사체 색 (기본 붉은빛) */
  shotColor?: number
  /** heal: 한 번에 주위 동료 체력의 이 비율을 채운다 (반경 = range) */
  heal?: number
  /** 방패: 정면 ±guard(1024 단위)에서 온 탄은 막는다 (GUARD.mult 만 들어간다) */
  guard?: number
  /** 정예가 됐을 때의 체력 배율 (없으면 ELITE.hp). 주술사처럼 **먼저 잡아야 하는** 것은 낮게 둔다 */
  eliteHp?: number
  /**
   * ranged 총잡이: weapon = 소리 · 그림의 무기(weapons.ts) · pellets = 한 번에 부채꼴로 나가는 탄(산탄) · spread = 퍼짐(1024 단위 — 산탄은 부채꼴 너비,
   * 아니면 한 발마다 흔들림) · burst = 한 번 예고에 이어 쏘는 발 수 · gap = 그 사이 틱(있으면 레벨이 오를수록 한 발씩 는다 — gunBurst)
   */
  gun?: { weapon: WeaponId; pellets?: number; spread?: number; burst?: number; gap?: number }
}

const deg = (d: number) => Math.round((d / 360) * 1024)

/**
 * 첫 세 원형. 체력은 소총(23)으로 구울 세 발 · 궁수 세 발 · 시체 여섯 발.
 * 구울은 사람(3.2)보다 조금 느린 2.7 — 걸어서는 겨우 떨어지고, 달리기·구르기로 벌린다.
 * 2026-09-18 첫 계측: 구울 2.3·피해 14 · 궁수 예고 36 이면 보통 봇 혼자 2분 19초에 106마리를 다 잡고 한 번도 안 쓰러졌다 → 올렸다.
 */
export const MONSTER_LIST: MonsterDef[] = [
  {
    id: 'ghoul', idx: 0, name: '구울',
    hp: 60, speed: 2.7, r: 13,
    attack: 'melee', dmg: 16, range: 14, windup: 14, recover: 22, cooldown: 36, arc: deg(70),
    knockRes: 0, globe: 0.05, xp: 6, loot: 0.07,
  },
  {
    // 해골 궁수: 멀리서 느린 화살. 예고(조준선) 동안 옆으로 비키면 빗나간다
    id: 'archer', idx: 1, name: '해골 궁수',
    hp: 50, speed: 1.7, r: 12,
    attack: 'ranged', dmg: 15, range: 330, windup: 30, recover: 26, cooldown: 80,
    shotSpeed: 5.8, shotLife: 72, shotR: 7, keepDist: 210,
    knockRes: 0.2, globe: 0.06, xp: 8, loot: 0.09,
  },
  {
    // 부푼 시체: 느리게 다가와 붙으면 부풀었다가 터진다. 쓰러뜨려도 터진다(약하게) — 멀리서 잡거나, 몬스터 무리 속에서 터뜨린다
    id: 'bloater', idx: 2, name: '부푼 시체',
    hp: 130, speed: 1.5, r: 16,
    attack: 'explode', dmg: 55, range: 62, windup: 45, recover: 0, cooldown: 0, blast: 88,
    knockRes: 0.6, globe: 0.12, xp: 10, loot: 0.14,
  },
  {
    // 보스 — 도살자: 붙으면 큰 칼질(±90°). 패턴 돌진 · 회전 베기 · 갈고리 (절반 아래 고기 비) — BOSS_PLANS
    id: 'butcher', idx: 3, name: '도살자',
    // 체력: 패턴을 여러 바퀴 보도록 (2026-09-23 — 전에는 넷이 6초 만에 잡아 패턴을 한 번도 못 봤다 · tools/bossfight.ts)
    hp: 9000, speed: 2.1, r: 24,
    attack: 'melee', dmg: 42, range: 20, windup: 26, recover: 34, cooldown: 55, arc: deg(90),
    knockRes: 0.92, globe: 1, xp: 240, loot: 1, boss: true, special: 'charge',
  },
  {
    // 보물 고블린 (디아블로 3): 싸우지 않고 **도망친다** — 뛰면서 골드를 흘리고, 20초 안에 못 잡으면 문을 열고 사라진다.
    // 잡으면 전리품 분수 (골드 여덟 · 아이템 셋 · 물약)
    id: 'goblin', idx: 4, name: '보물 고블린',
    hp: 260, speed: 3.0, r: 12,
    attack: 'flee', dmg: 0, range: 0, windup: 0, recover: 0, cooldown: 0,
    knockRes: 0.3, globe: 0.3, xp: 30, loot: 0,
  },
  // ---------------- 2막 안개 숲 ----------------
  {
    // 늑대: 빠르고 약하다. 떼로 둘러싼다 — 달리기만으로는 못 떨친다(사람 3.2 · 늑대 3.3). 구르기·넉백으로 벌린다
    id: 'wolf', idx: 5, name: '굶주린 늑대',
    hp: 48, speed: 3.3, r: 12,
    attack: 'melee', dmg: 11, range: 12, windup: 10, recover: 18, cooldown: 30, arc: deg(60),
    knockRes: 0, globe: 0.04, xp: 5, loot: 0.1,
  },
  {
    // 독거미: 거미줄을 뱉는다 — 맞으면 3초 느려진다. 늑대와 같이 나오면 위험하다
    id: 'spider', idx: 6, name: '독거미',
    hp: 58, speed: 2.3, r: 12,
    attack: 'ranged', dmg: 9, range: 300, windup: 26, recover: 22, cooldown: 90,
    shotSpeed: 5.2, shotLife: 70, shotR: 9, keepDist: 190, shotSlow: 180, shotColor: 0xd8f0c8,
    knockRes: 0.1, globe: 0.06, xp: 7, loot: 0.12,
  },
  {
    // 버섯 주술사: 싸우지 않고 무리 뒤에서 다친 동료를 고친다(주위 동료 체력 25%, 초록 고리). 먼저 잡아라
    id: 'shaman', idx: 7, name: '버섯 주술사',
    hp: 85, speed: 1.8, r: 14,
    // 2026-09-20: 자기 자신·다른 주술사는 못 고친다(sim.resolveAttack). 회복도 25% → 14% · 2.5초 → 3.2초로 내렸다.
    // 정예가 되어도 체력은 2.5배만 (힐러가 단단하기까지 하면 먼저 잡으라는 뜻이 사라진다)
    attack: 'heal', dmg: 0, range: 230, windup: 40, recover: 30, cooldown: 190, keepDist: 260, heal: 0.14, eliteHp: 2.5,
    knockRes: 0.2, globe: 0.1, xp: 12, loot: 0.18,
  },
  {
    // 보스 — 거미 여왕: 가까우면 물기. 패턴 거미줄 부채 · 도약 · 새끼 부르기 · 독 안개 — BOSS_PLANS
    id: 'queen', idx: 8, name: '거미 여왕',
    hp: 13000, speed: 1.9, r: 26,
    attack: 'melee', dmg: 38, range: 18, windup: 22, recover: 30, cooldown: 50, arc: deg(60),
    shotSpeed: 5, shotLife: 84, shotR: 9, shotSlow: 150, shotColor: 0xd8f0c8,
    knockRes: 0.95, globe: 1, xp: 300, loot: 1, boss: true, special: 'queen',
  },
  // ---------------- 3막 잠긴 지하도 ----------------
  {
    // 방패병: 큰 방패로 앞을 막는다(정면 ±50° 에서 온 탄은 40% 만). 방패가 무거워 **천천히 돈다**(GUARD.turn) — 옆·뒤로 돌아 들어가거나,
    // 폭발·스킬·근접으로 친다. 잠들어 있을 땐 못 막는다.
    // D7 계측(2026-09-18): 피해 24 · 간격 44 · 속도 2.1 · 15% 면 보통 봇이 무너진 시장에서 76번 죽고 우두머리를 20분에 못 잡았다.
    // 무리를 늘린 뒤에도 3막 받은 피해의 50~90% 가 방패병이었다 → 피해 12 · 막힌 탄 40%
    id: 'shield', idx: 9, name: '방패병',
    hp: 110, speed: 1.8, r: 15,
    attack: 'melee', dmg: 12, range: 14, windup: 22, recover: 30, cooldown: 60, arc: deg(70), guard: deg(50),
    knockRes: 0.7, globe: 0.08, xp: 12, loot: 0.14,
  },
  {
    // 강령술사: 멀리서 보랏빛 저주탄 · 6초마다 구울 둘을 일으킨다(무리에 여섯까지). 먼저 잡아라
    id: 'necro', idx: 10, name: '강령술사',
    hp: 95, speed: 1.7, r: 13,
    attack: 'ranged', dmg: 14, range: 320, windup: 30, recover: 26, cooldown: 100,
    shotSpeed: 4.6, shotLife: 80, shotR: 8, keepDist: 250, shotColor: 0xb07aff,
    knockRes: 0.2, globe: 0.1, xp: 15, loot: 0.2, special: 'raise',
  },
  {
    // 산성 토사꾼: 조준한 자리에 산을 뱉는다(예고 원 — 그 안에서 비켜라) → 3초 동안 산성 웅덩이(밟고 있으면 계속 다친다)
    id: 'spitter', idx: 11, name: '산성 토사꾼',
    hp: 120, speed: 1.6, r: 15,
    attack: 'lob', dmg: 6, range: 300, windup: 36, recover: 30, cooldown: 130, keepDist: 220,
    knockRes: 0.4, globe: 0.1, xp: 13, loot: 0.16,
  },
  {
    // 보스 — 관리인: 지하도의 문지기. 쇠곤봉 휘두르기. 패턴 앞뒤 휘두르기 · 내려찍기 · 충격파 십자 · 방패병 (절반 아래 여진) — BOSS_PLANS
    id: 'warden', idx: 12, name: '관리인',
    // 체력 15000 → 12000 (2026-09-24 사용자: "3막 관리인이 너무 어렵다")
    hp: 12000, speed: 2.0, r: 26,
    attack: 'melee', dmg: 46, range: 20, windup: 26, recover: 32, cooldown: 55, arc: deg(90),
    knockRes: 0.95, globe: 1, xp: 380, loot: 1, boss: true, special: 'warden',
  },
  // ---------------- 4막 심연 ----------------
  {
    // 그림자: 떨어진 표적의 **등 뒤로 순간이동**(예고: 나타날 자리에 보랏빛 원)하고 곧장 할퀸다. 멀리 도망쳐도 소용없다
    // D7 계측: 피해 20 · 떼 5~7 · 4초마다면 그림자 미궁에서 보통 봇 혼자 16~23번 죽었다(받은 피해의 57~66%) → 피해 14 · 6초
    id: 'shade', idx: 13, name: '그림자',
    hp: 90, speed: 2.6, r: 13,
    attack: 'melee', dmg: 14, range: 12, windup: 12, recover: 20, cooldown: 34, arc: deg(70),
    knockRes: 0.1, globe: 0.06, xp: 13, loot: 0.16, special: 'blink',
  },
  {
    // 포격 악마: 멀리서 불덩이를 쏘아 올린다 → 떨어질 자리에 붉은 원이 차오르다 터진다(두 번 예고 — 원 밖으로)
    id: 'demon', idx: 14, name: '포격 악마',
    hp: 170, speed: 1.7, r: 17,
    // D7 계측: 피해 34 · 폭발 예고 46틱이면 재의 들판 받은 피해의 91% 가 불덩이였다 → 26 · 56틱
    attack: 'lob', dmg: 26, range: 380, windup: 22, recover: 30, cooldown: 120, keepDist: 280, blast: 72,
    knockRes: 0.6, globe: 0.12, xp: 18, loot: 0.2,
  },
  {
    // 최종 보스 — 심연의 군주: 휘두르기. 패턴 불꽃 고리 · 불비 · 심연 광선 → 그림자 · 지옥불 — BOSS_PLANS.
    // 체력 2/3 · 1/3 에서 분노 — 그림자를 부르고, 마지막 단계는 빨라지고 더 자주 쓴다
    id: 'lord', idx: 15, name: '심연의 군주',
    // 체력 24000 → 16800 (2026-09-24 사용자: "마지막 보스 피통은 지금의 70% 정도면 된다") → 13000 · 평타 55 → 42
    // (2026-10-25 사용자: "4막 보스는 아예 못 깨겠다" — 받은 피해의 46% 가 평타 · 불꽃 탄이었다. 싸움이 짧아지면 즉사기도 덜 나온다)
    hp: 13000, speed: 2.1, r: 30,
    attack: 'melee', dmg: 42, range: 22, windup: 24, recover: 30, cooldown: 50, arc: deg(100),
    shotSpeed: 4.2, shotLife: 110, shotR: 9, shotColor: 0xff6a2a,
    knockRes: 0.97, globe: 1, xp: 500, loot: 1, boss: true, special: 'lord',
  },
  // ---------------- 총잡이 (2026-10-17 사용자: "캐릭터들은 총을 쏘는데 몬스터는 범위 마법 · 근접이 많다 — 몬스터도 다양한 총을") ----------------
  // 막마다 하나씩 들어온다(world.ts 무리 틀) · 궁수처럼 예고(빨간 조준선) 동안 선 밖으로 비키면 빗나간다 · 탄은 화살보다 빠르고 작다.
  // 레벨이 오르면 피해(levelPow)에 더해 연사가 빨라지고(gunCooldown) · 끊어 쏘는 총은 12레벨마다 한 발 더(gunBurst)
  {
    // 해골 소총수 (1막 ~): 소총 — 빠른 탄 한 발 (13레벨부터 두 발)
    id: 'gunner', idx: 16, name: '해골 소총수',
    hp: 52, speed: 1.7, r: 12,
    attack: 'ranged', dmg: 10, range: 320, windup: 26, recover: 18, cooldown: 70,
    shotSpeed: 9, shotLife: 44, shotR: 5, keepDist: 220, shotColor: 0xffc04a,
    knockRes: 0.2, globe: 0.06, xp: 8, loot: 0.09,
    gun: { weapon: 'rifle', burst: 1, gap: 10 },
  },
  {
    // 사냥꾼 구울 (2막 ~): 산탄총 — 다가와서 다섯 발을 부채꼴로. 멀면 흩어져 덜 맞는다
    id: 'hunter', idx: 17, name: '사냥꾼 구울',
    hp: 88, speed: 2.2, r: 13,
    attack: 'ranged', dmg: 6, range: 230, windup: 28, recover: 24, cooldown: 100,
    shotSpeed: 8, shotLife: 32, shotR: 4, keepDist: 140, shotColor: 0xffa040,
    knockRes: 0.2, globe: 0.07, xp: 9, loot: 0.11,
    gun: { weapon: 'shotgun', pellets: 5, spread: deg(34) },
  },
  {
    // 지하도 경비병 (3막 ~): 기관단총 — 조준한 자리로 세 발을 끊어 쏜다(25레벨부터 다섯 발). 첫 예고선 밖으로 비키면 다 빗나간다
    id: 'trooper', idx: 18, name: '지하도 경비병',
    hp: 100, speed: 1.8, r: 14,
    attack: 'ranged', dmg: 6, range: 330, windup: 26, recover: 26, cooldown: 110,
    shotSpeed: 8.5, shotLife: 50, shotR: 5, keepDist: 230, shotColor: 0xffb050,
    knockRes: 0.4, globe: 0.08, xp: 12, loot: 0.14,
    gun: { weapon: 'smg', burst: 3, gap: 6, spread: deg(6) },
  },
  {
    // 심연 저격수 (4막): 저격총 — 긴 조준(빨간 선이 차오른다) 끝에 아주 빠른 한 발. 아프다 — 선 밖으로
    id: 'sniper', idx: 19, name: '심연 저격수',
    hp: 80, speed: 1.6, r: 12,
    attack: 'ranged', dmg: 30, range: 520, windup: 56, recover: 30, cooldown: 150,
    shotSpeed: 15, shotLife: 40, shotR: 5, keepDist: 360, shotColor: 0xffe08a,
    knockRes: 0.2, globe: 0.08, xp: 13, loot: 0.15,
    gun: { weapon: 'sniper' },
  },
]

/** 보물 고블린: 깨어 있는 틱 상한(20초) · 골드를 흘리는 간격 · 지역에 나올 확률 */
/** 보물 고블린: 들킨 뒤 사라지기까지(틱) · 골드 흘리는 간격 · 지역에 나올 확률 · 들켰다고 보는 거리(px — 화면 시야 안) */
// 들킨 뒤 20 → 30초 (2026-09-25 사용자: "난 보이지도 않았는데 이미 도망갔대") · 그림은 1.8배(GOBLIN_VIEW — 우두머리만큼)
// 지역에 나올 확률 0.14 → 0.25 (2026-11-12 검토 · 임의 결정): 한 바퀴 2.8마리(사람 시간 45분에 한 번)는 가장 큰 깜짝 사건치고 너무 드물었다
export const GOBLIN = { escape: 60 * 30, trail: 70, chance: 0.25, seen: 14 * 32 }
export const GOBLIN_VIEW = 1.8
export const GOBLIN_KIND = 4

export const MONSTERS: Record<MonsterKindId, MonsterDef> = Object.fromEntries(MONSTER_LIST.map((m) => [m.id, m])) as Record<MonsterKindId, MonsterDef>

/**
 * 거대한 막 보스 (2026-09-24 사용자: "보스의 크기를 지금보다 4배는 더 크게 — 거의 화면에 꽉 찰 정도로 위엄 있게").
 * 보스 방(둥근 결투장)의 진짜 보스만 — 응원으로 부른 보스(sum) · 아군 보스(ally)는 좁은 복도를 다녀야 해서 예전 크기.
 * 그림은 4배(render3d) · 몸(맞는 자리 · 부딪는 둘레 · 손이 닿는 거리)은 2.5배(sim — 도살자 60 · 여왕 · 관리인 65 · 군주 75px).
 * 몸이 커진 만큼 보스를 둘러싼 패턴(회전 베기 · 내려찍기 · 곁의 안전한 자리 …)의 반지름도 BP 에서 넓혔다
 */
export const GIANT_VIEW = 4
export const GIANT_BODY = 2.5
/**
 * 몸이 커져 더 잘 맞는 만큼 체력을 올렸다(1.3 — tools/bossfight.ts: 44 · 51 · 74 · 87초 → 34 · 41 · 42 · 56초였다).
 * 2026-10-09 치명타가 등 뒤에서만(fromBehind)이 되며 봇 파티 싸움이 27 · 42 · 32 · 40초 → 52 · 67 · 51 · 73초로 늘어 1.0 으로 되돌렸다
 * (38 · 52 · 41 · 62초 — 봇은 등 뒤로 돌지 않는다. 사람이 돌아 들어가면 더 빨리 잡는다)
 */
export const GIANT_HP = 1.2
export function isGiant(m: { kind: number; sum?: number }): boolean {
  return !!MONSTER_LIST[m.kind]?.boss && m.sum === undefined && (m as { ally?: number }).ally !== 1
}
/**
 * 거대한 보스의 치명타는 **등 뒤에서만** (2026-10-09 사용자: "보스의 경우에는 크기가 커서 치명타가 너무 쉬우니까 뒤에서 때리면 치명이 뜨는 식으로").
 * 다른 괴물은 조준점이 약점 위(금색)일 때 치명타인데, 거대한 보스는 몸이 화면을 채워 조준점이 거의 늘 약점 위였다.
 * 보스가 보는 쪽에서 120° 넘게 돌아간 쪽(등 뒤 ±60°)에서 맞히면 치명타 — 앞에서 탱커가 붙들고 딜러가 돌아 들어가는 싸움이 된다
 */
export const BACKSTAB_ARC = 341
/** (dx, dy) = 보스에게서 때린 쪽으로의 방향(근접은 때린 사람 자리 · 총알은 날아온 쪽) */
export function fromBehind(m: { aim: number }, dx: number, dy: number): boolean {
  if (dx === 0 && dy === 0) return false
  return Math.abs(angleDiff(atan2A(dy, dx), m.aim)) >= BACKSTAB_ARC
}
/** 괴물 몸 반지름 (px) — 거대한 보스는 2.5배 */
export function bodyR(m: { kind: number; sum?: number }): number {
  const r = MONSTER_LIST[m.kind].r
  return isGiant(m) ? r * GIANT_BODY : r
}

/** 쓰러뜨려서 터질 때는 이만큼만 (다가와 터질 때보다 약하게) */
export const DEATH_BLAST_MULT = 0.6

/** 거미 여왕: 부채(갈래 · 분노 갈래 · 벌어짐)와 새끼(한 번에 · 상한 · 체력 배율) */
export const QUEEN = { fan: 7, fanRage: 9, spread: 36, brood: 4, broodMax: 8, broodHp: 0.4 }
export const SPIDER_KIND = 6
export const GHOUL_KIND = 0
export const SHIELD_KIND = 9
/** 방패병: 정면에서 막은 탄의 피해 배율 */
export const GUARD = { mult: 0.4, turn: 0.25 }
/** 강령술사: 한 번에 일으키는 구울 · 무리 상한 · 체력 배율 · 예고 · 간격 */
export const RAISE = { n: 2, max: 6, hp: 0.5, windup: 40, every: 60 * 6 }
/** 산성 웅덩이: 반경 · 지속 틱 · 피해 간격(틱) */
export const ACID = { r: 58, ticks: 180, every: 30 }
/** 그림자 순간이동: 표적과의 거리(최소·최대) · 등 뒤 거리 · 예고 · 간격 */
export const BLINK = { min: 110, max: 420, behind: 50, windup: 22, every: 60 * 6 }
export const SHADE_KIND = 13
export const LORD_KIND = 15
/** 포격 악마: 떨어질 자리의 폭발 예고 틱 */
export const DEMON_FUSE = 56
/** 심연의 군주: 불꽃 고리(갈래 · 마지막 단계 갈래) · 그림자(수 · 상한 · 체력) */
export const LORD = { nova: 16, novaRage: 24, shades: 2, shadeMax: 4, shadeHp: 0.5 }
/** 관리인: 방패병 부르기(수 · 상한 · 체력 배율) */
export const WARDEN = { guards: 2, guardMax: 4, guardHp: 0.5 }

// ================================================================ 보스 패턴 (2026-09-23)
// 사용자: "보스는 각자 가진 특별한 패턴의 공격 · 퍼센트 데미지로 탱커든 딜러든 힐러든 동일하게 · 넉백을 포함한 모든 상태 이상이 먹히지 않게 ·
// 각 막의 보스들은 적어도 3가지 정도의 일정한 패턴 스킬 — 피하지 않으면 클리어가 어렵게".
// - 패턴은 **정해진 차례**로 돈다(BOSS_PLANS.order — 몇 번 보면 외운다). 쓸 수 없는 것(부를 자리가 없다 · 돌진할 사람이 없다)은 건너뛴다.
// - 모든 피해는 **맞은 사람 최대 체력의 ‰**(pm) — 방어력 · 탱커 역할 · 막기 · 피해 감소 스킬을 무시한다. 구르기 · 무적은 피한다.
// - 범위는 예고(빨간 모양이 차오른다) 뒤에 터진다. 모양: 원 · 고리(안쪽이 안전) · 줄 · 부채 (core/bosszone.ts).
// - 체력이 줄면 분노(stage): 차례가 길어지고 간격이 짧아지고 조금 빨라진다.

/** 보스 보통 휘두르기: 최대 체력의 6% (근접 캐릭터는 늘 곁에 있다 — 무거운 것은 패턴이 맡는다) */
export const BOSS_SWIPE_PM = 60
/** 난이도(보통 · 악몽 · 지옥)마다 보스 ‰ 배율 — 레벨로 세지지 않으니 난이도로 올린다 */
export const BOSS_TIER_PM = [1, 1.25, 1.5]
/** 후원 광폭화 중 보스 ‰ 배율 */
export const BOSS_RAGE_PM = 1.3
/**
 * 막 보스 등장 대사 [🌙, ☀] (2026-10-22 사용자: "보스마다 각자의 적절한 등장 음성") — 소리 파일 public/voice/boss_<번호>_in(_b).wav 는
 * tools/bossvoice.ps1 이 같은 글로 만든다(글을 바꾸면 거기도). 파일이 없으면 브라우저 음성 합성으로 (audio/sfx.ts bossLine)
 */
export const BOSS_HELLO: Record<string, [string, string]> = {
  butcher: ['누가… 내 푸줏간에 들어왔지?', '술래 등장! 모두 얼음!'],
  queen: ['내 둥지에 발을 들였구나…', '누가 내 꿀단지를 건드렸어?'],
  warden: ['탈옥수다! 다시 가둬라!', '자, 규칙을 설명하겠습니다!'],
  lord: ['드디어 왔구나… 심연의 끝에.', '파티에 온 걸 환영해!'],
}

export type BossPatId =
  | 'charge' | 'spin' | 'hook' | 'meat'
  | 'fan' | 'leap' | 'brood' | 'venom'
  | 'sweep' | 'slam' | 'cross' | 'guards' | 'quake'
  | 'nova' | 'meteor' | 'spokes' | 'hellfire' | 'shades'
  | 'slaughter' | 'webdoom' | 'execute' | 'abyss'

export interface BossPatDef {
  id: BossPatId
  /** 예고 동안 보스 머리 위에 뜨는 이름 */
  name: string
  /** 예고 틱 */
  windup: number
  /**
   * 즉사기 (BOSS_ULT): 맞으면 레벨 · 역할 · 방어 · 피해 감소와 상관없이 쓰러진다(무적 · 구르기 무적만 막는다). line = 쓰기 시작할 때 보스가 외치는 대사,
   * hint = 화면 가운데 경고 아래 줄(어떻게 피하나)
   */
  kill?: boolean
  line?: string
  hint?: string
}

/** 패턴 목록 — 배열 순서 = Monster.pat 번호 (스냅샷에 번호로 들어간다 — 끝에만 더할 것) */
export const BOSS_PATS: BossPatDef[] = [
  { id: 'charge', name: '돌진', windup: 48 },
  { id: 'spin', name: '회전 베기', windup: 54 },
  { id: 'hook', name: '갈고리', windup: 40 },
  { id: 'meat', name: '고기 비', windup: 64 },
  { id: 'fan', name: '거미줄 부채', windup: 40 },
  { id: 'leap', name: '도약', windup: 46 },
  { id: 'brood', name: '새끼 부르기', windup: 34 },
  { id: 'venom', name: '독 안개', windup: 64 },
  { id: 'sweep', name: '앞뒤 휘두르기', windup: 44 },
  { id: 'slam', name: '내려찍기', windup: 44 },
  { id: 'cross', name: '충격파 십자', windup: 50 },
  { id: 'guards', name: '방패병 부르기', windup: 36 },
  { id: 'quake', name: '여진', windup: 40 },
  { id: 'nova', name: '불꽃 고리', windup: 40 },
  { id: 'meteor', name: '불비', windup: 80 },
  { id: 'spokes', name: '심연 광선', windup: 56 },
  { id: 'hellfire', name: '지옥불', windup: 50 },
  { id: 'shades', name: '그림자 부르기', windup: 34 },
  // 즉사기 넷 (2026-09-24 사용자: "보스들은 모두 가끔 쓰는 패턴에 맞으면 레벨 · 탱에 상관없이 무조건 한 방에 죽는 스킬 —
  // 쓸 때는 보스가 특정 대사를 하고 화면에서도 주의하라는 게 잘 보이게"). 예고가 길다(2.5초) — 대사 · 경고를 읽고 피할 시간
  // 즉사기 예고 2.5 → 4초 · 군주 3.7 → 5초 (2026-09-24 사용자: "전체적으로 모든 보스 즉사기 피하는 게 어렵다 — 피할 시간을 더 많이")
  { id: 'slaughter', name: '도살의 시간', windup: 240, kill: true, line: '신선한 고기다…!', hint: '도살자에게서 멀리 달아나라' },
  { id: 'webdoom', name: '죽음의 거미줄', windup: 240, kill: true, line: '내 곁으로 오너라, 아이들아…', hint: '여왕 곁으로 파고들어라' },
  { id: 'execute', name: '처형', windup: 240, kill: true, line: '내 앞에 선 자, 목을 내놓아라!', hint: '관리인의 등 뒤로 돌아가라' },
  // 군주: 예고 3.7초 · 빛 원을 넓게 (2026-09-24 사용자: "즉사기를 피할 시간을 확보할 수 있게 시전을 길게, 원 범위도 조금 넓혀 난이도를 낮춰")
  { id: 'abyss', name: '심연의 심판', windup: 300, kill: true, line: '심연이 모두를 삼키리라.', hint: '빛나는 원 안으로 들어가라' },
]
export const PAT: Record<BossPatId, number> = Object.fromEntries(BOSS_PATS.map((p, i) => [p.id, i])) as Record<BossPatId, number>

/**
 * 패턴 수치 (px · 틱 · ‰). w = 줄의 반폭, r2 = 고리 안쪽(안전) 반지름, second = 이어지는 둘째 범위의 예고, gap = 여진 고리 사이 틱.
 * 피해는 보통 난이도 기준 — 큰 패턴 한 방이 40~50%, 두 번 안 피하면 쓰러질 만큼 (tools/bossfight.ts 의 dodge=0 으로 잰다).
 */
export const BP = {
  // 1막 도살자
  charge: { speed: 10, ticks: 32, pm: 400, min: 120, max: 560 },
  spin: { r: 190, pm: 450 },
  hook: { len: 440, w: 24, pm: 200 },
  meat: { r: 84, pm: 300, extra: 3 },
  // 2막 거미 여왕
  fan: { pm: 200, slow: 150 },
  leap: { fly: 16, r: 150, pm: 450, max: 520 },
  venom: { r2: 150, r: 380, pm: 400 },
  // 3막 관리인
  // 관리인 패턴 피해 약 25% 낮춤 (2026-09-24 사용자: "3막 관리인이 너무 어렵다 — 적정 레벨 4명이 깰 수 있게")
  sweep: { r: 280, arc: 176, back: 36, pm: 300 },
  slam: { r: 190, pm: 340 },
  cross: { len: 560, w: 30, second: 44, pm: 300 },
  quake: { ring: 170, n: 3, gap: 30, pm: 260 },
  // 4막 심연의 군주 — 패턴 피해 약 25% 낮춤 (2026-10-25 사용자: "4막 보스는 아예 못 깨겠다 — 보통 수준의 봇이 50% 정도는 클리어하도록")
  nova: { pm: 150 },
  meteor: { r: 70, pm: 300 },
  spokes: { n: 6, len: 600, w: 28, second: 50, pm: 340 },
  hellfire: { r: 190, outer: 520, second: 50, pm: 370 },
  // 즉사기: 도살자 둘레 원 · 여왕 곁만 안전한 고리 · 관리인 앞 210° 부채 · 군주에게서 떨어진 빛 원 하나만 안전 (고리의 가운데)
  slaughter: { r: 330 },
  webdoom: { r2: 165, r: 1600 },
  // 처형: 앞 210° → 176° (arc 는 반각) — 등 뒤 안전한 자리가 150° → 184° (거대한 몸을 돌아 들어가기 어려웠다)
  execute: { r: 1100, arc: 250 },
  // 군주: 빛 원 반지름 150 → 210 · 군주에게서 250 → 220 (2026-10-25 사용자: "4막 보스는 아예 못 깨겠다" — 원 하나만 안전해
  // 예고를 놓치면 그대로 탈락이라, 사람 수준(넷에 하나 놓침)이면 시전마다 한 명꼴로 빠져 남은 파티가 무너졌다)
  abyss: { r2: 210, r: 1800, dist: 220 },
}

/** 막 보스마다 즉사기 */
export const BOSS_ULT: Partial<Record<MonsterKindId, BossPatId>> = { butcher: 'slaughter', queen: 'webdoom', warden: 'execute', lord: 'abyss' }
/** 즉사기 간격 (틱): 깬 뒤 처음 · 그다음 (단계마다 — 분노하면 더 자주). 다른 패턴 차례와 따로 센다 */
// 20초 · 40 / 30 / 25초 → 12초 · 28 / 22 / 18초 (2026-10-22 사용자: "즉사기를 최소한 2번은 쓸 수 있게")
export const BOSS_ULT_CD = { first: 12 * 60, every: [32 * 60, 26 * 60, 22 * 60] }
/** 보스마다 즉사기 간격을 달리 (없으면 BOSS_ULT_CD) — 군주는 15초 · 38 / 32 / 28초 (2026-10-25 — 한 판 두 번 남짓은 그대로) */
export const BOSS_ULT_CD_OF: Partial<Record<MonsterKindId, { first: number; every: number[] }>> = { lord: { first: 15 * 60, every: [38 * 60, 32 * 60, 28 * 60] } }

export interface BossPlan {
  /** 단계마다 패턴 차례 (stage 0 · 1 · 2) */
  order: BossPatId[][]
  /** 단계마다 패턴 사이 틱 (그동안은 쫓아와 휘두른다) */
  every: number[]
  /** 단계가 오르는 체력 비율 (위에서부터) */
  stages: number[]
  /** 단계마다 이동 배율 */
  speed: number[]
}

export const BOSS_PLANS: Partial<Record<MonsterKindId, BossPlan>> = {
  // 도살자: 멀면 돌진 · 붙으면 회전 베기 · 갈고리로 끌어와 칼질. 절반 아래면 고기 비까지
  butcher: {
    order: [['charge', 'spin', 'hook'], ['charge', 'meat', 'spin', 'hook']],
    // 패턴 사이를 길게 — 그동안은 쫓아와 평타 (2026-09-24 사용자: "모든 보스가 패턴을 실행하는 주기를 천천히 · 중간중간 평타를 섞게")
    every: [200, 160],
    stages: [0.5],
    speed: [1, 1.2],
  },
  // 거미 여왕: 부채 · 도약 · 새끼 · 독 안개(곁으로 파고들어야 산다). 절반 아래면 부채가 아홉 갈래 · 도약을 두 번
  queen: {
    order: [['fan', 'leap', 'brood', 'venom'], ['fan', 'leap', 'venom', 'brood', 'leap']],
    every: [240, 190],
    stages: [0.5],
    speed: [1, 1.15],
  },
  // 관리인: 앞뒤 휘두르기 · 내려찍기 · 충격파 십자(두 번 — 두 번째는 비스듬히) · 방패병. 절반 아래면 여진(퍼지는 고리)
  warden: {
    order: [['sweep', 'slam', 'cross', 'guards'], ['sweep', 'quake', 'cross', 'slam', 'guards']],
    every: [260, 200],
    stages: [0.5],
    speed: [1, 1.15],
  },
  // 심연의 군주: 불꽃 고리 · 불비 · 심연 광선 → (2/3) 그림자 · 지옥불(안 → 밖) → (1/3) 광선 두 번 · 더 자주 · 더 빨리
  lord: {
    order: [['nova', 'meteor', 'spokes'], ['nova', 'meteor', 'shades', 'hellfire', 'spokes'], ['spokes', 'meteor', 'hellfire', 'nova', 'shades']],
    every: [330, 270, 215],
    stages: [2 / 3, 1 / 3],
    speed: [1, 1.1, 1.3],
  },
}
/** 정예: 무리 다섯에 하나, 우두머리가 된다 — 체력 4배 · 공격 1.4배 · 전리품 확정(등급 올림) · 경험치·골드 4배 */
export const ELITE = { hp: 4, pow: 1.4, xp: 4, lootBonus: 0.18 }

/**
 * 괴물 체력 · 무리 수 (2026-10-17 사용자: "일반 몬스터들도 체력이 많아서 재미가 없어 — 게임 전체적으로 체력을 줄이되 숫자를 늘리는 방향으로"):
 * 막 보스가 아닌 괴물의 체력 ×MOB_HP (dungeon.ts makeMonster — 무리 · 정예 · 우두머리 · 소환 · 저주받은 상자 모두) · 무리의 마릿수 ×MOB_COUNT
 * (packMembers). 무리 하나의 체력 합은 0.9배. 졸개 한 마리의 경험치(xpFor) · 골드 · 아이템(sim reward)은 1/MOB_COUNT —
 * 마릿수가 늘어도 레벨 오르는 속도 · 벌이는 그대로. 회복 구슬은 그대로(한꺼번에 덤비는 수가 늘었다). 막 보스는 패턴에 맞춘 체력이라 그대로
 */
export const MOB_HP = 0.6
export const MOB_COUNT = 1.5

/**
 * 정예 접두 능력 (디아블로의 "빠른 · 불타는 …"). Monster.elite 는 비트 묶음 — 1 = 정예, 나머지 비트 = 능력.
 * 1~2층은 하나, 3층부터 둘. 무리 rng 로 고르므로 결정론.
 */
export const EA_FAST = 2
export const EA_STOUT = 4
export const EA_VOLATILE = 8
export const EA_SPLIT = 16
export const EA_VAMP = 32
/** 접두 능력이 아니라 표시: 이름 있는 **우두머리** (이름은 world.ts 의 지역 표에서) */
export const EA_UNIQUE = 64
/** 2026-10-08 퀄리티 2차 6단계 F4 — 정예 능력 5 → 9: 서리 · 화염 · 보호막 · 순간이동 */
export const EA_FROST = 128
export const EA_FIRE = 256
export const EA_SHIELD = 512
export const EA_BLINK = 1024
/** 보호막: 8초마다 1.7초 동안 피해를 받지 않는다 (틱 · 괴물 번호로 정해 결정론 — 상태를 따로 들지 않는다) */
export const shieldUp = (tick: number, m: { id: number }): boolean => (tick + m.id * 37) % 480 < 100
/** 우두머리: 체력·공격·경험치 배율 · 접두 능력 수 · 전리품 등급 보너스 · 전리품 수 */
export const UNIQUE = { hp: 9, pow: 1.5, xp: 12, affixes: 3, lootBonus: 0.3, drops: 2 }
export const ELITE_AFFIXES: { bit: number; name: string; desc: string }[] = [
  { bit: EA_FAST, name: '빠름', desc: '이동 1.35배' },
  { bit: EA_STOUT, name: '단단함', desc: '받는 피해 0.6배' },
  { bit: EA_VOLATILE, name: '폭발', desc: '죽은 자리가 1초 뒤 터진다' },
  { bit: EA_SPLIT, name: '분열', desc: '죽으면 구울 셋이 기어 나온다' },
  { bit: EA_VAMP, name: '흡혈', desc: '때린 피해의 절반만큼 회복' },
  { bit: EA_FROST, name: '서리', desc: '7초마다 둘레가 얼어붙는다 — 붉은 원이 차면 피해 · 느려짐' },
  { bit: EA_FIRE, name: '화염', desc: '지나간 자리에 불 웅덩이를 남긴다' },
  { bit: EA_SHIELD, name: '보호막', desc: '8초마다 잠깐 피해를 받지 않는다' },
  { bit: EA_BLINK, name: '순간이동', desc: '떨어진 표적의 등 뒤로 순간이동한다' },
]
export const AFFIX_TUNE = {
  fast: 1.35,
  stout: 0.6,
  /** 폭발: 예고 틱 · 반경 · 피해(정예 pow 를 곱한다) */
  fuseTicks: 60,
  fuseR: 84,
  fuseDmg: 40,
  /** 분열: 나오는 구울 수 · 체력 비율(층 보정 곱한 뒤) */
  splitN: 3,
  splitHp: 0.6,
  vamp: 0.5,
}

/**
 * 몬스터 레벨마다 경험치 +20% (tools/xpcurve.ts 로 맞춘 값 — 원정마다 지역 레벨 안팎으로 도착하고,
 * 캠페인 끝에 27 안팎이 되게 — 만렙 30 은 다시 돌며 채운다). 정예 ×4 · 우두머리 ×12.
 */
// D7(2026-09-18): 0.2 면 2막 끝 13 · 3막 끝 19 로 지역 레벨보다 3~5 낮았다 → 0.3 (tools/xpcurve.ts)
export const XP_PER_MLEVEL = 0.3

/**
 * 몬스터 레벨 보정: 레벨마다 체력 +7.5% · 피해 +4.5%.
 * 2026-09-18 D7 계측: 체력 +10% 이면 플레이어 피해(레벨 1.5% + 무기 기본 2.2/ilvl + 옵션)보다 빨리 자라
 * 3막부터 한 마리 잡는 데 1막의 1.6배가 걸렸다 → 7.5% (4막 끝에서 1.35배 — 조금씩만 어려워진다)
 */
export const LEVEL_HP = 0.075
// 피해 +6% 면 3·4막에서 보통 봇 혼자 지역마다 10~36번 죽었다(무리를 1.8배로 늘린 뒤) → 4.5%
export const LEVEL_POW = 0.045
/** 모든 몬스터 체력 배율 (D7 계측: 소총 세 발 구울 → 네 발 — 싸움 한 번이 너무 짧았다) */
export const HP_BASE = 1.35
/**
 * 난이도 (GUIDE 5장 — 디아블로 2 의 보통 · 악몽 · 지옥): 같은 세계를 지역 레벨을 통째로 올려 다시 돈다.
 * lvl = 마지막 지역이 보통보다 높은 만큼(앞 지역은 덜 벌어진다 — world.ts areaLevel) · 아이템 레벨 상한 · 도박 · 진열에 더함 · hp = 체력 배율(레벨 보정 위에) · affix = 정예·우두머리 접두 능력 더 · loot = 전리품 등급 올림 · gold = 골드 배율.
 * 보통 4막을 끝내면 악몽, 악몽 4막을 끝내면 지옥이 열린다(캐릭터마다 · 퀘스트는 난이도마다 따로).
 */
// 2026-09-19 사용자 "보통인데 꽤 어렵다" → 보통만 쉽게 (악몽·지옥은 그대로):
//   pow = 몬스터 피해 배율(레벨 보정 위에) — 보통 0.75
//   guard = 방패 정면으로 들어가는 피해 비율(GUARD.mult) — 보통 0.6. 3막 무너진 시장(방패병 무리)에서 봇이 12~23번씩 죽었다
// 2026-10-22 사용자 "기본 난이도가 낮다는 평가 — 20~30% 올려" → 보통 체력 1 → 1.2 · 피해 0.75 → 0.94
// 2026-12-22 (H1) 악몽 1 → 2.1 · 지옥 1 → 2.7: 장비 · 스킬이 자란 만큼을 못 따라가 악몽 들판이 보통 4막보다 순했다(봇 4인이 들판에서 한 번도 안 쓰러졌다).
//   들판에서 1분에 맞는 양(제 체력의 몇 배 · 봇 4인): 보통 1막 1.56 → 4막 0.50 · 악몽 0.84 → 1.19 · 지옥 1.2 ~ 1.9. 한 대의 중간값은 체력의 1.9% → 2.6%, 한 방에 눕는 것은 없다.
//   한 바퀴 쓰러짐(4인): 보통 2.5 · 악몽 1.8 · 지옥 2.9. 막 보스는 체력 % 피해라 BOSS_TIER_PM 그대로 · 시련에는 걸지 않는다(world.ts riftScale)
export const TIERS = [
  { lvl: 0, hp: 1.2, affix: 0, loot: 0, gold: 1, pow: 0.94, guard: 0.6 },
  { lvl: 10, hp: 1.3, affix: 1, loot: 0.08, gold: 1.6, pow: 2.1, guard: GUARD.mult },
  { lvl: 20, hp: 1.7, affix: 2, loot: 0.16, gold: 2.2, pow: 2.7, guard: GUARD.mult },
]
export const TIER_LABEL = ['보통', '악몽', '지옥']
export const tierOf = (t: number | undefined) => TIERS[Math.max(0, Math.min(TIERS.length - 1, t ?? 0))]
export const levelHp = (level: number) => HP_BASE * (1 + LEVEL_HP * (level - 1))
export const levelPow = (level: number) => Math.round(100 * (1 + LEVEL_POW * (level - 1)))
/**
 * 총잡이의 레벨 (2026-10-17 사용자: "레벨에 맞게 총의 연사속도나 데미지를 조정"): 피해는 다른 괴물처럼 levelPow ·
 * 쉬는 틱은 30레벨에서 1.5배 빠르게(GUN_RATE) · 끊어 쏘는 총(gap 이 있는 것)은 GUN_BURST_LV 레벨마다 한 발 더
 */
const GUN_RATE = 0.5 / 29
const GUN_BURST_LV = 12
export const gunCooldown = (def: MonsterDef, lvl: number) => Math.round(def.cooldown / (1 + GUN_RATE * (Math.max(1, lvl) - 1)))
export const gunBurst = (def: MonsterDef, lvl: number) => (def.gun?.burst ?? 1) + (def.gun?.gap ? Math.floor((Math.max(1, lvl) - 1) / GUN_BURST_LV) : 0)
export function xpFor(m: { kind: number; elite: number; lvl: number }): number {
  const k = m.elite & EA_UNIQUE ? UNIQUE.xp : m.elite ? ELITE.xp : 1 / MOB_COUNT
  return MONSTER_LIST[m.kind].xp * k * (1 + XP_PER_MLEVEL * (Math.max(1, m.lvl) - 1))
}

/**
 * 레벨 차이 경험치 (2026-09-24 사용자: "어느 정도 몬스터가 레벨 차이가 나면 경험치도 거의 안 받게"): 내가 괴물보다
 * XP_GAP_FREE(5) 레벨 위까지는 그대로, 그 위로 한 레벨마다 15% 씩 줄어 12 레벨 위부터는 5% (디아블로 2 처럼).
 * 괴물이 더 높으면 그대로 (1 배).
 */
export const XP_GAP_FREE = 5
export const XP_GAP_STEP = 0.15
export const XP_GAP_MIN = 0.05
export function xpGapMul(playerLevel: number, monsterLevel: number): number {
  const over = playerLevel - monsterLevel - XP_GAP_FREE
  return over <= 0 ? 1 : Math.max(XP_GAP_MIN, 1 - XP_GAP_STEP * over)
}

/** 보스처럼 다룬다 (큰 체력 막대 · 쓰러뜨리면 원정 완료) */
export function isBossLike(m: { kind: number; elite: number }): boolean {
  return !!MONSTER_LIST[m.kind].boss || (m.elite & EA_UNIQUE) !== 0
}

/** 정예 능력 이름들 ("빠름 · 폭발") */
export function affixNames(elite: number): string {
  return ELITE_AFFIXES.filter((a) => elite & a.bit)
    .map((a) => a.name)
    .join(' · ')
}

/**
 * 인원 보정: 몬스터 체력 배율. 4인이면 2.8배 (PLAN 5.9).
 * 전리품이 개인별이라 사람이 늘어도 나눠 먹지 않는다 — 몬스터만 단단해진다.
 */
export function hpScaleFor(players: number): number {
  return 1 + 0.6 * Math.max(0, players - 1)
}
