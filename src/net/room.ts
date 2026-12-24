// Trystero 기반 방 목록·방 생성·참가. 서버 없이 공개 Nostr 릴레이(기본)로 시그널링한다.
// - 로비: 중계기로 알리기만 한다(사람끼리 붙지 않는다 — openLobby). 호스트가 방 정보를 방송하고, 다른 사람은 목록으로 본다.
// - 게임 방(code): 호스트 + 게스트 최대 3명 (정원 MAX_PLAYERS). 풀 메시라 모두가 모두에게 보낸다 —
//   손님끼리 못 붙은 짝은 호스트가 되받아 넘겨준다(호스트와만 붙으면 된다 — 2026-12-22 lacking · relayInput · fwd).
//   방 상태(멤버 순서·준비·팀)는 호스트가 'room' 메시지로 방송하는 것이 정본이다.
// 게임 로직은 모른다. 메시지와 피어 이벤트만 다룬다.

import { joinRoom, selfId, type Room } from 'trystero'
import { CHARACTERS } from '../core/characters'
import { MAX_PLAYERS } from '../core/state'
import { sanitizeSheet, type Sheet } from '../core/items'
import { Ticker } from '../game/ticker'
import { RELAY_URLS, relayCast, withRelaySockets } from './relay'
import { selfClosingRtc } from './rtc'

/** 프로토콜이 바뀌면 올린다 (다른 버전 클라이언트와 섞이지 않게) */
// 배도라지 덕('bedorage-duck-v3')과 다른 값이어야 로비 방송·방이 섞이지 않는다 (같은 릴레이를 쓴다)
export const APP_ID = 'bedorage-rpg-v1'
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** 중계기 · 다시 붙어도 이어지는 연결은 net/relay.ts */
const joinTrystero = (roomId: string): Room => withRelaySockets(() => joinRoom({ appId: APP_ID, rtcConfig: RTC_CONFIG, rtcPolyfill: selfClosingRtc(), relayUrls: RELAY_URLS } as Parameters<typeof joinRoom>[0], roomId))

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }],
}

export type RoomMode = 'ffa' | 'teams'
export const ROOM_MODE_LABEL: Record<RoomMode, string> = { ffa: '개인전', teams: '2v2 팀전' }

export function makeRoomCode(): string {
  const bytes = new Uint8Array(6)
  crypto.getRandomValues(bytes)
  let s = ''
  for (const b of bytes) s += CODE_ALPHABET[b % CODE_ALPHABET.length]
  return s
}

// ---------- 방 목록 (로비) ----------

export interface RoomInfo {
  code: string
  hostChar: string
  /** 방장 닉네임 (없으면 캐릭터 이름으로 보여 준다). 목록에 "○○의 방" — 2026-09-06 */
  hostName?: string
  map: string
  targetKills: number
  mode: RoomMode
  /** 현재 인원 / 정원 */
  count: number
  max: number
  /** 죽음 규칙 (0 없음 · 1 소실 · 2 하드코어). 방장이 정한다 */
  deathRule?: number
  /** 난이도 (0 보통 · 1 악몽 · 2 지옥) */
  tier?: number
  /** 판 종류: dungeon(협동) · arena(투기장 PvP) */
  kind?: string
  /** 분위기 (dark · bright — game/skin.ts). 그림만 다르다 */
  skin?: string
  /** 방장의 판 번호 (2026-10-09 — 다르면 목록에서 "다른 판" · 참가 막음 · ui/update.ts). 옛 판은 없다 */
  ver?: string
  /** 방 사람들의 평균 레벨 · 평균 템 수준 (2026-09-20 — 목록에서 내게 맞는 방을 고르라고) */
  lv?: number
  gs?: number
  /** 방장의 레벨 · 레벨 제한(방장 ± lim · 0 없음) — levelBlock */
  hostLv?: number
  lim?: number
  /** 투기장 "레벨 맞춤" (모두 Lv30 + 같은 장비) — 레벨 제한이 없다 */
  even?: boolean
  /** open = 참가 가능, full = 정원 참, playing = 게임 중 */
  state: 'open' | 'full' | 'playing' | 'closed'
  /** 수신 시각 (로컬) */
  seenAt: number
  /** 방송한 사람 (중계기 열쇠 — net/relay.ts relayCast) */
  peerId: string
}

export type RoomAnnounce = Omit<RoomInfo, 'seenAt' | 'peerId'>

export interface LobbyLink {
  /** 목록이 바뀔 때마다 (만료 포함) */
  onRooms(cb: (rooms: RoomInfo[]) => void): void
  /** 호스트: 내 방 정보를 방송 (4초마다 자동 재방송 · 바뀌면 곧바로) */
  announce(info: RoomAnnounce | null): void
  onlineCount(): number
  leave(): void
}

/** 닉네임 길이 */
const LOBBY_NICK_MAX = 12
const cleanLine = (raw: unknown, max: number): string =>
  // eslint-disable-next-line no-control-regex
  typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : ''

/** 대기실 글: 여기 있다(ask = 처음 왔다 · 방장은 방을 바로 알려 달라) · 방(null = 닫음) */
type LobbyMsg = { t: 'here'; ask?: 1 } | { t: 'room'; r: RoomAnnounce | null }
/** 방 알림 간격 · 바뀌었거나 누가 새로 왔을 때의 가장 짧은 간격 · 이만큼 안 오면 목록에서 뺀다 (ms) */
const ROOM_BEAT = 4000
const ROOM_GAP = 2000
const ROOM_LOST = 13_000
/** "여기 있다" 간격: 사람이 늘면 뜸하게 — 몇 명이 와도 모두 합쳐 1초에 열 번을 넘지 않는다 */
export const hereGap = (online: number): number => Math.max(20_000, online * 100)
/** 목록에 두는 방 수 (모르는 사람이 가짜 방을 쏟아부어도) */
const ROOMS_MAX = 200

