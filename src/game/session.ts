// 게임 세션: 혼자 하기(동료 봇) 와 협동(락스텝) 을 같은 루프로 돌린다. 렌더는 Three.js. 인원 1~4명.
// 협동: 플레이어 0 = 호스트. 호스트가 해시 비교·리싱크·이탈자 드롭 틱·난입을 정한다.

import { ACHIEVEMENTS, achievedIds } from '../core/stats'
import { BotMemory, Difficulty, DIFFICULTY_LABEL, botInput, makeBot } from '../core/bot'
import { botSheet, botSpendCmd, evenSheet, gearLevelOf } from '../core/botsheet'
import { CHARACTERS, CHARACTER_LIST, CharacterId, displayNames } from '../core/characters'
import { BTN_LOADING, BTN_SKILL1, BTN_SKILL2, BTN_SKILL3, BTN_SKILL4, CMD_AUTOPICK, CMD_PICK, CMD_DONATE, CMD_DONATE_HI, CMD_DONCAP, CMD_SKIN, Input, SlotGate } from '../core/input'
import { DON_CAP_DEFAULT, DON_GAP, DON_GAP_SLACK, DON_DARK, DON_INVERT, DON_SEAL, DON_SHAKE, MARCH_SIZE, SUMMON_KEYS, donateEvent, effectFits } from '../core/donate'
import { Chorus, cleanTomb, DON_WARN_MS, JOIN_RE, Joiner, StreamChat, StreamDonation, StreamStatus, Tomb, addJoiner, addTomb, bubbleFlow, donTier, drawJoiner, isBigDonation, maskShown, nextDonation, eventForAmount, eventRows, loadStreamCfg, stream, tiedAmounts, won } from './stream'
import { SpamGuard, maskText, squeezeRepeats } from './chatfilter'
import { StreamBadge, openStreamPanel } from '../ui/streamPanel'
import { buildMap } from '../core/map'
import { DEFAULT_MAP, MAPS, MapId, MapScale, scaleForPlayers } from '../core/maps'
import { SUMMON_CAP, areaView, createState, dropPlayer, hashState, interpSnapshot, joinPlayer, joinSeat, partyLeader, snapshot, step, syncSandbags } from '../core/sim'
import { ACTS, NPC_RANGE, actReached, aheadAngle, areaDef, areaLayout, areaLevel, buildAreaMap, isTown, npcNear, questPoints, tierSheet, townNpcs, WAYPOINTS, wpBit } from '../core/world'
import { GameMap } from '../core/map'
import { WaypointPanel } from '../ui/waypoints'
import { QuestLog, TownPanel } from '../ui/town'
import { Tutor } from '../ui/tutor'
import { showEnding, showIntro } from '../ui/ending'
import { showForgeFx } from '../ui/forgefx'
import { isKey, keyLabel, keyOf, keysHintHtml, onKeymap } from './keymap'
import { LORD_KIND, MONSTER_LIST, TIER_LABEL, isGiant } from '../core/monsters'
import { SkillPanel } from '../ui/skilltree'
import { CharSheet } from '../ui/charsheet'
import { ChatBox, ChatLine, cleanChat } from '../ui/chat'
import { areaMood } from './mood'
import { Skin, asSkin, bt, isBright, loadViewPref, saveSkinPref, saveViewPref, setSkin, skin, skinMap, withSkin } from './skin'
import './skinThemes'
import './skinText'
import { angleToRad } from '../core/fixedmath'
import { DeathRule, GameMode, GameState, TICK_MS, isTeamMatch, teamKills } from '../core/state'
import { PvpBotMemory, makePvpBot, pvpBotInput } from '../core/pvpbot'
import { Sheet, gearScore, sanitizeSheet } from '../core/items'
import { freePoints } from '../core/skills'
import { GfxMode, bindSettings, fpsCapOn, gfxMode, hudScale, loadAutoPick, saveGfx, savedGfx, settingsHtml, toggleFullscreen } from '../ui/settings'

import { commitSheet, playerSheet, saveFailed, sheetOf } from './save'
import { Inventory } from '../ui/inventory'
import { WEAPONS } from '../core/weapons'
import { artUrl } from '../render/art'
import { Lockstep, wantDelay } from '../net/lockstep'
import { CtlMessage, LobbyLink, RoomLink, levelBlock } from '../net/room'
import { banPeer, isBanned } from '../net/bans'
import { GL_PIXELS, UiRect, VIEW_H, VIEW_W, setStageScale, setViewSize } from '../render/hud'
import { worldDirToScreen } from '../render3d/camera'
import { U } from '../render3d/world3d'
import { Renderer3D, VIEWER_TAG } from '../render3d/renderer3d'
import { Sfx } from '../audio/sfx'
import { LocalInput } from './localInput'
import { TouchControls, enterLandscape, isTouchDevice } from './touch'
import { COME_BACK_MS, Parted, goneAction, partedView, stallAction } from './peergone'
import { resumeConfig } from './resume'
import { gpuProbe, softwareGl } from '../render3d/gpuProbe'
import { kitLod } from '../render3d/hd/kit'
import { detail } from '../render3d/hd/lod'
import { GFX_STEPS, gfxLost, newGfx, startLevel, tuneGfx } from './gfxlevel'
import { Ticker, shouldDraw } from './ticker'
import { APP_VERSION, rejectGuestText, sameVersion } from '../ui/update'

/** 마을 준비(idlePrep) 속도 제한 — 걸음 사이 최소 쉼(ms) · 걸음 시간의 몇 배를 쉴지 · 들어선 뒤 기다림 · 끊김 기준(초) · 끊기면 쉼 */
const PREP_GAP = 160
const PREP_RATIO = 10
const PREP_START = 2500
const PREP_SLOW_DT = 0.034
const PREP_BACKOFF = 600
/** 다른 모드로 지역에 들어서는 덮개 뒤에서 한 프레임에 쓰는 시간 (ms) — 락스텝이라 길면 모두가 기다린다 */
const COVER_MS = 24
const COVER_MAX_MS = 80

const IDLE: Input = { mx: 0, my: 0, aim: 0, buttons: 0, char: 0 }

export interface SessionConfig {
  mode: 'solo' | 'p2p'
  /** 인원 = 길이. 인덱스가 플레이어 번호 */
  chars: CharacterId[]
  /** 투기장 팀 배정 (없으면 개인전). 던전은 쓰지 않는다 */
  teams?: number[]
  /** 투기장 목표 킬. 던전은 쓰지 않는다 */
  targetKills?: number
  /** 죽음 규칙 (방장이 정한다, 기본 0 = 없음) */
  deathRule?: DeathRule
  /** 난이도 0 보통 · 1 악몽 · 2 지옥 */
  tier?: number
  /** 투기장 "레벨 맞춤": 모두 Lv30 + 같은 장비 · 스킬은 자기 것 (core/botsheet.ts evenSheet) — 이 판은 세이브에 적지 않는다 */
  even?: boolean
  /** 분위기 (dark = 🌙 공포스러움 · bright = ☀ 철면수심전용 — game/skin.ts). 방장이 정하고 모두가 같이 본다. 그림 · 소리 · 글만 다르다(sim 밖) */
  skin?: Skin
  /** 판 종류: 던전(협동) · 투기장(PvP — 덕의 대전 규칙). 기본 던전 */
  kind?: GameMode
  /** 자리별 캐릭터 기록 (레벨·장비·가방). 내 것은 세이브에서, 남의 것은 방 메시지로 온다 */
  sheets?: (Sheet | undefined)[]
  seed: number
  localPlayer: number
  mapId?: MapId
  /** 맵 확장 배율. 생략하면 인원수로 정한다 */
  mapScale?: MapScale
  difficulty?: Difficulty
  link?: RoomLink
  delay?: number
  /** 대전: 플레이어 인덱스 순 피어 id (내 것 포함) */
  peerIds?: string[]
  /** 닉네임 (인덱스 순, 빈 문자열이면 캐릭터 이름) */
  /** 대기실에서 나눈 대화 (게임 안 채팅이 이어받는다 — 입력칸을 열면 보인다) */
  chatLog?: ChatLine[]
  names?: string[]
  /** 아직 아무도 없는 자리 (난입으로 채워진다) */
  absent?: boolean[]
  /** 봇 자리 (P2P 방을 봇으로 채움). 호스트가 입력을 만들어 보낸다. 난입하는 사람이 있으면 내준다 — 게임 중에 바뀐다(session applyJoins · 2026-12-22) */
  bots?: boolean[]
  /**
   * 호스트만: 로비 방송 통로. **게임 중에도 방을 계속 알려야** 남들이 난입할 수 있다.
   * 세션이 끝나면 세션이 정리한다.
   */
  lobby?: LobbyLink
  /** 방 정보 (난입 안내용) */
  roomInfo?: { map: string; mode: string; targetKills: number; size: number; deathRule?: number; tier?: number; kind?: string; skin?: string; lim?: number; even?: boolean }
  /** 재접속: 호스트가 보내 준 그 시점의 판. 있으면 처음부터가 아니라 여기서 이어서 시작한다 */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  resumeState?: any
  resumeTick?: number
  onExit: () => void
  /** 새 판으로 갈아타기 (호스트가 나갔을 때 "혼자 이어하기" — main.ts 가 새 세션을 연다) */
  onRestart?: (cfg: Omit<SessionConfig, 'onExit' | 'onRestart'>) => void
}

interface PendingDrop {
  p: number
  tick: number
}

export class Session {
  /** 지역별 맵 (게임 시드 · 지역 번호로 만든다 — 모든 브라우저가 같은 세계). 투기장은 지역 0 하나 */
  private maps = new Map<number, GameMap>()
  /** 화면이 보는 지역 (내 캐릭터 — 죽어서 남을 보고 있으면 그 사람의 지역) */
  private viewArea = 0
  /** 마을 준비(idlePrep)의 다음 걸음 시각 */
  private prepAt = 0
  private waypoints!: WaypointPanel
  /** 전투로 보는 거리 (웨이포인트 창) · 마지막 안내 시각 */
  private static readonly FIGHT_R = 520
  private lastWpHint = 0
  /** 방금 밟아서 연 웨이포인트 시각 — 그 뒤 잠깐은 F 로 창을 띄우지 않는다(줍기 · 일으키기로 흘려보낸다) */
  private wpFoundAt = -1e9
  /** 이미 이룬 업적 (새로 이루면 알린다 — 판에 들어올 때 이미 이룬 것은 알리지 않는다) */
  private achSeen: Set<string> | null = null
  private town!: TownPanel
  private skills!: SkillPanel
  private chars!: CharSheet
  private quests!: QuestLog
  /** 음성 대화 (방이 있을 때만) */
  /** 텍스트 채팅 (방 통로가 있을 때만 — 방장이 나가 혼자 이어 가는 판에는 없다) */
  private chat: ChatBox | null = null
  private state: GameState
  private prev: GameState
  private renderer!: Renderer3D
  private input = new LocalInput()
  private touch: TouchControls | null = null
  private sfx = new Sfx()
  /** 봇 기억: 던전은 동료 봇, 투기장은 덕의 PvP 봇 */
  private bots: (BotMemory | PvpBotMemory)[] = []
  /** 아래 조작 안내 띠 표시 여부 (처음 두 판 · 이후 메뉴에서) */
  private keysShown = true
  /** 처음 10분 안내 (ui/tutor.ts — 2026-10-08 퀄리티 6단계) */
  private tutor: Tutor | null = null
  private tutorAt = 0
  /**
   * 자동 조종(`?autopilot=1`): 내 캐릭터를 보통 난이도 봇이 움직인다. 방을 지키는 운영용 — tools/rooms.mjs 가 이 주소로
   * 브라우저를 여러 개 띄워 사람처럼 보이는 방을 만들어 둔다(2026-09-06). 주소 뒤 플래그라 다른 사람에게는 안 보인다.
   * 소리는 끄고 화면은 2fps 로만 그린다(탭이 여러 개라 부담을 줄인다)
   */
  private readonly autopilot = typeof location !== 'undefined' && location.search.includes('autopilot=1')
  private lastEmoteAt = -1e9
  // ---- 방송 연동 (2026-09-23 — 치지직 채팅 · 후원, game/stream.ts) ----
  private unlistenStream: (() => void) | null = null
  /** 후원 번호 (명령 arg 위 네 비트 — 이름표 열쇠) */
  private donSeq = 0
  /**
   * 아직 판에 넣지 않은 후원 이벤트 (마을 · 죽음 · 투기장이면 던전에 나갈 때까지 들고 있는다).
   * **번호(seq)는 판에 넣을 때 매긴다** (2026-09-23 과부하 시험): 받을 때 매기면 16개(네 비트)를 넘게 쌓였을 때 번호가 돌아
   * 뒤 후원이 앞 후원의 이름표를 덮어썼다. 소환형은 소환 상한에 걸리면 자리가 날 때까지 기다린다(허공에 쓰이지 않게).
   */
  private donPending: { ev: number; nick: string; text: string }[] = []
  private donNextAt = 0
  /** 이름표를 먼저 보내고 0.3초 뒤에 명령을 넣는다 (방 사람들이 이름을 먼저 받게) */
  private donSending: { ev: number; seq: number; at: number } | null = null
  private lastDonSfx = 0
  private unlistenCz: (() => void)[] = []
  /** 후원 이름표: "자리:후원 번호" → 누가 · 얼마 · 무슨 글 */
  private donNames = new Map<string, { nick: string; amount: number; text: string; ev: number }>()
  /** 괴물 말풍선으로 보낼 채팅 (몰리면 0.3초에 하나씩 · 몰리거나 8초 넘게 말할 괴물이 없으면 버린다) */
  private chatQueue: (StreamChat & { at: number })[] = []
  private chatNextAt = 0
  /** 왼쪽 아래 후원 이벤트 표 */
  private donTable: HTMLElement | null = null
  /** 치지직 상태 단추 (왼쪽 위 단추 줄 맨 앞) · 열린 창을 닫는 함수 */
  private czBadge: StreamBadge | null = null
  private czClose: (() => void) | null = null
  private donTableAt = 0
  /**
   * 후원 결과 알림 (2026-09-26 방송 개선 1): 후원으로 부른 괴물 무리(부른 사람 · 후원 번호)를 지켜보다 다 쓰러지면 "○○님의 막 보스 처치! (38초)".
   * 모두의 화면에서 같은 판 이벤트로 만들므로 방 사람들도 같은 알림을 본다
   */
  private donWatch: { p: number; seq: number; area: number; nick: string; name: string; ev: number; at: number; seen: number }[] = []
  private donWatchAt = 0
  /** 쓰러짐 알림을 몰아서 띄우지 않게 */
  private downNoteAt = 0
  /** 큰 후원 예고: 초 읽기 소리 (마지막으로 삑 한 초) */
  private donWarnUntil = 0
  private donWarnSec = 0
  /** 치지직 연결 끊김 알림 (2026-09-26 방송 개선 5): 연결됐었나 · 끊긴 채인가 · 다음 다시 알릴 때 */
  private czWasOn = false
  private czDropped = false
  private czNoteAt = 0
  private unlistenCzStatus: (() => void) | null = null
  /** 마지막으로 화면을 그린 때 — 오래 멈췄으면(창이 가려짐) 방송 처리를 틱 타이머가 대신 한다 */
  private lastFrameAt = 0
  /** 판에 알린 "같은 방해 효과 한도"(초 — CMD_DONCAP). 치지직 창에서 바꾸면 다시 알린다 */
  private sentCap = -1
  /** 도배 거르기 (2026-09-25 방송 개선 3 — game/chatfilter.ts) */
  private spam = new SpamGuard()
  /**
   * 시청자 이름 괴물 (2026-09-25 방송 개선 7): 채팅 "!참여" 한 시청자(추첨 후보 — stream.ts drawJoiner) · 최근 당첨 ·
   * 이름 붙은 괴물(번호 → 닉네임 · 지역 · 붙인 때). 추첨은 방송하는 사람 화면에서만 하고, 이름은 방 사람들에게 mname 으로 보낸다.
   * 괴물 번호는 판 전체에서 하나뿐이다
   */
  private joinPool: Joiner[] = []
  private joinWins = new Map<string, number>()
  private vnames = new Map<number, { nick: string; area: number; at: number; say?: string; crown?: boolean; gob?: boolean }>()
  private nameNextAt = 0
  /** 채팅 합창 (2026-11-12 — stream.ts Chorus): 여러 시청자가 같은 말을 치면 화면의 괴물들이 한꺼번에 외친다 */
  private chorus = new Chorus()
  /** 다음 후원 명령을 보내도 되는 틱 (pumpStream — donate.ts DON_GAP) */
  private donTickOk = 0
  /** 시청자 비석 (2026-11-12 — stream.ts Tomb): 지역 → 그 지역에 남은 이름들. 판이 끝날 때까지 */
  private tombs = new Map<number, Tomb[]>()
  /** 이번 판에 괴물이 된 시청자 (닉네임 → 사람을 쓰러뜨렸거나 보물을 들고 달아났나) — 엔딩 크레딧에 오른다. 돈 없이 하는 참여라 수입과 상관없다 */
  private castNames = new Map<string, boolean>()
  /** 판을 열고 조금 뒤 한 번: 치지직이 붙어 있으면 시청자가 할 수 있는 것을 알린다 */
  private czIntroAt = 0
  /** 한 지역에 이름 붙은 괴물이 동시에 이만큼까지 */
  private static readonly NAMED_MAX = 3
  /** 0.4초 넘는 멈춤 횟수·누적 시간 (운영 로그용) */
  private stallCount = 0
  private stallMs = 0
  /** 입력을 기다린 모든 멈춤(길이와 상관없이)의 횟수 · 합(ms) — 멀티 계측 (`__bd.stalls()`) */
  private waitCount = 0
  private waitMs = 0
  private lockstep: Lockstep | null = null
  /** 받은 리싱크 횟수 (어긋남 — 시험·운영 확인용) */
  private resyncs = 0
  private peerIndex = new Map<string, number>()
  private pendingDrops: PendingDrop[] = []
  private dropped = new Set<number>()
  private acc = 0
  private last = performance.now()
  private raf = 0
  private root: HTMLElement
  private stage: HTMLElement
  /** 오른쪽 아래 단추 기둥 — 추적 칸이 그 위에서 멈춘다(RenderOptions.rightColTop) */
  private rbcol: HTMLElement | null = null
  /** 시점 · 모드 스위치 줄 — 퀘스트 칸(캔버스) 아래 끝을 따라간다 */
  private swcol: HTMLElement | null = null
  private swTop = -1
  private overlay: HTMLElement
  private paused = false
  private stallSince = -1
  private message = ''
  private disposed = false
  private hashes = new Map<number, number>()
  private names: string[]
  private pickerOpen = false
  /** 죽어서 기다리는 동안 보고 있는 사람. -1 = 내 시점 */
  private spectate = -1
  /** 나간 사람의 자리를 없애기까지 (짧게 — 자리가 비어야 남들이 난입할 수 있다) */
  private static readonly DROP_DELAY_TICKS = 60 * 3
  /** 혼자 남은 뒤 방을 닫기까지 기다리는 시간 */
  private static readonly ALONE_GRACE_TICKS = 60 * 30
  /** 혼자 남기 시작한 틱 (-1 = 혼자가 아니다) */
  private aloneSince = -1
  /** "봇과 계속하기" 를 골랐다 — 사람이 다시 들어왔다 나가기 전까지는 혼자 남음 안내를 다시 띄우지 않는다 */
  private aloneOk = false
  /** 자리별로 입력이 끊긴 시각(ms, -1 = 정상). 이만큼 넘게 아무 입력도 안 오면 나간 것으로 본다 */
  private silentSince: number[] = []
  /** 입력이 이만큼 안 오면 연결이 죽은 것으로 보고 자리를 비운다(호스트) / 호스트가 죽은 것으로 본다(게스트).
   *  나가기 메시지도 연결 끊김 신호도 못 받는 경우(탭이 멈춤·회선이 조용히 죽음)를 위한 마지막 그물 — 없으면 판이 영영 "상대 입력 대기 중" */
  private static readonly SILENT_DROP_MS = 12000
  /** 호스트만: 돌아오기로 한 사람 (틱이 되면 상태를 보낸다) */
  private pendingRejoin: {
    peerId: string
    p: number
    char: CharacterId
    team: number
    name: string
    sheet?: Sheet
    /** 판(resume)을 보냈는가 */
    sent: boolean
    /** 난입자가 "들어갈 준비가 됐다" 고 했는가 */
    ready: boolean
    /** 준비됐다는 것을 처음 본 시각 (serveJoin) */
    readyAt?: number
    /** 그 사람 입력이 내 틱을 앞서 오고 덮개도 걷힌 채로 이어진 틱 수 (serveJoin) */
    steady?: number
    /** 이 시각(performance.now)까지 준비가 안 되면 끊는다 */
    deadline: number
  } | null = null
  /** 방장: 앞사람이 앉기를 기다리는 난입 요청 */
  private joinQueue: { char: CharacterId; name: string; peerId: string; sheet?: Sheet }[] = []
  /** 난입자 쪽: 아직 판에 들어가지 않은 관전 상태 (자리 배정 확정 전) */
  private joiningIn = false
  /** 난입자 쪽: 내리 고르게(0.1초 안) 그려진 프레임 수 · 세션을 연 시각 (checkJoinReady) */
  private joinWarm = 0
  private joinOpenAt = performance.now()
  private joinReadySent = false
  /** 난입 준비 제한. 이 안에 준비되지 않으면 호스트가 끊고 자리를 되돌린다 */
  // 2026-11-12: 8초 → 12초 — 난입자가 화면이 고르게 그려질 때까지(최대 5초) 준비를 미루게 됐다. 기다리는 동안 기존 사람들은 멈추지 않는다 · 2026-12-23: 15초(준비에 괴물 모형 받기까지)
  private static readonly JOIN_TIMEOUT_MS = 15000
  /** joinLive 를 방송하고 실제로 자리를 채우기까지의 여유 (메시지가 모두에게 닿을 시간) */
  private static readonly JOIN_LEAD_TICKS = 40
  /** 정해진 틱에 자리를 채울 사람들 (난입) */
  private pendingJoins: { p: number; tick: number; char: CharacterId; team: number; name: string; id: string; sheet?: Sheet; bot?: boolean }[] = []
  /** 방장: 난입한 사람에게 내준 방 봇 자리 → 앉아 있던 봇의 캐릭터 (그 사람이 나가면 봇이 다시 앉는다 — 2026-12-22) */
  private lentBots = new Map<number, CharacterId>()
  private syncMute: () => void = () => {}
  private inventory!: Inventory
  /** 마지막 자동 저장 시각 */
  private lastSave = performance.now()
  /** 저장하지 않은 플레이 시간 (막마다 초) — 저장할 때 세이브에 더하고 비운다 */
  private played: number[] = [0, 0, 0, 0]
  private playedAt = performance.now()
  private ticker: Ticker
  /** 오른쪽 단추 줄 · 스위치 줄의 자리 (0.2초마다 — colRects) */
  private colCache: { at: number; rightColTop?: number; belowTracker?: number } = { at: -1e9 }
  /**
   * 오른쪽 단추 줄 위끝 · 스위치 줄 높이 — HUD 가 그 자리를 피한다. 프레임마다 offsetTop 을 읽으면 그 프레임에 바뀐 DOM 이 있을 때마다
   * 배치를 다시 계산했다(2026-10-25 검토) → 0.2초마다만 (uiRects 처럼). .game-ui 는 무대(논리 좌표) 전체라 offsetTop 이 곧 논리 y · 터치(단추 숨김)면 0 높이라 무시
   */
  private colRects(now: number): { rightColTop?: number; belowTracker?: number } {
    const c = this.colCache
    if (now - c.at > 200) {
      c.at = now
      c.rightColTop = this.rbcol && this.rbcol.offsetHeight > 0 ? this.rbcol.offsetTop : undefined
      c.belowTracker = this.swcol && !this.swcol.hidden && this.swcol.offsetHeight > 0 ? this.swcol.offsetHeight + 8 : undefined
    }
    return { rightColTop: c.rightColTop, belowTracker: c.belowTracker }
  }
  /** 후원 표를 마지막으로 맞춘 글자 배율 · 창 크기 (drawDonTable — 그대로면 다시 재지 않는다) */
  private donFitKey = ''
  /** 틱마다 쓰는 보간 사본 둘 (interpSnapshot 의 into) */
  private readonly prevBufs = [{ players: [], bullets: [], monsters: [], mshots: [] }, { players: [], bullets: [], monsters: [], mshots: [] }] as unknown as GameState[]
  private prevK = 0
  private lastTick = performance.now()
  private lobbyBeacon = 0
  /** 키 설정 알림 끊기 */
  private offKeymap: () => void = () => {}

