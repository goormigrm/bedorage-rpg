// 상자 표시 (2026-12-25): 안 연 상자 · 제단은 늘, 숨은 보물은 다가가야, 항아리와 연 것은 표시하지 않는다
import { expect, it } from 'vitest'
import { TILE } from '../src/core/map'
import { OBJ_CHEST, OBJ_CURSED, OBJ_GOLDCHEST, OBJ_SECRET, OBJ_SHRINE, OBJ_URN } from '../src/core/state'
import { SECRET_SEE, objShown } from '../src/render3d/objmarks'

it('지도 · 빛기둥에 표시할 물건', () => {
  const me = { x: 0, y: 0 }
  const at = (kind: number, tiles: number, used = false) => objShown({ kind, used, x: tiles * TILE, y: 0 }, me)
  for (const k of [OBJ_CHEST, OBJ_GOLDCHEST, OBJ_CURSED, OBJ_SHRINE]) {
    expect(at(k, 100)).toBe(true)
    expect(at(k, 1, true)).toBe(false)
  }
  expect(at(OBJ_URN, 1)).toBe(false)
  expect(at(OBJ_SECRET, SECRET_SEE + 1)).toBe(false)
  expect(at(OBJ_SECRET, SECRET_SEE - 1)).toBe(true)
  expect(objShown({ kind: OBJ_SECRET, used: false, x: 0, y: 0 }, null)).toBe(false)
})
