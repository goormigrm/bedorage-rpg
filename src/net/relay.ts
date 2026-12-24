// 방 찾기 중계기(공개 Nostr) — 어디에 붙나 · 끊겼다 다시 붙어도 방이 계속 보이게.
//
// Trystero 0.21.8 은 중계기에 구독(REQ)을 **방에 들어갈 때 한 번만** 보낸다. 연결이 끊기면 스스로 다시 붙지만 구독은 다시 보내지 않아,
// 그 중계기로는 남의 신호를 더는 받지 못한다. 붙어 있던 곳이 모두 한 번씩 끊기면(인터넷이 잠깐 끊겼을 때 · 몇 시간 방송) 방이 목록에서
// 사라지고 방장이 새로 고칠 때까지 아무도 못 들어왔다 (2026-12-22 재현: 끊기 전 0.8초에 보이던 방이 끊긴 뒤 85초 동안 안 보였다).
// 그래서 Trystero 에게 **끊기지 않는 것처럼 보이는 연결**(RelaySocket)을 준다: 안에서 다시 붙고, 살아 있는 구독을 다시 보낸다.

import { createEvent, subscribe } from 'trystero/nostr'

/**
 * 쓰는 중계기 여덟. Trystero 기본 목록에서 앱 ID 로 뽑히던 10곳은 **신호가 실제로 오가는 곳이 넷뿐**이었다(2026-12-22 — 넷은 안 붙음 ·
 * nostromo 는 "white-list" 거절 · fountain 은 이 종류의 구독을 안 받는다). 45곳에 Trystero 와 같은 모양의 신호를 보내고 받아 보고 고른 기준:
 * 보낸 것이 모두 닿는다(1시간 남짓 여섯 번 되풀이 — nostr-01.yakihonne · fanfares.nostr1 은 두 번씩 안 붙어 뺐다) ·
 * 1초에 하나씩 1분을 보내도 거절이 없다(게임은 5초에 둘 — damus 는 여섯 번에 막혔고 notoshi 는 1분에 열) ·
 * 같은 신호를 두 번 돌려주지 않는다(ditto) · 한국에서 가깝거나, 운영자 · 있는 곳이 서로 다르다(한 곳이 죽어도 나머지로).
 * 사람마다 모두에 붙어 5초마다 알리므로 더 늘리지 않는다. 죽은 곳이 늘면 목록만 바꾸면 된다(예비: nostrelay.circum.space) — 판 번호가 다르면 어차피 같이 못 하니 옛 판과 달라도 된다
 */
const PUBLIC = [
  // 도쿄 · 아시아 (왕복 0.1초)
  'wss://yabu.me',
  'wss://bucket.coracle.social',
  // 유럽
  'wss://nos.lol',
  'wss://nostr.sathoarder.com',
  // Cloudflare 를 거치는 곳
  'wss://relay.primal.net',
  'wss://nostr.overmind.lol',
  // 아메리카 (DigitalOcean · 코스타리카)
  'wss://relay.mostro.network',
  'wss://no.str.cr',
]
/** 이 PC 에서 연 판(localhost — 시험 · 계측)은 이 PC 의 중계기로만(tools/crowd/relay.mjs): 시험하느라 만든 방이 진짜 방 목록에 떴다 (2026-12-24) */
export const RELAY_URLS = globalThis.location?.hostname === 'localhost' ? PUBLIC.map((_, i) => `ws://localhost:7777/r${i}`) : PUBLIC

/** 다시 붙기까지 (ms): 처음 · 끝. 실패할 때마다 두 배 */
const RETRY_MIN = 2000
const RETRY_MAX = 60_000

type Listener<E> = ((e: E) => void) | null

/**
 * Trystero 가 쓰는 만큼만 흉내 낸 WebSocket (utils.js makeSocket — url · readyState · send · onopen · onmessage · onclose).
 * onclose 는 부르지 않는다 — 부르면 Trystero 가 구독 없는 새 연결을 따로 연다
 */
export class RelaySocket {
  onopen: Listener<unknown> = null
  onmessage: Listener<{ data: unknown }> = null
  onclose: Listener<unknown> = null
  /** 한 번 붙은 뒤로는 늘 1 (끊긴 사이에 보낸 구독을 Trystero 가 버리지 않게 — 여기서 들고 있다가 붙으면 보낸다) */
  readyState = 0
  readonly url: string
  /** Trystero 말고 같이 듣는 곳 (relayCast): 받은 글 · 붙을 때마다 */
  taps: { got(data: unknown): void; up(): void }[] = []
  /** 살아 있는 구독: 번호 → REQ 글 */
  private subs = new Map<string, string>()
  private ws!: WebSocket
  private retry = RETRY_MIN

  constructor(url: string | URL, private Native: typeof WebSocket) {
    this.url = String(url)
    this.dial()
  }

  private dial(): void {
    const ws = new this.Native(this.url)
    this.ws = ws
    ws.onopen = () => {
      this.retry = RETRY_MIN
      for (const [id, req] of this.subs) ws.send(refresh(id, req))
      for (const t of this.taps) t.up()
      if (this.readyState === 1) return
      this.readyState = 1
      this.onopen?.({})
    }
    ws.onmessage = (e) => {
      this.onmessage?.(e)
      for (const t of this.taps) t.got(e.data)
    }
    ws.onclose = () => {
      setTimeout(() => this.dial(), this.retry)
      this.retry = Math.min(this.retry * 2, RETRY_MAX)
    }
  }

