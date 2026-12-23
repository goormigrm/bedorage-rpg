// 대기실은 중계기로만 알린다 · 안 이어진 연결은 스스로 닫힌다 (2026-12-23 방송 중 끊김 — net/room.ts openLobby · net/rtc.ts)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** 작은 중계기: 구독한 모두(보낸 사람도)에게 돌려준다 */
class HubWS {
  static all: HubWS[] = []
  static events: unknown[] = []
  readyState = 1
  subs = new Map<string, { kinds: number[]; '#x': string[] }>()
  onopen: (() => void) | null = null
  onmessage: ((e: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  constructor(public url: string) {
    HubWS.all.push(this)
    setTimeout(() => this.onopen?.(), 0)
  }
  send(d: string) {
    const m = JSON.parse(d)
    if (m[0] === 'REQ') this.subs.set(m[1], m[2])
    else if (m[0] === 'CLOSE') this.subs.delete(m[1])
    else if (m[0] === 'EVENT') {
      HubWS.events.push(m[1])
      for (const w of HubWS.all) if (w.url === this.url) for (const [id, f] of w.subs) if (f.kinds.includes(m[1].kind) && f['#x'].includes(m[1].tags[0][1])) w.onmessage?.({ data: JSON.stringify(['EVENT', id, m[1]]) })
    }
  }
}
const ROOM = { code: 'ABC234', hostChar: 'muscle', hostName: '방장', map: 'town', targetKills: 0, mode: 'ffa' as const, count: 1, max: 4, state: 'open' as const }
const real = globalThis.WebSocket

describe('대기실 통로', () => {
  beforeEach(() => {
    HubWS.all = []
    HubWS.events = []
    vi.stubGlobal('WebSocket', HubWS)
    vi.stubGlobal('RTCPeerConnection', class { constructor() { throw new Error('대기실이 WebRTC 를 만들었다') } })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    globalThis.WebSocket = real
  })
  /** 브라우저 하나 (열쇠 · 중계기 연결이 따로) */
  const visit = async () => {
    vi.resetModules()
    return (await import('../src/net/room')).openLobby()
  }

  it('방 · 접속 수 · 채팅이 WebRTC 없이 오간다 · 닫으면 목록에서 빠진다', async () => {
    const host = await visit()
    host.announce(ROOM)
    const guest = await visit()
    let rooms: { code: string; hostName?: string }[] = []
    guest.onRooms((r) => (rooms = r))
    await vi.waitFor(() => expect(rooms.map((r) => r.code)).toEqual(['ABC234']), 4000)
    await vi.waitFor(() => expect([host.onlineCount(), guest.onlineCount()]).toEqual([2, 2]), 4000)
    guest.sendChat('손님1', '안녕')
    await vi.waitFor(() => expect(host.chatHistory()).toEqual([{ nick: '손님1', text: '안녕', mine: false }]), 2000)
    // 보낸 사람에게는 한 줄만 (중계기 여덟에서 돌아온 것은 버린다)
    expect(guest.chatHistory()).toEqual([{ nick: '손님1', text: '안녕', mine: true }])
    // 공개 중계기에 닉네임 · 채팅이 글자 그대로 나가지 않는다
    expect(JSON.stringify(HubWS.events)).not.toMatch(/안녕|방장|손님1|ABC234/)
    host.announce(null)
    await vi.waitFor(() => expect(rooms).toEqual([]), 2000)
    host.leave()
    guest.leave()
  }, 15000)

  it('사람이 늘어도 "여기 있다" 는 모두 합쳐 1초에 열 번까지', async () => {
    const { hereGap } = await import('../src/net/room')
    expect(hereGap(3)).toBe(20_000)
    expect(1000 / (hereGap(1000) / 1000)).toBeLessThanOrEqual(10)
  })

  it('이상한 방 정보는 버린다 (화면에 그대로 넣는 글자)', async () => {
    const { cleanRoom } = await import('../src/net/room')
    expect(cleanRoom({ ...ROOM, code: '"><img>' }, 'x')).toBeNull()
    expect(cleanRoom({ ...ROOM, hostChar: '<b>' }, 'x')).toBeNull()
    expect(cleanRoom({ ...ROOM, state: 'zzz' as never }, 'x')).toBeNull()
    expect(cleanRoom(ROOM, 'x')).toMatchObject({ code: 'ABC234', hostName: '방장', peerId: 'x' })
  })
})

describe('안 이어진 연결은 스스로 닫는다', () => {
  class FakeRTC extends EventTarget {
    connectionState = 'new'
    closed = false
    setRemoteDescription() {
      return Promise.resolve()
    }
    close() {
      this.closed = true
      this.connectionState = 'closed'
    }
    to(s: string) {
      this.connectionState = s
      this.dispatchEvent(new Event('connectionstatechange'))
    }
  }
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('RTCPeerConnection', FakeRTC)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const make = async () => new ((await import('../src/net/rtc')).selfClosingRtc()!)() as unknown as FakeRTC & RTCPeerConnection

  it('실패하면 곧바로 · 답을 받고 20초 안에 안 이어지면 닫는다', async () => {
    const a = await make()
    a.to('failed')
    expect(a.closed).toBe(true)
    const b = await make()
    void b.setRemoteDescription({ type: 'answer', sdp: '' })
    vi.advanceTimersByTime(19_000)
    expect(b.closed).toBe(false)
    vi.advanceTimersByTime(2000)
    expect(b.closed).toBe(true)
  })

  it('이어진 연결 · 미리 만들어 둔 제안은 닫지 않는다', async () => {
    const a = await make()
    void a.setRemoteDescription({ type: 'offer', sdp: '' })
    a.to('connected')
    a.to('disconnected')
    const idle = await make()
    vi.advanceTimersByTime(300_000)
    expect([a.closed, idle.closed]).toEqual([false, false])
  })

  it('시청자가 몰려도 150개까지만 연다 — 넘으면 닫힌 빈 연결을 주고, 자리가 나면 다시 연다', async () => {
    const all = []
    for (let i = 0; i < 400; i++) all.push(await make())
    const real = all.filter((c) => c instanceof FakeRTC)
    expect(real.length).toBeLessThanOrEqual(150)
    expect(all.at(-1)!.connectionState).toBe('closed')
    real[0].close()
    expect(await make()).toBeInstanceOf(FakeRTC)
    for (const c of real) c.close()
  })
})
