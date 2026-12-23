// 덕코프식 일체형 캐릭터: 머리와 몸이 하나인 달걀 모형(public/hd/char — 머리카락 · 모자 · 옷까지 한 덩어리).
// 팔은 옆구리의 짧은 캡슐(총을 앞에 든 자세), 다리는 바닥의 작은 캡슐.
// 로컬 좌표: 발 아래 원점, +y 위, 정면 = +z. 단위 1 = 타일 한 칸(32px).

import * as THREE from 'three'
import { CharacterDef, Look } from '../core/characters'
import { WEAPONS, WeaponDef } from '../core/weapons'
import { ToonFx, bodyMat } from './toon'
import { Bake, V3, at, ball, hoop, limb } from './bake'
import { buildGun } from './weapon3d'
import { CHAR_SIZE } from './hd/charSizes'
import { Face, charFace, charPart } from './hd/charBody'

export { buildGun }

/** 가려진 몸 윤곽의 짙기 */
const XRAY_OPACITY = 0.7
const LEG_H = 0.14
/** 손에 든 총의 배율 */
const GUN_HOLD = 1.4

/** 계란 캐릭터 재질: 툰 명암 + 먹선 (2026-10-08 G8) + 림 빛 (2026-11-12 — 위에서 받는 빛의 밝은 테 · 둥근 몸에 입체가 생긴다) */
const RIG_FX: ToonFx = { rim: 0.6 }
/** 등급 색 (items.ts RARITY_COLORS) — 투구 · 갑옷 장식 */
const RARITY_HEX = [0xd8d8d8, 0x6c9cff, 0xffd84a, 0xff8a2a, 0xe060ff]

/** 팔 · 총 · 장식의 크기 기준 (대두 · 덩치) */
export function eggRadius(L: Look): number {
  return 0.4 * (0.55 * L.headScale + 0.45 * L.bodyScale)
}

/** 만든 몸에서 중심(구르기 축)의 높이 비율 */
const HD_MID = 0.46
/** 몸 둘레: at(중심에서의 높이) = 반지름 · half = 중심에서 정수리까지 · front = 앞뒤가 옆보다 얼마나 얇은가 */
interface BodyShape { at(y: number): number; half: number; front: number }
function hdShape(c: { s: [number, number, number]; r: number[] }): BodyShape {
  const [w, h, d] = c.s
  return {
    at: (y) => {
      const t = Math.max(0, Math.min(18.99, (y / h + HD_MID) * 20 - 0.5))
      const i = Math.floor(t)
      return c.r[i] + (c.r[i + 1] - c.r[i]) * (t - i)
    },
    half: h * HD_MID,
    front: Math.min(1, d / w),
  }
}

export interface CharacterRig {
  /** 무적 보호막 (렌더러가 처음 필요할 때 만든다) */
  shield?: THREE.Mesh
  root: THREE.Group
  body: THREE.Group
  head: THREE.Group
  arms: THREE.Group
  legL: THREE.Mesh
  legR: THREE.Mesh
  gunTip: THREE.Object3D
  def: CharacterDef
  weapon: WeaponDef
  /** 고기 악기의 고기 (items.ts MEATS 번호 — 철면란) */
  meat: number
  /** 이름표 높이 (발 기준) */
  height: number
  /** 몸통(달걀) 중심 높이 — 구르기 회전축 */
  centerY: number
  /** 걸음 폭 배율 (다리가 길수록 성큼성큼). 렌더러의 걷기 애니메이션이 쓴다 */
  stride: number
  /** 가려진 몸 윤곽 (판 안에서만 켠다 — enableXray) */
  xray: THREE.Mesh
  /** 피격 플래시용 재질 목록 */
  flashMats: THREE.MeshStandardMaterial[]
  /** 피격 플래시. tint 는 색(기본 흰색) — 몸통은 빨강, 머리는 금색 */
  setFlash(k: number, tint?: number): void
  /** 무기 바꿔 끼우기 (무기 칸에 변형 무기를 끼면 — 리볼버 · 석궁 … · 고기 악기는 고기가 바뀌어도 · 등급이 바뀌어도) */
  setWeapon(w: WeaponDef, meat?: number, rarity?: number): void
  /** 낀 무기의 등급 (장식 — weapon3d trim) */
  rarity: number
  /** 투구 · 갑옷 등급을 겉모습에 (2026-11-12): 투구 = 머리띠와 보석 · 갑옷 = 어깨 보호대. 0 이면 없음 */
  setGear(helm: number, armor: number): void
  /** 표정 (얼굴 그림을 바꿔 끼운다 — 아직 못 받은 표정이면 평소 얼굴) */
  setFace(face: Face): void
}

