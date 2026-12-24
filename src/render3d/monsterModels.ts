// 실사 괴물 모델 (2026-09-19 사용자: "몬스터 · 보스들의 실사 모습 — 그래야 게임 할 맛이 난다").
//
// 2026-12-23: 겉모습을 모두 새로 만들어(tools/art/monster.py) 전에 쓰던 모델의 뼈대 · 동작에 입혔다 → public/hd/mon/.
// 게임은 그 괴물을 **처음 만날 때** 받는다(서버 없는 게임 — 접속할 때 한꺼번에 받지 않는다).
//
// 뼈대 모델은 InstancedMesh 로 그릴 수 없다(스키닝이 안 된다). 그래서 불러올 때 동작을 **프레임 몇 장으로 구워**
// 모양 키(morph target)로 넣어 두고, 마리마다 프레임 두 장을 섞어 고른다(인스턴스 속성 aFrame — monsters3d frameShader).
// → 몇 마리든 종류당 그리기 호출은 재질 수만큼이다(마리 수와 상관없다). 받기 전 · 실패면 형체(monsters3d stand).
//
// 좌표: 발 아래 원점 · +y 위 · 정면 +z (monsters3d 와 같다).
//
// 접속 용량(2026-09-19 사용자 — 서버 없는 게임): 여기에는 명세만 둔다. 굽는 코드(monsterBake.ts — 애니메이션 · 로더)는
// 처음 모델을 받을 때 따로 받는다(본체 JS 에 넣지 않는다).

import type * as THREE from 'three'
import { isBright } from '../game/skin'

export type SegName = 'idle' | 'walk' | 'attack' | 'hit' | 'death'
export interface Seg {
  start: number
  count: number
  loop: boolean
}

interface ClipPick {
  clip: string
  /** 클립의 일부만 (초) */
  from?: number
  to?: number
  frames: number
}

export interface ModelSpec {
  /** public/hd/mon/<file>.glb — 새로 만든 겉모습 (2026-12-23, tools/art/monster.py) */
  file: string
  /** 뼈대 · 동작을 빌려 온 모델 (뼈 이름 FILE_ANCHORS — 없으면 file) */
  rig?: string
  /** 크기 1 일 때의 키(fit='height') 또는 몸 길이(fit='length') — 타일 단위 */
  size: number
  fit?: 'height' | 'length'
  /** 정면을 +z 로 돌리는 각 (라디안) */
  yaw?: number
  clips: Partial<Record<SegName, ClipPick>>
  /** 공격 클립에서 예고(치켜듦)가 차지하는 앞부분 비율 — 예고 틱과 휘두름 틱에 맞춘다 */
  windup?: number
  /** 흰 옷만 이 색으로 (진행요원 다섯이 한 모델을 쓴다) */
  suit?: number
  /** 그림에서 밝고 진한 색(눈 · 룬 · 산성 · 용암)이 스스로 빛나는 세기 */
  glow?: number
}

// "UAL_" 로 시작하는 동작은 Quaternius Universal Animation Library(CC0)에서 옮겨 붙인 것 (tools/retarget.mjs · 2026-09-19).
// 받은 모델에 없던 죽음 · 맞음 · (해골은) 대기 · 걷기 · 공격을 채운다.
const UAL_HIT: ClipPick = { clip: 'UAL_Hit_Chest', frames: 3 }
// 0.35초부터 — 앞은 제자리에서 비틀거림이 길다. 1.5초에 등을 대고 눕는다
const UAL_DEATH: ClipPick = { clip: 'UAL_Death01', from: 0.35, to: 1.5, frames: 6 }
// 공격 셋 (좀비 · 해골 모델 모두에 옮겨 붙였다). 검 휘두르기: 앞 0.1초 · 뒤 0.4초는 서 있기만 해서 뺀다
const SWORD: ClipPick = { clip: 'UAL_Sword_Attack', from: 0.1, to: 1.15, frames: 8 }
const SPELL: ClipPick = { clip: 'UAL_Spell_Simple_Shoot', frames: 5 }
const AIM: ClipPick = { clip: 'UAL_Pistol_Shoot', frames: 6 }

