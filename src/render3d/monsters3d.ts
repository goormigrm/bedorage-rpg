// 몬스터 그리기. 종류마다 부품(몸통·머리·눈·팔·다리…)을 InstancedMesh 하나씩으로 두고,
// 매 프레임 몬스터마다 "뿌리 행렬 × 부품 행렬" 을 채운다 → 몬스터가 100마리여도 그리기 호출은 부품 수만큼(종류당 6~8번).
// 뼈대 애니메이션 없이 기울기·흔들림·부풀기로 움직임을 낸다. 로컬 좌표: 발 아래 원점, +y 위, 정면 +z (character3d.ts 와 같다).
//
// 분위기(2026-09-18 사용자): 디아블로·다키스트 던전풍 어두운 괴물. 캐릭터(말랑한 계란)와 대비되도록
// 창백하고 마른 살빛 · 뼈 · 썩은 녹색, 그리고 **어둠 속에서 빛나는 눈**(MeshBasic — 조명과 상관없이 보인다).

import * as THREE from 'three'
import { addNearFade } from './vision'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GIANT_VIEW, GOBLIN_KIND, GOBLIN_VIEW, MONSTER_LIST, isGiant } from '../core/monsters'
import { GameState, MS_RECOVER, MS_WINDUP, Monster } from '../core/state'
import { U } from './world3d'
import { AnchorName, BakedModel, CUTE_SPECS, loadMonsterModel, specOf } from './monsterModels'
import { isBright } from '../game/skin'
import { toonMat } from './toon'

/** 실사 모델 한 종류: 부품(재질)마다 InstancedMesh + 마리마다 고른 프레임(aFrame) + 겹쳐 그리는 도형 부품 */
interface ModelKind {
  baked: BakedModel
  meshes: InstancedMesh[]
  /** 마리마다 (프레임 a, 프레임 b, 섞는 비율) — 부품 지오메트리 모두가 같이 쓴다 */
  frame: THREE.InstancedBufferAttribute
  depth: THREE.Material
  extras: { mesh: InstancedMesh; pose: Part['pose']; s: number; dx: number; dy: number; dz: number; anchor?: Float32Array; still: boolean; flat?: boolean; rx?: number; halo?: boolean }[]
  /** 보이게 했나 (처음엔 숨겨 두고 데우기가 끝나거나 괴물이 화면에 나오면 — 2026-09-23) */
  shown: boolean
  /** 비동기 컴파일을 부탁했다 (askShow — 2026-10-08) */
  asked: boolean
  /** 🌙 눈빛 무리의 색 (THREE.Color 의 r · g · b — 빛나는 눈이 없는 종류 · ☀ 는 null) */
  halo: THREE.Color | null
  /** 눈 재질이 없는 막 보스(도살자 · 관리인)의 눈 자리: 머리 뼈의 첫 장면 자리 + BOSS_EYE (모델 좌표) · 그 뼈의 프레임별 움직임 */
  eyeAt?: { x: number; y: number; z: number; anchor: Float32Array }
}

/**
 * 실사 모델에 없는 것을 도형 부품으로 겹쳐 그린다 (2026-09-19): 해골 궁수의 **활**(예고 때 당긴다) · **빛나는 눈**.
 * part = BUILDERS 부품 번호(음수면 뒤에서 — -1 = 마지막), s = 크기(도형 몸이 모델보다 조금 크다), dy · dz = 자리 보정. 따로 인스턴스를 둔다
 * (도형 부품과 번호를 같이 쓰면 다른 부품의 옛 자리가 유령처럼 남는다).
 * at = 붙일 뼈(monsterModels FILE_ANCHORS) — 그 뼈가 첫 장면(대기 첫 장)에서 움직인 만큼 부품도 움직인다(자리 값은 첫 장면 기준).
 * still = 도형 부품 자체의 예고 · 휘두름 움직임을 끈다 (손에 든 것 — 모델의 팔이 대신 휘두른다).
 */
type Extra = { part: number; s: number; dx?: number; dy: number; dz?: number; at?: AnchorName; still?: boolean; rx?: number; halo?: number }
const MODEL_EXTRAS: Record<number, Extra[]> = {
  // 해골 모델 (궁수 · 방패병 · 강령술사 · 그림자 · 관리인): 기준 자세는 UAL 대기 첫 장(곧게 선 자세, 두개골이 맨 위).
  // 자리 값은 굽기가 적어 둔 뼈 자리(anchorRest)에서 계산했다 — 머리 뼈는 두개골 아래끝, 몸이 조금 뒤(-z) · 머리가 조금 오른쪽(-x)
  1: [
    { part: 4, s: 0.88, dx: 0.131, dy: -0.088, dz: -0.255, at: 'handL', still: true }, // 활 (왼손)
    // 눈 (2026-11-13 2차: 눈구멍을 덮는 큰 원반이라 0.7 → 0.5 — 가운데 자리는 그대로 · halo = 눈빛 무리 색)
    { part: 3, s: 0.5, dx: -0.058, dy: 0.52, dz: -0.115, at: 'head', halo: 0xff3b24 },
  ],
  // 방패병 (2026-09-24 제 모델 — Cursed Undead Soldier): 칼은 모델이 들었다 · 방패만 도형으로 몸 앞에 (정면 막기가 보이게)
  9: [
    // 자리 = 부품 자세(방패 0.04 · 0.62 · 0.36) × s + (dx, dy, dz). 가슴 뼈(0 · 0.77 · -0.15) 앞 · 조금 아래에 오게
    { part: 3, s: 0.72, dx: 0.05, dy: 0.17, dz: -0.21, at: 'chest' }, // 방패
    { part: 4, s: 0.72, dx: 0.05, dy: 0.17, dz: -0.21, at: 'chest' }, // 방패 징
  ],
  // 고블린 · 버섯 주술사 · 강령술사 · 산성 토사꾼 · 그림자는 2026-09-24 제 모델이 생겨 도형 부품을 뺐다
  // 총잡이 (2026-10-17): 총은 도형 부품을 오른손에 — 쉴 때는 총구가 아래(rx = 90°), 겨누는 동작(UAL 권총 쏘기)이 손을 들면 앞을 본다
  16: [
    // 자리 = 손 뼈 첫 자리(-0.184 · 0.674 · -0.15) - 부품 자세(0.12 · 0.84 · 0.22) × s
    { part: 4, s: 0.88, dx: -0.29, dy: -0.065, dz: -0.344, at: 'handR', still: true, rx: Math.PI / 2 }, // 소총
    { part: 3, s: 0.5, dx: -0.058, dy: 0.52, dz: -0.115, at: 'head', halo: 0xff3b24 }, // 눈
  ],
  // 구울 손은 쉴 때도 앞으로 들려 있어 총구를 앞으로 둔다(돌리지 않음 — 겨누면 허리에서 앞을 본다)
  17: [{ part: 8, s: 0.8, dx: -0.295, dy: 0.084, dz: -0.062, at: 'handR', still: true }], // 산탄총 (구울 손 -0.199 · 0.756 · 0.114)
  // 경비병은 겨누는 동작이 없는 모델(칼 휘두르기뿐) — 기관단총을 허리에 앞으로 든다
  18: [{ part: 5, s: 0.85, dx: -0.222, dy: -0.094, dz: -0.037, at: 'chest', still: true }], // 오른쪽 허리 앞(-0.12 · 0.62 · 0.15)
  19: [
    { part: 4, s: 0.88, dx: -0.29, dy: -0.065, dz: -0.344, at: 'handR', still: true, rx: Math.PI / 2 }, // 저격총
    { part: 3, s: 0.5, dx: -0.058, dy: 0.52, dz: -0.115, at: 'head', halo: 0xffd060 }, // 눈
  ],
}
/**
 * 🌙 막 보스의 눈빛 (2026-11-13 2차 — 모델에 빛나는 눈 재질이 없는 둘): 머리 뼈에서 위 · 앞으로 이만큼(모델 좌표)에 눈빛 무리.
 * 여왕은 모델의 눈 재질(spec.glow)로 · 군주는 뼈 자리가 없어 뺀다
 */
const BOSS_EYE: Record<number, { c: number; y: number; z: number }> = {
  3: { c: 0xff4a2a, y: 0.07, z: 0.1 },
  12: { c: 0xff7a2a, y: 0.06, z: 0.1 },
}
/** 밝은 분위기에서 겹쳐 그리는 부품 — 총잡이 진행요원의 물총만 (다른 귀여운 모델은 제 모습 그대로) */
// 진행요원 손(가운뎃손가락 뿌리 -0.431 · 0.232 · -0.231)은 쉴 때 낮게 늘어져 있고 'Weapon' 동작도 팔을 높이 들지 않는다 → 총구를 앞으로 둔 채 손에
const CUTE_HAND: Extra = { part: 4, s: 0.8, dx: -0.527, dy: -0.44, dz: -0.407, at: 'handR', still: true }
const CUTE_EXTRAS: Record<number, Extra[]> = {
  16: [CUTE_HAND],
  17: [{ ...CUTE_HAND, part: 8 }],
  // 가슴 뼈(0.016 · 0.459 · -0.269) 아래 오른쪽 허리 앞(-0.2 · 0.33 · 0.12)
  18: [{ part: 5, s: 0.8, dx: -0.296, dy: -0.342, dz: -0.056, at: 'chest', still: true }],
  19: [CUTE_HAND],
}

/**
 * 프레임 고르기 셰이더 (2026-09-19 · 성능): three 의 인스턴스 모양 키는 정점마다 프레임 수(30~40장)만큼 가중치를 읽어 더한다.
 * 이 게임은 한 마리에 늘 두 장만 섞으므로, 인스턴스 속성 aFrame = (a, b, t) 로 두 장만 읽게 바꾼다 —
 * 정점마다 읽기가 40번 → 4번, 매 프레임 올리던 가중치 텍스처(마리 × 장 수)도 없어진다. 그림자(깊이) 재질도 같이 바꾼다.
 */
function frameShader(mat: THREE.Material): void {
  // 툰 먹선(toon.ts addInk)처럼 앞서 단 것이 있으면 이어 부른다 (2026-10-08 — 덮어쓰면 먹선이 사라졌다)
  const prev = mat.onBeforeCompile
  const prevKey = mat.customProgramCacheKey.bind(mat)
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aFrame;')
      .replace(
        '#include <morphtarget_vertex>',
        `#ifdef USE_MORPHTARGETS
	transformed = mix( getMorph( gl_VertexID, int( aFrame.x + 0.5 ), 0 ).xyz, getMorph( gl_VertexID, int( aFrame.y + 0.5 ), 0 ).xyz, aFrame.z );
#endif`,
      )
      .replace(
        '#include <morphnormal_vertex>',
        `#ifdef USE_MORPHNORMALS
	objectNormal = mix( getMorph( gl_VertexID, int( aFrame.x + 0.5 ), 1 ).xyz, getMorph( gl_VertexID, int( aFrame.y + 0.5 ), 1 ).xyz, aFrame.z );
#endif`,
      )
  }
  mat.customProgramCacheKey = () => `${prevKey()}|monster-frame`
}

/** 손에 든 부품: 도형 자체의 움직임 없이 (모델의 팔이 휘두른다) */
/**
 * 밝은 분위기 (2026-10-06 — 사용자 결정 "진행요원 가면은 우리 기호 ♡ ☆ ◇"): 진행요원 머리 위에 기호 하나.
 * 위에서 내려다보는 카메라라 얼굴 가면은 거의 안 보인다 → 머리 위에 납작하게 띄워 늘 화면 쪽으로 바로 서게 한다(flat).
 */
const BRIGHT_BADGE: Record<number, { shape: 0 | 1 | 2; color: number }> = {
  9: { shape: 0, color: 0xffffff }, // 분홍 진행요원 ♡
  12: { shape: 2, color: 0xffe066 }, // 진행요원 반장 ◇
  // 물총 진행요원 넷 ☆ (2026-10-17 총잡이 — 물총 색과 같은 별)
  16: { shape: 1, color: 0x3fc8ff },
  17: { shape: 1, color: 0xff5f9e },
  18: { shape: 1, color: 0xffc21f },
  19: { shape: 1, color: 0xa77bff },
}
/** 3인칭 기호 크기 (카메라 거리 칸 → 배율): 3칸 안 0 · 9칸부터 1 */
export const badgeScale = (d: number): number => (d <= 3 ? 0 : Math.min(1, d / 9) * Math.min(1, (d - 3) / 1.5))
const badgeGeos: THREE.BufferGeometry[] = []
/** 기호 모양 (0 = ♡ · 1 = ☆ · 2 = ◇) — 너비 약 0.34, 바닥에 눕혀 위를 본다(위쪽 끝이 화면 위) */
function badgeGeometry(shape: 0 | 1 | 2): THREE.BufferGeometry {
  if (badgeGeos[shape]) return badgeGeos[shape]
  const s = new THREE.Shape()
  const r = 0.17
  if (shape === 0) {
    s.moveTo(0, -r)
    s.bezierCurveTo(-r * 1.4, r * 0.1, -r * 0.7, r * 1.2, 0, r * 0.4)
    s.bezierCurveTo(r * 0.7, r * 1.2, r * 1.4, r * 0.1, 0, -r)
  } else if (shape === 1) {
    for (let k = 0; k < 10; k++) {
      const a = Math.PI / 2 + (k * Math.PI) / 5
      const rr = k % 2 === 0 ? r : r * 0.45
      if (k === 0) s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr)
      else s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr)
    }
  } else {
    s.moveTo(0, r)
    s.lineTo(r * 0.75, 0)
    s.lineTo(0, -r)
    s.lineTo(-r * 0.75, 0)
  }
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false, curveSegments: 8 })
  // 눕힌다: 모양의 위(+y)가 화면 위(-z), 두께는 위(+y)로
  g.rotateX(-Math.PI / 2)
  badgeGeos[shape] = g
  return g
}

const STILL = { walk: 0, move: 0, wind: 0, swing: 0, flash: 0, crit: false, dead: 0, squash: 0, squashV: 0, yaw: 0 }
const ONE = new THREE.Vector3(1, 1, 1)

/** 몬스터가 매 프레임 넘기는 움직임 상태 */
interface Anim {
  /** 걸음 위상 */
  walk: number
  /** 이동 중 (0..1 부드럽게) */
  move: number
  /** 예고 진행 0..1 (예고 중이 아니면 0) */
  wind: number
  /** 공격 직후 휘두름 1 → 0 */
  swing: number
  /** 맞은 번쩍임 1 → 0 */
  flash: number
  /** 치명타였나 (번쩍임 색) */
  crit: boolean
  /** 쓰러짐 0 → 1 (시체) */
  dead: number
  /** 몸 크기 흔들림 (스프링) */
  squash: number
  squashV: number
  /** 보간한 바라보는 각 (라디안) */
  yaw: number
  /** 정예 (크게 · 금빛으로 달아오른다) */
  elite?: boolean
  /** 우두머리 (더 크게) */
  unique?: boolean
  /** 막 보스 — 맞아도 그림이 밀려 보이지 않는다 (보스는 밀리지 않는다 — 2026-09-24) */
  boss?: boolean
  /** 보스 방의 거대한 막 보스 (그림 4배 — core/monsters isGiant) */
  giant?: boolean
  /** 숨쉬기 위상 (마리마다 달라야 떼가 한 박자로 부풀지 않는다) */
  ph?: number
  /** 맞아서 밀린 만큼 (MVis 것 — 밀린 쪽으로 몸이 젖혀진다) */
  kx?: number
  kz?: number
  /** ☀ 쓰러진 뒤 지난 시간(초) — 퐁 터지고 납작해졌다 사라진다 (cutePop). 없으면 예전 시체 */
  pop?: number
  /** 막 보스의 분노 단계 (판의 Monster.stage — 0 이면 평소): 몸이 붉게 달아오르고 숨이 거칠어진다 · 눈빛이 커진다 */
  rage?: number
}

