// 방송 연동 허브 (2026-09-23 — 치지직 채팅 · 후원). 페이지가 사는 동안 하나.
// 치지직 연결(net/chzzk.ts)이 여기로 채팅 · 후원을 넣고, 게임 세션이 받아 괴물 말풍선 · 후원 이벤트로 바꾼다.
// 세션이 없을 때(로비) 온 후원은 버리지 않고 들고 있다가 다음 판이 가져간다 — 돈을 낸 후원이 사라지면 안 된다.
// 설정 창의 "시험" 단추도 이 길로 가짜 채팅 · 후원을 넣는다(치지직 없이도 방송 전에 미리 볼 수 있게).

import { DONATE_EVENTS, DON_CAP_CHOICES, DON_CAP_DEFAULT, DonateEvent } from '../core/donate'
import { maskText, norm } from './chatfilter'

export type StreamStatus = 'off' | 'connecting' | 'on' | 'error'

export interface StreamChat {
  nick: string
  text: string
  /** 설정 창의 채팅 시험 (말할 괴물을 더 오래 기다리고, 못 띄우면 알린다) */
  test?: boolean
}
export interface StreamDonation {
  nick: string
  amount: number
  text: string
}

export interface StreamCfg {
  /** 채팅을 괴물 말풍선으로 */
  bubbles: boolean
  /** 왼쪽 아래 후원 이벤트 표 */
  table: boolean
  /** 이벤트마다 금액(원) — DONATE_EVENTS 순서. 0 = 끔 */
  amounts: number[]
  /** 페이지를 열면 저절로 다시 연결 (한 번 연결에 성공하면 켜진다) */
  auto: boolean
  /** 같은 방해 효과가 이어 붙는 한도(초 — DON_CAP_CHOICES). 2026-09-25 방송 개선 5 */
  stackMax: number
  /** 말풍선 · 후원 글 · 닉네임에서 가릴 말 (방송인이 정한다 — game/chatfilter.ts). 2026-09-25 방송 개선 3 */
  banned: string[]
  /** 주소(링크)를 [링크] 로 */
  maskLinks: boolean
  /** 같은 사람의 같은 말 · 몰아 쓰기를 말풍선에서 거른다 (후원은 거르지 않는다 — 글만 가린다) */
  antiSpam: boolean
  /** 채팅 "!참여" 한 시청자의 이름을 정예 · 우두머리 머리 위에 (2026-09-25 방송 개선 7) */
  named: boolean
  /** 보스전(막 보스와 싸우는 중)에는 방해 이벤트를 대기열에 둔다 (2026-09-26 방송 개선 3) */
  holdBoss: boolean
  /** 대기실 전체 채팅을 숨긴다 — 방 밖의 누구나 쓸 수 있어 방송 화면에 그대로 뜬다 (2026-09-26 방송 개선 4) */
  hideLobbyChat: boolean
  /** 말풍선 양 (2026-10-17 방송 개선 ③) — BUBBLE_FLOW */
  bubbleAmount: BubbleAmount
  /** 보스전(막 보스와 싸우는 중)에는 말풍선을 '적게'로 — 패턴 예고를 가리지 않게 */
  bubbleBossLess: boolean
  /** 방송 화면 글자 크기 배율 (2026-10-17 방송 개선 ⑤): 말풍선 · 후원 표 · 방송 알림 — TEXT_SCALES */
  textScale: number
  /** 채팅 합창 (2026-11-12): 여러 시청자가 같은 말을 치면 화면의 괴물들이 한꺼번에 외친다 — Chorus */
  chorus: boolean
}

export type BubbleAmount = 'few' | 'normal' | 'many'
/** 말풍선 양마다: 다음 말풍선까지 ms · 기다리는 줄 상한 · 못 띄우고 기다리는 한도 ms ('보통' = 예전 그대로) */
export const BUBBLE_FLOW: Record<BubbleAmount, { gap: number; max: number; wait: number }> = {
  few: { gap: 900, max: 4, wait: 5000 },
  normal: { gap: 300, max: 12, wait: 8000 },
  many: { gap: 150, max: 20, wait: 10000 },
}
export const TEXT_SCALES = [1, 1.25, 1.5]

