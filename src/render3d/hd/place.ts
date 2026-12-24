// HD 소품 놓기: 벽 칸 · 상자 칸 · 바닥 · 맵 밖에 모형(kit)을 좌표 해시로 놓는다. 자리와 크기 규칙은 예전 세계와 같다(판정은 칸 그대로).

import * as THREE from 'three'
import { hash } from './load'
import type { Flame } from './flame'
import { kitPart } from './kit'
import { KIT_SIZE } from './kitSizes'

export interface Lamp { x: number; y: number; z: number; color?: number }

export interface Pick {
  /** 모형 이름 */
  n: string
  /** 고를 무게 (벽 · 상자) · 칸마다 나올 확률 (소품) */
  p: number
  /** 크기 배율 [작게, 크게] */
  s?: [number, number]
  /** 바닥 쪽(트인 쪽)을 본다 — 울타리 · 무너진 담 · 묘비 (아니면 아무 방향) */
  face?: boolean
  /** 벽 곁에만 */
  wall?: boolean
  /** 땅에 묻는 깊이 (칸) */
  sink?: number
  /** 그림자를 안 드리운다 (작은 것) */
  flat?: boolean
  /** 불꽃 [높이, 크기, 색?] · 빛 [높이, 색] — 화로 · 촛대 · 수정 · 가로등 (크기 배율을 따라간다) */
  flame?: [number, number, number?]
  light?: [number, number]
}

export interface KitLook {
  /** 벽 칸마다 하나 (무게대로) · 거기에 더 얹는 것(확률) */
  wall: Pick[]
  over?: Pick[]
  crate: Pick[]
  prop: Pick[]
  /** 마을 안쪽 벽 덩어리(천막 · 집 자리)마다 하나 — 덩어리에 맞춰 크기를 잡는다 */
  block?: Pick[]
  /** 집 · 천막마다 앞 모서리에 하나 (가로등) */
  yard?: Pick
  /** 들판의 꽉 찬 3 × 2 덩어리마다 볼거리 하나 (긴 쪽을 맞춘다) */
  big?: Pick[]
  /** 맵 밖 둘레 (수) */
  out?: { n: number; list: Pick[] }
}

/** 구역 하나: 가까우면 near · 멀면 far */
export interface Lod { m: THREE.InstancedMesh; near: THREE.BufferGeometry; far: THREE.BufferGeometry; x: number; z: number; r: number }
const CHUNK = 12

export interface Block { x0: number; y0: number; x1: number; y1: number }

export interface Ground {
  w: number
  h: number
  vis: [number, number][]
  /** 바닥과 닿지 않은 벽 칸 (길 사이 덩어리 속) */
  deep: [number, number][]
  crates: [number, number][]
  floors: [number, number][]
  blocks: Block[]
  isFloor(tx: number, ty: number): boolean
  isWall(tx: number, ty: number): boolean
}

const choose = (list: Pick[], r: number): Pick => {
  let t = r * list.reduce((a, b) => a + b.p, 0)
  for (const k of list) if ((t -= k.p) <= 0) return k
  return list[list.length - 1]
}

