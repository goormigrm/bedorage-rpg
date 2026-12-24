// 결정론적 락스텝 입력 버퍼 (2~4인). 매 틱 내 입력을 미래 틱(t + delay)에 넣고 모두에게 보낸다.
// 최근 8틱 입력을 한 패킷에 중복 전송해 손실을 흡수한다. 누구 하나라도 입력이 없는 틱은 진행하지 않는다(스톨).
// 이탈한 사람은 drop() 으로 표시하면 그 사람 입력은 빈 입력으로 간주한다.
// **봇 자리**(P2P 방을 봇으로 채움, 2026-09-05): 호스트(0번)가 봇 입력을 만들어 자리 패킷(첫 바이트 0xFF + 자리 번호)으로
// 보낸다. 모두가 같은 입력으로 같은 봇을 돌리므로 결정론이 지켜지고, 리싱크가 있어도 봇 기억이 어긋날 일이 없다
// (각자 봇을 굴리면 리싱크 뒤 봇의 기억(표적·조준)이 피어마다 달라져 다시 어긋난다).
// **되받기**(2026-12-22): 손님 둘이 서로 붙지 못했으면(공유기 · 회사망) 호스트가 한쪽의 입력을 자리 패킷(0xFE + 자리 번호)으로 다른 쪽에
// 넘겨준다 — 넷이 여섯 쌍 모두 붙지 않아도 호스트와만 붙으면 판이 돈다. 직접 온 것과 되받은 것 중 먼저 온 것을 쓴다(같은 입력이다).

import { EMPTY_INPUT, INPUT_BYTES, Input, cloneInput, readInput, writeInput } from '../core/input'
import { RoomLink } from './room'

const REDUNDANCY = 8
/** 자리 패킷의 첫 바이트 (틱은 2^24 안이라 보통 패킷의 첫 바이트는 늘 이보다 작다): 봇 자리 · 되받은 사람 자리. **호스트가 보낸 것만** 받는다 */
const SEAT_BOT = 0xff
const SEAT_RELAY = 0xfe
/** 남의 입력은 이만큼(10초) 남겨 둔다 — 리싱크용. 방장은 내 것만큼(KEEP_MINE): 난입한 사람이 판을 받고 여는 동안(느린 PC 는 10초가 넘는다) 의 것을 되받아 줘야 한다 */
const KEEP_OTHERS = 600
/** 내 틱보다 이만큼(1분) 넘게 앞선 입력은 버린다 — 지난 입력은 30초치만 남으니 그 사이가 비어 어차피 못 쓴다 */
const AHEAD_MAX = 3600
/** 나간 사람 자리에 봇이 다시 앉으면 이만큼(0.7초)은 가만히 있는다 — 호스트가 첫 봇 입력을 만들어 모두에게 닿을 때까지 아무도 기다리지 않게 */
const BOT_SETTLE = 40
/** 내 입력은 이만큼(30초) 남겨 둔다 — 늦게 붙는 피어에게 몰아 보내기 위해 */
const KEEP_MINE = 1800

const wireBuf = new DataView(new ArrayBuffer(INPUT_BYTES))
/**
 * 입력을 **전선에 실리는 모양 그대로** (2026-11-12 버그 검사): 내 판은 내가 만든 입력을, 남의 판은 10바이트로 줄인 입력을 쓴다 —
 * 바이트에 안 담기는 값(명령 인자 255 초과 · 조준 1023 초과)이 있으면 내 판만 달라져 어긋난다(줍기 명령의 전리품 번호가 그랬다).
 * 내 것도 한 번 싣고 풀어서 쓴다
 */
export function wireInput(i: Input): Input {
  writeInput(wireBuf, 0, i)
  return readInput(wireBuf, 0)
}

/**
 * 핑에 맞는 입력 지연(틱). 내 입력은 상대가 그 틱을 돌기 전에 닿아야 한다 — 한쪽 길(왕복의 절반)에 여유 3틱(흔들림 · 16ms 타이머 어긋남).
 * 방에 나 혼자면(손님을 기다리는 방장) 기다릴 상대가 없으니 가장 짧게. 상한 12틱(0.2초) — 그보다 느린 망은 판이 느려지는 쪽이 낫다(조작이 너무 늦다)
 */
