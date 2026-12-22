// 손님끼리 못 붙는 방 (2026-12-22 — C2): 방장이 되받아 넘겨주면 방장과만 붙어도 판이 돈다. 진짜 통로 + 진짜 락스텝 + 가짜 망(tests/_mesh.ts).
// 고치기 전에는 처음부터 안 붙으면 모두 13초 멈춘 뒤 한 명이 갇혔고, 도중에 끊기면 그 손님이 2초마다 리싱크를 되풀이했다
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeTrystero } from './_mesh'
vi.mock('trystero', () => fakeTrystero())
import { Net, Player, diverged, room } from './_mesh'
import { goneAction, partedView, stallAction } from '../src/game/peergone'

const run = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const not = (x: string, y: string) => (a: string, b: string) => !((a === x && b === y) || (a === y && b === x))
let ps: Player[] = []
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  ps.forEach((p) => p.stop())
  vi.useRealTimers()
})

describe('되받기', () => {
  it('손님 둘이 처음부터 안 붙어도 멈추지 않고 같은 판을 돈다', async () => {
    const net = new Net(30, 10, 0.02)
    ;({ players: ps } = await room(net, ['a', 'b', 'c'], not('b', 'c')))
    await run(10_000)
    for (const p of ps) expect(p.t).toBeGreaterThan(560)
    expect(diverged(ps)).toBe(-1)
    // 두 다리 길에 맞춰 지연을 늘렸다 (직접이면 30 + 10 → 한쪽 2 ~ 3틱 + 3)
    expect(ps[1].ls.delay).toBeGreaterThan(ps[0].ls.delay)
  })

  it('넷 가운데 손님 셋이 서로 하나도 안 붙어도(방장과의 세 줄뿐) 돈다 · 지연 · 손실 · 순서 뒤바뀜', async () => {
    const net = new Net(60, 40, 0.05)
    ;({ players: ps } = await room(net, ['a', 'b', 'c', 'd'], (x, y) => x === 'a' || y === 'a'))
    await run(20_000)
    for (const p of ps) expect(p.t).toBeGreaterThan(1080)
    expect(diverged(ps)).toBe(-1)
  })

  it('도중에 둘 사이만 끊겨도 어긋나지 않는다 · 다시 붙으면 되받기를 그만둔다', async () => {
    const net = new Net(25)
    ;({ players: ps } = await room(net, ['a', 'b', 'c']))
    await run(3000)
    expect(ps[0].link.lacking('c')).toEqual([])
    net.cut('b', 'c')
    await run(5000)
    expect(ps[0].link.lacking('c')).toEqual(['b'])
    expect(diverged(ps)).toBe(-1)
    for (const p of ps) expect(p.t).toBeGreaterThan(450)
    net.connect('b', 'c')
    await run(3000)
    expect(ps[0].link.lacking('c')).toEqual([])
    expect(diverged(ps)).toBe(-1)
  })

  it('연결이 살아 보이는데 조용히 죽으면(끊김 신호 없음) 0.3초 안에 방장을 거친다 · 되살아나면 되돌린다', async () => {
    const net = new Net(25)
    ;({ players: ps } = await room(net, ['a', 'b', 'c']))
    await run(3000)
    net.silent.add('b-c')
    const t0 = ps.map((p) => p.t)
    await run(3000)
    ps.forEach((p, i) => expect(p.t - t0[i]).toBeGreaterThan(155))
    expect(diverged(ps)).toBe(-1)
    net.silent.clear()
    await run(8000)
    expect(ps[0].link.lacking('c')).toEqual([])
    expect(ps[0].link.lacking('b')).toEqual([])
    expect(diverged(ps)).toBe(-1)
  })

  it('다 붙어 있으면 방장이 더 보내는 것이 없다 · 한 쌍이 못 붙으면 그 몫만 는다', async () => {
    const sent = async (linked: (a: string, b: string) => boolean) => {
      const net = new Net(20)
      ;({ players: ps } = await room(net, ['a', 'b', 'c', 'd'], linked))
      await run(2000)
      net.bytes.clear()
      await run(5000)
      ps.forEach((p) => p.stop())
      return (net.bytes.get('a') ?? 0) / 5
    }
    const full = await sent(() => true)
    const one = await sent(not('b', 'c'))
    const star = await sent((a, b) => a === 'a' || b === 'a')
    // 한 줄(사람 하나 → 사람 하나) 몫 = full / 3. 한 쌍이면 두 줄 · 셋 다면 여섯 줄이 는다
    expect(one / full).toBeGreaterThan(1.5)
    expect(one / full).toBeLessThan(1.8)
    expect(star / full).toBeGreaterThan(2.7)
    expect(star / full).toBeLessThan(3.2)
  })

  it('말(채팅 …)도 못 붙은 손님에게 한 번씩만 닿는다 · 판을 바꾸는 말은 넘기지 않는다', async () => {
    const net = new Net(20)
    ;({ players: ps } = await room(net, ['a', 'b', 'c', 'd'], not('b', 'c')))
    ps[2].link.sendCtl({ t: 'chat', p: 2, text: '여기' })
    ps[2].link.sendCtl({ t: 'drop', p: 1, tick: 0, last: -1 })
    await run(500)
    expect(ps[0].chat).toEqual(['c:여기'])
    expect(ps[1].chat).toEqual(['c:여기'])
    expect(ps[3].chat).toEqual(['c:여기'])
    expect(ps[1].dropped.size).toBe(0)
  })

  it('손님이 되받은 척 남의 입력 · 말을 보내도 듣지 않는다 (방장이 보낸 것만)', async () => {
    const net = new Net(20)
    ;({ players: ps } = await room(net, ['a', 'b', 'c', 'd']))
    await run(1000)
    // c 가 d(3번)의 먼 앞 틱 입력을 지어내 b 에게
    const t = ps[1].t + 30
    const fake = new Uint8Array(2 + 5 + 10)
    fake.set([0xfe, 3, 0, 0, (t >> 8) & 255, t & 255, 1])
    ps[2].link.sendInput(fake, 'b')
    ps[2].link.sendCtl({ t: 'fwd', from: 'd', m: { t: 'chat', p: 3, text: '가짜' } }, 'b')
    await run(3000)
    expect(ps[1].chat).toEqual([])
    expect(diverged(ps)).toBe(-1)
  })
})

