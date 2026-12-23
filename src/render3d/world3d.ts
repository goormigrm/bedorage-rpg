// 맵 → 3D 월드 (바닥, 벽, 장애물, 소품, 횃불, 조명). 단위 1 = 타일 한 칸. sim 좌표 (px) → 월드: x/32, y/32 → (x, 0, z)
//
// 무엇이 어디에 놓이는지는 맵과 분위기마다의 모습표(hd/look.ts · hd/lookBright.ts)가 정하고, 여기서는 그 표대로 땅 · 풀 · 벽 · 모형 · 불 · 빛을 세운다.
// 전부 타일 좌표 해시로 정하므로 같은 맵이면 모든 브라우저에서 같은 모습이다(화면만의 일 — sim 과 무관).

import { isBright } from '../game/skin'
import { hdLook } from './hd/look'
import { drawMap, makeSplat, prepSplat } from './hd/splat'
import { GROUND_TINT } from './hd/groundTint'
import { buildGround } from './hd/ground'
import { buildGrass } from './hd/grass'
import { Flame, buildFlames } from './hd/flame'
import { hash } from './hd/load'
import { buildMason } from './hd/mason'
import { detail, setLod } from './hd/lod'
import { kitPart } from './hd/kit'
import { Block, Lamp, placeKit } from './hd/place'
import { kitMesh, loadProps } from './hd/props'
import * as THREE from 'three'
import { GameMap, TILE, TILE_CRATE, TILE_FLOOR, TILE_SANDBAG, TILE_WALL } from '../core/map'
import { MAPS } from '../core/maps'

export const U = 1 / TILE

export interface World3D {
  group: THREE.Group
  sun: THREE.DirectionalLight
  /** 재질 · 모형을 다 받았나 */
  ready: Promise<unknown>
  /** 지도 바탕 그림 */
  mapCanvas(): HTMLCanvasElement
  /** 부서진 모래주머니 · 던전 구조물을 화면에서 지운다 */
  breakSandbag(tx: number, ty: number): void
  /** 남은 내구도 비율(0~1)에 따라 색을 어둡게 — 곧 터진다는 신호 (던전 구조물도) */
  setSandbagHealth(tx: number, ty: number, k: number): void
  /** 매 프레임: 횃불·모닥불 깜빡임, 가까운 횃불에 빛 옮기기 (x, z = 카메라가 보는 곳) */
  update(t: number, x: number, z: number): void
  dispose(): void
}

/** 벽 횃불: 벽 칸마다 걸 확률 */
const TORCH = 0.1
const DIRS: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]]

const splatArgs = (map: GameMap): Parameters<typeof makeSplat> => {
  const hd = hdLook(map.id, isBright())
  return [map, hd.splat, !isBright() && !!(hd.mason || hd.indoor)]
}

/** 세계를 한 걸음씩 짓는다: 가장 무거운 바닥 섞기 지도를 몇 줄씩, 그다음 나머지 */
/** 세계 짓기에서 가장 무거운 바닥 섞기 지도만 미리 나눠서 — 뒤이은 buildWorld(map) 가 그것을 쓴다 */
export const prepWorld = (map: GameMap): Generator<void, void> => prepSplat(...splatArgs(map)) as Generator<void, void>

export function* buildWorldSteps(map: GameMap): Generator<void, World3D> {
  yield* prepSplat(...splatArgs(map))
  yield
  return buildWorld(map)
}

