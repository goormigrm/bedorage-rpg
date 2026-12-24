// 게임 본편 진입점. 로비 ↔ 게임 세션 전환.

import type { Session, SessionConfig } from './game/session'
import { restoreFromMirror } from './game/save'
import { openLobby } from './net/room'
import { Lobby, NO_3D } from './ui/lobby'
import { hit } from './net/stats'
import { connect, handleOAuthRedirect, hasToken, setOnLoginDone } from './net/chzzk'
import { loadStreamCfg, saveStreamCfg } from './game/stream'
import { installDevKey } from './game/devmode'
import { installErrorReport } from './ui/errorReport'
import { installKoBreak } from './ui/koBreak'
import { setInLobby, watchUpdates } from './ui/update'
import { applyUiZoom, autoFullscreen, endAutoFullscreen } from './ui/settings'

// 개발 서버의 시험 도구(tools/*.mjs)가 받은 자원 목록에서 모듈 주소를 찾는다 — 기본 250개는 로비 그림만으로 넘친다
if (import.meta.env.DEV) performance.setResourceTimingBufferSize(9999)
// 오류 보고 단추 (2026-10-08 — 잡히지 않은 오류가 나면 화면 아래에 · ui/errorReport.ts)
installErrorReport()
// 한국어 줄바꿈: 가운뎃점 · 줄표가 줄 머리에 오지 않게 (ui/koBreak.ts)
installKoBreak()
// 새 판 알림 · 로비 구석 판 번호 (ui/update.ts — 열어 둔 탭이 옛 판으로 계속 돌지 않게)
watchUpdates()
// 창 글자 배율 (2026-10-22 — 창 높이 · 글자 크기 설정에 맞춰 HTML 창을 통째로 키운다)
applyUiZoom()
window.addEventListener('resize', applyUiZoom)

/**
 * 게임 세션 코드(렌더러 · 판 · HUD — JS 의 절반 남짓)는 따로 받는다 (2026-10-25 검토 — 로비 전에 1.8MB 를 다 받았다).
 * 기다리지 않고 지금 받기 시작해 두므로 로비가 먼저 뜨고, 게임을 시작할 때쯤이면 이미 받아 있다
 */
const sessionMod = import('./game/session')

const app = document.getElementById('app')!
// 개발자 모드 (Ctrl + Shift + D — 치지직 창의 시험 단추)
installDevKey()
/**
 * 공용 로비 통로는 **페이지가 사는 동안 하나만** 연다(2026-09-06). 전에는 세션이 끝날 때 통로를 닫고(200ms 뒤 leave) 새 로비가 곧바로
 * 다시 열었는데, Trystero 가 같은 방을 캐시하고 있어 늦게 도는 leave 가 새 통로까지 죽였다 → 판이 끝나고 다시 만든 방이
 * 남에게 안 보였다(방 지키기에서 발견). 닫지 않고 돌려 쓰면 그 일이 없다.
 */
const lobbyLink = openLobby()
let lobby: Lobby | null = null
let session: Session | null = null
// 게임 중에는 창을 닫기 전에 묻는다 (2026-12-23 방송 다운 점검): 앞으로 가며(W) Ctrl 을 잘못 누르면 크롬이 그 자리에서 탭을 닫았다.
// 묻기만 했는데 방을 떠나지 않게 여기서 멈춘다 (Trystero 가 같은 신호에 연결을 거둔다 — 그래서 방에 들어가기 전에 먼저 건다)
window.addEventListener('beforeunload', (e) => {
  if (!session?.playing) return
  e.returnValue = true // 옛 크롬(119 앞)
  e.preventDefault()
  e.stopImmediatePropagation()
})

// 운영 기록 (net/stats.ts): 접속 한 번 · 게임 화면이 보이는 동안 1분마다
hit('visit')
setInterval(() => session?.playing && !document.hidden && hit('min'), 60_000)

function showLobby(): void {
  endAutoFullscreen()
  session?.dispose()
  session = null
  // 게임에서 돌아왔으면 주소의 #room= 을 지운다. 남겨 두면 로비가 초대 링크로 알고 이전 방에 다시 들어가
  // "방 상태" 가 보여서 헷갈린다(2026-09-05 제보). 로비에 오면 방 목록부터.
  if (session === null && location.hash.startsWith('#room=')) history.replaceState(null, '', location.pathname + location.search)
  app.innerHTML = ''
  document.body.style.cursor = ''
  setInLobby(true)
  lobby = new Lobby(app, {
    lobbyLink,
    onStart: (cfg: Omit<SessionConfig, 'onExit'>) => {
      lobby?.dispose()
      lobby = null
      hit('play')
      startSession(cfg)
    },
  })
  // 소개 영상은 캐릭터 고르는 화면(모닥불)부터 뜬다 (?shot=1 일 때만 — tools/trailer.js)
  if (location.search.includes('shot=1')) (window as unknown as { __lobby: Lobby }).__lobby = lobby
}

