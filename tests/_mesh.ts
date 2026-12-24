// 여럿이 하는 방을 프로세스 하나에서 (2026-12-22): **진짜 통로(net/room.ts openRoom)와 진짜 락스텝**을 사람 수만큼 띄우고, Trystero 자리에
// 지연 · 손실 · 순서 뒤바뀜 · "이 둘은 안 붙음"을 흉내 내는 가짜 망을 끼운다. 쓰는 시험이 vi.mock('trystero', …) 로 fakeTrystero 를 건다.
// 세션(session.ts)은 화면이 있어야 떠서 여기 못 올린다 — 틱 고리 · 끊김 · 난입 처리만 같은 규칙으로 옮겨 적었다(판단은 game/peergone.ts 를 같이 쓴다)
import { vi } from 'vitest'
import { EMPTY_INPUT, Input } from '../src/core/input'
import { goneAction, stallAction } from '../src/game/peergone'
import { Lockstep, wantDelay } from '../src/net/lockstep'
import type { CtlMessage, RoomLink } from '../src/net/room'

type Room = { id: string; join: ((id: string) => void) | null; leave: ((id: string) => void) | null; on: Record<string, (d: unknown, from: string) => void>; ch: Map<string, FakeChannel> }
type FakeChannel = { readyState: string; onmessage?: (e: { data: ArrayBuffer }) => void; onclose?: () => void; send(b: Uint8Array): void; close(): void; binaryType?: string }

/** 가짜 망: 한쪽 지연 lag(ms) · 흔들림 jitter(ms) · 빠른 채널 손실 loss(0 ~ 1). 짝마다 다르게 하려면 lagOf */
export class Net {
  static cur: Net
  rooms = new Map<string, Room>()
  private linked = new Set<string>()
  /** 연결은 있는 것으로 보이는데 아무것도 안 가는 짝 (조용히 죽은 회선) */
  silent = new Set<string>()
  private lastAt = new Map<string, number>()
  bytes = new Map<string, number>()
  private seed = 7
  constructor(
    public lag = 20,
    public jitter = 0,
    public loss = 0,
    public lagOf: (a: string, b: string) => number = () => this.lag,
  ) {
    Net.cur = this
  }
  private rnd = () => ((this.seed = (Math.imul(this.seed, 1103515245) + 12345) >>> 0) / 4294967296)
  key = (a: string, b: string) => (a < b ? `${a}-${b}` : `${b}-${a}`)
  has = (a: string, b: string) => this.linked.has(this.key(a, b))
  connect(a: string, b: string) {
    this.linked.add(this.key(a, b))
    this.rooms.get(a)!.join?.(b)
    this.rooms.get(b)!.join?.(a)
  }
  /** 둘 사이를 끊는다: 이미 떠난 것은 닿고, 끊긴 것은 0.2초 뒤에 안다 (실제로는 나가기 말 · ICE 시간 초과라 더 늦다) */
  cut(a: string, b: string) {
    if (!this.linked.delete(this.key(a, b))) return
    setTimeout(() => {
      for (const [x, y] of [[a, b], [b, a]]) {
        this.rooms.get(x)!.ch.get(y)?.close()
        this.rooms.get(x)!.leave?.(y)
      }
    }, 200)
  }
  /** 믿을 수 있는 줄(순서대로 · 잃지 않음) 또는 빠른 채널(순서가 뒤바뀌고 잃는다) */
  send(from: string, to: string, fast: boolean, size: number, fn: () => void) {
    this.bytes.set(from, (this.bytes.get(from) ?? 0) + size)
    if (!this.has(from, to) || this.silent.has(this.key(from, to))) return
    if (fast && this.rnd() < this.loss) return
    let at = Date.now() + this.lagOf(from, to) + this.rnd() * this.jitter
    if (!fast) {
      const k = `${from}>${to}`
      at = Math.max(at, this.lastAt.get(k) ?? 0)
      this.lastAt.set(k, at)
    }
    setTimeout(fn, at - Date.now())
  }
}

