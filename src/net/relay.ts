// 방 찾기 중계기(공개 Nostr) — 어디에 붙나 · 끊겼다 다시 붙어도 방이 계속 보이게.
//
// Trystero 0.21.8 은 중계기에 구독(REQ)을 **방에 들어갈 때 한 번만** 보낸다. 연결이 끊기면 스스로 다시 붙지만 구독은 다시 보내지 않아,
// 그 중계기로는 남의 신호를 더는 받지 못한다. 붙어 있던 곳이 모두 한 번씩 끊기면(인터넷이 잠깐 끊겼을 때 · 몇 시간 방송) 방이 목록에서
// 사라지고 방장이 새로 고칠 때까지 아무도 못 들어왔다 (2026-12-22 재현: 끊기 전 0.8초에 보이던 방이 끊긴 뒤 85초 동안 안 보였다).
// 그래서 Trystero 에게 **끊기지 않는 것처럼 보이는 연결**(RelaySocket)을 준다: 안에서 다시 붙고, 살아 있는 구독을 다시 보낸다.

/**
 * 쓰는 중계기 여덟. Trystero 기본 목록에서 앱 ID 로 뽑히던 10곳은 **신호가 실제로 오가는 곳이 넷뿐**이었다(2026-12-22 — 넷은 안 붙음 ·
 * nostromo 는 "white-list" 거절 · fountain 은 이 종류의 구독을 안 받는다). 45곳에 Trystero 와 같은 모양의 신호를 보내고 받아 보고 고른 기준:
 * 보낸 것이 모두 닿는다(1시간 남짓 여섯 번 되풀이 — nostr-01.yakihonne · fanfares.nostr1 은 두 번씩 안 붙어 뺐다) ·
 * 1초에 하나씩 1분을 보내도 거절이 없다(게임은 5초에 둘 — damus 는 여섯 번에 막혔고 notoshi 는 1분에 열) ·
 * 같은 신호를 두 번 돌려주지 않는다(ditto) · 한국에서 가깝거나, 운영자 · 있는 곳이 서로 다르다(한 곳이 죽어도 나머지로).
 * 사람마다 모두에 붙어 5초마다 알리므로 더 늘리지 않는다. 죽은 곳이 늘면 목록만 바꾸면 된다(예비: nostrelay.circum.space) — 판 번호가 다르면 어차피 같이 못 하니 옛 판과 달라도 된다
 */
export const RELAY_URLS = [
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
      if (this.readyState === 1) return
      this.readyState = 1
      this.onopen?.({})
    }
    ws.onmessage = (e) => this.onmessage?.(e)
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

/**
 * f 가 도는 동안만 `new WebSocket` 이 RelaySocket 을 만들게 한다. Trystero 는 중계기 연결을 처음 joinRoom 안에서 곧바로(기다리지 않고) 모두 만들고
 * 그 뒤로는 만들지 않는다(RelaySocket 은 닫혔다고 알리지 않으니까) → 치지직(socket.io) · 다른 연결은 늘 브라우저의 것 그대로다
 */
export function withRelaySockets<T>(f: () => T): T {
  const g = globalThis as { WebSocket?: unknown }
  const Native = globalThis.WebSocket
  g.WebSocket = class extends RelaySocket {
    constructor(url: string | URL) {
      super(url, Native)
    }
  }
  try {
    return f()
  } finally {
    g.WebSocket = Native
  }
}
