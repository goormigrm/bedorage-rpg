// 봇으로 채운 방에 난입 (2026-12-22 — A2): 방 봇이 자리를 내준다. 진짜 통로 · 락스텝 · 판(sim)을 사람마다 따로 돌려 해시로 견준다 (tests/_mesh.ts)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeTrystero } from './_mesh'
vi.mock('trystero', () => fakeTrystero())
import { Net, Player, diverged, room } from './_mesh'
import { idle, richSheet } from './_fuzz'
import { botInput, makeBot } from '../src/core/bot'
import type { CharacterId } from '../src/core/characters'
import type { GameMap } from '../src/core/map'
import { areaView, createState, dropPlayer, hashState, joinPlayer, joinSeat, snapshot, step, warpPlayer } from '../src/core/sim'
import type { GameState } from '../src/core/state'
import { buildAreaMap } from '../src/core/world'

const SEED = 41
const CHARS: CharacterId[] = ['cheolmyeon', 'chim', 'dangun', 'chim']
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms)

/** 사람 하나의 판 (맵도 따로 — 부서진 구조물이 섞이지 않게) */
class Sim {
  hashes = new Map<number, number>()
  maps = new Map<number, GameMap>()
  mapOf = (id: number): GameMap => {
    let m = this.maps.get(id)
    if (!m) this.maps.set(id, (m = buildAreaMap(SEED, id)))
    return m
  }
  constructor(
    public p: Player,
    public s: GameState,
  ) {
    const mem = s.players.map((_, i) => makeBot(SEED * 31 + i))
    p.botInput = (i) => (this.s.players[i].left ? idle() : botInput(areaView(this.s, this.s.players[i].area), this.mapOf(this.s.players[i].area), i, mem[i], 'normal'))
    p.onStep = (inputs) => {
      step(this.s, this.mapOf, inputs)
      if (this.s.tick % 20 === 0) this.hashes.set(this.s.tick, hashState(this.s))
    }
    p.onSeat = (i, bot) => joinPlayer(this.s, this.mapOf, i, bot ? 'dangun' : 'chim', i, richSheet(bot ? 'dangun' : 'chim', 5, 0, i), bot ? 0 : -1)
    p.onDrop = (i) => dropPlayer(this.s, i)
  }
}
const same = (sims: Sim[]) => {
  const end = Math.min(...sims.map((x) => x.s.tick))
  let n = 0
  for (const [t, h] of sims[0].hashes) {
    if (t > end) continue
    for (const x of sims.slice(1)) if (x.hashes.has(t)) (n++, expect(`${t}:${x.hashes.get(t)}`).toBe(`${t}:${h}`))
  }
  expect(n).toBeGreaterThan(5)
}

/** 그 틱에 그 자리가 쓴 입력이 이 사람이 누른 것인가 (지연만큼 앞 틱에 눌렀다 — Player 는 조준 = 누른 틱) */
const pressedBy = (at: Player, seat: number, t: number, who: Player): boolean => {
  const got = at.log[t].split('|')[seat]
  for (let d = 1; d <= 14; d++) if (got === `${who.move(t - d)},0,${(t - d) & 1023}`) return true
  return false
}

let sims: Sim[] = []
let net: Net
let r: Awaited<ReturnType<typeof room>>
const host = () => sims[0]
/** 방장 혼자 + 봇 셋 (첫 들판에서 싸우는 중) */
async function botRoom(lag = 30) {
  net = new Net(lag, 10, 0.02)
  r = await room(net, ['a'], () => true, [false, true, true, true])
  const s = createState({ seed: SEED, chars: CHARS, area: 1, sheets: CHARS.map((_, i) => richSheet('chim', 5, 0, i)), follow: [-1, 0, 0, 0] }, buildAreaMapOf())
  sims = [new Sim(r.players[0], s)]
}
const buildAreaMapOf = () => {
  const m = new Map<number, GameMap>()
  return (id: number) => m.get(id) ?? (m.set(id, buildAreaMap(SEED, id)), m.get(id)!)
}
/** 난입하는 사람: 자리를 고르고 판을 받아 관전을 시작한다 (session onJoinAsk · serveJoin) */
async function ask(id: string, char: CharacterId = 'chim'): Promise<{ sim: Sim; seat: number }> {
  const link = r.open(id, 'guest')
  r.wire(id)
  await run(200)
  const h = host().p
  const seat = joinSeat(host().s, h.bots, char, (i) => h.pendingJoins.some((j) => j.p === i))
  expect(seat).toBeGreaterThan(0)
  h.ls.forgetComing(seat)
  h.idx.set(id, seat)
  const ids = h.bots.map((_, i) => [...h.idx].find(([, v]) => v === i && v !== seat)?.[0] ?? '')
  const p = new Player(link, id, seat, ids, h.bots.slice(), h.t)
  // 빈 자리에 앉는 것이면 관전하는 동안 내 자리는 빈 자리다
  const sim = new Sim(p, JSON.parse(JSON.stringify(snapshot(host().s))) as GameState)
  sim.s.players.forEach((q, i) => q.left && p.empty(i))
  link.sendCtl({ t: 'inputsPlease' })
  await run(800)
  return { sim, seat }
}
async function barge(id: string, char?: CharacterId): Promise<number> {
  const { sim, seat } = await ask(id, char)
  sims.push(sim)
  host().p.seat(id, seat)
  await run(1200)
  return seat
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  sims.forEach((x) => x.p.stop())
  vi.useRealTimers()
})