const sizeOf = (d: unknown) => (d instanceof Uint8Array ? d.byteLength : JSON.stringify(d).length)
let nextId = ''
/** vi.mock('trystero', …) 에 넣는 것 */
export const fakeTrystero = () => ({
  selfId: 'me',
  joinRoom: () => {
    const net = Net.cur
    const r: Room = { id: nextId, join: null, leave: null, on: {}, ch: new Map() }
    net.rooms.set(r.id, r)
    const others = () => [...net.rooms.keys()].filter((k) => k !== r.id && net.has(r.id, k))
    return {
      makeAction: (name: string) => [
        (d: unknown, to?: string | string[]) => {
          const copy = d instanceof Uint8Array ? d.slice() : JSON.parse(JSON.stringify(d))
          for (const k of to === undefined ? others() : Array.isArray(to) ? to : [to]) net.send(r.id, k, false, sizeOf(d), () => net.rooms.get(k)!.on[name]?.(copy, r.id))
          return Promise.resolve()
        },
        (cb: (d: unknown, from: string) => void) => (r.on[name] = cb),
      ],
      onPeerJoin: (cb: (id: string) => void) => (r.join = cb),
      onPeerLeave: (cb: (id: string) => void) => (r.leave = cb),
      getPeers: () =>
        Object.fromEntries(
          others().map((k) => [
            k,
            {
              connectionState: 'connected',
              createDataChannel: () => {
                const c: FakeChannel = {
                  readyState: 'open',
                  send: (b) => {
                    const data = b.slice().buffer as ArrayBuffer
                    net.send(r.id, k, true, b.byteLength, () => net.rooms.get(k)!.ch.get(r.id)?.onmessage?.({ data }))
                  },
                  close() {
                    c.readyState = 'closed'
                    c.onclose?.()
                  },
                }
                r.ch.set(k, c)
                return c
              },
            },
          ]),
        ),
      leave: () => Promise.resolve(),
    }
  },
})

export const DROP_TICKS = 180
export const SILENT_MS = 12000

/** 세션의 틱 고리만 옮긴 사람 하나. 판 대신 "틱마다 어떤 입력으로 돌았나"(log)를 남긴다 — 사람끼리 log 가 같으면 판도 같다 */
export class Player {
  ls: Lockstep
  t: number
  acc = 0
  log: string[] = []
  idx = new Map<string, number>()
  dropped = new Set<number>()
  pendingDrops: { p: number; tick: number }[] = []
  pendingJoins: { p: number; tick: number; id: string; bot?: boolean }[] = []
  /** 진짜 판을 얹을 때 (tests/botseat.test.ts): 한 틱 · 자리 채움 · 자리 비움 */
  onStep: ((inputs: Input[], t: number) => void) | null = null
  onSeat: ((p: number, bot: boolean) => void) | null = null
  onDrop: ((p: number) => void) | null = null
  botInput: ((i: number, t: number) => Input) | null = null
  hostGone = false
  chat: string[] = []
  waited = 0
  private stallAt = -1
  private askAt = -1e9
  private silent: number[] = []
  private timer: ReturnType<typeof setInterval>
  private last = performance.now()
  private delayAt = 0
  /** 내가 이 틱에 누른 것 (사람마다 · 틱마다 다르게 — 뒤바뀌면 드러난다) */
  move = (t: number): number => ((t * 7 + this.me * 3) % 5) - 2
  left = false

