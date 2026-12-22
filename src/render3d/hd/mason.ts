// 돌 · 벽돌 벽 (실내 맵): 벽 칸을 상자 하나씩이 아니라 이어진 면으로 짓는다 — 사진에서 뜬 재질이 칸 경계 없이 흐르고,
// 바닥 쪽은 어둡게(가림), 윗면은 안쪽으로 갈수록 어둠에 잠긴다. 몇 칸마다 받침 · 머리돌이 있는 붙임 기둥이 선다.
// 판정(칸)은 그대로다. 재질 = public/hd/wall/<묶음>_{c,n}.webp (tools/art/packground.py)

import * as THREE from 'three'
import { hash } from '../brightFloor'

export interface MasonLook {
  set: string
  /** 윗면 재질 (없으면 같은 것) */
  cap?: string
  h: number
  /** 재질 한 장이 덮는 칸 수 */
  tile: number
  color?: number
  capColor?: number
  /** 붙임 기둥 사이 칸 수 (0 = 없음) */
  pier?: number
  rough?: number
}

const mats = new Map<string, { mat: THREE.MeshStandardMaterial; ready: Promise<unknown> }>()
function wallMat(set: string, color: number, rough: number): { mat: THREE.MeshStandardMaterial; ready: Promise<unknown> } {
  const key = `${set}:${color}:${rough}`
  const old = mats.get(key)
  if (old) return old
  const L = new THREE.TextureLoader()
  const wait: Promise<unknown>[] = []
  const tex = (k: 'c' | 'n'): THREE.Texture => {
    let done: () => void = () => {}
    wait.push(new Promise<void>((r) => (done = r)))
    const t = L.load(`${import.meta.env.BASE_URL}hd/wall/${set}_${k}.webp`, () => done(), undefined, () => done())
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.colorSpace = k === 'c' ? THREE.SRGBColorSpace : THREE.NoColorSpace
    t.anisotropy = 8
    return t
  }
  const mat = new THREE.MeshStandardMaterial({ color, map: tex('c'), normalMap: tex('n'), normalScale: new THREE.Vector2(1.3, 1.3), roughness: rough, metalness: 0, vertexColors: true })
  const e = { mat, ready: Promise.all(wait) }
  mats.set(key, e)
  return e
}