/** 지금 말풍선 흐름 — 보스전 줄이기가 켜져 있고 보스전이면 '적게' */
export function bubbleFlow(c: Pick<StreamCfg, 'bubbleAmount' | 'bubbleBossLess'>, bossFight: boolean): { gap: number; max: number; wait: number } {
  return BUBBLE_FLOW[c.bubbleBossLess && bossFight ? 'few' : c.bubbleAmount]
}

/**
 * 처음 가릴 말 — 방송 화면에 그대로 뜨면 곤란한 센 욕만 (방송인이 치지직 창에서 더하고 뺀다).
 * 글자 사이에 띄어쓰기 · 숫자 · 기호를 끼워도 걸린다 (chatfilter.ts)
 */
export const DEFAULT_BANNED = ['시발', '씨발', 'ㅅㅂ', 'ㅆㅂ', '병신', 'ㅄ', 'ㅂㅅ', '개새끼', '좆', '니애미', '느금마', '애미뒤진']

const CFG_KEY = 'brpg.chzzk.cfg'
/**
 * 예전 처음 금액들 — 저장된 금액이 이 중 하나 그대로면 손대지 않은 것이라 새 처음 금액으로 바꾼다.
 * v0.44.0(1만 5천이 있던 것) · v1.8.2 까지(10만 원 지옥문 — 2026-10-22 사용자: "방송 중 최대 금액이 2만 원이었다 — 천 원 ~ 5천 원에 몬스터가 다양하게 · 지옥문 3만 원")
 */
// v1.9.0(500원 단위가 있던 것 · 이벤트 열 — 2026-10-22 사용자: "500원 단위는 없애고 1만 원 이하는 천 원마다 다양하게") — 뒤에 붙은 이벤트(총잡이 · 대행진)는 처음 값으로 채워진다
const OLD_DEFAULTS = [
  [1000, 2000, 3000, 5000, 7000, 10000, 15000, 20000, 30000, 50000],
  [1000, 2000, 3000, 5000, 7000, 10000, 20000, 30000, 50000, 100000],
  [1000, 1500, 2500, 2000, 4000, 3000, 10000, 20000, 5000, 30000],
]
const sameList = (v: unknown, list: number[]): boolean => Array.isArray(v) && v.length === list.length && v.every((a, i) => Number(a) === list[i])

export function defaultStreamCfg(): StreamCfg {
  return {
    bubbles: true,
    table: true,
    amounts: DONATE_EVENTS.map((e) => e.amount),
    auto: false,
    stackMax: DON_CAP_DEFAULT,
    banned: [...DEFAULT_BANNED],
    maskLinks: true,
    antiSpam: true,
    named: true,
    holdBoss: false,
    hideLobbyChat: false,
    bubbleAmount: 'normal',
    bubbleBossLess: false,
    textScale: 1,
    chorus: true,
  }
}

export function loadStreamCfg(): StreamCfg {
  const d = defaultStreamCfg()
  try {
    const v = JSON.parse(localStorage.getItem(CFG_KEY) ?? 'null') as Partial<StreamCfg> | null
    if (!v) return d
    if (OLD_DEFAULTS.some((o) => sameList(v.amounts, o))) v.amounts = d.amounts
    const amounts = DONATE_EVENTS.map((e, i) => {
      const a = Number(v.amounts?.[i])
      return Number.isFinite(a) && a >= 0 ? Math.round(a) : e.amount
    })
    const stackMax = DON_CAP_CHOICES.includes(Number(v.stackMax)) ? Number(v.stackMax) : d.stackMax
    // 거르기(가릴 말 · 링크 · 도배 · 대기실 채팅 숨김)는 치지직 창에서 뺐다 (2026-10-24 사용자: "방송 자체에서 거른다") — 처음 값 그대로 돈다
    return {
      bubbles: v.bubbles ?? d.bubbles,
      table: v.table ?? d.table,
      amounts,
      auto: v.auto ?? d.auto,
      stackMax,
      banned: d.banned,
      maskLinks: d.maskLinks,
      antiSpam: d.antiSpam,
      named: v.named ?? d.named,
      holdBoss: v.holdBoss ?? d.holdBoss,
      hideLobbyChat: d.hideLobbyChat,
      bubbleAmount: typeof v.bubbleAmount === 'string' && Object.hasOwn(BUBBLE_FLOW, v.bubbleAmount) ? v.bubbleAmount : d.bubbleAmount,
      bubbleBossLess: v.bubbleBossLess ?? d.bubbleBossLess,
      textScale: TEXT_SCALES.includes(Number(v.textScale)) ? Number(v.textScale) : d.textScale,
      chorus: v.chorus ?? d.chorus,
    }
  } catch {
    return d
  }
}