/**
 * 받은 방 정보 — 모르는 사람이 보낸 것이므로 화면에 쓰는 글자는 여기서 거른다. 이상하면 null.
 * 형도 본다 (2026-12-24): code 가 수(1234)인 방 하나면 목록 차례 매기기가 매초 예외로 끝나 **모두의 방 목록이 멈췄다** · 묶음({…})은 글로 바꾸다 예외가 난다
 */
export function cleanRoom(r: RoomAnnounce, from: string): RoomInfo | null {
  const fits = (v: unknown, re: RegExp) => typeof v === 'string' && re.test(v)
  if (!r || typeof r !== 'object' || !fits(r.code, /^[A-Z0-9]{4,12}$/) || !fits(r.hostChar, /^\w{1,24}$/) || (r.ver !== undefined && typeof r.ver !== 'string')) return null
  if (Object.values(r).some((v) => v !== null && typeof v === 'object')) return null
  if (!['open', 'full', 'playing', 'closed'].includes(r.state)) return null
  return { ...r, hostName: cleanLine(r.hostName, LOBBY_NICK_MAX), map: cleanLine(r.map, 40), seenAt: performance.now(), peerId: from }
}

/**
 * 대기실 통로. **중계기로만 알린다** (2026-12-23 방송 중 끊김): 전에는 사이트를 연 모두가 서로 WebRTC 로 붙었다(방장은 게임 중에도).
 * 방송에서 시청자가 몰리면 방장 브라우저가 그 수백 명과 이어지느라 연결 한도(500)를 넘겼고 — 200명이면 5초 — 그 뒤로는 아무도 새로 못 붙었다.
 * 이제 방장은 4초에 한 번 알리기만 하면 몇 명이 보든 똑같다. WebRTC 는 같은 게임 방 사람끼리만 (openRoom)
 */
export function openLobby(): LobbyLink {
  const rooms = new Map<string, RoomInfo>()
  /** 접속한 사람: 열쇠 → 마지막 글을 받은 때(ms) · 그 글을 보낸 시각(초) */
  const online = new Map<string, { seen: number; at: number }>()
  let mine: RoomAnnounce | null = null
  let dirty = false
  let roomAt = -1e9
  let hereAt = -1e9
  let asked = false
  let cb: ((rooms: RoomInfo[]) => void) | null = null

  const send = (m: LobbyMsg) => void cast.send(JSON.stringify(m)).catch(() => {})
  const emit = () => {
    const now = performance.now()
    for (const [k, r] of rooms) if (now - r.seenAt > ROOM_LOST || r.state === 'closed') rooms.delete(k)
    cb?.([...rooms.values()].sort((a, b) => a.code.localeCompare(b.code)))
  }
  const sendRoom = () => {
    const now = performance.now()
    if (!mine || now - roomAt < (dirty ? ROOM_GAP : ROOM_BEAT)) return
    roomAt = now
    dirty = false
    send({ t: 'room', r: mine })
  }
  const got = (text: string, from: string, at: number) => {
    const was = online.get(from)
    // 신호를 쌓아 두는 중계기가 돌려준 지난 글 (닫은 방이 되살아나지 않게)
    if (was && at < was.at) return
    const now = performance.now()
    online.set(from, { seen: now, at })
    const m = JSON.parse(text) as LobbyMsg
    if (m.t === 'here') {
      if (m.ask && mine) {
        dirty = true
        sendRoom()
      }
    } else if (m.t === 'room') {
      const r = m.r && cleanRoom(m.r, from)
      if (!r) rooms.delete(from)
      else if (rooms.has(from) || rooms.size < ROOMS_MAX) rooms.set(from, r)
      emit()
    }
  }
  // 중계기가 (다시) 붙었다: 1초 안에 여기 있다고 알리고 방을 묻는다
  const cast = relayCast(`${APP_ID}@lobby2`, got, () => {
    asked = false
    hereAt = -1e9
  })
  const beat = () => {
    const now = performance.now()
    const gap = hereGap(online.size)
    for (const [k, v] of online) if (now - v.seen > gap * 3) online.delete(k)
    if (now - hereAt > gap) {
      hereAt = now
      send(asked ? { t: 'here' } : { t: 'here', ask: 1 })
      asked = true
      dirty ||= mine !== null
    }
    sendRoom()
    emit()
  }
  // 창이 가려져도 느려지지 않는 타이머로 — 브라우저가 1분에 한 번으로 조이면 기다리던 방이 목록에서 사라진다
  const ticker = new Ticker(beat, 1000)
  ticker.start()

  return {
    onRooms(f) {
      cb = f
      emit()
    },
    announce(info) {
      if (!info && mine) send({ t: 'room', r: null })
      dirty ||= JSON.stringify(info) !== JSON.stringify(mine)
      mine = info
      sendRoom()
    },
    onlineCount() {
      return online.size + 1
    },
    leave() {
      ticker.stop()
      if (mine) send({ t: 'room', r: null })
      setTimeout(() => cast.close(), 200)
    },
  }
}

// ---------- 게임 방 ----------

/** 방 멤버. 배열 순서 = 플레이어 인덱스 (호스트가 0) */
export type Member = {
  id: string
  char: string
  ready: boolean
  team: number
  /** 닉네임 (비어 있으면 캐릭터 이름을 쓴다) */
  name: string
  /** 봇 자리 (호스트가 빈 자리를 봇으로 채웠다). 호스트가 입력을 대신 만들어 보낸다 */
  bot?: boolean
  /** 캐릭터 기록 (레벨·장비·가방) — 시작할 때 모두가 같은 기록으로 판을 만든다 */
  sheet?: Sheet
}