/** 게임 세션 열기 — 로비에서, 그리고 게임 창에서 "혼자 이어하기"(방장이 나갔을 때 지금 판 그대로) · "다시 들어가기"(연결만 끊겼을 때)에서 */
function startSession(cfg: Omit<SessionConfig, 'onExit' | 'onRestart'>): void {
  app.innerHTML = ''
  setInLobby(false)
  void autoFullscreen()
  void sessionMod.then(({ Session }) => {
    session = new Session(app, { ...cfg, onExit: showLobby, onRestart: startSession })
    // 스크린샷·GIF 를 뜰 때(?shot=1)만 세션을 밖에 내놓는다 — 장면 연출용(자리 옮기기, 조준점 계산). 평소엔 없다
    if (location.search.includes('shot=1')) (window as unknown as { __session: Session }).__session = session
  }).catch((e) => {
    // 게임 코드를 못 받았거나(망) 3D 를 못 열면 전에는 까만 화면에 그대로 멈췄다 — 까닭을 말하고 로비로
    reportError(e)
    showLobby()
    lobby?.status(/webgl/i.test(String(e)) ? NO_3D : '게임을 열지 못했습니다 — 새로 고침(F5) 한 뒤 다시 시작해 주세요', 'bad')
  })
}

/**
 * 글꼴을 받고 시작한다 (2026-10-08 퀄리티 2차 1단계): 전에는 기본 글꼴로 그렸다가 웹 글꼴이 오면 바뀌어(깜빡임) 캔버스 HUD 는
 * 처음 몇 프레임을 엉뚱한 글꼴로 그렸다. 한글 글꼴은 글자 묶음별로 나뉘어 있어 자주 쓰는 낱말로 그 묶음들을 부른다. 늦으면 3초에서 그냥 간다
 */
async function fontsReady(): Promise<void> {
  if (!document.fonts?.load) return
  const sample = '배도라지 알PG 게임 만들기 방 목록 설정 가방 스킬 능력치 퀘스트 지도 체력 집중 골드 레벨 마을 던전 상인 대장장이 0123456789'
  const want = ['400 16px "Black Han Sans"', '800 16px "Nanum Myeongjo"', '700 16px "Nanum Myeongjo"', '500 16px "IBM Plex Sans KR"', '600 16px "IBM Plex Sans KR"', '700 16px "IBM Plex Sans KR"', '500 12px "IBM Plex Mono"']
  await Promise.race([Promise.all(want.map((f) => document.fonts.load(f, sample).catch(() => []))), new Promise((r) => setTimeout(r, 3000))])
}

/** 첫 화면(index.html #boot)을 걷는다 — 0.35초 흐려지며 */
function hideBoot(): void {
  const boot = document.getElementById('boot')
  if (!boot) return
  boot.classList.add('done')
  setTimeout(() => boot.remove(), 400)
}
// 무슨 일이 있어도 첫 화면이 게임을 막지 않게
setTimeout(hideBoot, 8000)

// 세이브 거울(IndexedDB): localStorage 가 비었으면 되살린 뒤 로비를 연다 (2026-09-25 — 캐릭터가 통째로 사라지지 않게)
const bootMsg = document.getElementById('boot-msg')
if (bootMsg) bootMsg.textContent = '글꼴 · 세이브 준비 중…'
// 저장소가 답하지 않아도 3초 뒤에는 연다
void Promise.all([Promise.race([restoreFromMirror().catch(() => false), new Promise<boolean>((r) => setTimeout(r, 3000, false))]), fontsReady().catch(() => undefined)])
  .then(([restored]) => {
    showLobby()
    if (restored) console.info('[세이브] 브라우저 저장소가 비어 있어 IndexedDB 의 한 벌로 되살렸습니다')
  })
  // rAF 가 아니라 타이머로 — 창이 가려져 있으면 rAF 가 돌지 않아 8초 안전 시간까지 첫 화면이 남았다 (배포 확인 2026-10-08)
  .finally(() => setTimeout(hideBoot, 60))

// 치지직 방송 연동 (2026-09-23): 로그인에서 돌아왔으면(?code=) 토큰으로 바꾸고 연결, 전에 연결해 두었으면 다시 연결
// 작은 창 로그인(방에 있어도 그대로 — net/chzzk.ts startLogin)이 끝나면 다음부터 자동 연결
setOnLoginDone(() => {
  const c = loadStreamCfg()
  c.auto = true
  saveStreamCfg(c)
})
void (async () => {
  const back = await handleOAuthRedirect()
  if (back) {
    const c = loadStreamCfg()
    c.auto = true
    saveStreamCfg(c)
  }
  if (hasToken() && loadStreamCfg().auto) await connect()
})()