/** 가릴 말 목록 다듬기: 문자열만 · 앞뒤 공백 없이 · 같은 것 하나 · 한 말 20자 · 200개까지 */
export function cleanBanned(list: unknown[]): string[] {
  const out: string[] = []
  for (const w of list) {
    if (typeof w !== 'string') continue
    const t = w.trim().slice(0, 20)
    if (t && !out.includes(t)) out.push(t)
    if (out.length >= 200) break
  }
  return out
}

/**
 * 방송 화면에 뜨는 **사람들의 글 · 이름**도 가린다 (2026-09-26 방송 개선 4 — 대기실 · 방 · 게임 채팅 · 머리 위 말풍선 · 방 목록 · 이름표):
 * 시청자 글과 같은 가릴 말 목록 · 주소 가리기 (chatfilter.ts)
 */
export function maskShown(text: string): string {
  return text ? maskText(text, loadStreamCfg()) : text
}

export function saveStreamCfg(c: StreamCfg): void {
  try {
    localStorage.setItem(CFG_KEY, JSON.stringify(c))
  } catch {
    /* 저장 못 해도 이번 판은 반영된다 */
  }
}

/**
 * 금액이 넘는 것 중 가장 비싼 것 (0 원 = 끈 것은 빼고). **같은 금액이 둘 이상이면 그중 하나를 무작위로**
 * (2026-09-27 사용자: "같은 금액이면 둘 다 발동해? 하나만 랜덤으로 발동하는 게 좋겠다" — 예전에는 목록 뒤의 것만 늘 일어났다).
 * 고르는 것은 후원을 받은 방송인의 세션뿐이고 판에는 고른 번호가 명령으로 들어가므로 Math.random 이어도 모두의 판이 같다
 */
function pickByAmount<T>(list: readonly T[], amounts: readonly number[], amount: number, rnd: () => number): T | undefined {
  let bestAmt = -1
  const ties: T[] = []
  list.forEach((e, i) => {
    const a = amounts[i]
    if (!(a > 0 && amount >= a) || a < bestAmt) return
    if (a > bestAmt) {
      bestAmt = a
      ties.length = 0
    }
    ties.push(e)
  })
  if (ties.length === 0) return undefined
  return ties[Math.min(ties.length - 1, Math.floor(rnd() * ties.length))]
}

/** 이 금액이면 어떤 이벤트인가 (pickByAmount — 같은 금액이면 무작위로 하나). 없으면 undefined */
export function eventForAmount(amount: number, cfg = loadStreamCfg(), rnd: () => number = Math.random): DonateEvent | undefined {
  return pickByAmount(DONATE_EVENTS, cfg.amounts, amount, rnd)
}

/** 켠 칸 중 금액이 겹치는 금액들 (표에 🎲 — 그중 하나가 무작위로 일어난다) */
export function tiedAmounts(amounts: readonly number[]): Set<number> {
  const seen = new Set<number>()
  const tied = new Set<number>()
  for (const a of amounts) {
    if (a <= 0) continue
    if (seen.has(a)) tied.add(a)
    seen.add(a)
  }
  return tied
}

/** 표에 보일 줄: 켠 이벤트를 금액 순으로 */
export function eventRows(cfg = loadStreamCfg()): { e: DonateEvent; amount: number }[] {
  return DONATE_EVENTS.map((e, i) => ({ e, amount: cfg.amounts[i] }))
    .filter((r) => r.amount > 0)
    .sort((a, b) => a.amount - b.amount)
}

export const won = (n: number): string => `${n.toLocaleString('ko-KR')}원`

