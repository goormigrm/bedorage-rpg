// HD 바닥의 섞기 지도 (2026-12-23 그래픽 전환): 맵 칸 → 재질 넷(바탕 · 풀 · 길 · 벽 곁)의 비율과 그늘 · 물웅덩이.
// 그림 전용 — 판(sim)은 이 값을 모른다. 같은 맵이면 늘 같은 그림(좌표 해시).

import * as THREE from 'three'
import { TILE, TILE_FLOOR, TILE_WALL, type GameMap } from '../../core/map'
import { knownLayout } from '../../core/world'

/** 맵 밖으로 바닥을 더 까는 폭(칸) */
export const MARGIN = 26
/** 칸당 점 */
const PX = 4

const h2 = (x: number, y: number, s: number): number => {
  const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453
  return v - Math.floor(v)
}
const sm = (t: number): number => t * t * (3 - 2 * t)
/**
 * 값 잡음 세 겹을 한 줄씩: field(W, k, s, ox)(y)[x] = 점 (x, y) 를 k 배 한 자리의 값.
 * 격자점의 h2 는 한 번만 셈해 줄째 둔다 — 점마다 다시 셈하면(sin 48번) 느린 PC 에서 지도 하나에 0.5초라, 지역을 옮길 때 넷이 같이 멈췄다 (2026-12-24 계측)
 */
export function field(W: number, k: number, s: number, ox = 0): (y: number) => Float64Array {
  const out = new Float64Array(W)
  const octs = [[1, 0.5], [2.1, 0.3], [4.3, 0.2]].map(([m, amp], o) => {
    const ix = new Int32Array(W)
    const fx = new Float64Array(W)
    for (let x = 0; x < W; x++) {
      const v = ((x / PX) * k + ox) * m
      ix[x] = Math.floor(v)
      fx[x] = sm(v - ix[x])
    }
    const x0 = ix[0]
    ix.forEach((v, x) => (ix[x] = v - x0))
    const n = ix[W - 1] + 2
    const line = (iy: number): Float64Array => Float64Array.from({ length: n }, (_, i) => h2(x0 + i, iy, s + o))
    return { m, amp, ix, fx, line, iy: NaN, top: line(0), low: line(0) }
  })
  return (y) => {
    out.fill(0)
    for (const q of octs) {
      const v = (y / PX) * k * q.m
      const iy = Math.floor(v)
      if (iy !== q.iy) {
        q.top = iy === q.iy + 1 ? q.low : q.line(iy)
        q.low = q.line(iy + 1)
        q.iy = iy
      }
      const fy = sm(v - iy)
      const { ix, fx, top, low, amp } = q
      for (let x = 0; x < W; x++) {
        const i = ix[x]
        const f = fx[x]
        out[x] += ((top[i] * (1 - f) + top[i + 1] * f) * (1 - fy) + (low[i] * (1 - f) + low[i + 1] * f) * fy) * amp
      }
    }
    return out
  }
}
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const step = (a: number, b: number, v: number): number => sm(clamp01((v - a) / (b - a)))

/** 입구 · 출구 · 웨이포인트 · 우두머리 자리를 잇는 길 (칸 좌표 꺾은선들) */
function roads(map: GameMap): [number, number][][] {
  const l = knownLayout(map)
  if (!l) return []
  const from = l.exits[0] ?? l.spawn
  const to = [...l.exits.slice(1), ...(l.wp ? [l.wp] : []), l.special]
  const W = map.w
  const start = Math.floor(from.y / TILE) * W + Math.floor(from.x / TILE)
  // 벽에서 떨어질수록 싼 길 (길이 벽을 긁지 않게) — 작은 맵이라 단순한 다익스트라로 충분하다
  const cost = new Float32Array(W * map.h).fill(Infinity)
  for (let y = 1; y < map.h - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      if (map.tiles[y * W + x] !== 0) continue
      let near = 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (map.tiles[(y + dy) * W + x + dx] !== 0) near++
      cost[y * W + x] = 1 + near * 1.5 + h2(x, y, 5) * 0.8
    }
  const dist = new Float32Array(W * map.h).fill(Infinity)
  const prev = new Int32Array(W * map.h).fill(-1)
  const open = [start]
  dist[start] = 0
  while (open.length) {
    let bi = 0
    for (let i = 1; i < open.length; i++) if (dist[open[i]] < dist[open[bi]]) bi = i
    const t = open[bi]
    open[bi] = open[open.length - 1]
    open.pop()
    for (const [dx, dy, k] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.42], [-1, 1, 1.42], [1, -1, 1.42], [-1, -1, 1.42]]) {
      const n = t + dy * W + dx
      const d = dist[t] + cost[n] * k
      if (!(d < dist[n])) continue
      if (dist[n] === Infinity) open.push(n)
      dist[n] = d
      prev[n] = t
    }
  }
  return to.map((s) => {
    let t = Math.floor(s.y / TILE) * W + Math.floor(s.x / TILE)
    let pts: [number, number][] = []
    for (let g = 0; t >= 0 && g < 4000; g++, t = prev[t]) pts.push([(t % W) + 0.5, Math.floor(t / W) + 0.5])
    // 모서리를 둥글게 (차이킨 세 번)
    for (let r = 0; r < 3 && pts.length > 2; r++) {
      const q: [number, number][] = [pts[0]]
      for (let i = 0; i < pts.length - 1; i++) {
        const [a, b] = [pts[i], pts[i + 1]]
        q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75])
      }
      q.push(pts[pts.length - 1])
      pts = q
    }
    return pts
  })
}