/**
 * 투기장 시작을 막는 까닭 (없으면 null) — 호스트의 시작과 대기실 안내가 같은 규칙을 쓴다.
 * 빈 자리를 봇으로 채우면 혼자여도 시작한다 (2026-10-17 사용자: 혼자 방 · 봇 채우기 · 준비 → "모두 준비. 시작합니다…" 에서 멈춤)
 */
/** 방 레벨 제한 (방장 레벨 ±) — 0 = 없음. 2026-10-26 사용자: "레벨이 5 이상 차이 나면 같은 방에 들어오면 안 될 것 같다" → 방 만들 때 고른다 */
export const LV_LIMITS = [5, 10, 0] as const
/** 레벨 제한으로 못 들어오는 까닭 (들어올 수 있으면 null) — 방 목록 · 대기실 방장 · 게임 중 방장이 같이 쓴다 */
export function levelBlock(hostLv: number, myLv: number, lim: number | undefined): string | null {
  if (!lim || Math.abs(myLv - hostLv) <= lim) return null
  return `레벨 ${Math.max(1, hostLv - lim)} ~ ${hostLv + lim} 캐릭터만 들어올 수 있는 방입니다 (방장 Lv ${hostLv} · 내 캐릭터 Lv ${myLv})`
}

export function arenaStartBlock(members: Member[], size: number, mode: RoomMode, botCount: number): string | null {
  const bots = Math.min(botCount, size - members.length) > 0
  if (members.length < 2 && !bots) return '상대가 있어야 시작합니다 — 기다리거나 빈 자리에 봇을 넣으세요.'
  if (mode === 'teams' && !bots && !(members.some((m) => m.team === 0) && members.some((m) => m.team === 1))) return '두 팀에 한 명씩은 있어야 시작합니다 — "팀 바꾸기" 를 누르세요.'
  return null
}

/** 빈 자리의 팀: 사람이 적은 쪽 (봇이 한쪽에 몰려 3 대 1 이 되지 않게) */
export function seatTeam(players: Member[]): number {
  const a = players.filter((p) => p.team === 0).length
  return a <= players.length - a ? 0 : 1
}