export function wantDelay(peers: number, rttMs: number): number {
  if (peers <= 0) return 2
  return Math.max(4, Math.min(12, Math.ceil(rttMs / 2 / 16.7) + 3))
}

export class Lockstep {
  /** 플레이어별 틱 → 입력 */
  private inputs: Map<number, Input>[] = []
  /**
   * 봇이 앉은 자리에 난입하는 사람의 입력 (2026-12-22 — 방 봇도 자리를 내준다). 앉는 틱까지 그 자리의 입력은 호스트가 보내는 봇 것이다 —
   * 같은 자리 · 같은 틱에 두 입력이 섞이면 사람마다 다른 것을 써 어긋나므로 따로 모았다가 앉을 때 넘겨받는다(activate)
   */
  private coming: Map<number, Input>[] = []
  /** 이 틱부터 그 자리는 빈 입력으로 친다 — 기다리지 않는다 (Infinity = 앉아 있다 · 0 = 처음부터) */
  private emptyFrom: number[] = []
  /** 이 자리에서 패킷을 하나라도 받았는가 (난입자를 판에 넣기 전에 회선이 진짜 뚫렸는지 본다) */
  private heard: boolean[] = []
  /** 자리별로 받은 가장 앞선 틱 (난입자가 판을 따라잡았는지 본다) */
  private latestOf: number[] = []
  /** 봇 자리 — 호스트가 입력을 대신 보낸다 */
  private bots: boolean[] = []
  /** 호스트: 봇이 이 틱 앞까지만 움직인다 (난입한 사람이 앉는 틱 — endBot) */
  private botUntil: number[] = []
  latestRemoteTick = -1

  /** 입력 지연(틱) — 게임 중에도 핑에 맞춰 바뀐다 (setDelay). 사람마다 달라도 된다: 저마다 "내 입력을 몇 틱 뒤에 쓸지" 일 뿐이다 */
  delay: number

  constructor(
    private link: RoomLink,
    delay: number,
    private me: number,
    /** 피어 id → 플레이어 인덱스 */
    private peerIndex: Map<string, number>,
    count: number,
    /** 시작 틱. 재접속으로 경기 도중에 합류하면 0 이 아니다 */
    private startTick = 0,
  ) {
    this.delay = delay
    for (let i = 0; i < count; i++) {
      const m = new Map<number, Input>()
      // 처음 delay 틱은 아직 아무도 입력을 못 보냈으므로 빈 입력으로 채운다 — **판을 처음부터 같이 시작할 때만**.
      // 도중에 들어온 사람(난입 · startTick > 0)이 이렇게 채우면, 그 틱에 남들이 실제로 누른 입력(곧 몰아 받는다)을 버리고 빈 입력으로
      // 돌려 들어오자마자 판이 어긋났다 (2026-11-12 멀티 계측: 방장이 걷는 중에 난입하면 리싱크 1번 — 판 200 KB 를 한 번 더 받았다)
      if (startTick === 0) for (let t = 0; t < delay; t++) m.set(t, cloneInput(EMPTY_INPUT))
      this.inputs.push(m)
      this.coming.push(new Map())
      this.emptyFrom.push(Infinity)
      this.botUntil.push(Infinity)
      this.heard.push(false)
      this.latestOf.push(-1)
      this.bots.push(false)
    }
    link.onInput((buf, from) => this.receive(buf, from))
  }

  /** 틱 t 에서 샘플한 입력을 t+delay 에 배정하고 전송. 그 틱에 이미 입력이 있으면(상대 입력을 기다리며 같은 틱을 다시 돎) 버리고 false */
  pushLocal(t: number, input: Input): boolean {
    const target = t + this.delay
    const fresh = this.put(this.human(this.me), target, input)
    // 지연을 막 줄였으면 target 이 이미 보낸 틱보다 뒤일 수 있다 — 보내는 것은 늘 가장 앞선 틱부터 (겹쳐 싣는 창이 뒤로 가지 않게)
    this.send(Math.max(target, this.latestLocal))
    return fresh
  }