const GHOUL_CLIPS: ModelSpec['clips'] = {
  idle: { clip: 'Idle', frames: 6 },
  walk: { clip: 'Walk1', frames: 12 },
  attack: { clip: 'Attack1.001', frames: 10 },
  hit: UAL_HIT,
  death: UAL_DEATH,
}
/** 사람 뼈대(궁수 해골 · 관리인 · 강령술사 …): 공격만 다르다 */
const human = (attack: ClipPick): ModelSpec['clips'] => ({
  idle: { clip: 'UAL_Idle_Loop', frames: 6 },
  walk: { clip: 'UAL_Walk_Loop', frames: 10 },
  attack,
  hit: UAL_HIT,
  death: UAL_DEATH,
})
// 네 발(군주)은 받은 동작 하나로 걷고 덤빈다 · 쓰러질 때는 옆으로 눕는다(monsters3d)
const BEAST: ModelSpec['clips'] = { walk: { clip: 'Armature|ArmatureAction', frames: 14 }, attack: { clip: 'Armature|ArmatureAction', frames: 8 } }

/**
 * 종류 번호 → 모델 (없으면 형체). 겉모습은 2026-12-23 새로 만들었고(tools/art/monsters.json) 뼈대 · 동작은 전에 쓰던 모델(rig)의 것이다
 * (받은 모델의 만든 이는 CREDITS.md). yaw 는 뼈대마다 정면이 달라서
 */
export const MODEL_SPECS: (ModelSpec | undefined)[] = []
MODEL_SPECS[0] = { file: 'ghoul', size: 0.95, clips: GHOUL_CLIPS, windup: 0.5, glow: 1 }
MODEL_SPECS[1] = { file: 'archer', size: 1.2, yaw: -Math.PI / 2, clips: human(AIM), windup: 0.4, glow: 1 }
MODEL_SPECS[2] = { file: 'bloater', rig: 'ghoul', size: 1.0, clips: GHOUL_CLIPS, windup: 0.5, glow: 1 }
MODEL_SPECS[3] = { file: 'butcher', rig: 'warden', size: 1.2, clips: human(SWORD), windup: 0.5, glow: 1 }
// 보물 고블린: 늘 도망치니 걷기는 뜀
MODEL_SPECS[4] = { file: 'goblin', size: 0.8, clips: { idle: { clip: 'UAL_Idle_Loop', frames: 6 }, walk: { clip: 'UAL_Jog_Fwd_Loop', frames: 10 }, hit: UAL_HIT, death: UAL_DEATH }, glow: 1 }
MODEL_SPECS[5] = { file: 'wolf', size: 1.15, fit: 'length', yaw: Math.PI / 2, clips: { walk: { clip: 'Wolf ArmatureAction', frames: 16 } }, glow: 1 }
MODEL_SPECS[6] = {
  file: 'spider', size: 1.0, fit: 'length', windup: 0.5, glow: 1,
  clips: { walk: { clip: 'Wolf Spider Armature|Spider walking', frames: 12 }, attack: { clip: 'Wolf Spider Armature|Spider running', frames: 6 } },
}
MODEL_SPECS[7] = {
  file: 'shaman', size: 1.1, windup: 0.5, glow: 1,
  clips: {
    idle: { clip: 'Witch.Skeleton|idle', frames: 6 },
    walk: { clip: 'Witch.Skeleton|walk', frames: 10 },
    attack: { clip: 'Witch.Skeleton|skill', from: 0.2, to: 1.8, frames: 8 },
    // 죽음 동작(2.93초)은 2.4초까지 비틀거리기만 하고 2.4 ~ 2.6초에 쓰러진다 — 앞(0.1 ~ 1.6)을 쓰면 시체가 선 채로 남았다 (2026-10-25 사용자: "2막 괴물이 3인칭에서 죽어도 서 있다")
    death: { clip: 'Witch.Skeleton|death', from: 2.2, to: 2.85, frames: 6 },
  },
}
MODEL_SPECS[8] = {
  file: 'queen', size: 1.2, fit: 'length', windup: 0.45, glow: 1,
  clips: { idle: { clip: 'Basic Idle', frames: 8 }, walk: { clip: 'Walk Cycle', frames: 12 }, attack: { clip: 'Leap', frames: 12 }, hit: { clip: 'Take Damage', frames: 4 } },
}
MODEL_SPECS[9] = { file: 'shield', rig: 'warden', size: 1.2, clips: human(SWORD), windup: 0.45, glow: 1 }
MODEL_SPECS[10] = { file: 'necro', size: 1.2, clips: human(SPELL), windup: 0.4, glow: 1 }
// 네 발로 긴다 — 받은 기어가기 하나로 걷고, 앞부분을 뱉기 예고로
MODEL_SPECS[11] = {
  file: 'spitter', size: 1.25, fit: 'length', windup: 0.5, glow: 1,
  clips: { walk: { clip: 'Armature|Armature|mixamo.com|Layer0', frames: 14 }, attack: { clip: 'Armature|Armature|mixamo.com|Layer0', from: 0, to: 1.2, frames: 6 } },
}
MODEL_SPECS[12] = { file: 'warden', size: 1.3, clips: human(SWORD), windup: 0.5, glow: 1 }
MODEL_SPECS[13] = {
  file: 'shade', size: 1.2, windup: 0.45, glow: 1,
  clips: { idle: { clip: 'UAL_Idle_Loop', frames: 6 }, walk: { clip: 'Armature|RunFast|baselayer', frames: 8 }, attack: { clip: 'UAL_Punch_Cross', frames: 6 }, hit: UAL_HIT, death: UAL_DEATH },
}
MODEL_SPECS[14] = { file: 'bombard', rig: 'lord', size: 1.6, fit: 'length', yaw: -Math.PI / 2, clips: BEAST, windup: 0.4, glow: 1 }
MODEL_SPECS[15] = { file: 'lord', size: 1.6, fit: 'length', yaw: -Math.PI / 2, clips: BEAST, windup: 0.5, glow: 1 }
// 총잡이 — 총은 monsters3d MODEL_EXTRAS 가 손에 붙인다
MODEL_SPECS[16] = { file: 'rifleman', rig: 'archer', size: 1.2, yaw: -Math.PI / 2, clips: human(AIM), windup: 0.4, glow: 1 }
MODEL_SPECS[17] = { file: 'hunter', rig: 'ghoul', size: 1.0, clips: { ...GHOUL_CLIPS, attack: AIM }, windup: 0.4, glow: 1 }
// 관리인 뼈대에는 겨누는 동작이 없다 — 쏠 때는 대기 동작 그대로(총은 허리에 앞으로)
MODEL_SPECS[18] = { file: 'trooper', rig: 'warden', size: 1.2, clips: human({ clip: 'UAL_Idle_Loop', frames: 4 }), windup: 0.4, glow: 1 }
MODEL_SPECS[19] = { file: 'sniper', rig: 'archer', size: 1.2, yaw: -Math.PI / 2, clips: human(AIM), windup: 0.6, glow: 1 }

