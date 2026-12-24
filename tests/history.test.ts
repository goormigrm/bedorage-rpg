// 앞에 무슨 판을 했든 같은 판인가 (2026-12-24): 락스텝 방에는 막 켠 사람과 몇 판 하고 온 사람이 같이 앉는다. sim 은 모듈에 잠깐 적어 두는 값
// (casting · roleOn · moves · 맵마다 붙는 캐시 …)이 여럿이라, 하나라도 다음 판으로 새면 그 두 사람의 판이 갈린다.
// fuzz.test.ts 의 "두 번 돌려 같은 해시" 는 같은 판을 거푸 돌려 새는 값도 같다 — 여기는 새로 켠 모듈과, 다른 판을 거치고 다른 판과 번갈아 도는 모듈을 견준다
import { expect, it, vi } from 'vitest'
import type { GameMap } from '../src/core/map'

const N = Number(process.env.FUZZ_TICKS ?? 700)

/** 페이지를 새로 연 것과 같다: 모듈을 처음부터 다시 읽는다 */
async function open() {
  vi.resetModules()
  const sim = await import('../src/core/sim')
  const rng = await import('../src/core/rng')
  const world = await import('../src/core/world')
  const maps = await import('../src/core/map')
  const fuzz = await import('./_fuzz')
  const skin = await import('../src/game/skin')
  await import('../src/game/skinText')
  const tables = await Promise.all([world, import('../src/core/monsters'), import('../src/core/items'), import('../src/core/skills'), import('../src/core/weapons'),
    import('../src/core/characters'), import('../src/core/donate'), import('../src/core/maps'), import('../src/core/input'), import('../src/core/state'), import('../src/core/stats')])
  const go = world.AREAS.filter((a) => !a.retired).map((a) => a.id)

  /** 판 하나: 한 틱씩 돌린다. 맵도 판마다 새로 만든다 */
  const game = (seed: number, tier: number, arena = false) => {
    const { rand, randInt } = rng
    const made = new Map<number, GameMap>()
    const studio = arena ? maps.buildMap('studio', 1, seed) : null
    const mapOf = (id: number): GameMap => studio ?? made.get(id) ?? (made.set(id, world.buildAreaMap(seed, id)), made.get(id)!)
    const r = rng.makeRng(seed)
    const chars = [0, 1, 2, 3].map(() => fuzz.ALL_CHARS[randInt(r, 0, fuzz.ALL_CHARS.length)])
    const sheets = chars.map((c, i) => fuzz.richSheet(c, [3, 14, 30, 30][i], 4, seed + i))
    const s = sim.createState({ seed, chars, sheets, ...(arena ? { mode: 'arena' as const, targetKills: 5 } : { tier }) }, studio ?? mapOf)
    const hashes: number[] = []
    let t = 0
    return {
      hashes,
      step() {
        if (!arena) {
          if (t % 97 === 0) fuzz.hopSpot(s, mapOf, r, randInt(r, 0, 4))
          if (t % 211 === 0) sim.warpPlayer(s, mapOf, randInt(r, 0, 4), go[randInt(r, 0, go.length)])
          if (t === 300) sim.dropPlayer(s, 3)
          if (t === 450) sim.joinPlayer(s, mapOf, 3, chars[3], 0, rand(r) < 0.5 ? sheets[3] : undefined)
        }
        sim.step(s, studio ?? mapOf, s.players.map(() => fuzz.fuzzInput(r)))
        if (++t % 50 === 0) hashes.push(sim.hashState(s))
      },
    }
  }
  return { game, skin, tables: () => JSON.stringify(tables) }
}

it('막 켠 페이지와 다른 판 · 다른 분위기를 거친 페이지에서 같은 판이 나온다 · 판을 돌아도 표가 바뀌지 않는다', async () => {
  const first = await open()
  const before = first.tables()
  const a = first.game(41, 1)
  for (let t = 0; t < N; t++) a.step()
  expect(first.tables()).toBe(before)

  const later = await open()
  later.skin.setSkin('bright') // sim 은 화면 글을 읽지 않는다 (skin.ts 의 약속)
  const others = [later.game(42, 2)]
  for (let t = 0; t < 100; t++) others[0].step()
  const b = later.game(41, 1)
  others.push(later.game(43, 0, true)) // 투기장을 나중에 — 판을 만들 때 정하는 값(roleOn)이 b 것으로 남지 않게
  for (let t = 0; t < N; t++) {
    others[t % 2].step()
    b.step()
  }
  expect(a.hashes.length).toBe(Math.floor(N / 50))
  expect(b.hashes).toEqual(a.hashes)
})