export function buildWorld(map: GameMap): World3D {
  const t = map.theme
  const bright = isBright()
  const hd = hdLook(map.id, bright)
  const group = new THREE.Group()
  /** 풀 흔들림 · 불꽃 시간 (update 가 넣는다) */
  const swayT = { value: 0 }
  const disposables: { dispose(): void }[] = []
  const isFloor = (tx: number, ty: number) => tx >= 0 && ty >= 0 && tx < map.w && ty < map.h && map.tiles[ty * map.w + tx] === TILE_FLOOR
  const isWall = (tx: number, ty: number) => tx < 0 || ty < 0 || tx >= map.w || ty >= map.h || map.tiles[ty * map.w + tx] === TILE_WALL
  const tilesOf = (tile: number): [number, number][] => {
    const out: [number, number][] = []
    for (let ty = 0; ty < map.h; ty++) for (let tx = 0; tx < map.w; tx++) if (map.tiles[ty * map.w + tx] === tile) out.push([tx, ty])
    return out
  }

  // ---- 바닥 · 풀 ----
  const sp = makeSplat(...splatArgs(map))
  const ground = buildGround(map, sp, hd.ground, swayT)
  ground.mesh.userData.noVisFog = true
  group.add(ground.mesh)
  disposables.push(ground)
  const wait: Promise<unknown>[] = [ground.ready, loadProps(bright)]
  const made: THREE.InstancedMesh[] = []
  if (hd.grass) {
    const g = buildGrass(map, sp, hd.grass, swayT)
    for (const m of g.meshes) group.add(m)
    made.push(...g.meshes)
    disposables.push(g)
  }
  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const one = new THREE.Vector3(1, 1, 1)
  const at = (x: number, y: number, z: number, rot: number) => m4.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, rot), one)

  // ---- 벽 · 상자 · 소품 · 맵 밖 ----
  // 안쪽(바닥과 닿은) 벽만 그린다 — 맵 밖 테두리 덩어리는 어둠에 묻힌다
  const touching = (tx: number, ty: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (isFloor(tx + dx, ty + dy) || map.tiles[(ty + dy) * map.w + tx + dx] === TILE_CRATE) return true
    return false
  }
  const vis = tilesOf(TILE_WALL).filter(([tx, ty]) => touching(tx, ty))
  const fire = MAPS[map.id]?.fire
  const isFire = (tx: number, ty: number) => !!fire && tx >= fire[0] && tx < fire[0] + 2 && ty >= fire[1] && ty < fire[1] + 2
  // 한 덩어리를 큰 모형 하나로: 마을은 안쪽 덩어리마다 집 · 천막 (block), 들판은 꽉 찬 3 × 2 덩어리마다 볼거리 (big)
  const inBlock = new Set<number>()
  const blocks: Block[] = []
  for (const b of wallBlocks(map)) {
    if (!(hd.kit.block ? Math.min(b.x0, b.y0, map.w - 1 - b.x1, map.h - 1 - b.y1) > 3 : hd.kit.big && b.solid && b.n === 6 && Math.min(b.x1 - b.x0, b.y1 - b.y0) === 1)) continue
    blocks.push(b)
    for (const i of b.tiles) inBlock.add(i)
  }
  const kit = placeKit(
    { w: map.w, h: map.h, vis: vis.filter(([tx, ty]) => !inBlock.has(ty * map.w + tx)), crates: tilesOf(TILE_CRATE).filter(([tx, ty]) => !isFire(tx, ty)), floors: tilesOf(TILE_FLOOR), blocks, isFloor, isWall },
    hd.kit,
  )
  for (const m of [...kit.rest, ...kit.cover]) group.add(m)
  wait.push(kit.ready)
  const mason = hd.mason && buildMason({ w: map.w, h: map.h, vis, isWall }, hd.mason)
  if (mason) {
    for (const m of mason.meshes) group.add(m)
    disposables.push(mason)
    wait.push(mason.ready)
  }
  const cover = coverParts(kit.cover, map.w)

  // ---- 불: 벽 횃불 · 모닥불 (화로 · 촛대 · 수정은 모형이 들고 있다) ----
  const flames: Flame[] = kit.flames
  const torchSpots: Lamp[] = kit.lights
  if (mason && !bright) {
    const hung: [number, number, number][] = []
    let last: [number, number][] = []
    for (const [tx, ty] of vis) {
      if (hash(tx, ty, 40) > TORCH || hung.length >= 400) continue
      // 바닥 쪽 면에 건다 (한 면만)
      const d = DIRS.find(([dx, dy]) => isFloor(tx + dx, ty + dy))
      if (!d || last.some(([lx, ly]) => Math.abs(lx - tx) + Math.abs(ly - ty) < 6)) continue
      last = [...last.slice(-29), [tx, ty]]
      const x = tx + 0.5 + d[0] * 0.58
      const z = ty + 0.5 + d[1] * 0.58
      hung.push([x, z, Math.atan2(d[0], d[1])])
      torchSpots.push({ x, y: 1.55, z })
      flames.push({ x, y: 1.46, z, s: 0.5, phase: hash(tx, ty, 41) * 10 })
    }
    if (hung.length) {
      const geo = new THREE.CylinderGeometry(0.04, 0.06, 0.45, 5).rotateX(0.5)
      const bracket = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0x3a2a1e }), hung.length)
      hung.forEach(([x, z, r], i) => bracket.setMatrixAt(i, at(x, 1.25, z, r)))
      bracket.castShadow = true
      group.add(bracket)
      disposables.push(geo)
    }
  }

  if (fire) {
    // 모닥불: 돌 둘레 + 장작 + 큰 불꽃 + 빛
    const fx = fire[0] + 1
    const fz = fire[1] + 1
    const pit = kitMesh(bright ? 'b_fire' : 'd_fire')
    pit.position.set(fx, 0, fz)
    group.add(pit)
    for (let k = 0; k < 5; k++) flames.push({ x: fx + Math.cos(k * 1.3) * 0.18, y: 0.1 + (k % 2) * 0.12, z: fz + Math.sin(k * 1.3) * 0.18, s: 1.15 - k * 0.12, phase: k * 1.7 })
    torchSpots.push({ x: fx, y: 1.2, z: fz })
  }
  const fires = buildFlames(flames, swayT)
  if (fires) {
    group.add(fires)
    disposables.push(fires.geometry, fires.material as THREE.Material)
  }
  // 진짜 빛은 가까운 여섯에만 (빛 수가 셰이더 비용이다)
  const lights = Array.from({ length: Math.min(6, torchSpots.length) }, () => {
    const l = new THREE.PointLight(0xff9a4a, 0, 9, 1.6)
    // at = 비추는 횃불 번호(-1 아직) · t0 = 옮긴 때 (그때부터 0.3초에 걸쳐 밝힌다)
    l.userData.at = -1
    l.userData.t0 = -9
    group.add(l)
    return l
  })
  const fireLight = fire ? torchSpots[torchSpots.length - 1] : null

  // ---- 모래주머니 (투기장에만 · 허리 높이 엄폐물) ----
  const bagIndex = new Map<number, number>()
  for (let i = 0; i < map.tiles.length; i++) if (map.tiles[i] === TILE_SANDBAG) bagIndex.set(i, bagIndex.size)
  const bagKit = bagIndex.size ? kitPart('d_sandbag') : null
  const bags = bagKit && new THREE.InstancedMesh(bagKit.geo, bagKit.mat, bagIndex.size)
  if (bagKit && bags) {
    const white = new THREE.Color(1, 1, 1)
    for (const [i, id] of bagIndex) {
      bags.setMatrixAt(id, at((i % map.w) + 0.5, 0, Math.floor(i / map.w) + 0.5, sandbagRot(map, i % map.w, Math.floor(i / map.w))))
      bags.setColorAt(id, white)
    }
    bags.castShadow = true
    bags.receiveShadow = true
    group.add(bags)
    wait.push(bagKit.ready)
  }
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0)
  const col = new THREE.Color()

  // ---- 조명 ----
  // ☀ 아래쪽 빛(땅에서 튄 빛)을 밝게 — 벽 옆면 · 그늘이 탁하지 않게
  const hemi = new THREE.HemisphereLight(t.ambientColor, darken(t.floor, bright ? 0.7 : 0.5), t.dark.hemi)
  const sun = makeSun(hd.sun.color, hd.sun.k)
  disposables.push(sun) // 그림자 그림(2048 · 16MB)
  group.add(hemi, sun, sun.target)
  chunkInstances(made)

  /** 화질이 내려가면 숨기는 풀 (세 가지 포기 가운데 둘 · 가벼운 단계는 모두) */
  const thin = group.children.filter((o) => o.userData.thin !== undefined)
  let lastPick = -1
  return {
    group,
    sun,
    ready: Promise.all(wait),
    mapCanvas: () => drawMap(map, sp, GROUND_TINT[hd.ground.set]),
    breakSandbag(tx: number, ty: number) {
      cover.hide(ty * map.w + tx)
      const id = bagIndex.get(ty * map.w + tx)
      if (id === undefined || !bags) return
      bags.setMatrixAt(id, hidden)
      bags.instanceMatrix.needsUpdate = true
      bagIndex.delete(ty * map.w + tx)
    },
    setSandbagHealth(tx: number, ty: number, k: number) {
      cover.tint(ty * map.w + tx, k)
      const id = bagIndex.get(ty * map.w + tx)
      if (id === undefined || !bags) return
      bags.setColorAt(id, col.setScalar(0.6 + 0.4 * Math.max(0, Math.min(1, k))))
      if (bags.instanceColor) bags.instanceColor.needsUpdate = true
    },
    update(time: number, x: number, z: number) {
      swayT.value = time
      // 0.25초마다 가까운 횃불을 고른다. 이미 비추는 횃불의 빛은 그대로 두고, 새로 든 횃불에만 빈 빛을 옮겨 0.3초에 걸쳐 밝힌다 —
      // 전에는 가까운 순서대로 빛을 통째로 다시 놓아 걸을 때마다 빛 웅덩이가 툭툭 켜지고 꺼졌다(3인칭에서 잘 보였다 · 2026-10-25 검토)
      const pick = Math.floor(time * 4)
      if (pick !== lastPick) {
        for (const l of kit.lods) {
          const far = Math.hypot(l.x - x, l.z - z) - l.r > (detail.rich ? 7 : detail.lite ? -99 : -4)
          l.m.geometry = far ? l.far : l.near
          if (far) setLod(l.far, true)
        }
        for (const o of thin) o.visible = detail.rich || (!detail.lite && o.userData.thin === 0)
      }
      if (pick !== lastPick && lights.length) {
        const want = new Set(
          torchSpots
            .map((s, i) => ({ i, d: (s.x - x) ** 2 + (s.z - z) ** 2 }))
            .sort((a, b) => a.d - b.d)
            .slice(0, lights.length)
            .map((n) => n.i),
        )
        const free: THREE.PointLight[] = []
        for (const l of lights) {
          if (want.has(l.userData.at)) want.delete(l.userData.at)
          else free.push(l)
        }
        for (const i of want) {
          const l = free.shift()
          if (!l) break
          const s = torchSpots[i]
          l.position.set(s.x, s.y, s.z)
          l.color.setHex(s.color ?? 0xff9a4a)
          l.userData.at = i
          l.userData.t0 = time
          l.userData.fire = s === fireLight
        }
      }
      lastPick = pick
      for (let k = 0; k < lights.length; k++) {
        const big = lights[k].userData.fire
        const fade = Math.min(1, Math.max(0, (time - lights[k].userData.t0) / 0.3))
        // 모닥불은 마을 한가운데를 넓게 밝힌다 (2026-09-19 — 마을이 어둡다는 점검) · 한낮(☀)에는 곁만 — 풀밭이 누렇게 물들었다
        lights[k].intensity = (big ? 32 : 7) * (bright ? 0.25 : 1) * fade * (1 + Math.sin(time * 13 + k * 2.1) * 0.08 + Math.sin(time * 7.7 + k) * 0.06)
        lights[k].distance = big ? 20 : 9
      }
    },
    dispose() {
      for (const d of disposables) d.dispose()
      // 묶음의 자리 버퍼는 묶음이 쥔다 — 지역을 옮길 때마다 쌓였다
      group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose())
    },
  }
}