interface Part {
  mesh: InstancedMesh
  /** 부품의 로컬 행렬을 anim 으로 만든다 */
  pose: (a: Anim, o: THREE.Object3D) => void
  /** 맞으면 번쩍이는 부품 (살·뼈). 눈은 안 번쩍인다 */
  flashes: boolean
}

type InstancedMesh = THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>

interface Corpse {
  kind: number
  x: number
  z: number
  yaw: number
  t: number
  /** 날아가는 속도 (쏜 쪽 반대로 — 손맛) */
  vx: number
  vz: number
  /** 튀어 오른 높이 · 위로 속도 (2026-10-08 F3 — 전에는 바닥을 미끄러지기만 했다) */
  y: number
  vy: number
  /** 정예·우두머리였나 (시체도 큰 몸 그대로) */
  elite?: boolean
  unique?: boolean
  giant?: boolean
}

interface MVis extends Anim {
  seen: number
  /** 맞아서 밀린 만큼 (그림만 — sim 위치와 따로, 곧 돌아온다) */
  kx: number
  kz: number
  /** 지난 프레임의 판 상태 (예고 → 쉼으로 넘어간 순간 = 쏜 순간) */
  pst: number
  /** 거대한 보스의 걸음 수 (디딜 때마다 먼지 — onStep) */
  stepN?: number
}

const CAP = 220

/**
 * 이번 프레임에 쓴 인스턴스(n 개)만 GPU 로 올린다 (2026-10-17 사용자: "약간의 끊김"). 전에는 괴물 종류마다 부품 묶음
 * (지금 168 개)을 **보이지 않는 종류까지** 매 프레임 통째로(220 칸 × 64 바이트 + 색) 올렸다 — 초당 수백 MB 를 보내
 * 윈도우 크롬(ANGLE · D3D11)이 0.15초씩 멈췄다
 */
function upload(mesh: THREE.InstancedMesh, n: number, color: boolean): void {
  const m = mesh.instanceMatrix
  m.clearUpdateRanges()
  m.addUpdateRange(0, n * 16)
  m.needsUpdate = true
  const c = mesh.instanceColor
  if (color && c) {
    c.clearUpdateRanges()
    c.addUpdateRange(0, n * 3)
    c.needsUpdate = true
  }
}
/** 네 발 짐승 (쓰러지면 옆으로 눕는다): 늑대 · 독거미 · 거미 여왕 · 산성 토사꾼(기는 사람 — 2026-09-24) · 포격 악마 · 심연의 군주(balrog — 2026-09-23) — MONSTER_LIST 번호 */
const QUADRUPEDS = new Set([5, 6, 8, 11, 14, 15])
const SPIDER_KIND = 6
/** 옆으로 눕거나 뒤집힐 때 들어 올리는 높이 (크기 1 기준 타일) */
const FALL_LIFT: Record<number, number> = { 5: 0.13, 6: 0.22, 8: 0.45, 14: 0.3, 15: 0.3 }
/** 시체가 바닥에 남는 시간 (초) — 디아블로 2 처럼 싸운 자리에 시체가 쌓인다. 끝 1초 동안 가라앉는다 */
const CORPSE_LIFE = 24
const CORPSE_MAX = 90
/**
 * ☀ 귀여운 괴물이 쓰러진 뒤 사라지기까지 (초 · 정예는 1.25배 — 2026-11-13 2차): 누운 시체가 24초 쌓이는 것은 🌙 의 맛이고,
 * ☀ 에서는 퐁 터져 납작해졌다 사라지는 쪽이 그림체에 맞다(막 보스는 예전대로 남는다)
 */
const POP_LIFE = 2.2
/** ☀ 모델 꼴 (monsterModels big · blob · fly) — 쓰러지는 모습이 꼴마다 다르다: 0 사람 꼴 · 1 동글이 · 2 날개 */
const CUTE_FAM: number[] = CUTE_SPECS.map((sp) => (sp?.clips.idle?.clip === 'Flying_Idle' ? 2 : sp?.clips.attack?.clip === 'Bite_Front' ? 1 : 0))
const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
/** 도형 괴물 부품: 툰 명암 + 먹선 (2026-10-08 G8 — 실사 모델 · 계란과 한 그림체) */
const lambert = (color: number) => toonMat({ color })
const glow = (color: number) => new THREE.MeshBasicMaterial({ color })

function cap(r: number, len: number): THREE.BufferGeometry {
  return new THREE.CapsuleGeometry(r, len, 3, 6)
}

/** 부품 하나 = 지오메트리 + 재질 + 자세 함수 */
function part(geo: THREE.BufferGeometry, mat: THREE.Material, flashes: boolean, pose: (a: Anim, o: THREE.Object3D) => void, shadow = true): Part {
  const mesh = new THREE.InstancedMesh(geo, mat, CAP) as InstancedMesh
  mesh.count = 0
  mesh.frustumCulled = false
  mesh.castShadow = shadow
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  if (flashes) {
    const white = new THREE.Color(1, 1, 1)
    for (let i = 0; i < CAP; i++) mesh.setColorAt(i, white)
  }
  return { mesh, pose, flashes }
}

const sin = Math.sin
/** 그리기 시계 (MonsterView.update 가 적는다) — 빛나는 눈이 일렁인다 (부품 자세 함수는 시각을 받지 않는다) */
let NOW = 0
const flick = (a: Anim): number => 1 + 0.1 * sin(NOW * 7 + (a.ph ?? 0) * 5) + 0.05 * sin(NOW * 17 + (a.ph ?? 0))

/** 구울: 굽은 등, 긴 팔을 늘어뜨리고, 예고 때 두 팔을 치켜든다. 도살자(보스)는 같은 뼈대에 붉은 살 · 붉은 눈 · 앞치마 */
function ghoulParts(skinColor = 0x7d8479, eyeColor = 0xd6ff5c, darkColor = 0x3d3a36): Part[] {
  // 창백한 회녹색 살 — 등불(따뜻한 빛) 아래에서 노랗게 뜨지 않도록 채도를 낮춘다
  const skin = lambert(skinColor)
  const dark = lambert(darkColor)
  const eye = glow(eyeColor)
  const legGeo = cap(0.07, 0.2)
  const armGeo = cap(0.055, 0.46)
  return [
    part(new THREE.SphereGeometry(0.5, 12, 10), skin, true, (a, o) => {
      const lean = 0.55 + a.move * 0.15 - a.wind * 0.35 + a.swing * 0.5
      o.position.set(0, 0.52 + Math.abs(sin(a.walk)) * 0.04 * a.move, -0.02)
      o.rotation.set(lean, 0, sin(a.walk) * 0.08 * a.move)
      o.scale.set(0.36 * (1 + a.squash * 0.3), 0.42 * (1 - a.squash * 0.3), 0.33)
    }),
    part(new THREE.SphereGeometry(0.5, 10, 8), skin, true, (a, o) => {
      o.position.set(0, 0.76 - a.wind * 0.02, 0.24 + a.swing * 0.08)
      o.rotation.set(0.3 - a.wind * 0.4, 0, 0)
      o.scale.set(0.36, 0.32, 0.4)
    }),
    // 턱 (벌린 입 — 어두운 색)
    part(new THREE.SphereGeometry(0.5, 8, 6), dark, false, (a, o) => {
      o.position.set(0, 0.69 - a.wind * 0.03, 0.36 + a.swing * 0.08)
      o.rotation.set(0.2, 0, 0)
      o.scale.set(0.2, 0.08 + a.wind * 0.06, 0.12)
    }, false),
    // 눈 두 개를 한 부품으로
    part(mergeGeometries([new THREE.SphereGeometry(0.036, 6, 5).translate(-0.075, 0, 0), new THREE.SphereGeometry(0.036, 6, 5).translate(0.075, 0, 0)])!, eye, false, (a, o) => {
      o.position.set(0, 0.8 - a.wind * 0.02, 0.4 + a.swing * 0.08)
      o.rotation.set(0.3 - a.wind * 0.4, 0, 0)
      o.scale.setScalar(1 + a.wind * 0.5)
    }, false),
    // 팔 (왼·오른)
    ...[-1, 1].map((side) =>
      part(armGeo, skin, true, (a, o) => {
        // 늘어뜨림(앞으로) → 예고 때 치켜듦(뒤로) → 휘두름
        const swingF = sin(a.walk + (side > 0 ? 0 : Math.PI)) * 0.35 * a.move
        const rx = 1.0 + swingF - a.wind * 2.3 + a.swing * 1.6
        o.position.set(side * 0.26, 0.6, 0.1)
        o.rotation.set(rx, 0, side * 0.15)
        o.scale.setScalar(1)
        // 캡슐 중심이 어깨 아래로 오도록 앞으로 내민다
        o.translateY(-0.25)
      }),
    ),
    ...[-1, 1].map((side) =>
      part(legGeo, dark, false, (a, o) => {
        o.position.set(side * 0.13, 0.2, -0.05)
        o.rotation.set(sin(a.walk + (side > 0 ? 0 : Math.PI)) * 0.6 * a.move, 0, 0)
        o.scale.setScalar(1)
      }),
    ),
  ]
}

/** 해골 궁수: 누더기 두건 · 갈비뼈 · 해골 · 붉은 눈구멍 · 활 */
function archerParts(boneColor = 0xd9d1bb, clothColor = 0x2e2530, eyeColor = 0xff3b24): Part[] {
  const bone = lambert(boneColor)
  const cloth = lambert(clothColor)
  const wood = lambert(0x5c3b22)
  const eye = glow(eyeColor)
  return [
    // 두건 망토 (원뿔 치마)
    part(new THREE.ConeGeometry(0.3, 0.72, 10, 1, true), cloth, false, (a, o) => {
      o.position.set(0, 0.4, 0)
      o.rotation.set(0.05 * a.move, 0, sin(a.walk) * 0.05 * a.move)
      o.scale.setScalar(1)
    }),
    // 갈비뼈
    part(new THREE.SphereGeometry(0.5, 10, 8), bone, true, (a, o) => {
      o.position.set(0, 0.86 + Math.abs(sin(a.walk)) * 0.03 * a.move, 0)
      o.rotation.set(0.1 - a.wind * 0.15, 0, 0)
      o.scale.set(0.4 * (1 + a.squash * 0.2), 0.46 * (1 - a.squash * 0.2), 0.3)
    }),
    // 해골
    part(new THREE.SphereGeometry(0.5, 10, 8), bone, true, (a, o) => {
      o.position.set(0, 1.18, 0.03)
      o.rotation.set(-a.wind * 0.15, 0, 0)
      o.scale.set(0.3, 0.32, 0.32)
    }),
    part(mergeGeometries([new THREE.SphereGeometry(0.04, 6, 5).translate(-0.065, 0, 0), new THREE.SphereGeometry(0.04, 6, 5).translate(0.065, 0, 0)])!, eye, false, (a, o) => {
      o.position.set(0, 1.2, 0.17)
      o.rotation.set(-a.wind * 0.15, 0, 0)
      o.scale.setScalar((1 + a.wind * 0.8) * flick(a))
    }, false),
    // 활: 반원 고리를 세워서 앞에 든다. 예고 때 당긴다(앞으로 조금)
    part(new THREE.TorusGeometry(0.34, 0.025, 4, 14, Math.PI), wood, false, (a, o) => {
      o.position.set(0.06, 0.9, 0.3 + a.wind * 0.06)
      o.rotation.set(0, Math.PI / 2, Math.PI / 2)
      o.scale.setScalar(1)
    }),
    // 두 팔 (활 쪽으로 뻗는다)
    part(mergeGeometries([cap(0.035, 0.34).rotateX(Math.PI / 2).translate(-0.14, 0, 0.16), cap(0.035, 0.34 - 0.12).rotateX(Math.PI / 2).translate(0.14, 0, 0.1)])!, bone, true, (a, o) => {
      o.position.set(0, 0.92, 0.02)
      o.rotation.set(0, 0, 0)
      o.scale.set(1, 1, 1 + a.wind * 0.25)
    }),
    ...[-1, 1].map((side) =>
      part(cap(0.04, 0.3), bone, false, (a, o) => {
        o.position.set(side * 0.1, 0.22, 0)
        o.rotation.set(sin(a.walk + (side > 0 ? 0 : Math.PI)) * 0.5 * a.move, 0, 0)
        o.scale.setScalar(1)
      }),
    ),
  ]
}

/** 부푼 시체: 부은 배 · 작은 머리 · 고름 물집. 예고(부풀기) 동안 점점 커지며 붉게 깜빡인다 */
function bloaterParts(): Part[] {
  const flesh = lambert(0x9aa46c)
  const dark = lambert(0x5d5a4a)
  const pus = lambert(0xc8d25c)
  const eye = glow(0xffe05c)
  const blisters = mergeGeometries([
    new THREE.SphereGeometry(0.08, 6, 5).translate(0.24, 0.12, 0.36),
    new THREE.SphereGeometry(0.06, 6, 5).translate(-0.3, -0.05, 0.3),
    new THREE.SphereGeometry(0.07, 6, 5).translate(0.05, 0.3, 0.38),
    new THREE.SphereGeometry(0.05, 6, 5).translate(-0.12, -0.25, 0.42),
  ])!
  const belly = (a: Anim, o: THREE.Object3D) => {
    const swell = 1 + a.wind * 0.45 + sin(a.wind * 40) * 0.04 * a.wind
    o.position.set(0, 0.56 + Math.abs(sin(a.walk)) * 0.03 * a.move, 0)
    o.rotation.set(0.05, 0, sin(a.walk) * 0.1 * a.move)
    o.scale.set(swell * (1 + a.squash * 0.25), swell * (1 - a.squash * 0.25), swell)
  }
  return [
    part(new THREE.SphereGeometry(0.5, 14, 12).scale(1, 0.95, 1), flesh, true, belly),
    part(blisters, pus, true, belly),
    part(new THREE.SphereGeometry(0.5, 10, 8), flesh, true, (a, o) => {
      o.position.set(0, 1.05 + a.wind * 0.18, 0.12)
      o.rotation.set(0.2, 0, 0)
      o.scale.set(0.26, 0.24, 0.26)
    }),
    part(mergeGeometries([new THREE.SphereGeometry(0.028, 6, 5).translate(-0.05, 0, 0), new THREE.SphereGeometry(0.028, 6, 5).translate(0.05, 0, 0)])!, eye, false, (a, o) => {
      o.position.set(0, 1.07 + a.wind * 0.18, 0.24)
      o.rotation.set(0, 0, 0)
      o.scale.setScalar(1)
    }, false),
    ...[-1, 1].map((side) =>
      part(cap(0.1, 0.14), dark, false, (a, o) => {
        o.position.set(side * 0.2, 0.15, 0)
        o.rotation.set(sin(a.walk + (side > 0 ? 0 : Math.PI)) * 0.4 * a.move, 0, 0)
        o.scale.setScalar(1)
      }),
    ),
    ...[-1, 1].map((side) =>
      part(cap(0.07, 0.16), flesh, true, (a, o) => {
        o.position.set(side * 0.5 * (1 + a.wind * 0.4), 0.62, 0.05)
        o.rotation.set(0.4, 0, side * 0.9)
        o.scale.setScalar(1)
      }),
    ),
  ]
}