describe('나간 사람', () => {
  it('움직이던 손님이 나가도 모두 같은 틱에서 끊는다 (전에는 리싱크 한 번) · 못 붙은 손님도', async () => {
    for (const linked of [() => true, not('b', 'c')]) {
      const net = new Net(35, 30, 0.03)
      ;({ players: ps } = await room(net, ['a', 'b', 'c', 'd'], linked))
      await run(3000)
      const c = ps[2]
      c.quit(net)
      const rest = ps.filter((p) => p !== c)
      const t0 = rest.map((p) => p.t)
      await run(4000)
      rest.forEach((p, i) => expect(p.t - t0[i]).toBeGreaterThan(225))
      expect(diverged(rest)).toBe(-1)
      ps.forEach((p) => p.stop())
    }
  })

  it('방장이 안 보이면 방이 닫힌다 · 다른 손님이 안 보이는 것은 방장이 정한다', () => {
    const g = { isHost: false, idx: 2, pendingJoin: false, seating: false, dropped: false, teamMatch: false }
    expect(goneAction(g)).toBe('ignore')
    expect(goneAction({ ...g, idx: 0 })).toBe('hostGone')
    expect(goneAction({ ...g, isHost: true })).toBe('drop')
    expect(goneAction({ ...g, isHost: true, teamMatch: true })).toBe('abort')
    expect(goneAction({ ...g, isHost: true, dropped: true })).toBe('ignore')
    expect(goneAction({ ...g, isHost: true, seating: true })).toBe('ignore')
    expect(goneAction({ ...g, isHost: true, dropped: true, pendingJoin: true })).toBe('cancelJoin')
    expect(goneAction({ ...g, idx: undefined })).toBe('ignore')
    // 손님끼리만 끊긴 팀전을 손님이 혼자 끝내지 않는다
    expect(goneAction({ ...g, teamMatch: true })).toBe('ignore')
  })

  it('방장이 나간 것과 연결만 끊긴 것은 다른 창이다 — 끊긴 쪽에만 다시 들어가기 (C3)', () => {
    expect(partedView('left', true, true).buttons).toEqual(['solo', 'lobby'])
    expect(partedView('left', true, true).title).toBe('방장이 나갔습니다')
    for (const k of ['lost', 'seat'] as const) {
      const v = partedView(k, true, true)
      expect(v.title).toBe('연결이 끊겼습니다')
      expect(v.desc).not.toMatch(/방이 닫혔습니다/)
      expect(v.buttons).toEqual(['back', 'solo', 'lobby'])
    }
    // 하드코어에서 탈락했거나 팀전이면 돌아갈 수 없다 · 난입하던 중이면 이어 할 판도 없다
    expect(partedView('lost', false, false).buttons).toEqual(['lobby'])
    // 다시 들어가기에 실패해도 또 누를 수 있고 혼자 이어 갈 수 있다 · 방장이 거절한 까닭을 그대로
    expect(partedView('missed', true, true, '자리가 없습니다')).toMatchObject({ buttons: ['back', 'solo', 'lobby'], desc: expect.stringMatching(/^자리가 없습니다\./) })
  })

  it('입력이 안 올 때: 0.15초면 의심(손님만 · 방장 말고) · 0.4초면 1초에 한 번 다시 달라고', () => {
    const s = { isHost: false, me: 1, missing: [0, 2], waited: 200, sinceAsk: 5000 }
    expect(stallAction(s)).toEqual({ suspect: [2], ask: [] })
    expect(stallAction({ ...s, waited: 500 })).toEqual({ suspect: [2], ask: [0, 2] })
    expect(stallAction({ ...s, waited: 500, sinceAsk: 300 }).ask).toEqual([])
    expect(stallAction({ ...s, isHost: true, me: 0, waited: 500 })).toEqual({ suspect: [], ask: [2] })
  })
})