export type CtlMessage =
  /** 내 상태 (캐릭터·준비·팀). 모두에게 */
  | { t: 'hello'; char: string; ready: boolean; team: number; name: string; sheet?: Sheet; ver?: string }
  /** 호스트 → 모두: 방 상태 정본 */
  | { t: 'room'; mode: RoomMode; targetKills: number; map: string; members: Member[]; size: number; bots?: number; lim?: number; even?: boolean; deathRule?: number; tier?: number; kind?: string; skin?: string; ver?: string }
  /** 호스트 → 정원 초과로 들어온 피어 */
  | { t: 'full' }
  /** 호스트 → 모두: 시작. players 순서가 플레이어 인덱스 */
  | { t: 'start'; seed: number; targetKills: number; delay: number; map: string; scale: number; mode: RoomMode; players: Member[]; botDiff?: string; even?: boolean; deathRule?: number; tier?: number; kind?: string; skin?: string }
  /** far: 방장 → 내 입력을 되받아 넘겨주는 손님들까지 방장에게서 가장 먼 왕복(ms) — 입력 지연은 두 다리 길로 셈한다 (RoomLink.rtt) */
  | { t: 'ping'; s: number; far?: number }
  | { t: 'pong'; s: number }
  | { t: 'hash'; tick: number; h: number }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  | { t: 'resync'; tick: number; state: any }
  /** 손님 → 방장: 내가 직접 듣는 사람들 (바뀔 때마다). 여기 없는 손님의 입력 · 말은 방장이 되받아 넘겨준다 */
  | { t: 'mesh'; ids: string[] }
  /** 방장 → 손님: 서로 붙지 못한 손님 from 이 모두에게 한 말 m (RELAYED 만 · 방장이 보낸 것만 믿는다) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  | { t: 'fwd'; from: string; m: any }
  /** 호스트 → 모두: 플레이어 p 를 tick 에 제거 (이탈). 그 사람 입력은 last 틱까지만 쓴다 — 모두가 같은 틱에서 끊는다 */
  | { t: 'drop'; p: number; tick: number; last: number }
  /** 팀 신호: 같은 편에게 "여기" 를 찍는다. sim 밖(렌더 전용)이라 결정론과 무관하다 */
  | { t: 'mark'; p: number; x: number; y: number }
  /** 빠른 감정 표현 (ㅋㅋ · 굿 · 미안). sim 밖 */
  | { t: 'emote'; p: number; id: number }
  /**
   * 후원 이벤트의 이름표 (2026-09-23 — 치지직): 방송하는 사람 p 가 후원 번호 seq 를 누가 · 얼마 · 무슨 글로 보냈는지 알린다.
   * 이벤트 자체는 입력 명령(CMD_DONATE)으로 간다 — 이것은 이름 · 글(문자열)만. sim 밖
   */
  | { t: 'donate'; p: number; seq: number; nick: string; amount: number; text: string; ev: number; warn?: number }
  /** 방송 채팅 말풍선: 지역 a 의 괴물 m(없으면 -1 — 채팅 줄로)이 nick 의 글을 말한다. sim 밖 */
  | { t: 'mchat'; a: number; m: number; nick: string; text: string }
  /** 시청자 이름 괴물 (2026-09-25 방송 개선 7): 지역 a 의 괴물 m 에 채팅 "!참여" 한 시청자 nick 의 이름이 붙었다. sim 밖 */
  | { t: 'mname'; a: number; m: number; nick: string; old?: 1; crown?: 1; say?: string }
  /**
   * 방장 → 난입한 사람: 그 전에 선 시청자 비석 하나 (2026-11-13 — 이름 · 비석은 생기는 순간에만 방에 알려서, 늦게 들어온 사람 화면에는
   * 살아 있는 이름 괴물도 비석도 없었다. 살아 있는 이름 괴물은 mname 에 old 를 달아 다시 보낸다 — 알림 없이 · 👑 · 마지막 말까지). sim 밖
   */
  | { t: 'mtomb'; a: number; x: number; y: number; kind: string; nick: string; say?: string; who?: string }
  /**
   * 방장이 내보냈다 (2026-09-25 방송 개선 2). 대기실: 그 사람에게만 · 게임: 모두에게(p = 그 자리 — 나머지는 이어 오는 drop 으로 자리를 비운다).
   * 방장(대기실 호스트 · 게임 0번 자리)이 보낸 것만 듣는다
   */
  | { t: 'kick'; p?: number }
  /** 텍스트 채팅 (Enter). sim 밖 — 받는 쪽이 보낸 사람 자리 · 길이를 다시 본다 */
  | { t: 'chat'; p: number; text: string }
  /**
   * 난입 (진행 중인 방에 새로 들어가기). 순서:
   *   1. 게스트 → 호스트 joinAsk. 호스트는 자리를 잡아 두고 곧바로 resume(판 전체)을 보낸다.
   *   2. 난입자는 그 판으로 세션을 열되 **관전 상태**다 — 자기 자리는 아직 판에 없고, 모두의 락스텝도 그 자리를 기다리지 않는다.
   *   3. 난입자가 방장과 연결돼 있고 화면이 고르게 그려지면 joinReady(다른 손님과 안 붙었으면 방장이 넘겨준다 — 2026-12-22).
   *      호스트가 그 사람 입력까지 실제로 받고 있으면 joinLive 를 방송한다.
   *   4. joinLive 의 tick 에 모두가 같은 틱에 자리를 채우고, 그때부터 그 사람 입력을 기다린다.
   *   준비가 늦으면(8초) 호스트가 joinCancel 로 자리를 되돌리고 그 사람을 돌려보낸다(rejoinNo).
   * 기존 사람들은 3·4 사이에도 그 자리를 기다리지 않으므로 **난입 때문에 멈추는 일이 없다.**
   */
  | { t: 'joinAsk'; char: string; name: string; sheet?: Sheet; ver?: string }
  /** 난입자 → 호스트: 들어갈 준비가 됐다 */
  | { t: 'joinReady' }
  /**
   * 호스트 → 모두: 자리 p 에 tick 부터 사람이 들어온다. **id 는 난입자의 피어 id 다.**
   * 이게 없으면 호스트가 아닌 사람은 난입자의 입력이 누구 것인지 몰라서 통째로 버리고,
   * 그 자리 입력을 영원히 기다리다 모두가 멈춘다(2026-09-06 제보).
   * bot = 사람이 아니라 봇이 앉는다 (봇으로 채운 방에서 난입했던 사람이 나간 자리 — 2026-12-22. id 는 빈 글)
   */
  | { t: 'joinLive'; p: number; tick: number; char: string; team: number; name: string; id: string; sheet?: Sheet; bot?: 1 }
  /**
   * 호스트 → 모두: 자리 p 에 들어오기로 한 사람(id)의 배정을 물린다 (앉기 전에 나갔거나 준비가 늦었다).
   * 이게 없으면 그 자리에 유령이 소환되고 모두가 그 입력을 기다리다 멈춘다.
   */
  | { t: 'joinCancel'; p: number; id: string }
  /** 아무나 → 모두: 지난 입력을 다시 보내 달라 (난입자가 세션을 연 직후 — 그 전에 온 패킷은 받을 곳이 없었다 · from = 이 틱부터 — 오래 비었을 때) */
  | { t: 'inputsPlease'; from?: number }
  /** 호스트 → 모두: 팀전에서 누가 나가 경기를 끝낸다 (p = 나간 사람). 받은 쪽은 그 자리에서 결과를 띄운다 */
  | { t: 'abort'; p: number }
  /** 호스트 → 돌아온 사람에게만: 그 시점의 판 전체 (이걸로 이어서 시작한다) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  | { t: 'resume'; p: number; tick: number; state: any; cfg: any }
  /** 호스트 → 돌아온 사람: 자리가 없다 */
  | { t: 'rejoinNo'; why: string }
  | { t: 'rematch'; seed: number }
  | { t: 'leave' }

/** 재접속한 사람이 세션을 다시 만들 때 필요한 설정 (맵·인원·닉네임 등) */
export interface ResumeCfg {
  chars: string[]
  teams?: number[]
  names: string[]
  targetKills: number
  seed: number
  map: string
  scale: number
  delay: number
  peerIds: string[]
}