/** 도살자: 구울 뼈대를 키우고 붉은 살 · 핏빛 눈 · 가죽 앞치마 · 큰 식칼 */
function butcherParts(): Part[] {
  const parts = ghoulParts(0x8a5a50, 0xff2a1a, 0x2a1a14)
  const leather = lambert(0x4a3020)
  const steel = lambert(0x9aa0a6)
  parts.push(
    part(new THREE.SphereGeometry(0.5, 10, 8), leather, false, (a, o) => {
      o.position.set(0, 0.42, 0.12)
      o.rotation.set(0.5, 0, 0)
      o.scale.set(0.34, 0.3, 0.2)
      void a
    }),
    // 식칼: 오른팔 끝의 넓적한 날 — 휘두를 때 팔과 함께 돈다
    part(new THREE.BoxGeometry(0.06, 0.42, 0.28), steel, true, (a, o) => {
      const rx = 1.0 - a.wind * 2.3 + a.swing * 1.6
      o.position.set(0.3, 0.6, 0.1)
      o.rotation.set(rx, 0, 0.15)
      o.translateY(-0.62)
      o.scale.setScalar(1)
    }),
  )
  return parts
}

/** 보물 고블린: 작고 구부정한 초록 몸 · 등에 불룩한 금 자루 (반짝) · 큰 귀 */
function goblinParts(): Part[] {
  const skin = lambert(0x6a8a4a)
  const sack = lambert(0xc89a3a)
  const gold = glow(0xffd84a)
  const eye = glow(0xffe05c)
  return [
    part(new THREE.SphereGeometry(0.5, 10, 8), skin, true, (a, o) => {
      o.position.set(0, 0.42 + Math.abs(sin(a.walk)) * 0.06 * a.move, 0.04)
      o.rotation.set(0.5, 0, sin(a.walk) * 0.12 * a.move)
      o.scale.set(0.3, 0.34, 0.28)
    }),
    part(new THREE.SphereGeometry(0.5, 10, 8), skin, true, (a, o) => {
      o.position.set(0, 0.66 + a.wind * 0, 0.2)
      o.rotation.set(0.2, 0, 0)
      o.scale.set(0.3, 0.26, 0.3)
    }),
    part(mergeGeometries([new THREE.ConeGeometry(0.06, 0.3, 5).rotateZ(1.2).translate(-0.2, 0, 0), new THREE.ConeGeometry(0.06, 0.3, 5).rotateZ(-1.2).translate(0.2, 0, 0)])!, skin, true, (a, o) => {
      o.position.set(0, 0.72, 0.2)
      o.scale.setScalar(1)
      void a
    }),
    part(mergeGeometries([new THREE.SphereGeometry(0.03, 6, 5).translate(-0.06, 0, 0), new THREE.SphereGeometry(0.03, 6, 5).translate(0.06, 0, 0)])!, eye, false, (a, o) => {
      o.position.set(0, 0.7, 0.34)
      o.scale.setScalar(1)
      void a
    }, false),
    // 금 자루: 등 뒤에서 흔들린다
    part(new THREE.SphereGeometry(0.5, 12, 10), sack, true, (a, o) => {
      o.position.set(0, 0.62 + sin(a.walk * 2) * 0.03 * a.move, -0.22)
      o.rotation.set(0, 0, sin(a.walk) * 0.2 * a.move)
      o.scale.set(0.34, 0.38, 0.3)
    }),
    part(new THREE.SphereGeometry(0.05, 6, 5), gold, false, (a, o) => {
      o.position.set(0.08, 0.95, -0.2)
      o.scale.setScalar(1 + sin(a.walk * 3) * 0.3)
    }, false),
    ...[-1, 1].map((side) =>
      part(cap(0.05, 0.16), skin, false, (a, o) => {
        o.position.set(side * 0.1, 0.16, 0)
        o.rotation.set(sin(a.walk + (side > 0 ? 0 : Math.PI)) * 0.9 * a.move, 0, 0)
        o.scale.setScalar(1)
      }),
    ),
  ]
}

/** 늑대: 낮고 긴 몸 · 뾰족한 주둥이 · 네 다리 · 붉은 눈. 예고 때 몸을 낮췄다가 덤빈다 */
function wolfParts(): Part[] {
  const fur = lambert(0x7a7266)
  const dark = lambert(0x3e3a34)
  const eye = glow(0xff4a2a)
  const leg = cap(0.05, 0.22)
  const legs: [number, number][] = [[-0.12, 0.2], [0.12, 0.2], [-0.12, -0.2], [0.12, -0.2]]
  return [
    part(cap(0.18, 0.5).rotateX(Math.PI / 2), fur, true, (a, o) => {
      o.position.set(0, 0.34 - a.wind * 0.08 + Math.abs(sin(a.walk * 2)) * 0.03 * a.move, a.swing * 0.12)
      o.rotation.set(-a.wind * 0.15, 0, 0)
      o.scale.set(1, 1 - a.squash * 0.3, 1)
    }),
    part(new THREE.SphereGeometry(0.16, 10, 8), fur, true, (a, o) => {
      o.position.set(0, 0.42 - a.wind * 0.1, 0.42 + a.swing * 0.15)
      o.scale.set(1, 0.9, 1.1)
    }),
    part(new THREE.ConeGeometry(0.08, 0.22, 6).rotateX(Math.PI / 2), dark, false, (a, o) => {
      o.position.set(0, 0.38 - a.wind * 0.1, 0.6 + a.swing * 0.15)
      o.scale.setScalar(1)
    }),
    part(mergeGeometries([new THREE.ConeGeometry(0.05, 0.12, 4).translate(-0.08, 0, 0), new THREE.ConeGeometry(0.05, 0.12, 4).translate(0.08, 0, 0)])!, fur, false, (a, o) => {
      o.position.set(0, 0.58 - a.wind * 0.1, 0.4 + a.swing * 0.15)
      o.scale.setScalar(1)
    }),
    part(mergeGeometries([new THREE.SphereGeometry(0.025, 6, 5).translate(-0.06, 0, 0), new THREE.SphereGeometry(0.025, 6, 5).translate(0.06, 0, 0)])!, eye, false, (a, o) => {
      o.position.set(0, 0.47 - a.wind * 0.1, 0.55 + a.swing * 0.15)
      o.scale.setScalar(1 + a.wind * 0.6)
    }, false),
    part(cap(0.04, 0.3).rotateX(-0.9), fur, false, (a, o) => {
      o.position.set(0, 0.4, -0.45)
      o.rotation.set(0, sin(a.walk * 2) * 0.4 * a.move, 0)
      o.scale.setScalar(1)
    }),
    ...legs.map(([lx, lz], k) =>
      part(leg, dark, false, (a, o) => {
        o.position.set(lx, 0.15, lz)
        o.rotation.set(sin(a.walk * 2 + (k % 2 === 0 ? 0 : Math.PI) + (k < 2 ? 0 : Math.PI / 2)) * 0.7 * a.move, 0, 0)
        o.scale.setScalar(1)
      }),
    ),
  ]
}

/** 독거미 · 거미 여왕: 둥근 배 · 작은 머리 · 다리 여덟(한쪽 넷씩) · 붉은 눈 여럿. 여왕은 보랏빛 배에 흰 무늬 */
function spiderParts(queen = false): Part[] {
  const body = lambert(queen ? 0x6a3a76 : 0x4e4238)
  const mark = lambert(queen ? 0xe8e0f0 : 0xb03a2a)
  const leg = lambert(0x3a322c)
  const eye = glow(0xff2a2a)
  const legGeo = (side: number) =>
    mergeGeometries([0, 1, 2, 3].map((k) => cap(0.025, 0.42).rotateZ(side * 1.0).rotateY(side * (0.9 - k * 0.55)).translate(side * 0.22, 0.18, 0.18 - k * 0.12)))!
  return [
    part(new THREE.SphereGeometry(0.34, 12, 10), body, true, (a, o) => {
      o.position.set(0, 0.3 + Math.abs(sin(a.walk * 3)) * 0.02 * a.move, -0.2)
      o.scale.set(1 + a.squash * 0.2 + a.wind * 0.1, 0.85, 1.1)
    }),
    part(new THREE.SphereGeometry(0.12, 8, 6).scale(1.3, 0.4, 1), mark, false, (a, o) => {
      o.position.set(0, 0.56, -0.24)
      o.scale.setScalar(1 + a.wind * 0.1)
    }, false),
    part(new THREE.SphereGeometry(0.16, 10, 8), body, true, (a, o) => {
      o.position.set(0, 0.26, 0.16 + a.swing * 0.08)
      o.scale.set(1, 0.8, 1)
    }),
    part(mergeGeometries([-0.06, -0.02, 0.02, 0.06].map((x) => new THREE.SphereGeometry(0.02, 5, 4).translate(x, Math.abs(x) * 0.4, 0)))!, eye, false, (a, o) => {
      o.position.set(0, 0.32, 0.3 + a.swing * 0.08)
      o.scale.setScalar(1 + a.wind * 0.8)
    }, false),
    ...[-1, 1].map((side) =>
      part(legGeo(side), leg, false, (a, o) => {
        o.position.set(0, 0, 0)
        o.rotation.set(sin(a.walk * 3 + (side > 0 ? 0 : Math.PI)) * 0.2 * a.move, sin(a.walk * 3) * 0.15 * a.move, 0)
        o.scale.setScalar(1)
      }),
    ),
  ]
}

/** 버섯 주술사: 굽은 누더기 몸 · 머리 위 커다란 빛나는 버섯 갓 · 지팡이. 고칠 때 갓이 부풀어 빛난다 */
function shamanParts(): Part[] {
  const robe = lambert(0x6a5a40)
  const skin = lambert(0x9aae78)
  const cap0 = glow(0x9ad8a0)
  const staff = lambert(0x3a2a1a)
  return [
    part(new THREE.ConeGeometry(0.34, 0.9, 10), robe, true, (a, o) => {
      o.position.set(0, 0.45, 0)
      o.rotation.set(0.15, 0, sin(a.walk) * 0.05 * a.move)
      o.scale.set(1 + a.squash * 0.2, 1 - a.squash * 0.2, 1)
    }),
    part(new THREE.SphereGeometry(0.16, 10, 8), skin, true, (_a, o) => {
      o.position.set(0, 0.92, 0.1)
      o.scale.setScalar(1)
    }),
    part(new THREE.SphereGeometry(0.34, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1), cap0, false, (a, o) => {
      o.position.set(0, 1.04, 0.06)
      o.scale.setScalar(1 + a.wind * 0.35)
    }, false),
    part(cap(0.03, 1.1), staff, false, (a, o) => {
      o.position.set(0.28, 0.6, 0.12)
      o.rotation.set(0.1 - a.wind * 0.4, 0, -0.1)
      o.scale.setScalar(1)
    }),
  ]
}

/** 방패병: 녹슨 갑옷 · 투구의 빛나는 눈 틈 · 앞을 가리는 큰 방패. 예고 때 방패를 밀어 친다 */
function shieldParts(): Part[] {
  const iron = lambert(0x6a6a70)
  const dark = lambert(0x3a3a40)
  const wood = lambert(0x5a3a22)
  const eye = glow(0xffb84a)
  return [
    part(new THREE.CylinderGeometry(0.26, 0.3, 0.62, 10), iron, true, (a, o) => {
      o.position.set(0, 0.62 + Math.abs(sin(a.walk)) * 0.03 * a.move, 0)
      o.rotation.set(0.08 + a.wind * 0.1, 0, sin(a.walk) * 0.05 * a.move)
      o.scale.set(1 + a.squash * 0.2, 1 - a.squash * 0.2, 1)
    }),
    part(new THREE.CylinderGeometry(0.17, 0.2, 0.3, 10), dark, true, (_a, o) => {
      o.position.set(0, 1.08, 0.02)
      o.rotation.set(0.05, 0, 0)
      o.scale.setScalar(1)
    }),
    part(new THREE.BoxGeometry(0.22, 0.03, 0.02), eye, false, (_a, o) => {
      o.position.set(0, 1.1, 0.2)
      o.scale.setScalar(1)
    }, false),
    // 방패 (몸 앞) — 겉은 나무, 테 · 띠 · 징은 쇠 (heaterSlab)
    part(heaterSlab(1, 0.05, 0.012), wood, true, (a, o) => {
      o.position.set(0.04, 0.62 - a.wind * 0.05, 0.36 + a.swing * 0.22 - a.wind * 0.06)
      o.rotation.set(-0.05 - a.swing * 0.2, 0, 0)
      o.scale.setScalar(1)
    }),
    part(shieldIron(), iron, false, (a, o) => {
      o.position.set(0.04, 0.62 - a.wind * 0.05, 0.36 + a.swing * 0.22 - a.wind * 0.06)
      o.rotation.set(-0.05 - a.swing * 0.2, 0, 0)
      o.scale.setScalar(1)
    }),
    ...[-1, 1].map((side) =>
      part(cap(0.07, 0.24), dark, false, (a, o) => {
        o.position.set(side * 0.13, 0.2, 0)
        o.rotation.set(sin(a.walk + (side > 0 ? 0 : Math.PI)) * 0.5 * a.move, 0, 0)
        o.scale.setScalar(1)
      }),
    ),
  ]
}

/**
 * 방패 판 (2026-11-13 2차 — 납작한 갈색 네모 판자라 3인칭에서 문짝을 든 것 같았다): 위는 반듯하고 아래가 뾰족한 방패 · 몸 쪽으로 조금 휜다.
 * k = 크기 · thick = 두께 · z0 = 앞뒤 자리. 격자(가로 8 · 세로 4)의 앞 · 뒤 면 + 옆 띠
 */
