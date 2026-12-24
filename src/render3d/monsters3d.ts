// 몬스터 그리기. 종류마다 구운 모델(monsterModels · monsterBake)을 InstancedMesh 로 두고, 매 프레임 마리마다 뿌리 행렬 · 동작 프레임을 채운다
// → 몬스터가 100마리여도 그리기 호출은 재질 수만큼. 모델이 오기 전(받는 중 · 셰이더 준비 중 · 받기 실패)에는 눈만 빛나는 검은 형체(stand)로 그린다.
// 로컬 좌표: 발 아래 원점, +y 위, 정면 +z (character3d.ts 와 같다).

import * as THREE from 'three'
import { addNearFade } from './vision'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GIANT_VIEW, GOBLIN_KIND, GOBLIN_VIEW, MONSTER_LIST, isGiant } from '../core/monsters'
import { GameState, MS_RECOVER, MS_WINDUP, Monster } from '../core/state'
import { U } from './world3d'
import { AnchorName, BakedModel, CUTE_SPECS, bakePace, loadMonsterModel, specOf } from './monsterModels'
import { isBright } from '../game/skin'
import { kitPart } from './hd/kit'
import { detail, setLod } from './hd/lod'

/** 실사 모델 한 종류: 부품(재질)마다 InstancedMesh + 마리마다 고른 프레임(aFrame) + 겹쳐 그리는 도형 부품 */
interface ModelKind {
  baked: BakedModel
  meshes: InstancedMesh[]
  /** 마리마다 (프레임 a, 프레임 b, 섞는 비율) — 부품 지오메트리 모두가 같이 쓴다 */
  frame: THREE.InstancedBufferAttribute
  depth: THREE.Material
  /** 손에 든 것(m = 첫 장면의 자리 · 자세, anchor = 붙은 뼈의 움직임) · 머리 위 기호(flat — 늘 화면을 본다) */
  extras: { mesh: InstancedMesh; m: THREE.Matrix4; anchor?: Float32Array; flat?: boolean }[]
  /** 보이게 했나 (처음엔 숨겨 두고 데우기가 끝나거나 괴물이 화면에 나오면 — 2026-09-23) */
  shown: boolean
  /** 비동기 컴파일을 부탁했다 (askShow — 2026-10-08) */
  asked: boolean
  /** 🌙 눈빛 무리: 색 · 자리(머리 뼈의 첫 장면 자리 + EYE_AT, 모델 좌표) · 그 뼈의 프레임별 움직임 (☀ · 머리 뼈가 없는 네 발 짐승은 없음) */
  eye?: { c: THREE.Color; x: number; y: number; z: number; anchor: Float32Array }
}

/**
 * 손에 든 것 (2026-12-23 — 도형 부품을 새 모형으로 바꿨다): kit = 소품 모형 이름(길이 1 · 앞 +z) · s = 길이 · at = 붙일 뼈(monsterModels FILE_ANCHORS) ·
 * x · y · z = 그 뼈의 첫 장면 자리에서 얼마나 · rx · ry · rz = 자세. 뼈가 움직이면 같이 움직인다 — 팔이 겨누면 총구도 앞을 본다
 */
