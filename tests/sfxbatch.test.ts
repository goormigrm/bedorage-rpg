// 몰아 도는 틱의 소리 (2026-11-12): 프레임이 밀려 tick() 이 여러 걸음을 한꺼번에 돌면 그 소리가 모두 같은 순간에 예약된다 —
// 같은 묶음(소리 시계 12ms 안)에서는 앞 걸음이 이미 낸 소리(종류 · 사람)를 다시 내지 않고, 남의 소리 몫도 이어 쓴다.
// 제때 도는 판(한 틱 16.7ms 씩)과 한 걸음 안의 겹침은 그대로다. Web Audio 는 만들지 않는다 (총소리 함수만 센다).
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { GameState } from '../src/core/state'

type Fake = { onEvents: (e: unknown[], s: GameState, lp: number) => void; ctx: unknown; gun: (...a: unknown[]) => void; hit: (...a: unknown[]) => void; dash: () => void; bus: unknown; tone: unknown }
let Sfx: new () => Fake
beforeAll(async () => {
  ;(globalThis as unknown as { window: unknown }).window ??= { addEventListener() {}, removeEventListener() {} }
  Sfx = (await import('../src/audio/sfx')).Sfx as unknown as new () => Fake
})

function make(): { sfx: Fake; clock: { t: number }; shots: number[] } {
  const sfx = new Sfx()
  const clock = { t: 10 }
  sfx.ctx = { state: 'running', get currentTime() { return clock.t } }
  const shots: number[] = []
  sfx.gun = (_w, _s, mine) => void shots.push(mine ? 1 : 0)
  sfx.bus = () => ({ node: {}, t0: 0 })
  sfx.tone = () => {}
  return { sfx, clock, shots }
}
const players = Array.from({ length: 8 }, () => ({ x: 0, y: 0, alive: true, fx: [] }))
const st = { mode: 'arena', phase: 'playing', phaseTimer: 0, players, monsters: [] } as unknown as GameState
const fire = (p: number) => ({ type: 'fire', p, weapon: 'smg', x: 0, y: 0 })

describe('몰아 도는 틱의 소리', () => {
  it('같은 순간에 다시 불리면 앞 걸음이 낸 같은 사람의 총소리는 다시 내지 않는다', () => {
    const { sfx, shots } = make()
    sfx.onEvents([fire(0)], st, 0)
    sfx.onEvents([fire(0)], st, 0)
    sfx.onEvents([fire(0), fire(1)], st, 0)
    expect(shots).toEqual([1, 0])
  })

  it('한 틱(16.7ms)씩 제때 돌면 모두 낸다 · 한 걸음 안의 겹침도 그대로', () => {
    const { sfx, clock, shots } = make()
    sfx.onEvents([fire(0), fire(0)], st, 0)
    clock.t += 1 / 60
    sfx.onEvents([fire(0)], st, 0)
    clock.t += 1 / 60
    sfx.onEvents([fire(0)], st, 0)
    expect(shots.length).toBe(4)
  })

  it('남의 소리 몫(한 번에 6개)은 묶음 안에서 이어 쓴다', () => {
    const { sfx, clock } = make()
    let n = 0
    sfx.dash = () => void n++
    const dash = (p: number) => ({ type: 'dash', p })
    sfx.onEvents([1, 2, 3, 4].map(dash), st, 0)
    sfx.onEvents([5, 6, 7].map(dash), st, 0)
    expect(n).toBe(6)
    // 다음 틱에는 몫이 다시 찬다
    clock.t += 1 / 60
    sfx.onEvents([5, 6, 7].map(dash), st, 0)
    expect(n).toBe(9)
  })

  it('보스전: 넷이 쉬지 않고 쏴도 내 명중음은 다 나고 동료 총소리는 고르게 이어진다 (2026-12-23 "보스에서 소리가 끊긴다")', () => {
    const { sfx, clock } = make()
    const now = vi.spyOn(performance, 'now')
    const at: number[][] = [[], [], [], []]
    let mine = 0
    let tick = 0
    sfx.gun = (_w, _s, m) => void (m || at[who].push(tick))
    sfx.hit = (_s, _h, m) => void (m && mine++)
    sfx.dash = () => {}
    let who = 0
    for (tick = 0; tick < 600; tick++) {
      clock.t += 1 / 60
      now.mockReturnValue(5000 + (tick * 1000) / 60)
      // 동료 셋은 초당 12발(5틱) · 나는 초당 10번 명중(6틱) · 괴물 떼가 남의 소리 몫을 다 쓴다
      for (who = 1; who <= 3; who++) if (tick % 5 === who) sfx.onEvents([fire(who), { type: 'mhit', m: 0, by: who, x: 0, y: 0, dmg: 1, crit: false }], st, 0)
      if (tick % 6 === 0) sfx.onEvents([{ type: 'mhit', m: 0, by: 0, x: 0, y: 0, dmg: 1, crit: false }, ...[4, 5, 6, 7].map((p) => ({ type: 'dash', p }))], st, 0)
    }
    now.mockRestore()
    expect(mine).toBe(100)
    for (const a of at.slice(1)) for (let i = 1; i < a.length; i++) expect(a[i] - a[i - 1]).toBe(10)
  })
})