/** 안쪽 벽 덩어리들 (테두리에 붙은 것은 뺀다): 둘러싼 네모 · 칸들 · 네모가 꽉 찼나 */
function wallBlocks(map: GameMap): (Block & { n: number; tiles: number[]; solid: boolean })[] {
  const out: (Block & { n: number; tiles: number[]; solid: boolean })[] = []
  const seen = new Uint8Array(map.w * map.h)
  for (let i = 0; i < map.tiles.length; i++) {
    if (seen[i] || map.tiles[i] !== TILE_WALL) continue
    const b = { x0: map.w, y0: map.h, x1: 0, y1: 0 }
    const tiles: number[] = []
    const stack = [i]
    seen[i] = 1
    while (stack.length) {
      const j = stack.pop()!
      tiles.push(j)
      const x = j % map.w
      const y = Math.floor(j / map.w)
      b.x0 = Math.min(b.x0, x)
      b.y0 = Math.min(b.y0, y)
      b.x1 = Math.max(b.x1, x)
      b.y1 = Math.max(b.y1, y)
      for (const [dx, dy] of DIRS) {
        const k = (y + dy) * map.w + x + dx
        if (x + dx < 0 || y + dy < 0 || x + dx >= map.w || y + dy >= map.h || seen[k] || map.tiles[k] !== TILE_WALL) continue
        seen[k] = 1
        stack.push(k)
      }
    }
    if (b.x0 <= 1 || b.y0 <= 1 || b.x1 >= map.w - 2 || b.y1 >= map.h - 2) continue
    out.push({ ...b, tiles, n: tiles.length, solid: tiles.length === (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1) })
  }
  return out
}

