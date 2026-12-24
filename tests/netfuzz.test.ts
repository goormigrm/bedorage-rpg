// 망에서 온 이상한 글 (2026-12-24): 방 코드를 아는 사람은 누구나 방에 붙고, 대기실 글은 공개 중계기에서 온다 — 비었거나 · 틀린 형 · 터무니없는 수 ·
// 남의 자리 번호를 아무리 넣어도 예외가 새지 않고(새면 방송 화면에 "오류 보고" 단추가 뜬다), 나머지 사람의 판이 멈추거나 바뀌지 않아야 한다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeTrystero } from './_mesh'
vi.mock('trystero', () => fakeTrystero())
/** 대기실이 듣는 귀 (중계기에서 온 글을 넣는다) */
let cast: (text: string, from: string, at: number) => void = () => {}
vi.mock('../src/net/relay', () => ({
  RELAY_URLS: [],
  withRelaySockets: (f: () => unknown) => f(),
  relayCast: (_topic: string, got: typeof cast) => ((cast = got), { send: async () => {}, close() {} }),
}))
const sock = new Map<string, (raw: unknown) => void>()
vi.mock('socket.io-client', () => ({ default: () => ({ on: (ev: string, f: (raw: unknown) => void) => sock.set(ev, f), disconnect() {} }) }))
import { Net, Player, room } from './_mesh'
import { CHARACTERS } from '../src/core/characters'
import { INPUT_BYTES } from '../src/core/input'
import { rand, randInt, type Rng } from '../src/core/rng'
import { openLobby, type CtlMessage, type RoomInfo } from '../src/net/room'

const SEEDS = Number(process.env.FUZZ_SEEDS) || 1
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms)
beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** JSON 으로 올 수 있는 이상한 값 (Infinity = 1e999 · {toString:1} 은 글이나 수로 바꾸는 순간 예외) */
const ODD: unknown[] = [null, true, false, '', 'x', '1', '-1', '__proto__', 'constructor', '<img src=x>', 'ㅋ'.repeat(5000), 0, -1, 1.5, 255, 2 ** 31, 2 ** 53, -1e300, Infinity, [], [null], [1, 2, 3], {}, { toString: 1, valueOf: 1 }, { length: 1e9 }]
const odd = (r: Rng): unknown => structuredClone(ODD[randInt(r, 0, ODD.length)])
/** 멀쩡한 글을 비튼다: 칸 하나 둘을 이상한 값으로 · 지우기 · 통째로 이상한 값 */
function bend<T extends object>(r: Rng, good: T): T {
  if (rand(r) < 0.08) return odd(r) as T
  const m = structuredClone(good) as Record<string, unknown>
  const keys = Object.keys(m)
  for (let n = randInt(r, 1, 3); n > 0; n--) {
    const k = keys[randInt(r, 0, keys.length)]
    if (rand(r) < 0.25) delete m[k]
    else m[k] = odd(r)
  }
  return m as T
}