function heaterSlab(k: number, thick: number, z0: number): THREE.BufferGeometry {
  const NX = 8
  const NY = 4
  const w = 0.3 * k
  const top = 0.4 * k
  const bot = -0.48 * k
  const pos: number[] = []
  const idx: number[] = []
  const at = (i: number, j: number, front: boolean): number => (front ? 0 : (NX + 1) * (NY + 1)) + j * (NX + 1) + i
  for (const front of [true, false])
    for (let j = 0; j <= NY; j++)
      for (let i = 0; i <= NX; i++) {
        const u = (i / NX) * 2 - 1
        const yb = bot * (1 - Math.pow(Math.abs(u), 2.2))
        pos.push(u * w, top + (yb - top) * (j / NY), z0 - u * u * 0.07 * k + (front ? thick / 2 : -thick / 2))
      }
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) {
      idx.push(at(i, j, true), at(i, j + 1, true), at(i + 1, j, true), at(i + 1, j, true), at(i, j + 1, true), at(i + 1, j + 1, true))
      idx.push(at(i, j, false), at(i + 1, j, false), at(i, j + 1, false), at(i + 1, j, false), at(i + 1, j + 1, false), at(i, j + 1, false))
    }
  // 옆 띠: 테두리를 앞에서 보아 시계 방향으로 돈다 (위 → 오른쪽 → 아래 → 왼쪽)
  const loop: [number, number][] = []
  for (let i = 0; i < NX; i++) loop.push([i, 0])
  for (let j = 0; j < NY; j++) loop.push([NX, j])
  for (let i = NX; i > 0; i--) loop.push([i, NY])
  for (let j = NY; j > 0; j--) loop.push([0, j])
  loop.forEach(([pi, pj], n) => {
    const [qi, qj] = loop[(n + 1) % loop.length]
    idx.push(at(pi, pj, true), at(qi, qj, true), at(pi, pj, false), at(qi, qj, true), at(qi, qj, false), at(pi, pj, false))
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}
/** 방패의 쇠: 판보다 조금 큰 뒤판(테로 보인다) + 세로 · 가로 띠 + 가운데 징 (판과 같은 자세로 그린다) */
function shieldIron(): THREE.BufferGeometry {
  const band = new THREE.BoxGeometry(0.6, 0.05, 0.02, 8, 1, 1).translate(0, 0.14, 0.045)
  const bp = band.getAttribute('position')
  for (let i = 0; i < bp.count; i++) bp.setZ(i, bp.getZ(i) - Math.pow(bp.getX(i) / 0.3, 2) * 0.07)
  return mergeGeometries([
    heaterSlab(1.09, 0.05, -0.012),
    new THREE.BoxGeometry(0.05, 0.8, 0.02).translate(0, -0.02, 0.045),
    band,
    new THREE.SphereGeometry(0.085, 10, 6).scale(1, 1, 0.55).translate(0, 0.14, 0.05),
  ])!
}

/** 강령술사: 긴 보랏빛 두건 옷 · 어둠 속 보랏빛 눈 · 해골 구슬이 달린 지팡이. 일으킬 때 지팡이를 치켜든다 */
function necroParts(): Part[] {
  const robe = lambert(0x3a2a44)
  const trim = lambert(0x6a5a3a)
  const bone = lambert(0xd8d0bc)
  const eye = glow(0xc08aff)
  const orb = glow(0xb07aff)
  return [
    part(new THREE.ConeGeometry(0.32, 1.1, 10), robe, true, (a, o) => {
      o.position.set(0, 0.55, 0)
      o.rotation.set(0.04, 0, sin(a.walk) * 0.04 * a.move)
      o.scale.set(1 + a.squash * 0.2, 1 - a.squash * 0.15, 1)
    }),
    part(new THREE.TorusGeometry(0.2, 0.03, 4, 16).rotateX(Math.PI / 2), trim, false, (_a, o) => {
      o.position.set(0, 0.62, 0)
      o.scale.setScalar(1)
    }),
    part(new THREE.SphereGeometry(0.19, 10, 8), robe, true, (a, o) => {
      o.position.set(0, 1.18, 0.02)
      o.rotation.set(0.2 - a.wind * 0.3, 0, 0)
      o.scale.set(1, 1.15, 1)
    }),
    part(mergeGeometries([new THREE.SphereGeometry(0.03, 6, 5).translate(-0.06, 0, 0), new THREE.SphereGeometry(0.03, 6, 5).translate(0.06, 0, 0)])!, eye, false, (a, o) => {
      o.position.set(0, 1.16, 0.17)
      o.scale.setScalar(1 + a.wind * 0.8)
    }, false),
    part(cap(0.025, 1.3), trim, false, (a, o) => {
      o.position.set(0.3, 0.75 + a.wind * 0.25, 0.1)
      o.rotation.set(-a.wind * 0.3, 0, -0.08)
      o.scale.setScalar(1)
    }),
    part(new THREE.SphereGeometry(0.09, 8, 6), bone, false, (a, o) => {
      o.position.set(0.3, 1.45 + a.wind * 0.3, 0.1 - a.wind * 0.1)
      o.scale.setScalar(1)
    }),
    part(new THREE.SphereGeometry(0.13, 10, 8), orb, false, (a, o) => {
      o.position.set(0.3, 1.45 + a.wind * 0.3, 0.1 - a.wind * 0.1)
      o.scale.setScalar(0.6 + a.wind * 0.9)
    }, false),
  ]
}

/** 산성 토사꾼: 굽은 부은 몸 · 목의 빛나는 산 주머니(예고 동안 부푼다) · 짧은 다리 */
function spitterParts(): Part[] {
  const skin = lambert(0x7a8458)
  const dark = lambert(0x3e4430)
  const sac = glow(0x9aff3a)
  const eye = glow(0xffe05c)
  return [
    part(new THREE.SphereGeometry(0.5, 12, 10), skin, true, (a, o) => {
      o.position.set(0, 0.5 + Math.abs(sin(a.walk)) * 0.03 * a.move, -0.04)
      o.rotation.set(0.35 - a.wind * 0.2 + a.swing * 0.4, 0, sin(a.walk) * 0.06 * a.move)
      o.scale.set(0.42 * (1 + a.squash * 0.3), 0.44 * (1 - a.squash * 0.3), 0.4)
    }),
    part(new THREE.SphereGeometry(0.5, 10, 8), skin, true, (a, o) => {
      o.position.set(0, 0.8 - a.wind * 0.06, 0.2 + a.swing * 0.1)
      o.rotation.set(0.2 - a.wind * 0.5, 0, 0)
      o.scale.set(0.28, 0.24, 0.3)
    }),
    part(new THREE.SphereGeometry(0.5, 10, 8), sac, false, (a, o) => {
      o.position.set(0, 0.64 - a.wind * 0.04, 0.3 + a.swing * 0.1)
      o.scale.setScalar(0.16 + a.wind * 0.14)
    }, false),
    part(mergeGeometries([new THREE.SphereGeometry(0.03, 6, 5).translate(-0.07, 0, 0), new THREE.SphereGeometry(0.03, 6, 5).translate(0.07, 0, 0)])!, eye, false, (a, o) => {
      o.position.set(0, 0.84 - a.wind * 0.06, 0.34 + a.swing * 0.1)
      o.scale.setScalar(1)
    }, false),
    ...[-1, 1].map((side) =>
      part(cap(0.08, 0.18), dark, false, (a, o) => {
        o.position.set(side * 0.16, 0.16, -0.02)
        o.rotation.set(sin(a.walk + (side > 0 ? 0 : Math.PI)) * 0.5 * a.move, 0, 0)
        o.scale.setScalar(1)
      }),
    ),
  ]
}

/** 관리인(보스): 검은 쇠 갑옷 거인 · 빛나는 눈 틈 · 오른손 쇠곤봉 · 왼손 등불. 내려찍기 예고 때 곤봉을 머리 위로 */
function wardenParts(): Part[] {
  const iron = lambert(0x4a4448)
  const rust = lambert(0x6a4a34)
  const dark = lambert(0x2a2628)
  const eye = glow(0xff7a2a)
  const lamp = glow(0xffd070)
  return [
    part(new THREE.SphereGeometry(0.5, 12, 10), iron, true, (a, o) => {
      o.position.set(0, 0.62 + Math.abs(sin(a.walk)) * 0.03 * a.move, 0)
      o.rotation.set(0.12 - a.wind * 0.15 + a.swing * 0.3, 0, sin(a.walk) * 0.05 * a.move)
      o.scale.set(0.44 * (1 + a.squash * 0.2), 0.46 * (1 - a.squash * 0.2), 0.36)
    }),
    part(new THREE.CylinderGeometry(0.15, 0.17, 0.26, 10), dark, true, (a, o) => {
      o.position.set(0, 1.02 - a.wind * 0.03, 0.04)
      o.rotation.set(-a.wind * 0.2, 0, 0)
      o.scale.setScalar(1)
    }),
    part(new THREE.BoxGeometry(0.2, 0.03, 0.02), eye, false, (a, o) => {
      o.position.set(0, 1.04 - a.wind * 0.03, 0.2)
      o.scale.setScalar(1 + a.wind * 0.4)
    }, false),
    // 어깨 판
    part(mergeGeometries([new THREE.SphereGeometry(0.14, 8, 6).translate(-0.3, 0, 0), new THREE.SphereGeometry(0.14, 8, 6).translate(0.3, 0, 0)])!, rust, false, (a, o) => {
      o.position.set(0, 0.86 + a.swing * 0.04, 0)
      o.scale.set(1, 0.7, 1)
    }),
    // 쇠곤봉 (오른손) — 예고 때 뒤로 치켜들고, 휘두르면 앞으로 내리친다
    part(mergeGeometries([cap(0.04, 0.5).translate(0, -0.2, 0), new THREE.CylinderGeometry(0.1, 0.1, 0.26, 8).translate(0, 0.14, 0)])!, rust, true, (a, o) => {
      o.position.set(0.34, 0.86, 0.1)
      o.rotation.set(0.9 - a.wind * 2.5 + a.swing * 2.2, 0, -0.2)
      o.scale.setScalar(1)
      o.translateY(0.3)
    }),
    // 등불 (왼손)
    part(new THREE.SphereGeometry(0.08, 8, 6), lamp, false, (a, o) => {
      o.position.set(-0.36, 0.52 + sin(a.walk) * 0.03 * a.move, 0.16)
      o.scale.setScalar(1 + sin(a.walk * 0.5) * 0.05)
    }, false),
    ...[-1, 1].map((side) =>
      part(cap(0.09, 0.26), dark, false, (a, o) => {
        o.position.set(side * 0.16, 0.22, 0)
        o.rotation.set(sin(a.walk + (side > 0 ? 0 : Math.PI)) * 0.45 * a.move, 0, 0)
        o.scale.setScalar(1)
      }),
    ),
  ]
}

/** 그림자: 떠다니는 검보랏빛 두건 망령 · 보랏빛 눈 · 긴 발톱 팔. 순간이동 예고 때 오그라들며 흐려진다 */
function shadeParts(): Part[] {
  const cloak = toonMat({ color: 0x2a1e34, transparent: true, opacity: 0.88 })
  const claw = lambert(0x4a3a56)
  const eye = glow(0xd89aff)
  const fade = (a: Anim) => 1 - a.wind * 0.75
  return [
    part(new THREE.ConeGeometry(0.34, 1.0, 10, 1, true), cloak, true, (a, o) => {
      o.position.set(0, 0.62 + sin(a.walk * 0.7) * 0.05, 0)
      o.rotation.set(0.15 + a.swing * 0.3, 0, sin(a.walk) * 0.06 * a.move)
      o.scale.setScalar(fade(a))
    }),
    part(new THREE.SphereGeometry(0.2, 10, 8), cloak, true, (a, o) => {
      o.position.set(0, 1.12 + sin(a.walk * 0.7) * 0.05, 0.06 + a.swing * 0.1)
      o.scale.set(fade(a), fade(a) * 1.1, fade(a))
    }),
    part(mergeGeometries([new THREE.SphereGeometry(0.03, 6, 5).translate(-0.06, 0, 0), new THREE.SphereGeometry(0.03, 6, 5).translate(0.06, 0, 0)])!, eye, false, (a, o) => {
      o.position.set(0, 1.12 + sin(a.walk * 0.7) * 0.05, 0.22 + a.swing * 0.1)
      o.scale.setScalar(fade(a) * (1 + a.wind))
    }, false),
    ...[-1, 1].map((side) =>
      part(cap(0.04, 0.5), claw, true, (a, o) => {
        o.position.set(side * 0.26, 0.86, 0.08)
        o.rotation.set(1.1 + a.swing * 1.4 - a.wind * 0.6, 0, side * 0.25)
        o.scale.setScalar(fade(a))
        o.translateY(-0.25)
      }),
    ),
  ]
}

/** 포격 악마: 붉은 거구 · 굽은 뿔 · 빛나는 입 · 오른팔의 굵은 포신. 쏠 때 포신이 튄다 */
function demonParts(): Part[] {
  const skin = lambert(0x8a3222)
  const horn = lambert(0xd8c8a8)
  const iron = lambert(0x3a3432)
  const mouth = glow(0xffa040)
  return [
    part(new THREE.SphereGeometry(0.5, 12, 10), skin, true, (a, o) => {
      o.position.set(0, 0.64 + Math.abs(sin(a.walk)) * 0.03 * a.move, 0)
      o.rotation.set(0.12 - a.wind * 0.1 + a.swing * 0.2, 0, sin(a.walk) * 0.05 * a.move)
      o.scale.set(0.46 * (1 + a.squash * 0.2), 0.5 * (1 - a.squash * 0.2), 0.4)
    }),
    part(new THREE.SphereGeometry(0.5, 10, 8), skin, true, (_a, o) => {
      o.position.set(0, 1.04, 0.1)
      o.scale.set(0.3, 0.28, 0.3)
    }),
    part(mergeGeometries([new THREE.ConeGeometry(0.05, 0.28, 6).rotateZ(0.5).translate(-0.14, 0.12, 0), new THREE.ConeGeometry(0.05, 0.28, 6).rotateZ(-0.5).translate(0.14, 0.12, 0)])!, horn, false, (_a, o) => {
      o.position.set(0, 1.12, 0.06)
      o.scale.setScalar(1)
    }),
    part(new THREE.BoxGeometry(0.14, 0.04, 0.02), mouth, false, (a, o) => {
      o.position.set(0, 0.98, 0.25)
      o.scale.set(1, 1 + a.wind * 2, 1)
    }, false),
    // 포신 (오른팔): 예고 때 들어 올리고, 쏘면 뒤로 튄다
    part(new THREE.CylinderGeometry(0.1, 0.12, 0.62, 10).rotateX(Math.PI / 2), iron, true, (a, o) => {
      o.position.set(0.34, 0.74 + a.wind * 0.1, 0.22 - a.swing * 0.14)
      o.rotation.set(-a.wind * 0.5, 0, 0)
      o.scale.setScalar(1)
    }),
    part(new THREE.SphereGeometry(0.07, 8, 6), mouth, false, (a, o) => {
      o.position.set(0.34, 0.74 + a.wind * 0.25, 0.54 - a.swing * 0.14)
      o.scale.setScalar(0.5 + a.wind * 1.2)
    }, false),
    ...[-1, 1].map((side) =>
      part(cap(0.09, 0.24), iron, false, (a, o) => {
        o.position.set(side * 0.16, 0.2, 0)
        o.rotation.set(sin(a.walk + (side > 0 ? 0 : Math.PI)) * 0.45 * a.move, 0, 0)
        o.scale.setScalar(1)
      }),
    ),
  ]
}

/** 심연의 군주(최종 보스): 검붉은 갑주 거인 · 뼈 뿔 왕관 · 붉게 갈라진 띠 · 등 뒤 거대한 날개 · 두 발톱 팔 */
function lordParts(): Part[] {
  const armor = lambert(0x6a2e34)
  const bone = lambert(0xd8ccb0)
  const crack = glow(0xff5a2a)
  const eye = glow(0xffd24a)
  const wing = toonMat({ color: 0x7a2a30, side: THREE.DoubleSide })
  const wingGeo = new THREE.BufferGeometry()
  wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.9, 0.5, 0, 0.8, -0.35, 0, 0, 0, 0, 0.8, -0.35, 0, 0.35, -0.5, 0], 3))
  wingGeo.computeVertexNormals()
  return [
    part(new THREE.SphereGeometry(0.5, 12, 10), armor, true, (a, o) => {
      o.position.set(0, 0.7 + Math.abs(sin(a.walk)) * 0.03 * a.move, 0)
      o.rotation.set(0.1 - a.wind * 0.12 + a.swing * 0.25, 0, sin(a.walk) * 0.04 * a.move)
      o.scale.set(0.42 * (1 + a.squash * 0.2), 0.55 * (1 - a.squash * 0.2), 0.34)
    }),
    part(new THREE.TorusGeometry(0.34, 0.035, 5, 20).rotateX(Math.PI / 2), crack, false, (a, o) => {
      o.position.set(0, 0.62, 0)
      o.scale.setScalar(1 + a.wind * 0.12)
    }, false),
    part(new THREE.SphereGeometry(0.5, 10, 8), armor, true, (a, o) => {
      o.position.set(0, 1.14 - a.wind * 0.03, 0.05)
      o.rotation.set(-a.wind * 0.2, 0, 0)
      o.scale.set(0.26, 0.28, 0.27)
    }),
    part(mergeGeometries([-0.12, -0.04, 0.04, 0.12].map((x) => new THREE.ConeGeometry(0.035, 0.26 - Math.abs(x) * 0.5, 5).translate(x, 0.12, 0)))!, bone, false, (a, o) => {
      o.position.set(0, 1.24 - a.wind * 0.03, 0.03)
      o.scale.setScalar(1)
    }),
    part(mergeGeometries([new THREE.SphereGeometry(0.03, 6, 5).translate(-0.06, 0, 0), new THREE.SphereGeometry(0.03, 6, 5).translate(0.06, 0, 0)])!, eye, false, (a, o) => {
      o.position.set(0, 1.15 - a.wind * 0.03, 0.18)
      o.scale.setScalar(1 + a.wind * 0.6)
    }, false),
    // 날개 (좌·우): 예고 때 크게 편다
    ...[-1, 1].map((side) =>
      part(wingGeo, wing, false, (a, o) => {
        o.position.set(side * 0.18, 1.0, -0.2)
        o.rotation.set(0.2, side * (0.9 - a.wind * 0.5) + (side > 0 ? 0 : Math.PI), sin(a.walk * 0.5) * 0.1)
        o.scale.setScalar(1.1 + a.wind * 0.3)
      }),
    ),
    ...[-1, 1].map((side) =>
      part(cap(0.07, 0.52), armor, true, (a, o) => {
        o.position.set(side * 0.34, 0.92, 0.08)
        o.rotation.set(0.9 - a.wind * 1.8 + a.swing * 1.8, 0, side * 0.2)
        o.scale.setScalar(1)
        o.translateY(-0.28)
      }),
    ),
    ...[-1, 1].map((side) =>
      part(cap(0.09, 0.28), armor, false, (a, o) => {
        o.position.set(side * 0.16, 0.22, 0)
        o.rotation.set(sin(a.walk + (side > 0 ? 0 : Math.PI)) * 0.4 * a.move, 0, 0)
        o.scale.setScalar(1)
      }),
    ),
  ]
}