  constructor(
    public link: RoomLink,
    public id: string,
    public me: number,
    ids: string[],
    public bots: boolean[] = [],
    start = 0,
  ) {
    ids.forEach((x, i) => x && this.idx.set(x, i))
    this.t = start
    this.ls = new Lockstep(link, 4, me, this.idx, Math.max(ids.length, bots.length), start)
    bots.forEach((b, i) => b && this.ls.setBot(i))
    if (start > 0) for (let i = 0; i < Math.max(ids.length, bots.length); i++) this.ls.rejoin(i, start)
    ids.forEach((x, i) => {
      if (!x && !bots[i]) this.empty(i)
    })
    if (me !== 0) link.setHost(ids[0])
    link.onLack((x) => this.ls.resendRelayed(x))
    link.onPeerJoin((x) => this.ls.resendTo(x))
    link.onPeerLeave((x) => this.gone(x))
    link.onCtl((m, from) => this.ctl(m, from))
    this.timer = setInterval(() => this.tick(), 16)
  }
  empty(i: number) {
    this.dropped.add(i)
    this.ls.drop(i)
  }
  /** 스스로 나간다 (session exit): 마지막 입력을 잃지 않는 줄로 한 번 더 보내고 나간다 */
  quit(net: Net) {
    for (const id of this.link.peers) this.ls.resendTo(id, this.t - 30)
    this.stop()
    for (const id of [...this.link.peers]) net.cut(this.id, id)
  }
  stop() {
    this.left = true
    clearInterval(this.timer)
  }
  private get isHost() {
    return this.me === 0
  }
  gone(id: string) {
    const idx = this.idx.get(id)
    const act = goneAction({ isHost: this.isHost, idx, pendingJoin: false, seating: this.pendingJoins.some((j) => j.p === idx), dropped: idx !== undefined && this.dropped.has(idx), teamMatch: false })
    if (act === 'hostGone') this.hostGone = true
    if (act === 'drop') this.dropSeat(idx!)
  }
  private dropSeat(idx: number) {
    if (this.dropped.has(idx)) return
    this.dropped.add(idx)
    const last = this.ls.heldUntil(idx, this.t)
    this.ls.drop(idx, last + 1)
    this.pendingDrops.push({ p: idx, tick: this.t + DROP_TICKS })
    this.link.sendCtl({ t: 'drop', p: idx, tick: this.t + DROP_TICKS, last })
    for (const id of this.link.peers) if (this.idx.get(id) !== idx) this.ls.resendSeat(idx, id, this.t - 120)
  }
  /** 방장: 난입한 사람을 지금부터 lead 틱 뒤에 앉힌다 */
  seat(id: string, p: number, lead = 40) {
    const tick = this.t + lead
    if (this.bots[p]) this.ls.endBot(p, tick)
    this.link.sendCtl({ t: 'joinLive', p, tick, char: 'chim', team: 0, name: id, id })
    this.pendingJoins.push({ p, tick, id })
    return tick
  }
  /** 방장: 빈 자리에 봇을 다시 앉힌다 (session reseatBot) */
  reseat(p: number, lead = 40) {
    const tick = this.t + lead
    this.link.sendCtl({ t: 'joinLive', p, tick, char: 'chim', team: 0, name: '', id: '', bot: 1 })
    this.pendingJoins.push({ p, tick, id: '', bot: true })
  }
  /** 난입 배정을 물린다 (session applyJoinCancel) */
  cancel(p: number) {
    if (this.bots[p]) this.ls.forgetComing(p)
    else this.ls.drop(p)
  }
  private ctl(m: CtlMessage, from: string) {
    if (m.t === 'inputsPlease') this.ls.resendTo(from, Number(m.from) || 0)
    else if (m.t === 'chat') this.chat.push(`${from}:${m.text}`)
    else if (this.idx.get(from) !== 0) return
    else if (m.t === 'drop') {
      this.dropped.add(m.p)
      this.ls.drop(m.p, m.last + 1)
      this.pendingDrops.push({ p: m.p, tick: m.tick })
    } else if (m.t === 'joinLive') {
      if (m.id && m.p !== this.me) this.idx.set(m.id, m.p)
      this.pendingJoins.push({ p: m.p, tick: m.tick, id: m.id, bot: !!m.bot })
    }
  }
  private bot = (i: number, t: number): Input => ({ ...EMPTY_INPUT, mx: ((t + i) % 3) - 1, my: 1 })
  private tick() {
    const now = performance.now()
    this.acc = Math.min(8 * 16.667, this.acc + (now - this.last))
    this.last = now
    if (now - this.delayAt >= 500) {
      this.delayAt = now
      const want = wantDelay(this.link.peers.size, this.link.rtt)
      if (want !== this.ls.delay) this.ls.setDelay(want)
    }
    const watching = this.pendingJoins.some((j) => j.p === this.me) || this.dropped.has(this.me) || this.bots[this.me]
    for (let n = 0; (this.acc >= 16.667 || (watching && this.ls.hasAll(this.t))) && n < (watching ? 16 : 4); n++) {
      const t = this.t
      this.ls.pushLocal(t, { ...EMPTY_INPUT, mx: this.move(t), aim: t & 1023 })
      if (this.isHost) for (let i = 0; i < this.bots.length; i++) if (this.bots[i]) this.ls.pushBot(i, t, (this.botInput ?? this.bot)(i, t))
      if (!this.ls.hasAll(t)) {
        if (this.stallAt < 0) this.stallAt = now
        this.waited += 16
        const act = stallAction({ isHost: this.isHost, me: this.me, missing: this.ls.missing(t), waited: now - this.stallAt, sinceAsk: now - this.askAt })
        const peer = (i: number) => [...this.idx].find(([, v]) => v === i)?.[0] ?? ''
        for (const i of act.suspect) this.link.suspect(peer(i))
        if (act.ask.length > 0) {
          this.askAt = now
          this.link.sendCtl({ t: 'inputsPlease', from: t }, [...new Set([...act.ask.map(peer), this.isHost ? '' : peer(0)])].filter(Boolean))
        }
        if (this.isHost)
          for (const i of this.ls.missing(t)) {
            this.silent[i] ??= now
            if (now - this.silent[i] > SILENT_MS) this.dropSeat(i)
          }
        this.acc = Math.min(this.acc, 16.667)
        break
      }
      this.silent.length = 0
      this.stallAt = -1
      this.log[t] = this.ls.get(t).map((i) => `${i.mx},${i.my},${i.aim}`).join('|')
      this.onStep?.(this.ls.get(t), t)
      this.t++
      for (const d of this.pendingDrops.filter((d) => d.tick <= this.t)) {
        this.pendingDrops.splice(this.pendingDrops.indexOf(d), 1)
        this.onDrop?.(d.p)
      }
      if (this.t % 60 === 0) this.ls.prune(this.t)
      for (const j of this.pendingJoins.filter((j) => j.tick <= this.t)) {
        this.pendingJoins.splice(this.pendingJoins.indexOf(j), 1)
        this.dropped.delete(j.p)
        this.bots[j.p] = !!j.bot
        for (const [id, i] of this.idx) if (i === j.p && id !== j.id) this.idx.delete(id)
        this.onSeat?.(j.p, !!j.bot)
        if (j.bot) this.ls.seatBot(j.p, j.tick)
        else this.ls.activate(j.p, j.tick)
        if (this.isHost && !j.bot && !this.link.peers.has(j.id)) this.dropSeat(j.p)
      }
      this.acc -= 16.667
    }
  }
}

