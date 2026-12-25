// 손에 든 무기 (2026-12-23 그래픽 전환 — 정점 색으로 짠 판 · 원통을 만든 모형으로 바꿨다): public/hd/kit/w_*.glb (tools/art/kit.json).
// 모형은 앞 = +z · 길이 1. 무기마다 손 자리(원점)에서 뒤끝 · 앞끝이 어디인지만 적으면 총열(또는 자루) 높이는 모형에서 재어 맞춘다.
// 등급(마법 ~ 신화)은 가장자리에 도는 등급 색 빛 — 전설부터는 숨 쉬듯 일렁인다.
// 로컬: 손 자리 원점 · 앞 = +z · 위 = +y. 길이는 총 길이 L 의 백분율(z) · 굵기는 0.01 × s(y) 로 적는다.

import * as THREE from 'three'
import type { WeaponDef } from '../core/weapons'
import { kitPart } from './hd/kit'
import { bodyMat, tickAura, weaponAura } from './toon'

/** 등급 색 (items.ts RARITY_COLORS 와 같다 — 일반은 장식 없음) */
const RARITY_HEX = [0x000000, 0x6c9cff, 0xffd84a, 0xff8a2a, 0xe060ff]

interface Look {
  kit: string
  /** 뒤끝 · 앞끝 (z%) */
  z: [number, number]
  /** 총열 높이 (굵기 단위). 근접 = 자루 높이 */
  y: number
  /** 때리는 자리 (z%) — 근접 무기의 휘두름 자국. 없으면 앞끝(총구) */
  hit?: number
  /** 옆으로 눕히는 각 (판 · 악기의 앞면이 위를 보게) */
  roll?: number
  /** 오른손 자리 [z%, 높이] — 손잡이 */
  grip: [number, number]
  /** 왼손 자리 [z%, 높이] — 총열 덮개 · 긴 자루. 없으면 한 손 무기 */
  fore?: [number, number]
}
const FLAT = Math.PI / 2
const LOOK: Record<WeaponDef['id'], Look> = {
  rifle: { kit: 'w_rifle', z: [-43, 99], y: 1.2, grip: [1, -6], fore: [42, -1.5] },
  crossbow: { kit: 'w_crossbow', z: [-39, 99], y: 1, grip: [-4, -1.5], fore: [36, -3.5] },
  smg: { kit: 'w_smg', z: [-38, 88], y: 1, grip: [7, -6], fore: [52, -1] },
  flamer: { kit: 'w_flamer', z: [-22, 88], y: 0, grip: [-9, -8], fore: [33, -4] },
  shotgun: { kit: 'w_shotgun', z: [-46, 94], y: 2, grip: [-4, -2], fore: [42, -1.5] },
  doublebarrel: { kit: 'w_doublebarrel', z: [-46, 96], y: 1.4, grip: [-7, -1.5], fore: [36, -2.5] },
  sniper: { kit: 'w_sniper', z: [-48, 107], y: 1, grip: [-5, -3], fore: [40, -2.5] },
  railgun: { kit: 'w_railgun', z: [-39, 97], y: 1, grip: [-16, -3.5], fore: [44, -3] },
  mg: { kit: 'w_mg', z: [-40, 98], y: 1, grip: [-7, -5], fore: [50, -2.5] },
  launcher: { kit: 'w_launcher', z: [-36, 87], y: 1, grip: [1, -9], fore: [50, -2.5] },
  // 물러난 계열 (옛 세이브의 아이템)
  pistol: { kit: 'w_smg', z: [-20, 66], y: 2.6, grip: [11, -3], fore: [42, 1] },
  revolver: { kit: 'w_smg', z: [-20, 74], y: 2, grip: [14, -3], fore: [46, 0.5] },
  pan: { kit: 'w_pan', z: [-6, 116], y: 1.2, hit: 70, roll: FLAT, grip: [14, 1] },
  wok: { kit: 'w_wok', z: [-6, 152], y: 1.2, hit: 100, roll: FLAT, grip: [12, 1], fore: [32, 1] },
  violin: { kit: 'w_violin', z: [-28, 180], y: 1, hit: 115, roll: FLAT, grip: [-6, 0], fore: [13, 0] },
  cello: { kit: 'w_violin', z: [-38, 245], y: 1, hit: 155, roll: FLAT, grip: [-8, 0], fore: [17, 0] },
  rapier: { kit: 'w_rapier', z: [-22, 224], y: 1, grip: [-6, 0] },
  katana: { kit: 'w_katana', z: [-24, 248], y: 1, grip: [-10, 0], fore: [16, 0] },
}
/** 고기 악기의 고기 (items.ts MEATS 순서): 소고기 · 닭고기 · 오리고기 */
const MEAT = ['w_violin', 'w_violin_c', 'w_violin_d']

