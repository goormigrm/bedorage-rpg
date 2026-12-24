// 맵마다 바뀌는 내 모드 · 시점 (2026-12-24 사용자: "맵마다 랜덤하게 바뀌는 걸로 … 동일 방에서도 플레이어마다 다 다르게").
// 화면만 정한다 — 판(sim)은 모른다. (시드 · 지역 · 자리)로 정해지니 서로 묻지 않아도 한 방의 넷이 늘 서로 다르다.

import { makeRng, randInt } from '../core/rng'
import { AREAS, RIFT_BASE, isRift } from '../core/world'
import type { Skin } from './skin'

/** 걷는 차례 (마을 · 안 쓰는 지역은 뺀다) — 시련은 그 뒤에 */
const ORDER = AREAS.filter((a) => a.kind !== 'town' && !a.retired)
  .sort((a, b) => a.level - b.level)
  .map((a) => a.id)

/** 네 조합(🌙 · ☀ × 쿼터뷰 · 3인칭)을 자리마다 하나씩 나눈다. 바로 앞 지역에서 쓴 조합은 아무도 다시 받지 않는다 */
export function areaMood(seed: number, area: number, seat: number): { skin: Skin; fps: boolean } {
  const at = isRift(area) ? ORDER.length + area - RIFT_BASE : Math.max(0, ORDER.indexOf(area))
  const rng = makeRng(seed ^ 0x6d6f6f64)
  let was = [-1, -1, -1, -1]
  for (let i = 0; i <= at; i++) {
    const p = [0, 1, 2, 3]
    do
      for (let k = 3; k > 0; k--) {
        const r = randInt(rng, 0, k + 1)
        ;[p[k], p[r]] = [p[r], p[k]]
      }
    while (p.some((v, k) => v === was[k]))
    was = p
  }
  const m = was[seat & 3]
  return { skin: m & 1 ? 'bright' : 'dark', fps: m >= 2 }
}