describe('대기실: 공개 중계기에서 온 방 정보', () => {
  const ROOM = { code: 'ABC234', hostChar: 'muscle', hostName: '방장', map: 'town', targetKills: 0, mode: 'ffa', count: 1, max: 4, deathRule: 0, tier: 0, kind: 'dungeon', skin: 'dark', ver: '2.4.0', lv: 3, gs: 10, hostLv: 3, lim: 5, even: false, state: 'open' }
  /** 목록 그리기(ui/lobby.ts renderRooms)가 하는 만큼: 낱값을 글로 · 판 번호를 거른다 */
  const draw = (rooms: RoomInfo[]) => rooms.map((r) => Object.values(r).map((v) => `${v}`).join() + (r.ver ? r.ver.replace(/</g, '') : ''))
  const say = (from: string, r: unknown) => {
    // 중계기 통로(relayCast)는 글 하나의 예외를 삼킨다 — 그 뒤 1초마다 도는 목록 갱신이 문제다
    try {
      cast(JSON.stringify({ t: 'room', r }).replace(/"INF"/g, '1e999'), from, 1)
    } catch {
      /* relayCast 와 같다 */
    }
  }

  it('이상한 방 하나가 모두의 방 목록을 멈추지 못한다', async () => {
    const lobby = openLobby()
    let rooms: RoomInfo[] = []
    lobby.onRooms((r) => {
      rooms = r
      draw(r)
    })
    say('good', ROOM)
    for (const [i, bad] of [{ code: 1234 }, { code: ['ABC234'] }, { hostChar: ['muscle'] }, { ver: 7 }, { ver: ['x'] }, { targetKills: { toString: 1 } }, { map: { valueOf: 1 } }].entries()) say(`bad${i}`, { ...ROOM, ...bad })
    await run(3000)
    say('good', ROOM)
    await run(1000)
    expect(rooms.map((r) => r.peerId)).toContain('good')
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r: Rng = { s: seed * 7919 }
      for (let i = 0; i < 1500; i++) say(`p${i % 40}`, bend(r, ROOM))
      await run(1000)
    }
    say('good', ROOM)
    await run(1000)
    expect(rooms.map((r) => r.peerId)).toContain('good')
    lobby.leave()
  })
})

