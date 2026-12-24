import { describe, expect, it } from 'vitest'
import { AREAS, riftId } from '../src/core/world'
import { areaMood } from '../src/game/mood'

const key = (seed: number, area: number, seat: number): string => {
  const m = areaMood(seed, area, seat)
  return `${m.skin}/${m.fps}`
}

describe('맵마다 바뀌는 모드 · 시점', () => {
  const walk = [...AREAS.filter((a) => a.kind !== 'town' && !a.retired).sort((a, b) => a.level - b.level).map((a) => a.id), ...[0, 1, 2, 3, 4, 5].map((i) => riftId(i >> 2, i & 3))]
  it('한 방의 넷은 어느 지역에서나 서로 다르고, 이어진 지역에서 같은 조합이 되풀이되지 않는다', () => {
    for (let seed = 1; seed <= 40; seed++) {
      walk.forEach((a, i) => {
        expect(new Set([0, 1, 2, 3].map((s) => key(seed, a, s))).size).toBe(4)
        if (i > 0) for (let s = 0; s < 4; s++) expect(key(seed, a, s)).not.toBe(key(seed, walk[i - 1], s))
      })
    }
  })
  it('판마다 다르다', () => {
    expect(new Set([...Array(20)].map((_, seed) => walk.map((a) => key(seed, a, 0)).join())).size).toBe(20)
  })
})