  constructor(
    host: HTMLElement,
    private cfg: SessionConfig,
  ) {
    // 분위기: 방장이 고른 것 (그림 · 소리 · 글만 — 맵 · 렌더러 · 글을 만들기 전에 정한다)
    setSkin(this.arena ? 'dark' : asSkin(cfg.skin))
    this.state = createState(this.matchCfg(cfg.seed), this.mapOf)
    // 재접속: 호스트가 보내 준 판으로 갈아 끼운다. 맵의 모래주머니 상태도 그때로 맞춘다 (지역 맵은 시드로 다시 만든다)
    if (cfg.resumeState) {
      this.state = cfg.resumeState as GameState
      this.state.events = []
      this.state.evSpans = []
      if (this.arena) syncSandbags(this.state, this.mapOf(0))
      // 아무도 없는 자리(나갔거나 아직 안 온 자리)는 입력을 기다리면 안 된다.
      // 이걸 빠뜨려 난입한 사람이 빈 자리 입력을 기다리다 멈추고, 그 사람이 멈추니
      // 락스텝 특성상 방 전체가 함께 멈췄다(2026-09-06 제보).
      // 내 자리도 마찬가지다 — 난입자는 호스트가 joinLive 로 활성화할 때까지 **관전만** 한다.
      // 그래서 기존 사람들은 내가 준비되는 동안 내 입력을 전혀 기다리지 않는다.
      // 용병 자리도 — 용병은 sim 안에서 움직여 입력을 보내지 않는다(빼먹으면 용병이 있는 판에 난입한 사람이 그 자리 입력을 기다려 방이 멈췄다)
      this.state.players.forEach((p, i) => {
        if (p.left || p.merc >= 0) this.dropped.add(i)
      })
      const mine = this.state.players[cfg.localPlayer]
      if (mine.left || mine.merc >= 0 || cfg.bots?.[cfg.localPlayer]) {
        this.joiningIn = true
        this.message = '자리에 앉는 중… 준비되면 들어갑니다'
        this.spectate = this.nextAlive(-1) // 들어가기 전에는 남의 시점으로 본다
      }
    }
    // 아직 아무도 없는 자리도 같은 취급 (다시 하기로 판을 새로 짜도 유지된다)
    cfg.absent?.forEach((a, i) => {
      if (a && i !== cfg.localPlayer) this.dropped.add(i)
    })
    this.prev = interpSnapshot(this.state)
    this.makeBots(cfg.seed)

    host.innerHTML = `
      <div class="game-root">
        <div class="game-stage" id="stage">
          <div class="game-ui">
            <div class="top-right"></div>
            <div class="keys">${keysHintHtml()}</div>
            <!-- 오른쪽 아래 한 기둥: 창 단추 → 음성 · 소리 · 로비로 (2026-09-23 사용자: "왼쪽 위에는 치지직 연결 버튼만 남기고 나머지는 오른쪽 아래로") -->
            <div class="rbcol">
            <div class="winbtns" id="winbtns">
              <button class="wbtn" data-win="bag" title="가방 (${keyLabel('bag')})">가방<small>${keyLabel('bag')}</small></button>
              <button class="wbtn" data-win="skill" title="스킬 (${keyLabel('skills')})">스킬<small>${keyLabel('skills')}</small></button>
              <button class="wbtn" data-win="attr" title="능력치 (${keyLabel('attr')})">능력치<small>${keyLabel('attr')}</small></button>
              <button class="wbtn" data-win="quest" title="퀘스트 (${keyLabel('quest')})">퀘스트<small>${keyLabel('quest')}</small></button>
              <button class="wbtn" data-win="map" title="지도 (${keyLabel('map')})">지도<small>${keyLabel('map')}</small></button>
            </div>
            <div class="sysbtns"><button class="btn secondary" id="btn-fs"${isTouchDevice() ? ' hidden' : ''}>전체 화면</button><button class="btn secondary" id="btn-mute">소리</button><button class="btn secondary" id="btn-lobby">로비로<kbd>${keyLabel('lobby')}</kbd></button></div>
            </div>
            <!-- 시점 · 모드 스위치는 오른쪽 위 퀘스트 칸 바로 아래 (2026-10-24 사용자) — 칸의 아래 끝을 따라간다 (frame — trackerBottom) -->
            <div class="swcol"${this.arena || !isTown(this.wantedArea()) ? ' hidden' : ''}><button class="btn secondary" id="btn-view"${isTouchDevice() ? ' hidden' : ''}></button><button class="btn secondary" id="btn-skin"></button></div>
            <div class="overlay" id="overlay" hidden><div class="box" id="overlay-box"></div></div>
          </div>
        </div>
      </div>`
    this.root = host.querySelector('.game-root') as HTMLElement
    this.stage = host.querySelector('#stage') as HTMLElement
    this.rbcol = host.querySelector('.rbcol')
    this.swcol = host.querySelector('.swcol')
    this.overlay = host.querySelector('#overlay') as HTMLElement
    // 조작 안내 띠: 1레벨로 시작할 때만 보인다(화면 아래 34px · 2026-12-24 — 전에는 이 브라우저의 처음 두 판). Esc 메뉴에서 켜고 끈다
    this.keysShown = (this.state.players[this.cfg.localPlayer]?.level ?? 1) === 1
    try {
      const pref = localStorage.getItem('brpg.keys')
      if (pref !== null) this.keysShown = pref === '1'
    } catch {
      /* 무시 */
    }
    this.applyKeys()
    this.viewArea = this.wantedArea()
    // 던전 한가운데로 들어가면(난입 · 재접속) 처음부터 그 맵의 내 모드로
    setSkin(this.skinFor(this.viewArea))
    for (const m of this.maps.values()) skinMap(m)
    this.makeRenderer()
    this.renderer.canvas.addEventListener('webglcontextlost', this.onGlLost)
    this.renderer.canvas.addEventListener('webglcontextrestored', this.onGlBack)
    this.areaBanner()
    // 캔버스가 UI 아래에 오도록 UI 를 맨 뒤로
    const ui = this.stage.querySelector('.game-ui') as HTMLElement
    this.stage.appendChild(ui)
    if (isTouchDevice()) {
      this.touch = new TouchControls(this.root)
      this.touch.setMarkVisible(true)
      this.root.classList.add('touching')
      void enterLandscape()
    }
    this.input.attach(this.stage, this.touch)
    // 자동 줍기 등급은 각자의 옵션이지만 줍기는 sim 이 한다 → 판에 들어오자마자 명령으로 모두에게 알린다 (난입도 같은 길)
    this.input.queueCmd(CMD_AUTOPICK, loadAutoPick())
    this.waypoints = new WaypointPanel(
      this.stage.querySelector('.game-ui') as HTMLElement,
      () => this.state.players[this.cfg.localPlayer],
      (cmd, arg) => this.sendUi(cmd, arg),
      (open: boolean) => {
        this.syncUi()
        this.sfx.ui(open)
      },
      () => this.state.tier ?? 0,
      // 방장이 이끈다 — 파티원 창에는 "방장 곁으로" (방장 자신 · 용병 · 혼자면 null)
      () => {
        const me = this.state.players[this.cfg.localPlayer]
        const ld = partyLeader(this.state)
        return me && ld && ld !== me && me.merc < 0 ? { area: ld.area, name: this.names[ld.id] ?? '방장', alive: ld.alive && !ld.downed } : null
      },
    )
    this.town = new TownPanel(
      this.stage.querySelector('.game-ui') as HTMLElement,
      () => this.state,
      () => this.state.players[this.cfg.localPlayer],
      (cmd, arg) => this.sendUi(cmd, arg),
      (open: boolean) => {
        this.syncUi()
        this.sfx.ui(open)
        this.dockBag()
      },
    )
    this.skills = new SkillPanel(
      this.stage.querySelector('.game-ui') as HTMLElement,
      () => this.state.players[this.cfg.localPlayer],
      (cmd, arg) => this.sendUi(cmd, arg),
      (open: boolean) => {
        this.syncUi()
        this.sfx.ui(open)
      },
    )
    this.chars = new CharSheet(
      this.stage.querySelector('.game-ui') as HTMLElement,
      () => this.state.players[this.cfg.localPlayer],
      (open: boolean) => {
        this.syncUi()
        this.sfx.ui(open)
      },
    )
    if (!this.arena) this.tutor = new Tutor(this.stage.querySelector('.game-ui') as HTMLElement)
    // 퀘스트 창도 열리면 마우스를 풀고 커서를 보인다 (전에는 창 열림에서 빠져 3인칭에서 커서가 안 보였다 — 2026-10-24)
    this.quests = new QuestLog(this.stage.querySelector('.game-ui') as HTMLElement, () => this.state.players[this.cfg.localPlayer], (open) => {
      this.syncUi()
      this.sfx.ui(open)
    })
    this.inventory = new Inventory(
      this.stage.querySelector('.game-ui') as HTMLElement,
      () => this.state.players[this.cfg.localPlayer],
      (cmd, arg) => this.sendUi(cmd, arg),
      (open: boolean) => {
        this.syncUi()
        // 보관함 · 상인 창과 같이 열리고 닫힐 때는 그 창 소리 하나만
        if (!this.bagQuiet) this.sfx.ui(open)
        if (!open) this.bagDocked = false
      },
    )
    // 대장장이 창이 열려 있으면 가방 · 장비 칸의 아이템을 끌어다 놓거나 눌러 모루에 올린다 (2026-10-24)
    this.inventory.onSmith = (uid) => this.town.pickSmith(uid)
    this.bindWinButtons()
    // 마우스 휠: 카메라 가까이 · 멀리 (던전만 — 2026-10-08 퀄리티 2차 5단계)
    this.input.onWheel = (d) => {
      if (!this.arena) this.renderer.zoom(d)
    }
    // 아이템 이름 펼치기(기본 Alt) 중 이름을 누르면 그 아이템까지 걸어가 줍는다 (CMD_PICK — 2026-10-08 사용자: "디아블로처럼")
    this.input.labelClick = (x, y) => {
      if (this.arena || !this.overlay.hidden) return false
      const id = this.renderer.dropAt(x, y)
      if (id === null) return false
      this.input.queueCmd(CMD_PICK, id)
      return true
    }
    this.offKeymap = onKeymap(() => this.refreshKeyLabels())
    // 도입 장면: **새 캐릭터로 처음** 던전에 들어섰을 때 한 번 (레벨 1 · 아직 아무 퀘스트도 받지 않았다)
    if (!this.arena && !cfg.resumeState) {
      const me = this.state.players[this.cfg.localPlayer]
      if (me && me.level === 1 && !(me.quests ?? []).some((q) => q > 0)) {
        showIntro(this.stage.querySelector('.game-ui') as HTMLElement, () => this.sfx.blip())
      }
    }
    ;(host.querySelector('#btn-lobby') as HTMLButtonElement).onclick = () => this.confirmExit()
    // 텍스트 채팅: 같은 게임(방)에 있는 사람끼리 (음성 대화는 2026-10-22 뺐다 — 사용자: "방송으로 방송인만 말이 나가는 게 맞다")
    if (cfg.link) {
      this.chat = new ChatBox(this.stage.querySelector('.game-ui') as HTMLElement, (text) => this.sendChat(text))
      if (cfg.chatLog) this.chat.load(cfg.chatLog)
    }
    // 방송 연동: 치지직 채팅 · 후원 (연결돼 있지 않으면 아무것도 오지 않는다 — 설정 창의 시험 단추로도 온다)
    this.donTable = document.createElement('div')
    this.donTable.className = 'dontable'
    this.donTable.hidden = true
    ;(this.stage.querySelector('.game-ui') as HTMLElement).appendChild(this.donTable)
    // 앞 게임에서 못 넣고 나간 후원이 먼저 (받은 차례대로) — 그다음 로비에 있는 동안 받은 후원 (listen 이 넘긴다)
    // 새로 고치기 전 로비에서 받은 것은 아직 거르지 않은 글이라 여기서도 가린다 (이미 가린 글은 그대로다)
    const keepCfg = loadStreamCfg()
    for (const d of stream.takeKept()) this.donPending.push({ ev: d.ev, nick: maskText(cleanChat(d.nick).slice(0, 20), keepCfg) || '익명의 후원자', text: maskText(squeezeRepeats(cleanChat(d.text)), keepCfg) })
    // 새로 고칠 때: 줄에 선 것 + 예고 중인 것 (이미 판에 넣은 것은 빼고)
    stream.pendingDonations = () => {
      const s = this.donSending
      const n = s ? this.donNames.get(`${this.cfg.localPlayer}:${s.seq}`) : undefined
      return [...(s && n ? [{ ev: s.ev, nick: n.nick, text: n.text ?? '' }] : []), ...this.donPending]
    }
    this.unlistenStream = stream.listen(
      (c) => this.onStreamChat(c),
      (d) => this.onStreamDonation(d),
    )
    stream.sayBlock = () => this.sayBlock()
    // 시험 후원 · 채팅 · 참여는 방장만 (같이 하는 사람이 시험 단추로 판을 망치지 못하게 — 2026-09-26)
    stream.testBlock = () => (this.cfg.link && !this.isHost ? '시험은 방장만 됩니다' : null)
    this.czWasOn = stream.status === 'on'
    this.czIntroAt = performance.now() + 5000
    this.unlistenCzStatus = stream.onStatus((st) => this.onCzStatus(st))
    this.czBadge = new StreamBadge(this.stage.querySelector('.game-ui .top-right') as HTMLElement, () => this.openCz(), true)
    this.skinBtn = host.querySelector('#btn-skin') as HTMLButtonElement
    this.skinBtn.onclick = () => this.switchSkin()
    this.syncSkinBtn()
    // 시점 스위치 (쿼터뷰 ↔ 1인칭 — 2026-10-24). 고른 시점은 다음 판에도 (터치 · 투기장은 쿼터뷰만)
    this.viewBtn = host.querySelector('#btn-view') as HTMLButtonElement
    this.viewBtn.onclick = () => this.toggleView()
    this.input.fps = !this.arena && !isTouchDevice() && (isTown(this.viewArea) ? loadViewPref() === 'fps' : this.moodOf(this.viewArea).fps)
    this.lookAhead()
    this.syncViewBtn()
    const muteBtn = host.querySelector('#btn-mute') as HTMLButtonElement
    const syncMute = () => (muteBtn.innerHTML = `${this.sfx.muted ? '소리 꺼짐' : '소리 켜짐'}<kbd>${keyLabel('mute')}</kbd>`)
    muteBtn.onclick = () => {
      this.sfx.toggle()
      syncMute()
    }
    // 전체 화면 ↔ 창 (2026-10-24 사용자: "전체 화면 해제가 Esc 인데 설정 창도 Esc 라 겹친다 — 오른쪽 아래 단추로 쉽게") — Alt+Enter 도 같다.
    // 브라우저가 정한 Esc(전체 화면 나가기)는 바꿀 수 없다 — 크롬 · 엣지는 키보드 잠금으로 짧은 Esc = 메뉴 · 길게 = 창 (settings.ts enterFullscreen)
    const fsBtn = host.querySelector('#btn-fs') as HTMLButtonElement
    this.syncFs = () => {
      const on = !!document.fullscreenElement
      fsBtn.innerHTML = `${on ? '창으로' : '전체 화면'}<kbd>Alt+↵</kbd>`
      fsBtn.title = `${on ? '창 모드로' : '전체 화면으로'} (Alt+Enter)`
    }
    fsBtn.onclick = () => toggleFullscreen()
    document.addEventListener('fullscreenchange', this.syncFs)
    this.syncFs()
    // 자동 조종 탭(방 지키기)은 소리를 안 낸다 — 크롬을 여러 개 띄우니 배경음이 겹친다
    if (this.autopilot) this.sfx.setMuted(true)
    syncMute()
    this.syncMute = syncMute
    // 던전은 어두운 음악, 투기장은 덕의 추격 음악
    this.sfx.setBgmStyle(cfg.kind === 'arena' ? 'chase' : isBright() ? 'bright' : 'dark')
    this.sfx.startBgm()

    this.names = this.computeNames()

    if (cfg.mode === 'p2p' && cfg.link) {
      const ids = cfg.peerIds ?? []
      ids.forEach((id, i) => {
        if (id) this.peerIndex.set(id, i)
      })
      this.lockstep = this.newLockstep()
      // 되받기 (2026-12-22): 손님끼리 못 붙었으면 방장이 넘겨준다 — 방장은 0번 자리
      if (!this.isHost && ids[0]) cfg.link.setHost(ids[0])
      cfg.link.onLack((id) => this.lockstep?.resendRelayed(id))
      cfg.link.onCtl((m, from) => this.onCtl(m, from))
      cfg.link.onPeerLeave((id) => this.onPeerGone(id))
      // 메시는 피어마다 다른 시점에 완성된다. 평소 패킷은 최근 8틱만 겹치므로,
      // 8틱 넘게 늦게 붙은 피어에게는 지난 입력을 몰아 보내야 그쪽이 멈추지 않는다
      cfg.link.onPeerJoin((id) => {
        if (this.disposed) return
        this.lockstep?.resendTo(id)
        this.checkJoinReady()
        this.askBack()
      })
      if (this.joiningIn) {
        // 세션이 열리기 전에 온 패킷은 받을 곳이 없었다 → 모두에게 지난 입력을 다시 달라고 한다
        cfg.link.sendCtl({ t: 'inputsPlease' })
        this.checkJoinReady()
      }
    }

    window.addEventListener('keydown', this.onKey)
    window.addEventListener('pagehide', this.onPageHide)
    document.addEventListener('pointerlockchange', this.onLockChange)
    window.addEventListener('resize', this.fit)
    this.fit()
    this.applyGfx(gfxMode())
    this.startLobbyBeacon()
    this.ticker = new Ticker(() => this.tick())
    this.ticker.start()
    this.showLoading()
    this.raf = this.autopilot ? (setTimeout(() => this.frame(performance.now()), 500) as unknown as number) : requestAnimationFrame(this.rafFrame)
    // 디버그·운영 훅. others = 나와 봇 자리를 뺀 '사람' 수 (방 지키기 스크립트가 판을 이어갈지 방을 다시 열지 정한다)
    ;(window as unknown as { __bd?: unknown }).__bd = {
      tick: () => this.state.tick,
      phase: () => this.state.phase,
      state: () => this.state,
      map: () => this.map,
      /** 내 지역 번호 · 그 지역의 판 (여러 지역이면 state() 의 몬스터 칸은 다른 지역일 수 있다) */
      area: () => this.state.players[this.cfg.localPlayer]?.area,
      /** 내 자리 번호 (여러 탭 P2P 확인에서 내 캐릭터를 찾는다) */
      me: () => this.cfg.localPlayer,
      view: () => areaView(this.state, this.viewArea),
      /** 보는 지역의 자리들 (출구 · 웨이포인트 · 포털 자리) — 브라우저 확인용 */
      layout: () => areaLayout(this.viewArea, this.map),
      others: () => this.state.players.filter((p, i) => i !== this.cfg.localPlayer && !p.left && !p.vacant && !this.cfg.bots?.[i]).length,
      names: () => this.names,
      bots: () => this.cfg.bots ?? [],
      stalls: () => ({ count: this.stallCount, ms: Math.round(this.stallMs), now: this.stallSince >= 0 ? Math.round(performance.now() - this.stallSince) : 0, waits: this.waitCount, waitMs: Math.round(this.waitMs) }),
      /** 멀티 계측: 지금 입력 지연(틱) · 방 통로 누적 수 · 피어별 왕복 시간 */
      delay: () => this.lockstep?.delay ?? 0,
      /** 지금 틱에서 입력을 기다리는 자리 번호들 · 자리마다 받은 가장 앞선 틱 */
      waitingOn: () => this.lockstep?.missing(this.state.tick) ?? [],
      latest: () => this.state.players.map((_, i) => this.lockstep?.latestFrom(i) ?? -1),
      net: () => ({ ...(this.cfg.link?.stats ?? {}), rtt: this.cfg.link?.rtt ?? 0, peers: this.cfg.link?.peers.size ?? 0 }),
      // P2P 확인용: 60틱마다의 상태 해시(틱 → 해시)와 받은 리싱크 수 — 탭끼리 같은 틱의 해시가 같으면 어긋나지 않은 것
      hashes: () => Object.fromEntries(this.hashes),
      // 난입 진행 (호스트): 판 보냄 · 준비 · 그 자리 입력을 받았나 · 가장 앞선 입력 틱 vs 지금 틱
      join: () => {
        const r = this.pendingRejoin
        return r ? { p: r.p, sent: r.sent, ready: r.ready, heard: this.lockstep?.heardFrom(r.p), latest: this.lockstep?.latestFrom(r.p), tick: this.state.tick, left: Math.round(r.deadline - performance.now()) } : null
      },
      resyncs: () => this.resyncs,
      audio: () => this.sfx.stats(),
      // 자동 화질 상태 (단계 · 프레임 간격 평균 · 3D 해상도 배율)
      gfx: () => ({ ...this.gfx, scale: this.renderer.renderScaleValue }),
      /** GPU: 컴파일된 셰이더 · 지오메트리 · 텍스처 수 (첫 던전 버벅임 확인 — 2026-09-20) */
      gpu: () => this.renderer.gpuInfo(),
      /** 실사 괴물 모델: 받은 종류 · 받는 중 · 실패 */
      models: () => this.renderer.monsterModels(),
      /** 확인용 카메라 당김 (0.3 = 가까이) */
      zoom: (k: number) => this.renderer.setDebugZoom(k),
      mv: () => this.renderer.debugMonsters(),
    }
  }

  /**
   * 게임 중에도 방을 방송한다(호스트만). 이게 없으면 시작하는 순간 방이 목록에서 사라져
   * 아무도 난입할 수 없다. 자리가 차면 'full', 세션이 끝나면 방송을 멈춘다.
   */
  private startLobbyBeacon(): void {
    const lobby = this.cfg.lobby
    const info = this.cfg.roomInfo
    if (!lobby || !info || !this.isHost) return
    const beat = () => {
      if (this.disposed) return
      // 용병 · 방 봇은 세지 않는다 — 자리를 채워도 방 목록에 '정원 참'으로 뜨지 않게 (난입하면 그 자리를 받는다 — joinSeat)
      // 사람들의 평균 레벨 · 템 수준 · 방장이 지금 있는 곳 (대기실 알림과 같게 — 전에는 게임이 시작되면 빠지고 위치는 늘 처음 마을이었다)
      const humans = this.state.players.filter((p, i) => !p.left && p.merc < 0 && !this.cfg.bots?.[i])
      const count = humans.length
      const lv = humans.length ? Math.round(humans.reduce((a, p) => a + p.level, 0) / humans.length) : 1
      const gs = humans.length ? Math.round(humans.reduce((a, p) => a + gearScore(p.equip), 0) / humans.length) : 0
      const lead = partyLeader(this.state)
      lobby.announce({
        code: this.cfg.link?.code ?? '',
        hostChar: this.state.players[0].char,
        hostName: this.cfg.names?.[0] ?? '',
        map: !this.arena && lead ? areaDef(lead.area).name : info.map,
        lv,
        gs,
        mode: info.mode as never,
        targetKills: info.targetKills,
        deathRule: info.deathRule,
        tier: info.tier,
        kind: info.kind,
        skin: info.skin,
        // 판 번호 — 빠지면 목록에서 "다른 판(옛 판)" 으로 보여 게임 중 난입이 모두 막혔다 (2026-10-26 멀티 점검 · 2026-10-09 판 번호 확인부터)
        ver: APP_VERSION,
        count,
        max: info.size,
        // 레벨 제한은 방장의 지금 레벨로 (판 중에 오른다)
        hostLv: this.state.players[0].level,
        lim: info.lim,
        even: info.even,
        state: this.state.phase === 'over' || count >= info.size || isTeamMatch(this.state) ? 'full' : 'playing',
      })
    }
    beat()
    this.lobbyBeacon = window.setInterval(beat, 2000)
  }

  /** 표시 이름: 닉네임이 있으면 닉네임, 없으면 캐릭터 이름(중복이면 번호) */
  private computeNames(): string[] {
    const base = displayNames(this.state.players.map((p) => p.char))
    return base.map((n, i) => {
      const p = this.state.players[i]
      if (p.vacant) return '빈 자리'
      // 용병 · 영상 동료는 캐릭터 이름 (그 자리에 앉았던 사람의 닉네임이 아니라)
      if (p.merc >= 0) return n
      const nick = this.cfg.names?.[i]?.trim()
      // 이름표 · 파티 칸 · 알림에 뜨는 닉네임도 가릴 말을 가린다 (방송 화면 — 2026-09-26)
      return nick ? maskShown(nick.slice(0, 8)) : n
    })
  }

  private newLockstep(): Lockstep {
    const start = this.cfg.resumeTick ?? 0
    const ls = new Lockstep(
      this.cfg.link!,
      this.cfg.delay ?? 3,
      this.cfg.localPlayer,
      this.peerIndex,
      this.cfg.chars.length,
      start,
    )
    this.cfg.bots?.forEach((b, i) => {
      if (b) ls.setBot(i)
    })
    // 이어서 시작하는 경우(난입), 지나간 틱은 빈 입력으로 메워 둔다.
    // **먼저** 해야 한다 — rejoin 은 기다림을 되살리므로 drop 뒤에 부르면 빈 자리를 다시 기다린다.
    if (start > 0) for (let i = 0; i < this.cfg.chars.length; i++) ls.rejoin(i, start)
    // 나간 자리 · 아직 아무도 없는 자리는 입력을 기다리지 않는다 (둘 다 dropped 에 들어 있다)
    for (const d of this.dropped) ls.drop(d)
    return ls
  }

  /** 렌더러를 만들고 세션 쪽 설정을 건다 (처음 · 분위기를 바꿀 때) */
  /**
   * 그래픽 장치가 멈춰 3D 화면을 잃었다 (그래픽 메모리 부족 · 드라이버 되살림 — 방송 프로그램과 같이 쓰면 난다). 전에는 아무 말 없이 까만 화면에 판만 흘러
   * 보이지 않는 채로 죽었다 (2026-12-23). 저장해 두고, 되살아날 때까지 덮개 때와 같은 보호를 받으며 서 있는다. 안 되살아나면 새로 고침을 권한다
   */
  private glLost = false
  private glLostAt = 0
  /** 지금 떠 있는 창이 "그래픽 장치가 멈췄습니다" 인가 (되살아나면 이 창만 닫는다) */
  private glBox = false
  private onGlLost = (): void => {
    if (this.disposed) return
    this.glLost = true
    this.dropSkinJob()
    this.syncSkinBtn()
    this.glLostAt = performance.now()
    this.saveMine(false)
    this.input.queueCmd(CMD_SKIN, 0)
  }
  /** 8초가 지나도 안 되살아나면 권한다 — 창을 닫아도 아직이면 다시 (전에는 한 번뿐이라 닫으면 보이지 않는 채로 맞아 죽었다) */
  private checkGlLost(now: number): void {
    if (!this.glLost || now - this.glLostAt < 8000 || !this.overlay.hidden) return
    this.askReload('그래픽 장치가 멈췄습니다')
    this.glBox = true
  }
  private askReload(title: string): void {
    this.saveMine(false)
    this.canClose = true
    this.showOverlay(title, '키운 것은 저장했습니다. 새로 고침한 뒤 첫 화면의 "불러오기"에서 이어서 할 수 있습니다.', [{ label: '새로 고침', primary: true, onClick: () => location.reload() }])
  }
  private canClose = false
  /** 게임 중이라 창을 닫을 때 한 번 물어야 하나 (main.ts beforeunload) */
  get playing(): boolean {
    return !this.disposed && !this.canClose && this.state.phase !== 'over'
  }
  private onGlBack = (): void => {
    if (this.disposed) return
    this.uncover()
    this.guard(() => this.renderer.restore())
    this.glLost = false
    this.canClose = false
    if (this.glBox && !this.overlay.hidden) this.hideOverlay()
    gfxLost(this.gfx, performance.now())
    this.applyGfxLevel()
  }

  private makeRenderer(prev?: Renderer3D): void {
    this.renderer = new Renderer3D(this.stage, this.map, prev)
    this.hookRenderer(this.renderer)
  }
  private hookRenderer(r: Renderer3D): void {
    r.setSummonLabel((by, seq) => {
      const i = this.donNames.get(`${by}:${seq}`)
      return i ? `${i.nick}님의` : undefined
    })
    r.setViewerLabel((id) => {
      const v = this.vnames.get(id)
      return v && (v.crown ? `👑 ${v.nick}` : v.nick)
    })
    r.setTombSource(() => this.tombs.get(this.viewArea))
  }

  private skinBtn!: HTMLButtonElement
  /** 미끄럼 스위치 하나 (🌙 ↔ ☀ · 시점): 처음 한 번 틀을 만들고 class `on` 만 바꿔 손잡이가 미끄러진다 (style.css .skin-sw) */
  private syncSwitch(el: HTMLButtonElement, on: boolean, cap: string, icons: [string, string], name: string, title: string): void {
    if (!el.querySelector('.sw-track')) {
      el.classList.add('skin-sw')
      el.setAttribute('role', 'switch')
      el.innerHTML = `<span class="sw-cap">${cap}</span><span class="sw-track"><b>${icons[0]}</b><b>${icons[1]}</b><i></i></span><span class="sw-name"></span>`
    }
    el.classList.toggle('on', on)
    el.setAttribute('aria-checked', String(on))
    ;(el.querySelector('.sw-cap') as HTMLElement).innerHTML = cap
    ;(el.querySelector('.sw-name') as HTMLElement).textContent = name
    el.title = title
  }

  /**
   * 🌙 ↔ ☀ 미끄럼 스위치 (2026-10-24 사용자: "바꾸는 단추인지 상태를 알려 주는 단추인지 개발자인 나도 늦게 알아차렸다 — 슬라이더나 누가 봐도 바꾸는 단추로"):
   * 양끝에 🌙 · ☀ · 손잡이는 지금 모드 쪽 · 위에 "모드 바꾸기 ↔"
   */
  private syncSkinBtn(): void {
    const job = this.skinJob
    const b = job ? job.to === 'bright' : isBright()
    const key = keyLabel('skin')
    const title = job ? `준비가 끝나면 바뀝니다 — 다시 누르면 그만둡니다 (${key})` : `${b ? '눌러서 🌙 무서운 모드로 바꾸기' : '눌러서 ☀ 철면수심 모드로 바꾸기'} (${key})`
    this.syncSwitch(this.skinBtn, b, `모드 바꾸기 <kbd>${key}</kbd>`, ['🌙', '☀️'], job ? '준비 중…' : b ? '철면수심 모드' : '무서운 모드', title)
    this.skinBtn.classList.toggle('busy', !!job)
  }

  private viewBtn!: HTMLButtonElement
  private syncViewBtn(): void {
    const f = this.input.fps
    // 단축키를 글자 오른쪽에 (2026-10-24 사용자: "시점 바꾸기 오른쪽 칸에 단축키라는 것도 보이게") — 키 설정을 따라간다
    this.syncSwitch(this.viewBtn, f, `시점 바꾸기 <kbd>${keyLabel('view')}</kbd>`, ['🗺️', '🎯'], f ? '3인칭' : '쿼터뷰', f ? `눌러서 쿼터뷰로 바꾸기 (${keyLabel('view')})` : `눌러서 3인칭으로 바꾸기 — 마우스로 둘러보기 · 오른쪽 버튼 = 1인칭 조준 (${keyLabel('view')})`)
    this.viewBtn.classList.add('view-sw')
  }

  /**
   * 쿼터뷰 ↔ 1인칭 (2026-10-24 사용자: "쿼터뷰 ↔ 1인칭 시점 전환이 가능한지 검토하고 적용 — 모드 전환처럼"). 내 화면만 바뀐다 — 판에는
   * 조준각 · 조준 거리 · 이동(1인칭은 시선 기준 자유 방향 ×100)이 그대로 실린다. 1인칭은 마우스를 화면에 가둔다(이 누름이 사용자 동작이라 바로 된다)
   */
  private toggleView(): void {
    if (!isTown(this.viewArea)) return this.sayMood()
    this.setView(!this.input.fps)
    saveViewPref(this.input.fps ? 'fps' : 'quarter')
  }
  /** 3인칭으로 들어섰으면 나아갈 쪽을 본다 */
  private lookAhead(): void {
    const me = this.state.players[this.cfg.localPlayer]
    if (this.input.fps && me?.area === this.viewArea) this.input.yaw = aheadAngle(this.viewArea, this.map, me.x, me.y)
  }
  private setView(fps: boolean): void {
    if (fps === this.input.fps) return
    this.input.fps = fps
    if (fps) {
      const me = this.state.players[this.cfg.localPlayer]
      if (me) this.input.yaw = angleToRad(me.aim)
      // 조금 내려다본다 (3인칭 카메라가 머리 위에서 앞 땅을 넓게 본다)
      this.input.pitch = -0.2
      // 창이 열려 있으면 닫힐 때 가둔다 (syncUi · hideOverlay)
      if (!this.input.uiOpen && this.overlay.hidden) this.input.lockPointer(true)
      this.renderer.notice('🎯 3인칭 — 마우스로 둘러보기 · 오른쪽 버튼을 누르는 동안 1인칭 조준 · W 앞 · A · D 옆걸음 · Esc 로 마우스 풀기', '#9ad8ff', 5)
    } else if (document.pointerLockElement) this.unlockPointer()
    this.syncViewBtn()
  }

  /**
   * 던전에서는 맵마다 모드 · 시점이 저절로 바뀐다 — 고르는 것은 마을에서만
   * (2026-12-24 사용자: "게임하면서 B, G 버튼을 안 누르게 되네 — 맵마다 랜덤하게 · 버튼은 대기실에서만 · 같은 방에서도 플레이어마다 다 다르게")
   */
  private sayMood(): void {
    this.renderer.notice('모드와 시점은 맵마다 저절로 바뀝니다 — 직접 고르는 것은 마을에서만', '#ffe2a0', 3)
  }
  private moodOf(area: number): { skin: Skin; fps: boolean } {
    return areaMood(this.cfg.seed, area, this.cfg.localPlayer)
  }
  /** 그 지역에 들어설 때의 모드 (마을 · 투기장은 하던 그대로) */
  private skinFor(area: number): Skin {
    return this.arena || isTown(area) ? skin() : this.moodOf(area).skin
  }