/**
 * 무기 · 장식을 바꿔 낄 때 옛 재질을 지우는 때 (2026-11-12): 장면을 비동기로 컴파일하는 중에 그 장면의 재질을 지우면 three 의 컴파일 확인이
 * "Cannot read properties of undefined (reading 'isReady')" 로 죽고 그 컴파일은 끝나지 않는다 — 싸운 뒤 봇이 장비를 갈아 끼는 것과 지역 이동 · 3인칭 전환이 겹칠 때 났다.
 * 렌더러가 "도는 컴파일이 끝난 뒤에" 로 바꿔 건다. 로비처럼 비동기 컴파일이 없는 곳은 바로 지운다
 */
const atOnce = (f: () => void): void => f()
let laterDispose = atOnce
/** 비우면 바로 지운다 (렌더러가 안에서 만든 함수를 넘기면 그 함수가 버린 렌더러를 붙든다) */
export function setRigDisposer(fn = atOnce): void {
  laterDispose = fn
}

export function buildCharacter(def: CharacterDef): CharacterRig {
  const L = def.look
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)
  const flashMats: THREE.MeshStandardMaterial[] = []
  const track = (m: THREE.MeshStandardMaterial) => {
    flashMats.push(m)
    return m
  }
  // 부품은 모두 정점 색으로 칠해 이 재질 하나로 그린다 (bake.ts — 머리 장식 · 팔 · 다리가 메시 하나씩)
  const rigM = track(bodyMat({ vertexColors: true }, RIG_FX))

  const R = eggRadius(L)
  const tall = L.tall ?? 1
  // 위에서 내려다보는 시점이라 세로로 늘리는 것만으로는 키 차이가 잘 안 보인다.
  // 그래서 키가 큰 쪽은 **다리를 더 길게** 해 몸을 바닥에서 띄운다. 그림자와 벌어지는 거리가 키로 읽힌다.
  const legStretch = Math.max(0.35, 1 + (tall - 1) * 2.2)
  const legLen = (LEG_H + R * 0.25) * legStretch
  const cloth = L.coat !== undefined ? L.coat : L.shirt
  const hd = charPart(def.id, L.skin)
  const shape = hdShape(CHAR_SIZE[def.id])
  const centerY = LEG_H * legStretch + hd.size[1] * HD_MID

  // ---- 다리: 바지 통 · 바짓단 · 운동화(몸 · 앞코 · 흰 밑창) — 다리 하나가 메시 하나 ----
  const pants = L.pants ?? 0x34405a
  const legR0 = 0.062
  const mkLeg = () => {
    const b = new Bake()
    b.add(limb(V3(0, 0, 0), V3(0, -legLen + 0.06, 0), legR0 * 1.18, legR0, 10), pants)
    b.add(ball(legR0 * 1.18), pants)
    b.add(at(new THREE.CylinderGeometry(legR0 * 1.2, legR0 * 1.2, 0.024, 10), 0, -legLen + 0.07, 0), pants, () => -0.3)
    const sy = -legLen + legR0 * 0.9
    b.add(ball(legR0 * 1.75, 0, sy, legR0 * 1.0, 1, 0.62, 1.55, 14, 10), 0x2a2622)
    b.add(ball(legR0 * 1.25, 0, sy + 0.002, legR0 * 2.25, 1.08, 0.56, 0.9, 10, 8), def.accentColor, () => 0.12)
    b.add(at(new THREE.CylinderGeometry(legR0 * 1.78, legR0 * 1.78, 0.02, 14), 0, -legLen + 0.01, legR0 * 1.0, 0, 0, 0, 1, 1, 1.55), 0xf2efe6)
    return b.mesh(rigM)
  }
  const legL = mkLeg()
  const legR = mkLeg()
  const legX = shape.at(-shape.half * 0.7) * 0.42
  legL.position.set(-legX, legLen, 0)
  legR.position.set(legX, legLen, 0)
  body.add(legL, legR)

  // ---- 몸통 ----
  const head = new THREE.Group() // 투구 · 갑옷 장식이 붙는 그룹 (몸통 중심)
  head.position.y = centerY
  body.add(head)
  const { map, normalMap, roughnessMap, metalnessMap, aoMap } = hd.mat
  const bodyM = track(bodyMat({ map, normalMap, roughnessMap, metalnessMap, aoMap, roughness: 1, metalness: 1 }, RIG_FX))
  const egg = new THREE.Mesh(hd.geo, bodyM)
  egg.position.y = -hd.size[1] * HD_MID
  egg.castShadow = true
  head.add(egg)
  // 가려진 몸: 무언가(거대한 보스 · 벽) 뒤에 있으면 옅은 윤곽만 보인다 (2026-09-24 — 보스가 네 배로 커져 뒤에 선 사람이 사라졌다).
  // 깊이 시험을 거꾸로(GreaterDepth) — 앞에 가린 것이 있는 자리에만 그린다. 가장자리만 밝게(프레넬) — 납작한 원판이 아니라 윤곽으로 보이게
  const xrayM = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(0x9fd8ff) }, opacity: { value: XRAY_OPACITY } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 color; uniform float opacity; varying vec3 vN; varying vec3 vV; void main() { float f = 1.0 - max(dot(normalize(vN), normalize(vV)), 0.0); gl_FragColor = vec4(color, opacity * (0.18 + 0.82 * f * f)); }',
    transparent: true,
    depthWrite: false,
    depthFunc: THREE.GreaterDepth,
  })
  xrayM.userData.xray = true
  // 스텐실: 캐릭터 몸 · 옷 · 무기가 찍힌 자리(1)에는 그리지 않는다 — 제 모자 · 머리칼 · 손에 가린 몸이 파란 선으로 보였다(2026-09-24 대기실)
  xrayM.stencilWrite = true
  xrayM.stencilWriteMask = 0
  xrayM.stencilRef = 1
  xrayM.stencilFunc = THREE.NotEqualStencilFunc
  const xray = new THREE.Mesh(egg.geometry, xrayM)
  xray.renderOrder = 8
  // 판 안에서만 켠다 (enableXray) — 대기실 모닥불 장면에는 가릴 것이 없다
  xray.visible = false
  egg.add(xray)

  // ---- 팔 + 무기 (옆구리에서 앞으로, 하나의 그룹) ----
  const arms = new THREE.Group()
  // 팔은 얼굴 아래(옷깃 높이)에서 앞으로 — 총이 입을 가리지 않게
  const armY = -shape.half * 0.3
  arms.position.set(0, centerY + armY, shape.at(armY) * shape.front * 0.5)
  body.add(arms)
  const armLen = R * 0.9
  const armR = R * 0.15
  const gs = Math.max(0.8, R / 0.42)
  /**
   * 두 팔을 메시 하나로 (2026-11-12): 전에는 두 팔이 나란히 앞으로 뻗은 막대였다 — 팔꿈치를 옆으로 벌려(뒤 · 위에서 보인다)
   * 오른손은 손잡이를, 왼손은 총열 덮개를 받친다. 겉옷이 있으면 긴소매 + 흰 소매 끝, 없으면 반소매 + 맨 팔
   */
  const mkArms = (melee: boolean): THREE.Mesh => {
    const b = new Bake()
    const rs = shape.at(armY) * 0.9
    const long = L.coat !== undefined || L.hood !== undefined
    for (const side of [-1, 1]) {
      const S = V3(side * rs, 0, -R * 0.15)
      const E = V3(side * (rs + R * 0.1), -R * 0.2, R * 0.24)
      const rear = side < 0
      const H = melee
        ? V3(side * R * 0.07, -0.015, armLen * 0.55 + (rear ? 0.0 : 0.075))
        : rear
          ? V3(-0.012, -0.02 - 0.085 * GUN_HOLD * gs, armLen * 0.55 + 0.01)
          : V3(0.035, -0.02 - 0.045 * GUN_HOLD * gs, armLen * 0.55 + R * 0.52)
      b.add(ball(armR * 1.25, S.x, S.y, S.z, 1, 1, 1, 10, 8), cloth)
      b.add(limb(S, E, armR * 1.15, armR, 10), cloth)
      b.add(ball(armR * 1.02, E.x, E.y, E.z, 1, 1, 1, 10, 8), long ? cloth : L.skin)
      const W = E.clone().lerp(H, 0.8)
      b.add(limb(E, W, armR, armR * 0.86, 10), long ? cloth : L.skin)
      if (long) b.add(limb(W, E.clone().lerp(H, 0.9), armR * 0.98, armR * 0.98, 8), L.coat !== undefined ? L.shirt : cloth, () => (L.coat !== undefined ? 0 : -0.2))
      else b.add(at(new THREE.TorusGeometry(armR * 1.02, armR * 0.2, 5, 10), E.x, E.y, E.z, 0, side * 0.9, 0), cloth, () => -0.2)
      // 손: 벙어리 손 + 엄지
      b.add(ball(armR * 1.3, H.x, H.y, H.z, 1, 0.9, 1.1, 10, 8), L.skin)
      b.add(ball(armR * 0.6, H.x - side * armR * 0.9, H.y + armR * 0.55, H.z + armR * 0.3, 1, 1, 1, 8, 6), L.skin)
    }
    return b.mesh(rigM)
  }
  const weapon = WEAPONS[def.weapon]
  let armsMesh = mkArms(!!weapon.melee)
  arms.add(armsMesh)
  // 총은 몸에 비해 작아 모양이 안 보였다 — 손에 든 총만 키운다 (근접 무기는 이미 크다 · 1인칭 손 총은 따로 · 2026-10-24)
  const hold = (w: WeaponDef, gg: THREE.Group) => {
    gg.position.set(0.02, -0.02, armLen * 0.55)
    if (!w.melee) gg.scale.setScalar(GUN_HOLD)
    arms.add(gg)
  }
  let gun = buildGun(weapon, R)
  hold(weapon, gun.group)

  // ---- 투구 · 갑옷 등급 장식 (끼면 겉모습에 드러난다) ----
  let gear: THREE.Group | null = null
  let gearKey = 0

  const height = centerY + hd.size[1] * (1 - HD_MID) + 0.05
  const dropGroup = (g: THREE.Object3D) => {
    // 재질은 도는 셰이더 컴파일이 끝난 뒤에 지운다 (rigDisposer — 렌더러가 건다)
    laterDispose(() =>
      g.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        if (!m.userData.sharedGeo) m.geometry.dispose()
        if (m.material !== rigM) (m.material as THREE.Material).dispose()
      }),
    )
  }
  const rig: CharacterRig = {
    root, body, head, arms, legL, legR, gunTip: gun.tip, def, weapon, meat: 0, rarity: 0, height, centerY, xray,
    stride: Math.max(0.7, Math.min(1.55, legStretch)),
    flashMats,
    setFlash(k: number, tint = 0xffffff) {
      const e = k > 0 ? new THREE.Color(tint).multiplyScalar(k) : new THREE.Color(0, 0, 0)
      for (const m of flashMats) m.emissive.copy(e)
    },
    setWeapon(w: WeaponDef, meat = 0, rarity = 0) {
      if (rig.weapon.id === w.id && rig.meat === meat && rig.rarity === rarity) return
      arms.remove(gun.group)
      dropGroup(gun.group)
      gun = buildGun(w, R, meat, rarity)
      hold(w, gun.group)
      if (!!w.melee !== !!rig.weapon.melee) {
        // 근접 ↔ 총: 손 자리가 다르다
        arms.remove(armsMesh)
        const oldArms = armsMesh.geometry
        laterDispose(() => oldArms.dispose())
        armsMesh = mkArms(!!w.melee)
        arms.add(armsMesh)
        if (xray.visible) markStencil(armsMesh)
      }
      if (xray.visible) markStencil(gun.group)
      // 쓰러져 흐려지는 중에 바뀐 무기도 같은 짙기로
      if (rigM.opacity < 1) setRigOpacity(rig, rigM.opacity)
      rig.gunTip = gun.tip
      rig.weapon = w
      rig.meat = meat
      rig.rarity = rarity
    },
    setGear(helm: number, armor: number) {
      const key = helm * 8 + armor
      if (key === gearKey) return
      gearKey = key
      if (gear) {
        head.remove(gear)
        dropGroup(gear)
        gear = null
      }
      if (helm <= 0 && armor <= 0) return
      gear = buildGear(shape, R, helm, armor, rigM, armY)
      head.add(gear)
      if (xray.visible) markStencil(gear)
      if (rigM.opacity < 1) setRigOpacity(rig, rigM.opacity)
    },
    setFace(face: Face) {
      const want = charFace(def.id, face) ?? map
      if (bodyM.map !== want) bodyM.map = want
    },
  }
  return rig
}