  /** 그 자리 **사람**의 입력이 쌓이는 곳: 봇이 아직 앉아 있으면 따로(coming) */
  private human(idx: number): Map<number, Input> {
    return this.bots[idx] ? this.coming[idx] : this.inputs[idx]
  }

  /**
   * m(한 자리의 줄)의 target 틱에 입력을 넣는다 (이미 있으면 false). 지연을 한 틱 늘린 직후에는 target 앞 틱이 비어 있다 —
   * 같은 이동 · 버튼으로 메운다(명령은 한 번만 가야 하니 뺀다). 비워 두면 그 틱에서 모두가 영영 기다린다
   */
  private put(m: Map<number, Input>, target: number, input: Input): boolean {
    if (m.has(target)) return false
    const w = wireInput(input)
    let g = target - 1
    while (g > target - REDUNDANCY && g >= this.startTick && !m.has(g)) g--
    if (m.has(g)) for (let k = g + 1; k < target; k++) m.set(k, { ...w, cmd: 0, arg: 0 })
    m.set(target, w)
    return true
  }

  /**
   * 입력 지연을 n 쪽으로 바꾼다 (세션이 핑을 보고 부른다). 올릴 때는 한 번에(겹쳐 싣는 창 안에서 — 건너뛴 틱은 put 이 메운다),
   * 내릴 때는 한 틱씩: 다음 입력 하나가 이미 보낸 틱과 겹쳐 버려진다(pushLocal 이 false — 세션이 명령을 되돌려 넣는다).
   * 판의 결과는 "어느 틱에 어떤 입력" 뿐이라 모두에게 같다 — 따로 알릴 것이 없다
   */
  setDelay(n: number): void {
    const want = Math.max(1, Math.min(30, Math.round(n)))
    this.delay = want > this.delay ? Math.min(want, this.delay + REDUNDANCY - 2) : Math.max(want, this.delay - 1)
  }

  /** 내가 보낸 가장 앞선 틱 · 봇 자리마다 보낸 가장 앞선 틱 */
  private latestLocal = -1
  private latestBot: number[] = []

  private send(latest: number): void {
    this.latestLocal = Math.max(this.latestLocal, latest)
    this.link.sendInput(this.pack(this.human(this.me), latest, Math.min(REDUNDANCY, latest - this.startTick + 1)))
  }

  /** 이 자리는 봇이다 (호스트가 입력을 대신 보낸다). 호스트·게스트 모두 표시해 둔다 */
  setBot(idx: number): void {
    if (idx >= 0 && idx < this.bots.length) this.bots[idx] = true
  }

  isBot(idx: number): boolean {
    return this.bots[idx] === true
  }

  /** 호스트: 봇 자리 idx 의 틱 t 입력을 t+delay 에 배정하고 자리 패킷으로 전송 */
  pushBot(idx: number, t: number, input: Input): void {
    if (!this.bots[idx] || this.me !== 0) return
    // 사람이 앉기로 한 틱부터는 만들지 않는다 — 마지막 것은 잃지 않게 계속 겹쳐 보낸다
    const target = Math.min(t + this.delay, this.botUntil[idx] - 1)
    this.put(this.inputs[idx], target, input)
    const latest = Math.max(target, this.latestBot[idx] ?? -1)
    this.latestBot[idx] = latest
    this.link.sendInput(this.pack(this.inputs[idx], latest, Math.min(REDUNDANCY, latest - this.startTick + 1), SEAT_BOT, idx))
  }

  /** 호스트: 봇 자리 idx 에 tick 부터 사람이 앉는다 — 그 앞까지만 봇 입력을 만든다 (joinLive 를 늦게 받은 사람이 봇 입력으로 그 틱을 지나가지 않게) */
  endBot(idx: number, tick: number): void {
    this.botUntil[idx] = tick
  }