// ---------------------------------------------------------------- 밝은 분위기 (2026-10-06)
// 뼈대 · 동작은 Quaternius "Ultimate Monsters"(CC0) · 겉모습은 2026-12-23 새로 만들었다.
// 괴물 행동은 그대로 · 모습만 귀엽게 (docs/밝은-분위기-개편-계획.md 2 · 3장). 모델 꼴마다 동작 이름이 다르다:
//  Big(사람 꼴): Idle · Walk · Run · Punch(근접) · Weapon(던지기 · 쏘기) · HitReact · Death
//  Blob(동글이): Idle · Walk · Bite_Front · HitRecieve · Death
//  Flying(날개): Flying_Idle · Fast_Flying · Headbutt(박치기) · Punch · HitReact · Death
// 모두 죽음 동작이 있어 억지로 넘어뜨리지 않는다(monsters3d). 정면은 +z 그대로.
const big = (attack: 'Punch' | 'Weapon', walk: 'Walk' | 'Run' = 'Walk'): ModelSpec['clips'] => ({
  idle: { clip: 'Idle', frames: 6 },
  walk: { clip: walk, frames: 10 },
  attack: { clip: attack, frames: 8 },
  hit: { clip: 'HitReact', frames: 3 },
  death: { clip: 'Death', frames: 6 },
})
const blob = (): ModelSpec['clips'] => ({
  idle: { clip: 'Idle', frames: 6 },
  walk: { clip: 'Walk', frames: 10 },
  attack: { clip: 'Bite_Front', frames: 8 },
  hit: { clip: 'HitRecieve', frames: 3 },
  death: { clip: 'Death', frames: 6 },
})
const fly = (attack: 'Headbutt' | 'Punch'): ModelSpec['clips'] => ({
  idle: { clip: 'Flying_Idle', frames: 6 },
  walk: { clip: 'Fast_Flying', frames: 8 },
  attack: { clip: attack, frames: 8 },
  hit: { clip: 'HitReact', frames: 3 },
  death: { clip: 'Death', frames: 6 },
})