type GunKind = 'rifle' | 'shotgun' | 'smg' | 'sniper'
/** ☀ 물총 색 (진행요원 별과 같다) · 🌙 검은 쇠 */
const TOY_GUN: Record<GunKind, number> = { rifle: 0x3fc8ff, shotgun: 0xff5f9e, smg: 0xffc21f, sniper: 0xa77bff }
/**
 * 총 (2026-10-17 총잡이): 손잡이가 원점 · 총구가 +z. 자세는 가슴 앞에서 앞을 겨눈다(도형 괴물) — 실사 모델에는 MODEL_EXTRAS 가
 * 손 · 가슴 뼈에 붙이고(rx 로 쉴 때 총구를 아래로), 예고 때 조금 들어 올린다
 */
function gunPart(kind: GunKind): Part {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)
  const tube = (r: number, l: number, x: number, y: number, z: number) => new THREE.CylinderGeometry(r, r, l, 8).rotateX(Math.PI / 2).translate(x, y, z)
  const g =
    kind === 'rifle'
      ? [box(0.06, 0.08, 0.46, 0, 0.03, 0.12), tube(0.018, 0.26, 0, 0.04, 0.48), box(0.05, 0.1, 0.18, 0, 0.0, -0.18), box(0.04, 0.1, 0.05, 0, -0.06, 0.0), box(0.035, 0.1, 0.05, 0, -0.04, 0.14)]
      : kind === 'shotgun'
        ? [tube(0.026, 0.46, -0.026, 0.05, 0.3), tube(0.026, 0.46, 0.026, 0.05, 0.3), box(0.1, 0.09, 0.2, 0, 0.03, 0.02), box(0.06, 0.12, 0.2, 0, -0.01, -0.16), box(0.04, 0.1, 0.05, 0, -0.06, 0.0)]
        : kind === 'smg'
          ? [box(0.07, 0.09, 0.28, 0, 0.03, 0.06), tube(0.02, 0.12, 0, 0.04, 0.26), box(0.04, 0.16, 0.05, 0, -0.08, 0.1), box(0.04, 0.1, 0.05, 0, -0.06, -0.03)]
          : [box(0.05, 0.07, 0.56, 0, 0.03, 0.12), tube(0.016, 0.4, 0, 0.04, 0.6), tube(0.03, 0.2, 0, 0.11, 0.1), box(0.05, 0.11, 0.2, 0, 0.0, -0.24), box(0.04, 0.1, 0.05, 0, -0.06, 0.0)]
  return part(mergeGeometries(g)!, lambert(isBright() ? TOY_GUN[kind] : 0x34343c), false, (a, o) => {
    const up = Math.max(a.wind, a.swing)
    o.position.set(0.12, 0.84 + up * 0.04, 0.22 + up * 0.06)
    o.rotation.set(0, 0, 0)
    o.scale.setScalar(1)
  })
}
/** 해골 소총수 · 심연 저격수: 궁수 뼈대에 활 대신 총 (부품 4) */
function gunSkeletonParts(kind: GunKind, bone?: number, cloth?: number, eye?: number): Part[] {
  const p = archerParts(bone, cloth, eye)
  p[4] = gunPart(kind)
  return p
}
/** 사냥꾼 구울: 갈색 구울 + 산탄총 (부품 8) */
function hunterParts(): Part[] {
  return [...ghoulParts(0x8a7a62, 0xffa040, 0x4a3a2a), gunPart('shotgun')]
}
/** 지하도 경비병: 방패 없는 방패병 + 기관단총 (부품 5) */
function trooperParts(): Part[] {
  const p = shieldParts()
  return [p[0], p[1], p[2], p[5], p[6], gunPart('smg')]
}

/** 부품 목록: MONSTER_LIST 순서 */
const BUILDERS = [
  () => ghoulParts(), () => archerParts(), bloaterParts, butcherParts, goblinParts,
  wolfParts, () => spiderParts(), shamanParts, () => spiderParts(true),
  shieldParts, necroParts, spitterParts, wardenParts,
  shadeParts, demonParts, lordParts,
  () => gunSkeletonParts('rifle'), hunterParts, trooperParts, () => gunSkeletonParts('sniper', 0x6a5048, 0x401818, 0xffd060),
]

/** 머리 위 체력 바를 띄울 높이 (타일 단위) */
// 도살자(3)는 실사 모델(Pig Demon)이 구부정해 1.05 → 0.8 · 포격 악마(14)는 네 발 짐승(balrog)이 되어 1.3 → 0.9 (2026-09-23 — 보스 이름표가 머리 위로 한참 떴다)
// 고블린 · 주술사 · 방패병 · 강령술사 · 토사꾼 · 그림자는 2026-09-24 제 모델 키에 맞췄다 (0.85 · 1.2 · 1.3 · 1.3 · 0.7 · 1.3)
/** 괴물 키 (월드 단위 — 이름표 · 말풍선 자리) */
export function monsterTop(m: { kind: number; sum?: number; elite?: number }): number {
  return MONSTER_TOP[m.kind] * (MONSTER_LIST[m.kind].r / 13) * viewScale(isGiant(m), m.kind, m.elite ?? 0)
}
/** 그릴 때 크기 배율 — 모델(put)과 이름표 · 체력 막대 높이(monsterTop)가 같이 쓴다 (정예 막대가 이마에 · 우두머리 이름표가 가슴에 박혔다) */
/** 보스 방 거대 보스 말고는 그림만 1.3배 — 맞는 크기(r)는 그대로 (2026-10-23 사용자: "작아서 위압감이 없다") */
const MOB_VIEW = 1.3
function viewScale(giant: boolean, kind: number, elite: number): number {
  return giant ? GIANT_VIEW : (kind === GOBLIN_KIND ? GOBLIN_VIEW : elite & 64 ? 1.7 : elite ? 1.35 : 1) * MOB_VIEW
}
/** 네 발 짐승 (거대한 보스를 겨눌 때 옆으로 넓다) */
export const isQuadruped = (kind: number): boolean => QUADRUPEDS.has(kind)

export const MONSTER_TOP = [1.05, 1.45, 1.4, 0.8, 0.85, 0.8, 0.8, 1.2, 0.8, 1.3, 1.3, 0.7, 1.25, 1.3, 0.9, 1.4, 1.45, 1.05, 1.3, 1.45]

export class MonsterView {
  readonly group = new THREE.Group()
  /**
   * 보이는 몸의 키 (월드 단위) — 조준의 머리 판정용 (2026-11-13 사용자: "3인칭에서는 보이는 캐릭터보다 위에 쏴야 헤드샷 · 쿼터뷰도 조금 더 위에").
   * 이름표 높이(monsterTop)는 머리 위 여유가 있고 🌙 실사 모델 기준이라, ☀ 귀여운 모델(슬라임 0.7 · 선인장 1.0)은 머리 구역(위 30%)이
   * 통째로 몸 위 허공이었다. 모델이 떠 있으면 구운 모델의 키, 아니면(도형 괴물) 이름표 높이에서 여유를 뺀 값
   */
  bodyTop(m: { kind: number; sum?: number; elite?: number }): number {
    const mk = this.real ? this.models[m.kind] : undefined
    if (mk && typeof mk !== 'string' && mk.shown) return mk.baked.height * (MONSTER_LIST[m.kind].r / 13) * viewScale(isGiant(m), m.kind, m.elite ?? 0)
    return monsterTop(m) * 0.88
  }
  private kinds: Part[][]
  private vis = new Map<number, MVis>()
  private corpses: Corpse[] = []
  private o = new THREE.Object3D()
  private root = new THREE.Matrix4()
  private tmp = new THREE.Matrix4()
  private col = new THREE.Color()
  private readonly bright = isBright()
  private prevPos = new Map<number, { x: number; y: number; f: number }>()
  /** 프레임 번호 — 자리 맵의 객체를 다시 쓰고, 이번 프레임에 안 나온 것(f 가 다름)만 가끔 지운다 */
  private posStamp = 0
  /** 그린 위치 (체력 바·조준선이 쓴다) */
  readonly shown = new Map<number, { x: number; z: number; f: number }>()
  /** 시야 끝 어둡게 (🌙 3인칭만 — renderer): 자리 → 밝기 배율 0 ~ 1. 바닥은 반경 74% 부터 어두워지는데 괴물만 밝은 채로 툭 나타났다 */
  edgeShade: ((x: number, z: number) => number) | null = null
  /** 실사 모델 (종류 번호 → 받는 중 · 실패 · 준비됨). 2026-09-19 */
  private models: (ModelKind | 'loading' | 'failed' | undefined)[] = []
  private mcounts: number[] = []
  /** 실사 괴물을 쓸지 (Esc 메뉴 — 끄면 도형 괴물) */
  private real = true
  private clock = 0
  private local = new THREE.Matrix4()
  // 뼈 자리 섞기용
  private ap = new THREE.Vector3()
  private aq = new THREE.Quaternion()
  private aqa = [0, 0, 0, 1]
  private am = new THREE.Matrix4()
  /** 납작 기호(flat)의 자리 · 회전 · 크기 (밝은 분위기 진행요원 기호) */
  private fe = new THREE.Euler()
  /**
   * 3인칭 · 정조준일 때의 카메라 자리 (쿼터뷰는 null — renderer 가 정한다). 진행요원 머리 위 기호(♡ ☆ ◇)는 내려다보는 쿼터뷰에 맞춰 눕혀 두는데,
   * 3인칭에서는 옆에서 보여 **괴물 머리 높이에 뜬 납작한 흰 조각**이 됐다 (2026-11-12 — 원인을 못 찾던 ☀ 3인칭 흰 조각)
   */
  faceCam: THREE.Vector3 | null = null
  private fp = new THREE.Vector3()
  private fq = new THREE.Quaternion()
  private fs = new THREE.Vector3()

  /**
   * 발밑 그림자 (2026-09-24 최적화): 떼 괴물(실사 모델 · 보스 빼고)은 그림자 맵에 그리지 않고 둥근 그림자 한 장을 깐다.
   * 그림자 맵에 한 번 더 그리면 괴물 삼각형이 두 배(400마리에서 183만 → 99만)다 — 내장 그래픽 노트북은 정점 처리가 약하다.
   * 모두 합쳐 그리기 호출 1번. 보스는 진짜 그림자 그대로
   */
  private blob: THREE.InstancedMesh
  private blobN = 0
  /**
   * 정예 · 우두머리 표식 (2026-11-12 그래픽 최종 — 일반 괴물과 크기 · 금빛 기운으로만 달랐다): 머리 위에 뜬 관(정예 = 금테 · 우두머리 = 더 크고 붉은 보석 관)과
   * 발밑에서 도는 톱니 고리. 종류와 상관없이 두 메시(관 · 고리)에 모두 모아 그린다 — 그리기 호출 2번
   */
  private crown: THREE.InstancedMesh
  private aura: THREE.InstancedMesh
  private rankN = 0
  /**
   * 🌙 눈빛 무리 (2026-11-13 2차 — "어둠 속에서 빛나는 눈"): 이번 프레임에 그린 실사 괴물의 눈 자리 · 색 (x · y · z · r · g · b · 크기 — eyeN 개).
   * 그리기는 renderer3d 가 괴물 탄의 빛점 묶음(Points 하나)에 같이 싣는다 — 그리기 호출이 늘지 않는다
   */
  readonly eyes = new Float32Array(96 * 7)
  eyeN = 0
  /** 거대한 막 보스가 한 걸음 디뎠다 (자리 · 몸 크기 · 걸음 번호 — 렌더러가 발밑 먼지를 뿌린다) */
  onStep: ((x: number, z: number, size: number, n: number) => void) | null = null