export interface Splat {
  /** R 바탕 · G 풀 · B 길 · A 벽 곁 */
  mix: THREE.DataTexture
  /** R 그늘(벽 밑) · G 물웅덩이 · B 큰 얼룩 · A 밝기 (실내는 벽 너머가 어둠) */
  mask: THREE.DataTexture
  /** 덮는 칸 수 (맵 + 둘레) */
  w: number
  h: number
  /** 그 자리(칸)의 풀 세기 0 ~ 1 — 풀포기를 심을 때 */
  grass(x: number, z: number): number
  road(x: number, z: number): number
}

type SplatOpt = { grass: number; wet: number; road: number }
/** 미리 만들어 둔 것 (prepSplat) — 세계를 지을 때 한 번 꺼내 쓴다 */
const ready = new WeakMap<GameMap, { opt: SplatOpt; sp: Splat }>()

/** 섞기 지도를 몇 줄씩 나눠 미리 만든다 — 한 번에 하면 0.2초라, 다음 지역을 미리 짓는 동안 온라인 판이 멈칫했다 (2026-12-23 브라우저 넷 계측) */
export function* prepSplat(map: GameMap, opt: SplatOpt, indoor: boolean): Generator<void, void> {
  ready.set(map, { opt, sp: yield* splatGen(map, opt, indoor) })
}

export function makeSplat(map: GameMap, opt: SplatOpt, indoor: boolean): Splat {
  const pre = ready.get(map)
  ready.delete(map)
  // 그 사이 분위기를 바꿨으면(다른 opt) 새로 만든다
  if (pre?.opt === opt) return pre.sp
  const gen = splatGen(map, opt, indoor)
  for (;;) {
    const r = gen.next()
    if (r.done) return r.value
  }
}

function* splatGen(map: GameMap, opt: SplatOpt, indoor: boolean): Generator<void, Splat> {
  const w = map.w + MARGIN * 2
  const h = map.h + MARGIN * 2
  const W = w * PX
  const H = h * PX
  // 벽까지의 거리(점) — 두 번 훑는 근사
  const dw = new Float32Array(W * H).fill(1e6)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const tx = Math.floor(x / PX) - MARGIN
      const ty = Math.floor(y / PX) - MARGIN
      if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h || map.tiles[ty * map.w + tx] === TILE_WALL) dw[y * W + x] = 0
    }
  /** 벽 속에서 바닥까지의 거리 */
  const df = new Float32Array(W * H).fill(1e6)
  for (let i = 0; i < df.length; i++) if (dw[i] !== 0) df[i] = 0
  const dr = new Float32Array(W * H).fill(1e6)
  for (const r of roads(map))
    for (let i = 0; i < r.length - 1; i++) {
      const [a, b] = [r[i], r[i + 1]]
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * PX) + 1
      for (let k = 0; k <= n; k++) {
        const x = Math.round((a[0] + ((b[0] - a[0]) * k) / n + MARGIN) * PX)
        const y = Math.round((a[1] + ((b[1] - a[1]) * k) / n + MARGIN) * PX)
        if (x >= 0 && y >= 0 && x < W && y < H) dr[y * W + x] = 0
      }
    }
  yield
  for (const d of [dw, dr, df]) {
    // 이웃 넷(왼 · 위 셋, 되돌아올 때는 오른 · 아래 셋)에서 가장 가까운 것 (o = 훑는 방향)
    const near = (i: number, o: number): void => {
      let v = d[i]
      let q = d[i - o] + 1
      if (q < v) v = q
      q = d[i - W * o] + 1
      if (q < v) v = q
      q = d[i - W * o - 1] + 1.414
      if (q < v) v = q
      q = d[i - W * o + 1] + 1.414
      if (q < v) v = q
      d[i] = v
    }
    for (let y = 1; y < H; y++) for (let x = 1; x < W - 1; x++) near(y * W + x, 1)
    for (let y = H - 2; y >= 0; y--) for (let x = W - 2; x > 0; x--) near(y * W + x, -1)
    yield
  }
  const mix = new Uint8Array(W * H * 4)
  const mask = new Uint8Array(W * H * 4)
  const [grassN, edgeN, wetN, blotN] = [field(W, 0.16, 11), field(W, 0.6, 17), field(W, 0.33, 23, 40), field(W, 0.07, 31)]
  for (let y = 0; y < H; y++) {
    if (y % 4 === 3) yield
    const [g1, g2, g3, g4] = [grassN(y), edgeN(y), wetN(y), blotN(y)]
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      const n1 = g1[x]
      const n2 = g2[x]
      const wall = dw[i] / PX
      // 울타리 · 숲 너머는 다시 들판으로 — 전에는 맵 밖이 온통 '벽 곁' 재질 한 장이라 3인칭에서 맨바닥이 지평선까지 깔렸다
      const beyond = indoor ? 0 : step(1.2, 3.2, df[i] / PX + (n2 - 0.5) * 1.6)
      const road = opt.road * (1 - step(0.45, 1.35, dr[i] / PX + (n2 - 0.5) * 2.2))
      const side = (1 - step(0.2, 1.7, wall + (n2 - 0.5) * 1.4)) * (1 - road) * (1 - beyond)
      const grass = clamp01(step(0.36, 0.62, n1 + (n2 - 0.5) * 0.35) * opt.grass) * (1 - road) * (1 - side * 0.6)
      const base = Math.max(0, 1 - road - grass - side)
      const s = base + grass + road + side || 1
      mix[i * 4] = (base / s) * 255
      mix[i * 4 + 1] = (grass / s) * 255
      mix[i * 4 + 2] = (road / s) * 255
      mix[i * 4 + 3] = (side / s) * 255
      mask[i * 4] = (0.42 + 0.58 * Math.max(beyond, step(-0.1, 1.15, wall))) * 255
      mask[i * 4 + 1] = clamp01(step(0.6, 0.72, g3[x]) * opt.wet * step(0.5, 1.4, wall)) * 255
      mask[i * 4 + 2] = g4[x] * 255
      mask[i * 4 + 3] = indoor ? (1 - step(0.7, 2.4, df[i] / PX)) * 255 : 255
    }
  }
  const tex = (d: Uint8Array): THREE.DataTexture => {
    const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat)
    t.minFilter = t.magFilter = THREE.LinearFilter
    t.needsUpdate = true
    return t
  }
  const read = (c: number) => (x: number, z: number): number => {
    const px = Math.min(W - 1, Math.max(0, Math.floor((x + MARGIN) * PX)))
    const py = Math.min(H - 1, Math.max(0, Math.floor((z + MARGIN) * PX)))
    return mix[(py * W + px) * 4 + c] / 255
  }
  return { mix: tex(mix), mask: tex(mask), w, h, grass: read(1), road: read(2) }
}