/** 스스로 빛나는 장식 재질 (전설 · 신화 보석과 테) — 캐릭터 재질과 같은 셰이더 */
function glowMat(c: number): THREE.MeshStandardMaterial {
  const m = bodyMat({ vertexColors: true }, RIG_FX)
  m.emissive.set(c).multiplyScalar(0.75)
  return m
}

/**
 * 투구 · 갑옷 등급 장식 (2026-11-12 — 전에는 무엇을 끼든 겉모습이 같았다): 투구 = 이마의 머리띠 + 등급 색 보석(희귀부터 금테 · 전설부터 빛나고 깃 둘 · 신화는 뿔 셋),
 * 갑옷 = 어깨 보호대(등급 색 테 · 전설부터 빛난다 · 신화는 가시). 메시 하나(빛나는 것이 있으면 둘)
 */
function buildGear(S: BodyShape, R: number, helm: number, armor: number, rigM: THREE.Material, armY: number): THREE.Group {
  const g = new THREE.Group()
  const b = new Bake()
  const glows = new Map<number, Bake>()
  const glow = (c: number) => {
    let x = glows.get(c)
    if (!x) glows.set(c, (x = new Bake()))
    return x
  }
  const top = S.half
  const STEEL = 0x8a93a0
  const GOLD = 0xe0b548
  if (helm > 0) {
    const c = RARITY_HEX[helm] ?? RARITY_HEX[1]
    const y = top * 0.6
    const rr = S.at(y) * 1.04
    b.add(hoop(rr, R * 0.04, y), helm >= 2 ? GOLD : STEEL)
    const to = helm >= 3 ? glow(c) : b
    to.add(at(new THREE.OctahedronGeometry(R * 0.085), 0, y + R * 0.02, rr + R * 0.02, 0, 0, 0, 0.8, 1.25, 0.6), c)
    if (helm >= 3) {
      for (const side of [-1, 1]) b.add(at(new THREE.ConeGeometry(R * 0.075, R * 0.34, 4), side * rr * 0.98, y + R * 0.15, -R * 0.06, -0.5, 0, -side * 0.3, 0.5, 1, 1.3), GOLD)
    }
    if (helm >= 4) {
      for (const a of [-0.5, 0, 0.5]) b.add(at(new THREE.ConeGeometry(R * 0.05, R * (a === 0 ? 0.26 : 0.18), 4), Math.sin(a) * rr, y + R * (a === 0 ? 0.2 : 0.14), Math.cos(a) * rr), GOLD)
    }
  }
  if (armor > 0) {
    const c = RARITY_HEX[armor] ?? RARITY_HEX[1]
    const rs = S.at(armY) * 0.95
    const to = armor >= 3 ? glow(c) : b
    for (const side of [-1, 1]) {
      const x = side * rs
      const y = armY + R * 0.16
      b.add(ball(R * 0.25, x, y, -R * 0.06, 1, 0.62, 1.15, 12, 8), armor >= 2 ? 0x6a7280 : STEEL)
      const ring = new THREE.TorusGeometry(R * 0.235, R * 0.028, 5, 14)
      ring.rotateX(Math.PI / 2)
      to.add(at(ring, x, y - R * 0.03, -R * 0.06, 0, 0, 0, 1, 1, 1.15), c)
      if (armor >= 4) b.add(at(new THREE.ConeGeometry(R * 0.06, R * 0.22, 5), x + side * R * 0.08, y + R * 0.2, -R * 0.06, 0, 0, -side * 0.5), GOLD)
    }
    // 가슴 보석 (희귀부터)
    if (armor >= 2) {
      const y = Math.cos(0.7 * Math.PI) * top - R * 0.16
      to.add(at(new THREE.OctahedronGeometry(R * 0.07), 0, y, S.at(y) * 1.02, 0, 0, 0, 1, 1.2, 0.5), c)
    }
  }
  if (!b.empty) g.add(b.mesh(rigM))
  for (const [c, x] of glows) g.add(x.mesh(glowMat(c), false))
  return g
}