export interface RoomLink {
  code: string
  role: 'host' | 'guest'
  selfId: string
  /** 연결된 피어 id */
  peers: Set<string>
  /** 피어별 왕복 시간 */
  rtts: Map<string, number>
  /** 가장 느린 피어의 왕복 시간 — 방장을 거쳐 닿는 사람은 두 다리(나 ↔ 방장 ↔ 그 사람)를 더한 값 */
  readonly rtt: number
  /** 누적 수 (계측용) */
  readonly stats: NetStats
  /** to 를 생략하면 모두에게 */
  sendCtl(m: CtlMessage, to?: string | string[]): void
  /** to 를 주면 그 피어에게만 (늦게 연결된 피어에게 지난 입력을 몰아 보낼 때) */
  sendInput(buf: Uint8Array, to?: string): void
  /** 방장: 되받은 입력을 이 사람들에게만 (빠른 채널로 — 잃어도 다음 패킷이 겹쳐 싣는다) */
  relayInput(buf: Uint8Array, to: readonly string[]): void
  /** 방장: from 을 직접 듣지 못한다고 알려 온 손님들 (다 붙어 있으면 빈 목록 — 되받기를 하지 않는다). 손님에게는 늘 빈 목록 */
  lacking(from: string): readonly string[]
  /** 방장: 손님 id 가 직접 듣지 못하는 사람이 새로 생겼다 — 지난 입력을 몰아 보낼 때다 */
  onLack(cb: (id: string) => void): void
  /** 손님: 방장이 누구인가 (되받기를 부탁하고 · 되받은 것을 믿는 상대). 대기실에서는 방 정보를 보낸 사람, 게임에서는 0번 자리 */
  setHost(id: string): void
  /** 손님: 이 사람의 입력이 한동안 안 온다 — 연결이 살아 보여도 방장에게 되받기를 부탁한다. 다시 5초 내리 잘 오면 저절로 그만둔다 */
  suspect(id: string): void
  onCtl(cb: (m: CtlMessage, from: string) => void): void
  onInput(cb: (buf: Uint8Array, from: string) => void): void
  onPeerJoin(cb: (id: string) => void): void
  onPeerLeave(cb: (id: string) => void): void
  /** 걸어 둔 콜백을 모두 뗀다 — 같은 통로로 세션을 새로 열 때 (끊겼다 다시 들어가기 — session comeBack). 옛 세션이 남아 답하지 않게 */
  detach(): void
  leave(): void
}

export const ROOM_MAX = MAX_PLAYERS

/**
 * 입력 전용 빠른 채널 (2026-10-17 성능 · 네트워크 검토): Trystero 는 피어마다 데이터 채널을 **하나**(순서 보장 · 재전송)만 열고
 * 입력 · 제어 · 채팅 · 리싱크 상태(판 JSON 약 200 KB)를 모두 그 한 줄로 보낸다. 패킷 하나만 잃어도 재전송될 때까지 뒤 패킷이 모두
 * 기다리고(head-of-line), 큰 메시지 뒤에도 줄을 서 락스텝이 넷 모두 멈췄다. 입력은 최근 8틱을 겹쳐 보내 잃어도 되므로(lockstep.ts)
 * 순서 · 재전송 없는 채널을 따로 연다. 양쪽이 같은 번호로 미리 정해 연다(negotiated — Trystero 의 ondatachannel 에 잡히지 않는다).
 * 상대 쪽이 아직 안 열었으면 보낸 것이 사라지므로, 상대에게서 이 채널로 처음 받기 전까지는 원래 줄로도 같이 보낸다
 */
const FAST_IN_ID = 77
/**
 * 원래 줄이 막힌 사람에게 쌓아 두는 입력 (자리 넷이면 4초쯤). 넘으면 버린다 — 풀리면 그 사람이 빠진 틱을 다시 달라고 한다(game/peergone.ts).
 * Trystero 는 막힌 줄마다 기다리는 것을 끝없이 매달아, 망이 막힌 채 시청자 75명이 붙어 있자 방장 화면이 통째로 굳었다 (2026-12-23)
 */
const STUCK_MAX = 1000

/**
 * 손님끼리 직접 주고받던 말 가운데 방장이 넘겨주는 것 (2026-12-22): 채팅 · 감정 표현 · 신호 · 방송(말풍선 · 이름 괴물 · 후원 이름표).
 * 나머지는 방장과만 주고받는 말이라 넘길 까닭이 없다 — 판을 바꾸는 말(drop · resync …)은 방장이 제 이름으로 보낸 것만 듣는다
 */
const RELAYED = new Set<CtlMessage['t']>(['chat', 'emote', 'mark', 'mchat', 'mname', 'donate'])
/** 묶음이 올 수 있는 칸 — 다른 칸에 온 묶음({"toString":1})은 받는 쪽이 글 · 수로 바꾸는 순간 예외가 난다 */
const NESTED = new Set(['sheet', 'members', 'players', 'state', 'cfg', 'ids', 'm'])
const sane = (m: unknown): boolean => !!m && typeof m === 'object' && Object.entries(m).every(([k, v]) => v === null || typeof v !== 'object' || NESTED.has(k))
/** 의심한 연결을 다시 믿기까지: 1초마다 보아 이만큼 내리 입력이 왔을 때 */
const TRUST_AFTER = 5
const NOBODY: readonly string[] = []
/** 닫히는 중인 연결로 보낸 것 — 끊김은 onPeerLeave 가 처리한다 (잡지 않으면 화면에 "오류 보고" 단추가 뜬다) */
const closing = (): void => {}

/**
 * 개발용 망 흉내 (2026-11-12 멀티 최적화): 같은 PC 의 브라우저끼리는 핑이 0 이라 지연 · 손실 · 흔들림을 받는 쪽에서 만들어 넣는다.
 * 주소 인자 `?lag=75&jitter=20&loss=2` — lag = 한쪽 지연(ms · 왕복은 두 배) · jitter = 메시지마다 더하는 0 ~ 값(ms) · loss = 빠른 입력 채널의
 * 손실(%). **개발 서버에서만**(배포판에는 없다). 믿을 수 있는 줄(제어 · 큰 메시지)은 차례를 지키고, 빠른 채널은 차례가 뒤바뀔 수 있다 — 실제와 같다
 */
export function netSimFrom(search: string, dev: boolean): { lag: number; jitter: number; loss: number } | null {
  if (!dev) return null
  const q = new URLSearchParams(search)
  const n = (k: string, max: number) => Math.max(0, Math.min(max, Number(q.get(k)) || 0))
  const sim = { lag: n('lag', 2000), jitter: n('jitter', 1000), loss: n('loss', 90) }
  return sim.lag > 0 || sim.jitter > 0 || sim.loss > 0 ? sim : null
}
const NET_SIM = netSimFrom(typeof location !== 'undefined' ? location.search : '', import.meta.env?.DEV === true)