/** 미니맵 · 전체 지도 바탕: 땅의 섞기 지도에 재질마다 평균색을 입혀 길과 풀밭이 그대로 보이게 (칸당 PX 점) */
export function drawMap(map: GameMap, sp: Splat, tint: readonly number[]): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = map.w * PX
  c.height = map.h * PX
  const g = c.getContext('2d')!
  const img = g.createImageData(c.width, c.height)
  const mix = sp.mix.image.data as Uint8Array
  // 어두운 지역 땅은 평균색이 거의 검정 — 지도에서는 가장 밝은 재질이 중간 밝기가 되게 끌어올린다
  const gain = Math.max(1, 150 / Math.max(...[0, 1, 2, 3].map((l) => tint[l * 3] * 0.3 + tint[l * 3 + 1] * 0.59 + tint[l * 3 + 2] * 0.11)))
  const at = (tx: number, ty: number): number => (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h ? TILE_WALL : map.tiles[ty * map.w + tx])
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++) {
      const tx = Math.floor(x / PX)
      const ty = Math.floor(y / PX)
      const t = at(tx, ty)
      const o = (y * c.width + x) * 4
      if (t === TILE_WALL) {
        // 벽: 바닥과 맞닿은 줄만 밝게 — 지도에서 길의 모양이 먼저 읽힌다
        const [u, v] = [x % PX, y % PX]
        const edge = (u === 0 && at(tx - 1, ty) !== TILE_WALL) || (u === PX - 1 && at(tx + 1, ty) !== TILE_WALL) || (v === 0 && at(tx, ty - 1) !== TILE_WALL) || (v === PX - 1 && at(tx, ty + 1) !== TILE_WALL)
        for (let k = 0; k < 3; k++) {
          const w = (map.theme.wall >> (16 - k * 8)) & 255
          img.data[o + k] = edge ? w * 0.5 + 118 : w * 0.45
        }
      } else {
        const i = ((y + MARGIN * PX) * sp.w * PX + x + MARGIN * PX) * 4
        for (let k = 0; k < 3; k++) {
          let v = 0
          for (let l = 0; l < 4; l++) v += tint[l * 3 + k] * gain * mix[i + l]
          img.data[o + k] = t === TILE_FLOOR ? v / 255 : (v / 255) * 0.35 + ((map.theme.crate >> (16 - k * 8)) & 255) * 0.5
        }
      }
      img.data[o + 3] = 255
    }
  g.putImageData(img, 0, 0)
  return c
}
