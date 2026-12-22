// 중계기가 끊겼다 다시 붙어도 방이 보이게 (2026-12-22 — net/relay.ts): 진짜 Trystero 로 가짜 WebSocket 을 쓰며 구독이 다시 가는지 본다 ·
// 치지직(socket.io) 같은 다른 연결은 브라우저의 WebSocket 그대로인지 본다
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RELAY_URLS, RelaySocket, withRelaySockets } from '../src/net/relay'

class FakeWS {
  static all: FakeWS[] = []
  readyState = 0
  sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: ((e: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  constructor(public url: string) {
    FakeWS.all.push(this)
  }
  send(d: string) {
    this.sent.push(d)
  }
  up() {
    this.readyState = 1
    this.onopen?.()
  }
  down() {
    this.readyState = 3
    this.onclose?.()
  }
}
const make = () => new RelaySocket('wss://r', FakeWS as unknown as typeof WebSocket)
const REQ = (id: string) => JSON.stringify(['REQ', id, { kinds: [20001], since: 100, '#x': ['t-' + id] }])
const last = () => FakeWS.all[FakeWS.all.length - 1]
const reqs = (w: FakeWS) => w.sent.map((s) => JSON.parse(s)).filter((m) => m[0] === 'REQ')

describe('RelaySocket', () => {
  beforeEach(() => {
    FakeWS.all = []
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000_000)
  })
  afterEach(() => vi.useRealTimers())

  it('다시 붙으면 살아 있는 구독만 · 지금부터로 다시 보낸다', () => {
    const s = make()
    const open = vi.fn()
    s.onopen = open
    last().up()
    s.send(REQ('a'))
    s.send(REQ('b'))
    s.send(JSON.stringify(['CLOSE', 'a']))
    last().down()
    vi.advanceTimersByTime(2000)
    expect(FakeWS.all.length).toBe(2)
    last().up()
    expect(reqs(last())).toEqual([['REQ', 'b', { kinds: [20001], since: 1_000_002 - 60, '#x': ['t-b'] }]])
    // Trystero 에게는 처음 한 번만 붙은 것으로 보인다
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('끊긴 사이에 시작한 구독도 붙으면 간다 · 신호(EVENT)는 버린다', () => {
    const s = make()
    last().up()
    last().down()
    expect(s.readyState).toBe(1)
    s.send(REQ('c'))
    s.send(JSON.stringify(['EVENT', {}]))
    vi.advanceTimersByTime(2000)
    last().up()
    expect(last().sent.length).toBe(1)
    expect(reqs(last())[0][1]).toBe('c')
  })

  it('안 붙는 곳은 점점 뜸하게(끝 1분) 두드린다 · 붙으면 처음 간격으로', () => {
    make()
    for (let i = 0; i < 12; i++) {
      last().down()
      vi.advanceTimersByTime(60_000)
    }
    expect(FakeWS.all.length).toBe(13)
    last().up()
    last().down()
    vi.advanceTimersByTime(2000)
    expect(FakeWS.all.length).toBe(14)
  })
})

describe('Trystero 와 함께', () => {
  const real = globalThis.WebSocket
  beforeEach(() => {
    FakeWS.all = []
    ;(globalThis as { WebSocket: unknown }).WebSocket = FakeWS
    ;(globalThis as { RTCPeerConnection: unknown }).RTCPeerConnection = class {
      addEventListener() {}
      removeEventListener() {}
      createDataChannel() {
        return {}
      }
      close() {}
    }
  })
  afterEach(() => {
    ;(globalThis as { WebSocket: unknown }).WebSocket = real
  })

  it('방에 들어간 뒤 끊겼다 붙으면 그 방의 구독 둘이 다시 간다 · 그 뒤 다른 연결은 브라우저의 WebSocket', async () => {
    const { joinRoom } = await import('trystero')
    const room = withRelaySockets(() => joinRoom({ appId: 'test-relay', relayUrls: ['wss://one'] }, 'r1'))
    // 감싼 것은 joinRoom 이 도는 동안뿐 — 치지직 socket.io 가 여는 것은 그대로다
    expect(globalThis.WebSocket).toBe(FakeWS)
    expect(new WebSocket('wss://chzzk') instanceof RelaySocket).toBe(false)
    const first = FakeWS.all[0]
    expect(first.url).toBe('wss://one')
    first.up()
    await vi.waitFor(() => expect(reqs(first).length).toBe(2))
    first.down()
    await vi.waitFor(() => expect(FakeWS.all.filter((w) => w.url === 'wss://one').length).toBe(2), 4000)
    last().up()
    expect(reqs(last()).map((r) => r[1]).sort()).toEqual(reqs(first).map((r) => r[1]).sort())
    expect(reqs(last()).map((r) => r[2]['#x'][0]).sort()).toEqual(reqs(first).map((r) => r[2]['#x'][0]).sort())
    void room.leave()
  })

  it('중계기는 여러 곳 · 모두 wss · 겹치지 않는다', () => {
    expect(RELAY_URLS.length).toBeGreaterThanOrEqual(6)
    expect(new Set(RELAY_URLS.map((u) => new URL(u).hostname)).size).toBe(RELAY_URLS.length)
    expect(RELAY_URLS.every((u) => u.startsWith('wss://'))).toBe(true)
  })
})