describe('게임 방: 손댄 손님 하나', () => {
  let ps: Player[] = []
  let net: Net
  /** b 가 보낸 것이 a · c 에게 닿았다 (받는 쪽 처리기를 그 자리에서 부른다 — 예외가 새면 여기서 난다) */
  const ctl = (to: string, m: unknown, from = 'b') => net.rooms.get(to)!.on.ctl(m, from)
  const slow = (to: string, d: unknown, from = 'b') => net.rooms.get(to)!.on.in(d, from)
  const fast = (to: string, data: unknown, from = 'b') => net.rooms.get(to)!.ch.get(from)!.onmessage!({ data: data as ArrayBuffer })
  const packet = (latest: number, count: number, seat?: [number, number], fill = 0) => {
    const off = seat ? 2 : 0
    const b = new Uint8Array(off + 5 + count * INPUT_BYTES).fill(fill)
    if (seat) b.set(seat)
    new DataView(b.buffer).setUint32(off, latest >>> 0)
    b[off + 4] = count
    return b
  }
  /** 그 틱에 그 자리가 쓴 것이 그 사람이 누른 것인가 (Player: 조준 = 누른 틱 · 지연은 앞 틱) */
  const own = (at: Player, seat: number, t: number): boolean => {
    const got = at.log[t].split('|')[seat]
    for (let d = 1; d <= 14; d++) if (got === `${ps[seat].move(t - d)},0,${(t - d) & 1023}`) return true
    return false
  }
  const healthy = (from: number) => {
    for (const p of [ps[0], ps[2]]) {
      // 핑은 부풀릴 수 있어도(지연은 12틱에서 멈춘다 — wantDelay) 수가 아니게 만들지는 못한다
      expect(p.link.rtt).toBeGreaterThanOrEqual(0)
      expect(p.ls.delay).toBeLessThanOrEqual(12)
      for (let t = from; t < p.t; t++) for (const seat of [0, 2]) if (!own(p, seat, t)) throw new Error(`p${p.me} 의 ${t}틱: 자리 ${seat} 의 입력이 그 사람 것이 아니다 — ${p.log[t]}`)
    }
  }
  beforeEach(async () => {
    net = new Net(20, 5, 0.01)
    ps = (await room(net, ['a', 'b', 'c'])).players
    await run(1500)
  })
  afterEach(() => ps.forEach((p) => p.stop()))

  it("'pong' 하나로 지연이 NaN 이 돼 방이 멈추지 않는다", async () => {
    for (const s of [undefined, null, 'x', {}, { valueOf: 1, toString: 1 }, -Infinity, Infinity, -1e300]) for (const to of ['a', 'c']) ctl(to, { t: 'pong', s })
    ctl('c', { t: 'ping', s: 1, far: { valueOf: 1, toString: 1 } }, 'a')
    const t0 = ps[0].t
    await run(3000)
    for (const p of ps) expect(p.t - t0).toBeGreaterThan(150)
    healthy(100)
  })

  it('남의 자리 입력을 지어내지 못한다 · 방장인 척 못 한다', async () => {
    const t = ps[0].t
    for (const to of [0, 2])
      for (const mark of [0xff, 0xfe]) for (const seat of [0, 1, 2, 3, 200]) for (const send of [slow, fast]) send(ps[to].id, send === fast ? packet(t + 30, 40, [mark, seat], 1).buffer : packet(t + 30, 40, [mark, seat], 1))
    // 모르는 사람 · 자리 없는 사람의 입력
    slow('a', packet(t + 30, 40, undefined, 1), 'zzz')
    // 게임 중에 'room' 을 보내 c 의 방장 자리를 가로챈 뒤, 방장이 넘긴 말인 척한다
    ctl('c', { t: 'room', members: [] })
    ctl('c', { t: 'fwd', from: 'a', m: { t: 'chat', p: 0, text: '방장인 척' } })
    await run(1500)
    expect(ps[2].chat).toEqual([])
    expect(ps[2].t).toBeGreaterThan(t + 60)
    healthy(100)
  })

  it('터무니없이 앞선 틱을 한 번 보낸 뒤 입을 다물어도 "아직 온다" 로 알지 않는다', async () => {
    // 세션은 latestFrom 이 지금 틱보다 앞이면 그 사람을 기다린다 — 오염되면 말없이 사라진 사람을 영영 못 비워 모두가 멈춰 있었다
    for (const to of ['a', 'c']) for (const big of [0xfdffffff, 1e9, ps[0].t + 100_000]) slow(to, packet(big, 200, undefined, 1))
    await run(500)
    for (const p of [ps[0], ps[2]]) {
      expect(p.ls.latestFrom(1)).toBeLessThan(p.t + 60)
      expect(p.ls.latestRemoteTick).toBeLessThan(p.t + 60)
    }
  })

  it('hello · joinAsk 의 이름 · 캐릭터 · 기록은 말이 되는 것만 넘긴다', () => {
    const got: CtlMessage[] = []
    ps[0].link.onCtl((m) => got.push(m))
    for (const t of ['hello', 'joinAsk']) for (const v of ODD) ctl('a', { t, char: v, name: v, sheet: { level: v, gold: v, equip: v, bag: [v] }, ver: 'x', ready: v, team: v })
    expect(got.length).toBeGreaterThan(30)
    for (const m of got as Extract<CtlMessage, { t: 'joinAsk' }>[]) {
      expect(Object.hasOwn(CHARACTERS, m.char)).toBe(true)
      expect(typeof m.name).toBe('string')
      expect(m.sheet!.level).toBeGreaterThanOrEqual(1)
    }
    // 판 번호가 다르고 캐릭터를 모르는 사람도 버리지 않는다 (까닭을 답해야 한다)
    ctl('a', { t: 'joinAsk', char: 'newbie', name: 'x', ver: '9.9.9' })
    expect(got.at(-1)).toMatchObject({ t: 'joinAsk', ver: '9.9.9', char: 'cheolmyeon' })
  })

  it('무작위로 비튼 글 · 패킷을 쏟아부어도 예외가 없고 나머지 둘의 판은 그대로다', async () => {
    const GOOD: object[] = [
      { t: 'hello', char: 'chim', ready: true, team: 0, name: 'b' },
      { t: 'room', mode: 'ffa', targetKills: 0, map: 'town', members: [], size: 4 },
      { t: 'ping', s: 1, far: 3 },
      { t: 'pong', s: 1 },
      { t: 'mesh', ids: ['a', 'c'] },
      { t: 'fwd', from: 'a', m: { t: 'chat', p: 0, text: 'x' } },
      { t: 'chat', p: 1, text: 'x' },
      { t: 'mark', p: 1, x: 1, y: 1 },
      { t: 'joinAsk', char: 'chim', name: 'b', ver: 'x' },
      { t: 'inputsPlease', from: 3 },
      { t: 'leave' },
    ]
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r: Rng = { s: seed * 104729 }
      const t0 = ps[0].t
      for (let i = 0; i < 60; i++) {
        for (const to of ['a', 'c']) {
          for (let k = 0; k < 5; k++) ctl(to, bend(r, GOOD[randInt(r, 0, GOOD.length)]))
          slow(to, odd(r))
          fast(to, odd(r))
          const p = packet(rand(r) < 0.5 ? randInt(r, 0, 2 ** 31) * 2 : ps[0].t + randInt(r, -40, 40), randInt(r, 0, 256), rand(r) < 0.5 ? [randInt(r, 0xfe, 0x100), randInt(r, 0, 256)] : undefined, randInt(r, 0, 256))
          // 잘린 것 · 길이를 속인 것
          const cut = p.slice(0, rand(r) < 0.5 ? randInt(r, 0, p.length) : p.length)
          slow(to, cut)
          fast(to, cut.slice().buffer)
        }
        await run(50)
      }
      expect(ps[0].t - t0).toBeGreaterThan(150)
      expect(ps[2].t - t0).toBeGreaterThan(150)
      healthy(100)
    }
  })
})

