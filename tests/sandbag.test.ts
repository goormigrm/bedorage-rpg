// 모래주머니 방향: 줄을 따라 눕는다
import { describe, expect, it } from 'vitest'
import { GameMap, TILE_FLOOR, TILE_SANDBAG } from '../src/core/map'
import { sandbagRot } from '../src/render3d/world3d'

function line(cells: [number, number][]): GameMap {
  const w = 8
  const h = 8
  const tiles = new Uint8Array(w * h).fill(TILE_FLOOR)
  for (const [x, y] of cells) tiles[y * w + x] = TILE_SANDBAG
  return { w, h, tiles } as unknown as GameMap
}
const mod = (a: number, m: number) => ((a % m) + m) % m

describe('모래주머니', () => {
  it('줄을 따라 눕는다: 가로 0 · 세로 90° · 대각선 ±45° (반 바퀴 섞임은 같은 방향)', () => {
    expect(mod(sandbagRot(line([[2, 3], [3, 3], [4, 3]]), 3, 3), Math.PI)).toBeCloseTo(0)
    expect(mod(sandbagRot(line([[3, 2], [3, 3], [3, 4]]), 3, 3), Math.PI)).toBeCloseTo(Math.PI / 2)
    expect(mod(sandbagRot(line([[2, 2], [3, 3], [4, 4]]), 3, 3), Math.PI)).toBeCloseTo(mod(-Math.PI / 4, Math.PI))
    expect(mod(sandbagRot(line([[4, 2], [3, 3], [2, 4]]), 3, 3), Math.PI)).toBeCloseTo(Math.PI / 4)
  })
})