  /** 빈 자리 idx 에 fromTick 부터 봇이 앉는다 (모두가 같은 틱에 — 봇으로 채운 방에서 난입했던 사람이 나갔을 때 · 2026-12-22) */
  seatBot(idx: number, fromTick: number): void {
    const m = this.inputs[idx]
    // 그 전은 지금까지 쓰던 대로 빈 입력 (리싱크가 지난 틱을 다시 돌릴 때도 같게)
    for (let t = Math.max(0, fromTick - KEEP_OTHERS, Math.min(this.emptyFrom[idx], fromTick)); t < fromTick + BOT_SETTLE; t++) m.set(t, cloneInput(EMPTY_INPUT))
    this.emptyFrom[idx] = Infinity
    this.bots[idx] = true
    this.botUntil[idx] = Infinity
    this.latestBot[idx] = fromTick + BOT_SETTLE - 1
    this.forgetComing(idx)
  }

  /** 난입하려던 사람이 못 앉았다 — 모아 둔 입력을 버린다 (봇이 앉아 있으면 봇이 그대로 이어 간다) */
  forgetComing(idx: number): void {
    this.coming[idx].clear()
    this.heard[idx] = false
    this.latestOf[idx] = -1
  }

  /**
   * latest 부터 거슬러 count 틱의 입력을 한 패킷으로.
   * 내 자리는 [latest u32][count u8][입력…], 자리 패킷(봇 · 되받기)은 앞에 [표식][자리 u8] 를 붙인다
   */
  private pack(src: Map<number, Input>, latest: number, count: number, mark = 0, idx = 0): Uint8Array {
    const off = mark ? 2 : 0
    const buf = new ArrayBuffer(off + 5 + count * INPUT_BYTES)
    const v = new DataView(buf)
    if (mark) {
      v.setUint8(0, mark)
      v.setUint8(1, idx)
    }
    v.setUint32(off, latest)
    v.setUint8(off + 4, count)
    for (let i = 0; i < count; i++) {
      const inp = src.get(latest - i) ?? EMPTY_INPUT
      writeInput(v, off + 5 + i * INPUT_BYTES, inp)
    }
    return new Uint8Array(buf)
  }

  /** 한 자리의 from 틱부터를 한 사람에게 몰아 보낸다 — **가진 틱만**(빈 틱을 빈 입력으로 채워 보내면 그 사람 판만 달라진다). 패킷 한 개에 최대 255틱 */
  private sendRuns(src: Map<number, Input>, from: number, peerId: string, mark = 0, idx = 0): void {
    const ticks = [...src.keys()].filter((t) => t >= from).sort((a, b) => a - b)
    for (let i = 0; i < ticks.length; ) {
      let n = 1
      while (n < 255 && ticks[i + n] === ticks[i] + n) n++
      this.link.sendInput(this.pack(src, ticks[i] + n - 1, n, mark, idx), peerId)
      i += n
    }
  }

  /**
   * 늦게 연결된 피어에게 지난 입력을 전부 몰아 보낸다.
   * 평소에는 최근 8틱만 겹쳐 보내므로, 난입자와 어떤 게스트의 연결이 8틱 넘게 늦으면
   * 그 사이 틱이 영영 비어 둘 다 멈춘다(실제 망에서는 피어마다 연결되는 시점이 다르다).
   * 메시가 완성되는 순간 이걸 부르면 그 구멍이 메워진다. since = 이 틱부터만 (오래 빈 틱을 다시 달라고 할 때)
   */
  resendTo(peerId: string, since = 0): void {
    if (this.latestLocal < 0) return
    const from = Math.max(this.startTick, since, this.latestLocal - KEEP_MINE + 1)
    this.sendRuns(this.human(this.me), from, peerId)
    if (this.me !== 0) return
    for (let i = 0; i < this.bots.length; i++) if (this.bots[i]) this.sendRuns(this.inputs[i], from, peerId, SEAT_BOT, i)
    this.resendRelayed(peerId, since)
  }

  /** 호스트: 이 손님이 직접 듣지 못하는 사람들의 지난 입력을 몰아 보낸다 (되받기를 막 시작했을 때 — 그 사이 빈 틱을 메운다) */
  resendRelayed(peerId: string, since = 0): void {
    for (const [id, idx] of this.peerIndex) if (idx !== 0 && this.link.lacking(id).includes(peerId)) this.resendSeat(idx, peerId, since)
  }