describe('치지직: 소켓에서 온 이상한 글', () => {
  it('예외가 없고, 허브에는 글로 된 이름 · 말과 0 이상의 유한한 금액만 간다', async () => {
    const store = new Map([['brpg.chzzk.token', JSON.stringify({ accessToken: 'a', refreshToken: 'r' })]])
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) })
    vi.stubGlobal('location', { origin: 'x', pathname: '/', search: '' })
    vi.stubGlobal('fetch', async () => ({ ok: true, status: 200, json: async () => ({ content: { url: 'wss://x' } }) }))
    const { connect, disconnect } = await import('../src/net/chzzk')
    const { stream } = await import('../src/game/stream')
    const seen: { nick: string; text: string; amount?: number }[] = []
    vi.spyOn(stream, 'chat').mockImplementation((c) => void seen.push(c))
    vi.spyOn(stream, 'donation').mockImplementation((d) => void seen.push(d))
    await connect()
    const GOOD: [string, object][] = [
      ['SYSTEM', { type: 'subscribed', data: { eventType: 'CHAT' } }],
      ['CHAT', { senderChannelId: 'c1', profile: { nickname: '가' }, content: '안녕' }],
      ['DONATION', { donatorNickname: '나', donatorChannelId: 'c2', payAmount: '1,000', donationText: '응원' }],
    ]
    sock.get('DONATION')!(JSON.stringify(GOOD[2][1]))
    expect(seen).toEqual([{ nick: '나', text: '응원', amount: 1000 }])
    const r: Rng = { s: 31 }
    for (const [ev, good] of GOOD)
      for (let i = 0; i < 600 * SEEDS; i++) {
        vi.setSystemTime(Date.now() + 2000) // 같은 글이 1초 안에 두 번이면 거른다
        const m = bend(r, good)
        const inner = m as { data?: object; profile?: object } | null
        if (inner?.data && typeof inner.data === 'object' && rand(r) < 0.5) inner.data = bend(r, { eventType: 'CHAT' })
        if (inner?.profile && typeof inner.profile === 'object' && rand(r) < 0.5) inner.profile = bend(r, { nickname: 'x' })
        // 글(JSON)로 오기도 하고 풀린 채로 오기도 한다 · 잘린 글
        const json = JSON.stringify(m, (_k, v) => (v === Infinity ? 1e308 : v))
        sock.get(ev)!(rand(r) < 0.5 ? m : rand(r) < 0.9 ? json : json.slice(0, randInt(r, 0, json.length)))
      }
    expect(seen.length).toBeGreaterThan(300)
    for (const x of seen) {
      expect(typeof x.nick + typeof x.text).toBe('stringstring')
      expect(x.nick + x.text).not.toContain('[object')
      if (x.amount !== undefined) expect(x.amount >= 0 && Number.isFinite(x.amount)).toBe(true)
    }
    disconnect()
  })
})