/** 방 통로의 누적 수 (멀티 계측 — `__bd.net()`): 보낸 · 받은 입력 패킷과 바이트 · 제어 메시지 수 */
export interface NetStats {
  inSent: number
  inSentBytes: number
  inRecv: number
  inRecvBytes: number
  /** 빠른 채널이 아니라 원래 줄로 나간 입력 (상대가 빠른 채널을 아직 안 열었을 때) */
  inSlow: number
  ctlSent: number
  ctlRecv: number
}

/** 우리가 나간 방 객체. Trystero 는 leave 가 끝나기 전(또는 중간에 멈추면 영영) 같은 방 id 로 옛 객체를 돌려준다 */
const leftRooms = new WeakSet<Room>()

export function openRoom(code: string, role: 'host' | 'guest'): RoomLink {
  // 탭을 닫거나 새로 고칠 때 "나간다" 를 먼저 말한다 — 말없이 끊기면 남은 사람은 연결이 끊긴 것으로 알고 돌아오길 기다린다(game/peergone.ts).
  // Trystero 도 이때 연결을 거두므로(room.js beforeunload) **그보다 먼저** 걸어야 이 말이 나간다. 게임 중에는 닫을지 묻느라 beforeunload 가
  // 여기까지 오지 않는다(main.ts) — 정말 닫히는 때(pagehide)에도 말한다
  const bye = () => link.sendCtl({ t: 'leave' })
  const BYE_ON = ['beforeunload', 'pagehide'] as const
  if (typeof window !== 'undefined') for (const ev of BYE_ON) window.addEventListener(ev, bye)
  const room: Room = joinTrystero(`room-${code}`)
  if (leftRooms.has(room)) {
    // 나간 방을 다시 받았다: 릴레이 구독·방송은 살아 있고 피어 연결은 아래 leave 가 끊어 두었으므로, 상대가 다시 제안하면 이 객체로도 붙는다.
    // (2026-09-06 사용자 제보: 나갔다가 같은 방에 난입하면 "연결되지 않았습니다" — 새로고침 전까지 재현. 원인 후보라 기록만 남긴다)
    console.warn(`[room] ${code}: Trystero 가 나갔던 방 객체를 다시 돌려줬다 (leave 미완료)`)
    leftRooms.delete(room)
  }
  const [sendCtlRaw, onCtlRaw] = room.makeAction<CtlMessage>('ctl')
  const [sendInRaw, onInRaw] = room.makeAction<Uint8Array>('in')
  const peers = new Set<string>()
  const rtts = new Map<string, number>()
  // Trystero 는 훅마다 리스너를 하나만 갖는다 (나중 등록이 덮어씀). 여기서 한 번만 등록하고 여러 콜백에 나눠 준다.
  const joinCbs: ((id: string) => void)[] = []
  const leaveCbs: ((id: string) => void)[] = []
  const ctlCbs: ((m: CtlMessage, from: string) => void)[] = []
  const inCbs: ((buf: Uint8Array, from: string) => void)[] = []
  /** 피어별 빠른 입력 채널 · 그 채널로 받은 적이 있는 피어 (FAST_IN_ID) */
  const fast = new Map<string, RTCDataChannel>()
  const fastHeard = new Set<string>()
  /** 피어별로 원래 줄에서 아직 못 나간 입력 수 (STUCK_MAX) */
  const stuck = new Map<string, number>()
  // ---- 되받기 (2026-12-22): 손님끼리 못 붙어도 방장을 거쳐 판이 돌게 ----
  const lackCbs: ((id: string) => void)[] = []
  /** 손님: 방장 · 방장이 알려 준 두 번째 다리(ms — ping far) · 연결은 있는데 입력이 안 오는 사람(내리 잘 온 초) · 그 사람 입력을 마지막으로 받은 때 */
  let hostId = ''
  let far = 0
  const suspects = new Map<string, number>()
  const lastIn = new Map<string, number>()
  /** 방장: 손님마다 직접 듣는 사람들 (알려 오기 전에는 없다 — 넘기지 않는다) */
  const mesh = new Map<string, Set<string>>()
  /** 손님: 직접 듣는 사람들을 방장에게 알린다 */
  const report = () => {
    if (role === 'guest' && peers.has(hostId)) link.sendCtl({ t: 'mesh', ids: [...peers].filter((id) => !suspects.has(id)) }, hostId)
  }
  /** 방장: 이 사람에게 핑 — 되받아 주는 사람이면 두 번째 다리도 알린다 */
  const ping = (id: string) => {
    const f = Math.max(0, ...link.lacking(id).map((g) => rtts.get(g) ?? 0))
    link.sendCtl(f > 0 ? { t: 'ping', s: performance.now(), far: f } : { t: 'ping', s: performance.now() }, id)
  }
  const onMesh = (from: string, ids: unknown) => {
    if (role !== 'host' || !Array.isArray(ids)) return
    const had = mesh.get(from)
    const now = new Set(ids.filter((x): x is string => typeof x === 'string').slice(0, 16))
    mesh.set(from, now)
    // 새로 못 듣게 된 사람이 있으면 지난 입력을 메워 주고 · 그 사람들에게 두 번째 다리를 곧바로 알린다(지연을 늘려야 한다)
    const lost = [...peers].filter((id) => id !== from && !now.has(id) && (!had || had.has(id)))
    if (lost.length === 0) return
    for (const cb of [...lackCbs]) cb(from)
    for (const id of lost) ping(id)
  }
  const stats: NetStats = { inSent: 0, inSentBytes: 0, inRecv: 0, inRecvBytes: 0, inSlow: 0, ctlSent: 0, ctlRecv: 0 }
  // 개발용 망 흉내: 받은 것을 늦게 넘긴다. 믿을 수 있는 줄은 피어마다 차례를 지킨다(앞 것보다 먼저 나가지 않는다)
  const simLast = new Map<string, number>()
  const simLater = (from: string, ordered: boolean, fn: () => void): void => {
    if (!NET_SIM) return fn()
    let at = performance.now() + NET_SIM.lag + Math.random() * NET_SIM.jitter
    if (ordered) {
      at = Math.max(at, simLast.get(from) ?? 0)
      simLast.set(from, at)
    }
    setTimeout(fn, Math.max(0, at - performance.now()))
  }
  const openFast = (id: string) => {
    if (fast.has(id)) return
    const pc = room.getPeers()[id] as RTCPeerConnection | undefined
    if (!pc || typeof pc.createDataChannel !== 'function') return
    try {
      const ch = pc.createDataChannel('bd-in', { negotiated: true, id: FAST_IN_ID, ordered: false, maxRetransmits: 0 })
      ch.binaryType = 'arraybuffer'
      ch.onmessage = (e) => {
        fastHeard.add(id)
        // 글 · 수로 만들면 그만큼 큰 메모리를 잡는다
        if (!(e.data instanceof ArrayBuffer)) return
        const buf = new Uint8Array(e.data)
        if (NET_SIM && Math.random() * 100 < NET_SIM.loss) return
        lastIn.set(id, performance.now())
        simLater(id, false, () => {
          stats.inRecv++
          stats.inRecvBytes += buf.byteLength
          for (const cb of [...inCbs]) cb(buf, id)
        })
      }
      ch.onclose = () => {
        if (fast.get(id) !== ch) return
        fast.delete(id)
        fastHeard.delete(id)
      }
      fast.set(id, ch)
    } catch {
      /* 못 열면 원래 줄로만 보낸다 */
    }
  }
  const closeFast = (id: string) => {
    const ch = fast.get(id)
    fast.delete(id)
    fastHeard.delete(id)
    try {
      ch?.close()
    } catch {
      /* 이미 닫힘 */
    }
  }

  const link: RoomLink = {
    code,
    role,
    selfId,
    peers,
    rtts,
    get rtt() {
      let m = far > 0 ? far + (rtts.get(hostId) ?? 0) : 0
      for (const [id, v] of rtts) if (!suspects.has(id)) m = Math.max(m, v)
      return m
    },
    stats,
    sendCtl(m, to) {
      stats.ctlSent++
      if (to !== undefined) {
        const list = Array.isArray(to) ? to.filter((p) => peers.has(p)) : peers.has(to) ? [to] : []
        if (list.length > 0) sendCtlRaw(m, list).catch(closing)
      } else if (peers.size > 0) {
        sendCtlRaw(m).catch(closing)
      }
    },
    sendInput(buf, to) {
      // 한 피어에게 몰아 보내는 지난 입력(최대 255틱 묶음)은 잃으면 안 되므로 원래 줄로
      if (to !== undefined) {
        if (peers.has(to)) sendInRaw(buf, to).catch(closing)
        return
      }
      link.relayInput(buf, [...peers])
    },
    relayInput(buf, to) {
      if (to.length === 0) return
      stats.inSent += to.length
      stats.inSentBytes += buf.byteLength * to.length
      let slow = 0
      for (const id of to) {
        const ch = fast.get(id)
        const open = ch !== undefined && ch.readyState === 'open'
        if (open) {
          try {
            ch.send(buf as Uint8Array<ArrayBuffer>)
          } catch {
            /* 닫히는 중 */
          }
        }
        const n = stuck.get(id) ?? 0
        if ((open && fastHeard.has(id)) || n >= STUCK_MAX) continue
        slow++
        stuck.set(id, n + 1)
        void sendInRaw(buf, id).catch(closing).finally(() => stuck.has(id) && stuck.set(id, stuck.get(id)! - 1))
      }
      stats.inSlow += slow
    },
    lacking(from) {
      if (role !== 'host' || mesh.size === 0) return NOBODY
      let out: string[] | undefined
      for (const [g, hears] of mesh) if (g !== from && peers.has(g) && !hears.has(from)) (out ??= []).push(g)
      return out ?? NOBODY
    },
    onLack(cb) {
      lackCbs.push(cb)
    },
    setHost(id) {
      if (hostId === id) return
      hostId = id
      report()
    },
    suspect(id) {
      if (role !== 'guest' || id === hostId || suspects.has(id) || !peers.has(id)) return
      suspects.set(id, 0)
      report()
    },
    onCtl(cb) {
      ctlCbs.push(cb)
    },
    onInput(cb) {
      inCbs.push(cb)
    },
    onPeerJoin(cb) {
      joinCbs.push(cb)
    },
    onPeerLeave(cb) {
      leaveCbs.push(cb)
    },
    detach() {
      for (const cbs of [joinCbs, leaveCbs, lackCbs, ctlCbs, inCbs]) cbs.length = 0
    },
    leave() {
      hostId = ''
      if (typeof window !== 'undefined') for (const ev of BYE_ON) window.removeEventListener(ev, bye)
      for (const id of [...fast.keys()]) closeFast(id)
      clearInterval(pingTimer)
      link.detach()
      leftRooms.add(room)
      const conns = Object.values(room.getPeers())
      ;(room.leave() as Promise<void>).catch(() => {})
      // 나가기 메시지가 나갈 짬(0.5초)을 주고 **연결을 직접 끊는다**. Trystero 의 leave 는 피어마다 메시지를 보낸 뒤에야 연결을 닫는데,
      // 보낼 게 밀려 있거나 죽은 피어가 남아 있으면 거기서 멈추거나 실패해 연결이 열린 채 남는다. 그러면 상대 Trystero 는 우리가 아직
      // 붙어 있는 줄 알고 같은 피어 id 의 재입장 신호를 무시한다 → 같은 방에 다시 난입하면 "연결되지 않았습니다"(2026-09-06 사용자 제보).
      // 연결이 실제로 끊기면 상대 쪽이 정리하므로, 그 뒤의 재입장은 새 연결로 붙는다
      setTimeout(() => {
        for (const pc of conns) {
          try {
            if (pc.connectionState !== 'closed') pc.close()
          } catch {
            /* 이미 닫힘 */
          }
        }
      }, 500)
    },
  }

  // 혹시 이미 붙어 있던 방(Trystero 캐시)이면 지금 있는 피어를 "방금 들어온 것" 으로 알려 준다 — 안 그러면 joinAsk 를 보낼 계기가 없다.
  // 끊긴 연결(닫는 중·실패)은 뺀다 — 죽은 피어에게 joinAsk 를 보내 봐야 답이 없고, 진짜 연결은 곧 onPeerJoin 으로 온다
  setTimeout(() => {
    for (const [id, pc] of Object.entries(room.getPeers())) {
      if (peers.has(id) || pc.connectionState !== 'connected') continue
      peers.add(id)
      openFast(id)
      report()
      for (const cb of [...joinCbs]) cb(id)
    }
  }, 0)
  room.onPeerJoin((id) => {
    peers.add(id)
    openFast(id)
    // 핑은 붙자마자 한 번 잰다 — 입력 지연을 그 사람에 맞추는 데 쓴다(기다리면 1초 타이머까지 모른다 · session tuneDelay)
    ping(id)
    report()
    for (const cb of [...joinCbs]) cb(id)
  })
  room.onPeerLeave((id) => {
    peers.delete(id)
    stuck.delete(id)
    rtts.delete(id)
    suspects.delete(id)
    mesh.delete(id)
    closeFast(id)
    report()
    for (const cb of [...leaveCbs]) cb(id)
  })
  // 방 코드를 아는 사람은 누구나 붙는다 — 이상한 글이 예외("오류 보고" 단추)나 멈춤이 되지 않게 여기서 거른다 (2026-12-24 tests/netfuzz.test.ts)
  onCtlRaw((m, from) =>
    simLater(from, true, () => {
      if (!sane(m)) return
      if (m.t === 'ping') {
        link.sendCtl({ t: 'pong', s: m.s }, from)
        if (from === hostId) far = typeof m.far === 'number' ? Math.min(2000, Math.max(0, m.far)) : 0
        return
      }
      if (m.t === 'pong') {
        // NaN 이 하나 들어가면 입력 지연도 NaN 이 돼 내 입력이 안 나가고 방 전체가 멈춘다
        const ms = typeof m.s === 'number' ? Math.round(performance.now() - m.s) : -1
        if (ms >= 0 && ms < 60_000) rtts.set(from, ms)
        return
      }
      if (m.t === 'hello' || m.t === 'joinAsk') {
        // 없는 캐릭터가 그대로 앉으면 그 틱에 모두의 판이 예외로 끝난다. 버리지 않고 고쳐 넘긴다 — 판 번호가 다른 사람에게는 까닭을 답해야 한다
        m = { ...m, char: typeof m.char === 'string' && Object.hasOwn(CHARACTERS, m.char) ? m.char : 'cheolmyeon', name: typeof m.name === 'string' ? m.name : '', sheet: m.sheet ? sanitizeSheet(m.sheet) : undefined }
      }
      stats.ctlRecv++
      if (m.t === 'mesh') return onMesh(from, m.ids)
      // 대기실: 방 정보를 보내는 사람이 방장이다 (ui/lobby.ts 와 같은 규칙) · 게임에서는 세션이 0번 자리로 정한다
      // 이미 방장을 알면 바꾸지 않는다 — 다른 손님이 게임 중에 'room' 을 보내 되받기를 가로챘다
      if (m.t === 'room' && role === 'guest' && !hostId) link.setHost(from)
      if (m.t === 'fwd') {
        // 되받은 말은 방장이 보낸 것만 — 보낸 사람 이름은 방장이 연결을 보고 적었다
        if (role !== 'guest' || from !== hostId || typeof m.from !== 'string' || !sane(m.m) || !RELAYED.has((m.m as CtlMessage).t)) return
        for (const cb of [...ctlCbs]) cb(m.m as CtlMessage, m.from)
        return
      }
      if (RELAYED.has(m.t)) {
        // 의심하는 사람의 말은 방장이 넘겨준다 — 뒤늦게 직접 온 것까지 쓰면 두 번 나온다
        if (suspects.has(from)) return
        const to = link.lacking(from)
        if (to.length > 0) link.sendCtl({ t: 'fwd', from, m }, [...to])
      }
      for (const cb of [...ctlCbs]) cb(m, from)
    }),
  )
  onInRaw((buf, from) =>
    simLater(from, true, () => {
      if (!(buf instanceof Uint8Array)) return
      stats.inRecv++
      stats.inRecvBytes += buf.byteLength
      lastIn.set(from, performance.now())
      for (const cb of [...inCbs]) cb(buf, from)
    }),
  )
  const pingTimer = setInterval(() => {
    for (const id of peers) ping(id)
    // 의심한 연결: 입력이 다시 내리 잘 오면 되받기를 그만 부탁한다
    for (const [id, n] of suspects) {
      const ok = performance.now() - (lastIn.get(id) ?? -1e9) < 500
      suspects.set(id, ok ? n + 1 : 0)
      if (ok && n + 1 >= TRUST_AFTER) {
        suspects.delete(id)
        report()
      }
    }
  }, 1000)
  return link
}
