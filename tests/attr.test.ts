// 능력치: 레벨마다 3점이 캐릭터마다 정한 둘에 6:4 로 저절로 오른다 (2026-12-24 — 전에는 C 창에서 손으로) · 세이브 검사.
import { describe, expect, it } from 'vitest'
import { ATTR_REC, PLAYABLE } from '../src/core/characters'
import { Input } from '../src/core/input'
import { buildMap } from '../src/core/map'
import { ATTR_PER_LEVEL, LEVEL_CAP, ST_CRIT, ST_DMG, ST_RATE, attrFree, computeStats, emptySheet, sanitizeSheet, xpNeed } from '../src/core/items'
import { createState, gainXp, step } from '../src/core/sim'

const idle = (): Input => ({ mx: 0, my: 0, aim: 0, buttons: 0, char: 0, aimDist: 0 })

function ready(level: number, attr = [0, 0, 0, 0], char = 'chim' as (typeof PLAYABLE)[number]) {
  const map = buildMap('crypt', 1, 5)
  const s = createState({ area: 4, seed: 5, chars: [char], noMonsters: true, sheets: [{ ...emptySheet(), level, attr }] }, map)
  step(s, map, [idle()])
  return { s, p: s.players[0] }
}

describe('능력치', () => {
  it('힘 한 점이면 피해 +0.8% · 민첩이면 연사 · 치명타가 오른다', () => {
    const at = (attr: number[]) => computeStats(5, [null, null, null, null, null], attr)
    expect(at([1, 0, 0, 0])[ST_DMG]).toBeCloseTo(at([0, 0, 0, 0])[ST_DMG] + 0.8)
    expect(at([0, 1, 0, 0])[ST_RATE]).toBeCloseTo(at([0, 0, 0, 0])[ST_RATE] + 0.4)
    expect(at([0, 1, 0, 0])[ST_CRIT]).toBeCloseTo(at([0, 0, 0, 0])[ST_CRIT] + 0.8)
  })

  it('레벨이 오르면 저절로: 열두 명 모두 3점이 그 캐릭터의 둘에 · 만렙까지 6:4 · 남는 점수 없음', () => {
    for (const char of PLAYABLE) {
      const { s, p } = ready(1, [0, 0, 0, 0], char)
      const [a, b] = ATTR_REC[char]
      s.events.length = 0
      gainXp(s, p, xpNeed(1))
      const ev = s.events.find((e) => e.type === 'levelup') as { attr: number[] }
      expect(ev.attr.reduce((x, y) => x + y, 0)).toBe(ATTR_PER_LEVEL)
      expect(ev.attr).toEqual(p.attr)
      while (p.level < LEVEL_CAP) gainXp(s, p, xpNeed(p.level))
      expect(attrFree(p.level, p.attr)).toBe(0)
      expect(p.attr[a] + p.attr[b]).toBe(29 * ATTR_PER_LEVEL)
      expect(Math.abs(p.attr[a] - 29 * ATTR_PER_LEVEL * 0.6)).toBeLessThanOrEqual(1)
    }
  })

  it('손으로 찍던 때의 세이브: 찍은 것은 그대로 · 남은 점수만 채운다', () => {
    const { p } = ready(6, [0, 0, 0, 5])
    expect(p.attr[3]).toBe(5)
    expect(attrFree(p.level, p.attr)).toBe(0)
  })

  it('세이브: 레벨이 준 포인트보다 많이 찍힌 능력치는 되돌린다', () => {
    expect(sanitizeSheet({ ...emptySheet(), level: 3, attr: [2, 2, 2, 0] }).attr).toEqual([2, 2, 2, 0])
    expect(sanitizeSheet({ ...emptySheet(), level: 3, attr: [5, 5, 0, 0] }).attr).toEqual([0, 0, 0, 0])
    expect(sanitizeSheet({ ...emptySheet(), level: 3, attr: [-3, 'x', 1] }).attr).toEqual([0, 0, 1, 0])
  })
})