function makeSun(color: number, intensity: number): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(color, intensity)
  sun.position.set(8, 18, 10)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 60
  // 그림자 범위: 카메라를 높이며(2026-09-23) 화면 가장자리에서 그림자가 끊기지 않게 18 → 22
  sun.shadow.camera.left = -22
  sun.shadow.camera.right = 22
  sun.shadow.camera.top = 22
  sun.shadow.camera.bottom = -22
  sun.shadow.bias = -0.0008
  sun.shadow.normalBias = 0.02
  return sun
}

/**
 * 맵 전체에 깔린 큰 소품 묶음을 구역(CHUNK 칸 네모)마다 나눈다 (2026-10-24 최적화): 인스턴스 묶음은 경계 구가 맵 전체라 통째로만 걸러져,
 * ☀ 울타리 313마디(삼각형 9만 · 그림자 패스까지)가 화면 밖까지 늘 그려졌다. 구역마다 따로 두면 three 가 화면 · 그림자 시야 밖 구역을 거른다.
 * 삼각형이 적은 묶음은 그대로 — 나누면 그리기 호출만 는다
 */
const CHUNK = 12
const CHUNK_MIN_TRIS = 20000
export function chunkInstances(meshes: THREE.InstancedMesh[]): number {
  const m4 = new THREE.Matrix4()
  const p = new THREE.Vector3()
  const c = new THREE.Color()
  let made = 0
  for (const m of meshes) {
    const g = m.geometry
    const tris = ((g.index ? g.index.count : g.attributes.position.count) / 3) * m.count
    if (tris < CHUNK_MIN_TRIS || !m.parent) continue
    const buckets = new Map<number, number[]>()
    for (let k = 0; k < m.count; k++) {
      m.getMatrixAt(k, m4)
      p.setFromMatrixPosition(m4)
      const key = Math.floor(p.z / CHUNK) * 1000 + Math.floor(p.x / CHUNK)
      const list = buckets.get(key)
      if (list) list.push(k)
      else buckets.set(key, [k])
    }
    if (buckets.size < 2) continue
    const parent = m.parent
    for (const ids of buckets.values()) {
      const part = new THREE.InstancedMesh(g, m.material, ids.length)
      ids.forEach((k, j) => {
        m.getMatrixAt(k, m4)
        part.setMatrixAt(j, m4)
        if (m.instanceColor) {
          m.getColorAt(k, c)
          part.setColorAt(j, c)
        }
      })
      part.castShadow = m.castShadow
      part.receiveShadow = m.receiveShadow
      part.renderOrder = m.renderOrder
      part.userData = { ...m.userData }
      part.computeBoundingSphere()
      parent.add(part)
      made++
    }
    parent.remove(m)
    // 지오메트리 · 재질은 나눈 것들이 같이 쓴다 (치우기는 지역 dispose 가 한 번)
    m.dispose()
  }
  return made
}