describe('난입할 자리', () => {
  const s = () => createState({ seed: 3, chars: ['cheolmyeon', 'chim', 'dangun', 'chim'], area: 1, sheets: [] }, buildAreaMapOf())
  it('빈 자리 → 용병 → 방 봇 · 봇은 같은 캐릭터 → 같은 역할 → 맨 뒤 · 사람 자리는 안 준다', () => {
    const st = s()
    const bots = [false, true, true, true]
    expect(joinSeat(st)).toBe(-1)
    expect(joinSeat(st, bots, 'dangun')).toBe(2)
    expect(joinSeat(st, bots, 'chim')).toBe(3)
    expect(joinSeat(st, [false, false, true, false], 'chim')).toBe(2)
    expect(joinSeat(st, bots, 'chim', (i) => i === 3)).toBe(1)
    st.players[1].merc = 0
    expect(joinSeat(st, bots, 'dangun')).toBe(1)
    dropPlayer(st, 3)
    expect(joinSeat(st, bots, 'dangun')).toBe(3)
    expect(joinSeat(st, [false, false, false, false])).toBe(3)
  })
})

describe('봇으로 꽉 찬 방에 난입', () => {
  it('한 명: 앉는 틱까지 봇이 움직이고 그 틱부터 그 사람이 움직인다 · 해시가 같다', async () => {
    await botRoom()
    await run(2000)
    const seat = await barge('b')
    await run(2500)
    const b = sims[1].p
    for (let t = b.t - 60; t < b.t - 5; t++) expect(pressedBy(host().p, seat, t, b)).toBe(true)
    expect(pressedBy(host().p, seat, 60, b)).toBe(false)
    for (const x of sims) {
      expect(x.p.bots[seat]).toBe(false)
      expect(x.p.ls.isBot(seat)).toBe(false)
      expect(x.s.players[seat].char).toBe('chim')
      expect(x.s.players[seat].follow).toBe(-1)
      expect(x.p.t).toBeGreaterThan(300)
    }
    expect(diverged(sims.map((x) => x.p))).toBe(-1)
    same(sims)
  })

  it('잇달아 셋이 난입해 봇이 모두 비켜도 · 지역을 같이 옮겨도 해시가 같다', async () => {
    await botRoom(20)
    await run(1000)
    const seats = [await barge('b'), await barge('c'), await barge('d')]
    expect(new Set(seats).size).toBe(3)
    expect(host().p.bots).toEqual([false, false, false, false])
    // 더는 줄 자리가 없다
    expect(joinSeat(host().s, host().p.bots)).toBe(-1)
    // 넷이 모두 같은 틱에 다음 지역으로 (세션이라면 출구를 걸어 나간다 — 판을 바꾸는 것은 모두에게 같은 틱이면 된다)
    const at = Math.max(...sims.map((x) => x.s.tick)) + 30
    for (const x of sims) {
      const prev = x.p.onStep!
      x.p.onStep = (inputs, t) => {
        if (t === at) for (let i = 0; i < 4; i++) warpPlayer(x.s, x.mapOf, i, 2)
        prev(inputs, t)
      }
    }
    await run(4000)
    for (const x of sims) expect(x.s.players.map((q) => q.area)).toEqual([2, 2, 2, 2])
    expect(diverged(sims.map((x) => x.p))).toBe(-1)
    same(sims)
  })

  it('난입에 실패하면 봇이 그대로 이어 간다 · 다음 사람은 그 자리에 앉을 수 있다', async () => {
    await botRoom()
    await run(1500)
    const { sim, seat } = await ask('x')
    // 준비가 늦어 물렸다: 그 사이 온 그 사람의 입력은 판에 섞이지 않았다
    const h = host().p
    expect(h.ls.heardFrom(seat)).toBe(true)
    h.idx.delete('x')
    h.cancel(seat)
    sim.p.stop()
    net.cut('a', 'x')
    const t0 = h.t
    await run(1500)
    expect(h.t - t0).toBeGreaterThan(85)
    expect(h.bots[seat]).toBe(true)
    expect(host().s.players[seat].left).toBe(false)
    // 봇 입력으로 움직였다 — 관전하던 사람이 누른 값(aim = 틱)이 아니다
    for (let t = t0; t < h.t; t++) expect(pressedBy(h, seat, t, sim.p)).toBe(false)
    expect(await barge('b')).toBe(seat)
    await run(1500)
    same(sims)
  })

  it('앉기로 하고 그 틱 전에 나가도 멈추지 않는다 · 자리가 비면 봇이 다시 앉는다', async () => {
    await botRoom()
    await run(1500)
    const { sim, seat } = await ask('x')
    host().p.seat('x', seat)
    sim.p.stop()
    net.cut('a', 'x')
    const h = host().p
    h.onDrop = (i) => {
      dropPlayer(host().s, i)
      h.reseat(i)
    }
    const t0 = h.t
    await run(6000)
    expect(h.t - t0).toBeGreaterThan(355)
    expect(h.waited).toBeLessThan(200)
    expect(h.bots[seat]).toBe(true)
    expect(host().s.players[seat]).toMatchObject({ left: false, char: 'dangun', follow: 0 })
  })

  it('난입했던 사람이 나가면 봇이 다시 앉는다 — 남은 손님과 해시가 같다', async () => {
    await botRoom()
    await run(1000)
    await barge('b')
    const seat = await barge('c')
    const h = host().p
    const drop = h.onDrop!
    h.onDrop = (i) => (drop(i), h.reseat(i))
    const c = sims.pop()!
    c.p.quit(net)
    const t0 = sims.map((x) => x.p.t)
    await run(7000)
    sims.forEach((x, i) => {
      expect(x.p.t - t0[i]).toBeGreaterThan(400)
      expect(x.p.bots[seat]).toBe(true)
      expect(x.s.players[seat].left).toBe(false)
    })
    expect(diverged(sims.map((x) => x.p))).toBe(-1)
    same(sims)
  })
})