/**
 * 후원 연출의 등급(소리 · 배너 색 · 3초 예고 · 처치 배너): **기본 가격표의 금액 순** — 0 작음 · 1 큼(5천 원 ~) · 2 아주 큼(1만 원 ~).
 * 번호로 정하던 때는 10-22 금액 개편 뒤 순서가 어긋나 8천 원 시야 축소가 1천 원과 같은 옅은 연출이었다 (2026-10-25 검토).
 * 받은 금액이 아니라 공개 가격표의 기본값이다 — 방송인이 바꾼 값 · 받은 금액은 쓰지 않는다
 */
export const donTier = (ev: number): number => {
  const a = DONATE_EVENTS.find((e) => e.id === ev)?.amount ?? 0
  return a >= 10000 ? 2 : a >= 5000 ? 1 : 0
}
/** 큰 후원 예고 (2026-09-26 방송 개선 2): 큰 후원(5천 원 ~)은 3초 세고 일어난다 */
export const DON_WARN_MS = 3000
export const isBigDonation = (ev: number): boolean => donTier(ev) >= 1

/**
 * 다음에 판에 넣을 후원 (2026-09-26 방송 개선 3 — 잠깐 멈춤 · 보스전 대기): 멈춤 중에는 **방해 이벤트만** 기다리고 응원은 그대로 간다.
 * canRun 은 소환 상한 · 막 보스 하나 같은 판 조건. 없으면 -1
 */
export function nextDonation(pending: { ev: number }[], hold: boolean, canRun: (ev: number) => boolean): number {
  return pending.findIndex((d) => !hold && canRun(d.ev))
}

/** 채팅 "!참여" — 시청자 이름 괴물 추첨 후보가 된다 (말풍선으로는 띄우지 않는다) */
export const JOIN_RE = /^!\s*(참여|참가|join)$/i

/**
 * 시청자 이름 괴물 추첨 (2026-09-26 사용자: "참여는 무료인데 100명이 참여하면 선착순이야 추첨이야?" → 추첨으로).
 * 후보 = 최근 JOIN_TTL 안에 "!참여" 한 사람 모두(한 사람 한 번 — 다시 쓰면 시간만 새로). 이름 붙일 때마다 **무작위로 한 명**.
 * 최근 WIN_COOL 안에 당첨된 사람은 다른 후보가 있으면 뒤로 미룬다(한 사람만 거듭 뽑히지 않게). 뽑힌 사람은 후보에서 빠진다
 */
export const JOIN_TTL = 15 * 60_000
export const JOIN_MAX = 500
export const WIN_COOL = 10 * 60_000

export interface Joiner {
  nick: string
  at: number
}

/** 후보에 넣는다 (이미 있으면 시간만 새로 · 넘치면 가장 오래된 사람부터 뺀다) */
export function addJoiner(pool: Joiner[], nick: string, now: number): void {
  const had = pool.find((j) => j.nick === nick)
  if (had) {
    had.at = now
    return
  }
  pool.push({ nick, at: now })
  if (pool.length > JOIN_MAX) {
    let old = 0
    for (let i = 1; i < pool.length; i++) if (pool[i].at < pool[old].at) old = i
    pool.splice(old, 1)
  }
}

/** 한 명을 뽑아 후보에서 뺀다 (없으면 undefined). 오래된 후보 · 오래된 당첨 기록은 여기서 치운다 */
export function drawJoiner(pool: Joiner[], winners: Map<string, number>, now: number, rand: () => number = Math.random): string | undefined {
  for (let i = pool.length - 1; i >= 0; i--) if (now - pool[i].at >= JOIN_TTL) pool.splice(i, 1)
  for (const [nick, t] of winners) if (now - t >= WIN_COOL) winners.delete(nick)
  if (pool.length === 0) return undefined
  const fresh = pool.filter((j) => !winners.has(j.nick))
  const from = fresh.length > 0 ? fresh : pool
  const pick = from[Math.min(from.length - 1, Math.floor(rand() * from.length))]
  pool.splice(pool.indexOf(pick), 1)
  winners.set(pick.nick, now)
  return pick.nick
}