/**
 * 던전 구조물(상자 타일) 조각을 타일마다 묶는다 — 모래주머니처럼 깎이면 어둡게 · 부서지면 숨긴다 (2026-10-17).
 * 조각이 어느 타일 것인지는 인스턴스 자리(타일 안)로 안다. 인스턴스 색이 없던 메시는 흰색으로 채워 둔다(재질 색에 곱해진다)
 */
function coverParts(meshes: THREE.Object3D[], w: number): { hide(i: number): void; tint(i: number, k: number): void } {
  const parts = new Map<number, { m: THREE.InstancedMesh; k: number; c: THREE.Color }[]>()
  const m4 = new THREE.Matrix4()
  const p = new THREE.Vector3()
  const white = new THREE.Color(1, 1, 1)
  for (const o of meshes) {
    if (!(o instanceof THREE.InstancedMesh)) continue
    const colored = !!o.instanceColor
    for (let k = 0; k < o.count; k++) {
      o.getMatrixAt(k, m4)
      p.setFromMatrixPosition(m4)
      const c = white.clone()
      if (colored) o.getColorAt(k, c)
      else o.setColorAt(k, white)
      const i = Math.floor(p.z) * w + Math.floor(p.x)
      const list = parts.get(i)
      if (list) list.push({ m: o, k, c })
      else parts.set(i, [{ m: o, k, c }])
    }
    if (o.instanceColor) o.instanceColor.needsUpdate = true
  }
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0)
  const shade = new THREE.Color()
  return {
    hide(i) {
      for (const q of parts.get(i) ?? []) {
        q.m.setMatrixAt(q.k, hidden)
        q.m.instanceMatrix.needsUpdate = true
      }
      parts.delete(i)
    },
    tint(i, k) {
      const t = Math.max(0, Math.min(1, k))
      for (const q of parts.get(i) ?? []) {
        // 모래주머니와 같은 색 단계: 닳을수록 어둡고 붉게
        q.m.setColorAt(q.k, shade.setRGB(q.c.r * (0.55 + 0.45 * t), q.c.g * (0.42 + 0.58 * t), q.c.b * (0.36 + 0.64 * t)))
        if (q.m.instanceColor) q.m.instanceColor.needsUpdate = true
      }
    },
  }
}