describe('난입', () => {
  it('판을 받고 여는 데 12초가 걸린 느린 PC 도 앉는다 — 되받을 지난 입력을 방장이 그만큼 들고 있다', async () => {
    const net = new Net(30)
    const r = await room(net, ['a', 'b'], not('b', 'c'), [], 3)
    ps = r.players
    await run(5000)
    const start = ps[0].t
    const link = r.open('c', 'guest')
    r.wire('c')
    ps[0].idx.set('c', 2)
    await run(12_000)
    const c = new Player(link, 'c', 2, ['a', 'b', ''], [], start)
    c.empty(2)
    ps.push(c)
    link.sendCtl({ t: 'inputsPlease' })
    await run(2500)
    expect(ps[0].t - c.t).toBeLessThan(10)
    ps[0].seat('c', 2)
    await run(3000)
    expect(diverged(ps)).toBe(-1)
  })

  it('들어온 사람이 기존 손님과 안 붙어도 앉는다 · 같은 판을 돈다', async () => {
    const net = new Net(30, 10, 0.02)
    const r = await room(net, ['a', 'b'], not('b', 'c'), [], 3)
    ps = r.players
    await run(3000)
    const link = r.open('c', 'guest')
    r.wire('c')
    await run(300)
    for (const p of ps.slice(0, 1)) p.idx.set('c', 2)
    const c = new Player(link, 'c', 2, ['a', 'b', ''], [], ps[0].t)
    c.dropped.add(2)
    c.ls.drop(2)
    ps.push(c)
    link.sendCtl({ t: 'inputsPlease' })
    await run(2500)
    ps[0].seat('c', 2)
    await run(6000)
    for (const p of ps) expect(p.t).toBeGreaterThan(600)
    expect(ps[1].log[ps[1].t - 5].split('|')[2]).not.toBe('0,0,0')
    expect(diverged(ps)).toBe(-1)
  })
})