/**
 * 채팅 합창 (2026-11-12 사용자: "치지직 연동으로 사람들이 신기해할 만한 기능"): **서로 다른 시청자 CHORUS_MIN 명**이 CHORUS_WINDOW 안에
 * 같은 말(띄어쓰기 · 늘인 글자는 같게 본다 — chatfilter norm)을 치면 한 번 일어난다. 한 사람이 거듭 쳐서는 안 된다(도배로 못 일으킨다).
 * 일어나면 CHORUS_COOL 동안 쉰다 — "ㅋㅋㅋ" 가 끊이지 않는 방송에서 화면이 합창으로 덮이지 않게.
 * 들고 있는 것은 방금 몇 초의 글뿐이고(창 밖은 버린다) 몇 명이 쳤는지는 어디에도 내보내지 않는다 — 수는 수입 · 시청자 규모를 드러낸다
 */
export const CHORUS_MIN = 4
export const CHORUS_WINDOW = 6000
export const CHORUS_COOL = 20_000
/** 같은 말은 이만큼 쉰다 — 빠른 방송(분당 300)에서는 한 시간 162번 중 155번이 "ㅋ" 이라 같은 장면만 되풀이됐다 (2026-12-22 검토 F1) */
export const CHORUS_SAME = 5 * 60_000
/** 합창에 이름이 나오는 시청자 수(= 한꺼번에 말하는 괴물 · 화면을 가로지르는 줄 수)의 끝 */
export const CHORUS_VOICES = 8

/** 합창이 일어난 뒤 이 동안 같은 말을 친 사람은 그 합창에 끼어든다 (쉬는 동안이라도 — 다 같이 치는 중에 넷째까지만 나오면 서운하다) */
export const CHORUS_JOIN = 2000

export class Chorus {
  private lines: { key: string; nick: string; at: number }[] = []
  private coolUntil = 0
  /** 방금 일어난 합창: 무슨 말 · 누가 이미 나왔나 · 언제까지 끼어들 수 있나 */
  private live: { key: string; nicks: string[]; until: number } | null = null
  /** 말마다 마지막으로 합창한 때 (CHORUS_SAME) */
  private sung = new Map<string, number>()

  /**
   * 채팅 한 줄(가릴 말을 가린 뒤의 글). 합창이 이뤄졌으면 외칠 글과 같이 친 시청자들(먼저 친 차례), 아니면 null.
   * more = 방금 일어난 합창에 끼어든 한 사람 (모두 CHORUS_VOICES 명까지)
   */
  add(nick: string, text: string, now: number): { text: string; nicks: string[]; more?: boolean } | null {
    const key = norm(text)
    if (!key) return null
    if (now < this.coolUntil) {
      const l = this.live
      if (!l || l.key !== key || now >= l.until || l.nicks.length >= CHORUS_VOICES || l.nicks.includes(nick)) return null
      l.nicks.push(nick)
      return { text, nicks: [nick], more: true }
    }
    if (now - (this.sung.get(key) ?? -CHORUS_SAME) < CHORUS_SAME) return null
    this.lines = this.lines.filter((l) => now - l.at < CHORUS_WINDOW && !(l.key === key && l.nick === nick))
    this.lines.push({ key, nick, at: now })
    // 빠른 방송에서도 들고 있는 줄은 이만큼까지 (오래된 것부터 버린다)
    if (this.lines.length > 200) this.lines.shift()
    const nicks = this.lines.filter((l) => l.key === key).map((l) => l.nick)
    if (nicks.length < CHORUS_MIN) return null
    this.lines = []
    for (const [k, at] of this.sung) if (now - at >= CHORUS_SAME) this.sung.delete(k)
    this.sung.set(key, now)
    this.coolUntil = now + CHORUS_COOL
    this.live = { key, nicks, until: now + CHORUS_JOIN }
    return { text, nicks: [...nicks] }
  }
}

/**
 * 시청자 비석 (2026-11-12): 시청자 이름 괴물이 쓰러진 자리 · 이름 괴물이 사람을 쓰러뜨린 자리에 이름이 남는다 — 그 지역에 다시 와도 그대로.
 * kind 'rip' = 이름 괴물이 쓰러졌다(say = 마지막으로 한 채팅) · 'win' = 이름 괴물이 who 를 쓰러뜨렸다 · 'ran' = 이름 붙은 보물 고블린이 달아났다.
 * 자리는 sim px. 후원으로 부른 괴물은 남기지 않는다 — 지도에 쌓이면 받은 후원 수가 드러난다
 */