/** 구역마다 나눈 메시들 (화면 밖을 거르게 16칸씩) */
export function buildMason(g: { w: number; h: number; vis: [number, number][]; isWall(x: number, y: number): boolean }, look: MasonLook): { meshes: THREE.Mesh[]; ready: Promise<unknown>; dispose(): void } {
  const side = wallMat(look.set, look.color ?? 0xffffff, look.rough ?? 0.9)
  const cap = wallMat(look.cap ?? look.set, look.capColor ?? 0x9a9a9a, look.rough ?? 0.92)
  const H = look.h
  const CAP = 0.16
  const OUT = 0.06
  const vis = new Set(g.vis.map(([x, y]) => y * g.w + x))
  // 벽이 이어진 안쪽(그리지 않는 칸)도 벽으로 친다 — 그 사이에는 면이 없다
  const solid = (x: number, y: number) => g.isWall(x, y)
  type Buf = { p: number[]; n: number[]; u: number[]; c: number[]; i: number[] }
  const zone = new Map<string, Buf>()
  const buf = (part: string, x: number, y: number): Buf => {
    const k = `${part}:${x >> 4}:${y >> 4}`
    let b = zone.get(k)
    if (!b) zone.set(k, (b = { p: [], n: [], u: [], c: [], i: [] }))
    return b
  }
  /** 네 점(왼아래 · 오른아래 · 오른위 · 왼위) — uv 는 칸 좌표에서 */
  const quad = (b: Buf, q: number[][], n: [number, number, number], uv: number[][], sh: [number, number, number, number]): void => {
    const s = b.p.length / 3
    q.forEach((v, k) => {
      b.p.push(v[0], v[1], v[2])
      b.n.push(...n)
      b.u.push(uv[k][0] / look.tile, uv[k][1] / look.tile)
      b.c.push(sh[k], sh[k], sh[k])
    })
    b.i.push(s, s + 1, s + 2, s, s + 2, s + 3)
  }
  /** 옆면 하나: 바깥 방향 (dx, dz) · 왼끝 → 오른끝 (바깥에서 볼 때) */
  const face = (b: Buf, ax: number, az: number, bx: number, bz: number, y0: number, y1: number, n: [number, number, number], s0: number, s1: number): void => {
    const ua = n[0] ? az : ax
    const ub = n[0] ? bz : bx
    const o = n[0] ? 3.7 : 0
    quad(b, [[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], n, [[ua + o, y0], [ub + o, y0], [ub + o, y1], [ua + o, y1]], [s0, s0, s1, s1])
  }
  /** 상자 (윗면 · 옆면 넷) */
  const box = (b: Buf, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, s0: number, s1: number, top: number): void => {
    face(b, x0, z1, x1, z1, y0, y1, [0, 0, 1], s0, s1)
    face(b, x1, z0, x0, z0, y0, y1, [0, 0, -1], s0, s1)
    face(b, x1, z1, x1, z0, y0, y1, [1, 0, 0], s0, s1)
    face(b, x0, z0, x0, z1, y0, y1, [-1, 0, 0], s0, s1)
    quad(b, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], [[x0, z1], [x1, z1], [x1, z0], [x0, z0]], [top, top, top, top])
  }
  for (const [x, y] of g.vis) {
    const sb = buf('s', x, y)
    const cb = buf('c', x, y)
    const D: [number, number][] = [[0, 1], [0, -1], [1, 0], [-1, 0]]
    const open = D.map(([dx, dy]) => !solid(x + dx, y + dy))
    // 옆면: 아래 0.35 칸은 어둡게 (바닥과 닿는 그늘) · 위로 밝아진다
    const E: [number, number, number, number, [number, number, number]][] = [
      [x, y + 1, x + 1, y + 1, [0, 0, 1]],
      [x + 1, y, x, y, [0, 0, -1]],
      [x + 1, y + 1, x + 1, y, [1, 0, 0]],
      [x, y, x, y + 1, [-1, 0, 0]],
    ]
    E.forEach(([ax, az, bx, bz, n], k) => {
      if (!open[k]) return
      face(sb, ax, az, bx, bz, 0, 0.4, n, 0.42, 0.86)
      face(sb, ax, az, bx, bz, 0.4, H, n, 0.86, 1)
      // 붙임 기둥: 벽 줄을 따라 pier 칸마다
      const along = n[0] ? y : x
      if (look.pier && along % look.pier === (n[0] ? 1 : 2) % look.pier) {
        const mx = (ax + bx) / 2 + n[0] * 0.09
        const mz = (az + bz) / 2 + n[2] * 0.09
        const [hw, hd] = n[0] ? [0.13, 0.24] : [0.24, 0.13]
        box(cb, mx - hw, mz - hd, mx + hw, mz + hd, 0.22, H - 0.12, 0.8, 1.1, 1)
        box(cb, mx - hw - 0.06, mz - hd - 0.06, mx + hw + 0.06, mz + hd + 0.06, 0, 0.22, 0.5, 0.95, 1.05)
        box(cb, mx - hw - 0.05, mz - hd - 0.05, mx + hw + 0.05, mz + hd + 0.05, H - 0.12, H + CAP * 0.9, 1, 1.15, 1.1)
      }
    })
    // 윗돌: 트인 쪽으로 조금 내민다
    const x0 = x - (open[3] ? OUT : 0)
    const x1 = x + 1 + (open[2] ? OUT : 0)
    const z0 = y - (open[1] ? OUT : 0)
    const z1 = y + 1 + (open[0] ? OUT : 0)
    const top = H + CAP + (hash(x, y, 71) - 0.5) * 0.05
    if (open[0]) face(cb, x0, z1, x1, z1, H, top, [0, 0, 1], 0.8, 1.15)
    if (open[1]) face(cb, x1, z0, x0, z0, H, top, [0, 0, -1], 0.8, 1.15)
    if (open[2]) face(cb, x1, z1, x1, z0, H, top, [1, 0, 0], 0.8, 1.15)
    if (open[3]) face(cb, x0, z0, x0, z1, H, top, [-1, 0, 0], 0.8, 1.15)
    // 윗면 밝기: 모서리마다 — 그 모서리에 닿은 네 칸이 모두 그려지는 벽이면 밝고, 안 그리는 칸이 있으면 어둠
    const lit = (cx: number, cy: number): number => {
      let dark = false
      let edge = false
      for (const [dx, dy] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
        const [qx, qy] = [cx + dx, cy + dy]
        if (!solid(qx, qy)) edge = true
        else if (!vis.has(qy * g.w + qx)) dark = true
      }
      return edge ? 1 : dark ? 0.06 : 0.55
    }
    quad(cb, [[x0, top, z1], [x1, top, z1], [x1, top, z0], [x0, top, z0]], [0, 1, 0], [[x0, z1], [x1, z1], [x1, z0], [x0, z0]], [lit(x, y + 1), lit(x + 1, y + 1), lit(x + 1, y), lit(x, y)])
  }
  const meshes = [...zone].map(([k, b]) => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3))
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3))
    geo.setIndex(b.i)
    const m = new THREE.Mesh(geo, k[0] === 's' ? side.mat : cap.mat)
    m.castShadow = m.receiveShadow = true
    return m
  })
  return { meshes, ready: Promise.all([side.ready, cap.ready]), dispose: () => meshes.forEach((m) => m.geometry.dispose()) }
}