/** 밝은 분위기의 괴물 모델 (종류 번호 → 모델) */
export const CUTE_SPECS: (ModelSpec | undefined)[] = []
CUTE_SPECS[0] = { file: 'cute_slime', size: 0.7, clips: blob(), windup: 0.45 } // 구울 → 말랑 슬라임
CUTE_SPECS[1] = { file: 'cute_cactus', size: 1.0, clips: big('Weapon'), windup: 0.4 } // 해골 궁수 → 가시 선인장
CUTE_SPECS[2] = { file: 'cute_puffer', size: 0.95, clips: fly('Headbutt'), windup: 0.5 } // 부푼 시체 → 빵빵 복어
CUTE_SPECS[3] = { file: 'cute_mushking', size: 1.05, clips: big('Punch'), windup: 0.5 } // 도살자 → 술래 버섯왕
CUTE_SPECS[4] = { file: 'cute_bunny', size: 0.8, clips: big('Punch', 'Run') } // 보물 고블린 → 보물 토끼 (늘 도망 — 뜀)
CUTE_SPECS[5] = { file: 'cute_dino', size: 0.9, clips: big('Punch', 'Run'), windup: 0.45 } // 늑대 → 꼬마 공룡
CUTE_SPECS[6] = { file: 'cute_bee', size: 0.8, clips: fly('Punch'), windup: 0.5 } // 독거미 → 꿀벌
CUTE_SPECS[7] = { file: 'cute_mushnub', size: 1.0, clips: blob(), windup: 0.5 } // 버섯 주술사 → 치유 버섯
CUTE_SPECS[8] = { file: 'cute_queenbee', size: 1.15, clips: fly('Headbutt'), windup: 0.45 } // 거미 여왕 → 여왕벌
CUTE_SPECS[9] = { file: 'cute_ninja', size: 1.05, clips: big('Weapon'), windup: 0.45, suit: 0xff8fc0 } // 방패병 → 분홍 진행요원
CUTE_SPECS[10] = { file: 'cute_wizard', size: 1.0, clips: blob(), windup: 0.4 } // 강령술사 → 꼬마 마법사
CUTE_SPECS[11] = { file: 'cute_squid', size: 1.0, clips: fly('Punch'), windup: 0.5 } // 산성 토사꾼 → 먹물 오징어
CUTE_SPECS[12] = { file: 'cute_yeti', size: 1.1, clips: big('Punch'), windup: 0.5 } // 관리인 → 진행요원 반장
CUTE_SPECS[13] = { file: 'cute_ghost', size: 1.0, clips: fly('Headbutt'), windup: 0.45 } // 그림자 → 장난꾸러기 유령
CUTE_SPECS[14] = { file: 'cute_imp', size: 0.95, clips: big('Weapon'), windup: 0.4 } // 포격 악마 → 폭죽 꼬마 도깨비
CUTE_SPECS[15] = { file: 'cute_dragon', size: 1.25, clips: fly('Headbutt'), windup: 0.5 } // 심연의 군주 → 파티 드래곤
// 총잡이 넷 → 물총 진행요원 (2026-10-17 · 분홍 진행요원과 같은 모델 · 옷 색 · 별 색 · 물총 색으로 가른다)
CUTE_SPECS[16] = { file: 'cute_ninja', size: 1.05, clips: big('Weapon'), windup: 0.4, suit: 0x6cc8ff } // 해골 소총수 → 물총 진행요원 (하늘)
CUTE_SPECS[17] = { file: 'cute_ninja', size: 1.05, clips: big('Weapon'), windup: 0.4, suit: 0xff6fa0 } // 사냥꾼 구울 → 물뿌리개 진행요원 (분홍)
CUTE_SPECS[18] = { file: 'cute_ninja', size: 1.05, clips: big('Weapon'), windup: 0.4, suit: 0xffc93c } // 지하도 경비병 → 연발 물총 진행요원 (노랑)
CUTE_SPECS[19] = { file: 'cute_ninja', size: 1.05, clips: big('Weapon'), windup: 0.5, suit: 0xb08cff } // 심연 저격수 → 저격 물총 진행요원 (보라)