type Extra = { kit: string; s: number; at: AnchorName; x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number }
const DOWN = Math.PI / 2
const MODEL_EXTRAS: Record<number, Extra[]> = {
  1: [{ kit: 'w_bow', s: 0.85, at: 'handL', y: -0.42 }],
  9: [
    { kit: 'w_shield', s: 0.75, at: 'handL', y: -0.35, z: 0.12 },
    { kit: 'w_rapier', s: 0.8, at: 'handR', rx: DOWN * 0.6 },
  ],
  12: [{ kit: 'w_katana', s: 1.25, at: 'handR', rx: DOWN * 0.7 }],
  16: [{ kit: 'w_rifle', s: 0.75, at: 'handR', rx: DOWN }], // 쉴 때는 총구가 아래 — 겨누는 동작이 손을 들면 앞을 본다
  17: [{ kit: 'w_doublebarrel', s: 0.7, at: 'handR' }], // 구울 손은 쉴 때도 앞으로 들려 있다
  18: [{ kit: 'w_smg', s: 0.55, at: 'chest', x: -0.18, y: -0.15, z: 0.2 }], // 겨누는 동작이 없는 뼈대 — 허리 앞
  19: [{ kit: 'w_sniper', s: 0.95, at: 'handR', rx: DOWN }],
}
/** 🌙 눈빛 무리: 머리 뼈에서 위 · 앞으로 이만큼(모델 좌표) */
const EYE_AT: Record<number, { c: number; y: number; z: number }> = {
  3: { c: 0xff4a2a, y: 0.07, z: 0.1 },
  12: { c: 0xff7a2a, y: 0.06, z: 0.1 },
}
/** ☀ 총잡이 진행요원의 물총 — 손이 쉴 때 낮게 늘어져 있고 'Weapon' 동작도 팔을 높이 들지 않는다 → 총구를 앞으로 */
const CUTE_EXTRAS: Record<number, Extra[]> = {
  16: [{ kit: 'w_watergun', s: 0.5, at: 'handR' }],
  17: [{ kit: 'w_waterspray', s: 0.5, at: 'handR' }],
  18: [{ kit: 'w_watersmg', s: 0.45, at: 'chest', x: -0.2, y: -0.15, z: 0.3 }],
  19: [{ kit: 'w_watersniper', s: 0.75, at: 'handR' }],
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

/** 정예 발밑 마법진: 겹 테 · 오각별 · 눈금 글자 — 흰 그림(색은 등급이 입힌다) */
function sigilTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 512
  const g = c.getContext('2d')!
  g.translate(256, 256)
  const halo = g.createRadialGradient(0, 0, 90, 0, 0, 250)
  halo.addColorStop(0, 'rgba(255,255,255,0)')
  halo.addColorStop(0.72, 'rgba(255,255,255,0.3)')
  halo.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = halo
  g.fillRect(-256, -256, 512, 512)
  g.strokeStyle = g.fillStyle = '#fff'
  g.shadowColor = '#fff'
  g.shadowBlur = 12
  const ring = (r: number, w: number): void => {
    g.lineWidth = w
    g.beginPath()
    g.arc(0, 0, r, 0, Math.PI * 2)
    g.stroke()
  }
  ring(212, 7)
  ring(168, 3)
  ring(98, 2.5)
  g.lineWidth = 3
  g.beginPath()
  for (let i = 0; i <= 5; i++) {
    const a = ((i * 2) / 5) * Math.PI * 2
    g.lineTo(Math.sin(a) * 166, -Math.cos(a) * 166)
  }
  g.stroke()
  // 두 테 사이의 글자 (획 두셋씩)
  g.lineWidth = 4
  for (let i = 0; i < 20; i++) {
    g.save()
    g.rotate((i / 20) * Math.PI * 2)
    g.translate(0, -190)
    g.beginPath()
    const h = (k: number): number => (Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1
    g.moveTo(h(1) * 7, -11)
    g.lineTo(h(2) * 7, 11)
    g.moveTo(-8, h(3) * 9)
    g.lineTo(8, h(4) * 9)
    g.stroke()
    g.restore()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export class MonsterView {
  readonly group = new THREE.Group()
  /**
   * 보이는 몸의 키 (월드 단위) — 조준의 머리 판정용 (2026-11-13 사용자: "3인칭에서는 보이는 캐릭터보다 위에 쏴야 헤드샷 · 쿼터뷰도 조금 더 위에").
   * 이름표 높이(monsterTop)는 머리 위 여유가 있고 🌙 실사 모델 기준이라, ☀ 귀여운 모델(슬라임 0.7 · 선인장 1.0)은 머리 구역(위 30%)이
   * 통째로 몸 위 허공이었다. 모델이 떠 있으면 구운 모델의 키, 아니면(형체) 이름표 높이에서 여유를 뺀 값
   */
  bodyTop(m: { kind: number; sum?: number; elite?: number }): number {
    const mk = this.models[m.kind]
    if (mk && typeof mk !== 'string' && mk.shown) return mk.baked.height * (MONSTER_LIST[m.kind].r / 13) * viewScale(isGiant(m), m.kind, m.elite ?? 0)
    return monsterTop(m) * 0.88
  }
  private vis = new Map<number, MVis>()
  private corpses: Corpse[] = []
  private o = new THREE.Object3D()
  private root = new THREE.Matrix4()
  private tmp = new THREE.Matrix4()
  private col = new THREE.Color()
  readonly bright = isBright()
  private prevPos = new Map<number, { x: number; y: number; f: number }>()
  /** 프레임 번호 — 자리 맵의 객체를 다시 쓰고, 이번 프레임에 안 나온 것(f 가 다름)만 가끔 지운다 */
  private posStamp = 0
  /** 그린 위치 (체력 바·조준선이 쓴다) */
  readonly shown = new Map<number, { x: number; z: number; f: number }>()
  /** 시야 끝 어둡게 (🌙 3인칭만 — renderer): 자리 → 밝기 배율 0 ~ 1. 바닥은 반경 74% 부터 어두워지는데 괴물만 밝은 채로 툭 나타났다 */
  edgeShade: ((x: number, z: number) => number) | null = null
  /** 실사 모델 (종류 번호 → 받는 중 · 실패 · 준비됨). 2026-09-19 */
  private models: (ModelKind | 'loading' | 'failed' | undefined)[] = []
  private mcounts: number[] = MONSTER_LIST.map(() => 0)
  /** 모델이 오기 전의 형체 — 종류와 상관없이 한 묶음 (몸 · 빛나는 두 눈) */
  private stand: InstancedMesh[]
  private standN = 0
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
    const body = new THREE.MeshStandardMaterial({ color: this.bright ? 0xcdb8ea : 0x17121f, roughness: 0.85 })
    addNearFade(body)
    const eyes = [-1, 1].map((k) => new THREE.SphereGeometry(0.045, 8, 6).translate(k * 0.13, 0.74, 0.37))
    this.stand = [
      new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 20, 14).translate(0, 0.5, 0), body, CAP),
      new THREE.InstancedMesh(mergeGeometries(eyes)!, new THREE.MeshBasicMaterial({ color: this.bright ? 0x3a2a4a : 0xff6a3a }), CAP),
    ]
    for (const m of this.stand) {
      m.count = 0
      m.frustumCulled = false
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      this.group.add(m)
    }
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
    // 관: 넓은 테 + 둥근 구슬 달린 살 다섯 + 앞 보석 — 금속으로 반짝이되 스스로도 조금 빛난다 (어두운 던전에서도 먼저 보이게)
    // (다면체는 색인이 없다 — 합치려면 모두 색인 없이)
    const at = (i: number, r: number): [number, number] => [Math.cos((i / 5) * Math.PI * 2 + Math.PI / 2) * r, Math.sin((i / 5) * Math.PI * 2 + Math.PI / 2) * r]
    const crownGeo = mergeGeometries([
      new THREE.LatheGeometry([[0.185, -0.04], [0.215, -0.045], [0.222, -0.02], [0.205, 0], [0.222, 0.05], [0.205, 0.06], [0.185, 0.05]].map(([x, y]) => new THREE.Vector2(x, y)), 24).toNonIndexed(),
      ...[0, 1, 2, 3, 4].map((i) => new THREE.ConeGeometry(0.062, 0.17, 8).translate(at(i, 0.205)[0], 0.125, at(i, 0.205)[1]).toNonIndexed()),
      ...[0, 1, 2, 3, 4].map((i) => new THREE.SphereGeometry(0.03, 8, 6).translate(at(i, 0.205)[0], 0.215, at(i, 0.205)[1]).toNonIndexed()),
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
    const gold = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.9, roughness: 0.34 })
    gold.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * 0.1;')
    }
    this.crown = mkRank(crownGeo, gold)
    // 발밑 마법진 (한 장 그림을 바닥에 눕힌다) — 🌙 는 더하기 빛 · ☀ 는 보통 섞기(밝은 바닥에 묻히지 않게)
    this.aura = mkRank(
      new THREE.PlaneGeometry(2.7, 2.7).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: sigilTexture(), transparent: true, opacity: this.bright ? 0.85 : 0.75, depthWrite: false, blending: this.bright ? THREE.NormalBlending : THREE.AdditiveBlending }),
    )
    this.aura.renderOrder = -1
  }

  /** 구울 차례를 기다리는 종류 · 지금 굽는 중인가 (한 번에 하나씩 — 굽기가 몰리면 화면이 끊긴다) */
  private queue: number[] = []
  private baking = false
  private hurry = false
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
      if (this.models[k] || !specOf(k, this.bright) || this.queue.includes(k)) continue
      this.queue.push(k)
    }
    this.pump()
  }

  /**
   * 이 지역의 괴물 가운데 아직 모습을 못 갖춘 것이 있나 (덮개를 쥐고 기다린다 — renderer3d holdNeeds). 그것부터, 쉬지 않고 굽는다.
   * 막의 나머지(보스 …)는 기다리지 않는다 — 싸우는 동안 조금씩 굽는다
   */
  busy(kinds: Iterable<number>): boolean {
    let wait = false
    for (const k of kinds) {
      const m = this.models[k]
      if (m === 'failed' || !specOf(k, this.bright) || (m && m !== 'loading' && m.shown)) continue
      wait = true
      if (!m && this.queue[0] !== k) this.queue = [k, ...this.queue.filter((q) => q !== k)]
    }
    this.hurry = wait
    if (wait) bakePace.until = performance.now() + 200
    this.pump()
    return wait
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
      setTimeout(() => this.pump(), this.hurry ? 0 : 400)
      this.hurry = false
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
    // 물려받은 것 (renderer3d spare): 앞 렌더러의 준비 줄에서 기다리던 모델은 새 줄에 다시 세운다
    for (const mk of this.models) {
      if (!mk || typeof mk === 'string' || mk.shown) continue
      mk.asked = false
      fn([...mk.meshes], () => this.showModel(mk))
    }
  }

  /**
   * 데우기가 끝나기 전에 이 괴물이 화면에 나왔다 (던전 · 후원 소환 · 저주받은 상자): 예전에는 바로 보이게 해 **그 장면에서** 셰이더를
   * 컴파일했다 — 한 번에 1초 넘게 멈춰 락스텝으로 같이 하는 모두가 기다렸다 (2026-10-08 사용자: "컴퓨터 셋으로 돌려 보니 괴물이 등장할 때
   * 끊긴다"). 이제 비동기로 컴파일하고(KHR_parallel_shader_compile) 끝나면 보이게 한다 — 그동안은 형체로 그린다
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

  /** 이 종류를 처음 만나면 모델을 받아 굽는다 (그동안은 형체). done = 다음 것을 구우라는 신호 */
  private want(kind: number, done?: () => void): void {
    if (this.models[kind] || !specOf(kind, this.bright)) {
      done?.()
      return
    }
    this.models[kind] = 'loading'
    loadMonsterModel(kind, this.bright)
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
          mesh.morphTargetInfluences = new Array(p.geo.morphAttributes.position!.length).fill(0)
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
          const white = new THREE.Color(1, 1, 1)
          for (let i = 0; i < CAP; i++) mesh.setColorAt(i, white)
          mesh.count = 0
          this.group.add(mesh)
          return mesh
        })
        const held = (geo: THREE.BufferGeometry, mat: THREE.Material): InstancedMesh => {
          const mesh = new THREE.InstancedMesh(geo, mat, CAP) as InstancedMesh
          mesh.count = 0
          mesh.frustumCulled = false
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
          this.group.add(mesh)
          return mesh
        }
        const extras: ModelKind['extras'] = ((this.bright ? CUTE_EXTRAS : MODEL_EXTRAS)[kind] ?? []).map((e) => {
          const p = kitPart(e.kit)
          const r = baked.anchorRest[e.at] ?? [0, 0, 0]
          const m = new THREE.Matrix4().compose(
            new THREE.Vector3(r[0] + (e.x ?? 0), r[1] + (e.y ?? 0), r[2] + (e.z ?? 0)),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(e.rx ?? 0, e.ry ?? 0, e.rz ?? 0)),
            new THREE.Vector3().setScalar(e.s),
          )
          return { mesh: held(p.geo, p.mat), m, anchor: baked.anchors[e.at] }
        })
        // 밝은 분위기: 진행요원 머리 위 기호 (♡ · ◇)
        const badge = this.bright ? BRIGHT_BADGE[kind] : undefined
        if (badge) extras.push({ mesh: held(badgeGeometry(badge.shape), new THREE.MeshBasicMaterial({ color: badge.color })), m: new THREE.Matrix4().makeTranslation(0, (specOf(kind, this.bright)?.size ?? 1) + 0.25, 0), flat: true })
        const mk: ModelKind = { baked, meshes, frame, depth, extras, shown: false, asked: false }
        const be = this.bright ? undefined : EYE_AT[kind]
        const hr = baked.anchorRest.head
        if (be && hr && baked.anchors.head) mk.eye = { c: new THREE.Color(be.c), x: hr[0], y: hr[1] + be.y, z: hr[2] + be.z, anchor: baked.anchors.head }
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
            probe.morphTargetInfluences = new Array(part.geo.morphAttributes.position!.length).fill(0)
            return probe
          })
          this.warm([...meshes, ...probes], show)
        } else show()
      })
      .catch((err) => {
        console.warn('괴물 모델을 받지 못했다 — 형체로 그린다', kind, err)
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
    this.mcounts.fill(0)
    this.blobN = 0
    this.standN = 0
    this.eyeN = 0
    this.clock += dt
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
      this.put(m.kind, x, z, v.yaw, v, 0)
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
      const mk = this.models[c.kind]
      dead.dead = Math.min(1, c.t / (mk && typeof mk !== 'string' && mk.baked.seg.death ? 0.8 : 0.35))
      dead.flash = Math.max(0, 1 - c.t * 6)
      this.put(c.kind, c.x, c.z, c.yaw, dead, pop ? 0 : Math.max(0, c.t - (CORPSE_LIFE - 1.5)), c.y)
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
    for (const m of this.stand) {
      m.count = this.standN
      m.visible = this.standN > 0
      if (this.standN > 0) upload(m, this.standN, false)
    }
    this.models.forEach((mk, k) => {
      if (!mk || typeof mk === 'string') return
      const n = this.mcounts[k]
      for (const mesh of mk.meshes) {
        mesh.count = n
        // 데우기가 끝나기 전(shown 아님)에는 그대로 숨겨 둔다
        mesh.visible = mk.shown && n > 0
        if (n === 0) continue
        // 자세한 판(9,000면)은 3인칭에서 몇 마리만 코앞에 있을 때와 보스만 — 쿼터뷰의 졸개는 손가락 두 마디라 3,000면이면 같아 보인다
        setLod(mesh.geometry, !(detail.rich && (MONSTER_LIST[k].boss || (this.faceCam && n <= 12))))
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

  private put(kind: number, x: number, z: number, yaw: number, a: Anim, corpseT: number, lift = 0): void {
    const mk = this.models[kind]
    // 보일 준비가 된 모델만 (아직이면 비동기 컴파일을 부탁하고 이번에는 형체로 — askShow)
    const ready = mk && typeof mk !== 'string' ? mk : null
    if (ready && !ready.shown) this.askShow(ready)
    const model = ready && ready.shown ? ready : null
    const i = model ? this.mcounts[kind] : this.standN
    if (i >= CAP) return
    if (model) this.mcounts[kind]++
    else this.standN++
    const def = MONSTER_LIST[kind]
    // 구울(13px) 기준 크기 · 정예·우두머리는 더 크게 · 보스 방의 막 보스는 네 배 (화면을 거의 채운다)
    const size = (def.r / 13) * viewScale(!!a.giant, kind, a.unique ? 64 : a.elite ? 1 : 0)
    // 발밑 그림자: 떼 괴물 (살아 있을 때 · 쓰러지는 동안은 옅게 사라진다)
    if (!def.boss && corpseT === 0 && a.dead < 1 && this.blobN < CAP * 4) {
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
      this.o.scale.setScalar(k * (0.42 + size * 0.1))
      this.o.updateMatrix()
      this.crown.setMatrixAt(this.rankN, this.o.matrix)
      // 정예 = 금 · 우두머리 = 붉은 금
      if (a.unique) this.col.setRGB(1.0, 0.36, 0.24)
      else this.col.setRGB(1.0, 0.72, 0.26)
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
    else if (w > 0) this.col.setRGB(1 + w * 0.9 + (kind === 2 ? Math.sin(w * 30) * 0.5 * w : 0), 1 - w * 0.35, 1 - w * 0.4)
    // 시체: 정예 금빛 맥박은 끈다(죽어서도 뛰었다) · ☀ 는 산 괴물과 같은 색이라 누운 것이 안 갈렸다 → 빛바랜 색으로 (2026-11-12 검토 — 🌙 는 그대로)
    else if (a.dead > 0) this.col.setScalar(this.bright ? 1 - a.dead * 0.38 : 1)
    // 분노한 막 보스: 몸이 붉게 달아올라 숨결처럼 일렁인다 (2026-11-13 2차 — 단계가 올라도 겉모습이 그대로였다)
    else if (a.rage) this.col.setRGB(1.3 + a.rage * 0.14 + 0.14 * Math.sin(this.clock * (3 + a.rage * 2)), 0.88 - a.rage * 0.08, 0.82 - a.rage * 0.09)
    else if (a.elite) this.col.setRGB(1.25 + 0.1 * Math.sin(Date.now() / 200), 1.1, 0.75)
    else this.col.setRGB(1, 1, 1)
    if (this.edgeShade) this.col.multiplyScalar(this.edgeShade(x, z))
    this.body(a, kind)
    this.local.multiplyMatrices(this.root, this.o.matrix)
    if (model) return this.putModel(model, i, a)
    const h = MONSTER_TOP[kind] * 0.88
    this.local.scale(this.ap.set(h * 0.62, h, h * 0.62))
    for (const m of this.stand) m.setMatrixAt(i, this.local)
  }

  /**
   * 몸 전체의 동작을 this.o(뿌리에 곱할 로컬 행렬)에 채운다 (2026-11-13 2차 — 그림만 · 판의 틱은 그대로 읽는다).
   * 숨쉬기 · 걸음의 무게(디딜 때 눌리고 좌우로 실린다) · ☀ 쓰러짐(cutePop) ·
   * 예고(웅크려 당긴다) · 내지름(뻗으며 늘어난다) · 쏜 반동 · 움찔.
   * 정예 · 우두머리는 폭이 크고 느리다 · 거대한 막 보스는 몸이 네 배라 폭을 줄인다.
   */
  private body(a: Anim, kind: number): void {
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
    const o0 = (seg.start + i0) * 7
    const o1 = (seg.start + i1) * 7
    /** 뼈의 움직임(프레임 두 장을 섞은 것) → this.ap · this.aq */
    const bone = (A: Float32Array): void => {
      const Aa = A as unknown as number[]
      THREE.Quaternion.slerpFlat(this.aqa, 0, Aa, o0 + 3, Aa, o1 + 3, f)
      this.aq.fromArray(this.aqa)
      this.ap.set(A[o0] + (A[o1] - A[o0]) * f, A[o0 + 1] + (A[o1 + 1] - A[o0 + 1]) * f, A[o0 + 2] + (A[o1 + 2] - A[o0 + 2]) * f)
    }
    if (mk.eye && a.dead === 0) {
      bone(mk.eye.anchor)
      this.fp.set(mk.eye.x, mk.eye.y, mk.eye.z).applyQuaternion(this.aq).add(this.ap).applyMatrix4(this.local)
      this.eye(this.fp.x, this.fp.y, this.fp.z, mk.eye.c, a)
    }
    for (const mesh of mk.meshes) {
      mesh.setMatrixAt(i, this.local)
      mesh.setColorAt(i, this.col)
    }
    for (const ex of mk.extras) {
      if (ex.anchor) {
        bone(ex.anchor)
        this.am.compose(this.ap, this.aq, ONE)
        this.tmp.multiplyMatrices(this.local, this.am).multiply(ex.m)
      } else this.tmp.multiplyMatrices(this.local, ex.m)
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
    for (const m of [this.crown, this.aura, ...this.stand]) {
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
      // 손에 든 것의 도형 · 재질은 소품 모형(kit) 것이라 지우지 않는다
      for (const ex of mk.extras) ex.mesh.dispose()
    }
  }
}