  send(data: string): void {
    // 신호(EVENT)는 끊긴 사이에 버린다 — Trystero 가 5초마다 다시 알린다. 구독만 기억한다
    if (data.startsWith('["REQ"')) this.subs.set(subId(data), data)
    else if (data.startsWith('["CLOSE"')) this.subs.delete(subId(data))
    if (this.ws.readyState === 1) this.ws.send(data)
  }
}

const subId = (frame: string): string => String((JSON.parse(frame) as unknown[])[1])

/**
 * 다시 보내는 구독은 1분 전부터의 신호만 — 처음 구독한 때부터면 신호를 쌓아 두는 중계기가 몇 시간 치(이미 나간 사람들)를 돌려준다.
 * 1분은 시계가 조금 빠른 PC 몫: 중계기는 보낸 쪽 시각이 이보다 이른 신호를 거른다
 */
function refresh(id: string, req: string): string {
  const filter = (JSON.parse(req) as [string, string, Record<string, unknown>])[2]
  return JSON.stringify(['REQ', id, { ...filter, since: Math.floor(Date.now() / 1000) - 60 }])
}

/** 중계기마다 연결 하나 — 대기실(relayCast)과 게임 방(Trystero)이 같이 쓴다 */
const pool = new Map<string, RelaySocket>()
function pooled(url: string, Native: typeof WebSocket): RelaySocket {
  let s = pool.get(url)
  if (!s) pool.set(url, (s = new RelaySocket(url, Native)))
  return s
}

/**
 * f 가 도는 동안만 `new WebSocket` 이 RelaySocket 을 만들게 한다. Trystero 는 중계기 연결을 처음 joinRoom 안에서 곧바로(기다리지 않고) 모두 만들고
 * 그 뒤로는 만들지 않는다(RelaySocket 은 닫혔다고 알리지 않으니까) → 치지직(socket.io) · 다른 연결은 늘 브라우저의 것 그대로다
 */
export function withRelaySockets<T>(f: () => T): T {
  const g = globalThis as { WebSocket?: unknown }
  const Native = globalThis.WebSocket
  g.WebSocket = class {
    constructor(url: string | URL) {
      const s = pooled(String(url), Native)
      // 대기실이 먼저 붙여 둔 연결이면 onopen 을 걸고 난 뒤에 "붙었다" 를 알린다
      if (s.readyState === 1) queueMicrotask(() => s.onopen?.({}))
      return s
    }
  }
  try {
    return f()
  } finally {
    g.WebSocket = Native
  }
}

/** 받은 글 하나의 끝 길이 (암호로 싼 뒤) — 모르는 사람이 보낸 큰 글은 풀지 않는다 */
const CAST_MAX = 6000
/** 같은 글은 중계기마다 한 번씩 온다 — 이만큼의 번호를 기억해 한 번만 넘긴다 */
const SEEN_MAX = 4000

export interface RelayCast {
  /** 모두에게 (지금 붙어 있는 중계기로) */
  send(text: string): Promise<void>
  close(): void
}

/**
 * 모두에게 알리는 통로 (2026-12-23): 중계기를 그대로 거쳐 topic 을 듣는 모두에게 간다 — **사람끼리 WebRTC 로 붙지 않는다**.
 * from 은 보낸 쪽 열쇠(중계기가 서명을 확인한다 — 남을 흉내 낼 수 없다) · at 은 보낸 시각(초). 내가 보낸 글은 돌아오지 않는다.
 * 글은 방 이름으로 만든 열쇠로 싼다 — 게임을 받은 사람은 누구나 풀지만 공개 중계기에 닉네임 · 채팅이 그대로 남지 않는다
 */
export function relayCast(topic: string, got: (text: string, from: string, at: number) => void, up: () => void): RelayCast {
  const key = crypto.subtle
    .digest('SHA-256', new TextEncoder().encode(topic))
    .then((k) => crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['encrypt', 'decrypt']))
  const id = `cast-${Math.random().toString(36).slice(2)}`
  const seen = new Set<string>()
  const fresh = (event: string): boolean => {
    if (seen.has(event)) return false
    seen.add(event)
    if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value!)
    return true
  }
  const tap = {
    up,
    got(data: unknown) {
      void (async () => {
        const [type, sub, e] = JSON.parse(String(data)) as [string, string, { id: string; pubkey: string; created_at: number; content: string }]
        if (type !== 'EVENT' || sub !== id || typeof e?.content !== 'string' || e.content.length > CAST_MAX || !fresh(e.id)) return
        const raw = Uint8Array.from(atob(e.content), (c) => c.charCodeAt(0))
        const text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12) }, await key, raw.subarray(12))
        got(new TextDecoder().decode(text), String(e.pubkey), Number(e.created_at) || 0)
      })().catch(() => {
        /* 우리 글이 아니다 */
      })
    },
  }
  const socks = RELAY_URLS.map((u) => pooled(u, globalThis.WebSocket))
  const req = refresh(id, subscribe(id, topic))
  for (const s of socks) {
    s.taps.push(tap)
    s.send(req)
  }
  return {
    async send(text) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key, new TextEncoder().encode(text)))
      const frame = await createEvent(topic, btoa(String.fromCharCode(...iv, ...body)))
      fresh((JSON.parse(frame) as [string, { id: string }])[1].id)
      for (const s of socks) s.send(frame)
    },
    close() {
      for (const s of socks) {
        s.taps = s.taps.filter((t) => t !== tap)
        s.send(JSON.stringify(['CLOSE', id]))
      }
    },
  }
}