/** 죽었을 때 재질을 반투명으로 (페이드) */
/** 무적 보호막(황금 구). 렌더러가 필요할 때 만들어 rig.root 에 붙인다 */
export function makeShield(radius: number): THREE.Mesh {
  const geo = new THREE.SphereGeometry(radius, 22, 16)
  const mat = new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.3, depthWrite: false })
  const m = new THREE.Mesh(geo, mat)
  m.renderOrder = 5
  return m
}

/**
 * 캐릭터 재질이 스텐실에 1 을 찍게 한다 (가려진 몸 윤곽이 제 몸 위에는 그려지지 않게).
 * 캐릭터는 다른 불투명한 것(보스 · 벽)보다 **나중에** 그린다(renderOrder 2) — 먼저 그리면 뒤에 올 보스에 덮일 자리에도 1 이 찍혀 윤곽이 막혔다
 */
function markStencil(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = (c as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined
    if (!m) return
    if (!(Array.isArray(m) ? m : [m]).some((mm) => mm.userData.xray)) c.renderOrder = Math.max(c.renderOrder, 2)
    for (const mm of Array.isArray(m) ? m : [m]) {
      if (mm.userData.xray) continue
      mm.stencilWrite = true
      mm.stencilRef = 1
      mm.stencilFunc = THREE.AlwaysStencilFunc
      mm.stencilZPass = THREE.ReplaceStencilOp
    }
  })
}

/**
 * 가려진 몸 윤곽을 켠다 (판 렌더러만 — 거대한 보스 · 벽 뒤의 캐릭터). 렌더러는 stencil: true 로 만들어야 한다.
 * 캐릭터끼리 · 제 몸끼리 가린 곳에는 스텐실이 막아 그리지 않는다
 */
export function enableXray(rig: CharacterRig): void {
  markStencil(rig.root)
  rig.xray.visible = true
}

export function setRigOpacity(rig: CharacterRig, opacity: number): void {
  rig.root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined
    if (!m) return
    const list = Array.isArray(m) ? m : [m]
    for (const mm of list) {
      if (mm.userData.xray) {
        ;(mm as THREE.ShaderMaterial).uniforms.opacity.value = XRAY_OPACITY * opacity
        continue
      }
      mm.transparent = opacity < 1 || (mm as THREE.MeshStandardMaterial).map !== undefined
      mm.opacity = opacity
    }
  })
}