  /**
   * 🌙 ↔ ☀ (2026-10-23 사용자: "방을 새로 만들지 않아도"): 내 화면만 바꾼다(판은 분위기를 모른다). 글 · 맵 테마를 갈아 끼우고 렌더러를 새로 만든다
   * (GL 맥락은 넘겨받는다).
   * 2026-12-23 사용자: "멀티에선 한 명이 그냥 멈춰 있는 걸로 보일 텐데" — 덮개 뒤에서 만들면 바꾸는 사람이 2 ~ 4초 서 있고, 그 PC 가 멈추는 동안
   * 락스텝의 모두가 같이 멈췄다(셋이서 0.9 ~ 2.7초). → 하던 모드로 계속 싸우는 동안 뒤에서 조금씩 만들고(skinSteps), 다 되면 그 자리에서 넘어간다.
   * 준비 중에 다시 누르면 그만둔다
   */
  private switchSkin(): void {
    // 시작 덮개가 아직 떠 있을 때 바꾸면 그 덮개가 임자를 잃고 영영 안 걷혔다 (2026-12-23 사진 찍다 겪음)
    if (this.arena || this.loadEl || this.glLost || this.renderer.covering || !this.renderer.ready) return
    if (!isTown(this.viewArea)) return this.sayMood()
    if (this.skinJob) this.dropSkinJob()
    else {
      const to: Skin = isBright() ? 'dark' : 'bright'
      this.startSkinJob(to, false)
      this.renderer.notice(to === 'bright' ? '☀ 철면수심 모드 준비 중 — 하던 대로 하면 곧 바뀝니다' : '🌙 무서운 모드 준비 중 — 하던 대로 하면 곧 바뀝니다', '#ffe2a0')
    }
    this.syncSkinBtn()
  }

  /**
   * 뒤에서 준비 중인 다른 모드의 렌더러 — 다 되면 넘어간다. cover = 다른 모드의 지역에 막 들어섰다: 앞 렌더러는 덮개만 그리고
   * 준비에 몰아서 쓴다 (syncView) · 아니면 마을에서 G (하던 대로 그리는 동안 조금씩)
   */
  private skinJob: { to: Skin; cover: boolean; steps: Generator<boolean | void, void>; next?: Renderer3D } | null = null
  /** 지난 걸음의 시각 (stepSkin — 프레임 간격) */
  private skinAt = Infinity
  /** 이번 프레임의 draw 인자 (뒤에서 준비하는 렌더러도 같은 판을 그린다) */
  private drawArgs!: Parameters<Renderer3D['draw']>

  private startSkinJob(to: Skin, cover: boolean): void {
    this.dropSkinJob()
    this.skinAt = Infinity
    this.skinJob = { to, cover, steps: this.skinSteps(this.map, to) }
  }

  private *skinSteps(map: GameMap, to: Skin): Generator<boolean | void, void> {
    while (this.renderer.prebuildStep(map, to)) yield
    // 화질을 바꾸는 중이면 그것부터 — 그림자 · 후처리 설정은 두 렌더러가 같이 쓴다
    while (this.renderer.qualityBusy && !this.renderer.waiting) yield
    const next = new Renderer3D(this.stage, map, this.renderer, true)
    this.skinJob!.next = next
    this.hookRenderer(next)
    const q = GFX_STEPS[this.gfx.level]
    next.setQuality(q.rich, q.rich, q.lite)
    yield
    const draw = (): void => {
      const { fpsPlayer, fpsYaw, fpsPitch } = this.renderer
      Object.assign(next, { fpsPlayer, fpsYaw, fpsPitch })
      next.draw(...this.drawArgs)
    }
    for (let r = next.bgStep(draw); !r.done; r = next.bgStep(draw)) yield r.value
  }

  /** 뒤에서 준비하는 한 걸음 — 다 됐으면 이번 프레임부터 새 분위기로 그린다 */
  private stepSkin(): void {
    const j = this.skinJob
    if (!j) return
    // 잔걸음(바닥 섞기 지도)은 한 프레임에 몇 ms 만큼 몰아서 · 덮개 뒤에서는 넉넉히
    const t0 = performance.now()
    // 느린 PC 는 프레임마다 따로 드는 값(판 · 브라우저)이 커서, 24ms 씩 끊으면 덮개가 두 배 길었다 (2026-12-24 계측) — 지난 프레임이 길었으면 그만큼 몰아서
    const budget = j.cover ? Math.min(COVER_MAX_MS, Math.max(COVER_MS, (t0 - this.skinAt) * 0.6)) : j.next ? 0 : 4
    this.skinAt = t0
    let done = false
    // 맵은 베끼지 않고 색 표만 잠깐 바꿔 준다 — 길 · 문 자리가 맵 객체에 매여 있어(core/world layouts), 베낀 맵으로 지으면 길이 사라졌다
    const map = this.map
    try {
      withSkin(j.to, () => {
        skinMap(map)
        let r: IteratorResult<boolean | void, void>
        do r = j.steps.next()
        while (!r.done && !r.value && performance.now() - t0 < budget)
        done = !!r.done
      })
    } catch (e) {
      // 준비가 실패해도 하던 모드로 계속 간다
      this.dropSkinJob()
      this.uncover()
      this.syncSkinBtn()
      reportError(e)
      return
    } finally {
      skinMap(map)
    }
    if (!done) return
    this.skinJob = null
    if (!j.cover) this.applySkin(j.to, true)
    this.renderer = j.next!
    this.renderer.front(j.cover)
    this.applyGfxLevel()
    if (!j.cover) this.areaBanner()
  }

  private dropSkinJob(): void {
    const next = this.skinJob?.next
    this.skinJob = null
    next?.abort()
  }

  /** 덮개 뒤에서 짓던 것을 못 쓰게 됐다 — 하던 모드 그대로 새 지역에 들어선다 */
  private uncover(): void {
    if (!this.renderer.waiting) return
    this.renderer.waiting = false
    this.applySkin(this.renderer.bright ? 'bright' : 'dark')
    this.renderer.setMap(this.map)
    this.areaBanner()
  }

  /** save = 내가 고른 것 (맵마다 저절로 바뀐 것은 적지 않는다) */
  private applySkin(s: Skin, save = false): void {
    setSkin(s)
    if (save) {
      saveSkinPref(s)
      // 방장이 바꾸면 나중에 난입하는 사람 · 방 목록도 그 분위기로
      if (this.isHost) {
        this.cfg.skin = s
        if (this.cfg.roomInfo) this.cfg.roomInfo.skin = s
      }
    }
    for (const m of this.maps.values()) skinMap(m)
    this.sfx.setBgmStyle(s)
    this.syncSkinBtn()
  }

  /** 지역의 맵 (없으면 만든다) */
  private mapOf = (area: number): GameMap => {
    let m = this.maps.get(area)
    if (!m) {
      m = this.arena ? buildMap(this.mapIdFor(), this.cfg.mapScale ?? scaleForPlayers(this.cfg.chars.length), this.cfg.seed) : buildAreaMap(this.cfg.seed, area)
      // 분위기 테마(색 · 빛 · 안개)를 입힌다 — 그림만 바뀌고 타일 · 판정은 그대로 (game/skin.ts)
      skinMap(m)
      this.maps.set(area, m)
    }
    return m
  }

  /** 화면이 보는 지역의 맵 */
  private get map(): GameMap {
    return this.mapOf(this.viewArea)
  }

  /** 화면이 볼 지역: 살아 있으면 내 지역, 죽어서 남을 보고 있으면 그 사람의 지역 */
  private wantedArea(): number {
    const me = this.state.players[this.cfg.localPlayer]
    const spec = this.spectate >= 0 ? this.state.players[this.spectate] : undefined
    if (me && !me.alive && spec && spec.alive) return spec.area
    return me?.area ?? 0
  }

  /**
   * 마을에서 쉬는 동안 첫 던전 준비를 나눠 한다 (2026-09-23 — renderer3d `prebuilt` 주석).
   * 차례: 다음 지역 맵 만들기 → 그 3D 세계를 한 걸음씩(바닥 6 줄 · 세계 · 시야 덮개) → 텍스처 올리기 · 셰이더 컴파일(renderer.prepStep).
   * 다음 지역 = 마을 출구로 이어진 곳 + 이 막에서 연 가장 깊은 웨이포인트(이어 하는 사람은 거기로 바로 간다).
   * 맵은 시드만으로 정해지니(buildAreaMap) 미리 만들어도 모두의 판이 같다.
   *
   * 속도 제한 (v0.43.1 — 사용자: "야영지에서도 몇 초 후 약간 버벅임 · 컴파일에 제한을 둬서 천천히 나눠서"):
   * - 한 걸음 뒤에는 PREP_GAP 이상, 그 걸음에 든 시간의 PREP_RATIO 배만큼 쉰다 — 무거운 걸음일수록 오래 쉰다.
   * - 화면이 이미 끊기고 있으면(지난 프레임이 PREP_SLOW_DT 초를 넘고, 그 PC 의 평소보다도 1.5배 길었음) 한 걸음을 건너뛰고 더 쉰다.
   *   평소를 안 보면 늘 30장이 안 나오는 PC 는 준비를 한 번도 못 해, 지역을 옮길 때 덮개 뒤에서 몰아 하며 몇 초씩 멈췄다 (2026-12-24 계측)
   * - 마을에 들어선 뒤 PREP_START 는 아무것도 하지 않는다(첫 그림 · 모델 받기와 겹치지 않게).
   */
  private idlePrep(now: number, dt: number): void {
    this.dtAvg += (dt - this.dtAvg) * 0.05
    if (this.arena || this.skinJob) {
      this.prepAt = now + PREP_START
      return
    }
    // 이웃 지역의 맵(하나에 50 ms 안팎)은 들어서는 덮개 뒤에서 만들어 둔다 — 걷는 중에 만들면 그 장면이 멈칫했다 (2026-12-23 브라우저 넷 계측)
    if (this.renderer.covering) {
      const t = this.prepTargets().find((id) => !this.maps.has(id))
      if (t !== undefined) this.mapOf(t)
      return
    }
    if (now < this.prepAt || document.hidden) return
    // 던전에서도 한다 — 싸우지 않을 때만 (2026-10-08: 마을에서만 하던 것이라 던전에서 다음 지역 · 처음 보는 효과를 첫 장면에 컴파일해 멈췄다)
    if (!isTown(this.viewArea) && this.fightNear()) {
      this.prepAt = now + PREP_BACKOFF
      return
    }
    if (dt > Math.max(PREP_SLOW_DT, this.dtAvg * 1.5)) {
      this.prepAt = now + PREP_BACKOFF
      return
    }
    const t0 = performance.now()
    const more = this.prepOne()
    const spent = performance.now() - t0
    this.prepAt = now + (more ? Math.max(PREP_GAP, spent * PREP_RATIO) : 1000)
  }

  /** 평소 프레임 간격 (초) */
  private dtAvg = 0

  /** 미리 지을 지역: 이웃 + 이 막에서 연 가장 깊은 웨이포인트 */
  private prepTargets(): number[] {
    const me = this.state.players[this.cfg.localPlayer]
    const a = areaDef(this.viewArea)
    const targets = [...a.links.filter((l) => !isTown(l))]
    let deep = -1
    for (const id of WAYPOINTS) if (me && (me.wps & wpBit(id)) && !isTown(id) && !areaDef(id).retired && areaDef(id).act === a.act) deep = id
    if (deep >= 0 && !targets.includes(deep)) targets.push(deep)
    return targets
  }

  /** 준비 한 걸음. 할 일이 남았으면 true */
  private prepOne(): boolean {
    const targets = this.prepTargets()
    for (const t of targets) {
      if (!this.maps.has(t)) {
        this.mapOf(t)
        return true
      }
    }
    for (const t of targets) if (this.renderer.prebuildStep(this.mapOf(t), this.skinFor(t))) return true
    return this.renderer.prepStep()
  }

  /** 지역이 바뀌었으면 3D 세계를 그 지역 맵으로 바꾼다 */
  private syncView(): void {
    const want = this.wantedArea()
    if (want === this.viewArea) return
    this.viewArea = want
    const to = this.skinFor(want)
    this.dropSkinJob()
    if (to !== skin()) this.applySkin(to)
    this.renderer.waiting = (to === 'bright') !== this.renderer.bright
    if (this.renderer.waiting) {
      // 다른 모드의 렌더러로 넘어간다: 덮개 뒤에서 짓는다 (stepSkin)
      this.renderer.wait()
      this.startSkinJob(to, true)
      // 화질을 바꾸던 중이면 기다리지 않고 바로
      this.applyGfxLevel()
    } else this.renderer.setMap(this.map)
    if (!this.arena && !isTown(want) && !this.touch) this.setView(this.moodOf(want).fps)
    this.lookAhead()
    if (this.swcol) this.swcol.hidden = this.arena || !isTown(want)
    if (!this.arena) {
      const ad = areaDef(want)
      this.sfx.setArea(ad.act, ad.kind === 'town')
    }
    this.prev = interpSnapshot(areaView(this.state, want))
    if (this.waypoints?.open) this.waypoints.toggle(false)
    this.areaBanner()
  }

  /** 지역 이름 배너 (들어설 때) */
  private areaBanner(): void {
    if (this.arena) return
    const a = areaDef(this.viewArea)
    const t = this.state.tier ?? 0
    const tag = t > 0 ? `${TIER_LABEL[t]} · ` : ''
    const sub = a.kind === 'town'
        ? `${tag}${a.act + 1}막 · ${a.lore ?? '안전지대'}`
        : `${isBright() ? '☀ 철면수심 모드' : '🌙 무서운 모드'}${this.touch ? '' : this.moodOf(a.id).fps ? ' · 3인칭' : ' · 쿼터뷰'} · ${tag}지역 레벨 ${areaLevel(a.id, t)}${a.lore ? ` · ${a.lore}` : ''}`
    this.renderer.banner(a.name, sub)
    this.renderer.areaCard(a.map, a.name, sub, a.links.map((id) => areaDef(id).map))
  }

  /** 곁에서 싸우는 괴물이 있나 (웨이포인트 창을 열지 말지 — 2026-09-25) */
  private fightNear(): boolean {
    const me = this.state.players[this.cfg.localPlayer]
    if (!me) return false
    for (const m of this.view().monsters) {
      if (m.hp <= 0) continue
      if ((m.x - me.x) ** 2 + (m.y - me.y) ** 2 <= Session.FIGHT_R * Session.FIGHT_R) return true
    }
    return false
  }

  /** 내 캐릭터가 웨이포인트 곁에 서 있나 (창을 열 때) */
  private nearWaypoint(): boolean {
    const me = this.state.players[this.cfg.localPlayer]
    if (!me || !me.alive || me.downed || me.left) return false
    const l = areaLayout(me.area, this.mapOf(me.area))
    return !!l.wp && Math.hypot(me.x - l.wp.x, me.y - l.wp.y) <= 60
  }

  /** 화면·소리가 보는 판 (내 지역) */
  private view(): GameState {
    return areaView(this.state, this.viewArea)
  }

  private get arena(): boolean {
    return this.cfg.kind === 'arena'
  }

  /** 투기장 맵 (방장이 고른 덕의 맵). 던전은 지역마다 world.ts 가 정한다 */
  private mapIdFor(): MapId {
    const m = this.cfg.mapId && !MAPS[this.cfg.mapId]?.fixedScale ? this.cfg.mapId : 'studio'
    return m
  }

  private matchCfg(seed: number): Parameters<typeof createState>[0] {
    return {
      seed,
      sheets: this.sheetsFor(),
      chars: this.cfg.chars,
      absent: this.cfg.absent,
      deathRule: this.cfg.deathRule,
      tier: this.arena ? 0 : this.cfg.tier ?? 0,
      mode: this.arena ? 'arena' : 'dungeon',
      teams: this.arena ? this.cfg.teams : undefined,
      targetKills: this.cfg.targetKills,
      // 방장이 연 가장 뒤 막의 마을에서 시작한다 (디아블로 2)
      area: this.arena ? undefined : ACTS[actReached(this.sheetsFor()[0]?.quests ?? [])].town,
      // 동료 봇 = 용병: 1번 자리(방장·혼자 하는 나)를 따라다닌다 (GUIDE 8장 — D4 에서 마을의 용병 대장으로 옮긴다)
      follow: this.arena ? undefined : this.cfg.chars.map((_, i) => (i !== 0 && (this.cfg.mode === 'solo' || this.cfg.bots?.[i]) ? 0 : -1)),
    }
  }

  /**
   * 자리별 기록. 사람은 받은 것(내 것은 세이브), 봇은 **방장에 맞춘 한 벌** — 레벨 · 그 레벨짜리 장비 · 스킬 · 능력치.
   * 전에는 레벨만 맞고 맨몸이라 "하다가 껐다 다시 켜면 봇이 너무 약했다"(2026-09-20 제보).
   * 방장(0번 자리) 기준인 것이 중요하다 — 내 세이브로 정하면 사람마다 봇이 달라져 판이 어긋난다(락스텝).
   */
  private sheetsFor(): (Sheet | undefined)[] {
    const tier = this.cfg.tier ?? 0
    const sheets = this.cfg.sheets
    // 방장 = 0번 자리. 아직 안 왔으면 자리 순서로 처음 있는 사람 (모두가 같은 답을 낸다)
    const host = sheets?.[0] ?? sheets?.find((s) => s)
    const hostLvl = host?.level ?? 1
    const hostAt = host ? tierSheet(host, tier) : undefined
    const hostQuests = hostAt?.quests ?? []
    const hostBonus = questPoints(hostQuests) + (hostAt?.spx ?? 0)
    // 템 수준도 방장에 맞춘다 (레벨만 보면 장비를 안 갈아입은 방장 곁에 봇만 번쩍인다)
    const hostIlvl = gearLevelOf(host)
    const hostMlv = host?.mlv ?? 0
    const even = this.arena && !!this.cfg.even
    return this.cfg.chars.map((c, i) => {
      const s = sheets?.[i]
      if (even) return evenSheet(s, c)
      // 퀘스트·웨이포인트는 이 판의 난이도 것으로 (악몽·지옥은 따로 진행한다 — 디아블로 2)
      if (s) return tierSheet(s, tier)
      const botSeat = this.cfg.mode === 'solo' || this.cfg.bots?.[i]
      return botSeat ? botSheet(c, hostLvl, hostIlvl, this.cfg.seed + i * 977, hostQuests, hostBonus, hostMlv) : undefined
    })
  }

  /**
   * 내 캐릭터를 세이브에 적는다. **하드코어는 마을에 있을 때만** — 던전에서 적으면 탈락해도 얻은 것이 남는다(GUIDE 5.3).
   * 탈락했으면 적지 않는다(마지막으로 마을에 들어온 뒤 얻은 것을 잃는다).
   */
  /**
   * 탭을 닫거나 새로 고칠 때 저장한다 (2026-11-12 멀티 검토): 자동 저장은 30초에 한 번이라 새로 고치면(방장 · 손님 누구든 — 멀티에서는 곧
   * 난입으로 돌아온다) 그 사이에 주운 것 · 경험치를 잃었다. 저장 규칙(하드코어는 마을에서만 · 난입 관전 중에는 안 함)은 saveMine 그대로
   */
  private onPageHide = (): void => {
    if (!this.disposed && this.state.phase !== 'over') this.saveMine(false)
  }

  /** 저장 실패는 한 번만 알린다 */
  private saveWarned = false
  private saveMine(final: boolean): void {
    const me = this.state.players[this.cfg.localPlayer]
    if (!me || me.vacant || this.joiningIn) return
    void final
    if (this.state.mode === 'dungeon' && this.state.deathRule === 2 && (me.out || !isTown(me.area))) return
    this.notePlayed()
    commitSheet(me, this.state.tier ?? 0, this.played.map((sec, act) => ({ act, sec })).filter((x) => x.sec > 0))
    this.played = [0, 0, 0, 0]
    this.lastSave = performance.now()
    if (saveFailed() && !this.saveWarned) {
      this.saveWarned = true
      this.renderer.hud.notice('브라우저에 저장하지 못했습니다 — 로비로 나가 "불러오기" 창의 "파일로 내보내기"로 받아 두세요', '#ff9a8a', 12)
    }
  }

  /** 지난번부터 흐른 시간을 지금 내가 있는 막에 더한다 (창이 숨겨져 멈춘 시간·10초 넘는 틈은 빼고) */
  private notePlayed(): void {
    const now = performance.now()
    const dt = (now - this.playedAt) / 1000
    this.playedAt = now
    const me = this.state?.players[this.cfg.localPlayer]
    if (this.arena || !me || me.vacant || dt <= 0 || document.hidden) return
    this.played[areaDef(me.area).act] += Math.min(dt, 60)
  }

  private makeBots(seed: number): void {
    this.bots = this.cfg.chars.map((_, i) => this.newBot((seed ^ 0x9e37) + i * 7919))
  }

  private newBot(seed: number): BotMemory | PvpBotMemory {
    return this.arena ? makePvpBot(seed) : makeBot(seed)
  }

  /** 봇 입력. 봇 판단이 예외를 내도 그 봇만 가만히 선다 — 입력이 없으면 락스텝이 그 자리를 영영 기다린다 */
  private botFor(i: number, diff: Difficulty): Input {
    try {
      return this.botThink(i, diff)
    } catch (e) {
      reportError(e)
      return IDLE
    }
  }
  /** 봇 입력 (던전 동료 · 투기장 상대) */
  private botThink(i: number, diff: Difficulty): Input {
    const a = this.state.players[i]?.area ?? 0
    const v = areaView(this.state, a)
    if (this.arena) return pvpBotInput(v, this.mapOf(a), i, this.bots[i] as PvpBotMemory, diff)
    const inp = botInput(v, this.mapOf(a), i, this.bots[i] as BotMemory, diff)
    // 봇 동료는 레벨이 오르면 포인트를 스스로 쓴다 (명령으로 — 모두의 sim 이 같게): 스킬을 판을 시작할 때와 같은 차례로
    // (botSkillNext — 2026-10-09 예전에는 게임 중 레벨업의 스킬 포인트를 남겨 두었다). 능력치 · 숙련은 sim 이 저절로 올린다
    const bp = this.state.players[i]
    const spend = bp && !inp.cmd ? botSpendCmd(bp) : null
    return spend ? { ...inp, ...spend } : inp
  }

  private get isHost(): boolean {
    return this.cfg.mode === 'p2p' && this.cfg.link?.role === 'host'
  }

  /**
   * 자동 화질 (2026-09-23 최적화 · 2026-12-23 저사양 노트북): 판을 만들 때 GPU 를 잠깐 재고(gpuProbe) 지난 판의 단계를 참고해 시작 단계를 고르고,
   * 도는 동안 프레임 간격으로 오르내린다. 단계와 규칙은 gfxlevel.ts
   */
  private gfx = newGfx()

  private applyGfx(mode: GfxMode): void {
    this.gfx.mode = mode
    if (mode === 'auto') {
      const k = window.devicePixelRatio || 1
      this.gfx.level = startLevel(gpuProbe(), Math.min(GL_PIXELS, window.innerWidth * window.innerHeight * k * k), savedGfx())
      if (softwareGl) this.renderer.hud.notice('그래픽 가속이 꺼져 느립니다 — 브라우저 설정의 "시스템" 에서 켜 주세요', '#ff9a8a', 15)
    }
    this.applyGfxLevel()
  }

  private applyGfxLevel(): void {
    const step = GFX_STEPS[this.gfx.level]
    this.renderer.setRenderScale(step.scale)
    // 느린 기기(내장 그래픽)는 해상도보다 그림자 맵 · 후처리 · 모형의 면 수가 더 무겁다.
    // 판 도중이면 새 설정의 셰이더를 먼저 나눠 만들고 바꾼다 (renderer setQuality — 바로 바꾸면 장면 전체를 다시 컴파일하며 1 ~ 2초 멈췄다)
    this.renderer.setQuality(step.rich, step.rich, step.lite)
    // 가장 낮은 단계에서는 소리도 가볍게 (2026-09-25 개선 11 — 소리가 늘어 느린 PC 에서 끊길 수 있다). 다시 오르면 되돌린다 —
    // 단계를 여덟로 늘린 뒤로는 그래픽카드만 바빠도(4단계 ~) 그 판 내내 소리가 줄어 있었다 (2026-12-23)
    this.sfx.setLite(this.gfx.level === GFX_STEPS.length - 1)
  }

  private autoQuality(ms: number): void {
    // 덮개 뒤 · 새 셰이더를 만드는 동안의 긴 프레임은 화질 탓이 아니다
    if (document.hidden || !this.renderer.ready || this.renderer.covering || this.renderer.qualityBusy || this.skinJob) return
    if (!tuneGfx(this.gfx, ms, performance.now())) return
    this.applyGfxLevel()
    saveGfx(this.gfx.level)
  }