export interface Tomb {
  x: number
  y: number
  kind: 'rip' | 'win' | 'ran'
  nick: string
  say?: string
  who?: string
}
/** 한 지역에 남는 비석 수 (넘으면 오래된 것부터 사라진다 — 이름이 화면을 덮지 않게) */
export const TOMB_MAX = 8

/** 비석을 세운다: 거의 같은 자리(한 칸 안)에 이미 있으면 그것을 갈아 끼운다 — 글씨가 겹쳐 못 읽게 되지 않게 */
export function addTomb(list: Tomb[], t: Tomb): void {
  const near = list.findIndex((o) => Math.hypot(o.x - t.x, o.y - t.y) < 32)
  if (near >= 0) list.splice(near, 1)
  list.push(t)
  if (list.length > TOMB_MAX) list.shift()
}

/** 방 통로로 받은 비석을 다듬는다 (난입한 사람이 방장에게 받는다 — session mtomb): 모양이 틀리면 null · 글은 clean(가릴 말 · 길이)을 거친다 */
export function cleanTomb(raw: unknown, clean: (s: string) => string): Tomb | null {
  const r = raw as Partial<Tomb> | null
  if (!r || typeof r !== 'object' || !Number.isFinite(r.x) || !Number.isFinite(r.y) || (r.kind !== 'rip' && r.kind !== 'win' && r.kind !== 'ran') || typeof r.nick !== 'string') return null
  const nick = clean(r.nick).slice(0, 20)
  if (!nick) return null
  const t: Tomb = { x: r.x as number, y: r.y as number, kind: r.kind, nick }
  const say = typeof r.say === 'string' ? clean(r.say) : ''
  const who = typeof r.who === 'string' ? clean(r.who).slice(0, 20) : ''
  if (say) t.say = say
  if (who) t.who = who
  return t
}

type Fn<T> = (v: T) => void

/** 아직 판에서 안 일어난 후원 이벤트 (금액은 들고 있지 않다) */
export interface DonWait {
  ev: number
  nick: string
  text: string
}
const RELOAD_KEY = 'brpg.don.wait'
/** 새로 고친 뒤 이만큼 안에 돌아와야 이어진다 (복원된 옛 탭에서 갑자기 쏟아지지 않게) */
const RELOAD_KEEP_MS = 15 * 60_000

/**
 * 게임 밖(로비 · 불러오는 중)에서 받은 후원 · 게임을 나갈 때 남은 후원을 들고 있는 한도.
 * 30 → 200 (2026-09-27 — 분당 2 ~ 3건이면 로비에서 10분만 있어도 30건을 넘어 오래된 것부터 버려졌다 · 게임 대기열 상한과 같게)
 */
export const HELD_MAX = 200

class StreamHub {
  status: StreamStatus = 'off'
  detail = ''
  /** 시험 단추를 눌렀나 (그러면 치지직이 없어도 표를 보여 준다) */
  tried = false
  /**
   * 방해 이벤트 잠깐 멈춤 (2026-09-26 방송 개선 3 — 치지직 창 · P 키). 받은 후원은 버리지 않고 대기열에 두었다가 풀면 차례로.
   * 페이지를 새로 열면 풀린다(저장하지 않는다 — 멈춘 것을 잊고 방송을 이어 가지 않게)
   */
  hold = false
  // 받은 채팅 · 후원의 **개수 · 합계 · 목록은 모으지 않는다** (2026-09-23 사용자: "후원 합계는 수입의 전체 수준을 알 수 있으니
  // 절대 표시되지 않게 — 받은 채팅 · 후원 숫자 · 합계 내역은 나타내지 않도록"). 모으지 않으면 어디에도 샐 수 없다.
  private actFns = new Set<() => void>()
  private statusFns = new Set<Fn<StreamStatus>>()
  private chatFns = new Set<Fn<StreamChat>>()
  private donFns = new Set<Fn<StreamDonation>>()
  /** 받을 세션이 없을 때 온 후원 (다음 판이 가져간다) */
  private held: StreamDonation[] = []
  private kept: DonWait[] = []