  constructor() {
    this.kinds = BUILDERS.map((b) => b())
    for (const parts of this.kinds)
      for (const p of parts) {
        this.group.add(p.mesh)
        addNearFade(p.mesh.material as THREE.Material)
      }
    // 밝은 분위기: 도형 괴물(귀여운 모델이 구워지기 전 · 실사 끔)도 검게 보이지 않게 파스텔 쪽으로 (그림자 · 도깨비가 새까맸다)
    if (isBright()) {
      const done = new Set<THREE.Material>()
      const white = new THREE.Color(0xffffff)
      for (const parts of this.kinds)
        for (const p of parts) {
          const m = p.mesh.material as THREE.MeshToonMaterial
          if (done.has(m) || !m.color) continue
          done.add(m)
          m.color.lerp(white, 0.45)
        }
    }
    this.mcounts = this.kinds.map(() => 0)
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')!
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    grad.addColorStop(0, 'rgba(0,0,0,0.62)')
    grad.addColorStop(0.55, 'rgba(0,0,0,0.38)')
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 64, 64)
    const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
    this.blob = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }), CAP * 4)
    this.blob.count = 0
    this.blob.frustumCulled = false
    this.blob.renderOrder = -1
    this.blob.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.group.add(this.blob)
    // 관: 테 + 뾰족한 살 다섯 + 앞 보석 (빛을 받지 않는다 — 어두운 던전에서도 먼저 보인다)
    // (다면체는 색인이 없다 — 합치려면 모두 색인 없이)
    const crownGeo = mergeGeometries([
      new THREE.TorusGeometry(0.2, 0.035, 5, 14).rotateX(Math.PI / 2).toNonIndexed(),
      ...[0, 1, 2, 3, 4].map((i) => new THREE.ConeGeometry(0.05, 0.17, 4).translate(Math.cos((i / 5) * Math.PI * 2 + Math.PI / 2) * 0.2, 0.1, Math.sin((i / 5) * Math.PI * 2 + Math.PI / 2) * 0.2).toNonIndexed()),
      new THREE.OctahedronGeometry(0.055).translate(0, 0.02, 0.23),
    ])!
    const RANK = 48
    const mkRank = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const m = new THREE.InstancedMesh(geo, mat, RANK)
      m.count = 0
      m.visible = false
      m.frustumCulled = false
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      const white = new THREE.Color(1, 1, 1)
      for (let i = 0; i < RANK; i++) m.setColorAt(i, white)
      this.group.add(m)
      return m
    }
    this.crown = mkRank(crownGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }))
    // 발밑 고리: 톱니 바깥 테 (바닥에 눕힌다) — 🌙 는 더하기 빛 · ☀ 는 보통 섞기(밝은 바닥에 묻히지 않게)
    const ring = new THREE.Shape()
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2
      const r = i % 2 === 0 ? 1.16 : 0.98
      if (i === 0) ring.moveTo(Math.cos(a) * r, Math.sin(a) * r)
      else ring.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    ring.closePath()
    ring.holes.push(new THREE.Path().absarc(0, 0, 0.84, 0, Math.PI * 2, true))
    this.aura = mkRank(
      new THREE.ShapeGeometry(ring, 10).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: this.bright ? 0.8 : 0.6, depthWrite: false, blending: this.bright ? THREE.NormalBlending : THREE.AdditiveBlending }),
    )
    this.aura.renderOrder = -1
  }

  /** 실사 괴물 켜기/끄기. 끄면 받은 모델은 두고 도형 괴물로 그린다 */
  setReal(on: boolean): void {
    this.real = on
  }

  /** 구울 차례를 기다리는 종류 · 지금 굽는 중인가 (한 번에 하나씩 — 굽기가 몰리면 화면이 끊긴다) */
  private queue: number[] = []
  private baking = false
  /** 구운 모델을 미리 데우는 함수 (renderer3d 가 넣어 준다). 다 데우면 show 를 부른다 */
  private warm: ((objs: THREE.Object3D[], show: () => void) => void) | null = null
  /** 지금 바로 비동기로 컴파일 (던전에서 데우지 못한 모델이 처음 나올 때 — 렌더러가 넣는다) */
  private compileNow: ((objs: THREE.Object3D[]) => Promise<void>) | null = null
  /** 실사 모델 상태 (확인용 — __bd.models()) */
  modelStatus(): { ready: number[]; loading: number[]; failed: number[] } {
    const r: { ready: number[]; loading: number[]; failed: number[] } = { ready: [], loading: [], failed: [] }
    this.models.forEach((m, k) => {
      if (m === 'loading') r.loading.push(k)
      else if (m === 'failed') r.failed.push(k)
      else if (m) r.ready.push(k)
    })
    return r
  }

  /**
   * 미리 받기 (2026-09-19): 막에 들어서면(마을에 있을 때) 그 막 괴물의 모델을 미리 받아 굽는다 — 싸우다가 모습이 바뀌지 않게.
   * 2026-09-20: **한 번에 하나씩** 굽는다. 넷을 동시에 받으면 다 받은 뒤 굽기(메인 스레드)가 몰려 화면이 끊겼다.
   */
  prefetch(kinds: number[]): void {
    for (const k of kinds) {
      if (!this.real || this.models[k] || !specOf(k) || this.queue.includes(k)) continue
      this.queue.push(k)
    }
    this.pump()
  }

  /** 줄 세운 것을 하나씩 굽는다 */
  private pump(): void {
    if (this.baking || this.queue.length === 0) return
    const k = this.queue.shift()!
    if (this.models[k]) {
      this.pump()
      return
    }
    this.baking = true
    this.want(k, () => {
      this.baking = false
      // 0.4초 쉬었다 다음 것을 굽는다 — 굽기가 연달아 붙으면 그만큼 화면이 무거워진다 (2026-09-23 야영지 버벅임)
      if (typeof setTimeout === 'function') setTimeout(() => this.pump(), 400)
      else this.pump()
    })
  }

  /**
   * 구운 모델을 **미리 데운다** (2026-09-20 사용자: "방 만들고 처음 던전에 들어간 순간 2~3초 버벅인다").
   * 모델은 마을에 있는 동안 다 구워지지만, 셰이더 컴파일과 모양 키 텍스처의 GPU 올리기는
   * 그 괴물이 **처음 화면에 그려지는 프레임**에 몰린다 — 그게 첫 던전이었다.
   * 그래서 구운 자리에서 바로 컴파일·올리기를 끝내 둔다 (마을에서 미리).
   */
  setWarm(fn: (objs: THREE.Object3D[], show: () => void) => void, now?: (objs: THREE.Object3D[]) => Promise<void>): void {
    this.warm = fn
    this.compileNow = now ?? null
  }

  /**
   * 데우기가 끝나기 전에 이 괴물이 화면에 나왔다 (던전 · 후원 소환 · 저주받은 상자): 예전에는 바로 보이게 해 **그 장면에서** 셰이더를
   * 컴파일했다 — 한 번에 1초 넘게 멈춰 락스텝으로 같이 하는 모두가 기다렸다 (2026-10-08 사용자: "컴퓨터 셋으로 돌려 보니 괴물이 등장할 때
   * 끊긴다"). 이제 비동기로 컴파일하고(KHR_parallel_shader_compile) 끝나면 보이게 한다 — 그동안은 도형 괴물로 그린다
   */
  private askShow(mk: ModelKind): void {
    if (mk.shown || mk.asked) return
    mk.asked = true
    const objs: THREE.Object3D[] = [...mk.meshes]
    const show = () => {
      if (this.models.includes(mk)) this.showModel(mk)
    }
    if (!this.compileNow) return show()
    void this.compileNow(objs).then(show, show)
  }

  /**
   * 버리기 (2026-09-19 · GPU 메모리): 이 막에 나오지 않는 종류의 실사 모델을 내려놓는다.
   * 모양 키 텍스처가 종류마다 3~15MB 라, 4막까지 다 들고 있으면 150MB 쯤 된다 → 막마다 70MB 안쪽.
   * 지금 그려지는 종류(살아 있거나 시체)는 두고, 다시 만나면 새로 굽는다(파일은 굽기 쪽이 들고 있어 다시 받지 않는다).
   * 텍스처는 같은 파일의 다른 종류와 같이 쓰므로 치우지 않는다.
   */
  release(keep: Set<number>, later: (f: () => void) => void = (f) => f()): number[] {
    const inUse = new Set(this.corpses.map((c) => c.kind))
    const out: number[] = []
    this.models.forEach((mk, k) => {
      if (!mk || typeof mk === 'string' || keep.has(k) || inUse.has(k) || this.mcounts[k] > 0) return
      for (const mesh of mk.meshes) this.group.remove(mesh)
      for (const ex of mk.extras) this.group.remove(ex.mesh)
      // 지우기는 도는 셰이더 컴파일이 끝난 뒤 (later — 렌더러가 넘긴다. 컴파일 중에 재질을 지우면 three 가 "isReady" 오류로 죽는다)
      later(() => {
        for (const mesh of mk.meshes) {
          mesh.geometry.dispose()
          ;(mesh.material as THREE.Material).dispose()
          mesh.dispose()
        }
        mk.depth.dispose()
        for (const ex of mk.extras) ex.mesh.dispose()
      })
      this.models[k] = undefined
      out.push(k)
    })
    return out
  }

  /** 이 종류를 처음 만나면 모델을 받아 굽는다 (그동안은 도형 괴물). done = 다음 것을 구우라는 신호 */
  private want(kind: number, done?: () => void): void {
    if (!this.real || this.models[kind] || !specOf(kind)) {
      done?.()
      return
    }
    this.models[kind] = 'loading'
    loadMonsterModel(kind)
      .then((baked) => {
        if (!baked) {
          this.models[kind] = 'failed'
          return
        }
        const frame = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3)
        frame.setUsage(THREE.DynamicDrawUsage)
        const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
        frameShader(depth)
        const meshes = baked.parts.map((p) => {
          p.geo.setAttribute('aFrame', frame)
          frameShader(p.mat)
          addNearFade(p.mat, !!MONSTER_LIST[kind].boss)
          const mesh = new THREE.InstancedMesh(p.geo, p.mat, CAP) as InstancedMesh
          mesh.frustumCulled = false
          // 그림자 맵에는 보스만 (떼는 발밑 그림자 — blob)
          mesh.castShadow = !!MONSTER_LIST[kind].boss
          mesh.customDepthMaterial = depth
          // InstancedMesh 는 가중치 배열을 비워 둔다(setMorphAt 을 쓰라고) — 셰이더가 aFrame 을 쓰지만 three 가 이 배열을 읽는다
          mesh.morphTargetInfluences = new Array(baked.frames).fill(0)
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
          const white = new THREE.Color(1, 1, 1)
          for (let i = 0; i < CAP; i++) mesh.setColorAt(i, white)
          mesh.count = 0
          this.group.add(mesh)
          return mesh
        })
        // 겹쳐 그리는 도형 부품(활 · 방패 …)은 실사 모델에만 — 귀여운 모델은 제 모습 그대로 (밝은 분위기)
        const extras: ModelKind['extras'] = ((isBright() ? CUTE_EXTRAS : MODEL_EXTRAS)[kind] ?? []).map((e) => {
          const src = this.kinds[kind][e.part < 0 ? this.kinds[kind].length + e.part : e.part]
          const mesh = new THREE.InstancedMesh(src.mesh.geometry, src.mesh.material, CAP) as InstancedMesh
          mesh.count = 0
          mesh.frustumCulled = false
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
          this.group.add(mesh)
          return { mesh, pose: src.pose, s: e.s, dx: e.dx ?? 0, dy: e.dy, dz: e.dz ?? 0, anchor: e.at ? baked.anchors[e.at] : undefined, still: !!e.still, rx: e.rx, halo: e.halo !== undefined }
        })
        // 밝은 분위기: 진행요원 머리 위 기호 (♡ · ◇)
        const badge = isBright() ? BRIGHT_BADGE[kind] : undefined
        if (badge) {
          const mesh = new THREE.InstancedMesh(badgeGeometry(badge.shape), new THREE.MeshBasicMaterial({ color: badge.color }), CAP) as InstancedMesh
          mesh.count = 0
          mesh.frustumCulled = false
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
          this.group.add(mesh)
          extras.push({ mesh, pose: () => {}, s: 1, dx: 0, dy: (specOf(kind)?.size ?? 1) + 0.25, dz: 0, still: true, flat: true })
        }
        // 🌙 눈빛 무리: 모델에 빛나는 눈 재질이 있거나(구울 · 늑대 · 여왕) 눈을 도형으로 겹친 종류(해골)
        const haloHex = isBright() ? undefined : (MODEL_EXTRAS[kind]?.find((e) => e.halo !== undefined)?.halo ?? (baked.eye ? Object.values(specOf(kind)?.glow ?? {})[0] : undefined))
        const mk: ModelKind = { baked, meshes, frame, depth, extras, shown: false, asked: false, halo: haloHex !== undefined ? new THREE.Color(haloHex) : null }
        const be = isBright() ? undefined : BOSS_EYE[kind]
        const hr = baked.anchorRest.head
        if (be && hr && baked.anchors.head) {
          mk.halo = new THREE.Color(be.c)
          mk.eyeAt = { x: hr[0], y: hr[1] + be.y, z: hr[2] + be.z, anchor: baked.anchors.head }
        }
        this.models[kind] = mk
        // 처음에는 숨겨 둔다: 보이는 순간(괴물 수 0 이어도) 셰이더 컴파일 · 모양 키 텍스처(3~15MB) 만들기가 그 프레임에 몰린다.
        // 마을에서 데우기가 끝나면 보이게 한다. 그 전에 이 괴물이 화면에 나오면(던전) 그때 보이게 한다 (update)
        for (const mesh of meshes) mesh.visible = false
        const show = () => {
          if (this.models[kind] === mk) this.showModel(mk)
        }
        if (this.warm) {
          // 그림자(customDepthMaterial)는 그림자 맵을 그릴 때 따로 컴파일된다 — 그것도 데운다
          const probes = baked.parts.map((part) => {
            const probe = new THREE.InstancedMesh(part.geo, depth, 1)
            probe.morphTargetInfluences = new Array(baked.frames).fill(0)
            return probe
          })
          this.warm([...meshes, ...probes], show)
        } else show()
      })
      .catch((err) => {
        console.warn('실사 괴물 모델을 받지 못했다 — 도형 괴물로 그린다', kind, err)
        this.models[kind] = 'failed'
      })
      .finally(() => done?.())
  }

  private showModel(mk: ModelKind): void {
    if (mk.shown) return
    mk.shown = true
    for (const mesh of mk.meshes) mesh.visible = true
  }

  /** 맞음: 번쩍 + 움찔 */
  /**
   * 맞음 (2026-09-19 손맛): 번쩍 · 찌그러짐에 더해 **쏜 방향으로 밀려났다 돌아온다**. dx·dz = 쏜 방향(단위 벡터, 그림 좌표).
   */
  hit(id: number, crit: boolean, dx = 0, dz = 0): void {
    const v = this.vis.get(id)
    if (!v) return
    v.flash = 1
    v.crit = crit
    v.squashV += crit ? 7 : 4
    if (v.boss) return
    const push = crit ? 0.3 : 0.14
    v.kx += dx * push
    v.kz += dz * push
    const k = Math.hypot(v.kx, v.kz)
    if (k > 0.5) {
      v.kx *= 0.5 / k
      v.kz *= 0.5 / k
    }
  }

  /** 등급: 0 졸개 · 1 정예 · 2 우두머리 (죽기 전의 모습 — 쓰러짐 연출의 크기) */
  rank(id: number): number {
    const v = this.vis.get(id)
    return v?.unique ? 2 : v?.elite ? 1 : 0
  }

  /** 쓰러짐: 쏜 쪽 반대로 날아가며 뒤로 넘어지고, 한동안 누워 있다가 가라앉는다. dx·dz = 쏜 방향 · power = 세기 */
  died(m: { m: number; kind: number; x: number; y: number }, dx = 0, dz = 0, power = 0): void {
    const v = this.vis.get(m.m)
    const s = this.shown.get(m.m)
    // 쏜 사람을 바라보게 두면 "뒤로" 넘어지는 쪽이 곧 쏜 쪽 반대다
    const yaw = dx !== 0 || dz !== 0 ? Math.atan2(-dz, -dx) : v ? v.yaw : 0
    // 졸개는 포물선으로 튀어 오른다(세게 맞을수록 높이) · 정예는 낮게 · 우두머리 · 거대한 보스는 그 자리에 무너진다
    const vy = v?.giant || v?.unique ? 0 : (v?.elite ? 0.5 : 1) * Math.min(3.2, 0.9 + power * 0.7)
    this.corpses.push({ kind: m.kind, x: s ? s.x : m.x * U, z: s ? s.z : m.y * U, yaw, t: 0, vx: dx * power, vz: dz * power, y: 0, vy, elite: v?.elite, unique: v?.unique, giant: v?.giant })
    if (this.corpses.length > CORPSE_MAX) this.corpses.shift()
  }

  /** 시체를 모두 치운다 — 지역을 옮길 때 (2026-09-27 사용자: "보스를 잡은 뒤 다음 맵으로 넘어가도 보스 시체가 남아 있다" —
   *  시체는 좌표만 들고 24초 남아서, 떠나온 지역의 시체가 새 지역의 같은 자리에 누워 있었다) */
  clearCorpses(): void {
    this.corpses = []
  }

  /** 휘두름(공격 직후) */
  swiped(id: number): void {
    const v = this.vis.get(id)
    if (!v) return
    v.swing = 1
    // 내지르는 순간 몸이 길게 늘어났다가 출렁이며 돌아온다 (2026-11-13 2차)
    v.squashV -= 3.5
  }

  /**
   * 한 프레임 그리기. hidden(m) = 시야 밖이라 숨길지.
   * prev 는 보간용 이전 틱 상태 (몬스터 배열이 줄어들 수 있어 id 로 찾는다)
   */
  /** inView(x, z, 반지름): 카메라 시야에 드나 — 밖이면 그리지 않는다(위치 shown 은 그대로 — 이름표 · 조준이 쓴다) */
  private countsBuf: number[] = []
  private deadAnim: Anim = { walk: 0, move: 0, wind: 0, swing: 0, flash: 0, crit: false, dead: 0, squash: 0, squashV: 0, yaw: 0 }
  update(prev: GameState, curr: GameState, alpha: number, dt: number, hidden: (m: Monster) => boolean, inView: (x: number, z: number, r: number) => boolean = () => true): void {
    this.rankN = 0
    // 자리 맵은 비우지 않고 객체를 다시 쓴다 — 프레임마다 괴물 수만큼 객체를 새로 만들어 쓰레기 수거가 잦았다 (2026-10-25 계측: 12초에 40 ~ 64MB)
    const stamp = ++this.posStamp
    for (const m of prev.monsters) {
      const o = this.prevPos.get(m.id)
      if (o) {
        o.x = m.x
        o.y = m.y
        o.f = stamp
      } else this.prevPos.set(m.id, { x: m.x, y: m.y, f: stamp })
    }
    // 맵 훑기는 forEach 로 — for…of 는 칸마다 [열쇠, 값] 배열을 새로 만든다(괴물 수백 × 맵 셋 × 60번/초 — 2026-11-12 계측 2.7 MB/초)
    this.prevPos.forEach((o, id) => {
      if (o.f !== stamp) this.prevPos.delete(id)
    })
    if (this.countsBuf.length !== this.kinds.length) this.countsBuf = this.kinds.map(() => 0)
    const counts = this.countsBuf.fill(0)
    this.mcounts.fill(0)
    this.blobN = 0
    this.eyeN = 0
    this.clock += dt
    NOW = this.clock
    for (const m of curr.monsters) {
      if (m.hp <= 0) continue
      let v = this.vis.get(m.id)
      const yawTarget = ((m.aim & 1023) / 1024) * Math.PI * 2
      if (!v) {
        v = { walk: Math.random() * 6, move: 0, wind: 0, swing: 0, flash: 0, crit: false, dead: 0, squash: 0, squashV: 0, yaw: yawTarget, seen: 0, kx: 0, kz: 0, pst: m.st, ph: Math.random() * 6.28 }
        this.vis.set(m.id, v)
      }
      const p = this.prevPos.get(m.id) ?? m
      // 맞아서 밀린 만큼 더해 그린다 (빠르게 돌아온다)
      if (v) {
        const back = Math.exp(-dt * 11)
        v.kx *= back
        v.kz *= back
      }
      const x = (p.x + (m.x - p.x) * alpha) * U + (v?.kx ?? 0)
      const z = (p.y + (m.y - p.y) * alpha) * U + (v?.kz ?? 0)
      const sh = this.shown.get(m.id)
      if (sh) {
        sh.x = x
        sh.z = z
        sh.f = stamp
      } else this.shown.set(m.id, { x, z, f: stamp })
      // 움직임 상태
      const def = MONSTER_LIST[m.kind]
      v.move += ((m.moving ? 1 : 0) - v.move) * Math.min(1, dt * 10)
      v.giant = isGiant(m)
      // 거대한 보스는 걸음이 네 배 길다 — 발이 미끄러져 보이지 않게, 묵직하게 천천히 딛는다
      v.walk += dt * (6 + def.speed * 3) * v.move * (v.giant ? 0.4 : 1)
      // 보스 패턴은 예고가 보통 공격보다 길다 (wmax) — 비율이 음수가 되지 않게
      const wlen = (m.pat ?? -1) >= 0 && m.wmax ? m.wmax : def.windup
      v.wind = m.st === MS_WINDUP ? Math.max(0, Math.min(1, 1 - m.t / Math.max(1, wlen))) : Math.max(0, v.wind - dt * 6)
      v.swing = Math.max(0, v.swing - dt * 5)
      // 쏘는 괴물은 휘두름 신호(swipe)가 없다 — 예고가 끝나 쉼으로 넘어간 순간이 쏜 순간이다(반동 · 공격 동작의 뒷부분 — 2026-11-13 2차)
      if (v.pst === MS_WINDUP && m.st === MS_RECOVER && def.attack !== 'melee' && v.swing < 0.2) v.swing = 1
      v.pst = m.st
      v.flash = Math.max(0, v.flash - dt * 7)
      v.squashV += (-120 * v.squash - 10 * v.squashV) * dt
      v.squash = Math.max(-0.4, Math.min(0.4, v.squash + v.squashV * dt))
      let d = yawTarget - v.yaw
      while (d > Math.PI) d -= Math.PI * 2
      while (d < -Math.PI) d += Math.PI * 2
      v.yaw += d * Math.min(1, dt * 14)
      v.elite = m.elite > 0
      v.unique = (m.elite & 64) !== 0
      v.boss = !!def.boss
      v.rage = def.boss !== undefined ? Math.min(2, m.stage) : 0
      this.want(m.kind)
      if (hidden(m) || !inView(x, z, v.giant ? 9 : 2.5)) continue
      // 거대한 보스가 디딜 때마다 발밑 먼지 (걸음 위상의 반 바퀴 = 한 걸음)
      if (v.giant && this.onStep) {
        const st = Math.floor(v.walk / Math.PI)
        if (st !== v.stepN) {
          if (v.stepN !== undefined && v.move > 0.2) this.onStep(x, z, (def.r / 13) * GIANT_VIEW, st)
          v.stepN = st
        }
      }
      this.put(m.kind, counts, x, z, v.yaw, v, 0)
    }
    // 이번 프레임에 안 나온 괴물(쓰러짐 · 지역 옮김)의 동작 · 자리는 지운다 — 산 괴물은 위에서 자리(shown)에 이번 도장을 찍었다
    this.vis.forEach((_v, id) => {
      if (this.shown.get(id)?.f !== stamp) this.vis.delete(id)
    })
    this.shown.forEach((o, id) => {
      if (o.f !== stamp) this.shown.delete(id)
    })
    // 시체: 뒤로 넘어져 한동안 누워 있다가 가라앉는다
    const dead = this.deadAnim
    let keep = 0
    for (const c of this.corpses) {
      c.t += dt
      // ☀ 졸개 · 정예 · 우두머리는 퐁 터져 사라진다 (막 보스 · 🌙 는 예전대로 24초 누워 있다)
      const pop = this.bright && MONSTER_LIST[c.kind].boss === undefined
      if (c.t > (pop ? POP_LIFE * (c.elite ? 1.25 : 1) : CORPSE_LIFE)) continue
      // 날아가다 멈춘다
      if (c.vx !== 0 || c.vz !== 0) {
        c.x += c.vx * dt
        c.z += c.vz * dt
        const slow = Math.exp(-dt * 7)
        c.vx *= slow
        c.vz *= slow
        if (Math.abs(c.vx) + Math.abs(c.vz) < 0.01) c.vx = c.vz = 0
      }
      // 튀어 올랐다 떨어진다 (한 번 작게 되튄다)
      if (c.vy !== 0 || c.y > 0) {
        c.y += c.vy * dt
        c.vy -= 14 * dt
        if (c.y <= 0) {
          c.y = 0
          c.vy = c.vy < -2 ? -c.vy * 0.28 : 0
        }
      }
      dead.elite = c.elite
      dead.unique = c.unique
      dead.giant = c.giant
      dead.pop = pop ? c.t / (c.elite ? 1.25 : 1) : undefined
      this.corpses[keep++] = c
      if (!inView(c.x, c.z, c.giant ? 9 : 2.5)) continue
      // 죽음 동작이 있는 모델은 동작을 0.8초에 걸쳐 튼다 (없으면 0.35초 만에 넘어진다)
      const mk = this.real ? this.models[c.kind] : undefined
      dead.dead = Math.min(1, c.t / (mk && typeof mk !== 'string' && mk.baked.seg.death ? 0.8 : 0.35))
      dead.flash = Math.max(0, 1 - c.t * 6)
      this.put(c.kind, counts, c.x, c.z, c.yaw, dead, pop ? 0 : Math.max(0, c.t - (CORPSE_LIFE - 1.5)), c.y)
    }
    this.corpses.length = keep
    // 빈 것(0 마리)은 숨긴다 (2026-10-22 최적화): three 는 count 0 인 InstancedMesh 도 화면 · 그림자 패스마다 셰이더 고르기 ·
    // 유니폼 올리기를 한다 — 종류 × 부품이라 150개 넘게 헛돌았다. compile() 은 숨긴 것도 컴파일하니 처음 나올 때 멈칫하지 않는다
    this.blob.count = this.blobN
    this.blob.visible = this.blobN > 0
    if (this.blobN > 0) upload(this.blob, this.blobN, false)
    for (const m of [this.crown, this.aura]) {
      m.count = this.rankN
      m.visible = this.rankN > 0
      if (this.rankN > 0) upload(m, this.rankN, true)
    }
    this.kinds.forEach((parts, k) => {
      for (const p of parts) {
        p.mesh.count = counts[k]
        p.mesh.visible = counts[k] > 0
        if (counts[k] > 0) upload(p.mesh, counts[k], p.flashes)
      }
    })
    this.models.forEach((mk, k) => {
      if (!mk || typeof mk === 'string') return
      const n = this.real ? this.mcounts[k] : 0
      for (const mesh of mk.meshes) {
        mesh.count = n
        // 데우기가 끝나기 전(shown 아님)에는 그대로 숨겨 둔다
        mesh.visible = mk.shown && n > 0
        if (n === 0) continue
        upload(mesh, n, true)
      }
      if (n > 0) {
        mk.frame.clearUpdateRanges()
        mk.frame.addUpdateRange(0, n * 3)
        mk.frame.needsUpdate = true
      }
      for (const ex of mk.extras) {
        ex.mesh.count = n
        ex.mesh.visible = n > 0
        if (n > 0) upload(ex.mesh, n, false)
      }
    })
  }

  private put(kind: number, counts: number[], x: number, z: number, yaw: number, a: Anim, corpseT: number, lift = 0): void {
    const mk = this.real ? this.models[kind] : undefined
    // 보일 준비가 된 모델만 (아직이면 비동기 컴파일을 부탁하고 이번에는 도형 괴물로 — askShow)
    const ready = mk && typeof mk !== 'string' ? mk : null
    if (ready && !ready.shown) this.askShow(ready)
    const model = ready && ready.shown ? ready : null
    const i = model ? this.mcounts[kind] : counts[kind]
    if (i >= CAP) return
    if (model) this.mcounts[kind]++
    else counts[kind]++
    const def = MONSTER_LIST[kind]
    // 구울(13px) 기준 크기 · 정예·우두머리는 더 크게 · 보스 방의 막 보스는 네 배 (화면을 거의 채운다)
    const size = (def.r / 13) * viewScale(!!a.giant, kind, a.unique ? 64 : a.elite ? 1 : 0)
    // 발밑 그림자: 실사 떼 괴물 (살아 있을 때 · 쓰러지는 동안은 옅게 사라진다)
    if (model && !def.boss && corpseT === 0 && a.dead < 1 && this.blobN < CAP * 4) {
      const r = size * (QUADRUPEDS.has(kind) ? 0.55 : 0.42) * (1 - a.dead * 0.6)
      this.o.position.set(x, 0.025, z)
      this.o.rotation.set(0, 0, 0)
      this.o.scale.set(r, 1, r)
      this.o.updateMatrix()
      this.blob.setMatrixAt(this.blobN++, this.o.matrix)
    }
    // 정예 · 우두머리 표식: 머리 위 관 + 발밑 고리 (살아 있을 때만 · 거대 보스는 빼고)
    if ((a.elite || a.unique) && a.dead === 0 && corpseT === 0 && !a.giant && this.rankN < this.crown.instanceMatrix.count) {
      const t = this.clock
      const k = a.unique ? 1.5 : 1
      this.o.position.set(x, MONSTER_TOP[kind] * size + 0.1 + Math.sin(t * 2.6 + x) * 0.04, z)
      this.o.rotation.set(0, t * 1.4 + x, 0)
      this.o.scale.setScalar(k * (0.9 + size * 0.25))
      this.o.updateMatrix()
      this.crown.setMatrixAt(this.rankN, this.o.matrix)
      // 정예 = 금 · 우두머리 = 붉은 금 (🌙 에서는 더 밝게 빛난다)
      if (a.unique) this.col.setRGB(1.0, 0.36, 0.24)
      else this.col.setRGB(1.0, 0.8, 0.22)
      this.crown.setColorAt(this.rankN, this.col)
      const r = size * (QUADRUPEDS.has(kind) ? 0.7 : 0.52) * (a.unique ? 1.2 : 1) * (1 + 0.06 * Math.sin(t * 4 + z))
      this.o.position.set(x, 0.035, z)
      this.o.rotation.set(0, -t * (a.unique ? 1.1 : 0.7), 0)
      this.o.scale.set(r, 1, r)
      this.o.updateMatrix()
      this.aura.setMatrixAt(this.rankN, this.o.matrix)
      this.aura.setColorAt(this.rankN, this.col)
      this.rankN++
    }
    // 뿌리: 위치 · 방향 (정면 +z 가 조준 방향이 되도록 — character3d 와 같은 규칙) · 크기 · 시체면 넘어짐·가라앉음
    this.o.position.set(0, 0, 0)
    this.o.rotation.set(0, Math.PI / 2 - yaw, 0)
    this.o.scale.setScalar(size)
    this.o.updateMatrix()
    this.root.copy(this.o.matrix)
    // 맞으면 밀린 쪽으로 몸이 젖혀졌다 돌아온다 (2026-11-13 2차 — 전에는 선 채로 미끄러지기만 했다). 축 = 위 × 밀린 방향
    const kx = a.kx ?? 0
    const kz = a.kz ?? 0
    const kk = kx * kx + kz * kz
    if (kk > 1e-5 && a.dead === 0) {
      const k = Math.sqrt(kk)
      this.root.premultiply(this.tmp.makeRotationAxis(this.ap.set(kz / k, 0, -kx / k), Math.min(0.34, k * 1.3) * (QUADRUPEDS.has(kind) ? 0.5 : 1)))
    }
    this.root.setPosition(x, lift - Math.max(0, corpseT - 0.5) * 0.9, z)
    // 죽음 동작이 있는 실사 모델(해골 궁수)은 그 동작으로 쓰러진다 — 억지로 넘어뜨리지 않는다
    if (a.dead > 0 && !model?.baked.seg.death) {
      // 사람 모양은 뒤로 넘어진다. 네 발 짐승은 뒤로 넘어가면 꼬리로 서 버렸다(2026-09-19) — 늑대 · 여왕은 옆으로 눕고, 거미는 뒤집힌다
      const fall =
        kind === SPIDER_KIND ? this.tmp.makeRotationZ(a.dead * Math.PI)
        : QUADRUPEDS.has(kind) ? this.tmp.makeRotationZ(a.dead * Math.PI * 0.5)
        : this.tmp.makeRotationX(-a.dead * Math.PI * 0.48)
      // 발을 축으로 돌면 몸이 땅에 묻힌다 → 누운 몸 두께만큼 들어 올린다
      const lift = FALL_LIFT[kind] ?? 0
      if (lift > 0) fall.setPosition(0, lift * a.dead, 0)
      this.root.multiply(fall)
    }
    // 번쩍임 색: 보통 빨강, 치명타 금색. 예고 중이면 살이 붉게 달아오른다 (피할 때라는 신호)
    const f = a.flash
    const w = a.wind
    if (f > 0) {
      // 맞은 첫 순간(0.05초)은 희게 터지고 붉게(치명타는 금빛으로) 식는다 (2026-11-13 2차 — 붉게 물들기만 해서 맞은 순간이 무뎠다)
      const pop = a.dead > 0 ? 0 : Math.max(0, f - 0.65) * 4
      this.col.setRGB(1 + f * 1.6 + pop, 1 + f * (a.crit ? 1.2 : -0.4) + pop, 1 + f * (a.crit ? -0.4 : -0.5) + pop)
    }
    else if (w > 0) this.col.setRGB(1 + w * 0.9 + (kind === 2 ? sin(w * 30) * 0.5 * w : 0), 1 - w * 0.35, 1 - w * 0.4)
    // 시체: 정예 금빛 맥박은 끈다(죽어서도 뛰었다) · ☀ 는 산 괴물과 같은 색이라 누운 것이 안 갈렸다 → 빛바랜 색으로 (2026-11-12 검토 — 🌙 는 그대로)
    else if (a.dead > 0) this.col.setScalar(this.bright ? 1 - a.dead * 0.38 : 1)
    // 분노한 막 보스: 몸이 붉게 달아올라 숨결처럼 일렁인다 (2026-11-13 2차 — 단계가 올라도 겉모습이 그대로였다)
    else if (a.rage) this.col.setRGB(1.3 + a.rage * 0.14 + 0.14 * Math.sin(this.clock * (3 + a.rage * 2)), 0.88 - a.rage * 0.08, 0.82 - a.rage * 0.09)
    else if (a.elite) this.col.setRGB(1.25 + 0.1 * Math.sin(Date.now() / 200), 1.1, 0.75)
    else this.col.setRGB(1, 1, 1)
    if (this.edgeShade) this.col.multiplyScalar(this.edgeShade(x, z))
    this.body(a, kind, !!model)
    if (model) {
      this.local.multiplyMatrices(this.root, this.o.matrix)
      this.putModel(model, i, a)
      return
    }
    this.root.multiply(this.o.matrix)
    for (const p of this.kinds[kind]) {
      this.o.position.set(0, 0, 0)
      this.o.rotation.set(0, 0, 0)
      this.o.scale.setScalar(1)
      p.pose(a, this.o)
      this.o.updateMatrix()
      this.tmp.multiplyMatrices(this.root, this.o.matrix)
      p.mesh.setMatrixAt(i, this.tmp)
      if (p.flashes) p.mesh.setColorAt(i, this.col)
    }
  }

  /**
   * 몸 전체의 동작을 this.o(뿌리에 곱할 로컬 행렬)에 채운다 (2026-11-13 2차 — 그림만 · 판의 틱은 그대로 읽는다).
   * 숨쉬기 · 걸음의 무게(디딜 때 눌리고 좌우로 실린다) · ☀ 쓰러짐(cutePop)은 모델 · 도형 괴물 모두,
   * 예고(웅크려 당긴다) · 내지름(뻗으며 늘어난다) · 쏜 반동 · 움찔은 모델만(도형 괴물은 부품마다 제 동작이 있다).
   * 정예 · 우두머리는 폭이 크고 느리다 · 거대한 막 보스는 몸이 네 배라 폭을 줄인다.
   */
  private body(a: Anim, kind: number, model: boolean): void {
    const quad = QUADRUPEDS.has(kind)
    const K = a.giant ? 0.6 : a.unique ? 1.4 : a.elite ? 1.2 : 1
    let px = 0
    let py = 0
    let pz = 0
    let rx = 0
    let ry = 0
    let rz = 0
    let sx = 1
    let sy = 1
    let sz = 1
    if (a.dead === 0) {
      const rage = a.rage ?? 0
      const br = Math.sin(this.clock * 2.1 * (a.giant ? 0.5 : a.unique ? 0.7 : a.elite ? 0.85 : 1) * (1 + rage * 0.6) + (a.ph ?? 0)) * 0.02 * (a.giant ? 1 : K) * (1 + rage * 0.45) * (1 - a.move * 0.6)
      sy += br
      sx -= br * 0.5
      sz -= br * 0.5
      if (a.move > 0.01) {
        sy -= 0.035 * K * a.move * Math.abs(Math.cos(a.walk))
        rz += Math.sin(a.walk) * (quad ? 0.02 : 0.045) * K * a.move
        if (!quad) rx += (this.bright && CUTE_FAM[kind] === 2 ? 0.13 : 0.06) * a.move
      }
      if (model) {
        const e = smooth(a.wind)
        const s = a.swing
        const atk = MONSTER_LIST[kind].attack
        if (atk === 'explode') {
          // 부푼다 — 터지기 직전에는 떨린다
          const sw = 0.2 * e + 0.035 * Math.sin(a.wind * 42) * e
          sx += sw
          sy += sw
          sz += sw
        } else if (atk === 'melee') {
          // 웅크려 뒤로 당겼다가(끝에서 떨린다) 앞으로 뻗으며 늘어난다 — 네 발 짐승은 덮치듯 뛴다
          sy -= 0.1 * K * e
          sx += 0.05 * K * e
          sz += 0.05 * K * e + 0.12 * K * s
          rx += -0.17 * K * e + 0.2 * K * s
          pz += -0.1 * K * e + 0.3 * K * s
          px += Math.sin(this.clock * 50) * 0.012 * e * e
          if (quad) py += 0.1 * K * Math.sin(Math.PI * s)
        } else if (e > 0 || s > 0) {
          // 쏘는 괴물: 겨누며 조금 낮추고, 쏜 순간 뒤로 밀린다
          sy -= 0.04 * K * e
          rx += -0.07 * K * e - 0.12 * K * s
          pz += -0.03 * K * e - 0.09 * K * s
        }
        const q = a.squash * 0.25
        sx *= 1 + q
        sy *= 1 - q
        sz *= 1 + q
      }
    } else if (a.pop !== undefined) {
      const u = a.pop
      // 퐁: 쓰러지는 순간 부풀었다 돌아온다
      const puff = u < 0.16 ? 0.2 * Math.sin((Math.PI * u) / 0.16) : 0
      // 사라짐: 끝 0.3초에 살짝 부풀었다 쏙 줄어든다
      const out = smooth((u - (POP_LIFE - 0.3)) / 0.3)
      let w = 1 + puff
      let h = 1 + puff
      const fam = CUTE_FAM[kind] ?? 0
      if (fam === 1) {
        // 동글이: 철퍼덕 납작한 떡이 되어 출렁인다
        const flat = smooth((u - 0.45) / 0.25)
        const jig = flat * Math.sin(u * 14) * 0.05 * Math.max(0, 1.6 - u)
        w *= 1 + flat * (0.45 + jig)
        h *= 1 - flat * (0.8 + jig)
      } else if (fam === 2) {
        // 날개: 빙글 돌며 떨어져 바람 빠진 풍선처럼 쪼그라든다
        ry = smooth(u / 0.7) * Math.PI * 4
        const sag = smooth((u - 0.9) / 0.6)
        w *= 1 - sag * 0.25
        h *= 1 - sag * 0.45
      } else {
        // 사람 꼴: 넘어진 뒤 한 번 눌렸다 튄다
        const b = u > 0.8 && u < 1.15 ? Math.sin((Math.PI * (u - 0.8)) / 0.35) : 0
        w *= 1 + b * 0.2
        h *= 1 - b * 0.4
      }
      const k = (1 + 0.18 * Math.sin(Math.PI * Math.min(1, out * 2))) * (out > 0.5 ? 1 - smooth((out - 0.5) * 2) : 1)
      sx = sz = w * k
      sy = h * k
    }
    this.o.position.set(px, py, pz)
    this.o.rotation.set(rx, ry, rz)
    this.o.scale.set(sx, sy, sz)
    this.o.updateMatrix()
  }

  /**
   * 실사 모델 한 마리: 동작 상태로 프레임 두 장을 골라 섞는다 (뿌리의 예고 · 휘두름 · 움찔은 body).
   * - 예고 wind 0→1 = 공격 클립의 앞부분(windup), 휘두름 swing 1→0 = 뒷부분 — 판정 틱과 보이는 휘두름이 맞는다.
   * - 걷기는 걸음 위상(walk)으로 — 발이 미끄러지지 않게 이동 속도를 따른다.
   */
  private putModel(mk: ModelKind, i: number, a: Anim): void {
    const b = mk.baked
    const s = b.seg
    let seg = s.idle ?? s.walk!
    let t = 0
    if (a.dead > 0) {
      seg = s.death ?? s.hit ?? s.idle ?? s.walk!
      t = s.death ? a.dead : s.hit ? 1 : 0
    } else if (a.wind > 0 && s.attack) {
      seg = s.attack
      t = a.wind * b.windup
    } else if (a.swing > 0 && s.attack) {
      seg = s.attack
      t = b.windup + (1 - a.swing) * (1 - b.windup)
    } else if (a.flash > 0.5 && s.hit) {
      seg = s.hit
      t = 1 - a.flash
    } else if (a.move > 0.35 && s.walk) {
      seg = s.walk
      t = a.walk / (Math.PI * 2)
    } else if (s.idle) {
      seg = s.idle
      t = this.clock * 0.45 + a.walk * 0.13
    } else {
      // 대기 동작이 없는 모델: 걷기 첫 장에 멈춰 선다
      seg = s.walk!
      t = 0
    }
    let fi: number
    let i0: number
    let i1: number
    if (seg.loop) {
      fi = (((t % 1) + 1) % 1) * seg.count
      i0 = Math.floor(fi)
      i1 = (i0 + 1) % seg.count
    } else {
      fi = Math.max(0, Math.min(1, t)) * (seg.count - 1)
      i0 = Math.floor(fi)
      i1 = Math.min(seg.count - 1, i0 + 1)
    }
    const f = fi - i0
    mk.frame.setXYZ(i, seg.start + i0, seg.start + i1, f)
    // 뿌리(this.local)는 put 이 몸 동작(body)까지 곱해 두었다
    // 눈빛 무리: 모델의 눈 재질 가운데(프레임 두 장을 섞은 자리)를 월드로 — 도형 눈(해골)은 아래 겹쳐 그리는 부품에서
    const halo = a.dead === 0 ? mk.halo : null
    if (halo && b.eye) {
      const E = b.eye
      const o0 = (seg.start + i0) * 3
      const o1 = (seg.start + i1) * 3
      this.ap.set(E[o0] + (E[o1] - E[o0]) * f, E[o0 + 1] + (E[o1 + 1] - E[o0 + 1]) * f, E[o0 + 2] + (E[o1 + 2] - E[o0 + 2]) * f).applyMatrix4(this.local)
      this.eye(this.ap.x, this.ap.y, this.ap.z, halo, a)
    } else if (halo && mk.eyeAt) {
      const A = mk.eyeAt.anchor
      const o0 = (seg.start + i0) * 7
      const o1 = (seg.start + i1) * 7
      const Aa = A as unknown as number[]
      THREE.Quaternion.slerpFlat(this.aqa, 0, Aa, o0 + 3, Aa, o1 + 3, f)
      this.aq.fromArray(this.aqa)
      this.fp.set(A[o0] + (A[o1] - A[o0]) * f, A[o0 + 1] + (A[o1 + 1] - A[o0 + 1]) * f, A[o0 + 2] + (A[o1 + 2] - A[o0 + 2]) * f)
      this.ap.set(mk.eyeAt.x, mk.eyeAt.y, mk.eyeAt.z).applyQuaternion(this.aq).add(this.fp).applyMatrix4(this.local)
      this.eye(this.ap.x, this.ap.y, this.ap.z, halo, a)
    }
    for (const mesh of mk.meshes) {
      mesh.setMatrixAt(i, this.local)
      mesh.setColorAt(i, this.col)
    }
    // 겹쳐 그리는 도형 부품 (활 · 눈 · 투구 …): 도형 몸의 자세를 모델 크기로 줄여 붙인다.
    // 뼈 자리(at)가 있으면 그 뼈의 움직임(프레임 두 장을 섞은 것)을 더한다 — 쓰러지면 투구도 같이 넘어진다
    for (const ex of mk.extras) {
      this.o.position.set(0, 0, 0)
      this.o.rotation.set(0, 0, 0)
      this.o.scale.setScalar(1)
      ex.pose(ex.still ? STILL : a, this.o)
      if (ex.rx) this.o.rotateX(ex.rx)
      this.o.position.multiplyScalar(ex.s)
      this.o.position.x += ex.dx
      this.o.position.y += ex.dy
      this.o.position.z += ex.dz
      this.o.scale.multiplyScalar(ex.s)
      this.o.updateMatrix()
      if (ex.anchor) {
        const A = ex.anchor
        const o0 = (seg.start + i0) * 7
        const o1 = (seg.start + i1) * 7
        this.ap.set(A[o0] + (A[o1] - A[o0]) * f, A[o0 + 1] + (A[o1 + 1] - A[o0 + 1]) * f, A[o0 + 2] + (A[o1 + 2] - A[o0 + 2]) * f)
        const Aa = A as unknown as number[]
        THREE.Quaternion.slerpFlat(this.aqa, 0, Aa, o0 + 3, Aa, o1 + 3, f)
        this.aq.fromArray(this.aqa)
        this.am.compose(this.ap, this.aq, ONE)
        this.tmp.multiplyMatrices(this.local, this.am).multiply(this.o.matrix)
      } else this.tmp.multiplyMatrices(this.local, this.o.matrix)
      if (ex.flat) {
        this.tmp.decompose(this.fp, this.fq, this.fs)
        // 3인칭 · 정조준: 눕힌 기호를 옆에서 보면 납작한 흰 판이었다 → 세워서 카메라를 보게 (기호의 위 = -z 를 +y 로 · 면은 카메라 쪽)
        // 세우면 몸만 한 크기(위에서 보라고 크게 만든 것)가 얼굴을 다 가린다 → 절반 아래로
        if (this.faceCam) {
          this.fq.setFromEuler(this.fe.set(Math.PI / 2, Math.atan2(this.faceCam.x - this.fp.x, this.faceCam.z - this.fp.z), 0, 'YXZ'))
          // 가까우면 커다란 흰 판이 되어 화면을 가렸다(3막 진행요원 무리 — 2026-12-22 검토 D3) → 9칸 안에서는 화면 크기가 더 커지지 않게
          // 거리만큼 줄이고, 3칸 안(곁 · 카메라 앞)에서는 없앤다
          const bd = Math.hypot(this.faceCam.x - this.fp.x, this.faceCam.z - this.fp.z)
          this.fs.multiplyScalar(0.42 * badgeScale(bd))
        } else this.fq.identity()
        this.tmp.compose(this.fp, this.fq, this.fs)
      }
      ex.mesh.setMatrixAt(i, this.tmp)
      if (halo && ex.halo) {
        const e = this.tmp.elements
        this.eye(e[12], e[13], e[14], halo, a)
      }
    }
  }

  /** 눈빛 무리 한 점 (정예 · 우두머리 · 거대한 보스는 크게 · 예고 중에는 밝게 일렁인다) */
  private eye(x: number, y: number, z: number, c: THREE.Color, a: Anim): void {
    if (this.eyeN >= 96) return
    const o = this.eyeN++ * 7
    const E = this.eyes
    // 옅고 작게 — 크면 머리에 색 풍선을 단 것 같았다 (눈 둘을 겨우 감싸는 크기)
    const k = 0.26 + 0.07 * Math.sin(this.clock * 7 + (a.ph ?? 0) * 5) + a.wind * 0.4 + (a.rage ?? 0) * 0.14
    E[o] = x
    E[o + 1] = y
    E[o + 2] = z
    E[o + 3] = c.r * k
    E[o + 4] = c.g * k
    E[o + 5] = c.b * k
    E[o + 6] = (a.giant ? 0.8 : a.unique ? 0.3 : a.elite ? 0.25 : 0.2) * (1 + a.wind * 0.4 + (a.rage ?? 0) * 0.25)
  }

  dispose(): void {
    for (const m of [this.crown, this.aura]) {
      m.geometry.dispose()
      ;(m.material as THREE.Material).dispose()
      m.dispose()
    }
    for (const mk of this.models) {
      if (!mk || typeof mk === 'string') continue
      for (const mesh of mk.meshes) {
        mesh.geometry.dispose()
        ;(mesh.material as THREE.Material).dispose()
        mesh.dispose()
      }
      mk.depth.dispose()
      // 겹쳐 그리는 부품의 지오메트리 · 재질은 도형 부품 것이라 그쪽에서 치운다
      for (const ex of mk.extras) ex.mesh.dispose()
    }
    for (const parts of this.kinds) {
      for (const p of parts) {
        p.mesh.geometry.dispose()
        ;(p.mesh.material as THREE.Material).dispose()
        p.mesh.dispose()
      }
    }
  }
}