/** 지금 분위기의 괴물 모델 (없으면 형체) */
export const specOf = (kind: number, bright = isBright()): ModelSpec | undefined => (bright ? CUTE_SPECS[kind] : MODEL_SPECS[kind])

/**
 * 뼈 자리 (2026-09-19): 겹쳐 그리는 도형 부품(투구 · 방패 · 곤봉 …)을 붙일 뼈. 파일마다 뼈 이름이 다르다.
 * 구울 때 프레임마다 그 뼈가 첫 장면(대기 첫 장)에서 얼마나 움직였는지를 적어 두고,
 * 그릴 때 부품에 그대로 더한다 → 투구는 머리를, 방패 · 곤봉은 손을 따라가고, 쓰러질 때 같이 넘어진다.
 * (이름은 GLTFLoader 가 다듬은 것 — 점 '.' 이 빠진다)
 */
export type AnchorName = 'head' | 'chest' | 'hips' | 'handR' | 'handL'
export const FILE_ANCHORS: Record<string, Partial<Record<AnchorName, string>>> = {
  ghoul: { head: 'headx_032', chest: 'spine_05x_018', hips: 'rootx_01', handR: 'handr_022', handL: 'handl_027' },
  archer: { head: 'Bip01_Head1_016', chest: 'Bip01_Spine4_014', hips: 'Bip01_Pelvis_01', handR: 'Bip01_R_Hand_045', handL: 'Bip01_L_Hand_021' },
  butcher: { head: 'Bip001_Head_05', chest: 'Bip001_Spine2_0105', hips: 'Bip001_Pelvis_058', handR: 'Bip001_R_Hand_086', handL: 'Bip001_L_Hand_036' },
  warden: { head: 'head_2_062', chest: 'chest_2_013', hips: 'hips_2_01', handR: 'R_wrist_2_041', handL: 'L_wrist_2_017' },
  // 방패병 — 방패 도형을 가슴에 (GLTFLoader 가 '.' 과 ' ' 를 다듬는다: "Hand.L_68" → "HandL_68")
  shield: { head: 'Head_47', chest: 'Torso_49', hips: 'Pelvis_52', handR: 'HandR_86', handL: 'HandL_68' },
  // 물총 진행요원 (Quaternius — 손 뼈가 없어 가운뎃손가락 뿌리를 손으로)
  cute_ninja: { head: 'Head', chest: 'Torso', hips: 'Hips', handR: 'Middle1R', handL: 'Middle1L' },
}

export interface BakedModel {
  parts: { geo: THREE.BufferGeometry; mat: THREE.Material }[]
  frames: number
  seg: Partial<Record<SegName, Seg>>
  windup: number
  /** 뼈 자리 → 프레임마다 첫 장면에서의 변화 (위치 3 + 회전 사원수 4 = 7개씩, 모델 좌표) */
  anchors: Partial<Record<AnchorName, Float32Array>>
  /** 뼈 자리의 첫 장면 위치 (모델 좌표 — 부품 자리 맞추기용) */
  anchorRest: Partial<Record<AnchorName, [number, number, number]>>
  /** 빛나는 눈(spec.glow 재질)의 가운데 — 프레임마다 3개씩 (모델 좌표). 🌙 눈빛 무리(monsters3d eyes)가 쓴다 */
  eye?: Float32Array
  /** 첫 장면의 키 (크기 1 일 때 · 타일 단위 — fit='length' 모델은 size 와 다르다). 조준의 머리 판정(MonsterView.bodyTop)이 쓴다 */
  height: number
}

/** 이때까지는 쉬지 않고 굽는다 (덮개 뒤에서 기다리는 중 — monsters3d busy) */
export const bakePace = { until: 0 }

/** 종류 하나를 받아 굽는다. 모델이 없는 종류면 null (굽는 코드 · 로더 · 모델 파일을 이때 받는다) */
export async function loadMonsterModel(kind: number, bright = isBright()): Promise<BakedModel | null> {
  const spec = specOf(kind, bright)
  if (!spec) return null
  const { bakeModel } = await import('./monsterBake')
  return bakeModel(spec)
}