  /** 표 · 말풍선을 쓸 때인가 (연결됐거나 시험 중) */
  get live(): boolean {
    return this.status === 'on' || this.status === 'connecting' || this.tried
  }

  setStatus(s: StreamStatus, detail = ''): void {
    this.status = s
    this.detail = detail
    for (const f of [...this.statusFns]) f(s)
  }

  onStatus(f: Fn<StreamStatus>): () => void {
    this.statusFns.add(f)
    return () => this.statusFns.delete(f)
  }

  /** 채팅 · 후원이 올 때마다 (상태 단추의 불이 한 번 깜빡인다 — 숫자는 없다) */
  onActivity(f: () => void): () => void {
    this.actFns.add(f)
    return () => this.actFns.delete(f)
  }

  private note(): void {
    for (const f of [...this.actFns]) f()
  }

  /** 세션이 채팅 · 후원을 받는다. 들고 있던 후원도 이때 넘긴다. 돌려주는 함수로 그만 받는다 */
  listen(chat: Fn<StreamChat>, don: Fn<StreamDonation>): () => void {
    this.chatFns.add(chat)
    this.donFns.add(don)
    const held = this.held.splice(0)
    for (const d of held) don(d)
    return () => {
      this.chatFns.delete(chat)
      this.donFns.delete(don)
    }
  }

  /** 게임(세션)이 받고 있나 — 치지직 창의 시험 단추가 "게임 안에서 보입니다" 를 알릴 때 */
  get inGame(): boolean {
    return this.chatFns.size > 0
  }

  /**
   * 게임(세션)이 넣는다: 지금 말풍선을 띄울 수 없는 까닭 (마을 · 말풍선 끔 · 화면에 괴물 없음). 띄울 수 있으면 null.
   * 채팅 시험 단추가 누르자마자 알린다 (2026-09-24 사용자: "채팅 시험이 동작하지 않아" — 괴물이 없는 곳에서 누르면
   * 8초 기다렸다 조용히 버려서, 아무 일도 안 일어난 것처럼 보였다)
   */
  sayBlock: (() => string | null) | null = null

  /**
   * 게임(세션)이 넣는다: 시험 후원 · 채팅 · 참여를 막는 까닭 — 여럿이 하는 판에서 **방장이 아니면** 막는다
   * (2026-09-26 사용자: "악성 시청자가 같이 게임하는데 게임을 망치는 게 가능하니까"). 되면 null
   */
  testBlock: (() => string | null) | null = null

  chat(c: StreamChat): void {
    this.note()
    for (const f of [...this.chatFns]) f(c)
  }

  donation(d: StreamDonation): void {
    this.note()
    if (this.donFns.size === 0) {
      this.held.push(d)
      if (this.held.length > HELD_MAX) this.held.shift()
      return
    }
    for (const f of [...this.donFns]) f(d)
  }

  /**
   * 게임이 끝날 때(로비로 · 방이 닫힘) 아직 판에 못 넣은 후원 이벤트를 맡긴다 — 다음 게임에서 먼저 일어난다
   * (2026-09-27 — 예전에는 게임을 나가면 기다리던 후원이 사라졌다). 금액은 들고 있지 않다 — 고른 이벤트 번호 · 이름 · 글만
   */
  keep(list: DonWait[]): void {
    this.kept.push(...list)
    if (this.kept.length > HELD_MAX) this.kept.splice(0, this.kept.length - HELD_MAX)
  }

  /** 맡겨 둔 후원 이벤트를 모두 꺼낸다 (새 게임이 시작할 때 — 받은 차례대로) */
  takeKept(): DonWait[] {
    return this.kept.splice(0)
  }

  /** 게임(세션)이 넣는다: 지금 판에서 아직 못 일어난 후원 이벤트 (새로 고칠 때 적어 둔다) */
  pendingDonations: (() => DonWait[]) | null = null