  private fit = (): void => {
    const w = window.innerWidth
    const h = window.innerHeight
    // 화면 비율에 맞춰 논리 폭을 바꾼다 → 폰 가로에서 좌우 검은 여백이 거의 사라진다.
    // 논리 높이는 창 높이를 따른다(HUD 크기 설정 — hud.ts setViewSize). 폰은 터치 단추 크기 때문에 720 고정
    setViewSize(w, h, isTouchDevice() ? 0 : hudScale())
    this.stage.style.width = `${VIEW_W}px`
    this.stage.style.height = `${VIEW_H}px`
    // flex 로 가운데 두면 화면보다 큰 요소가 한쪽으로 쏠린다(폰에서 오른쪽으로 붙던 원인).
    // 절반씩 되돌리는 translate 로 정확히 가운데에 놓는다.
    const s = Math.min(w / VIEW_W, h / VIEW_H)
    this.stage.style.transform = `translate(-50%, -50%) scale(${s})`
    // 캔버스는 화면에 보이는 크기(배율 s)대로 또렷하게 그린다
    setStageScale(s)
    this.renderer.resize()
    this.skinJob?.next?.resize()
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') this.escAt = performance.now()
    if (e.key === 'Enter' && e.altKey && !this.touch) {
      toggleFullscreen()
      e.preventDefault()
      return
    }
    if (e.key === 'Enter' && this.chat && !e.isComposing) {
      this.chat.show()
      e.preventDefault()
      return
    }
    // 창 · 기타 키는 설정에서 바꿀 수 있다 (keymap.ts — e.code 로 보므로 한글 입력 상태에서도 된다)
    if (isKey(e, 'donHold') && !this.arena) {
      stream.hold = !stream.hold
      this.renderer.notice(stream.hold ? `⏸ 후원 방해 이벤트 잠깐 멈춤 — 받은 후원은 기다립니다 (${keyLabel('donHold')} 로 풀기)` : '▶ 후원 방해 이벤트 다시 — 기다리던 것이 차례로 일어납니다', stream.hold ? '#ffd24a' : '#7dffc4', 3)
      return
    }
    if (isKey(e, 'view') && !this.arena && !this.touch) {
      this.toggleView()
      return
    }
    if (isKey(e, 'skin') && !this.arena) {
      this.switchSkin()
      return
    }
    if (isKey(e, 'lobby') && this.overlay.hidden) {
      this.confirmExit()
      return
    }
    if (isKey(e, 'mute')) {
      this.sfx.toggle()
      this.syncMute()
      return
    }
    // 가방 창: I 또는 Tab (Esc 로도 닫힌다)
    if (isKey(e, 'bag') || e.key === 'Tab') {
      if (this.overlay.hidden) this.inventory.toggle()
      e.preventDefault()
      return
    }
    // 보관함 · 상인 창과 같이 연 가방이면 Esc 는 그 창째 닫는다 (가방도 같이)
    if (e.key === 'Escape' && this.inventory.closeAsk()) {
      e.preventDefault()
      return
    }
    if (e.key === 'Escape' && this.inventory.open && !this.bagDocked) {
      this.inventory.toggle(false)
      e.preventDefault()
      return
    }
    // 퀘스트 기록: J
    if (isKey(e, 'quest') && !this.arena) {
      // Esc 메뉴 뒤에서는 열지 않는다 (가방 · 스킬 · 능력치와 같게 — 2026-10-08)
      if (this.overlay.hidden) this.openCenter('quests')
      e.preventDefault()
      return
    }
    if (e.key === 'Escape' && this.quests.open) {
      this.quests.toggle(false)
      e.preventDefault()
      return
    }
    // 전체 지도: M (2026-09-20 — 미니맵은 주변만 보여 준다)
    if (isKey(e, 'map') && !this.arena) {
      if (this.overlay.hidden) {
        this.renderer.mapOpen = !this.renderer.mapOpen
        this.sfx.ui(this.renderer.mapOpen)
      }
      this.applyKeys()
      e.preventDefault()
      return
    }
    if (e.key === 'Escape' && this.renderer.mapOpen) {
      this.renderer.mapOpen = false
      this.applyKeys()
      e.preventDefault()
      return
    }
    // 스킬 창: K (Esc 로도 닫힌다)
    if (isKey(e, 'skills')) {
      if (this.overlay.hidden) this.openCenter('skills')
      e.preventDefault()
      return
    }
    if (e.key === 'Escape' && this.skills.open) {
      this.skills.toggle(false)
      e.preventDefault()
      return
    }
    // 능력치 창: C (Esc 로도 닫힌다)
    if (isKey(e, 'attr') && !this.arena) {
      if (this.overlay.hidden) this.openCenter('chars')
      e.preventDefault()
      return
    }
    if (e.key === 'Escape' && this.chars.open) {
      this.chars.toggle(false)
      e.preventDefault()
      return
    }
    // 마을 NPC: 곁에서 F 로 창을 연다 (닫을 때도 F · Esc)
    const use = isKey(e, 'use')
    if (this.town.open && (use || e.key === 'Escape')) {
      this.town.show(null)
      e.preventDefault()
      return
    }
    if (use && !this.arena && this.overlay.hidden) {
      const me = this.state.players[this.cfg.localPlayer]
      const npc = me && me.alive && !me.left ? npcNear(me.area, me.x, me.y) : null
      if (npc) {
        this.closeCenter('town')
        this.town.show(npc)
        return
      }
    }
    // 웨이포인트: 곁에서 F 로 창을 연다 (닫을 때도 F · Esc)
    if (this.waypoints.open && (use || e.key === 'Escape')) {
      this.waypoints.toggle(false)
      e.preventDefault()
      return
    }
    if (use && !this.arena && this.overlay.hidden && this.nearWaypoint()) {
      // 싸우는 중에는 창을 열지 않는다 (2026-09-25 사용자: "웨이포인트 찍고 나면 창이 떠서 전투 중에 방해된다").
      // 웨이포인트는 밟는 순간 이미 열렸다고 알려 주었으니, 여기서는 F 를 줍기 · 일으키기로 흘려보낸다
      if (this.fightNear()) {
        const now = performance.now()
        if (now - this.lastWpHint > 5000) {
          this.lastWpHint = now
          this.renderer.hud.notice(`웨이포인트 — 적을 정리한 뒤 ${keyLabel('use')} 로 이동 창`, '#7ab8ff')
        }
        return
      }
      // 막 밟아서 연 참이면 알리기만 (밟자마자 F 를 눌러 창이 뜨고 ✕ 를 따로 눌러야 했다 — 2026-09-25 사용자)
      if (performance.now() - this.wpFoundAt < 4000) return
      this.closeCenter('waypoints')
      this.waypoints.toggle(true)
      return
    }
    if (this.spectate >= 0 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || isKey(e, 'left') || isKey(e, 'right'))) {
      const next = this.nextAlive(e.key === 'ArrowLeft' || isKey(e, 'left') ? this.spectate - 2 : this.spectate)
      if (next >= 0) this.spectate = next
      e.preventDefault()
      return
    }
    // 신호: 커서가 가리키는 곳에 "여기" 를 찍는다 (협동이라 언제나)
    if (isKey(e, 'mark')) {
      this.sendMark()
      e.preventDefault()
      return
    }
    // 빠른 감정 표현: 7·8·9 (1·2 는 스킬, 3 은 물약 자리 — GUIDE 16장)
    if (!this.pickerOpen && (e.key === '7' || e.key === '8' || e.key === '9')) {
      this.sendEmote(Number(e.key) - 6)
      e.preventDefault()
      return
    }
    if (e.key === 'Escape') {
      if (this.state.phase === 'over') return
      if (this.pickerOpen) {
        // 취소 = 지금 캐릭터 그대로
        this.input.pendingChar = CHARACTER_LIST.findIndex((c) => c.id === this.state.players[this.cfg.localPlayer].char) + 1
        e.preventDefault()
        return
      }
      // 방금 마우스가 풀리며 메뉴가 열렸으면(창 모드 3인칭 — onLockChange) 그 Esc 로 다시 닫지 않는다
      if (performance.now() - this.menuByUnlockAt < 400) {
        e.preventDefault()
        return
      }
      if (this.overlay.hidden) this.showMenu()
      else this.hideOverlay()
      e.preventDefault()
    }
  }

  /** 전체 화면 단추 글자 (fullscreenchange) */
  private syncFs: () => void = () => {}
  /** 내가 마우스를 푼 때 · 마우스가 풀려 메뉴를 연 때 */
  private selfUnlockAt = -1e9
  private menuByUnlockAt = -1e9
  /**
   * 마지막 Esc · 창이 닫힌 시각. Esc 로 창(가방 · 스킬 · 능력치 …)을 닫으면 3인칭 마우스를 다시 가두는데, 크롬은 Esc 바로 뒤의 잠금을
   * 사용자가 푼 것으로 끊어 onLockChange 가 메뉴를 열었다 (2026-10-25 사용자: "창에서 Esc 를 누르면 메뉴가 아니라 창이 닫히게")
   */
  private escAt = -1e9
  private uiClosedAt = -1e9
  private unlockPointer(): void {
    this.selfUnlockAt = performance.now()
    document.exitPointerLock()
  }
  /**
   * 3인칭에서 마우스가 내 뜻이 아니게 풀렸다 — 창 모드에서는 브라우저가 Esc 로 마우스를 풀고 그 Esc 가 페이지로 안 올 때가 있다 → 메뉴를 연다
   * (2026-10-24 사용자: "3인칭에서 Esc 를 눌렀을 때 커서가 안 보인다")
   */
  private onLockChange = (): void => {
    if (document.pointerLockElement || !this.input.fps || this.disposed) return
    if (performance.now() - this.selfUnlockAt < 300 || this.input.uiOpen || !this.overlay.hidden || this.state.phase === 'over') return
    // Esc 로 창을 막 닫은 참이면 메뉴를 열지 않는다 (그 Esc 는 창 닫기로 이미 썼다)
    if (performance.now() - this.escAt < 500 && performance.now() - this.uiClosedAt < 500) return
    this.menuByUnlockAt = performance.now()
    this.showMenu()
  }

  /** 키 설정이 바뀌면 조작 안내 띠 · 창 단추 글자를 다시 쓴다 (2026-09-23 키 재설정) */
  private refreshKeyLabels(): void {
    const bar = this.stage.querySelector('.keys') as HTMLElement | null
    if (bar) bar.innerHTML = keysHintHtml()
    if (this.viewBtn) this.syncViewBtn()
    if (this.skinBtn) this.syncSkinBtn()
    this.syncMute()
    const lob = this.stage.querySelector('#btn-lobby')
    if (lob) lob.innerHTML = `로비로<kbd>${keyLabel('lobby')}</kbd>`
    const act: Record<string, Parameters<typeof keyLabel>[0]> = { bag: 'bag', skill: 'skills', attr: 'attr', quest: 'quest', map: 'map' }
    this.stage.querySelectorAll<HTMLButtonElement>('.wbtn').forEach((b) => {
      const a = act[b.dataset.win as string]
      if (!a) return
      const sm = b.querySelector('small')
      if (sm) sm.textContent = keyLabel(a)
      b.title = `${b.firstChild?.textContent ?? ''} (${keyLabel(a)})`
    })
  }

  private applyKeys(): void {
    const el = this.stage.querySelector('.keys') as HTMLElement | null
    // 전체 지도가 열려 있으면 띠를 감춘다 — 지도 위에 겹쳐 글자가 섞인다 (2026-09-20) · 레벨 5 가 넘으면 저절로 감춘다 (2026-10-24 사용자)
    if (el) el.hidden = !this.keysShown || this.renderer?.mapOpen === true || this.keysPast
  }
  /** 조작 안내 띠: 내 캐릭터가 레벨 5 를 넘었다 — 그 뒤로는 키를 익혔다고 본다 */
  private keysPast = false

  /**
   * 오른쪽 아래 창 단추 (2026-09-20 사용자: "가방 · 스킬 · 능력치 · 퀘스트는 단축키 안 써도 클릭으로 열 수 있게").
   * 누르면 단축키와 똑같이 여닫는다. 투기장에는 능력치 · 퀘스트가 없다.
   */
  private bindWinButtons(): void {
    const box = this.stage.querySelector('#winbtns') as HTMLElement | null
    if (!box) return
    const open: Record<string, () => void> = {
      bag: () => this.inventory.toggle(),
      skill: () => this.openCenter('skills'),
      attr: () => this.openCenter('chars'),
      quest: () => this.openCenter('quests'),
      map: () => {
        this.renderer.mapOpen = !this.renderer.mapOpen
        this.sfx.ui(this.renderer.mapOpen)
        this.applyKeys()
      },
    }
    box.querySelectorAll<HTMLButtonElement>('.wbtn').forEach((b) => {
      const w = b.dataset.win as string
      if (this.arena && (w === 'attr' || w === 'quest' || w === 'map')) {
        b.hidden = true
        return
      }
      b.onclick = () => {
        if (!this.overlay.hidden) return
        // 다른 창이 열려 있으면 닫고 연다 (창끼리 겹치지 않게 — 키로 열 때와 같다). 소리는 창이 낸다(sfx.ui)
        open[w]?.()
      }
    })
  }

  /** 창 단추에 지금 열린 창 · 아직 안 쓴 스킬 포인트 수를 표시한다 (레벨이 오를 때 한 번 알리고 말아 잊기 쉬웠다 — 2026-12-24) */
  private syncWinButtons(): void {
    const box = this.stage.querySelector('#winbtns') as HTMLElement | null
    if (!box) return
    const on: Record<string, boolean> = {
      bag: this.inventory.open,
      skill: this.skills.open,
      attr: this.chars.open,
      quest: this.quests.open,
      map: this.renderer.mapOpen,
    }
    const me = this.state.players[this.cfg.localPlayer]
    const free = me && !this.arena ? freePoints(me.level, me.build, me.spBonus) : 0
    box.querySelectorAll<HTMLButtonElement>('.wbtn').forEach((b) => {
      const w = b.dataset.win as string
      b.classList.toggle('on', !!on[w])
      const n = w === 'skill' && free > 0 ? `${free}` : ''
      if ((b.dataset.free ?? '') !== n) b.dataset.free = n
    })
  }

  private showMenu(): void {
    const solo = this.cfg.mode === 'solo'
    if (solo) this.paused = true
    // 설정은 대기실과 같은 칸을 쓴다 (ui/settings.ts) — 바꾸면 이 판에 바로 반영한다
    this.showOverlay(
      solo ? '일시정지' : '메뉴',
      solo ? '봇은 기다려 줍니다.' : '메뉴를 열어도 게임은 계속됩니다.',
      [
        { label: '계속', primary: true, onClick: () => this.hideOverlay() },
        { label: '로비로', primary: false, onClick: () => this.confirmExit() },
      ],
      // 감싸는 칸에 잇는다 — .settings 자체에 이으면 다시 그릴 때 그 안에 .settings 가 또 들어갔다(키 설정 넓게 펴기가 안 먹던 원인)
      `${this.partyHtml()}<div class="sethost">${settingsHtml({ keys: !this.touch })}</div>`,
    )
    this.overlay.querySelectorAll<HTMLButtonElement>('[data-kickseat]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.sure !== '1') {
          b.dataset.sure = '1'
          b.textContent = '한 번 더 누르면 내보냄'
          b.classList.add('sure')
          window.setTimeout(() => {
            if (!b.isConnected) return
            delete b.dataset.sure
            b.textContent = '내보내기'
            b.classList.remove('sure')
          }, 3000)
          return
        }
        this.kickSeat(Number(b.dataset.kickseat))
        ;(b.closest('.pk') as HTMLElement | null)?.remove()
      }
    })
    const box = this.overlay.querySelector('.sethost') as HTMLElement | null
    if (box)
      bindSettings(box, {
        keys: !this.touch,
        onSound: (m) => {
          if (this.sfx.muted !== m) this.sfx.toggle()
          this.syncMute()
        },
        onHud: () => this.fit(),
        onKeys: (on) => {
          this.keysShown = on
          this.applyKeys()
        },
        // 자동 줍기 등급은 각자의 옵션이지만 줍기는 sim 이 한다 → 명령으로 모두에게 알린다
        onAutoPick: (v) => this.input.queueCmd(CMD_AUTOPICK, v),
      })
  }

  private showOverlay(
    title: string,
    desc: string,
    buttons: { label: string; primary: boolean; onClick: () => void }[],
    extraHtml = '',
  ): void {
    this.glBox = false
    const box = this.overlay.querySelector('#overlay-box') as HTMLElement
    box.innerHTML = `<h2>${title}</h2><p>${desc}</p>${extraHtml}<div class="row"></div>`
    const row = box.querySelector('.row') as HTMLElement
    for (const b of buttons) {
      const btn = document.createElement('button')
      btn.className = 'btn' + (b.primary ? '' : ' secondary')
      btn.textContent = b.label
      btn.onclick = b.onClick
      row.appendChild(btn)
    }
    this.overlay.hidden = false
    this.touch?.setVisible(false)
    // 메뉴 · 알림 창을 누를 수 있게 마우스를 푼다 (전체 화면의 키보드 잠금 중에는 브라우저가 Esc 로 풀어 주지 않는다)
    if (this.input.pointerLocked) this.unlockPointer()
  }

  private hideOverlay(): void {
    this.overlay.hidden = true
    this.touch?.setVisible(true)
    // 메뉴를 닫으면 3인칭 조준을 바로 다시 (닫는 누름이 사용자 동작)
    if (!this.input.uiOpen) this.input.lockPointer()
    if (this.cfg.mode === 'solo' && this.state.phase !== 'over') this.paused = false
  }

  // ---------- 캐릭터 교체 창 ----------
  /** 터치 메뉴 버튼 */
  private pollTouchMenu(): void {
    if (this.touch?.takeMark()) this.sendMark()
    if (this.touch?.takeEmote()) this.sendEmote(1)
    if (this.touch?.takeMenu()) {
      if (this.overlay.hidden) this.showMenu()
      else this.hideOverlay()
    }
  }

  private showPicker(): void {
    const box = this.overlay.querySelector('#overlay-box') as HTMLElement
    box.classList.add('picker')
    const cur = this.state.players[this.cfg.localPlayer].char
    box.innerHTML = `<h2>캐릭터 교체</h2><p>고르는 동안은 소환되지 않습니다. 고르면 상대에게서 먼 곳에 리스폰.<br><b>1~9</b> 키 또는 클릭 · <b>Esc</b> 그대로</p><div class="pick-grid"></div>`
    const grid = box.querySelector('.pick-grid') as HTMLElement
    CHARACTER_LIST.forEach((c, i) => {
      const el = document.createElement('button')
      el.className = 'pick' + (c.id === cur ? ' on' : '')
      el.innerHTML = `<img class="face" src="${artUrl(`face/${c.id}`)}" alt=""><b>${c.name}</b><small>${WEAPONS[c.weapon].name} · HP ${c.maxHp}<br>${c.passiveName}</small>${i < 9 ? `<span class="key">${i + 1}</span>` : ''}`
      el.onclick = () => (this.input.pendingChar = i + 1)
      grid.appendChild(el)
    })
    this.overlay.hidden = false
    this.pickerOpen = true
    this.input.pickerOpen = true
    this.touch?.setVisible(false)
  }

  private hidePicker(): void {
    const box = this.overlay.querySelector('#overlay-box') as HTMLElement
    box.classList.remove('picker')
    box.innerHTML = ''
    this.overlay.hidden = true
    this.pickerOpen = false
    this.input.pickerOpen = false
    this.touch?.setVisible(true)
  }

  // ---------- 대전: 피어 ----------

  /**
   * 멈춘 동안 누구 입력이 안 오는지 본다. SILENT_DROP_MS 넘게 조용한 사람은 나간 것으로 처리한다.
   * 호스트만 게스트를 비운다(모두 같은 틱에 비우도록 drop 을 방송하는 건 호스트의 일). 게스트는 호스트가 조용할 때만 움직인다
   */
  private watchSilent(t: number, now: number): void {
    const ls = this.lockstep
    if (!ls) return
    // 손님끼리의 연결이 조용히 죽었으면 방장에게 되받기를 부탁하고, 오래 비면 빠진 틱을 다시 달라고 한다 (game/peergone.ts · 2026-12-22)
    const act = stallAction({ isHost: this.isHost, me: this.cfg.localPlayer, missing: ls.missing(t), waited: now - this.stallSince, sinceAsk: now - this.askAt })
    for (const i of act.suspect) this.cfg.link?.suspect(this.peerOf(i) ?? '')
    if (act.ask.length > 0) {
      this.askAt = now
      const to = new Set([...act.ask.map((i) => (ls.isBot(i) ? '' : this.peerOf(i))), ...(this.isHost ? [] : [this.peerOf(0)])].filter((id): id is string => !!id))
      this.cfg.link?.sendCtl({ t: 'inputsPlease', from: t }, [...to])
    }
    for (let i = 0; i < this.state.players.length; i++) {
      if (i === this.cfg.localPlayer || this.dropped.has(i) || this.cfg.bots?.[i] || ls.isBot(i)) continue
      const p = this.state.players[i]
      if (p.left || p.vacant) continue
      if (ls.latestFrom(i) >= t) {
        this.silentSince[i] = -1
        continue
      }
      if (!(this.silentSince[i] >= 0)) {
        this.silentSince[i] = now
        continue
      }
      if (now - this.silentSince[i] < Session.SILENT_DROP_MS) continue
      if (!this.isHost && i !== 0) continue
      const id = this.peerOf(i)
      this.silentSince[i] = -1
      console.warn(`[session] ${this.names[i]} 입력이 ${Math.round(Session.SILENT_DROP_MS / 1000)}초 없음 → 나간 것으로 처리`)
      if (id) this.onPeerGone(id)
      else this.dropSeat(i)
    }
  }
  /** 빠진 입력을 마지막으로 다시 달라고 한 때 */
  private askAt = -1e9

  /** 자리 → 피어 id (봇 · 빈 자리면 없다) */
  private peerOf(idx: number): string | undefined {
    for (const [id, i] of this.peerIndex) if (i === idx) return id
    return undefined
  }

  /**
   * 방장: 자리를 비운다 — 모두에게 "그 사람 입력은 last 틱까지" 와 비울 틱을 알리고, 그 틱까지의 입력을 못 받은 사람에게 보내 준다.
   * 전에는 저마다 끊긴 것을 안 때부터 빈 입력으로 쳐, 움직이던 사람이 나가면 마지막 몇 틱이 사람마다 달라 어긋났다 (2026-12-22)
   */
  private dropSeat(idx: number): void {
    if (this.dropped.has(idx)) return
    this.dropped.add(idx)
    const ls = this.lockstep
    if (!this.isHost || !ls) return
    const now = this.state.tick
    const last = ls.heldUntil(idx, now)
    ls.drop(idx, last + 1)
    const tick = now + Session.DROP_DELAY_TICKS
    this.pendingDrops.push({ p: idx, tick })
    this.cfg.link?.sendCtl({ t: 'drop', p: idx, tick, last })
    for (const id of this.cfg.link?.peers ?? []) if (this.peerIndex.get(id) !== idx) ls.resendSeat(idx, id, now - 120)
  }

  /** 피어가 나갔다 (연결 끊김 또는 leave 메시지) — 무엇을 할지는 game/peergone.ts goneAction */
  private onPeerGone(id: string, left = false): void {
    if (this.disposed) return
    const idx = this.peerIndex.get(id)
    const act = goneAction({
      isHost: this.isHost,
      idx,
      pendingJoin: this.pendingRejoin?.peerId === id,
      seating: this.pendingJoins.some((j) => j.p === idx),
      dropped: idx !== undefined && this.dropped.has(idx),
      teamMatch: isTeamMatch(this.state) && this.state.phase !== 'over',
    })
    if (act === 'ignore' || idx === undefined) return
    if (act === 'cancelJoin') {
      // 자리를 받아 놓고 앉기 전에 나간 난입자: 배정을 물린다. 안 그러면 그 자리에 유령이 소환되고
      // 모두가 그 입력을 기다리다 멈춘다 (난입 버튼을 두 번 누르면 같은 id 로 나갔다 들어와 이렇게 된다)
      this.cancelJoin(id, false)
      return
    }
    if (act === 'abort') {
      if (this.isHost) this.cfg.link?.sendCtl({ t: 'abort', p: idx })
      this.abortMatch(idx)
      return
    }
    if (act === 'hostGone') {
      this.dropped.add(idx)
      this.lockstep?.drop(idx)
      this.showParted(left ? 'left' : 'lost')
      return
    }
    // 나가면 곧 자리를 비운다. 비어야 남들이 **난입**으로 들어올 수 있다.
    // (락스텝은 이미 그 사람 입력을 빈 입력으로 채우므로 경기는 멈추지 않는다)
    const botBack = this.lentBots.has(idx)
    this.dropSeat(idx)
    const msg = `${this.names[idx]} 나감 · ${botBack ? '봇이 이어받습니다' : '빈 자리는 난입으로 채워집니다'}`
    this.message = msg
    setTimeout(() => {
      if (this.message === msg) this.message = ''
    }, 4000)
  }

  /**
   * 방장과 떨어졌다 (partedView): 던전이면 **지금 판 그대로 혼자 이어하기**를 고를 수 있다(2026-09-19 M8) — 판은 모두가 똑같이 들고 있으므로
   * (락스텝) 내 것을 그대로 쓰면 된다. 여기서 창을 닫아 버려도 지금까지 키운 것이 남게 먼저 저장한다 (2026-11-12 — 멈춘 동안에는 30초 자동 저장이 돌지 않는다)
   */
  private showParted(kind: Parted, why = ''): void {
    clearTimeout(this.backTimer)
    this.backTimer = 0
    this.saveMine(false)
    this.paused = true
    const me = this.state.players[this.cfg.localPlayer]
    const v = partedView(kind, this.canContinueSolo(), !!this.cfg.onRestart && !this.joiningIn && !!me && !me.out && !isTeamMatch(this.state), why)
    const on = { back: { label: '다시 들어가기', onClick: () => this.comeBack() }, solo: { label: '혼자 이어하기', onClick: () => this.continueSolo() }, lobby: { label: '로비로', onClick: () => this.exit() } }
    this.showOverlay(v.title, v.desc, v.buttons.map((b, i) => ({ ...on[b], primary: i === 0 })))
  }

  /**
   * 다시 들어가기 (2026-12-22): 이 창 그대로 같은 방에 난입한다. Trystero 는 끊긴 뒤에도 방을 계속 알리므로 망이 돌아오면 방장과 다시 붙는다 —
   * 붙어 있으면 곧바로, 아니면 붙는 순간(onPeerJoin → askBack) 자리를 달라고 한다. 로비를 거치지 않아, 못 찾아도 혼자 이어하기가 남는다
   */
  private backTimer = 0
  private comeBack(): void {
    this.waitBack('방장을 찾고 있습니다. 몇 초 걸립니다.')
    this.askBack()
  }

  private waitBack(desc: string): void {
    clearTimeout(this.backTimer)
    this.backTimer = window.setTimeout(() => this.showParted('missed'), COME_BACK_MS)
    this.showOverlay('다시 들어가는 중…', desc, [{ label: '그만두기', primary: false, onClick: () => this.showParted('lost') }])
  }

  /** 다시 들어가기를 눌렀고 방장과 붙어 있으면 자리를 달라고 한다 */
  private askBack(): void {
    const host = this.cfg.peerIds?.[0]
    const me = this.state.players[this.cfg.localPlayer]
    if (!this.backTimer || !host || !me || !this.cfg.link?.peers.has(host)) return
    this.cfg.link.sendCtl({ t: 'joinAsk', char: me.char, name: this.cfg.names?.[this.cfg.localPlayer] ?? '', sheet: this.mySheet(), ver: APP_VERSION }, host)
    // 방장이 살아 있다 — 앞사람이 앉는 동안 줄을 서기도 하니 제한 시간을 새로 센다
    this.waitBack('방장과 다시 연결됐습니다. 자리를 기다리는 중입니다.')
  }

  /**
   * 끊긴 순간의 내 캐릭터 한 벌 (레벨 · 장비 · 가방 · 퀘스트). 세이브가 아니라 판에서 뜬다 — 하드코어는 던전에서 저장하지 않아
   * 세이브로 돌아오면 이번에 얻은 것을 잃는다(같은 판으로 돌아오는 것이라 잃을 까닭이 없다). 난이도 칸은 commitSheet 와 같은 규칙
   */
  private mySheet(): Sheet {
    const me = this.state.players[this.cfg.localPlayer]
    const base = sheetOf(me.char)
    const tier = this.state.tier ?? 0
    if (tier === 0) return { ...base, ...playerSheet(me) }
    const tq = (base.tq ?? []).slice()
    const twps = Array.from({ length: tier + 1 }, (_, i) => base.twps?.[i] ?? 0)
    tq[tier] = me.quests
    twps[tier] = me.wps
    return { ...base, ...playerSheet(me), quests: base.quests, wps: base.wps, tq, twps }
  }

  /** 방장이 판을 보내 줬다: 이 세션을 접고 같은 통로로 새로 연다 (로비에서 난입할 때와 같은 설정 — game/resume.ts) */
  private enterBack(m: Extract<CtlMessage, { t: 'resume' }>): void {
    const link = this.cfg.link
    const restart = this.cfg.onRestart
    if (!link || !restart) return
    clearTimeout(this.backTimer)
    const chatLog = this.chat?.history()
    // 통로는 새 세션이 이어 쓴다 — dispose 가 닫지 않게 떼어 낸다
    link.detach()
    this.cfg = { ...this.cfg, link: undefined }
    this.dispose()
    restart({ ...resumeConfig(m, link), chatLog })
  }

  /**
   * 방장: 이 자리의 사람을 내보낸다 (2026-09-25 방송 개선 2 — 방송을 보고 찾아와 방해하는 사람).
   * 그 사람에게 알리고, 나간 것과 같은 길(onPeerGone → drop)로 자리를 비운다. 이 방에는 다시 못 들어온다(난입 거절)
   */
  private kickSeat(idx: number): void {
    if (!this.isHost || idx === this.cfg.localPlayer || this.dropped.has(idx)) return
    const id = this.peerOf(idx)
    const name = this.names[idx] ?? `${idx + 1}번`
    banPeer(this.cfg.link?.code ?? '', id, this.cfg.names?.[idx])
    this.cfg.link?.sendCtl({ t: 'kick', p: idx })
    if (id) this.onPeerGone(id)
    else this.dropSeat(idx)
    this.message = `${name} 님을 내보냈습니다`
    setTimeout(() => {
      if (this.message.startsWith(name)) this.message = ''
    }, 4000)
  }

  /** 메뉴의 파티 칸 (방장 · 여럿이 할 때): 사람 자리마다 "내보내기" */
  private partyHtml(): string {
    if (!this.isHost || this.cfg.mode === 'solo' || !this.cfg.link) return ''
    const rows: string[] = []
    this.state.players.forEach((p, i) => {
      if (i === this.cfg.localPlayer || p.left || this.dropped.has(i) || this.cfg.bots?.[i] || this.lockstep?.isBot(i) || p.merc >= 0 || p.cameo) return
      const c = CHARACTERS[p.char]
      rows.push(`<div class="pk"><b>${escName(this.names[i] ?? `${i + 1}번`)}</b><span>${c?.name ?? ''} · Lv ${p.level}</span><button type="button" class="kickbtn" data-kickseat="${i}">내보내기</button></div>`)
    })
    if (rows.length === 0) return ''
    return `<div class="partykick"><div class="pkh">파티 — 방장</div>${rows.join('')}<p class="pkn">내보낸 사람은 이 방에 다시 들어올 수 없습니다 · 한 번 더 눌러야 내보냅니다.</p></div>`
  }

  /** 스킬 봉인 중에 스킬 키(Q · E · 1 · 2)를 누르면 화면 위 가운데에 알린다 — 새로 누를 때 · 1.5초에 한 번 (2026-09-26 사용자: "버그 같아 보인다") */
  private sealKeysPrev = 0
  private sealHintAt = 0
  private sealHint(inp: Input): void {
    const keys = inp.buttons & (BTN_SKILL1 | BTN_SKILL2 | BTN_SKILL3 | BTN_SKILL4)
    const fresh = keys & ~this.sealKeysPrev
    this.sealKeysPrev = keys
    if (!fresh) return
    const seal = this.state.players[this.cfg.localPlayer]?.don?.[DON_SEAL] ?? 0
    const now = performance.now()
    if (seal <= 0 || now < this.sealHintAt) return
    this.sealHintAt = now + 1500
    this.renderer.notice(`⛓ 스킬 봉인 중 — ${Math.ceil(seal / 60)}초 남음 · 궁극기 · 구르기는 됩니다`, '#ff9d8a', 1.6)
  }

  /** 혼자 이어하기가 되는가: 던전 · 판이 끝나지 않음 · 내가 자리에 앉아 있음 */
  private canContinueSolo(): boolean {
    const me = this.state.players[this.cfg.localPlayer]
    return !!this.cfg.onRestart && this.state.mode === 'dungeon' && this.state.phase !== 'over' && !!me && !me.left && !me.vacant && !this.joiningIn
  }

  /**
   * 혼자 이어하기: 지금 판을 복사해 사람 자리(나 빼고)는 비우고, 봇 자리는 내가 이어서 몬다.
   * 새 세션은 방 없이(mode 'solo') 같은 시드 · 같은 판에서 시작한다 — 퀘스트 · 웨이포인트 · 가방은 그대로다.
   */
  private continueSolo(): void {
    this.saveMine(true)
    const lp = this.cfg.localPlayer
    const st = JSON.parse(JSON.stringify(this.state)) as GameState
    st.players.forEach((p, i) => {
      if (i !== lp && !this.cfg.bots?.[i] && !p.left) dropPlayer(st, i)
    })
    const { link: _link, lobby: _lobby, peerIds: _peers, onExit: _exit, onRestart, ...rest } = this.cfg
    void _link
    void _lobby
    void _peers
    void _exit
    this.dispose()
    onRestart!({ ...rest, mode: 'solo', resumeState: st, resumeTick: st.tick, absent: st.players.map((p, i) => i !== lp && !!p.left) })
  }

  /** step 직후 호출: 정해진 틱에 도달한 이탈을 상태에 반영하고, 혼자 남았는지 본다 */
  private applyDrops(): void {
    if (this.pendingDrops.length === 0) {
      this.checkAlone()
      return
    }
    const t = this.state.tick
    const keep: PendingDrop[] = []
    for (const d of this.pendingDrops) {
      if (d.tick <= t) {
        dropPlayer(this.state, d.p)
        this.reseatBot(d.p)
      } else keep.push(d)
    }
    this.pendingDrops = keep
    this.checkAlone()
  }

  /**
   * 혼자 남았을 때. 바로 끝내지 않고 **30초 기다린다** — 그동안 누가 난입하면 그대로 이어서 한다.
   * 방은 계속 방송되고 있으므로 목록에서 "게임 중 · 난입 가능" 으로 보인다.
   */
  private checkAlone(): void {
    // 던전은 혼자여도 판을 이어 간다 — 혼자 시작한 방에 친구가 난입하는 것이 기본 흐름이다(2026-09-18: 30초 뒤 방이 닫혀 난입이 막혔다).
    // "혼자 남으면 닫기" 는 상대가 없으면 의미가 없는 투기장(덕 규칙)에만 둔다
    if (this.cfg.mode !== 'p2p' || this.state.phase === 'over' || !this.arena) return
    // **사람**만 센다. 봇 자리는 남아 있어도 혼자다 — 전에는 봇을 세서 봇으로 채운 방은 사람이 다 나가도 영영 "게임 중" 으로
    // 남았다(2026-09-06 사용자 제보: 판이 끝난 뒤에도 방 지키기 방이 목록에 그대로). 방 지키기는 이 안내의 "로비로" 를 눌러 방을 새로 연다
    const remaining = this.state.players.filter((p, i) => !p.left && !this.cfg.bots?.[i]).length
    if (remaining >= 2) {
      if (this.aloneSince >= 0) {
        this.aloneSince = -1
        this.message = ''
      }
      this.aloneOk = false
      return
    }
    if (this.aloneOk) return
    if (this.aloneSince < 0) this.aloneSince = this.state.tick
    const left = Session.ALONE_GRACE_TICKS - (this.state.tick - this.aloneSince)
    const hasBots = this.cfg.bots?.some(Boolean) ?? false
    if (left > 0) {
      this.message = `${hasBots ? '사람은 혼자 남았습니다' : '혼자 남았습니다'} · ${Math.ceil(left / 60)}초 안에 아무도 안 들어오면 방이 닫힙니다`
      return
    }
    if (this.overlay.hidden) {
      this.message = ''
      const buttons = [{ label: '로비로', primary: true, onClick: () => this.exit() }]
      if (hasBots)
        buttons.push({
          label: '봇과 계속하기',
          primary: false,
          onClick: () => {
            this.aloneOk = true
            this.aloneSince = -1
            this.paused = false
            this.hideOverlay()
          },
        })
      this.showOverlay('아무도 들어오지 않았습니다', hasBots ? '봇만 남았습니다. 방을 닫거나 봇과 계속할 수 있습니다.' : '방을 닫습니다.', buttons)
      this.paused = true
    }
  }

  private onCtl(m: CtlMessage, from: string): void {
    if (this.disposed) return
    switch (m.t) {
      case 'hash': {
        if (!this.isHost) return
        const mine = this.hashes.get(m.tick)
        if (mine === undefined) return
        if (mine !== m.h) this.cfg.link?.sendCtl({ t: 'resync', tick: this.state.tick, state: snapshot(this.state) }, from)
        break
      }
      case 'resync': {
        if (this.isHost || !this.lockstep || this.peerIndex.get(from) !== 0) return
        const target = this.state.tick
        const snap = m.state as GameState
        this.state = snap
        this.state.events = []
        this.state.evSpans = []
        if (this.arena) syncSandbags(this.state, this.mapOf(0))
        while (this.state.tick < target && this.lockstep.hasAll(this.state.tick)) {
          step(this.state, this.mapOf, this.lockstep.get(this.state.tick))
          this.applyDrops()
        }
        this.syncView()
        this.prev = interpSnapshot(this.view())
        this.resyncs++
        this.message = '동기화됨'
        setTimeout(() => (this.message = ''), 1200)
        break
      }
      case 'drop': {
        if (this.peerIndex.get(from) !== 0) return
        this.dropped.add(m.p)
        this.lockstep?.drop(m.p, m.last + 1)
        this.pendingDrops.push({ p: m.p, tick: m.tick })
        // 방장이 **나를** 비웠다(내 입력이 오래 안 갔다): 판에 남아 있어 봐야 유령이다. 비우는 틱까지 기다리지 않는다 — 멈춰 있으면 그 틱이
        // 오지 않아 안내도 없이 갇혔다 (2026-12-22)
        if (m.p === this.cfg.localPlayer) this.showParted('seat')
        break
      }
      case 'joinAsk': {
        if (!this.isHost) break
        // 판 번호가 다르면 난입을 받지 않는다 (2026-10-09 — ui/update.ts)
        if (!sameVersion(m.ver)) {
          this.cfg.link?.sendCtl({ t: 'rejoinNo', why: rejectGuestText(m.ver) }, from)
          break
        }
        // 레벨 제한 (방 만들 때 고른 방장 ± — 방장의 지금 레벨로)
        const lvNo = levelBlock(this.state.players[this.cfg.localPlayer]?.level ?? 1, m.sheet?.level ?? 1, this.cfg.roomInfo?.lim)
        if (lvNo) {
          this.cfg.link?.sendCtl({ t: 'rejoinNo', why: lvNo }, from)
          break
        }
        this.onJoinAsk(m.char as CharacterId, m.name, from, m.sheet)
        break
      }
      case 'joinReady': {
        if (this.isHost && this.pendingRejoin?.peerId === from) this.pendingRejoin.ready = true
        break
      }
      case 'inputsPlease': {
        this.lockstep?.resendTo(from, Number(m.from) || 0)
        break
      }
      case 'joinLive': {
        if (this.peerIndex.get(from) !== 0) return
        // 난입자의 피어 id 를 모두가 기록한다 (없으면 그 사람 입력을 버려 방 전체가 멈춘다)
        if (m.id && m.id !== this.cfg.link?.selfId) {
          this.peerIndex.set(m.id, m.p)
          if (this.cfg.peerIds) this.cfg.peerIds[m.p] = m.id
        }
        this.pendingJoins.push({ p: m.p, tick: m.tick, char: m.char as CharacterId, team: m.team, name: m.name, id: m.id, sheet: m.sheet, bot: !!m.bot })
        if (m.id === this.cfg.link?.selfId) this.message = '들어갑니다…'
        break
      }
      case 'joinCancel': {
        if (this.peerIndex.get(from) !== 0) return
        this.applyJoinCancel(m.p, m.id)
        break
      }
      case 'abort': {
        if (this.peerIndex.get(from) !== 0) return
        this.abortMatch(m.p)
        break
      }
      case 'emote': {
        // 누구 것이든 본다(보이는 사람만 그려진다). 번호는 보낸 사람 자리와 맞아야 한다
        if (m.p !== this.cfg.localPlayer && this.peerIndex.get(from) === m.p) this.renderer.showEmote(m.p, m.id)
        break
      }
      case 'donate': {
        // 방송하는 사람이 보낸 이름표 — 보낸 사람 자리가 맞는 것만
        if (this.peerIndex.get(from) !== m.p || m.p === this.cfg.localPlayer) break
        // 금액은 받아도 버린다 (옛 판이 보냈더라도 — 2026-09-23)
        // 내 방송 화면에도 뜨므로 **내 가릴 말**로 한 번 더 거른다 (방송인마다 목록이 다르다)
        const fc = loadStreamCfg()
        const dn = { nick: maskText(cleanChat(m.nick).slice(0, 20), fc) || '후원자', amount: 0, text: maskText(cleanChat(m.text), fc), ev: m.ev }
        this.donNames.set(`${m.p}:${m.seq & 15}`, dn)
        // 큰 후원 예고 — 같은 지역이거나 파티 모두에게 거는 효과(봉인)면 나도 센다
        if (m.warn && m.warn > 0) {
          const e = donateEvent(m.ev)
          if (e && (this.state.players[m.p]?.area === this.viewArea || e.key === 'seal')) this.startDonWarn(`${dn.nick}님의 ${e.name}!`, performance.now() + Math.min(5000, m.warn))
        }
        break
      }
      case 'kick': {
        // 방장(0번 자리)이 보낸 것만. 나를 내보냈으면 안내하고 로비로 — 자리는 방장이 이어 보내는 drop 으로 비워진다
        if (this.peerIndex.get(from) !== 0 || m.p !== this.cfg.localPlayer || this.isHost) break
        this.showOverlay('방장이 내보냈습니다', '이 방에는 다시 들어갈 수 없습니다.', [{ label: '로비로', primary: true, onClick: () => this.exit() }])
        this.paused = true
        break
      }
      case 'mname': {
        if (!this.peerIndex.has(from)) break
        const fc = loadStreamCfg()
        const nick = maskText(cleanChat(m.nick).slice(0, 20), fc)
        if (nick && m.m >= 0) {
          this.nameMonster(m.m, nick, m.a, performance.now(), !!m.old)
          // 난입한 내게 방장이 다시 알려 준 것 — 👑 · 그 시청자가 마지막으로 한 말(비석에 남는다)까지
          const vn = this.vnames.get(m.m)
          if (m.old && vn) {
            vn.crown = !!m.crown
            const say = maskText(cleanChat(m.say), fc)
            if (say) vn.say = say
          }
        }
        break
      }
      case 'mtomb': {
        // 방장이 난입한 내게만 보낸다 (tellViewerMarks)
        if (this.peerIndex.get(from) !== 0) break
        const fc = loadStreamCfg()
        const t = cleanTomb(m, (x) => maskText(cleanChat(x), fc))
        if (t && Number.isInteger(m.a)) this.tomb(m.a, t)
        break
      }
      case 'mchat': {
        if (!this.peerIndex.has(from)) break
        const fc = loadStreamCfg()
        const nick = maskText(cleanChat(m.nick).slice(0, 20), fc)
        const text = maskText(cleanChat(m.text), fc)
        if (!nick || !text) break
        // 괴물 말풍선으로만 (다른 지역에 있으면 보이지 않는다 — 게임 채팅 칸에는 올리지 않는다)
        if (m.m >= 0 && m.a === this.viewArea) this.renderer.monsterSay(m.m, nick, text)
        // 이름 괴물이 한 말은 비석에 남는다 (방송하는 사람 화면과 같게)
        const vn = this.vnames.get(m.m)
        if (vn && vn.nick === nick) vn.say = text
        break
      }
      case 'chat': {
        // 보낸 사람 자리가 맞는 것만 (남의 이름을 빌려 쓰지 못하게) · 글은 다시 다듬는다
        const text = cleanChat(m.text)
        if (!text || m.p === this.cfg.localPlayer || this.peerIndex.get(from) !== m.p) break
        this.chat?.add(this.names[m.p] ?? `${m.p + 1}번`, text, 'ally')
        this.renderer.showSay(m.p, maskShown(text))
        this.sfx.blip()
        break
      }
      case 'mark': {
        // 같은 편이 찍은 것만 본다 (던전은 모두 같은 편)
        const who = this.peerIndex.get(from) === m.p ? this.state.players[m.p] : undefined
        const me = this.state.players[this.cfg.localPlayer]
        if (who && me && who.team === me.team && m.p !== this.cfg.localPlayer && Number.isFinite(m.x) && Number.isFinite(m.y)) {
          this.renderer.addMark(m.x, m.y)
          this.sfx.mark()
        }
        break
      }
      case 'rematch':
        if (this.peerIndex.get(from) === 0) this.restart(m.seed)
        break
      case 'leave':
        this.onPeerGone(from, true)
        break
      case 'resume':
        if (this.backTimer && this.peerIndex.get(from) === 0) this.enterBack(m)
        break
      case 'rejoinNo':
        if (this.backTimer && this.peerIndex.get(from) === 0) this.showParted('missed', m.why)
        break
      default:
        break
    }
  }

  /** 투기장 다시 하기 (던전에는 없다 — 세계가 이어져 있다) */
  private restart(seed: number): void {
    // 다시 하기: 이번 판에서 키운 것을 들고 간다 (내 것은 세이브에도 적는다)
    this.saveMine(true)
    // 판 상태에서 통째로 (모두가 같은 답) — 전에는 레벨 · 돈 · 장비 · 가방만 넘겨 스킬 · 능력치 · 숙련 · 퀘스트 · 창고가 비었고 그대로 세이브에 적혔다 (2026-10-25 검토)
    this.cfg.sheets = this.state.players.map((p) => (p.vacant ? undefined : playerSheet(p)))
    // 난입으로 들어온 사람도 새 판은 틱 0 부터다 — 받았던 판 · 틱을 남기면 락스텝이 그 틱부터 세어 0 틱 입력이 영영 비고 방이 멈췄다 (2026-11-12 버그 검사)
    this.cfg.resumeTick = undefined
    this.cfg.resumeState = undefined
    // 맵도 시드로 새로 생성한다 (매 판 구조물이 달라진다)
    this.cfg.seed = seed
    this.dropSkinJob()
    this.maps.clear()
    this.viewArea = 0
    this.renderer.setMap(this.map)
    this.state = createState({ ...this.matchCfg(seed), absent: undefined }, this.mapOf)
    // 이미 나간 사람은 처음부터 빠진 채로
    for (const d of this.dropped) dropPlayer(this.state, d)
    this.state.events = []
    this.prev = interpSnapshot(this.view())
    this.makeBots(seed)
    this.hashes.clear()
    this.pendingDrops = []
    this.acc = 0
    this.paused = false
    // 끊김·혼자 남음 집계는 판마다 (방 지키기 기록이 판 단위다)
    this.stallCount = 0
    this.stallMs = 0
    this.stallSince = -1
    this.silentSince.length = 0
    this.aloneSince = -1
    this.aloneOk = false
    this.hideOverlay()
    if (this.cfg.link) this.lockstep = this.newLockstep()
  }

  /** 시뮬레이션 진행 (워커 타이머가 16ms 마다 호출, 탭이 뒤에 있어도 돈다) */
  private tick(): void {
    if (this.disposed) return
    const now = performance.now()
    // 가려진 탭은 화면 신호(frame)가 없다 — 난입 준비 알림의 5초 상한은 여기서도 본다
    if (this.joiningIn && !this.joinReadySent) this.checkJoinReady()
    const dt = Math.max(0, Math.min(0.25, (now - this.lastTick) / 1000))
    this.lastTick = Math.max(this.lastTick, now)
    this.checkGlLost(now)
    if (this.paused || this.state.phase === 'over') return
    // 창이 가려져(최소화 · 다른 창 뒤 · OBS 를 앞에) 화면 그리기(frame)가 멈췄으면 방송 처리(후원 · 채팅 · 이름 괴물)는 여기서 한다 —
    // 전에는 frame 에서만 돌아 가려진 동안 후원이 쌓이기만 했다 (2026-09-26 확인). 이 타이머는 워커라 가려져도 돈다
    if (now - this.lastFrameAt > 250) {
      this.pumpStream(now)
      // 그리지 않는 동안에도 이펙트는 스러지게 — 가려 둔 채 싸우면 총구 빛 · 베기 자국이 끝없이 쌓였다
      this.guard(() => this.renderer.age(dt))
    }
    const lp = this.cfg.localPlayer
    const me = this.state.players[lp]
    const n = this.state.players.length
    this.acc += dt * 1000
    this.tuneDelay(now)
    let steps = 0
    // 멈췄다 풀리면 밀린 틱을 몰아서 처리한다. 너무 많이 몰면 화면이 튀므로
    // 한 번에 최대 4틱만 따라잡는다(나머지는 다음 호출에서). 렌더 쪽 스무딩과 짝이다.
    // 난입해서 관전 중일 때는 아무도 나를 기다리지 않으니 빨리 따라잡는다 (그래야 빨리 자리에 앉는다)
    const maxSteps = this.joiningIn ? 16 : 4
    // 난입 중(관전)에는 **받은 입력이 있는 만큼** 시간과 상관없이 따라잡는다. 시간(acc)으로만 돌리면 실시간 속도라
    // 판을 받고 맵·3D 를 준비하는 동안 벌어진 간격(던전은 20~25틱)을 영영 못 좁혀 호스트의 "10틱 안" 조건에 걸렸다(2026-09-18)
    const catchUp = () => this.joiningIn && this.lockstep !== null && this.lockstep.hasAll(this.state.tick)
    while ((this.acc >= TICK_MS || catchUp()) && steps < maxSteps) {
      const t = this.state.tick
      // 자동 조종이어도 대기열의 명령(치지직 후원 · 가방)은 싣는다 — 전에는 봇 입력만 보내 후원이 판에 닿지 않았다(2026-09-24 소개 영상에서 확인)
      const autoCmd = this.autopilot ? this.input.takeCmd() : undefined
      let localIn = this.autopilot
        ? { ...this.botFor(lp, 'normal'), ...(autoCmd ? { cmd: autoCmd.cmd, arg: autoCmd.arg } : {}) }
        : this.input.sample(
            this.renderer,
            me.x,
            me.y,
            // 터치 조작이면 조준을 대신 해 준다 (스틱 두 개는 폰에서 무리)
            this.touch ? { state: this.view(), map: this.map, me: this.cfg.localPlayer } : undefined,
          )
      // 내 화면이 덮여 있는 동안("길을 여는 중…")은 서 있고 판에 알린다 — 보이지 않는 채로 맞지 않게 (sim BTN_LOADING · 2026-10-23)
      if ((this.renderer.covering || this.glLost) && !this.arena) localIn = { ...localIn, mx: 0, my: 0, buttons: BTN_LOADING }
      if (!this.autopilot) this.sealHint(localIn)
      let inputs: Input[]
      if (this.lockstep) {
        // 같은 틱을 다시 돌면 판은 첫 입력만 쓴다 — 이번에 꺼낸 후원 · 가방 명령은 대기열 앞에 되돌린다 (전에는 사라졌다 — 2026-10-25 검토)
        if (!this.lockstep.pushLocal(t, localIn) && localIn.cmd) this.input.requeueCmd(localIn.cmd, localIn.arg ?? 0)
        // 봇 자리: 호스트가 지금 판을 보고 입력을 만들어 자리 패킷으로 보낸다 (게스트는 받기만)
        if (this.isHost && this.cfg.bots) {
          for (let i = 0; i < this.cfg.bots.length; i++) {
            if (!this.cfg.bots[i] || this.dropped.has(i)) continue
            this.lockstep.pushBot(i, t, this.botFor(i, this.cfg.difficulty ?? 'normal'))
          }
        }
        if (!this.lockstep.hasAll(t)) {
          if (this.stallSince < 0) this.stallSince = now
          this.watchSilent(t, now)
          // 남의 입력을 기다린 시간은 **몰아서 되찾지 않는다** (2026-11-12 멀티 계측): 되찾으면 내 판이 늘 "입력이 막 닿는 틱"에 붙어
          // 틱마다 몇 ms 씩 기다렸다(핑 270ms 에서 방장이 1초에 44번 · 화면이 망 흔들림대로 떨렸다 — 입력 지연에 여유가 130ms 나 있는데도).
          // 기다린 만큼 내 판을 늦추면 여유 한가운데로 들어가 기다림이 사라진다. 내가 느려서 밀린 틱(입력은 와 있다)은 그대로 몰아 돈다
          if (!this.joiningIn) this.acc = Math.min(this.acc, TICK_MS)
          break
        }
        if (this.silentSince.length) this.silentSince.length = 0
        if (this.stallSince >= 0) {
          // 0.4초 넘게 멈춘 것만 '끊김' 으로 센다 (화면에 "상대 입력 대기 중…" 이 뜨는 기준과 같다). 방 지키기 로그가 읽는다
          const d = now - this.stallSince
          this.waitCount++
          this.waitMs += d
          if (d > 400 && this.state.phase === 'playing') {
            // 카운트다운(시작 직후 상대 입력이 처음 오기까지 기다리는 것)은 세지 않는다 — 판 중의 끊김만
            this.stallCount++
            this.stallMs += d
          }
          this.stallSince = -1
        }
        inputs = this.lockstep.get(t)
      } else {
        inputs = new Array(n)
        for (let i = 0; i < n; i++) {
          inputs[i] = i === lp ? localIn : this.botFor(i, this.cfg.difficulty ?? 'normal')
        }
      }
      // 보간 사본은 둘을 번갈아 다시 쓴다 (렌더러는 마지막 것만 읽는다)
      this.prevK ^= 1
      this.prev = interpSnapshot(this.view(), this.prevBufs[this.prevK])
      // 판 계산이 예외를 내면 그 틱만 건너뛴다 — 전에는 같은 틱을 영원히 되풀이해 화면이 멈췄다. 모두가 같은 입력으로 같은 곳에서 나므로 판은 그대로 같다
      try {
        step(this.state, this.mapOf, inputs)
        this.broken = 0
      } catch (e) {
        reportError(e)
        if (this.state.tick === t) this.state.tick++
        // 1초 내리 실패하면 저절로 낫지 않는다
        if (++this.broken === 60) this.askReload('게임이 멈췄습니다')
      }
      this.acc -= TICK_MS
      steps++
      this.guard(() => this.afterStep(lp))
    }
    if (this.acc > TICK_MS * 8) this.acc = TICK_MS * 8
    if (this.acc < 0) this.acc = 0
    // 30초마다 자동 저장 (탭이 갑자기 닫혀도 잃는 게 작게)
    if (now - this.lastSave > 30000) this.saveMine(false)
    else if (now - this.playedAt > 5000) this.notePlayed()
  }

  private broken = 0
  /** 하나가 예외를 내도 나머지(판 · 저장 · 다음 틱)는 간다. 오류는 "⚠ 오류 보고" 로 남는다 */
  private guard(run: () => void): void {
    try {
      run()
    } catch (e) {
      reportError(e)
    }
  }

  /** 한 틱을 돈 뒤 — 보여 주기 · 알리기 · 저장 · 난입 */
  private afterStep(lp: number): void {
    this.applyDrops()
    // 지역을 건너갔으면 3D 세계를 바꾼 뒤에 이벤트를 그 지역 것만 보여 준다
    this.syncView()
    // 용병을 들이거나 내보내면 이름을 다시 (2026-10-22 사용자: "용병을 고용했더니 이름이 '빈 자리'로 나온다")
    if (this.state.events.some((e) => e.type === 'hire')) this.names = this.computeNames()
    const view = this.view()
    this.guard(() => this.renderer.onEvents(view.events, view, lp, this.names))
    this.guard(() => this.sfx.onEvents(view.events, view, lp))
    // 벼리기 결과는 대장장이 창에도 카드로 띄운다 (2026-09-20 "뭐가 나왔는지 확실하게")
    for (const e of view.events) {
      if (e.type === 'forge' && e.p === this.cfg.localPlayer) {
        const it = this.state.players[e.p]?.bag.find((b) => b.uid === e.uid)
        if (!it) continue
        this.town.forgeResult(it, e.up)
        showForgeFx(this.stage.querySelector('.game-ui') as HTMLElement, it, e.up)
      } else if (e.type === 'wpFound' && e.p === this.cfg.localPlayer) {
        this.wpFoundAt = performance.now()
      } else if (e.type === 'areaEnter' && e.led && e.p === this.cfg.localPlayer) {
        // 방장을 따라 옮겨졌다 — 상점을 보다가 갑자기 들판이면 당황스럽다 (2026-10-26 멀티 점검)
        this.renderer.notice(`👑 방장을 따라 ${areaDef(e.area).name}(으)로`, '#ffd24a', 2.5)
      } else if (e.type === 'leadOnly' && e.p === this.cfg.localPlayer) {
        this.renderer.notice('👑 방장이 이끕니다 — 방장이 옮기면 같이 갑니다', '#ffd24a', 3)
      } else if (e.type === 'gamble' && e.p === this.cfg.localPlayer) {
        // 도박 결과도 창에 카드로 (2026-09-25 "어떤 아이템을 뽑았는지 알려 줘"). 전설 이상이면 가운데 연출까지
        const bag = this.state.players[e.p]?.bag ?? []
        const got = e.uids.map((u) => bag.find((b) => b.uid === u)).filter((b): b is NonNullable<typeof b> => !!b)
        if (got.length === 0) continue
        this.town.gambleResult(got, e.gold)
        const best = got.reduce((a, b) => (b.rarity > a.rarity ? b : a))
        if (best.rarity >= 3) showForgeFx(this.stage.querySelector('.game-ui') as HTMLElement, best, true)
      }
    }
    // 업적: 새로 이룬 것을 알린다 (30틱마다 — 통계는 판이 센다)
    if (this.state.tick % 30 === 0 && this.state.mode === 'dungeon') {
      const me = this.state.players[this.cfg.localPlayer]
      if (me) {
        const now = achievedIds(me.stats, me.level)
        if (this.achSeen) {
          // 한꺼번에 여럿이면 한 배너에 (배너는 한 칸뿐이라 따로 띄우면 마지막 것만 보인다)
          const fresh = ACHIEVEMENTS.filter((a) => now.has(a.id) && !this.achSeen!.has(a.id))
          if (fresh.length > 0) this.sfx.achieve()
          if (fresh.length === 1) this.renderer.hud.banner(`업적 — ${fresh[0].name}`, fresh[0].desc, '#ffd84a')
          else if (fresh.length > 1) this.renderer.hud.banner(`업적 ${fresh.length}개`, fresh.map((a) => a.name).join(' · '), '#ffd84a')
        }
        this.achSeen = now
      }
    }
    // 웨이포인트 창은 곁을 떠나거나 괴물이 다가오면 저절로 닫는다 — ✕ 를 따로 누르지 않게 (2026-09-25 사용자: "전투 중에 방해된다")
    if (this.waypoints.open && this.state.tick % 6 === 0 && (!this.nearWaypoint() || this.fightNear())) this.waypoints.toggle(false)
    if (this.lockstep && this.state.tick % 60 === 0) {
      const h = hashState(this.state)
      this.hashes.set(this.state.tick, h)
      if (this.hashes.size > 10) this.hashes.delete(Math.min(...this.hashes.keys()))
      if (!this.isHost) this.cfg.link?.sendCtl({ t: 'hash', tick: this.state.tick, h }, this.cfg.peerIds?.[0])
      this.lockstep.prune(this.state.tick)
    }
    this.applyJoins()
    if (this.isHost) this.serveJoin()
    for (const e of this.state.events) {
      if (e.type === 'donate') this.onDonateEvent(e)
      else if (e.type === 'mdeath' && this.vnames.size > 0) this.onNamedDeath(e.m, e.x, e.y)
      else if (e.type === 'down') this.onDownBy(e.p, e.by ?? -1, e.sum, e.sumBy, e.x, e.y)
      else if (e.type === 'goblinSeen') this.onGoblinSeen(e.x, e.y)
    }
    // 달아난 고블린은 쓰러진 괴물(mdeath)을 다 본 뒤에 — 같은 틱에 잡힌 이름 고블린을 달아났다고 하지 않게
    if (this.vnames.size > 0) for (const e of this.state.events) if (e.type === 'goblinGone') this.onGoblinGone(e.x, e.y)
    for (const e of this.state.events) {
      if (e.type === 'over') {
        this.saveMine(true)
        this.onOver()
      } else if ((e.type === 'levelup' || e.type === 'mastery') && e.p === this.cfg.localPlayer) this.saveMine(false)
      // 시련이 끝나면 단계 기록을 바로 저장
      else if (e.type === 'riftDone') this.saveMine(false)
      // 최종 보스: 엔딩 (따라잡는 중에 본 것이면 띄우지 않는다)
      else if (e.type === 'bossDown' && e.kind === LORD_KIND && !this.joiningIn) {
        this.saveMine(false)
        // 이번 판에 괴물이 된 시청자들도 크레딧에 (이긴 사람은 👑 — 2026-11-12)
        const cast = [...this.castNames].map(([nick, won]) => (won ? `👑 ${nick}` : nick))
        showEnding(this.stage.querySelector('.game-ui') as HTMLElement, this.state.tier ?? 0, () => (this.sfx.blip(), this.syncUi()), (on) => this.sfx.setEnding(on), cast)
        this.syncUi()
      }
      // 마을에 들어설 때 저장 (하드코어는 이때만 저장된다)
      else if (e.type === 'areaEnter' && e.p === this.cfg.localPlayer && isTown(e.area)) this.saveMine(false)
      // 내가 죽으면: 투기장 개인전은 나를 죽인 사람, 아니면 살아 있는 동료를 본다
      else if (e.type === 'death' && e.p === this.cfg.localPlayer) {
        this.spectate = this.arena && !isTeamMatch(this.state) && e.by >= 0 && e.by !== e.p ? e.by : this.nextAlive(-1)
      } else if (e.type === 'respawn' && e.p === this.cfg.localPlayer) {
        this.spectate = -1
      } else if (e.type === 'join' && e.p === this.cfg.localPlayer) {
        // 난입 확정: 관전을 끝내고 내 시점으로
        this.joiningIn = false
        this.spectate = -1
        this.message = ''
        // 판을 열 때 알린 자동 줍기 등급은 관전하는 동안의 입력이라 버려졌다 — 앉은 뒤에 다시 (2026-12-22)
        this.input.queueCmd(CMD_AUTOPICK, loadAutoPick())
      }
    }
  }

  private delayAt = 0
  private delayLowSince = -1
  /**
   * 입력 지연을 핑에 맞춘다 (2026-11-12 멀티 최적화): 전에는 **시작할 때 방장이 잰 핑**으로 한 번 정하고 끝이었다 — 혼자 시작한 방(지연 3틱)에
   * 핑 230ms 손님이 난입하면 지연(3틱)이 한쪽 길(7틱)보다 짧아 판이 (3 + 1) / 7 속도로 느려졌고(tests/netdelay — 느린 화면 · 끊김),
   * 반대로 핑이 좋아져도 처음 값에 묶였다. 이제 저마다 **자기가 잰 가장 느린 상대**에 맞춘다: 모자라면 0.5초에 한 틱씩 곧바로 올리고,
   * 남으면 5초 지켜본 뒤 1초에 한 틱씩 내린다(흔들리는 망에서 오르내리지 않게). 지연은 사람마다 달라도 판은 같다(lockstep setDelay)
   */
  private tuneDelay(now: number): void {
    const ls = this.lockstep
    const link = this.cfg.link
    // `?fixdelay=1`(개발 서버만): 조절을 꺼 예전처럼 시작 값에 묶는다 — 전후 계측용
    if (!ls || !link || now - this.delayAt < 500 || (import.meta.env.DEV && location.search.includes('fixdelay=1'))) return
    this.delayAt = now
    const want = wantDelay(link.peers.size, link.rtt)
    if (want > ls.delay) {
      ls.setDelay(want)
      this.delayLowSince = -1
    } else if (want < ls.delay) {
      if (this.delayLowSince < 0) this.delayLowSince = now
      else if (now - this.delayLowSince >= 5000) {
        ls.setDelay(want)
        this.delayLowSince = now - 4000
      }
    } else this.delayLowSince = -1
  }

  /** 화면 신호(rAF)의 간격 (부드럽게 잰 값 — shouldDraw) */
  private rafIv = 1000 / 60
  private lastRaf = 0
  /**
   * 화면 신호마다: 고주사율 모니터면 1/60초가 다 되기 전의 신호는 건너뛴다 (설정 "프레임 제한" — game/ticker.ts shouldDraw).
   * 영상 도구 · 자동 조종처럼 frame 을 직접 부르는 길은 늘 그린다
   */
  private rafFrame = (now: number): void => {
    if (this.disposed) return
    const iv = now - this.lastRaf
    this.lastRaf = now
    if (iv > 0 && iv < 50) this.rafIv += (iv - this.rafIv) * 0.1
    if (fpsCapOn() && !shouldDraw(now - this.last, this.rafIv)) {
      this.raf = requestAnimationFrame(this.rafFrame)
      return
    }
    this.frame(now)
  }

  /** 한 장. 그리다 오류가 나도 다음 장은 그린다 — 전에는 다음 신호를 맨 끝에서만 걸어, 오류 한 번에 화면이 멈춘 채 판만 흘렀다 (2026-12-23) */
  private frame = (now: number): void => {
    if (this.disposed) return
    try {
      this.ticker.poke()
      this.drawFrame(now)
    } finally {
      if (!this.disposed) this.raf = this.autopilot ? (setTimeout(() => this.frame(performance.now()), 500) as unknown as number) : requestAnimationFrame(this.rafFrame)
    }
  }

  private drawFrame(now: number): void {
    this.lastFrameAt = performance.now()
    this.autoQuality(now - this.last)
    // 난입: 화면이 고르게 그려진 뒤에 "준비" 를 알린다 (checkJoinReady)
    if (this.joiningIn && !this.joinReadySent) {
      this.joinWarm = now - this.last < 100 ? this.joinWarm + 1 : 0
      this.checkJoinReady()
    }
    // 프레임 간격은 0 아래로 내려가지 않는다 (2026-09-23): rAF 의 시각과 직접 부른 frame(performance.now()) 이 섞이면
    // 앞선 시각 뒤에 더 이른 시각이 와 dt 가 음수가 됐고, 카메라 따라가기(1 - 0.002^dt)가 폭발해 화면이 몇 초씩 까매졌다
    const dt = Math.max(0, Math.min(0.1, (now - this.last) / 1000))
    this.last = Math.max(this.last, now)
    const lp = this.cfg.localPlayer
    let message = this.message
    if (this.lockstep && this.stallSince >= 0 && now - this.stallSince > 400) message = '상대 입력 대기 중…'
    if (this.glLost) message = '그래픽 장치가 잠깐 멈췄습니다 — 되살리는 중…'
    this.pollTouchMenu()
    // 게임패드 Start = Esc(메뉴 · 창 닫기) · Back = 가방 — 키 처리와 같은 길로 (2026-10-08 퀄리티 2차 5단계)
    if (this.input.takePadPress(9)) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
    if (this.input.takePadPress(8)) window.dispatchEvent(new KeyboardEvent('keydown', { key: '', code: keyOf('bag'), bubbles: true }))
    // 발소리는 sim 이벤트가 아니라 이동 상태로 낸다(틱마다 이벤트를 만들면 패킷이 무거워진다)
    this.sfx.updateSteps(this.state, lp, dt)
    // 처음 10분 안내: 0.25초에 한 번 살핀다
    if (this.tutor && now - this.tutorAt > 250) {
      const tdt = Math.min(0.5, (now - this.tutorAt) / 1000)
      this.tutorAt = now
      const me = this.state.players[lp]
      if (me) {
        const v = areaView(this.state, this.viewArea)
        const near = (x: number, y: number, r: number) => Math.hypot(x - me.x, y - me.y) <= r
        this.tutor.update(
          {
            state: this.state,
            me: lp,
            nearMonsters: v.monsters.filter((m) => m.hp > 0 && near(m.x, m.y, 12 * 32)).length,
            nearLoot: v.drops.some((d) => d.owner === lp && d.item !== null && near(d.x, d.y, 6 * 32)),
            bagOpen: !!this.inventory?.open,
            firing: this.input.firing,
          },
          tdt,
        )
      }
    }
    const alpha = Math.min(1, this.acc / TICK_MS)
    const choosing = false
    if (choosing && !this.pickerOpen) this.showPicker()
    else if (!choosing && this.pickerOpen) this.hidePicker()
    const sub = this.cfg.chars.map((_, i) => this.subLabel(i))
    // 죽어서 기다리는 동안만 남의 시점. 살아 있으면 언제나 내 시점
    const me = this.state.players[lp]
    // 보던 사람이 죽었으면 다음으로 넘긴다 (투기장 팀전은 아군만 — 상대 시점은 적 위치를 알려 준다)
    if (this.spectate >= 0) {
      const t = this.state.players[this.spectate]
      const okTeam = !isTeamMatch(this.state) || t.team === this.state.players[lp].team
      if (!t || !t.alive || t.left || !okTeam) this.spectate = this.nextAlive(this.spectate)
    }
    const spec = !me.alive && !me.choosing && this.spectate >= 0 && this.state.players[this.spectate]?.alive ? this.spectate : -1
    if (spec < 0 && this.spectate >= 0 && me.alive) this.spectate = -1
    this.syncView()
    this.idlePrep(now, dt)
    this.pumpStream(now)
    const view = this.view()
    this.skills.refresh()
    this.waypoints.refresh()
    this.stage.classList.toggle('covering', this.renderer.covering && !this.arena)
    this.chars.refresh()
    this.quests.refresh()
    this.syncWinButtons()
    // NPC 창: 멀어지면 닫고, 거래가 끝나면 다시 그린다
    if (this.town.open) {
      const me = this.state.players[this.cfg.localPlayer]
      const n = me ? townNpcs(me.area).find((q) => q.id === this.town.open) : undefined
      if (!n || !me || Math.hypot(me.x - n.x, me.y - n.y) > NPC_RANGE + 40) this.town.show(null)
      else this.town.refresh()
    }
    // 1인칭: 살아서 내 시점일 때만 (죽어서 남을 보면 쿼터뷰)
    const past = (me?.level ?? 1) > 5
    if (past !== this.keysPast) {
      this.keysPast = past
      this.applyKeys()
    }
    // 창 · 메뉴가 열려 있으면 어디서나 진짜 커서 (3인칭은 조준점을 숨긴다 — 둘이 따로 보이지 않게)
    const uiShown = this.input.uiOpen || !this.overlay.hidden
    this.stage.parentElement?.classList.toggle('ui-open', uiShown)
    this.drawArgs = [this.prev, view, alpha, dt, {
      showHud: true,
      localPlayer: lp,
      viewer: spec >= 0 ? spec : undefined,
      spectateLabel:
        spec >= 0
          ? this.spectateCandidates() > 1
            ? `${this.names[spec]} 시점 · ◀ A · D ▶ 로 바꾸기`
            : `${this.names[spec]} 시점`
          : undefined,
      cameraMode: 'follow',
      names: this.names,
      leader: partyLeader(this.state)?.id ?? -1,
      subLabels: sub,
      ping: this.cfg.link && this.cfg.link.peers.size > 0 ? this.cfg.link.rtt : undefined,
      message,
      cursor: this.aimCursor(),
      hideCursor: uiShown && this.input.fps,
      touch: this.touch !== null,
      floorName: this.arena ? `투기장 · ${this.map.name}` : areaDef(this.viewArea).name,
      ...this.colRects(now),
      uiRects: this.uiRects(),
      itemsHeld: this.input.itemsHeld && !this.arena,
    }]
    this.stepSkin()
    this.renderer.fpsPlayer = this.input.fps && spec < 0 ? lp : -1
    this.renderer.fpsYaw = this.input.yaw
    this.renderer.fpsPitch = this.input.pitch
    this.renderer.draw(...this.drawArgs)
    // 시점 · 모드 스위치를 퀘스트 칸 바로 아래로 (칸 높이는 퀘스트 줄 수에 따라 바뀐다)
    const tb = this.renderer.hud.d4.trackerBottom
    if (this.swcol && tb > 0 && tb !== this.swTop) {
      this.swTop = tb
      this.swcol.style.top = `${tb + 8}px`
    }
    // 첫 draw 로 물체가 다 만들어졌다 → 셰이더를 비동기로 미리 컴파일하고, 끝나면 로딩 화면을 걷는다
    if (!this.prepStarted) {
      this.prepStarted = true
      void this.renderer.prepareStart().catch(reportError).then(() => this.hideLoading())
    }
  }

  /** 게임 위 반투명 DOM 의 자리 (논리 좌표 — 무대 배율을 되돌린다). 바닥 이름표가 그 밑에 깔리지 않게 (RenderOptions.uiRects) */
  private uiRectsAt = -1e9
  private uiRectsLast: UiRect[] = []
  private uiRects(): UiRect[] {
    // 0.2초마다만 잰다 (2026-10-24 최적화): 프레임마다 DOM 크기를 읽으면 그때마다 배치를 다시 계산한다(느린 PC 에서 무겁다)
    const now = performance.now()
    if (now - this.uiRectsAt < 200) return this.uiRectsLast
    this.uiRectsAt = now
    this.uiRectsLast = this.measureUiRects()
    return this.uiRectsLast
  }
  private measureUiRects(): UiRect[] {
    const st = this.stage.getBoundingClientRect()
    const k = st.width > 0 ? VIEW_W / st.width : 1
    const out: UiRect[] = []
    for (const el of this.stage.querySelectorAll<HTMLElement>('.keys, .rbcol .wbtn, .rbcol .btn, .swcol .btn, .tutor')) {
      if (el.offsetParent === null) continue
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) continue
      out.push({ x0: (r.left - st.left) * k, y0: (r.top - st.top) * k, x1: (r.right - st.left) * k, y1: (r.bottom - st.top) * k })
    }
    return out
  }

  /** 조준선 화면 좌표. 터치면 화면 중앙에서 조준 방향으로 띄운다 */
  private aimCursor(): { x: number; y: number } {
    // 3인칭 · 1인칭은 화면 가운데 — 마우스가 풀려 있으면(Esc · 창) 커서 자리에 그려 둘이 따로 놀지 않게
    if (this.input.fps) return this.input.pointerLocked ? { x: VIEW_W / 2, y: VIEW_H / 2 } : this.input.mouse
    // 게임패드로 조준 중이면 패드가 겨눈 자리에 (마우스를 움직이면 마우스 자리로)
    if (this.input.padActive) {
      const me = this.state.players[this.cfg.localPlayer]
      if (me) {
        const r = angleToRad(me.aim)
        const d = Math.max(3 * 32, me.aimDist * 4)
        return this.renderer.worldToScreen((me.x + Math.cos(r) * d) * U, 0.6, (me.y + Math.sin(r) * d) * U)
      }
    }
    if (!this.touch) return this.input.mouse
    const me = this.state.players[this.cfg.localPlayer]
    const r = angleToRad(me.aim)
    // 표적이 있으면 조준선을 **실제 조준점**(표적 위, 일부러 넣은 흔들림 포함)에 그린다 —
    // 폰에서는 사람이 이동과 사격만 하므로, 자동 조준이 어디를 겨누는지 보여야 한다 (2026-09-05)
    if (me.aimDist > 0) {
      const ax = me.x + Math.cos(r) * me.aimDist
      const ay = me.y + Math.sin(r) * me.aimDist
      return this.renderer.worldToScreen(ax * U, 0.6, ay * U)
    }
    const d = worldDirToScreen(Math.cos(r), Math.sin(r))
    const len = Math.hypot(d.x, d.y) || 1
    return { x: VIEW_W / 2 + (d.x / len) * 190, y: VIEW_H / 2 + (d.y / len) * 190 }
  }

  private subLabel(i: number): string {
    // 캐릭터 이름은 점수판 이름 줄에 "닉네임(캐릭터)" 로 들어가므로 여기서는 역할만
    if (i === this.cfg.localPlayer) return '나'
    if (this.arena) {
      const ally = isTeamMatch(this.state) && this.state.players[i].team === this.state.players[this.cfg.localPlayer].team
      if (this.cfg.mode === 'solo' || this.cfg.bots?.[i]) return `AI · ${DIFFICULTY_LABEL[this.cfg.difficulty ?? 'normal']}${ally ? ' · 아군' : ''}`
      return ally ? '아군' : '상대'
    }
    if (this.cfg.mode === 'solo' || this.cfg.bots?.[i]) return `동료 봇 · ${DIFFICULTY_LABEL[this.cfg.difficulty ?? 'normal']}`
    return '동료'
  }

  /** 버튼이 여러 개인 분기에서 통계 표를 붙이기 쉽게 */
  private showOverlayWithStats(
    title: string,
    desc: string,
    stats: string,
    buttons: { label: string; primary: boolean; onClick: () => void }[],
  ): void {
    this.showOverlay(title, desc, buttons, stats)
  }

  /** 결과 화면 통계표 (투기장만 — 던전에는 결과 화면이 없다) */
  private statsTable(): string {
    return this.arenaTable()
  }

  /** 투기장 결과표 (덕 그대로): 킬 · 데스 · 연속 · 명중 · 헤드 · 준/받은 피해 */
  private arenaTable(): string {
    const teams = isTeamMatch(this.state)
    const rows = this.state.players
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => !p.vacant)
      .sort((a, b) => b.p.kills - a.p.kills || a.p.deaths - b.p.deaths)
      .map(({ p, i }) => {
        const acc = p.shots > 0 ? Math.round((p.hits / p.shots) * 100) : 0
        const headPct = p.hits > 0 ? Math.round((p.heads / p.hits) * 100) : 0
        const me = i === this.cfg.localPlayer ? ' class="me"' : ''
        const team = teams ? `<td>${p.team === 0 ? 'A팀' : 'B팀'}</td>` : ''
        return `<tr${me}><td class="nick">${this.names[i]}</td>${team}<td>${CHARACTERS[p.char].name}</td>
          <td class="n">${p.kills}</td><td class="n">${p.deaths}</td><td class="n">${p.bestStreak}</td>
          <td class="n">${acc}%</td><td class="n">${headPct}%</td>
          <td class="n">${Math.round(p.dmgDealt)}</td><td class="n">${Math.round(p.dmgTaken)}</td></tr>`
      })
      .join('')
    return `<div class="stats"><table>
      <thead><tr><th>이름</th>${teams ? '<th>팀</th>' : ''}<th>캐릭터</th><th>킬</th><th>데스</th><th>연속</th><th>명중</th><th>헤드</th><th>준 피해</th><th>받은 피해</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <p class="statsnote">명중률은 탄 단위입니다 (산탄총 한 발 = 탄 7개). 연속은 죽지 않고 이어 간 최다 킬.</p></div>`
  }

  /**
   * 투기장 팀전 중단 (덕 규칙): 누가 나가면 그 자리에서 끝내고 결과표를 띄운다. 승자는 그때까지의 팀 킬.
   */
  private abortMatch(gone: number): void {
    if (this.state.phase === 'over' || this.disposed) return
    const p = this.state.players[gone]
    if (p) {
      p.left = true
      this.dropped.add(gone)
      this.lockstep?.drop(gone)
    }
    const k0 = teamKills(this.state, 0)
    const k1 = teamKills(this.state, 1)
    const winner = k0 === k1 ? -1 : k0 > k1 ? 0 : 1
    this.state.phase = 'over'
    this.state.winner = winner
    this.message = ''
    const myTeam = this.state.players[this.cfg.localPlayer].team
    const title = winner < 0 ? '경기 중단 · 무승부' : winner === myTeam ? '경기 중단 · 우세승' : '경기 중단 · 열세'
    this.showOverlay(title, `${this.names[gone]} 님이 나가서 팀전을 끝냈습니다 · A팀 ${k0} : ${k1} B팀`, [{ label: '로비로', primary: true, onClick: () => this.exit() }], this.statsTable())
    this.paused = true
  }

  // ---------------------------------------------------------------- 방송 연동 (치지직)

  /**
   * 방송 채팅 한 줄: 말풍선 줄에 세운다 (몰리면 오래된 것부터 버린다 — 채팅이 빠른 방송에서 화면이 덮이지 않게).
   * 방송 채팅은 **괴물 말풍선으로만** 보인다 — 게임 채팅 칸에는 올리지 않는다(2026-09-23 사용자: "방송 채팅이 엄청 많을 텐데 게임 채팅창에도 올리면 게임 정보가 다 안 보인다")
   */
  private onStreamChat(c: StreamChat): void {
    if (this.arena) return
    const cfg = loadStreamCfg()
    const now = performance.now()
    // 가릴 말 · 주소 · 도배 (2026-09-25 방송 개선 3 — 방송 화면에 그대로 뜨므로)
    const nick = maskText(cleanChat(c.nick).slice(0, 20), cfg) || '시청자'
    const raw = squeezeRepeats(cleanChat(c.text))
    if (!raw) return
    // "!참여" — 말풍선 대신 시청자 이름 괴물 차례에 선다 (방송 개선 7)
    if (JOIN_RE.test(raw)) {
      if (cfg.named) this.joinViewer(nick, c.test)
      return
    }
    if (!cfg.bubbles) return
    const text = maskText(raw, cfg)
    // 채팅 합창: 도배 거르기보다 먼저 본다 — 조금 전에 같은 말을 한 사람도 다 같이 칠 때는 한 목소리다 (한 사람은 한 번만 센다 — Chorus)
    if (cfg.chorus && !isTown(this.viewArea)) {
      const ch = this.chorus.add(nick, text, now)
      if (ch && this.sing(ch.text, ch.nicks, ch.more)) return
    }
    if (cfg.antiSpam && !c.test && !this.spam.allow(nick, raw, now)) return
    this.chatQueue.push({ ...c, nick, text, at: now })
    // 말풍선 양(방송 개선 ③): 기다리는 줄 상한 — 넘치면 오래된 것부터 버린다
    const max = bubbleFlow(cfg, this.bossFight()).max
    while (this.chatQueue.length > max) this.chatQueue.shift()
    // 시험인데 지금 화면에 괴물이 없으면 알린다 (나타나면 30초 안에 그 머리 위에 뜬다)
    if (c.test && this.renderer.pickSpeaker(this.view()) < 0) {
      this.message = '채팅 시험 — 괴물이 화면에 보이면 그 머리 위에 뜹니다'
      setTimeout(() => {
        if (this.message.startsWith('채팅 시험')) this.message = ''
      }, 4000)
    }
  }

  /**
   * 채팅 합창: 같이 친 시청자마다 화면의 괴물 하나씩이 그 말을 한꺼번에 한다 + "닉네임 글"이 화면을 가로지른다. 화면만 바뀐다(판은 그대로).
   * 보스전에는 셋까지 — 말풍선이 패턴 예고를 가린다. 말할 괴물이 하나도 없으면 false (보통 말풍선 줄로 간다).
   * more = 방금 일어난 합창에 끼어든 사람
   */
  private sing(text: string, nicks: string[], more = false): boolean {
    const n = this.bossFight() ? Math.min(more ? 0 : 3, nicks.length) : nicks.length
    const said = nicks.slice(0, n).filter((nick) => this.viewerSay(nick, text))
    if (said.length === 0) return false
    // 합창한 사람들이 조금 전에 친 같은 말이 줄에 남아 있으면 뺀다 — 합창 뒤에 한 번씩 또 나온다
    this.chatQueue = this.chatQueue.filter((c) => !(c.text === text && said.includes(c.nick)))
    this.renderer.chorus(text, said)
    // 끼어든 사람(more)은 줄만 하나 더 — 알림 · 소리는 처음 한 번
    if (more) return true
    this.renderer.notice('💬 채팅 합창!', VIEWER_TAG, 2.6, this.renderer.sayScale)
    this.sfx.blip()
    return true
  }

  /** 채팅 시험 단추가 묻는다: 지금 말풍선을 띄울 수 없는 까닭 · 'wait' = 화면에 괴물이 없어 기다린다 · null = 바로 뜬다 */
  private sayBlock(): string | null {
    if (!loadStreamCfg().bubbles) return '말풍선이 꺼져 있습니다'
    if (this.arena) return '대전에서는 뜨지 않습니다'
    if (isTown(this.viewArea)) return '마을에는 괴물이 없습니다 — 던전에서'
    return this.renderer.pickSpeaker(this.view()) < 0 ? 'wait' : null
  }

  /**
   * 후원 하나: 금액에 맞는 이벤트를 판에 넣을 줄에 세우고, 이름표를 모두에게 알린다.
   * 가장 싼 이벤트보다 적으면 괴물 말풍선(금빛)으로 감사만.
   */
  private onStreamDonation(d: StreamDonation): void {
    // 후원은 거르지 않는다(돈을 냈다) — 닉네임 · 글의 가릴 말 · 주소만 가린다 (2026-09-25 방송 개선 3)
    const fc = loadStreamCfg()
    const nick = maskText(cleanChat(d.nick).slice(0, 20), fc) || '익명의 후원자'
    const raw = squeezeRepeats(cleanChat(d.text))
    const text = maskText(raw, fc)
    // 후원 글의 "!응원"(돕는 후원 — 회복 구슬 · 아군 괴물)은 뺐다 (2026-10-24 사용자: "아무도 안 쓴다 — 그냥 빼") — 금액대로 방해 이벤트
    const e = eventForAmount(d.amount)
    // 후원이 한꺼번에 몰려도 소리는 0.25초에 하나 (큰 것은 0.12초 — 로비에서 쌓인 것이 시작할 때 한꺼번에 오면 음원이 천 개까지 겹쳤다)
    // 큰 소리는 공개 가격표의 등급으로 — 번호(6 ~)로 보던 것이 여기만 남아 8천 원 시야 축소(3번)가 받을 때 작은 소리였다 (2026-10-25 검토 7번이 빠뜨린 곳)
    const big = !!e && donTier(e.id) >= 1
    const now = performance.now()
    if (now - this.lastDonSfx > (big ? 120 : 250)) {
      this.lastDonSfx = now
      this.sfx.donate(big)
    }
    // 금액은 어디에도 적지 않는다 (2026-09-23 — 채팅 칸에 쌓이면 그대로 후원 내역이 된다)
    if (!e || this.donPending.length >= Session.DON_QUEUE_MAX) {
      const line = text ? `후원 · ${text}` : '후원 감사!'
      this.thankBubble(nick, line)
      this.chat?.add(nick, line, 'don')
      return
    }
    this.queueDonation(e.id, nick, text)
  }

  /**
   * 대기열 상한 — 넘치면 이벤트 없이 감사 말풍선만. 60 → 200 (2026-09-27 — 한도에 걸린 효과도 버리지 않고 기다리게 했다 ·
   * 분당 2 ~ 3건이 몰리면 60건은 금방 찬다)
   */
  private static readonly DON_QUEUE_MAX = 200

  private queueDonation(ev: number, nick: string, text: string): void {
    this.donPending.push({ ev, nick, text })
    if (!this.canDonateNow()) {
      const e = donateEvent(ev)
      this.chat?.add(nick, `${e?.name ?? '후원'} (던전에 나가면 일어납니다)`, 'don')
      // 기다리는 수는 적지 않는다 — 받은 후원 수가 드러난다 (2026-10-25 사용자: "대기 중인 후원 수 보여 줄 필요 없음")
      this.message = '후원 이벤트가 기다리는 중 — 던전에 나가면 일어납니다'
      setTimeout(() => (this.message = ''), 4000)
    }
  }

  /** 채팅 "!참여": 추첨 후보가 된다 (이미 후보면 시간만 새로 · 이름 붙은 괴물이 살아 있으면 그대로) */
  private joinViewer(nick: string, test?: boolean): void {
    for (const v of this.vnames.values()) if (v.nick === nick) return
    addJoiner(this.joinPool, nick, performance.now())
    if (test) {
      this.message = '참여 시험 — 화면에 정예 · 우두머리가 보이면 그 머리 위에 이름이 붙습니다'
      setTimeout(() => {
        if (this.message.startsWith('참여 시험')) this.message = ''
      }, 4000)
    }
  }

  /** 추첨으로 한 명을 뽑아 화면의 정예 · 우두머리(가장 가까운 것)에 붙인다 — 한 지역에 NAMED_MAX 까지 · 붙이면 3초 쉰다 */
  private assignViewerName(now: number): void {
    // 오래된 이름표 치우기: 20분(괴물이 다른 지역에 남아 잊힌 것). 오래된 후보는 drawJoiner 가 치운다
    for (const [id, v] of this.vnames) if (now - v.at > 20 * 60_000) this.vnames.delete(id)
    if (this.joinPool.length === 0 || this.arena || isTown(this.viewArea) || !loadStreamCfg().named) return
    const view = this.view()
    const me = view.players[this.cfg.localPlayer]
    if (!me) return
    let named = 0
    let best = -1
    let bestD = Infinity
    for (const m of view.monsters) {
      if (m.hp <= 0) continue
      if (this.vnames.has(m.id)) {
        named++
        continue
      }
      const def = MONSTER_LIST[m.kind]
      // 정예 · 우두머리만 (막 보스는 제 이름 · 후원 소환은 후원자 이름 · 보물 고블린은 달아난다)
      if (!m.elite || m.sum !== undefined || def.boss || def.attack === 'flee' || !this.renderer.isOnScreen(m.id)) continue
      const d = Math.hypot(m.x - me.x, m.y - me.y)
      if (d < bestD) {
        bestD = d
        best = m.id
      }
    }
    if (best < 0 || named >= Session.NAMED_MAX) return
    const nick = drawJoiner(this.joinPool, this.joinWins, now)
    if (!nick) return
    this.nameMonster(best, nick, this.viewArea, now)
    this.cfg.link?.sendCtl({ t: 'mname', a: this.viewArea, m: best, nick })
    this.nameNextAt = now + 3000
  }

  /** quiet = 난입한 사람이 방장에게 다시 받은 이름 (알림 없이 붙인다) */
  private nameMonster(id: number, nick: string, area: number, now: number, quiet = false): void {
    // 보물 고블린인지는 판에서 본다 — 방 사람들 화면(mname 으로 받는다)도 같은 답을 낸다
    const m = areaView(this.state, area).monsters.find((q) => q.id === id)
    const gob = !!m && MONSTER_LIST[m.kind].attack === 'flee'
    this.vnames.set(id, { nick, area, at: now, gob })
    if (!this.castNames.has(nick)) {
      this.castNames.set(nick, false)
      // 엔딩에 다 올릴 수 없을 만큼은 들고 있지 않는다 (먼저 나온 사람부터 뺀다)
      if (this.castNames.size > 200) this.castNames.delete(this.castNames.keys().next().value as string)
    }
    if (area !== this.viewArea || quiet) return
    if (gob) this.renderer.notice(`💰 ${nick} — ${bt('보물 고블린')}! 달아나면 시청자가 이긴다`, '#ffd84a', 3.4, this.renderer.sayScale)
    else this.renderer.notice(`${nick} 등장! — 시청자 이름 괴물`, VIEWER_TAG, 2.6, this.renderer.sayScale)
  }

  /** 이름 붙은 괴물이 쓰러졌다 (모두의 화면 — 그 지역에 있으면 알린다). 그 자리에 비석이 남는다 — 마지막으로 한 채팅과 함께 */
  private onNamedDeath(id: number, x: number, y: number): void {
    const v = this.vnames.get(id)
    if (!v) return
    this.vnames.delete(id)
    this.tomb(v.area, { x, y, kind: 'rip', nick: v.nick, say: v.say })
    if (v.area === this.viewArea) this.renderer.notice(`${v.nick} 처치!`, VIEWER_TAG, 3, this.renderer.sayScale)
  }

  /**
   * 방장: 난입한 사람에게 지금 살아 있는 시청자 이름 괴물 · 이미 선 비석을 알려 준다 (2026-11-13 브라우저 셋으로 확인 — 이름은 붙는 순간에만
   * 방에 알려서, 늦게 들어온 사람은 그 괴물이 쓰러져도 비석이 안 서고 👑 배너도 안 떴다). 방송하는 사람이 손님이어도 방장은 받은 것을 다 안다
   */
  private tellViewerMarks(to: string): void {
    const link = this.cfg.link
    if (!link) return
    for (const [m, v] of this.vnames) link.sendCtl({ t: 'mname', a: v.area, m, nick: v.nick, old: 1, ...(v.crown ? { crown: 1 as const } : {}), ...(v.say ? { say: v.say } : {}) }, to)
    for (const [a, list] of this.tombs) for (const t of list) link.sendCtl({ t: 'mtomb', a, x: t.x, y: t.y, kind: t.kind, nick: t.nick, ...(t.say ? { say: t.say } : {}), ...(t.who ? { who: t.who } : {}) }, to)
  }

  private tomb(area: number, t: Tomb): void {
    let list = this.tombs.get(area)
    if (!list) this.tombs.set(area, (list = []))
    addTomb(list, t)
  }

  /**
   * 보물 고블린이 들켰다: 참여한 시청자가 있으면 그중 한 명이 고블린이 된다 — 잡히면 "○○ 처치!", 30초를 버텨 달아나면 시청자가 이긴다.
   * 추첨은 방송하는 사람 화면에서만(후보가 거기에만 있다) · 정예 이름 차례(NAMED_MAX · 3초 쉬기)와 따로 센다 — 고블린은 한 지역에 하나뿐이다
   */
  private onGoblinSeen(x: number, y: number): void {
    if (this.joinPool.length === 0 || this.arena || this.joiningIn || !loadStreamCfg().named) return
    let best = -1
    let bestD = 96
    for (const m of this.view().monsters) {
      if (m.hp <= 0 || MONSTER_LIST[m.kind].attack !== 'flee' || this.vnames.has(m.id)) continue
      const d = Math.hypot(m.x - x, m.y - y)
      if (d < bestD) {
        bestD = d
        best = m.id
      }
    }
    if (best < 0) return
    const now = performance.now()
    const nick = drawJoiner(this.joinPool, this.joinWins, now)
    if (!nick) return
    this.nameMonster(best, nick, this.viewArea, now)
    this.cfg.link?.sendCtl({ t: 'mname', a: this.viewArea, m: best, nick })
  }

  /** 보물 고블린이 달아났다 (잡힌 것은 mdeath 가 먼저 치웠다): 이름 붙은 고블린이면 그 시청자가 이겼다 — 알림 · 달아난 자리 표식 · 엔딩 크레딧 👑 */
  private onGoblinGone(x: number, y: number): void {
    for (const [id, v] of this.vnames) {
      if (!v.gob || areaView(this.state, v.area).monsters.some((m) => m.id === id && m.hp > 0)) continue
      this.vnames.delete(id)
      this.castNames.set(v.nick, true)
      this.tomb(v.area, { x, y, kind: 'ran', nick: v.nick })
      if (v.area === this.viewArea) this.renderer.banner(`💨 ${v.nick} 승리!`, '보물을 들고 달아났다 — 시청자가 이겼다', '#ffd84a')
    }
  }

  private thankBubble(nick: string, line: string): void {
    this.viewerSay(nick, line, true)
  }

  /**
   * 시청자 말풍선: **화면의 괴물 머리 위에만** (2026-09-24 사용자: "시청자 채팅은 캐릭터가 아니라 몬스터에만 나와야 된다" —
   * v0.50.1 에 괴물이 없으면 우리 편 머리 위로 띄우던 것을 되돌렸다). 말할 괴물이 없으면(마을) 기다렸다가 8초 지나면 버린다.
   * 방 사람들에게도 보낸다. 띄웠으면 true
   */
  private viewerSay(nick: string, text: string, gold = false): boolean {
    let id = -1
    // 이름 붙은 괴물이 화면에 있으면 그 시청자의 말은 그 괴물이 한다 (방송 개선 7) — 그 말은 쓰러진 자리의 비석에 남는다
    for (const [mid, v] of this.vnames) {
      if (v.nick === nick && v.area === this.viewArea && this.renderer.isOnScreen(mid)) {
        id = mid
        if (!gold) v.say = text
        break
      }
    }
    if (id < 0) id = this.renderer.pickSpeaker(this.view())
    if (id < 0) return false
    this.renderer.monsterSay(id, nick, text, gold)
    this.cfg.link?.sendCtl({ t: 'mchat', a: this.viewArea, m: id, nick, text })
    return true
  }

  /**
   * 소환형은 소환 상한에 걸리면 기다린다 · 막 보스는 한 번에 하나 ·
   * 사람에게 거는 효과는 한도(같은 방해 효과 최대)를 넘으면 버리지 않고 앞 효과가 줄어들 때까지 기다린다 · 광폭화는 끝날 때까지 (effectFits)
   */
  private canRunDonation(ev: number): boolean {
    const e = donateEvent(ev)
    if (!e) return true
    let summoned = 0
    let boss = false
    let rage = 0
    for (const m of this.view().monsters) {
      if (m.hp <= 0) continue
      if ((m.rage ?? 0) > rage) rage = m.rage ?? 0
      if (m.sum === undefined) continue
      summoned++
      if (MONSTER_LIST[m.kind].boss) boss = true
    }
    const me = this.state.players[this.cfg.localPlayer]
    if (!effectFits(ev, me?.don, me?.donCap ?? DON_CAP_DEFAULT, rage)) return false
    if (!SUMMON_KEYS.has(e.key)) return true
    // 부르는 수만큼 자리가 있을 때 (대행진 스물넷 · 지옥문 열셋 · 좀비 떼 열 · 총잡이 · 중간보스 여섯 · 나머지 넷)
    const size = e.key === 'march' ? MARCH_SIZE : e.key === 'hell' ? 13 : e.key === 'horde' ? 10 : e.key === 'gun' || e.key === 'unique' ? 6 : 4
    if (summoned >= SUMMON_CAP - size) return false
    if ((e.key === 'boss' || e.key === 'hell') && boss) return false
    return true
  }

  /**
   * 창이 하나라도 열려 있으면 사격 · 스킬을 막는다 (2026-10-08 — 창마다 따로 셈해, 마을 사람 창 · 스킬 창이 열린 채
   * 가방을 닫으면 막기가 풀려 창을 누르는 클릭이 사격으로 나갔다)
   */
  /** 시작 로딩 화면 (renderer.prepareStart 가 끝나면 걷는다) */
  private loadEl: HTMLElement | null = null
  private loadAt = 0
  private prepStarted = false

  /** 시작 로딩 화면을 띄운다 — 첫 화면(index.html #boot)과 같은 모양 + 도움말 한 줄 */
  private showLoading(msg = '마을 준비 중 — 그림을 미리 그려 두는 중…'): void {
    const tips = [
      `${keyLabel('items')} 를 누르고 있으면 바닥 아이템 이름이 펼쳐지고, 이름을 누르면 그것만 주워 온다`,
      `${keyLabel('portal')} 타운 포털 — 마을에 갔다가 그 자리로 돌아온다`,
      '보관함은 모든 캐릭터가 함께 쓴다 — 오른클릭으로 바로 옮긴다',
      `${keyLabel('dash')} 구르기 동안은 맞지 않는다 — 두 번까지 모아 둔다`,
      '정예(금빛 이름표)는 체력 구슬을 꼭 떨어뜨린다',
      '보스 방의 보스는 먼저 공격하기 전에는 움직이지 않는다',
      '총잡이 괴물의 붉은 조준선 — 선 밖으로 비키면 다 빗나간다',
      `${keyLabel('map')} 전체 지도 · ${keyLabel('quest')} 퀘스트 기록 · ${keyLabel('attr')} 능력치`,
    ]
    const el = document.createElement('div')
    el.className = 'game-load'
    if (!this.arena) el.style.backgroundImage = `url(${artUrl(`place/${isBright() ? 'b' : 'd'}_${this.map.id}`)})`
    el.innerHTML = `<div class="bi"><img class="logo" src="${artUrl(`logo_${isBright() ? 'b' : 'd'}`)}" alt="배도라지 알PG"><div class="bb"><i></i></div><div class="bm">${msg}</div><div class="bt">${tips[Math.floor(Math.random() * tips.length)]}</div></div>`
    this.root.appendChild(el)
    this.loadEl = el
    this.loadAt = performance.now()
  }

  private hideLoading(): void {
    const el = this.loadEl
    if (!el) return
    this.loadEl = null
    // 너무 빨리 걷히면 번쩍이기만 한다 — 적어도 0.4초는 보인다
    const wait = Math.max(0, 400 - (performance.now() - this.loadAt))
    setTimeout(() => {
      el.classList.add('done')
      setTimeout(() => el.remove(), 400)
    }, wait)
  }

  /** 보관함 · 상인 창 때문에 가방을 같이 열었다 (그 창이 닫히면 같이 닫는다) · 그때 가방 소리는 내지 않는다 */
  private bagDocked = false
  private bagQuiet = false

  /**
   * 보관함 · 상인 창이 열리면 가방(장비 포함)을 오른쪽에 같이 연다 — 디아블로 4 · D2R 처럼 두 창 사이를 클릭 · 오른클릭 · 끌어다 놓기로
   * 옮기고 판다 (2026-10-08 사용자: "보관함 UI 가 생각보다 별로"). 그 창이 닫히면 같이 연 가방만 닫는다 (원래 열려 있던 가방은 그대로)
   */
  private dockBag(): void {
    if (!this.inventory) return
    const npc = this.town?.open ?? null
    const want = npc === 'stash' || npc === 'merchant' || npc === 'smith'
    this.inventory.setMode(npc === 'stash' ? 'stash' : npc === 'merchant' ? 'sell' : npc === 'smith' ? 'smith' : 'normal')
    this.bagQuiet = true
    if (want && !this.inventory.open) {
      this.inventory.toggle(true)
      this.bagDocked = true
    } else if (!want && this.bagDocked) {
      if (this.inventory.open) this.inventory.toggle(false)
      this.bagDocked = false
    }
    this.bagQuiet = false
  }

  /**
   * 창(가방 · 마을 · 스킬 · 능력치 · 웨이포인트)이 보내는 명령. **칸 번호를 싣는 명령**(끼기 · 버리기 · 팔기 · 보관 · 꺼내기 · 잠금 · 강화)은
   * 칸을 옮기는 앞 명령이 판에 닿기 전(대기열 + 입력 지연 — 혼자 2틱 · 멀티 최대 12틱)에는 버린다 (2026-11-13 UI 정독):
   * 그사이 또 누르면 창은 아직 옛 칸을 보이는데 명령은 당겨진 칸에 닿았다 — 상인 곁에서 희귀 템을 빠르게 두 번 오른클릭하면
   * 그 뒤 칸의 전설이 "한 번 더" 확인 없이 팔렸다 · 가방을 열자마자(열 때 정렬) 누르면 정렬된 뒤의 다른 물건에 닿았다
   */
  private slotGate = new SlotGate()
  private sendUi(cmd: number, arg: number): void {
    const t = this.state.tick
    if (!this.slotGate.ok(cmd, t) || !this.input.queueCmd(cmd, arg)) return
    this.slotGate.sent(cmd, t, this.input.pendingCmds, this.lockstep?.delay ?? 0)
  }

  private syncUi(): void {
    const was = this.input.uiOpen
    this.input.uiOpen = !!(this.inventory?.open || this.skills?.open || this.chars?.open || this.quests?.open || this.waypoints?.open || this.town?.open || this.czClose || this.stage.querySelector('.ending:not(.intro)'))
    // 3인칭 · 1인칭: 창이 열리면 마우스를 풀어 창을 누를 수 있게 · 닫으면 바로 다시 가둔다 (2026-10-24 사용자: "창을 닫았을 때 에임이 커서를 바로
    // 따라오지 않아 마우스가 어디 있는지 찾기 어렵다" — 전에는 화면을 한 번 더 눌러야 했다). 닫는 누름 · 키가 사용자 동작이라 바로 된다
    if (this.input.uiOpen && this.input.pointerLocked) this.unlockPointer()
    else if (was && !this.input.uiOpen && this.overlay.hidden) this.input.lockPointer()
    if (was && !this.input.uiOpen) this.uiClosedAt = performance.now()
  }

  /** 가운데 창(스킬 · 능력치 · 퀘스트 · 마을 사람 · 웨이포인트)은 같은 자리에 뜬다 — 하나만 남기고 닫는다 (2026-10-08 — K 가 대장장이 창을 덮었다) */
  private closeCenter(keep: 'skills' | 'chars' | 'quests' | 'town' | 'waypoints'): void {
    if (keep !== 'skills' && this.skills?.open) this.skills.toggle(false)
    if (keep !== 'chars' && this.chars?.open) this.chars.toggle(false)
    if (keep !== 'quests' && this.quests?.open) this.quests.toggle(false)
    if (keep !== 'town' && this.town?.open) this.town.show(null)
    if (keep !== 'waypoints' && this.waypoints?.open) this.waypoints.toggle(false)
  }

  /** 가운데 창 여닫기 (열 때는 다른 가운데 창을 닫는다) */
  private openCenter(w: 'skills' | 'chars' | 'quests'): void {
    const panel = w === 'skills' ? this.skills : w === 'chars' ? this.chars : this.quests
    if (!panel.open) this.closeCenter(w)
    panel.toggle()
  }

  /** 치지직 방송 연동 창 (열려 있는 동안 사격 · 스킬을 막는다 — 움직임은 그대로) */
  private openCz(): void {
    if (this.czClose) return
    this.input.uiOpen = true
    this.czClose = openStreamPanel(this.stage.querySelector('.game-ui') as HTMLElement, () => {
      this.czClose = null
      this.syncUi()
    })
  }

  /**
   * 지금 후원 이벤트를 판에 넣어도 되나: 던전 · 살아 있음 · 마을 밖 (sim 도 같은 조건으로 거른다).
   * 멈춤 · 판 끝 · 지역 덮개 동안도 기다린다 — 멈춘 동안 명령 줄(8개)로 넘어가 넘치면 버려졌고, 덮개 속에서 흔들림 · 거꾸로 걷기가 지나갔다 (2026-10-25 검토)
   */
  private canDonateNow(): boolean {
    const me = this.state.players[this.cfg.localPlayer]
    return !this.arena && !this.joiningIn && !this.paused && this.state.phase !== 'over' && !this.renderer.covering && !!me && me.alive && !me.out && !me.left && !isTown(me.area)
  }

  /** 프레임마다: 기다리는 후원을 1.5초(뒤에 더 있으면 3초)에 하나씩 판에 넣고, 채팅을 0.3초에 하나씩 괴물에게 말하게 하고, 표를 고친다 */
  private pumpStream(now: number): void {
    // 후원: 이름표를 먼저 보내고(번호는 이때 매긴다) 0.3초 뒤에 명령 · 1.5 ~ 3초에 하나
    // 큰 후원은 3초 예고 뒤에 쏜다 — 그사이 쓰러지거나 마을 · 덮개로 가면 쏠 수 있을 때까지 쥐고 있는다 (전에는 sim 이 버려 예고만 나갔다)
    // 판은 한 사람의 후원 명령을 DON_GAP 틱에 하나만 받는다(손댄 손님의 연타 막기) — 마을 · 덮개에서 쥐고 있다 풀리면 0.3초 만에 다음 것이
    // 나갈 수 있어, 앞 명령을 보낸 틱에서 넉넉히 띄운다. 명령 대기열이 차 있으면(8) 다음 프레임에 다시
    if (this.donSending && now >= this.donSending.at && this.canDonateNow() && this.state.tick >= this.donTickOk) {
      const d = this.donSending
      if (this.input.queueCmd(d.ev >= 16 ? CMD_DONATE_HI : CMD_DONATE, ((d.ev >= 16 ? d.ev - 16 : d.ev) & 15) | ((d.seq & 15) << 4))) {
        this.donSending = null
        this.donTickOk = this.state.tick + DON_GAP + DON_GAP_SLACK
      }
    }
    if (!this.donSending && this.donPending.length > 0 && now >= this.donNextAt && this.canDonateNow()) {
      // 잠깐 멈춤 · 보스전 대기 중에는 방해 이벤트만 기다린다 (응원은 간다 — 2026-09-26 방송 개선 3)
      const i = nextDonation(this.donPending, this.donHeld(), (ev) => this.canRunDonation(ev))
      if (i >= 0) {
        const d = this.donPending.splice(i, 1)[0]
        const lp = this.cfg.localPlayer
        const seq = this.donSeq++ & 15
        this.donNames.set(`${lp}:${seq}`, { nick: d.nick, amount: 0, text: d.text, ev: d.ev })
        // 큰 후원(중간보스 이상)은 3초 세고 일어난다 — 방송인이 준비할 틈 · 보는 사람의 긴장 (2026-09-26 방송 개선 2)
        const warn = isBigDonation(d.ev) ? DON_WARN_MS : 0
        // 방 사람들에게도 금액은 보내지 않는다 (이벤트 번호로 충분하다)
        this.cfg.link?.sendCtl({ t: 'donate', p: lp, seq, nick: d.nick, amount: 0, text: d.text, ev: d.ev, warn })
        if (warn > 0) this.startDonWarn(`${d.nick}님의 ${donateEvent(d.ev)?.name ?? '후원'}!`, now + 300 + warn)
        this.donSending = { ev: d.ev, seq, at: now + 300 + warn }
        // 뒤에 더 기다리면 3초 간격 — 1.5초면 배너(4.5초 한 칸)가 다음 이름에 덮여 후원자 이름이 1.5초만 보였다 (2026-10-25 검토)
        this.donNextAt = now + (this.donPending.length > 0 ? 3000 : 1500) + warn
      }
    }
    // 큰 후원 예고의 초 읽기 (3 · 2 · 1)
    if (this.donWarnUntil > now) {
      const sec = Math.ceil((this.donWarnUntil - now) / 1000)
      if (sec !== this.donWarnSec && sec >= 1 && sec <= 3) {
        this.donWarnSec = sec
        this.sfx.countTick(sec)
      }
    }
    // 후원 결과 (4번에 한 번 — 0.25초마다)
    if (this.donWatch.length > 0 && now >= this.donWatchAt) {
      this.donWatchAt = now + 250
      this.checkDonWatch(now)
    }
    // 시청자 안내 한 번 (2026-11-12): 던전에 나와 있을 때 — 방송 화면에 뜨는 글이라 시청자가 할 수 있는 것을 적는다
    if (this.czIntroAt > 0 && now >= this.czIntroAt && this.canDonateNow()) {
      this.czIntroAt = 0
      const c = loadStreamCfg()
      if (stream.status === 'on' && c.bubbles) {
        const how = ['채팅은 괴물 말풍선', ...(c.named ? ['!참여 하면 괴물에 내 이름'] : []), ...(c.chorus ? ['같은 말을 넷이 치면 합창'] : [])]
        this.renderer.notice(`치지직 연결됨 — ${how.join(' · ')}`, '#7dffc4', 7, this.renderer.sayScale)
      }
    }
    // 치지직이 끊긴 채면 1분마다 다시 알린다
    if (this.czDropped && now >= this.czNoteAt) {
      this.czNoteAt = now + 60_000
      this.renderer.notice('⚠ 치지직 연결이 아직 끊겨 있습니다 — 왼쪽 위 치지직 단추에서 확인하세요', '#ff9d8a', 6)
    }
    // 시청자 이름 괴물: 1초마다 차례를 보고, 화면의 정예 · 우두머리에 붙인다
    if (now >= this.nameNextAt) {
      this.nameNextAt = now + 1000
      this.assignViewerName(now)
    }
    // 괴물 머리 위에만. 말할 괴물이 없으면(마을 · 빈 방) 기다리고, 8초(시험은 30초) 넘게 못 한 말은 버린다 — 채팅 칸으로도 캐릭터 머리 위로도 돌리지 않는다
    // 말풍선 양(방송 개선 ③ — 적게 · 보통 · 많이 · 보스전 줄이기): 기다리는 한도 · 다음 말풍선까지
    const flow = this.chatQueue.length > 0 ? bubbleFlow(loadStreamCfg(), this.bossFight()) : null
    while (flow && this.chatQueue.length > 0 && now - this.chatQueue[0].at > (this.chatQueue[0].test ? 30000 : flow.wait)) this.chatQueue.shift()
    if (flow && this.chatQueue.length > 0 && now >= this.chatNextAt) {
      const c = this.chatQueue[0]
      if (this.viewerSay(c.nick, c.text)) {
        this.chatQueue.shift()
        this.chatNextAt = now + flow.gap
      } else this.chatNextAt = now + 250
    }
    if (now >= this.donTableAt) {
      this.donTableAt = now + 250
      // 같은 방해 효과가 이어 붙는 한도는 sim 이 쓴다 → 판에 들어오면 · 바꾸면 명령으로 모두에게 (자동 줍기와 같은 길)
      const cap = loadStreamCfg().stackMax
      if (cap !== this.sentCap && !this.joiningIn) {
        this.sentCap = cap
        this.input.queueCmd(CMD_DONCAP, cap / 10)
      }
      this.drawDonTable()
    }
  }

  /** 후원 이벤트가 판에서 일어났다 (모두의 화면): 배너 · 소리 · 부른 괴물이 후원 글을 말한다 · 채팅 줄 */
  private onDonateEvent(e: { p: number; ev: number; seq: number; m: number }): void {
    const ev = donateEvent(e.ev)
    if (!ev) return
    const info = this.donNames.get(`${e.p}:${e.seq}`)
    const nick = info?.nick ?? '후원자'
    const here = this.state.players[e.p]?.area === this.viewArea
    if (here) {
      // 색 · 소리의 세기는 **이벤트**의 공개 가격 등급으로 정한다 (받은 금액은 적지도 들고 있지도 않는다)
      const tier = donTier(ev.id)
      const color = tier >= 2 ? '#ff6a4a' : tier >= 1 ? '#ffae4a' : '#f1d58a'
      this.renderer.banner(`${nick}님 · ${ev.name}!`, ev.desc, color)
      if (e.p !== this.cfg.localPlayer) this.sfx.donate(tier >= 1)
      if (e.m >= 0) this.renderer.monsterSay(e.m, nick, info?.text || `${nick}님이 보냈다!`, true)
    }
    this.chat?.add(nick, `${ev.name}: ${ev.desc}`, 'don')
    // 후원으로 부른 무리를 지켜본다 (다 쓰러지면 결과 알림)
    if (SUMMON_KEYS.has(ev.key) && e.m >= 0) {
      const area = this.state.players[e.p]?.area ?? -1
      this.donWatch.push({ p: e.p, seq: e.seq & 15, area, nick, name: ev.name, ev: ev.id, at: performance.now(), seen: 0 })
      if (this.donWatch.length > 16) this.donWatch.shift()
    }
  }

  /** 후원 무리가 다 쓰러졌나 — 쓰러졌으면 "○○님의 막 보스 처치! (38초)". 그 지역에 사람이 없어졌으면 조용히 그만 본다 */
  private checkDonWatch(now: number): void {
    const keep: typeof this.donWatch = []
    for (const w of this.donWatch) {
      if (!this.state.players.some((q) => !q.left && q.area === w.area)) continue
      const alive = areaView(this.state, w.area).monsters.filter((m) => m.hp > 0 && m.sum === w.seq + 1 && m.sumBy === w.p).length
      if (alive > 0) {
        w.seen = Math.max(w.seen, alive)
        keep.push(w)
        continue
      }
      if (w.seen === 0) {
        // 아직 한 번도 못 보았다 (판에 들어오기 전) — 5초까지 기다린다
        if (now - w.at < 5000) keep.push(w)
        continue
      }
      if (w.area !== this.viewArea) continue
      const secs = Math.max(1, Math.round((now - w.at) / 1000))
      const title = `${w.nick}님의 ${w.name} 처치!`
      if (isBigDonation(w.ev)) this.renderer.banner(title, `${secs}초 만에`, '#ffd24a')
      else this.renderer.notice(`${title} (${secs}초)`, '#ffd24a', 3, this.renderer.sayScale)
    }
    this.donWatch = keep
  }

  /** 누가 쓰러졌다: 후원 괴물 · 시청자 이름 괴물에게면 알린다 (2026-09-26 방송 개선 1) */
  private onDownBy(p: number, by: number, sum?: number, sumBy?: number, x = 0, y = 0): void {
    if (by < 0) return
    const q = this.state.players[p]
    if (!q || q.area !== this.viewArea) return
    const now = performance.now()
    if (now < this.downNoteAt) return
    const who = this.names[p] ?? `${p + 1}번`
    const vn = this.vnames.get(by)
    if (vn) {
      this.downNoteAt = now + 1500
      // 시청자가 주인공이 되는 순간 (2026-11-12): 큰 배너 · 그 괴물 이름에 👑 · 쓰러뜨린 자리에 이름이 남는다 · 엔딩 크레딧에도 👑
      vn.crown = true
      this.castNames.set(vn.nick, true)
      this.tomb(q.area, { x, y, kind: 'win', nick: vn.nick, who })
      this.renderer.banner(`👑 ${vn.nick} 승리!`, `${who} — 시청자 이름 괴물에게 쓰러졌다`, VIEWER_TAG)
      return
    }
    // 터진 괴물(부푼 시체)은 이미 사라졌다 — 이벤트에 실린 소환 표로
    const m = areaView(this.state, q.area).monsters.find((x) => x.id === by) ?? (sum !== undefined ? { sum, sumBy } : undefined)
    if (!m || m.sum === undefined) return
    const info = this.donNames.get(`${m.sumBy ?? -1}:${(m.sum - 1) & 15}`)
    const ev = info ? donateEvent(info.ev) : undefined
    if (!info || !ev) return
    this.downNoteAt = now + 1500
    this.renderer.notice(`💀 ${who} — ${info.nick}님의 ${ev.name}에게 쓰러짐!`, '#ffae4a', 3, this.renderer.sayScale)
  }

  /** 큰 후원 예고를 띄운다 (가운데 3 · 2 · 1 + 초 읽기 소리) */
  private startDonWarn(title: string, until: number): void {
    this.renderer.donCountdown(title, until)
    this.donWarnUntil = until
    this.donWarnSec = 0
  }

  /** 방해 이벤트를 기다리게 하나: 잠깐 멈춤(P · 치지직 창) · 보스전 대기(설정 — 보는 지역에 깨어 싸우는 막 보스) */
  private donHeld(): boolean {
    if (stream.hold) return true
    if (!loadStreamCfg().holdBoss) return false
    return this.bossFight()
  }

  /** 보스전: 보는 지역의 막 보스가 맞기 시작했다 (방해 이벤트 대기 · 말풍선 줄이기가 같이 쓴다) */
  private bossFight(): boolean {
    return this.view().monsters.some((m) => m.hp > 0 && isGiant(m) && m.hitTick >= 0)
  }

  /** 치지직 연결이 끊겼다 · 다시 붙었다 — 화면 위에 알린다 (단추 색만 바뀌어 모르는 채 후원을 놓쳤다 — 2026-09-26 방송 개선 5) */
  private onCzStatus(st: StreamStatus): void {
    if (st === 'on') {
      if (this.czDropped) this.renderer.notice('✅ 치지직 다시 연결됨 — 채팅 · 후원을 받습니다', '#7dffc4', 3.5)
      // 이 판에서 처음 붙었다 — 시청자 안내를 한 번 (pumpStream)
      else if (!this.czWasOn) this.czIntroAt = 1
      this.czWasOn = true
      this.czDropped = false
      return
    }
    // 직접 끊은 것(연결 끊기 · 로그아웃)은 알리지 않는다
    if (st === 'off') {
      this.czWasOn = false
      this.czDropped = false
      return
    }
    if (this.czWasOn && !this.czDropped) {
      this.czDropped = true
      this.czNoteAt = performance.now() + 60_000
      this.renderer.notice('⚠ 치지직 연결이 끊겼습니다 — 다시 연결하는 중 (후원 · 채팅이 잠시 안 들어옵니다)', '#ff9d8a', 6)
    }
  }

  /**
   * 왼쪽 아래 후원 이벤트 표 (2026-09-23 사용자: "왼쪽 하단에 금액별 이벤트 표를 삽입해서 후원 유도").
   * 방송 연동이 켜져 있을 때만(치지직 연결 · 시험 중). 지금 걸려 있는 효과는 남은 초와 함께 빛난다
   */
  private drawDonTable(): void {
    const el = this.donTable
    if (!el) return
    const cfg = loadStreamCfg()
    // 방송 글자 크기(방송 개선 ⑤): 말풍선 · 방송 알림은 렌더러가, 후원 표는 CSS 변수로 곱한다
    this.renderer.sayScale = cfg.textScale
    const show = stream.live && cfg.table && !this.arena
    if (el.hidden !== !show) el.hidden = !show
    if (!show) {
      this.donFitKey = ''
      this.chat?.setBottom(null)
      return
    }
    const me = this.state.players[this.cfg.localPlayer]
    const don = me?.don
    let rage = 0
    for (const m of this.view().monsters) if (m.hp > 0 && (m.rage ?? 0) > rage) rage = m.rage ?? 0
    const left: Record<string, number> = {
      shake: don?.[DON_SHAKE] ?? 0,
      dark: don?.[DON_DARK] ?? 0,
      invert: don?.[DON_INVERT] ?? 0,
      seal: don?.[DON_SEAL] ?? 0,
      rage,
    }
    // 같은 금액이 둘 이상이면 🎲 — 그중 하나가 무작위로 일어난다 (2026-09-27)
    const tieE = tiedAmounts(cfg.amounts)
    const rows = eventRows(cfg)
      .map(({ e, amount }) => {
        const t = left[e.key] ?? 0
        const on = t > 0
        // 설명은 넣지 않는다 — 금액 · 이름만 (2026-09-23 사용자). 걸려 있는 효과만 남은 초를 붙인다
        return `<div class="dr${on ? ' on' : ''}"><span class="da">${won(amount)}</span><span class="dn">${tieE.has(amount) ? '🎲 ' : ''}${e.name}</span><span class="dt">${on ? `${Math.ceil(t / 60)}초` : ''}</span></div>`
      })
      .join('')
    const held = this.donHeld()
    const wait = held
      ? `<div class="dw hold">⏸ ${stream.hold ? '방해 이벤트 잠깐 멈춤' : '보스전 — 방해 이벤트 대기'}${this.donPending.length > 0 ? ' · 대기 중' : ''}</div>`
      : this.donPending.length > 0
        ? `<div class="dw">대기 중 — ${this.canDonateNow() ? '차례로 일어납니다' : '던전에서 일어납니다'}</div>`
        : ''
    const tie = tieE.size > 0 ? `<div class="dw tie">🎲 같은 금액은 그중 하나가 무작위로</div>` : ''
    // 채팅 "!참여" — 돈 없이도 참여할 수 있다는 것을 알린다 (2026-09-25 방송 개선 7 · 2026-10-24 사용자: "채팅에 !참여 / 괴물에 내 이름 — 간단하게")
    const join = cfg.named ? `<div class="dh join">🙋 채팅에 !참여<br>괴물에 내 이름</div>` : ''
    // 채팅 합창 (2026-11-12) — 시청자가 보는 표에 한 줄 (넷은 규칙이지 받은 수가 아니다)
    const sing = cfg.chorus && cfg.bubbles ? `<div class="dh join">💬 같은 말을 넷이 치면 합창</div>` : ''
    const html = `<div class="dh">💰 후원 이벤트</div>${rows}${tie}${join}${sing}${wait}`
    // 0.25초마다 부르므로 innerHTML 을 읽어 비교하지 않고 마지막에 쓴 것과 비교한다
    const fitKey = `${cfg.textScale}|${this.stage.clientWidth}x${this.stage.clientHeight}`
    const changed = el.dataset.h !== html || this.donFitKey !== fitKey
    if (el.dataset.h !== html) {
      el.dataset.h = html
      el.innerHTML = html
    }
    // 내용 · 창 크기 · 글자 배율이 그대로면 다시 재지 않는다 — 0.25초마다 스타일을 쓰고 곧바로 크기를 읽어(강제 배치 계산) 작은 창에서는
    // 두 값을 오가며 1초 네 번 다시 계산했다 (2026-10-25 검토 — 방송 중인 그 상황)
    if (!changed) return
    this.donFitKey = fitKey
    el.style.setProperty('--dk', String(cfg.textScale))
    // 작은 창에서 표가 체력 오브(왼쪽 끝 = 가운데 − 366, d4hud drawBottom)를 가리거나 위쪽 파티 칸까지 올라가면 그 안으로 줄인다.
    // 2026-10-24 글씨를 16px 로 키운 뒤로는 1배에서도 1280 창에서 넘쳤다 — 예전 글씨 크기(0.75배)까지만 줄인다
    const room = ((VIEW_W / 2 - 366) * this.stage.clientWidth) / VIEW_W - 20
    const fit = Math.min(room / el.offsetWidth, (this.stage.clientHeight * 0.6) / el.offsetHeight)
    if (fit < 1) el.style.setProperty('--dk', String(Math.max(0.75, cfg.textScale * fit)))
    // 채팅 칸은 후원 표 위로 (둘 다 왼쪽 아래 — 표가 커지면 겹쳤다, 2026-09-23). 표를 고친 뒤에 잰다
    this.chat?.setBottom(Math.max(222, 12 + el.offsetHeight + 14))
  }

  /** 채팅 보내기. 내 화면에는 바로 쓰고 모두에게 보낸다 (투기장에서도 모두에게 — 덕처럼 말로 도발하는 재미) */
  private sendChat(text: string): boolean {
    const lp = this.cfg.localPlayer
    const me = this.state.players[lp]
    if (!me || me.left || !this.cfg.link) return false
    this.chat?.add(this.names[lp] ?? '나', text, 'me')
    this.renderer.showSay(lp, maskShown(text))
    this.cfg.link.sendCtl({ t: 'chat', p: lp, text })
    return true
  }

  /** 빠른 감정 표현. 1.2초에 한 번. sim 밖(컨트롤 메시지) */
  private sendEmote(id: number): void {
    const lp = this.cfg.localPlayer
    const me = this.state.players[lp]
    if (!me || me.left) return
    const now = performance.now()
    if (now - this.lastEmoteAt < 1200) return
    this.lastEmoteAt = now
    this.renderer.showEmote(lp, id)
    this.cfg.link?.sendCtl({ t: 'emote', p: lp, id })
  }

  /**
   * 팀 신호를 찍는다. 커서(=조준하는 지면)를 같은 편에게 알린다.
   * sim 밖(컨트롤 메시지)이라 결정론에 영향이 없고, 봇전에서는 내 화면에만 남는다.
   */
  private sendMark(): void {
    const lp = this.cfg.localPlayer
    const me = this.state.players[lp]
    if (!me || !me.alive) return
    const c = this.input.mouse
    const w = this.renderer.screenToWorld(c.x, c.y)
    this.renderer.addMark(w.x, w.y)
    this.sfx.mark()
    this.cfg.link?.sendCtl({ t: 'mark', p: lp, x: Math.round(w.x), y: Math.round(w.y) })
  }

  /**
   * 진행 중인 방에 새로 들어오겠다는 요청(호스트만 처리).
   * 비어 있는 자리를 찾아 **앞선 틱 T** 를 정해 모두에게 알리고, T 에 그 자리를 채운다.
   * 그 사람에게는 T 시점의 판 전체를 보내 준다(재입장과 같은 길).
   */
  private onJoinAsk(char: CharacterId, name: string, peerId: string, sheet?: Sheet): void {
    // 방장이 내보낸 사람 (2026-09-25 방송 개선 2)
    if (isBanned(this.cfg.link?.code ?? '', peerId, name)) {
      this.cfg.link?.sendCtl({ t: 'rejoinNo', why: '방장이 내보낸 사람은 이 방에 다시 들어올 수 없습니다' }, peerId)
      return
    }
    if (this.state.phase === 'over') {
      this.cfg.link?.sendCtl({ t: 'rejoinNo', why: '이미 끝난 판입니다' }, peerId)
      return
    }
    // 투기장 팀전은 난입 불가 — 짝이 안 맞는다 (덕 규칙)
    if (isTeamMatch(this.state)) {
      this.cfg.link?.sendCtl({ t: 'rejoinNo', why: '팀전에는 난입할 수 없습니다' }, peerId)
      return
    }
    // 같은 사람이 다시 물어봤다 (연결이 늦어 두 번 보냈거나 버튼을 두 번 눌렀다): 이미 배정 중이면 그대로 둔다
    const seated = this.peerIndex.get(peerId)
    if (seated !== undefined && !this.dropped.has(seated)) return
    if (this.pendingRejoin) {
      if (this.pendingRejoin.peerId === peerId || this.joinQueue.some((q) => q.peerId === peerId)) return
      // 한 번에 한 사람씩 앉는다 — 뒤에 온 사람은 줄을 선다. 방장의 망이 잠깐 끊기면 모두가 거의 같이 "다시 들어가기" 를 누른다 (2026-12-22 —
      // 전에는 "다른 사람이 먼저 들어오는 중입니다" 로 돌려보내 다시 눌러야 했다)
      this.joinQueue.push({ char, name, peerId, sheet })
      return
    }
    // 아무도 없는 자리 → 용병 자리 → 방 봇 자리 (앉아 있던 쪽은 그 사람이 앉는 틱에 물러난다). 앞사람이 앉기로 한 자리는 뺀다 —
    // 판에서는 앉는 틱까지 빈 자리로 보여, 곧바로 이어 난입한 사람이 같은 자리를 받았다 (2026-12-22)
    let slot = joinSeat(this.state, this.cfg.bots, char, (i) => this.pendingJoins.some((j) => j.p === i))
    // 꽉 찼어도 막 나간 사람의 자리(3초 뒤 빈다)가 있으면 그 자리 — 잠깐 끊긴 사람이 곧바로 돌아올 때. 판은 그 자리가 빈 뒤에 보낸다(serveJoin)
    if (slot < 0 && this.pendingDrops.length > 0) slot = this.pendingDrops[0].p
    if (slot < 0) {
      this.cfg.link?.sendCtl({ t: 'rejoinNo', why: '자리가 없습니다' }, peerId)
      return
    }
    this.lockstep?.forgetComing(slot)
    // 이제 그 사람의 입력 패킷을 이 자리 것으로 받는다 (아직 기다리지는 않는다 — 빈 자리는 dropped 그대로 · 봇 자리는 봇이 그대로 움직인다)
    this.peerIndex.set(peerId, slot)
    // 다음에 난입하는 사람에게 넘겨줄 목록에도 넣는다 (빠지면 그 사람이 이 사람 입력을 못 받는다)
    if (this.cfg.peerIds) this.cfg.peerIds[slot] = peerId
    this.pendingRejoin = {
      peerId,
      p: slot,
      char,
      team: slot,
      name,
      sheet,
      sent: false,
      ready: false,
      deadline: performance.now() + Session.JOIN_TIMEOUT_MS,
    }
  }

  /**
   * 호스트, 매 틱: 난입 진행. 판을 보내고 → 준비를 기다리고 → 준비되면 활성화 틱을 방송하고 → 늦으면 끊는다.
   * 기존 사람들은 이 사이 어느 단계에서도 그 자리를 기다리지 않는다.
   */
  private serveJoin(): void {
    const r = this.pendingRejoin
    if (!r) {
      const q = this.joinQueue.shift()
      if (q && this.cfg.link?.peers.has(q.peerId)) this.onJoinAsk(q.char, q.name, q.peerId, q.sheet)
      return
    }
    if (!r.sent) {
      // 앉거나 나가기로 정해진 사람이 있으면 그 틱이 지난 뒤의 판을 보낸다 — 그 약속은 이미 있던 사람들에게만 알려서, 지금 판으로 들어오면
      // 나간 사람의 입력을 기다리거나 막 앉은 사람을 빈 자리로 알고 어긋났다 (2026-12-22 · 길어야 4초)
      if (this.pendingJoins.length > 0 || this.pendingDrops.length > 0) {
        r.deadline = performance.now() + Session.JOIN_TIMEOUT_MS
        return
      }
      r.sent = true
      const cfg = {
        chars: this.cfg.chars,
        teams: this.cfg.teams,
        names: this.cfg.names ?? [],
        targetKills: this.cfg.targetKills ?? 0,
        deathRule: this.cfg.deathRule ?? 0,
        tier: this.cfg.tier ?? 0,
        kind: this.cfg.kind ?? 'dungeon',
        even: this.cfg.even,
        skin: this.cfg.skin ?? 'dark',
        seed: this.cfg.seed,
        map: this.cfg.mapId ?? DEFAULT_MAP,
        scale: this.arena ? this.mapOf(0).scale : 1,
        delay: this.lockstep?.delay ?? this.cfg.delay ?? 3,
        peerIds: this.cfg.peerIds ?? [],
        bots: this.cfg.bots,
        difficulty: this.cfg.difficulty,
      }
      // 자리 정보(캐릭터·이름)는 joinLive 때 확정한다. 지금은 판만 준다
      this.cfg.link?.sendCtl({ t: 'resume', p: r.p, tick: this.state.tick, state: snapshot(this.state), cfg }, r.peerId)
      return
    }
    // 준비됐고, 그 사람 입력 패킷이 실제로 오고 있고, **판도 거의 따라잡았다** → 조금 뒤 틱에 모두 같이 자리를 채운다.
    // 따라잡기 전에 활성화하면 활성화 틱에서 모두가 그 사람 입력을 기다린다 (실측 0.45초 멈춤).
    // 2026-11-12 멀티 계측: "10틱 뒤처져도 된다" 로는 핑이 큰 손님(왕복 270ms)이 앉는 틱에 모두가 0.4 ~ 1.1초 멈췄다 — 손님은 판을 받고
    // 세계를 처음 그리는 몇 초 동안 화면이 덮여 있고(셰이더 준비) 그동안 입력이 뭉텅뭉텅 온다. 그 사람 입력이 내 틱을 **0.5초 내리 앞서 오고**
    // (두 사람의 입력 지연이 핑에 맞춰진 뒤 — tuneDelay) **덮개가 걷힌 뒤**(BTN_LOADING 이 꺼진 입력)에 앉힌다.
    // 준비되고 4초가 지나도 그렇게 안 되면(핑이 아주 큰 망 · 느린 PC) 예전 기준으로 — 기다리다 시간 초과(JOIN_TIMEOUT_MS)로 돌려보내지 않게
    if (r.ready && r.readyAt === undefined) r.readyAt = performance.now()
    const lead = (this.lockstep?.latestFrom(r.p) ?? -1) - this.state.tick
    const covered = ((this.lockstep?.latestInput(r.p)?.buttons ?? 0) & BTN_LOADING) !== 0
    r.steady = lead >= 0 && !covered ? (r.steady ?? 0) + 1 : 0
    const caughtUp = r.steady >= 30 || (lead >= -10 && performance.now() - (r.readyAt ?? Infinity) > 4000)
    if (r.ready && caughtUp && this.lockstep?.heardFrom(r.p)) {
      const tick = this.state.tick + Session.JOIN_LEAD_TICKS
      const live = { t: 'joinLive' as const, p: r.p, tick, char: r.char, team: r.team, name: r.name, id: r.peerId, sheet: r.sheet }
      this.cfg.link?.sendCtl(live)
      this.tellViewerMarks(r.peerId)
      this.pendingJoins.push({ p: r.p, tick, char: r.char, team: r.team, name: r.name, id: r.peerId, sheet: r.sheet })
      if (this.cfg.bots?.[r.p]) this.lockstep?.endBot(r.p, tick)
      this.pendingRejoin = null
      return
    }
    // 늦으면 끊는다. 기존 사람들 판은 아무 영향이 없다 (그 자리는 계속 빈 자리였다)
    if (performance.now() > r.deadline) this.cancelJoin(r.peerId, true)
  }

  /**
   * 호스트: 난입자의 배정을 물리고 모두에게 알린다.
   * kick 이면(준비가 늦었다) 그 사람에게도 알려 로비로 돌려보낸다 — 붙잡고 기다리지 않는다.
   */
  private cancelJoin(peerId: string, kick: boolean): void {
    const r = this.pendingRejoin
    if (!r) return
    this.pendingRejoin = null
    this.applyJoinCancel(r.p, peerId)
    this.cfg.link?.sendCtl({ t: 'joinCancel', p: r.p, id: peerId })
    if (kick) this.cfg.link?.sendCtl({ t: 'rejoinNo', why: '연결이 늦어 들어가지 못했습니다. 다시 시도해 보세요.' }, peerId)
  }

  /** 모두: 자리 p 의 배정을 물린다 — 그 자리 입력을 다시 기다리지 않는다. 내가 그 사람이면 로비로 */
  private applyJoinCancel(p: number, peerId: string): void {
    this.pendingJoins = this.pendingJoins.filter((j) => j.p !== p)
    if (this.peerIndex.get(peerId) === p) this.peerIndex.delete(peerId)
    if (this.cfg.peerIds && this.cfg.peerIds[p] === peerId) this.cfg.peerIds[p] = ''
    // 봇이 앉아 있던 자리면 봇이 그대로 이어 간다
    if (this.cfg.bots?.[p]) this.lockstep?.forgetComing(p)
    else this.lockstep?.drop(p)
    if (this.joiningIn && peerId === this.cfg.link?.selfId) this.leaveAsRejected('연결이 늦어 들어가지 못했습니다')
  }

  /** 난입자: 호스트가 받아 주지 않았다 → 로비로 */
  private leaveAsRejected(why: string): void {
    if (this.disposed) return
    this.paused = true
    this.showOverlay('들어가지 못했습니다', `${why}. 잠시 뒤 다시 시도해 보세요.`, [
      { label: '로비로', primary: true, onClick: () => this.exit() },
    ])
  }

  /**
   * 난입자: 방장과 붙어 있고 화면이 고르게 그려지면 호스트에게 알린다. 다른 손님과는 못 붙어도 된다 — 방장이 서로의 입력을 넘겨준다
   * (2026-12-22: 전에는 자리에 있는 모두와 붙어야 해서, 한 사람과라도 못 붙는 망이면 몇 번을 눌러도 "연결이 늦어 들어가지 못했습니다"였다)
   */
  private checkJoinReady(): void {
    if (!this.joiningIn || this.joinReadySent) return
    const link = this.cfg.link
    if (!link) return
    // 세계를 처음 그리는 동안은 셰이더 준비로 메인 스레드가 한 번에 0.8 ~ 1.2초씩 막힌다(2026-11-12 계측 — 세션을 연 0.6초 뒤 839ms).
    // 그때 앉으면 내 입력이 끊겨 방의 모두가 그만큼 멈췄다 → 로딩(셰이더 · 괴물 모형 준비)이 끝나고 0.5초 내리 고르게 그려진 뒤에 준비를 알린다.
    // 가려진 탭(화면 신호가 없다) · 아주 느린 PC 는 10초 뒤 그냥 알린다 (방장은 15초를 기다린다 — JOIN_TIMEOUT_MS)
    if ((this.joinWarm < 30 || !this.renderer.ready || this.renderer.covering) && performance.now() - this.joinOpenAt < 10000) return
    const ids = this.cfg.peerIds ?? []
    if (!link.peers.has(ids[0])) return
    this.joinReadySent = true
    link.sendCtl({ t: 'joinReady' }, ids[0])
    this.message = '연결 완료 · 자리를 기다리는 중…'
  }

  /** 정해진 틱이 되면 자리를 채운다 (모두가 같은 틱에) */
  private applyJoins(): void {
    if (this.pendingJoins.length === 0) return
    const t = this.state.tick
    const keep: typeof this.pendingJoins = []
    for (const j of this.pendingJoins) {
      if (j.tick <= t) {
        const js = j.sheet ? sanitizeSheet(j.sheet) : undefined
        const jt = this.state.tier ?? 0
        const wasBot = this.cfg.bots?.[j.p] === true
        if (wasBot && this.isHost) this.lentBots.set(j.p, this.state.players[j.p].char)
        // 봇의 기록은 이 판 난이도 것으로 만들어 왔다(reseatBot) — 사람 것만 난이도 칸을 고른다. 다른 난이도에서 받은 포인트(spx)는 방장의 지금 것을 따른다
        const lead = this.state.players[0]
        const sheet = this.arena && this.cfg.even ? evenSheet(js, j.char) : !js ? undefined : j.bot ? { ...js, spx: lead.spBonus - questPoints(lead.quests) } : tierSheet(js, jt)
        joinPlayer(this.state, this.mapOf, j.p, j.char, j.team, sheet, j.bot ? 0 : -1)
        this.cfg.chars[j.p] = j.char
        if (this.cfg.names) this.cfg.names[j.p] = j.name
        if (this.cfg.teams) this.cfg.teams[j.p] = j.team
        if (this.cfg.bots || j.bot) (this.cfg.bots ??= this.cfg.chars.map(() => false))[j.p] = !!j.bot
        // 이 자리에 전에 앉았던 사람은 잊는다 — 같은 창에서 다시 난입하면 "이미 앉아 있는 사람" 으로 알고 답하지 않았다
        for (const [id, i] of this.peerIndex) if (i === j.p && id !== j.id) this.peerIndex.delete(id)
        if (this.cfg.peerIds) this.cfg.peerIds[j.p] = j.id
        this.names = this.computeNames()
        this.makeBotFor(j.p)
        this.dropped.delete(j.p)
        // 이 틱 전의 입력은 모두 빈 입력으로 (난입자는 관전 중에도 입력을 보내고 있었다) · 봇이 앉아 있던 자리면 그 전은 봇 것 그대로
        if (j.bot) this.lockstep?.seatBot(j.p, j.tick)
        else this.lockstep?.activate(j.p, j.tick)
        // 앉기로 하고 그 틱 전에 나간 사람: 약속대로 앉혔다가 곧바로 비운다 (전에는 오지 않을 입력을 12초 기다렸다 — 2026-12-22)
        if (this.isHost && !j.bot && !this.cfg.link?.peers.has(j.id)) this.dropSeat(j.p)
      } else keep.push(j)
    }
    this.pendingJoins = keep
  }

  /**
   * 방장: 난입한 사람에게 내준 봇 자리가 다시 비었다 → 봇이 다시 앉는다. 봇은 방장의 지금 레벨 · 장비 수준으로 새로 만든다(처음 앉을 때와 같은 규칙 —
   * sheetsFor). 그 자리에 앉으려는 사람이 이미 있거나 방에 봇을 두지 않았으면 빈 자리로 둔다
   */
  private reseatBot(p: number): void {
    const char = this.lentBots.get(p)
    const lead = this.state.players[0]
    if (!this.isHost || !char || !lead || this.pendingRejoin?.p === p || this.state.phase === 'over') return
    this.lentBots.delete(p)
    const tick = this.state.tick + Session.JOIN_LEAD_TICKS
    const team = this.cfg.teams?.[p] ?? p
    const sheet = botSheet(char, lead.level, gearLevelOf(playerSheet(lead)), this.cfg.seed + p * 977 + tick, lead.quests, lead.spBonus, lead.mlv)
    this.cfg.link?.sendCtl({ t: 'joinLive', p, tick, char, team, name: '', id: '', sheet, bot: 1 })
    this.pendingJoins.push({ p, tick, char, team, name: '', id: '', sheet, bot: true })
  }

  /** 난입한 자리의 봇 기억을 새로 만든다 (봇이 조종하던 자리였을 수 있다) */
  private makeBotFor(idx: number): void {
    this.bots[idx] = this.newBot((this.cfg.seed ^ 0x9e37) + idx * 7919 + this.state.tick)
  }

  /**
   * 관전 대상 후보: 나를 뺀 살아 있는 사람 중 from 다음 사람.
   * **팀전에서는 아군만** 본다 — 상대 시점을 보면 적 위치가 그대로 드러나 팀전이 성립하지 않는다.
   * 개인전은 누구든 볼 수 있다(어차피 곧 리스폰하고, 배우는 재미가 있다).
   */
  private nextAlive(from: number): number {
    const n = this.state.players.length
    const teams = isTeamMatch(this.state)
    const myTeam = this.state.players[this.cfg.localPlayer].team
    for (let k = 1; k <= n; k++) {
      const i = (from + k + n) % n
      const p = this.state.players[i]
      if (i === this.cfg.localPlayer || !p.alive || p.left) continue
      if (teams && p.team !== myTeam) continue
      return i
    }
    return -1
  }

  /** 지금 볼 수 있는 사람 수 (안내 문구에 "바꾸기" 를 넣을지 정한다) */
  private spectateCandidates(): number {
    let c = 0
    for (const p of this.state.players) {
      if (p.id === this.cfg.localPlayer || !p.alive || p.left) continue
      c++
    }
    return c
  }

  private onOver(): void {
    const w = this.state.winner
    const lp = this.cfg.localPlayer
    setTimeout(() => {
      if (this.disposed) return
      // 던전은 끝이 없다 — 판이 끝나는 것은 하드코어로 모두 탈락했을 때뿐 (결과표 없이 로비로)
      if (!this.arena) {
        this.showOverlay('모두 쓰러졌다', '하드코어 — 마지막으로 마을에 들어온 뒤 얻은 것은 저장되지 않았습니다.', [{ label: '로비로', primary: true, onClick: () => this.exit() }])
        return
      }
      const won = this.state.players[lp].team === w
      const desc = isTeamMatch(this.state)
        ? `${w === 0 ? 'A팀' : 'B팀'} 승리 · A팀 ${teamKills(this.state, 0)} : ${teamKills(this.state, 1)} B팀`
        : this.state.players.map((p, i) => `${this.names[i]} ${p.kills}`).join(' · ')
      const stats = this.statsTable()
      const again = () => {
        const seed = (Math.random() * 0xffffffff) >>> 0
        if (this.isHost) this.cfg.link?.sendCtl({ t: 'rematch', seed })
        this.restart(seed)
      }
      const btns = [
        { label: '다시 하기', primary: true, onClick: again },
        { label: '로비로', primary: false, onClick: () => this.exit() },
      ]
      if (this.cfg.mode === 'solo') this.showOverlay(won ? '승리!' : '패배', desc, btns, stats)
      else if (this.isHost) this.showOverlayWithStats(won ? '승리!' : '패배', desc, stats, btns)
      else this.showOverlay(won ? '승리!' : '패배', desc + ' · 방장이 다시 시작하길 기다리는 중', [{ label: '로비로', primary: false, onClick: () => this.exit() }], stats)
    }, 2200)
  }


  /**
   * 로비로 나가기 전에 한 번 더 묻는다 (2026-09-24 사용자: "잘못 누르면 게임하다가 방이 터지거나 날아가 버리니까").
   * 방장 · 손님 · 혼자에 따라 나가면 무슨 일이 생기는지 알려 준다. 판이 끝난 뒤의 안내 창("로비로")은 묻지 않는다
   */
  private confirmExit(): void {
    const others = this.state.players.filter((p, i) => i !== this.cfg.localPlayer && !p.left && !p.vacant && !this.cfg.bots?.[i]).length
    const hard = this.state.mode === 'dungeon' && this.state.deathRule === 2
    const what =
      others > 0 && this.isHost
        ? '방장이 나가면 <b>방이 닫힙니다</b> — 같이 하던 사람들은 혼자 이어하기로 그 판을 이어 갈 수 있습니다.'
        : others > 0
          ? '이 판에서 빠집니다. 자리가 남아 있으면 방 목록에서 다시 들어올 수 있습니다.'
          : '지금 판을 끝내고 로비로 갑니다.'
    const save = hard ? '하드코어 — 마지막으로 마을에 들어온 뒤 얻은 것은 저장되지 않습니다.' : '캐릭터 · 가방 · 골드는 저장됩니다.'
    if (this.cfg.mode === 'solo') this.paused = true
    this.showOverlay('로비로 나갈까요?', `${what}<br>${save}`, [
      { label: '계속하기', primary: true, onClick: () => this.hideOverlay() },
      { label: '로비로 나가기', primary: false, onClick: () => this.exit() },
    ])
  }

  private exit(): void {
    this.saveMine(true)
    if (this.cfg.link) {
      // 마지막 입력을 잃지 않는 줄로 한 번 더 — 빠른 채널에서 마지막 패킷을 누구만 잃으면 나간 틱이 사람마다 달라 어긋난다 (2026-12-22)
      for (const id of this.cfg.link.peers) this.lockstep?.resendTo(id, this.state.tick - 30)
      this.cfg.link.sendCtl({ t: 'leave' })
    }
    this.dispose()
    this.cfg.onExit()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    clearTimeout(this.backTimer)
    this.chat?.dispose()
    this.chat = null
    this.unlistenStream?.()
    this.unlistenCzStatus?.()
    this.unlistenStream = null
    // 아직 판에 못 넣은 후원은 버리지 않고 맡긴다 — 다음 게임에서 먼저 일어난다 (2026-09-27)
    if (this.donPending.length > 0) stream.keep(this.donPending.splice(0))
    stream.pendingDonations = null
    if (stream.sayBlock) stream.sayBlock = null
    stream.testBlock = null
    for (const f of this.unlistenCz) f()
    this.unlistenCz = []
    this.czClose?.()
    this.czBadge?.dispose()
    this.czBadge = null
    this.offKeymap()
    clearInterval(this.lobbyBeacon)
    if (this.cfg.lobby) {
      // 방송만 거둔다. 통로는 페이지 공용이라 닫지 않는다 — 닫으면 다음 로비의 새 방이 남에게 안 보인다(main.ts 주석, 2026-09-06)
      this.cfg.lobby.announce(null)
    }
    cancelAnimationFrame(this.raf)
    this.ticker.stop()
    this.input.dispose()
    this.inventory.dispose()
    this.town.dispose()
    this.tutor?.dispose()
    this.touch?.dispose()
    this.sfx.dispose()
    window.removeEventListener('keydown', this.onKey)
    window.removeEventListener('pagehide', this.onPageHide)
    document.removeEventListener('pointerlockchange', this.onLockChange)
    document.removeEventListener('fullscreenchange', this.syncFs)
    window.removeEventListener('resize', this.fit)
    // 함께 쓰는 그림이 옛 화면(canvas)을 붙들고 있어, 떼지 않으면 판이 통째로 남는다 — 로비를 오갈 때마다 35MB 씩 (2026-12-23)
    this.renderer.canvas.removeEventListener('webglcontextlost', this.onGlLost)
    this.renderer.canvas.removeEventListener('webglcontextrestored', this.onGlBack)
    this.dropSkinJob()
    this.renderer.dispose()
    // 대기실의 캐릭터는 같은 모형을 자세한 판으로
    detail.rich = true
    detail.lite = false
    kitLod(true)
    this.root.remove()
    // 게임 방 통로를 **닫는다**(2026-09-06). 전에는 안 닫아서 페이지가 그 방에 계속 붙어 있었고, 같은 방에 다시 난입하면
    // Trystero 가 캐시한 옛 방을 돌려줘 피어 연결 이벤트가 안 나 joinAsk 를 보내지 못했다 → 15초 뒤 "연결되지 않았습니다".
    // 방금 보낸 leave 메시지가 나갈 짬을 준 뒤 닫는다
    const link = this.cfg.link
    if (link) setTimeout(() => link.leave(), 300)
  }
}

/** 메뉴 칸에 넣는 이름 (태그가 되지 않게) */
function escName(t: string): string {
  return t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)
}