  /** 호스트: 사람 자리 idx 의 지난 입력(가지고 있는 만큼 · from 부터)을 한 손님에게 */
  resendSeat(idx: number, peerId: string, from = 0): void {
    this.sendRuns(this.human(idx), from, peerId, SEAT_RELAY, idx)
  }

  /** 자리 idx 의 입력을 from 틱부터 빈틈없이 가진 끝 틱 (하나도 없으면 from - 1) — 호스트가 나간 사람의 마지막 틱을 정할 때 */
  heldUntil(idx: number, from: number): number {
    const m = this.inputs[idx]
    let t = from
    while (m.has(t)) t++
    return t - 1
  }

  private receive(raw: Uint8Array | ArrayBuffer, from: string): void {
    const sender = this.peerIndex.get(from)
    if (sender === undefined || sender === this.me) return
    const buf = raw instanceof Uint8Array ? raw : new Uint8Array(raw)
    if (buf.byteLength < 5) return
    let idx = sender
    let off = 0
    let m = this.human(idx)
    const mark = buf[0] >= SEAT_RELAY ? buf[0] : 0
    if (mark) {
      // 자리 패킷은 호스트(0번)가 보낸 것만 믿는다 — 손댄 손님이 남의 자리 입력을 지어내지 못하게
      if (sender !== 0 || buf.byteLength < 7 || buf[1] >= this.inputs.length) return
      idx = buf[1]
      off = 2
      // 봇 것은 봇이 앉아 있는 자리만 (내가 난입하려는 자리에 아직 봇이 앉아 있으면 내 자리 번호로도 온다)
      if (mark === SEAT_BOT ? !this.bots[idx] : idx === this.me || idx === 0) return
      m = mark === SEAT_BOT ? this.inputs[idx] : this.human(idx)
    }
    const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    const latest = v.getUint32(off)
    const count = v.getUint8(off + 4)
    if (buf.byteLength < off + 5 + count * INPUT_BYTES) return
    // 터무니없이 앞선 틱을 받아 두면 "아직 온다" 로 알아 그 사람이 말없이 사라져도 영영 비우지 못한다 (session watchSilent)
    if (latest > Math.max(this.latestLocal, this.startTick) + AHEAD_MAX) return
    if (mark !== SEAT_BOT) {
      this.heard[idx] = true
      if (latest > this.latestOf[idx]) this.latestOf[idx] = latest
    }
    for (let i = 0; i < count; i++) {
      const t = latest - i
      if (t < 0 || m.has(t)) continue
      m.set(t, readInput(v, off + 5 + i * INPUT_BYTES))
    }
    if (latest > this.latestRemoteTick) this.latestRemoteTick = latest
    if (this.me === 0) this.relay(idx, buf, from)
  }

  /** 호스트: 손님에게서 온 패킷을 그 사람을 직접 듣지 못하는 손님들에게 그대로 넘긴다 (다 붙어 있으면 아무에게도 안 보낸다) */
  private relay(idx: number, buf: Uint8Array, from: string): void {
    const to = this.link.lacking(from)
    if (to.length === 0) return
    const out = new Uint8Array(buf.byteLength + 2)
    out[0] = SEAT_RELAY
    out[1] = idx
    out.set(buf, 2)
    this.link.relayInput(out, to)
  }

  /** 모두의 입력이 있는가 (이탈자는 제외) */
  hasAll(t: number): boolean {
    for (let i = 0; i < this.inputs.length; i++) {
      if (t >= this.emptyFrom[i]) continue
      if (!this.inputs[i].has(t)) return false
    }
    return true
  }

  /** 틱 t 의 입력이 아직 없는 자리들 (계측 · 진단용 — `__bd.waitingOn()`) */
  missing(t: number): number[] {
    const out: number[] = []
    for (let i = 0; i < this.inputs.length; i++) if (t < this.emptyFrom[i] && !this.inputs[i].has(t)) out.push(i)
    return out
  }