  /**
   * 새로 고침(F5 · 새 판 알림)에서 기다리던 후원을 잃지 않게 이 탭에 적어 둔다 (2026-12-22 검토 F2 — 돈을 낸 후원이 사라졌다).
   * 이벤트 번호 · 이름 · 글만 — 금액 · 개수는 적지 않는다. 탭을 닫으면 같이 사라지고, 오래된 것(RELOAD_KEEP_MS)은 버린다
   */
  saveForReload(store: Storage = sessionStorage, now = Date.now()): void {
    const lobby = this.held.flatMap((d) => {
      const e = eventForAmount(d.amount)
      return e ? [{ ev: e.id, nick: d.nick, text: d.text }] : []
    })
    const list = [...this.kept, ...(this.pendingDonations?.() ?? []), ...lobby].slice(-HELD_MAX)
    try {
      if (list.length > 0) store.setItem(RELOAD_KEY, JSON.stringify({ at: now, list }))
      else store.removeItem(RELOAD_KEY)
    } catch {
      /* 저장소가 막혀 있으면 예전처럼 이번 탭에서만 */
    }
  }

  /** 새로 고치기 전에 적어 둔 것을 되찾는다 — 꺼내면서 지운다(두 번 일어나지 않게) */
  loadFromReload(store: Storage = sessionStorage, now = Date.now()): void {
    try {
      const raw = store.getItem(RELOAD_KEY)
      if (!raw) return
      store.removeItem(RELOAD_KEY)
      const d = JSON.parse(raw) as { at?: number; list?: unknown[] }
      if (!Array.isArray(d.list) || !(now - (d.at ?? 0) < RELOAD_KEEP_MS)) return
      const ok = d.list.flatMap((x) => {
        const q = x as Partial<DonWait>
        return typeof q.ev === 'number' && DONATE_EVENTS.some((e) => e.id === q.ev) && typeof q.nick === 'string' ? [{ ev: q.ev, nick: q.nick.slice(0, 40), text: String(q.text ?? '').slice(0, 200) }] : []
      })
      this.keep(ok)
    } catch {
      /* 깨진 것은 버린다 */
    }
  }

  // ---- 시험 (설정 창) ----
  private samples = ['ㅋㅋㅋㅋㅋ', '뒤에 뒤에!!', '철면님 그거 아니에요', '보스 언제 나옴?', '와 방금 컨트롤 미쳤다', '살려주세요ㅠㅠ', '가즈아아아', '이거 무슨 게임이에요?', '방금 그거 맞음?', '후원 한 번 가겠습니다']
  private nicks = ['배도라지팬', '침착한시청자', '고기바이올린', '철면수심짱', '지나가던계란', '구울사냥꾼']

  /** test = 설정 창의 채팅 시험 (소개 영상은 false — "채팅 시험" 안내가 화면에 뜨지 않게) */
  fakeChat(test = true): void {
    this.tried = true
    const r = (a: string[]) => a[Math.floor(Math.random() * a.length)]
    this.chat({ nick: r(this.nicks), text: r(this.samples), test })
  }

  /** 참여 시험: 가짜 시청자가 "!참여" (이름이 겹치지 않게 번호를 붙인다) */
  fakeJoin(): void {
    this.tried = true
    const r = (a: string[]) => a[Math.floor(Math.random() * a.length)]
    this.chat({ nick: `${r(this.nicks)}${Math.floor(Math.random() * 90) + 10}`, text: '!참여', test: true })
  }

  /** 합창 시험: 가짜 시청자 CHORUS_MIN 명이 같은 말을 친다 */
  fakeChorus(): void {
    this.tried = true
    const text = this.samples[Math.floor(Math.random() * 3)]
    for (let i = 0; i < CHORUS_MIN; i++) this.chat({ nick: this.nicks[i], text, test: true })
  }

  fakeDonation(amount: number): void {
    this.tried = true
    const r = (a: string[]) => a[Math.floor(Math.random() * a.length)]
    this.donation({ nick: r(this.nicks), amount, text: '시험 후원입니다!' })
  }
}

export const stream = new StreamHub()
if (typeof window !== 'undefined' && typeof sessionStorage !== 'undefined') {
  stream.loadFromReload()
  window.addEventListener('pagehide', () => stream.saveForReload())
}