/** 모래주머니 칸의 방향: 줄을 따라 자루가 눕는다 (가로 0 · 세로 90° · 대각선 줄은 ±45°) · 칸마다 반 바퀴를 섞어 같은 모양이 되풀이되지 않게 */
export function sandbagRot(map: GameMap, tx: number, ty: number): number {
  const bag = (x: number, y: number) => x >= 0 && y >= 0 && x < map.w && y < map.h && map.tiles[y * map.w + x] === TILE_SANDBAG
  const flip = hash(tx, ty, 77) < 0.5 ? 0 : Math.PI
  if (bag(tx - 1, ty) || bag(tx + 1, ty)) return flip
  if (bag(tx, ty - 1) || bag(tx, ty + 1)) return Math.PI / 2 + flip
  // 대각선 줄: (1, 1) 방향은 -45° · (1, -1) 방향은 +45° (y 축으로 돌리면 x 축이 (cos, -sin) 쪽으로 간다)
  if (bag(tx + 1, ty + 1) || bag(tx - 1, ty - 1)) return -Math.PI / 4 + flip
  if (bag(tx + 1, ty - 1) || bag(tx - 1, ty + 1)) return Math.PI / 4 + flip
  return flip
}

function darken(c: number, k: number): number {
  const r = Math.round(((c >> 16) & 255) * k)
  const g = Math.round(((c >> 8) & 255) * k)
  const b = Math.round((c & 255) * k)
  return (r << 16) | (g << 8) | b
}