  /** 틱 t 의 입력을 플레이어 순서대로 */
  get(t: number): Input[] {
    return this.inputs.map((m, i) => (t >= this.emptyFrom[i] ? EMPTY_INPUT : (m.get(t) ?? EMPTY_INPUT)))
  }

  /**
   * 이탈: from 틱부터 그 사람 입력은 빈 입력 — 기다리지 않는다. 호스트가 정한 틱을 모두가 같이 쓴다: 저마다 "끊긴 것을 안 때" 부터
   * 비우면 마지막 몇 틱이 사람마다 달라 어긋났다 (움직이던 사람이 나가면 리싱크 한 번 — 2026-11-12 기록 · 2026-12-22 고침)
   */
  drop(idx: number, from = 0): void {
    if (idx >= 0 && idx < this.emptyFrom.length) this.emptyFrom[idx] = from
  }

  /**
   * 재접속: fromTick 부터 그 사람 입력을 다시 기다린다.
   * fromTick 이전은 빈 입력으로 메워, 이미 지나간 틱에서 멈추지 않게 한다.
   */
  rejoin(idx: number, fromTick: number): void {
    if (idx < 0 || idx >= this.emptyFrom.length) return
    this.emptyFrom[idx] = Infinity
    const m = this.inputs[idx]
    for (let t = Math.max(0, fromTick - 600); t < fromTick; t++) if (!m.has(t)) m.set(t, cloneInput(EMPTY_INPUT))
  }

  isDropped(idx: number): boolean {
    return this.emptyFrom[idx] < Infinity
  }

  heardFrom(idx: number): boolean {
    return this.heard[idx] === true
  }

  /** 그 자리에서 받은 가장 앞선 틱 (-1 = 아직 없음) */
  latestFrom(idx: number): number {
    return this.latestOf[idx] ?? -1
  }

  /** 그 자리에서 받은 가장 앞선 입력 (없으면 undefined) — 방장이 난입자의 화면이 아직 덮여 있는지(BTN_LOADING) 본다 */
  latestInput(idx: number): Input | undefined {
    return this.inputs[idx] && this.human(idx).get(this.latestOf[idx] ?? -1)
  }

  /**
   * 난입자를 fromTick 부터 판에 넣는다. rejoin 과 달리 **fromTick 이전은 전부 빈 입력으로 덮어쓴다** —
   * 난입자는 관전하는 동안에도 입력을 보내고 있었는데, 그걸 누구는 쓰고 누구는 안 쓰면 판이 어긋난다
   * (리싱크가 지난 틱을 다시 돌릴 때 특히). 모두가 같은 틱부터, 그 전은 모두 빈 입력.
   * 봇이 앉아 있던 자리면 그 전은 봇 입력 그대로 — 그 틱부터 모아 둔 사람 입력(coming)을 잇고 봇은 물러난다.
   */
  activate(idx: number, fromTick: number): void {
    if (idx < 0 || idx >= this.emptyFrom.length) return
    this.emptyFrom[idx] = Infinity
    const m = this.inputs[idx]
    if (this.bots[idx]) {
      for (const k of [...m.keys()]) if (k >= fromTick) m.delete(k)
      for (const [k, v] of this.coming[idx]) if (k >= fromTick) m.set(k, v)
      this.coming[idx].clear()
      this.bots[idx] = false
      this.botUntil[idx] = Infinity
      return
    }
    for (const k of [...m.keys()]) if (k < fromTick) m.delete(k)
    for (let t = Math.max(0, fromTick - 600); t < fromTick; t++) m.set(t, cloneInput(EMPTY_INPUT))
  }

  /** 오래된 입력 정리 (남의 것은 리싱크용으로 KEEP_OTHERS 틱, 내 것 · 방장이 든 것은 몰아 보내기용으로 KEEP_MINE 틱) */
  prune(currentTick: number): void {
    for (let i = 0; i < this.inputs.length; i++) {
      const cut = currentTick - (i === this.me || this.me === 0 || this.bots[i] ? KEEP_MINE : KEEP_OTHERS)
      if (cut <= 0) continue
      for (const m of [this.inputs[i], this.coming[i]]) for (const k of m.keys()) if (k < cut) m.delete(k)
    }
  }
}