/** 놓은 묶음들: cover = 부서질 수 있는 상자 칸 (coverParts 가 칸으로 붙잡는다) · rest = 나머지 */
export function placeKit(g: Ground, look: KitLook): { cover: THREE.InstancedMesh[]; rest: THREE.InstancedMesh[]; flames: Flame[]; lights: Lamp[]; lods: Lod[]; ready: Promise<unknown> } {
  const flames: Flame[] = []
  const lights: Lamp[] = []
  type Spot = { x: number; z: number; s: number; r: number; y: number; k: number; wide?: number }
  const bins = [new Map<string, { pick: Pick; at: Spot[] }>(), new Map<string, { pick: Pick; at: Spot[] }>()]
  const add = (bin: number, pick: Pick, x: number, z: number, salt: number, rot?: number, fit = 1, wide?: number): void => {
    const [a, b] = (pick.s ?? [0.9, 1.15]).map((v) => v * fit)
    const e = bins[bin].get(pick.n) ?? { pick, at: [] }
    e.at.push({ x, z, s: a + (b - a) * hash(Math.round(x * 97), Math.round(z * 89), salt), r: rot ?? hash(Math.round(x * 83), Math.round(z * 79), salt + 1) * 6.283, y: -(pick.sink ?? 0), k: 0.82 + 0.3 * hash(Math.round(x * 61), Math.round(z * 67), salt + 2), wide })
    bins[bin].set(pick.n, e)
    const s = e.at[e.at.length - 1].s
    if (pick.flame) flames.push({ x, y: pick.flame[0] * s, z, s: pick.flame[1] * s, phase: hash(Math.round(x * 53), Math.round(z * 59), 7) * 10, color: pick.flame[2] })
    if (pick.light) lights.push({ x, y: pick.light[0] * s, z, color: pick.light[1] })
  }
  /** 트인 쪽을 보는 각 (없으면 undefined) */
  const open = (tx: number, ty: number): number | undefined => {
    let [x, z] = [0, 0]
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (g.isFloor(tx + dx, ty + dy)) [x, z] = [x + dx, z + dy]
    return x || z ? Math.atan2(x, z) : undefined
  }
  for (const [tx, ty] of g.vis) {
    const jx = (hash(tx, ty, 5) - 0.5) * 0.25
    const jz = (hash(tx, ty, 6) - 0.5) * 0.25
    const w = look.wall.length ? choose(look.wall, hash(tx, ty, 501)) : null
    if (w) add(0, w, tx + 0.5 + (w.face ? 0 : jx), ty + 0.5 + (w.face ? 0 : jz), 510, w.face ? (open(tx, ty) ?? 0) : undefined)
    look.over?.forEach((o, i) => {
      if (hash(tx, ty, 520 + i) < o.p) add(0, o, tx + 0.5 - jx, ty + 0.5 - jz, 530 + i)
    })
  }
  g.blocks.forEach((b, i) => {
    const [w, d] = [b.x1 - b.x0 + 1, b.y1 - b.y0 + 1]
    if (look.big) {
      const p = look.big[i % look.big.length]
      const [pw, , pd] = KIT_SIZE[p.n] ?? [3, 1, 2]
      // 짧은 쪽을 맞추고, 긴 쪽이 모자라면 옆으로 조금 늘인다 (보이지 않는 벽이 남지 않게)
      const fit = Math.min(Math.max(w, d) / pw, Math.min(w, d) / pd) * 1.06
      add(0, p, b.x0 + w / 2, b.y0 + d / 2, 560, (w > d ? 0 : Math.PI / 2) + (hash(b.x0, b.y0, 561) < 0.5 ? 0 : Math.PI), fit, Math.min(1.3, Math.max(1, Math.max(w, d) / (pw * fit))))
    }
    if (!look.block?.length) return
    const n = Math.max(1, Math.round(Math.max(w, d) / Math.min(w, d)))
    for (let k = 0; k < n; k++) {
      const p = look.block[(i + k) % look.block.length]
      const [pw, , pd] = KIT_SIZE[p.n] ?? [1, 1, 1]
      const along = (k + 0.5) / n
      const [cx, cz] = w >= d ? [b.x0 + w * along, b.y0 + d / 2] : [b.x0 + w / 2, b.y0 + d * along]
      // 정면은 마을 한가운데 쪽
      const rot = Math.abs(g.w / 2 - cx) > Math.abs(g.h / 2 - cz) ? (cx < g.w / 2 ? Math.PI / 2 : -Math.PI / 2) : cz < g.h / 2 ? 0 : Math.PI
      add(0, p, cx, cz, 560, rot, (Math.min(w, d) / Math.max(pw, pd)) * (n > 1 ? 1 : 1.12))
      // 앞 두 모서리 중 마을 한가운데에 가까운 쪽
      const f = Math.min(w, d) * 0.62
      const e = f * 0.8 * (Math.cos(rot) * (g.w / 2 - cx) - Math.sin(rot) * (g.h / 2 - cz) < 0 ? -1 : 1)
      if (look.yard) add(0, look.yard, cx + Math.sin(rot) * f + Math.cos(rot) * e, cz + Math.cos(rot) * f - Math.sin(rot) * e, 565, rot)
    }
  })
  for (const [tx, ty] of g.crates) {
    const c = choose(look.crate, hash(tx, ty, 540))
    add(1, c, tx + 0.5, ty + 0.5, 541, c.face ? Math.floor(hash(tx, ty, 542) * 4) * (Math.PI / 2) : undefined)
  }
  for (const [tx, ty] of g.floors) {
    let r = hash(tx, ty, 550)
    const side = g.isWall(tx + 1, ty) || g.isWall(tx - 1, ty) || g.isWall(tx, ty + 1) || g.isWall(tx, ty - 1)
    for (const p of look.prop) {
      if (p.wall && !side) continue
      if ((r -= p.p) > 0) continue
      // 벽 곁: 등은 벽에서 떨어진 쪽에(집 처마 속에 박혀 지붕만 환했다) · 짐은 벽에 바싹
      const o = p.wall ? open(tx, ty) : undefined
      const k = p.light ? 0.25 : -0.2
      if (o !== undefined) add(0, p, tx + 0.5 + Math.sin(o) * k, ty + 0.5 + Math.cos(o) * k, 553)
      else add(0, p, tx + 0.2 + hash(tx, ty, 551) * 0.6, ty + 0.2 + hash(tx, ty, 552) * 0.6, 553, p.face ? (hash(tx, ty, 554) - 0.5) * 0.9 + Math.PI / 4 : undefined)
      break
    }
  }
  // 길 사이 덩어리 속: 숲 · 바위가 이어지게 큰 것을 드문드문 (가장자리 한 줄만 두르면 그 너머가 빈 땅이다)
  if (look.out) for (const [tx, ty] of g.deep) if (hash(tx, ty, 910) < 0.22) add(0, choose(look.out.list, hash(tx, ty, 911)), tx + 0.5, ty + 0.5, 903)
  if (look.out)
    for (let i = 0, n = 0; i < look.out.n * 4 && n < look.out.n; i++) {
      const x = -14 + hash(i, g.w, 900) * (g.w + 28)
      const z = -14 + hash(i, g.h, 901) * (g.h + 28)
      if (Math.max(-x, x - g.w, -z, z - g.h) < 0.6) continue
      n++
      add(0, choose(look.out.list, hash(i, 3, 902)), x, z, 903)
    }
  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const c = new THREE.Color()
  const wait: Promise<void>[] = []
  const lods: Lod[] = []
  // 구역(CHUNK 칸 네모)마다 나눠 화면 · 그림자 밖을 거르고, 먼 구역은 가벼운 판으로. (삼각형 수를 보고 나누는 chunkInstances 에 맡겼더니 — 받기 전엔 상자 12면이라
  // 처음 들어간 지역은 나뉘지 않고 맵 전체가 늘 그려졌다)
  const split = (at: Spot[]): Spot[][] => {
    if (at.length < 6) return [at]
    const by = new Map<number, Spot[]>()
    for (const a of at) {
      const k = Math.floor(a.z / CHUNK) * 1000 + Math.floor(a.x / CHUNK)
      const l = by.get(k)
      if (l) l.push(a)
      else by.set(k, [a])
    }
    return [...by.values()]
  }
  const build = (bin: number): THREE.InstancedMesh[] =>
    [...bins[bin]].flatMap(([n, { pick, at: all }]) => split(all).map((at) => {
      const part = kitPart(n)
      wait.push(part.ready)
      const m = new THREE.InstancedMesh(part.geo, part.mat, at.length)
      at.forEach((a, i) => {
        m.setMatrixAt(i, m4.compose(new THREE.Vector3(a.x, a.y, a.z), q.setFromAxisAngle(up, a.r), new THREE.Vector3(a.s * (a.wide ?? 1), a.s, a.s)))
        m.setColorAt(i, c.setScalar(a.k))
      })
      m.castShadow = !pick.flat
      m.receiveShadow = true
      m.computeBoundingSphere()
      lods.push({ m, near: part.geo, far: part.far, x: m.boundingSphere!.center.x, z: m.boundingSphere!.center.z, r: m.boundingSphere!.radius })
      return m
    }))
  const rest = build(0)
  const cover = build(1)
  return { cover, rest, flames, lights, lods, ready: Promise.all(wait) }
}