/** 방 하나: ids[0] 이 방장. linked 가 거짓인 짝은 처음부터 서로 안 붙는다 · bots = 봇 자리(정원까지) · size = 정원(남는 자리는 빈 자리) */
export async function room(net: Net, ids: string[], linked: (a: string, b: string) => boolean = () => true, bots: boolean[] = [], size = Math.max(ids.length, bots.length)): Promise<{ players: Player[]; open: (id: string, role: 'host' | 'guest') => RoomLink; wire: (id: string) => void }> {
  const { openRoom } = await import('../src/net/room')
  const open = (id: string, role: 'host' | 'guest') => {
    nextId = id
    return openRoom('T' + id, role)
  }
  const links = ids.map((id, i) => open(id, i === 0 ? 'host' : 'guest'))
  const wire = (id: string) => {
    for (const k of net.rooms.keys()) if (k !== id && !net.has(id, k) && linked(id, k)) net.connect(id, k)
  }
  ids.forEach(wire)
  // 대기실처럼: 방장을 알고 · 빠른 채널로 서로 들은 뒤에 판을 연다
  links.slice(1).forEach((l) => l.setHost(ids[0]))
  await vi.advanceTimersByTimeAsync(1500)
  const seats = Array.from({ length: size }, (_, i) => ids[i] ?? '')
  return { players: links.map((l, i) => new Player(l, ids[i], i, seats, bots.slice())), open, wire }
}

/** 모두가 지나온 틱(사람마다 시작이 다를 수 있다) 가운데 서로 다른 입력으로 돈 첫 틱 (없으면 -1) */
export function diverged(ps: Player[]): number {
  const end = Math.min(...ps.map((p) => p.t))
  for (let t = 0; t < end; t++) {
    const seen = new Set(ps.map((p) => p.log[t]).filter((x) => x !== undefined))
    if (seen.size > 1) return t
  }
  return -1
}