/** 모형에서 잰 것 (길이 1 기준): 가로 가운데 · 총열(앞끝) 또는 자루(뒤끝)의 높이 */
const fits = new Map<string, [number, number]>()
function fit(kit: string, geo: THREE.BufferGeometry, roll: number, melee: boolean): [number, number] {
  let r = fits.get(kit)
  if (r) return r
  const p = geo.getAttribute('position')
  const c = Math.cos(roll)
  const s = Math.sin(roll)
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) * c - p.getY(i) * s
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    if (melee ? p.getZ(i) > -0.42 : p.getZ(i) < 0.46) continue
    const y = p.getX(i) * s + p.getY(i) * c
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  r = [(x0 + x1) / 2, (y0 + y1) / 2]
  fits.set(kit, r)
  return r
}

/** 무기 재질: 모형의 그림을 같이 쓰되 무기마다 따로(쓰러진 사람의 무기만 흐려지게 — setRigOpacity) */
function weaponMat(kit: string, rarity: number): THREE.MeshStandardMaterial {
  const m = kitPart(kit).mat
  const mat = bodyMat({ map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap, metalnessMap: m.metalnessMap, aoMap: m.aoMap, roughness: 1, metalness: 1 }, { rim: 0.5 })
  weaponAura(mat, RARITY_HEX[rarity] ?? 0, rarity)
  return mat
}

/** 떨어진 방어구 · 장신구 (kit d_it_*) */
export function itemMesh(kit: string, rarity: number): THREE.Mesh {
  const m = new THREE.Mesh(kitPart(kit).geo, weaponMat(kit, rarity))
  m.castShadow = true
  m.onBeforeRender = tickAura
  return m
}

export interface Gun {
  group: THREE.Group
  /** 총구 (근접 = 때리는 자리) */
  tip: THREE.Object3D
  /** 오른손 · 왼손 자리와 개머리판 끝(z) — 무기 좌표 */
  grip: THREE.Vector3
  fore?: THREE.Vector3
  back: number
}

/** rarity = 낀 무기 아이템의 등급(없으면 0 — 장식 없음). 도형 · 그림은 같이 쓴다(userData.sharedGeo — 지우지 않는다) · 재질만 무기마다 */
export function buildGun(w: WeaponDef, R: number, meat = 0, rarity = 0): Gun {
  const s = Math.max(0.8, R / 0.42)
  const L = (0.26 + w.length / 120) * s
  const u = 0.01 * s
  const look = LOOK[w.id]
  const kit = w.family === 'violin' ? (MEAT[meat] ?? MEAT[0]) : look.kit
  const part = kitPart(kit)
  const len = ((look.z[1] - look.z[0]) / 100) * L
  const mesh = new THREE.Mesh(part.geo, weaponMat(kit, rarity))
  mesh.castShadow = true
  mesh.userData.sharedGeo = true
  mesh.scale.setScalar(len)
  mesh.rotation.z = look.roll ?? 0
  const place = (): void => {
    const [x, y] = fit(kit, part.geo, look.roll ?? 0, !!w.melee)
    mesh.position.set(-x * len, look.y * u - y * len, (look.z[0] / 100) * L + len / 2)
  }
  if (fits.has(kit)) place()
  else void part.ready.then(place)
  mesh.onBeforeRender = tickAura
  const group = new THREE.Group()
  const tip = new THREE.Object3D()
  tip.position.set(0, look.y * u, ((look.hit ?? look.z[1]) / 100) * L + 0.02)
  group.add(mesh, tip)
  const hand = ([z, y]: [number, number]): THREE.Vector3 => new THREE.Vector3(0, y * u, (z / 100) * L)
  return { group, tip, grip: hand(look.grip), fore: look.fore && hand(look.fore), back: (look.z[0] / 100) * L }
}
