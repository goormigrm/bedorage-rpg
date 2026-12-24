import { describe, expect, it } from 'vitest'
import { AREAS, aheadAngle, areaLayout, buildAreaMap, isTown } from '../src/core/world'
import { GameMap, TILE, TILE_FLOOR, TILE_WALL, rayBlocked } from '../src/core/map'

// 길이 있는 던전 (2026-12-24): 네모난 벌판 대신 방과 길 — 어느 시드에서도 갇힌 바닥이 없고, 어디로 가든 세 칸보다 좁은 목이 없다
const seeds = [1, 7, 42, 1224, 99991]
const fields = AREAS.filter((a) => !a.retired && !isTown(a.id))

/** from 에서 ok 인 칸만 밟아 닿는 칸 */
function reach(map: GameMap, from: number, ok: (i: number) => boolean): Set<number> {
  const seen = new Set([from])
  for (const i of seen) for (const d of [1, -1, map.w, -map.w]) if (!seen.has(i + d) && ok(i + d)) seen.add(i + d)
  return seen
}
const at = (map: GameMap, p: { x: number; y: number }): number => Math.floor(p.y / TILE) * map.w + Math.floor(p.x / TILE)

describe('길이 있는 던전', () => {
  it('모든 사냥터: 갇힌 바닥이 없다 · 같은 시드면 같은 맵', () => {
    for (const a of fields) for (const seed of seeds) {
      const map = buildAreaMap(seed, a.id)
      const tag = `${a.name} 시드 ${seed}`
      expect(buildAreaMap(seed, a.id).tiles, tag).toEqual(map.tiles)
      const floor = [...map.tiles.keys()].filter((i) => map.tiles[i] === TILE_FLOOR)
      // 모래주머니 · 상자는 부술 수 있으니 벽만 막는 것으로 본다
      const got = reach(map, at(map, areaLayout(a.id, map).spawn), (i) => map.tiles[i] !== TILE_WALL)
      expect(floor.filter((i) => !got.has(i)).length, tag).toBe(0)
    }
  })

  it('처음 자리에서 출구 · 웨이포인트까지 세 칸 너비로 이어진다', () => {
    for (const a of fields) for (const seed of seeds) {
      const map = buildAreaMap(seed, a.id)
      const l = areaLayout(a.id, map)
      const wide = (i: number): boolean => {
        const x = i % map.w
        const y = Math.floor(i / map.w)
        if (x < 1 || y < 1 || x >= map.w - 1 || y >= map.h - 1) return false
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (map.tiles[(y + dy) * map.w + x + dx] === TILE_WALL) return false
        return true
      }
      // 자리는 벽에 붙어 있을 수 있다 — 가장 가까운 넓은 칸(3칸 안)에서 재기
      const near = (p: { x: number; y: number }): number[] => {
        const c = at(map, p)
        const out: number[] = []
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (wide(c + dy * map.w + dx)) out.push(c + dy * map.w + dx)
        return out
      }
      const from = near(l.spawn)
      const tag = `${a.name} 시드 ${seed}`
      expect(from.length, tag).toBeGreaterThan(0)
      const got = reach(map, from[0], wide)
      for (const p of [...l.exits, ...(l.wp ? [l.wp] : [])]) expect(near(p).some((i) => got.has(i)), `${tag} (${Math.floor(p.x / TILE)},${Math.floor(p.y / TILE)})`).toBe(true)
    }
  })

  it('3인칭으로 들어서면 트인 앞길을 본다 — 코앞이 벽이 아니다', () => {
    for (const a of fields) for (const seed of seeds) {
      const map = buildAreaMap(seed, a.id)
      const { spawn } = areaLayout(a.id, map)
      const dir = aheadAngle(a.id, map, spawn.x, spawn.y)
      expect(rayBlocked(map, spawn.x, spawn.y, spawn.x + Math.cos(dir) * TILE * 1.5, spawn.y + Math.sin(dir) * TILE * 1.5), `${a.name} 시드 ${seed}`).toBe(false)
    }
  })
})
