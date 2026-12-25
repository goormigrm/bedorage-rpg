// 소개 영상 (2026-09-23 사용자: "공지글에 들어갈 webm — 1분 정도 주요 장면, 자막 · 효과를 넣은 게임 소개 영상").
// 미리보기 창 크기를 **1920×1080** 으로 흉내 낸 뒤(1080 · HUD 작게로 그대로 담는다 — start 가 창 크기를 확인해 log 에 적는다)
// 개발 서버(?shot=1)의 **로비**(캐릭터 고르는 화면)에서 부른다 — 모닥불 장면을 담은 뒤 스스로 방을 만들어(봇 채우기) 판을 연다:
//   ⚠ 2026-10-08 부터 기본이 ☀ 철면수심전용(밝은 분위기) — 사용자: "트레일러는 이제 철면수심전용 버전에서만". 두 편(2026-10-09 — 네 편을 둘로 합쳤다 · 편마다 40초 안): t.start({ part: 1 ~ 2, lowMax: 20_000_000 })
//   ⚠ 2026-10-17 사용자: "트레일러 영상도 이제 이름을 패치 플레이 영상으로 · 어두운 버전 · 철면수심 버전 2개 다" → 출력은 docs/img/patch{1,2}_{dark,bright}.webm (+ _hq). 🌙 판: t.start({ part, skin: 'dark', lowMax })
//   ⚠ 2026-10-17 사용자: "첫 장면이 썸네일이 돼서 적절치 않아 · 캐릭터 선택 및 마을 장면도 · 2개의 영상 길이를 적절히 분배" → 1편 = 고르는 화면(제목이 박힌 첫 장) → 마을 → 전투 → 1 · 2막 보스 · 2편 = 3막 보스 → 최종 보스 → 방송 연동 → 저주받은 상자 → 끝 카드
//   ⚠ 2026-10-22 사용자: "새로 배포할 사이트는 webm 한 개당 20MB 이하 — 밝은 거 · 어두운 거 2개" → t.start({ part: 3, skin, dir }) = 한 편(고르는 화면 → 마을 → 전투 → 1 · 2막 보스 → 방송 연동 → 저주받은 상자 → 끝 카드) · intro_{bright,dark}.webm 19.5 MB 안
//   ⚠ 2026-10-24 사용자: "트레일러 영상처럼 webm 2분 이내 — 10월 23일 수정 이후의 패치 내용을 강조" → t.start({ mode: 'patch24' }) = ☀ 판 ·
//     같은 날 다시(사용자: "글이 너무 많다 · 템 팔기 단추 같은 건 빼고 3인칭 플레이 · 타격감 · 에임 효과가 잘 보이는 플레이 영상") → 사진 · 자막을 빼고 플레이만
//     → docs/img/patch-2026-10-24/patch_1024_play.webm(720 · 20 MB 안) · _hq.webm(1080) — MODE=patch24 node tools/patchvideo.mjs
//   const t = await import('/bedorage-rpg/tools/trailer.js'); await t.start()   → docs/img/trailer.webm (게시판용 40 MB 안) · trailer_hq.webm (고화질) (POST /__save)
//   확인만 (저장 없이 소리 그리기 시간 · 괴물 소리 계측): t.start({ noSave: true })
//   보스 목소리 영상: tools/bossvoice.ps1 로 대사 WAV 를 만든 뒤 t.start({ mode: 'ult' })   → boss_voice.webm · boss_voice_hq.webm (로비에서 불러도 된다)
//   t.status()  → 진행 상황
//   밝은 분위기 영상 (2026-10-06 — 밝은 분위기 개편 5단계): t.start({ skin: 'bright' })   → trailer_bright.webm · trailer_bright_hq.webm · shot_*_bright.jpg
//     (보스 목소리 영상은 t.start({ mode: 'ult', skin: 'bright' }) → boss_voice_bright.webm). 자막 · 배경음 · 보스 목소리 · 밝기 보정이 밝은 판으로
//
// **오프라인으로 그린다**: 실시간으로 녹화하면 미리보기 창이 가려져 있을 때 페이지가 1초에 한 번꼴로만 돌아 영상이
// 초당 4장으로 끊겼다. 그래서 시계(performance.now)를 가상으로 돌려 게임을 1/30초씩 직접 진행하고, 장마다
// 게임 화면(3D + HUD 캔버스)을 1920×1080 에 합쳐 제목 · 자막 · 전환(검은 화면 · 섬광) · 천천히 다가가기를 그린 뒤
// WebCodecs(VP8)로 인코딩한다. 준비하는 동안(지역 넘어가기 · 보스 세우기)은 영상에 넣지 않는다(hold).
// 소리: 그 사이 게임이 낸 소리 이벤트를 모아 두었다가 OfflineAudioContext 에서 같은 시각에 다시 울리고, 배경음
// (던전곡 → 교전 → 보스곡 → 성남 → 승리음)을 장면에 맞춰 깐 뒤 Opus 로 인코딩해 webm.js 로 묶는다.

import { muxWebM, opusHead } from './webm.js'

const W = 1920
const H = 1080
/** 초당 장 수 — 패치 플레이 영상은 60 (2026-10-24 사용자: "30fps 이하로 이어 붙인 느낌 · 최대 프레임으로") · 나머지는 30 */
let FPS = 30
const T = 32

const S = () => window.__session
const st = () => window.__bd.state()

let out = null
let g = null
/** 장면 넘김에서 녹아 사라질 앞 장 (dissolve) */
let prev = null
let pg = null
let running = false
/** 보스 목소리 영상인가 (start({ mode: 'ult' })) */
let ULT = false
/** 밝은 분위기 영상인가 (start({ skin: 'bright' })) */
let BRIGHT = false
/** 1편이 캐릭터 고르는 화면 → 마을로 여는가 (2026-10-17 사용자: "영상 앞부분에 캐릭터 선택 및 마을 장면도 추가" — 기본 켬 · start({ select: false }) 로 끔) */
let SELECT = false
/** 몇 편 (start({ part: 1 ~ 2 }) — 2026-10-08 사용자: "40초 분량으로 여러 개" · 2026-10-09 "최종 결과물을 2개로 해서 40초 이하 정도씩") */
let PART = 1
/**
 * 패치 영상 (2026-10-22 사용자: "오늘 업데이트 내역이 잘 보이게 동영상으로도 — 트레일러와 비슷하지만 오프닝 · 엔딩은 빼고 패치 내역만 ·
 * 1개 · 길이는 상관없고 화질 · 해상도 좋게"): start({ mode: 'notes' }) → docs/img/patch-2026-10-22/patchnote.webm (1080 · 고화질 한 벌).
 * 창(가방 · 상점 · 촌장 · 용병)은 HTML 이라 게임 캔버스에 안 담긴다 → 그날 찍은 스크린샷(tools/patchshots.mjs)을 화면 가득 천천히 다가가며
 */
let NOTES = false
const NOTES_DIR = 'patch-2026-10-22'
const SLIDE_FILES = ['01_lobby', '03_bag_expand', '11_skill_window', '04_shop_sell', '05_elder_all', '06_captain_mercs']
const SLIDES = {}
/** 10월 23일 이후 패치 플레이 영상 (start({ mode: 'patch24' })) — 저장 폴더 · 매 장 부르는 것(조준 · 걷기) */
let P24 = false
/** 패치 플레이 영상을 🌙 · ☀ 를 장면마다 바꿔 가며 (start({ mode: 'patch24', modes: true }) — 2026-10-24 사용자: "공포 · 철면수심 모드도 바꿔 가면서 한 영상에서") */
let MODES = false
/** 3인칭 하늘 영상 (2026-10-25 사용자: "하늘이 추가된 모습으로 3인칭 플레이 영상 · 보스 장면에서도 뒷배경에 달") — 모든 장면 3인칭 · 🌙 · ☀ 를 오간다 */
let TPPV = false
/** 새로 올리는 곳 트레일러 편 번호 (1 소개 · 2 같이 하기 · 방송 · 3 세계 · 막 보스) — 0 이면 아님. TPPV 장면 부품을 쓴다 */
let REL = 0
const P24_DIR = 'patch-2026-10-24'
let perFrame = null
/** 자막 고르기: 어둡게 · 밝게 */
const L = (dark, bright) => (BRIGHT ? bright : dark)
let log = []
let vt = 0 // 가상 시각 (ms)
let vid = 0 // 영상에 넣은 장 수
let holding = false
/** 공지용 메인 사진: 이 장에서 자막 없이 뜬다 (docs/img/<이름>.jpg) */
let snap = null
const saves = []
const now = () => vt
const vidSec = () => vid / FPS
/** 영상의 봇 셋 (나는 철면란) */
const BOT_CHARS = ['chim', 'dangun', 'magic']
/** 거대한 보스 장면은 카메라를 뒤로 (온몸이 화면에 들어오게) */
const GIANT_ZOOM = 1.3

/** 글을 가운데에 쓴다 — 게임 이름이면 '알'만 노른자 빛으로 (2026-09-24 사용자: "캐릭터가 계란이니까 '알'을 강조해서 다른 색으로") */
function drawName(g, text, cx, cy) {
  const i = text.indexOf('알PG')
  if (i < 0) {
    g.fillText(text, cx, cy)
    return
  }
  const parts = [text.slice(0, i), '알', text.slice(i + 1)]
  const ws = parts.map((p) => g.measureText(p).width)
  let x = cx - (ws[0] + ws[1] + ws[2]) / 2
  g.save()
  g.textAlign = 'left'
  parts.forEach((p, k) => {
    if (k === 1) {
      g.save()
      const grd = g.createLinearGradient(0, cy - 70, 0, cy + 60)
      grd.addColorStop(0, '#fff6c2')
      grd.addColorStop(0.32, '#ffc61a')
      grd.addColorStop(0.66, '#ff8a00')
      grd.addColorStop(1, '#ff5400')
      g.fillStyle = grd
      g.shadowColor = 'rgba(255,100,0,0.95)'
      g.shadowBlur = 46
      g.fillText(p, x, cy)
      g.restore()
    } else g.fillText(p, x, cy)
    x += ws[k]
  })
  g.restore()
}
/** 덧그리는 것 */
const ov = { don: false, title: null, cap: null, fade: { a: 1, from: 1, to: 1, at: 0, dur: 1 }, flash: { a: 0, at: 0 }, zoom: { from: 1, to: 1, at: 0, dur: 1 }, end: null }
/** 소리 단서 (영상 초) */
let music = []
let sfxCues = []
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

function fadeTo(to, dur) {
  ov.fade = { a: ov.fade.a, from: ov.fade.a, to, at: now(), dur }
}
function zoomTo(from, to, dur) {
  ov.zoom = { from, to, at: now(), dur }
}
function flash(a) {
  ov.flash = { a, at: now() }
}
function caption(text, sub) {
  ov.cap = { text, sub, at: now() }
}
const cue = (kind, o = {}) => music.push({ t: vidSec(), kind, style: o.style ?? (document.querySelector('.skin-bright') ? 'bright' : 'dark'), town: !!o.town, act: o.act ?? 0 })

// ---------- 그리기 ----------
/**
 * HTML UI 겹(패치 플레이 영상): 게임 캔버스를 숨기고 배경을 투명하게 둔 채 화면을 찍는다(tools/patchvideo.mjs __grabUi — PNG 알파).
 * UI 가 바뀌었을 때만 다시 찍는다(MutationObserver) — 바뀌지 않으면 앞 겹을 그대로 얹는다
 */
let uiLayer = null
let uiDirty = true
let uiAge = 99
let uiObs = null
const UI_HIDE = Object.assign(document.createElement('style'), { textContent: 'html, body, .game-root { background: transparent !important } .game-stage > canvas { visibility: hidden !important }' })
function watchUi() {
  uiObs?.disconnect()
  const root = document.querySelector('.game-ui')
  if (!root) return
  uiObs = new MutationObserver(() => (uiDirty = true))
  uiObs.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
}
async function grabUi() {
  document.head.append(UI_HIDE)
  try {
    const b64 = await window.__grabUi()
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const bmp = await createImageBitmap(new Blob([bin], { type: 'image/png' }))
    uiLayer?.close()
    uiLayer = bmp
  } finally {
    UI_HIDE.remove()
  }
}
function drawGame() {
  if (ov.showcase) return drawShowcase()
  if (ov.split) return drawSplit()
  const cvs = [...document.querySelectorAll('.game-stage canvas')].filter((c) => c.width > 0)
  if (!cvs.length) return
  const z = ov.zoom
  const k = z.from + (z.to - z.from) * ease((now() - z.at) / z.dur)
  const cw = cvs[0].width
  const ch = cvs[0].height
  const s = Math.max(W / cw, H / ch) * k
  const dw = cw * s
  const dh = ch * s
  // 3D 는 조금 밝게 (밤 들판 · 던전이 영상으로는 너무 어두웠다) · 천천히 다가가기는 3D 만 (HUD 가 잘리지 않게)
  // 2026-09-24 사용자: "트레일러가 실제로 플레이하는 것보다 어둡다" → 1.35 → 1.6 · 가장자리 어둡게 0.55 → 0.32
  // 2026-10-08: 게임에 빛 번짐 · 색감(후처리)이 들어온 뒤로는 1.6 배면 스킬 빛 · 불빛이 하얗게 날아갔다 → 1.22
  // 마을(밤 · 모닥불 빛만)은 조금 더 밝게 — ov.bright
  const bright = MODES || TPPV ? !!document.querySelector('.skin-bright') : BRIGHT
  // 2026-12-23: 새 그래픽(v2.0)은 🌙 도 제 밝기로 보인다 — 1.22 · 1.4 배면 불빛이 하얗게 날아갔다
  g.filter = bright ? 'none' : `brightness(${ov.bright ?? 1.08}) contrast(1.03)`
  g.drawImage(cvs[0], (W - dw) / 2, (H - dh) / 2, dw, dh)
  g.filter = 'none'
  for (const c of cvs.slice(1)) {
    const s1 = Math.max(W / c.width, H / c.height)
    g.drawImage(c, (W - c.width * s1) / 2, (H - c.height * s1) / 2, c.width * s1, c.height * s1)
  }
  if (P24 && uiLayer) g.drawImage(uiLayer, 0, 0, W, H)
}

/**
 * 왼쪽 아래 후원 표 (2026-09-26 사용자: "후원 관련 기능들을 잘 보이게"): 게임의 표는 HTML 이라 캔버스를 합치는 영상에 담기지 않는다 →
 * 같은 모양 · 같은 내용(금액 → 이벤트 · 걸려 있으면 남은 초 · !참여)을 영상에 그린다. 게임과 같은 금액표(stream.ts)를 읽는다
 */
function drawDonTable() {
  const SM = M.streamMod
  if (!SM) return
  const cfg = SM.loadStreamCfg()
  const rows = SM.eventRows(cfg)
  const s = st()
  const don = s.players[0]?.don ?? []
  let rage = 0
  for (const m of s.monsters) if (m.hp > 0 && (m.rage ?? 0) > rage) rage = m.rage ?? 0
  const left = { shake: don[0] ?? 0, dark: don[1] ?? 0, invert: don[2] ?? 0, seal: don[3] ?? 0, rage }
  // 2026-10-24 게임의 표와 같게(폰 시청자 — 글씨 크게 · 금액은 고정폭 대신 고딕 · 촘촘히 · 검은 테두리)
  const K = 1.45
  const lh = 21 * K
  const pad = 10 * K
  const w = 292 * K
  const nLines = 1 + rows.length + (cfg.named ? 1 : 0)
  const h = nLines * lh + pad * 2 + 6 * K
  // 자막(왼쪽 아래 — 약 300px)을 피해 그 위에 (자막에 아래 절반이 가렸다)
  const x0 = 24
  const y0 = H - 300 - h
  g.save()
  const bg = g.createLinearGradient(0, y0, 0, y0 + h)
  bg.addColorStop(0, 'rgba(20,14,8,0.88)')
  bg.addColorStop(1, 'rgba(10,8,6,0.92)')
  g.fillStyle = bg
  g.beginPath()
  g.roundRect(x0, y0, w, h, 5)
  g.fill()
  g.strokeStyle = 'rgba(201,162,74,0.6)'
  g.lineWidth = 1.5
  g.stroke()
  g.textBaseline = 'middle'
  let y = y0 + pad + lh / 2
  g.lineJoin = 'round'
  g.strokeStyle = 'rgba(0,0,0,0.9)'
  g.lineWidth = 3.5
  const say = (t, x, yy) => {
    g.strokeText(t, x, yy)
    g.fillText(t, x, yy)
  }
  const head = (text, color) => {
    g.font = `900 ${17 * K}px "IBM Plex Sans KR", sans-serif`
    g.fillStyle = color
    g.textAlign = 'left'
    say(text, x0 + pad, y)
    y += lh
  }
  const row = (amount, name, sec) => {
    if (sec > 0) {
      g.fillStyle = `rgba(255,90,60,${0.2 + 0.14 * Math.sin(now() / 160)})`
      g.fillRect(x0 + pad * 0.5, y - lh / 2 + 1, w - pad, lh - 2)
    }
    g.font = `800 ${16 * K}px "IBM Plex Sans KR", sans-serif`
    g.fillStyle = '#ffd35a'
    g.textAlign = 'right'
    say(SM.won(amount), x0 + pad + 76 * K, y)
    g.fillStyle = '#fff4dc'
    g.textAlign = 'left'
    say(name, x0 + pad + 85 * K, y)
    if (sec > 0) {
      g.font = `800 ${14 * K}px "IBM Plex Sans KR", sans-serif`
      g.fillStyle = '#ffb0a0'
      g.textAlign = 'right'
      say(`${Math.ceil(sec / 60)}초`, x0 + w - pad, y)
    }
    y += lh
  }
  head('💰 후원 이벤트', '#f1d58a')
  for (const r of rows) row(r.amount, r.e.name, left[r.e.key] ?? 0)
  if (cfg.named) {
    y += 3 * K
    head('🙋 채팅에 !참여 — 추첨으로 괴물에 내 이름', '#8fd8ff')
  }
  g.restore()
}

/** 스크린샷 장면: 화면 가득 · 천천히 다가간다(fx · fy = 다가가는 쪽 0 ~ 1) */
function drawSlide() {
  const sl = ov.slide
  const img = SLIDES[sl.file]
  if (!img) return
  const z0 = sl.z0 ?? 1
  const k = z0 + ((sl.z1 ?? 1.06) - z0) * ease((now() - sl.at) / (sl.dur * 1000))
  g.drawImage(img, (W - W * k) * sl.fx, (H - H * k) * sl.fy, W * k, H * k)
}

/** 게임 이름 로고 그림 (public/hd/ui/logo_*.webp) — 가운데 (cx, cy) · 너비 w */
const LOGO = {}
async function loadPics() {
  const get = async (src) => { const i = new Image(); i.src = src; return i.decode().then(() => i, () => void log.push('그림 없음 ' + src)) }
  for (const k of ['b', 'd']) LOGO[k] = await get(`/bedorage-rpg/hd/ui/logo_${k}.webp`)
  LOGO.lobby = await get('/bedorage-rpg/hd/ui/lobby_b.webp')
  // 사진 5장을 찍을 때 같이 만든 것 (tools/promo.mjs) — 여덟 장면 모음 · 끝 카드 배경
  SLIDES.grid = await get('/bedorage-rpg/.frames/cells/grid.jpg')
  SLIDES.hero = await get('/bedorage-rpg/.frames/cells/hero_end.jpg')
}
function drawLogo(k, cx, cy, w) {
  const i = LOGO[k]
  if (i) g.drawImage(i, cx - w / 2, cy - (w * i.height) / i.width / 2, w, (w * i.height) / i.width)
}

function drawOverlay() {
  const t = now()
  if (ov.slide) drawSlide()
  const vg = g.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.72)
  vg.addColorStop(0, 'rgba(0,0,0,0)')
  vg.addColorStop(1, 'rgba(0,0,0,0.2)')
  g.fillStyle = vg
  g.fillRect(0, 0, W, H)
  if (ov.don) drawDonTable()

  if (ov.title) {
    const a = ease((t - ov.title.at) / 900) * (ov.title.out ? 1 - ease((t - ov.title.out) / 700) : 1)
    if (a > 0) {
      g.save()
      g.globalAlpha = a * 0.62
      g.fillStyle = '#050403'
      if (!ov.title.logo) g.fillRect(0, 0, W, H)
      g.globalAlpha = a
      if (ov.title.logo) {
        drawLogo(ov.title.logo, W / 2, H * 0.3, W * 0.74)
        g.restore()
      } else {
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      const rise = (1 - ease((t - ov.title.at) / 1200)) * 30
      g.shadowColor = 'rgba(255,150,60,0.55)'
      g.shadowBlur = 40
      g.fillStyle = '#f1d58a'
      g.font = '800 150px "Nanum Myeongjo", serif'
      drawName(g, ov.title.text, W / 2, H / 2 - 40 + rise)
      g.shadowBlur = 0
      g.fillStyle = 'rgba(241,213,138,0.85)'
      g.fillRect(W / 2 - 260, H / 2 + 62 + rise, 520, 2)
      g.font = '600 42px "IBM Plex Sans KR", sans-serif'
      g.fillStyle = '#e8dcc0'
      g.fillText(ov.title.sub, W / 2, H / 2 + 118 + rise)
      g.restore()
      }
    }
  }

  if (ov.cap) {
    const a = ease((t - ov.cap.at) / 450)
    if (a > 0) {
      g.save()
      g.globalAlpha = a
      const band = g.createLinearGradient(0, H - 300, 0, H)
      band.addColorStop(0, 'rgba(0,0,0,0)')
      band.addColorStop(0.45, 'rgba(0,0,0,0.62)')
      band.addColorStop(1, 'rgba(0,0,0,0.8)')
      g.fillStyle = band
      g.fillRect(0, H - 300, W, 300)
      const dx = (1 - a) * -60
      g.textAlign = 'left'
      g.textBaseline = 'alphabetic'
      g.fillStyle = '#c9a24a'
      g.fillRect(150 + dx, H - 190, 6, 118)
      g.shadowColor = 'rgba(0,0,0,0.9)'
      g.shadowBlur = 12
      g.fillStyle = '#f1d58a'
      g.font = '800 68px "Nanum Myeongjo", serif'
      g.fillText(ov.cap.text, 184 + dx, H - 118)
      if (ov.cap.sub) {
        g.fillStyle = '#e6e0d4'
        g.font = '500 34px "IBM Plex Sans KR", sans-serif'
        g.fillText(ov.cap.sub, 186 + dx, H - 66)
      }
      g.restore()
    }
  }

  if (ov.end) {
    const a = ease((t - ov.end.at) / 900)
    g.save()
    // solid = 검은 바탕 (2026-10-08 — 장면은 이미 검게 닫혔다. 멈춘 장면 위에 카드를 올리지 않는다)
    g.globalAlpha = ov.end.solid ? 1 : a * 0.78
    g.fillStyle = '#050403'
    g.fillRect(0, 0, W, H)
    g.globalAlpha = ov.end.solid ? Math.min(1, a * 1.4) : a
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    if (REL === 4 && SLIDES.hero) {
      g.globalAlpha = 1
      const k = 1.05 - 0.05 * ease((t - ov.end.at) / 4000)
      g.drawImage(SLIDES.hero, (W - W * k) / 2, (H - H * k) / 2, W * k, H * k)
      const band = g.createLinearGradient(0, H - 230, 0, H)
      band.addColorStop(0, 'rgba(20,10,30,0)')
      band.addColorStop(1, 'rgba(20,10,30,0.85)')
      g.fillStyle = band
      g.fillRect(0, H - 230, W, 230)
      g.font = '400 64px "Black Han Sans", sans-serif'
      g.fillStyle = '#ffffff'
      g.fillText('goormigrm.github.io/bedorage-rpg', W / 2, H - 78)
      g.restore()
      return finishOverlay(t)
    }
    g.shadowColor = 'rgba(255,150,60,0.5)'
    g.shadowBlur = 36
    g.fillStyle = '#f1d58a'
    g.font = '800 132px "Nanum Myeongjo", serif'
    drawName(g, '배도라지 알PG', W / 2, H / 2 - (P24 ? 40 : 110))
    g.shadowBlur = 0
    if (P24) {
      // 패치 플레이 영상은 이름 · 주소만 (2026-10-24 사용자: "쓸데없이 글이 너무 많다")
      g.font = '700 46px "IBM Plex Sans KR", sans-serif'
      g.fillStyle = '#ffd86a'
      g.fillText('goormigrm.github.io/bedorage-rpg', W / 2, H / 2 + 80)
      g.restore()
      return finishOverlay(t)
    }
    g.font = '600 40px "IBM Plex Sans KR", sans-serif'
    g.fillStyle = '#e8dcc0'
    g.fillText('설치 없이 브라우저에서 · 최대 4인 협동 · 무료', W / 2, H / 2 + 10)
    g.font = '700 46px "IBM Plex Sans KR", sans-serif'
    g.fillStyle = '#ffd86a'
    g.fillText('goormigrm.github.io/bedorage-rpg', W / 2, H / 2 + 100)
    g.font = '600 32px "IBM Plex Sans KR", sans-serif'
    g.fillStyle = '#b8a67e'
    g.fillText('정식 서비스 — 의견은 게시글 댓글로', W / 2, H / 2 + 175)
    g.restore()
  }

  finishOverlay(t)
}
/** 섬광 · 검게 닫기 (덧그림의 맨 위) */
function finishOverlay(t) {
  // 섬광은 시간으로 옅어진다
  const fl = ov.flash.a * Math.exp(-(t - ov.flash.at) / 170)
  if (fl > 0.01) {
    g.fillStyle = `rgba(255,244,220,${fl.toFixed(3)})`
    g.fillRect(0, 0, W, H)
  }
  const f = ov.fade
  f.a = f.from + (f.to - f.from) * ease((t - f.at) / f.dur)
  if (f.a > 0.001) {
    g.fillStyle = `rgba(0,0,0,${f.a.toFixed(3)})`
    g.fillRect(0, 0, W, H)
  }
}

// ---------- 게임 조작 ----------
let M = {}
/** 영상 동안 파티는 죽지 않는다 — 괴물 공격력을 0 으로 (한 프레임에 2틱을 도는데 체력만 채우면 그 사이에 쓰러졌다) */
function god() {
  const s = st()
  for (const p of s.players) {
    // 패치 플레이 영상은 맞으면 체력이 실제로 줄어든다(체력 구슬 잔상 · 긴장감) — 반 아래로는 안 내려간다
    p.hp = P24 ? Math.max(p.hp, Math.round(p.maxHp * 0.45)) : p.maxHp
    p.downed = false
    // 보스 공격은 ‰ 라 괴물 공격력 0 으로는 못 막는다 — 맞으면 갈고리에 끌려가거나 돌진에 밀려 카메라가 튄다(2026-09-24 "버벅거리는 장면").
    // 보스 공격 쿨다운을 늘 걸어 두면 예고 · 폭발은 그대로 보이고 사람만 안 맞는다 (무적은 황금 보호막이 떠서 안 쓴다)
    p.bossCd = 999
    // 옮길 때마다 서는 보호막(황금 빛)은 영상에서 끈다 — 빛 번짐과 겹쳐 캐릭터가 하얀 덩어리로 보였다
    p.invuln = 0
  }
  if (!P24) for (const m of s.monsters) m.pow = 0
}
/** 1편: 철면란 격정 연주를 장면 내내 — 휘두르기 2배 · 탄 무한(격정 연주의 표시) · 집중 가득 (캐논 선율 · 음표가 끊기지 않게) */
function forceCanon() {
  const p = st().players[0]
  if (!p || !M.skills) return
  p.fx[M.skills.FX_FREEAMMO] = Math.max(p.fx[M.skills.FX_FREEAMMO] ?? 0, 30)
  p.fx[M.skills.FX_RATE] = Math.max(p.fx[M.skills.FX_RATE] ?? 0, 30)
  p.rateMul = Math.max(p.rateMul ?? 1, 2)
  p.focus = 100
}
function key(code, down) {
  window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key: code.replace('Key', '').toLowerCase(), code, bubbles: true }))
}
/** 둘레 r 칸이 트인 가장 가까운 자리 — 없으면 한 칸씩 줄여 찾는다 (5칸까지) */
function openSpot(r = 5) {
  const map = window.__bd.map()
  const p = st().players[0]
  let best = null
  let bd = 1e18
  for (let ty = 6; ty < map.h - 6; ty++) {
    for (let tx = 6; tx < map.w - 6; tx++) {
      let ok = true
      for (let dy = -r; dy <= r && ok; dy++) for (let dx = -r; dx <= r && ok; dx++) if ((map.tiles[(ty + dy) * map.w + tx + dx] ?? 1) !== 0) ok = false
      if (!ok) continue
      const x = tx * T + 16
      const y = ty * T + 16
      const d = (x - p.x) ** 2 + (y - p.y) ** 2
      if (d < bd) {
        bd = d
        best = { x, y }
      }
    }
  }
  return best ?? (r > 5 ? openSpot(r - 1) : null)
}
function spawn(kinds, n, r0 = 4, r1 = 11) {
  const s = st()
  const map = window.__bd.map()
  const p = s.players[0]
  let made = 0
  for (let i = 0; made < n && i < n * 40; i++) {
    const a = Math.random() * Math.PI * 2
    const d = (r0 + Math.random() * (r1 - r0)) * T
    const x = p.x + Math.cos(a) * d
    const y = p.y + Math.sin(a) * d
    const tx = Math.floor(x / T)
    const ty = Math.floor(y / T)
    if (tx < 1 || ty < 1 || tx >= map.w - 1 || ty >= map.h - 1 || map.tiles[ty * map.w + tx] !== 0) continue
    // 패치 플레이 영상은 파티가 레벨 30 — 괴물도 레벨 22 (3 이면 한 발에 쓰러져 화면이 비었다)
    const m = M.dungeon.makeMonster(s, kinds[made % kinds.length], x, y, 1, 1.2, 60, P24 ? 22 : 3)
    m.st = 1
    m.target = 0
    s.monsters.push(m)
    made++
  }
}
/** 곁(24칸)의 산 괴물 수 — 맵이 커진 뒤(2026-12-24) 지역 전체가 늘 300마리 안팎이라, 모두 세면 더 부르지 않아 싸움이 끊겼다 */
const alive = () => {
  const p = st().players[0]
  return st().monsters.filter((m) => m.hp > 0 && Math.hypot(m.x - p.x, m.y - p.y) < 24 * T).length
}
/**
 * 막 보스에게 지금 곧 이 차례(phase)의 패턴을 쓰게 한다 (영상 길이 안에 패턴 여럿을 보이려고 — 2026-09-24).
 * 패턴 차례는 monsters.ts BOSS_PLANS.order[단계] 의 번호
 */
function bossPat(kind, phase) {
  const b = st().monsters.find((m) => m.hp > 0 && m.kind === kind)
  if (!b) return
  if (b.st !== 1) {
    b.st = 1
    b.mode = 0
    b.pat = -1
  }
  b.target = 0
  b.los = 1
  b.scd = 0
  b.phase = phase
}
/**
 * 매 장: 멀어진 AI 동료를 주인공 쪽으로 조금씩 당긴다 (2026-09-24 사용자: "영상에서 철면란 소리만 크게 들린다 — 총소리도 잘 섞이게
 * 다른 캐릭터들도 배치"). 소리는 듣는 사람(주인공)에게서 멀수록 작아져, 흩어진 봇의 총소리가 묻혔다. 4.5 칸 밖이면 틱마다 2.5px
 */
function pullBots() {
  const s = st()
  const p = s.players[0]
  for (const q of s.players) {
    if (q === p || !q.alive || q.left || q.area !== p.area) continue
    const dx = p.x - q.x
    const dy = p.y - q.y
    const d = Math.hypot(dx, dy)
    const keep = (q.cameo ? 5.5 : 4.5) * T
    if (d <= keep || d > 30 * T) continue
    const k = Math.min(2.5, d - keep) / d
    const map = window.__bd.map()
    const nx = q.x + dx * k
    const ny = q.y + dy * k
    const tx = Math.floor(nx / T)
    const ty = Math.floor(ny / T)
    if (map.tiles[ty * map.w + tx] !== 0) continue
    q.x = nx
    q.y = ny
  }
}

function gatherBots() {
  const s = st()
  const p = s.players[0]
  s.players.forEach((q, i) => {
    if (i === 0) return
    q.x = p.x + Math.cos(i * 2.1) * 70
    q.y = p.y + Math.sin(i * 2.1) * 70
  })
}
function toExit() {
  const s = st()
  const l = M.world.areaLayout(s.curArea, window.__bd.map())
  const e = l.exits[0]
  s.players[0].x = e.x
  s.players[0].y = e.y
}
function dropLoot() {
  const s = st()
  const p = s.players[0]
  const rng = M.rng.makeRng(99)
  const rar = [4, 3, 3, 2, 2, 1, 3, 4, 2, 1]
  rar.forEach((r, i) => {
    const it = M.items.rollItem(rng, 900000 + i, 12, p.weapon, 'boss', 0, r)
    it.rarity = r
    const a = (i / rar.length) * Math.PI * 2
    const d = 60 + (i % 3) * 30
    s.drops.push({ id: 800000 + i, owner: 0, x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, item: it, gold: 0, pot: 0, ttl: 99999, lock: 0 })
  })
  for (let i = 0; i < 6; i++) {
    const a = Math.random() * Math.PI * 2
    s.drops.push({ id: 800100 + i, owner: 0, x: p.x + Math.cos(a) * 120, y: p.y + Math.sin(a) * 120, item: null, gold: 40 + i * 10, pot: 0, ttl: 99999, lock: 0 })
  }
}

/**
 * 장면 넘김 (2026-10-09 사용자: "검은 화면은 생기지 않게 — 특히 맵이 넘어가거나 하는 부분에서 검게 보이거나 로딩하는 부분이 트레일러 영상에
 * 들어가지 않도록"): 예전에는 검게 닫고 → 바꾸고 → 검은 데서 열었다. 이제 **지금 장을 붙잡아 두고** 준비하는 동안(hold) 영상을 멈춘 뒤,
 * 새 장면의 첫 장부터 붙잡아 둔 장이 녹아 사라진다(0.38초 — 검은 장이 없다). 첫 장면은 녹일 앞 장이 없다
 */
function dissolve(dur = 380) {
  if (vid === 0 || !pg) return
  pg.drawImage(out, 0, 0)
  ov.xfade = { pending: true, at: 0, dur }
}
/** 녹이기: 새 장면 위에 앞 장을 옅어지게 (drawGame 다음 · 자막 앞) */
function drawXfade() {
  const x = ov.xfade
  if (!x) return
  if (x.pending) {
    x.pending = false
    x.at = now()
  }
  const a = 1 - ease((now() - x.at) / x.dur)
  if (a <= 0.001) {
    ov.xfade = null
    return
  }
  g.save()
  g.globalAlpha = a
  g.drawImage(prev, 0, 0)
  g.restore()
}
/** 붙잡고 → 바꾸고 → hold 초 뒤 녹이며 연다. 자막 · 다가가기는 열리는 순간부터 센다 */
function cut(at, fn, hold = 0.4) {
  at(0, () => {
    dissolve()
    holding = true
    fn()
  })
  at(hold, () => {
    holding = false
    if (ov.cap) ov.cap.at = now()
    ov.zoom.at = now()
  })
}
/** 장면 묶음의 끝: 검게 닫지 않는다 — 다음 묶음이 녹이며 열린다 (편의 마지막 멈춤은 scenes 가 붙인다) */
function endHere(tl, lead = 0) {
  tl.at(lead, () => {})
}

/** 파티 넷을 한 지역으로 옮긴다 (보스 방 — 걸어가지 않고) */
function warpParty(area) {
  const s = st()
  for (let i = 0; i < s.players.length; i++) M.sim.warpPlayer(s, S().mapOf, i, area)
}

/**
 * 보스 결투장에 파티를 세우고 보스를 깨운다: 보스에게서 dist 떨어진 결투장 안쪽 (입구 쪽).
 * 부하 · 떼는 치운다 (보스만 보이게). **즉사기는 영상에 넣지 않는다** — 스포일러 (2026-09-24 사용자)
 */
function faceBoss(kind, dist) {
  const s = st()
  const a = window.__bd.map().arena
  const b = s.monsters.find((m) => m.kind === kind && m.hp > 0)
  if (!b || !a) return
  for (const m of s.monsters) if (m !== b) m.hp = 0
  // 치지직 장면의 후원 효과(봉인) · 응원 아군(아군 보스 — 지역을 따라온다)은 보스 장면에 넣지 않는다
  for (const q of s.players) if (q.don) q.don.fill(0)
  s.allies = undefined
  // 카메라 쪽(화면 아래 — 남동)에 선다: 거대한 보스가 파티 뒤(화면 위)로 온몸이 보이고, 보스 몸에 파티가 가려지지 않는다 (2026-09-24 — 보스 4배)
  const p = s.players[0]
  p.x = b.x + Math.SQRT1_2 * dist
  p.y = b.y + Math.SQRT1_2 * dist
  gatherBots()
  b.st = 1
  b.target = 0
  b.los = 1
  b.scd = 40
  b.kcd = 1e9
  // 보스는 먼저 맞기 전에는 움직이지 않는다(2026-09-24) — 영상은 곧장 싸움이 되게 맞은 것으로
  b.hitTick = s.tick
}

/** 정예 무리: 금빛 이름표 · 특수 능력 (빠름 · 폭발 · 분열 · 흡혈 · 단단함) */
function elites() {
  const s = st()
  const map = window.__bd.map()
  const p = s.players[0]
  const bits = [2 | 8, 4 | 32, 16 | 2, 8 | 4]
  for (let k = 0; k < bits.length; k++) {
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2
      const d = (6 + Math.random() * 3) * T
      const x = p.x + Math.cos(a) * d
      const y = p.y + Math.sin(a) * d
      const tx = Math.floor(x / T)
      const ty = Math.floor(y / T)
      if (tx < 1 || ty < 1 || tx >= map.w - 1 || ty >= map.h - 1 || map.tiles[ty * map.w + tx] !== 0) continue
      const m = M.dungeon.makeMonster(s, [0, 2, 1, 0][k], x, y, 50 + k, 4, 60, 3)
      m.elite = 1 | bits[k]
      m.st = 1
      m.target = 0
      s.monsters.push(m)
      break
    }
  }
}

/**
 * 마지막: 크루 12명이 함께 (2026-09-24 사용자: "마지막에 멈춰 서 있는 건 의미도 재미도 없다 — 12 캐릭터 모두 등장해서 보스를 공격").
 * 판에 없는 여덟을 영상용 손님(addCameo — 정원 밖 · sim 안의 봇)으로 더하고, 군주 하나를 새로 세워 둘러싼다.
 * 군주는 "부른 보스"(sum)로 — 쓰러져도 엔딩 · 퀘스트로 치지 않는다. 쓰러지면 전리품이 쏟아진다
 */
function finale() {
  const s = st()
  const map = window.__bd.map()
  const a = map.arena
  for (const m of s.monsters) m.hp = 0
  const cx = a ? a.x : s.players[0].x
  const cy = a ? a.y : s.players[0].y
  const have = new Set(s.players.map((q) => q.char))
  for (const id of M.chars.PLAYABLE) if (!have.has(id)) M.sim.addCameo(s, id, 0, cx, cy)
  const lord = M.dungeon.makeMonster(s, 15, cx, cy, 777, 3, 60, 30)
  lord.st = 1
  lord.target = 0
  lord.los = 1
  lord.scd = 30
  lord.kcd = 1e9
  lord.sum = 99
  lord.sumBy = -1
  s.monsters.push(lord)
  // 둘레에 고르게 (결투장 안)
  const n = s.players.length
  s.players.forEach((q, i) => {
    const ang = (i / n) * Math.PI * 2 + 0.4
    const r = (4.2 + (i % 2) * 1.3) * T
    q.x = cx + Math.cos(ang) * r
    q.y = cy + Math.sin(ang) * r
    q.alive = true
    q.downed = false
    q.hp = q.maxHp
  })
}

/** 보스 즉사기를 지금 쓰게 한다 (대사 · 화면 경고 — 봇은 피한다) */
function bossUlt(kind) {
  const b = st().monsters.find((m) => m.kind === kind && m.hp > 0)
  if (!b) return
  b.kcd = 0
  b.scd = 0
  b.st = 1
  b.mode = 0
  b.pat = -1
  b.target = 0
  b.los = 1
  b.hitTick = st().tick
}

/**
 * 보스 목소리 영상 (2026-09-24 사용자: "TTS 는 트레일러에 담지 말고 별도의 동영상으로 4개의 보스에 대해서 모두"):
 * 보스 방 넷을 차례로 — 들어서서 보스를 깨우고 곧장 즉사기(대사 말풍선 · 붉은 경고 · 대사 목소리) → 파티가 피한다 → 다음 보스.
 * 목소리는 renderAudio 가 즉사기 순간(bossUlt 단서)에 WAV 로 섞는다
 */
function ultScenes() {
  const A = []
  let t = 0
  const at = (dt, fn) => {
    t += dt
    A.push({ t, fn })
  }
  const BOSSES = BRIGHT
    ? [
        [9, 3, '1막 술래 버섯왕', '술래 시간 — 멀리 달아나라'],
        [18, 8, '2막 여왕벌', '꿀단지 폭탄 — 여왕벌 곁으로'],
        [27, 12, '3막 진행요원 반장', '탈락 판정 — 등 뒤로'],
        [34, 15, '최종 보스 — 파티 드래곤', '마지막 게임 — 빛나는 원 안으로'],
      ]
    : [
        [9, 3, '1막 도살자', '도살의 시간 — 멀리 달아나라'],
        [18, 8, '2막 거미 여왕', '죽음의 거미줄 — 여왕 곁으로'],
        [27, 12, '3막 관리인', '처형 — 등 뒤로'],
        [34, 15, '최종 보스 — 심연의 군주', '심연의 심판 — 빛나는 원 안으로'],
      ]
  at(0, () => {
    holding = true
    S().autopilot = true
    cue('boss')
  })
  BOSSES.forEach(([area, kind, name, sub], i) => {
    at(i === 0 ? 0.2 : 0, () => {
      if (i > 0) fadeTo(1, 380)
    })
    at(i === 0 ? 0 : 0.42, () => {
      holding = true
      ov.cap = null
      for (const m of st().monsters) m.hp = 0
      warpParty(area)
      window.__bd.zoom(GIANT_ZOOM)
    })
    at(1.2, () => faceBoss(kind, 190))
    at(0.35, () => {
      holding = false
      fadeTo(0, 520)
      if (i === 0) ov.title = { text: '막 보스 즉사기', sub: '보스가 대사를 외치면 — 경고를 보고 피하라', at: now() }
      caption(name, sub)
      zoomTo(1.0, 1.06, 6500)
      if (kind === 15) {
        cue('rage')
        const lord = st().monsters.find((m) => m.kind === 15 && m.hp > 0)
        if (lord) lord.hp = Math.round(lord.maxHp * 0.6)
      }
    })
    if (i === 0) A.push({ t: t + 2.2, fn: () => (ov.title.out = now()) })
    at(i === 0 ? 2.6 : 0.8, () => bossUlt(kind))
    // 즉사기 예고 4초(군주 5초 — 2026-09-24) 가 끝나 터지는 것까지
    at(kind === 15 ? 5.8 : 4.9, () => {})
  })
  at(0.6, () => fadeTo(1, 1200))
  at(1.4, null)
  return A.sort((a, b) => a.t - b.t)
}

// ---------- 장면 (게임 시각 초 — 준비 중(hold)에는 게임은 흐르고 영상은 멈춘다) ----------
// 2026-10-08 사용자: "트레일러를 40초 분량으로 여러 개로 나눠서" · "보스를 죽이고 잠깐 멈췄다가 움직이는 게 어색 — 멈추면서 페이드아웃으로 끝" ·
// "약 25% 지점이 지루하다 — 불필요한 부분은 생략" · "'접두' 같은 흔히 쓰지 않는 말은 쓰지 말 것" → 편마다 한 주제 · 끝은 모두 페이드아웃 → 검은 끝 카드.
//   1편 세계와 전투 — (2026-10-09 새로) 첫 장면부터 떼 한가운데 철면란 격정 연주(캐논) + 제목 · 궁극기 · 파티 스킬 · 정예 · 전리품
//   ⚠ 2026-10-09 사용자: "1 · 2 · 3편에는 엔딩 화면 넣지 마 — 자연스럽게 연결되도록" → 1 · 2 · 3편은 그 장면에서 끝(endHere) · 끝 카드는 4편만
//   ⚠ 2026-10-09 사용자: "검은 화면은 생기지 않게 — 맵이 넘어가거나 로딩하는 부분이 영상에 들어가지 않게" · "모든 내용을 넣을 필요는 없고 분량을 줄여" →
//     장면 넘김은 앞 장이 녹아 사라지는 것(dissolve — 검은 장 없음) · 준비(셰이더 · 괴물 모델 · 지역 페이드)가 끝날 때까지 담지 않는다 · 편마다 15 ~ 21초
//   2편 막 보스 — 보스 셋(1막 · 2막 · 파티 드래곤) · 경직 · 최종 보스를 쓰러뜨리는 순간까지
//   3편 방송 연동 — 채팅 말풍선 · !참여 · 후원 이벤트 · 큰 후원 예고 · !응원
//   4편 한 바퀴 뒤에도 — 저주받은 상자 → 끝 카드 (2026-10-09 사용자: "도전의 문, 도전 놀이는 빼")
//   ⚠ 2026-10-09 사용자: "캐논 변주곡, 야차라는 말은 트레일러에서 빼" — 자막 · 게임 속 스킬 외침(녹화 중 showShout 거름)
function timeline() {
  const tl = { t: 0, A: [] }
  tl.at = (dt, fn) => {
    tl.t += dt
    tl.A.push({ t: tl.t, fn })
  }
  tl.every = (from, to, step, fn) => {
    for (let x = from; x < to; x += step) tl.A.push({ t: x, fn })
  }
  tl.push = (t, fn) => tl.A.push({ t, fn })
  tl.done = () => tl.A.sort((a, b) => a.t - b.t)
  return tl
}

/** 끝: 지금 장면에서 멈추듯 검게 닫고 → 검은 바탕 끝 카드 → 다시 검게 (2026-10-08 — 멈췄다 다시 움직이지 않게) — 4편만 */
function endCard(tl, lead = 0, fadeMs = 900) {
  tl.at(lead, () => fadeTo(1, fadeMs))
  tl.at(fadeMs / 1000 + 0.15, () => {
    ov.cap = null
    ov.title = null
    ov.don = false
    ov.end = { at: now(), solid: true }
    fadeTo(0, 500)
  })
  tl.at(2.9, () => fadeTo(1, 900))
  tl.at(1.05, null)
}

/** 정예 무리 (새 특수 능력 — 서리 · 화염 · 보호막 · 순간이동에 빠름 · 단단함 · 폭발 · 흡혈을 하나씩 섞어) */
function elites2() {
  const s = st()
  const map = window.__bd.map()
  const p = s.players[0]
  const bits = [128 | 2, 256 | 4, 512 | 8, 1024 | 32, 128 | 16]
  for (let k = 0; k < bits.length; k++) {
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2
      const d = (5 + Math.random() * 3) * T
      const x = p.x + Math.cos(a) * d
      const y = p.y + Math.sin(a) * d
      const tx = Math.floor(x / T)
      const ty = Math.floor(y / T)
      if (tx < 1 || ty < 1 || tx >= map.w - 1 || ty >= map.h - 1 || map.tiles[ty * map.w + tx] !== 0) continue
      const m = M.dungeon.makeMonster(s, [0, 2, 1, 0, 1][k], x, y, 60 + k, 4, 60, 3)
      m.elite = 1 | bits[k]
      m.st = 1
      m.target = 0
      s.monsters.push(m)
      break
    }
  }
}

/** 파티를 지역 area 의 (tx, ty) 칸 둘레로 (마을 구경 · 시련의 문 앞) */
function warpAt(area, tx, ty) {
  warpParty(area)
  const s = st()
  s.players[0].x = tx * T + 16
  s.players[0].y = ty * T + 16
  gatherBots()
}

/**
 * 두 편 (2026-10-09 사용자: "20초 미만으로 하나가 작아졌으면 4개가 아니라 최종 결과물을 2개로 해서 40초 이하 정도씩"):
 *   2026-10-17 사용자: "영상 앞부분에 캐릭터 선택 및 마을 장면도 추가 — 2개의 영상 길이를 적절히 분배" →
 *   1편 = 고르는 화면 + 마을 + 세계와 전투 + 1 · 2막 보스 (약 36초) · 2편 = 3막 · 최종 보스 + 방송 연동 + 저주받은 상자 → 끝 카드 (약 38초 — 2026-10-17 사용자: "3막 보스도 다시").
 * 한 타임라인에 이어 붙인다 — 장면 사이는 녹이기(dissolve)라 한 편 안에서도 검은 장이 없다
 */
function scenes(part) {
  const tl = timeline()
  if (part === 3) {
    if (SELECT) partTown(tl)
    partWorld(tl)
    partBoss(tl)
    partStream(tl)
    partEndgame(tl)
  } else if (part === 2) {
    partBoss(tl, true)
    partStream(tl)
    partEndgame(tl)
  } else {
    if (SELECT) partTown(tl)
    partWorld(tl)
    partBoss(tl)
    tl.at(0, null)
  }
  return tl.done()
}

/** 패치 영상의 장면 (NOTES) — 스크린샷 다섯 → 들판(바닥 점 · 괴물 떼 · 남은 괴물 몰려옴) → 후원. 끝 카드 · 보스 장면 없이 */
function notesScenes() {
  const tl = timeline()
  const { at, every } = tl
  const slide = (file, cap, sub, sec, fx, fy) => {
    at(0, () => {
      dissolve(500)
      ov.slide = { file, at: now(), dur: sec, fx, fy }
      caption(cap, sub)
    })
    at(sec, () => {})
  }
  at(0, () => {
    S().autopilot = false
    cue('calm', { town: true })
  })
  slide('01_lobby', '작은 글씨는 키우고 · 글은 짧게', '캐릭터 카드 · 창마다 — 칸 밖으로 넘치는 글 없이', 4.6, 0.15, 0.95)
  slide('03_bag_expand', '가방 창 크게 · 열 때마다 정렬', '상인에게 가지 않아도 ＋6칸 · 끄는 아이템이 들어갈 장비 칸에 테두리', 4.4, 0.85, 0.3)
  slide('11_skill_window', '스킬 창 — 큰 ＋ 단추 · 한 줄 설명', '전투 중에도 바로 찍는다', 4.2, 0.5, 0.3)
  slide('04_shop_sell', '상점은 팔기부터 · 큰 전부 팔기', '잡템만 팔기 · 자동 줍기는 처음부터 희귀 이상만', 4.4, 0.1, 0.4)
  slide('05_elder_all', '촌장 한 번에 — 할 일 · 보상 모두 받기', '깬 막으로는 돌아가지 않는다 — 다음 막으로만', 4.4, 0.5, 0.35)
  slide('06_captain_mercs', '용병은 빈 자리마다 — 4인 방이면 셋', '캐릭터 이름 · 내 레벨 · 장비 수준 · 한 명 더 데려올수록 비싸게', 4.4, 0.5, 0.4)
  // ---- 들판: 바닥 점 → 괴물 떼 → 남은 괴물 몰려옴
  at(0, () => {
    dissolve()
    holding = true
    ov.slide = null
    ov.cap = null
    // 1막 퀘스트를 맡아 둔다 — 바닥 점이 다음 지역을 가리키게
    for (const q of st().players) M.world.QUESTS.forEach((d, i) => d.act === 0 && !(q.quests[i] > 0) && (q.quests[i] = 1))
    warpParty(1)
  })
  at(1.6, () => gatherBots())
  at(0.4, () => {
    holding = false
    cue('calm', { act: 0 })
    S().renderer.setDebugZoom(0.9)
    caption('바닥의 금빛 점 — 다음 지역 가는 길', '들어서기만 해도 웨이포인트가 열린다')
  })
  at(4.6, () => {
    S().autopilot = true
    S().renderer.setDebugZoom(0.74)
    spawn([0, 1, 2, 0], 45, 5, 12)
    cue('hot', { act: 0 })
    caption('괴물이 몰려도 매끄럽게', '🌙 · ☀ 모두 가볍게 · 총소리를 듣고 멀리서도 · 탱커에게 맞으면 탱커를 노린다')
  })
  const f0 = tl.t
  every(f0 + 1, f0 + 5, 1, () => alive() < 40 && spawn([0, 1, 2, 0], 14, 6, 12))
  at(5.4, () => {
    // 남은 괴물을 4분의 1 아래로 — 가까운 것부터 치우고 멀리 잠든 무리만 남긴다 → 모두 깨어 몰려온다 (sim rushLeft)
    const s = st()
    const p = s.players[0]
    const d = (m) => Math.hypot(m.x - p.x, m.y - p.y)
    const left = s.monsters.filter((m) => m.hp > 0 && m.sum === undefined).sort((a, b) => d(b) - d(a))
    left.slice(Math.floor(s.monstersTotal * 0.2)).forEach((m) => (m.hp = 0))
    S().renderer.setDebugZoom(1.1)
    caption('남은 괴물이 4분의 1 아래면 — 모두 몰려온다', '남은 괴물을 찾아다니지 않아도 된다')
  })
  at(6.4, () => {})
  // ---- 후원: 천 원마다 · 큰 말풍선
  at(0, () => {
    dissolve()
    holding = true
    ov.cap = null
    for (const m of st().monsters) m.hp = 0
    const spot = openSpot()
    if (spot) {
      st().players[0].x = spot.x
      st().players[0].y = spot.y
    }
    gatherBots()
    S().renderer.setDebugZoom(0.8)
  })
  at(0.6, () => {
    holding = false
    ov.don = true
    cue('hot', { act: 0 })
    caption('천 원마다 다른 후원', '2천 화면 흔들림 · 4천 거꾸로 걷기 · 6천 총잡이 무리 · 9천 괴물 대행진')
    for (let i = 0; i < 4; i++) M.stream.fakeChat(false)
    M.stream.fakeDonation(6000)
  })
  const d0 = tl.t
  every(d0 + 0.3, d0 + 10, 0.45, () => M.stream.fakeChat(false))
  at(3.0, () => M.stream.fakeDonation(9000))
  at(1.0, () => caption('시청자 말풍선은 크게', '괴물 머리 위에 — 시청자 이름과 함께'))
  at(5.6, () => {})
  // 막 보스 장면(등장 · 경직 · 즉사기)은 넣지 않는다 (2026-10-22 사용자: "영상으로 먼저 봐 버리면 게임의 흥미가 떨어진다")
  at(0, null)
  return tl.done()
}

/**
 * 무기 모아 보기 (2026-10-24 사용자: "캐릭터들의 다양한 무기가 늘어난 것도 — 게임 내 플레이 화면은 아니더라도 따로 편집해서 보여 줘"):
 * 게임 화면 대신 따로 그린 3D 장면 — 일곱 캐릭터가 두 줄로 서서 기본 무기 → 변형 무기로 바꿔 든다(철면란은 고기도 소 → 닭 → 오리).
 * 게임과 같은 three 사본(.vite/deps)으로 그려야 캐릭터 모델(character3d)을 그대로 쓴다. 이름표는 무기 이름 한 줄뿐
 */
const SHOWCASE = [
  ['chim', 'rifle', 'crossbow'], ['dangun', 'smg', 'flamer'], ['magic', 'shotgun', 'doublebarrel'], ['oknyang', 'sniper', 'railgun'],
  ['cheolmyeon', 'violin', 'cello'], ['juwoojae', 'rapier', 'katana'], ['seungwoo', 'pan', 'wok'],
]
// ---- 같은 판 · 네 화면 (tools/splitcap.mjs 가 찍은 .frames/split — 칸마다 사진 · 진짜 시각 · 방장 화면의 판 이벤트)
const SPLIT_DUR = 7.5
/** 트레일러 2편(같이 하기)은 4분할을 길게 (찍은 14초에서 앞 2.5초를 버린 만큼 안) */
const SPLIT_DUR_REL = 11
/** 찍은 것 중 앞 몇 초는 버린다 (싸움이 무르익기 전 · 모두가 방장 곁으로 모이는 중) */
const SPLIT_SKIP = 2.5
let splitMeta = null
const splitImgs = [null, null, null, null]
const splitIdx = [-1, -1, -1, -1]
const SPLIT_LABEL = { bright: '☀ 철면수심', dark: '🌙 공포', quarter: '쿼터뷰', fps: '3인칭' }
async function splitSetup() {
  try {
    const r = await fetch(`${location.origin}/bedorage-rpg/.frames/split/meta.json`, { cache: 'no-store' })
    splitMeta = r.ok ? await r.json() : null
  } catch {
    splitMeta = null
  }
}
function splitStart(dur) {
  const c0 = splitMeta.start + SPLIT_SKIP
  ov.split = { at: now(), c0 }
  // 소리: 방장 화면에서 그 시각에 난 판 이벤트를 영상 시각으로 옮겨 싣는다 (게임 자체의 소리 단서는 이 동안 받지 않는다)
  const v0 = vidSec()
  for (const e of splitMeta.ev) if (e.t >= c0 && e.t < c0 + dur) sfxCues.push({ t: v0 + (e.t - c0), ev: e.ev, st: e.st, lp: e.lp })
}
/** 지금 장에 쓸 칸마다의 사진을 읽어 둔다 (진짜 시각으로 그 칸의 가장 가까운 앞 장) */
async function splitPrep() {
  const ct = ov.split.c0 + (now() - ov.split.at) / 1000
  await Promise.all(
    splitMeta.frames.map(async (fr, i) => {
      let lo = 0
      let hi = fr.length - 1
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (fr[mid].t <= ct) lo = mid
        else hi = mid - 1
      }
      if (splitIdx[i] === lo && splitImgs[i]) return
      const img = new Image()
      img.src = `${location.origin}/bedorage-rpg/.frames/split/q${i}/${String(fr[lo].n).padStart(5, '0')}.jpg`
      await img.decode().catch(() => {})
      splitImgs[i] = img
      splitIdx[i] = lo
    }),
  )
}
function drawSplit() {
  const w = W / 2
  const h = H / 2
  g.fillStyle = '#000'
  g.fillRect(0, 0, W, H)
  splitMeta.seats.forEach((seat, i) => {
    const img = splitImgs[i]
    const x = (i % 2) * w
    const y = Math.floor(i / 2) * h
    if (img) {
      // 🌙 는 영상의 다른 장면처럼 조금 밝게 (drawGame 과 같은 값)
      g.filter = seat.skin === 'dark' ? 'brightness(1.08) contrast(1.03)' : 'none'
      g.drawImage(img, x, y, w, h)
      g.filter = 'none'
    }
    // 칸 이름표: 분위기 · 시점 · 캐릭터 이름 (왼쪽 위 파티 칸을 가리지 않게 가운데 위)
    const label = `${SPLIT_LABEL[seat.skin]} · ${SPLIT_LABEL[seat.view]}`
    g.font = `800 ${Math.round(H * 0.026)}px "Black Han Sans", "IBM Plex Sans KR", sans-serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const tw = g.measureText(label).width + H * 0.03
    const th = H * 0.042
    const cx = x + w / 2
    const cy = y + H * 0.034
    g.fillStyle = 'rgba(10,8,6,0.72)'
    g.beginPath()
    g.roundRect(cx - tw / 2, cy - th / 2, tw, th, th / 2)
    g.fill()
    g.strokeStyle = seat.skin === 'bright' ? 'rgba(255,214,120,0.9)' : 'rgba(150,180,255,0.9)'
    g.lineWidth = 2
    g.stroke()
    g.fillStyle = '#fff4dc'
    g.fillText(label, cx, cy + 1)
  })
  // 칸 사이 선
  g.fillStyle = 'rgba(255,240,210,0.85)'
  g.fillRect(w - 2, 0, 4, H)
  g.fillRect(0, h - 2, W, 4)
}

const SC_DUR = 6.4
let sc = null
async function showcaseSetup() {
  const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/\.vite[^/]*\/deps\/three\.js/.test(n))
  const THREE = await import(url ?? 'three')
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true })
  r.setSize(W, H, false)
  r.setClearColor(0x000000, 0)
  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight(0xffffff, 0xc8b8d8, 1.7))
  const sun = new THREE.DirectionalLight(0xffffff, 2.3)
  sun.position.set(2, 6, 6)
  scene.add(sun)
  const cam = new THREE.PerspectiveCamera(26, W / H, 0.1, 100)
  // 뒷줄 넷 · 앞줄 셋을 엇갈리게
  const rigs = SHOWCASE.map(([id], i) => {
    const rig = M.c3d.buildCharacter(M.chars.CHARACTERS[id])
    const back = i < 4
    rig.root.position.set(back ? (i - 1.5) * 2.3 : (i - 5) * 2.3, 0, back ? -1.7 : 1.2)
    scene.add(rig.root)
    return rig
  })
  sc = { THREE, r, scene, cam, rigs, canvas, at: 0, phase: -1, swapAt: 0, v: new THREE.Vector3() }
}
function showcaseStart() {
  sc.at = now()
  sc.phase = -1
  ov.showcase = true
}
function drawShowcase() {
  const t = (now() - sc.at) / 1000
  const phase = t < 2.1 ? 0 : t < 4.2 ? 1 : 2
  if (phase !== sc.phase) {
    sc.phase = phase
    sc.swapAt = now()
    SHOWCASE.forEach(([id, a, b], i) => sc.rigs[i].setWeapon(M.weapons.WEAPONS[phase === 0 ? a : b], id === 'cheolmyeon' ? phase : 0))
  }
  // 카메라는 천천히 다가가며 옆으로 · 캐릭터는 총이 보이게 비스듬히 서서 살짝씩 돈다
  const k = ease(Math.min(1, t / SC_DUR))
  sc.cam.position.set(-0.8 + 1.6 * k, 4.2, 11.2 - 1.4 * k)
  sc.cam.lookAt(0, 0.5, -0.2)
  sc.rigs.forEach((rig, i) => (rig.root.rotation.y = 0.85 + Math.sin(t * 1.4 + i * 0.9) * 0.3))
  sc.r.render(sc.scene, sc.cam)
  const bg = g.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#ffe6f2')
  bg.addColorStop(1, '#d9e9ff')
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)
  if (LOGO.lobby) {
    g.filter = 'blur(14px) brightness(1.05)'
    g.drawImage(LOGO.lobby, -40, -40, W + 80, H + 80)
    g.filter = 'none'
  }
  const at = (rig, y) => {
    sc.v.set(rig.root.position.x, y, rig.root.position.z).project(sc.cam)
    return { x: ((sc.v.x + 1) / 2) * W, y: ((1 - sc.v.y) / 2) * H }
  }
  g.fillStyle = 'rgba(90,60,120,0.16)'
  for (const rig of sc.rigs) {
    const p = at(rig, 0)
    g.beginPath()
    g.ellipse(p.x, p.y, 78, 20, 0, 0, Math.PI * 2)
    g.fill()
  }
  g.drawImage(sc.canvas, 0, 0)
  // 바꿔 들 때 반짝
  const fa = 1 - (now() - sc.swapAt) / 320
  if (sc.phase > 0 && fa > 0)
    for (const rig of sc.rigs) {
      const p = at(rig, rig.height * 0.45)
      const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, 150)
      gl.addColorStop(0, `rgba(255,255,240,${(0.85 * fa).toFixed(3)})`)
      gl.addColorStop(1, 'rgba(255,255,240,0)')
      g.fillStyle = gl
      g.fillRect(p.x - 150, p.y - 150, 300, 300)
    }
  // 무기 이름 (뒷줄은 머리 위 · 앞줄은 발 아래)
  g.save()
  g.font = '700 34px "IBM Plex Sans KR", sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineJoin = 'round'
  SHOWCASE.forEach(([id, a, b], i) => {
    const rig = sc.rigs[i]
    const w = phase === 0 ? a : b
    const name = id === 'cheolmyeon' ? `${M.items.MEATS[phase]} ${w === 'cello' ? '첼로' : '바이올린'}` : M.weapons.WEAPONS[w].name
    const p = i < 4 ? at(rig, rig.height + 0.32) : at(rig, 0)
    const y = i < 4 ? p.y : p.y + 48
    g.lineWidth = 8
    g.strokeStyle = 'rgba(60,30,80,0.85)'
    g.strokeText(name, p.x, y)
    g.fillStyle = phase === 0 ? '#ffffff' : '#ffe27a'
    g.fillText(name, p.x, y)
  })
  g.restore()
}

/** 후원 전투 장면의 후원자 이름 (게임의 시험 이름과 같은 결) */
const DON_NICKS = ['배도라지팬', '침착한시청자', '철면수심짱', '지나가던계란', '구울사냥꾼', '고기바이올린']
/** 패치 플레이 영상의 장소 — 장면마다 다른 맵(☀ 놀이터 · 2막 · 3막 · 4막 들판) */
const P24_AREAS = [1, 11, 22, 29]
/** 그 지역 무리에 나오는 괴물 (sim areaKinds 와 같게 — 보스 · 도망치는 것 빼고) */
function kindsOf(area) {
  const def = M.world.areaDef(area)
  const set = new Set()
  for (const p of def.packs ?? M.world.ACTS[def.act]?.packs ?? []) for (const g of p.groups) set.add(g[0])
  return [...set].filter((k) => !M.monsters.MONSTER_LIST[k].boss && M.monsters.MONSTER_LIST[k].attack !== 'flee')
}

/**
 * 10월 23일 이후 패치 플레이 영상 (2026-10-24 사용자 세 번째: "덕코프 영상에 비해 긴장감도, 타격감도, 영상미도 떨어진다 · 침착란은 공속이 느려
 * 끊겨 보인다 · 30fps 이하로 이어 붙인 느낌 — 최대 프레임으로"): 60fps · SMG 주펄란 · 글은 제목 · 끝 카드뿐 · 장면마다 다른 맵.
 * 쿼터뷰 난전(제목) → 3인칭 → 정조준(1인칭 · 머리) → 화염방사기로 바꿔 3인칭 → 쿼터뷰 큰 무리 · 궁극기 → 끝 카드.
 * 괴물에게 실제로 맞는다(체력 반 아래로는 안 내려감 — god) · 맞힐 때 화면 반동은 남긴다. 혼자 · ☀ · 보스 장면 없음(스포일러)
 */
function patch24Scenes() {
  const tl = timeline()
  const { at, every } = tl
  const inp = () => S().input
  const both = (...fs) => () => fs.forEach((f) => f())
  let base = 0
  let mv = null
  // 트인 자리로 옮겨 가장 멀리 트인 쪽을 본다 · 곁의 원래 떼는 뺀다(부른 괴물만 상대한다 — 조준점이 묻히지 않게)
  // 3인칭이 이어지는 장면은 넓은 자리(r)로 — 생울타리에 붙으면 카메라가 당겨져 내 캐릭터가 안 보였다
  const place = (r) => {
    const s = st()
    const p = s.players[0]
    const spot = openSpot(r)
    if (spot) {
      p.x = spot.x
      p.y = spot.y
    }
    s.monsters = s.monsters.filter((m) => m.hp > 0 && Math.hypot(m.x - p.x, m.y - p.y) > 24 * T)
    base = openDir()
    inp().yaw = base
    gatherBots()
  }
  // 장면 넘김: 지금 장을 붙잡고(hold) 다른 지역으로 — 준비가 끝나면 녹이며 연다
  // skin: 'bright' · 'dark' — MODES 면 장면을 옮기며 모드를 바꾼다. 맵마다 무작위(2026-12-24) 대신 장면이 고른 모드 · 하던 시점으로
  const goto = (area, skin) => {
    dissolve(260)
    holding = true
    perFrame = null
    mv?.stop()
    inp().mouseDown.clear()
    ov.showcase = false
    ov.split = null
    const now = document.querySelector('.skin-bright') ? 'bright' : 'dark'
    const want = (MODES || TPPV) && skin ? skin : now
    S().moodOf = () => ({ skin: want, fps: inp().fps })
    if (st().players[0].area !== area) warpParty(area)
    else if (want !== now) S().startSkinJob(want, false)
    if (REL === 4 && music.length) cue('hot', { style: skin, act: Math.min(3, Math.floor(area / 9.5)) })
    // 장면이 바뀌면 HTML UI 겹을 새로 찍는다 (로딩 덮개 · 바뀐 모드 색)
    uiDirty = true
    uiAge = 99
  }
  const ahead = () => {
    const p = st().players[0]
    const fx = Math.cos(inp().yaw)
    const fy = Math.sin(inp().yaw)
    return st().monsters.filter((m) => m.hp > 0 && (m.x - p.x) * fx + (m.y - p.y) * fy > 0 && Math.hypot(m.x - p.x, m.y - p.y) < 12 * T).length
  }
  const K = (a) => kindsOf(a)
  // ==== 시점 · 모드 영상 (TPPV — 2026-10-25 사용자: "하늘이 추가된 모습으로 3인칭 플레이 영상 · 보스 장면 뒤에 달" → 같은 날 "모드 바꾸기 · 시점 바꾸기가
  // 모두 잘 보이게 번갈아 — 쿼터뷰에서 시작해 게임 중에 자연스럽게 3인칭으로, 반대로도 · 4가지(☀ · 🌙 × 쿼터뷰 · 3인칭)를 섞어서 · 철면란 대신 원거리 딜러 ·
  // 초반 10초 소리가 겹쳐 정신없다"). 시점은 게임의 B(session.toggleView — 카메라가 0.6초 이어진다) · 모드는 G(session.switchSkin)와 같은 길.
  // 보스는 깨우지 않는다(등장 장면 · 경직 · 즉사기는 어떤 영상에도 넣지 않는다 — 2026-10-22 사용자)
  if (TPPV) {
    // 3인칭 시선(input.yaw)에서 달 쪽 = π - MOON_AZ (sky.ts — 세계 방향 (-cos az, sin az) 의 각)
    const moonYaw = Math.PI - M.sky.MOON_AZ
    const don = (amount, text) => M.stream.donation({ nick: DON_NICKS[amount % DON_NICKS.length], amount, text })
    // 3인칭으로 바꿀 때 볼 쪽: 지금 조준에서 덜 돌면서 앞(10칸)이 트이고 뒤(5칸 — 카메라 자리 · 양옆 2칸까지)에 벽이 적은 쪽
    // (벽에 등을 대면 화면이 벽으로 덮였다 · ☀ 나무 · 생울타리는 칸보다 크게 그려져 곁에 있어도 카메라를 덮었다)
    const tppYaw = () => {
      const p = st().players[0]
      const a0 = inp().yaw
      let best = a0
      let bs = -Infinity
      for (let k = 0; k < 24; k++) {
        const a = a0 + (k / 24) * Math.PI * 2
        const sx = -Math.sin(a) * T
        const sy = Math.cos(a) * T
        // 카메라 자리(뒤 5칸)의 양옆 2칸까지 트인 줄마다 3점 · 앞이 트였으면 10점 · 덜 돌수록
        const back = [0, 1, -1, 2, -2].filter((o) => clearRay(p.x + sx * o, p.y + sy * o, a + Math.PI, 5 * T)).length
        const sc = back * 3 + (clearRay(p.x, p.y, a, 10 * T) ? 10 : 0) - Math.abs(angD(a, a0))
        if (sc > bs) {
          bs = sc
          best = a
        }
      }
      return best
    }
    // 시점 바꾸기 (게임의 B 와 같은 길 — 알림 · 오른쪽 스위치 글도 바뀐다)
    const flip = () => {
      S().setView(!inp().fps)
      if (inp().fps) inp().yaw = tppYaw()
      uiDirty = true
      uiAge = 99
    }
    // 쿼터뷰 싸움: 게임 자동 플레이 + 조준점이 내 조준을 따라간다
    const quarter = (area, n, zoom) => {
      S().renderer.setDebugZoom(zoom)
      spawn(K(area), n, 5, 11)
      S().autopilot = true
      perFrame = botCursor()
    }
    // 3인칭 싸움: 카메라가 이어지는 0.6초 동안은 걷기만 하고(조준은 화면 좌표라 이어지는 동안 엉뚱하게 돌았다) 그 뒤 aimOn 으로 겨눈다
    const tpp = (area, o = {}) => {
      S().autopilot = false
      inp().mouseDown.clear()
      // 하늘이 화면 위쪽에 보이게 조금만 내려다본다 (toggleView 는 -0.2 — 조준이 -0.07 아래로는 안 내려가 이어진 뒤 튀었다)
      inp().pitch = o.pitch ?? -0.04
      mv = mover('hold')
      perFrame = both(mv, botsBehind(3, true))
      spawnAhead(K(area), o.n ?? 12, o.r0 ?? 6, o.r1 ?? 11, o.spread ?? 0.7, o.hp ?? 1.5)
    }
    const aimOn = (o = {}) => (perFrame = both(tppAimer({ minPitch: o.minPitch ?? -0.07 }), mv, botsBehind(3, true), ...(o.storm ? [skillStorm()] : [])))
    // ==== 장면 부품 — 패치 영상(TPPV)과 새로 올리는 곳 트레일러(REL 1 ~ 3)가 같이 쓴다
    // ☀ 운동장 · 쿼터뷰(제목) → 싸우는 중에 3인칭으로 → 정조준. 괴물 · 스킬을 줄였다(초반 소리가 겹쳐 정신없었다 — 스킬 몰아 쓰기 없음)
    const seqPlayground = (title) => {
      at(0, () => {
        S().autopilot = false
        document.querySelector('.ending.intro .ending-go')?.click()
        inp().fps = false
        goto(1, 'bright')
      })
      at(1.5, () => {
        place(9)
        levelUpParty()
        quarter(1, 14, REL === 4 ? 0.95 : 0.85)
        cue('hot', { act: 0 })
        // 첫 장이 썸네일이 된다 — 첫 장부터 제목이 다 떠 있게
        if (title) ov.title = { ...title, at: now() - 1300 }
        holding = false
      })
      at(2.0, () => ov.title && (ov.title.out = now()))
      const s1 = tl.t
      every(s1 + 0.5, s1 + 3.4, 0.8, () => alive() < 16 && spawn(K(1), 4, 6, 11))
      at(3.4, () => {
        flip()
        tpp(1, { n: 8 })
      })
      at(0.7, () => aimOn())
      const s1b = tl.t
      every(s1b + 0.3, s1b + 3.0, 0.6, () => ahead() < 10 && spawnAhead(K(1), 5, 6, 11, 0.7, 1.5))
      at(1.5, () => mv.strafe('KeyD'))
      // 정조준(오른쪽 버튼): 1인칭으로 당겨 머리를 맞힌다 — 금빛 히트마커 (공지 "오른쪽 클릭 정조준" · 🌙 에서는 화면이 거의 까매 ☀ 에서)
      // 바짝 붙은 괴물은 비우고(1인칭으로 당기는 순간) 10 ~ 14칸 표적을 (물러서면 동료가 앞을 가렸다)
      at(1.5, () => {
        mv.stop()
        const p = st().players[0]
        st().monsters = st().monsters.filter((m) => m.hp > 0 && Math.hypot(m.x - p.x, m.y - p.y) > 9 * T)
        inp().mouseDown.add(2)
        perFrame = both(tppAimer({ head: true }), botsBehind(3, true))
        // 1인칭은 확대(화각 50)라 가까우면 화면을 덮는다 — 멀리 셋 · 단단하게(쓰러질 때 색종이가 화면을 덮었다)
        spawnAhead(K(1), 3, 10, 14, 0.35, 3)
      })
      const s1c = tl.t
      every(s1c + 0.6, s1c + 2.6, 0.6, () => ahead() < 3 && spawnAhead(K(1), 2, 10, 14, 0.35, 3))
      at(2.6, () => inp().mouseDown.clear())
    }
    // 그 자리에서 🌙 로 (게임의 G) — 3인칭 그대로 싸운다 → 🌙 쿼터뷰
    const seqMoon = () => {
      at(0, () => goto(1, 'dark'))
      at(1.0, () => {
        // 달 쪽만 고집하면 앞이 벽이라 괴물이 하나도 안 나오고 서 있기만 했다 (2026-12-23 첫 녹화 8.5초) — 트인 자리 · 트인 쪽으로
        place(9)
        // 달(높이 22°)은 시선을 -0.12 까지 내려도 화면 위쪽에 남는다 — -0.03 에 묶으면 조준점이 괴물 머리 위로 지나가 쏘지 않았다(어둠 속이라 괴물도 안 보였다)
        tpp(1, { n: 12, hp: 1.6, spread: 0.55, pitch: 0, r0: 5, r1: 9 })
        aimOn({ minPitch: -0.12 })
        holding = false
      })
      const s2 = tl.t
      every(s2 + 0.4, s2 + 4.8, 0.5, () => ahead() < 12 && spawnAhead(K(1), 6, 5, 9, 0.55, 1.6))
      at(1.7, () => mv.strafe('KeyA'))
      at(1.6, () => mv.strafe('KeyD'))
      at(1.6, () => {
        mv.stop()
        inp().mouseDown.clear()
        flip()
        quarter(1, 14, REL === 4 ? 0.95 : 0.85)
      })
      const s3 = tl.t
      every(s3 + 0.5, s3 + 4.6, 0.8, () => alive() < 22 && spawn(K(1), 6, 6, 11))
      at(4.6, () => {})
    }
    // 무기 모아 보기 (따로 그린 3D — 게임 화면 아님): 캐릭터마다 기본 무기 → 변형 무기 (2026-10-25 사용자: "캐릭터별 무기 다양화 등 관심을 끌 만한 것은 영상에도")
    const seqShowcase = () => {
      at(0, () => {
        dissolve(260)
        perFrame = null
        S().autopilot = false
        inp().mouseDown.clear()
        for (const m of st().monsters) m.hp = 0
        showcaseStart()
      })
      at(SC_DUR, () => {})
    }
    // 같은 판 · 네 화면 (2026-10-26 사용자: "4분할 영상으로 각자 다른 플레이어가 같은 전투 상황에서 각기 다른 모드로") —
    // tools/splitcap.mjs 가 실제 멀티 판(브라우저 넷)을 찍어 둔 사진을 2×2 로 (없으면 건너뛴다)
    const seqSplit = (dur, title) => {
      if (!splitMeta) return
      at(0, () => {
        dissolve(260)
        perFrame = null
        S().autopilot = false
        inp().mouseDown.clear()
        ov.showcase = false
        splitStart(dur)
        if (title) ov.title = { ...title, at: now() - 1300 }
      })
      if (title) at(2.2, () => ov.title && (ov.title.out = now()))
      at(dur - (title ? 2.2 : 0), () => (ov.split = null))
    }
    // ☀ 후원 전투 (1막 묘지 길 — 운동장처럼 트였다. 4막 균열은 좁은 길 · 2막 숲은 큰 솜사탕 나무 · 4막 들판은 생울타리가 3인칭 카메라 곁을 덮었다):
    // 쿼터뷰로 시작 → 후원이 몰려오는 중에 3인칭으로. dark 면 끝에 그 자리에서 🌙 로 바꿔 조금 더
    const seqDonation = ({ dark = false, title = null } = {}) => {
      at(0, () => goto(3, 'bright'))
      at(1.2, () => {
        place()
        inp().fps = false
        equipWeapon('smg')
        quarter(3, 26, 0.8)
        for (let k = 0; k < 4; k++) M.stream.fakeChat(false)
        if (title) ov.title = { ...title, at: now() - 1300 }
        holding = false
      })
      const s4 = tl.t
      if (title) every(s4 + 2.2, s4 + 2.3, 1, () => ov.title && !ov.title.out && (ov.title.out = now()))
      every(s4 + 0.3, s4 + 10.6 + (dark ? 6 : 0), 0.45, () => M.stream.fakeChat(false))
      every(s4 + 1, s4 + 4.6, 0.6, () => alive() < 32 && spawn(K(3), 10, 6, 12))
      at(0.8, () => don(1000, '좀비 떼 갑니다'))
      at(1.4, () => don(3000, '정예 한번 보자'))
      at(0.6, () => don(6000, '총잡이 출동!!'))
      at(0.6, () => don(9000, '대행진 가즈아'))
      at(1.2, () => {
        flip()
        tpp(3, { n: 12, hp: 1.4, spread: 0.8 })
      })
      at(0.7, () => aimOn({ storm: true }))
      const s4b = tl.t
      every(s4b + 0.3, s4b + 5, 0.6, () => alive() < 34 && ahead() < 16 && spawnAhead(K(3), 8, 6, 11, 0.8, 1.4))
      at(5.0, () => {})
      if (dark) {
        // 같은 싸움을 🌙 로 (방송 표시 · 채팅은 그대로) — 시청자 말풍선이 어두운 판에서도 보이게
        at(0, () => goto(3, 'dark'))
        at(1.0, () => {
          place(7) // 바위 · 나무 앞에 서 있으면 앞에 괴물이 못 나와 5초가 비었다 (2026-12-25)
          tpp(3, { n: 12, hp: 1.4, spread: 0.7, pitch: -0.06 })
          aimOn({ storm: true })
          holding = false
        })
        const s4c = tl.t
        every(s4c + 0.3, s4c + 4.6, 0.6, () => alive() < 34 && ahead() < 14 && spawnAhead(K(3), 8, 5, 10, 0.7, 1.4))
        at(4.6, () => {})
      }
    }
    // 막 보스 예고 (보스는 깨우지 않는다 — 등장 장면 · 경직 · 즉사기는 어떤 영상에도 넣지 않는다 · 2026-10-22 사용자).
    // 화면 덮임(BTN_LOADING — 들어선 뒤 12초 안)을 실어 잠든 보스가 알아채지 못하게 · 동료도 멈춘다. 정면 dist 칸에서 발밑부터 얼굴까지 고개를 든다.
    // moon 이면 달이 보스 오른쪽 하늘에 오게 (4막 🌙 심연의 옥좌)
    const seqBoss = (area, skin, { dist = 7.5, show = 3.6, moon = false } = {}) => {
      let sample0 = null
      at(0, () => {
        const sess = S()
        // 밀려 있던 후원(대행진 같은)이 보스 방에서 터지지 않게 비운다 · 예고 장면에는 방송 표시를 끈다
        sess.donPending.length = 0
        sess.donSending = null
        M.stream.tried = false
        goto(area, skin)
        sess.autopilot = false
        const inp0 = sess.input
        sample0 = inp0.sample.bind(inp0)
        inp0.sample = (...a) => ({ ...sample0(...a), mx: 0, my: 0, buttons: M.input.BTN_LOADING })
      })
      at(1.4, () => {
        const s = st()
        const p = s.players[0]
        const b = s.monsters.find((m) => m.hp > 0 && M.monsters.MONSTER_LIST[m.kind].boss)
        if (!b) return void (holding = false)
        s.monsters = s.monsters.filter((m) => m === b)
        // 볼 쪽: 달이면 달에서 비킨 쪽(거대한 몸이 달을 가리지 않게) · 아니면 들어선 쪽에서 — 벽이면 다른 비킴 · 조금씩 당긴다
        let face = Math.atan2(b.y - p.y, b.x - p.x)
        let d = dist
        if (moon) {
          for (const off of [0.55, -0.55, 0.45, -0.45, 0.65, -0.65, 0.35, -0.35]) {
            if (!clearRay(b.x, b.y, moonYaw - off + Math.PI, dist * T)) continue
            face = moonYaw - off
            break
          }
        } else for (; d > 4.5 && !clearRay(b.x, b.y, face + Math.PI, d * T); d -= 0.25);
        p.x = b.x - Math.cos(face) * d * T
        p.y = b.y - Math.sin(face) * d * T
        // 보스가 나를 보게 (정면)
        b.aim = Math.round((Math.atan2(p.y - b.y, p.x - b.x) / (Math.PI * 2)) * 1024) & 1023
        inp().fps = true
        inp().yaw = face
        inp().pitch = -0.32
        perFrame = both(bossTilt(face), botsBehind(4))
        if (REL === 4) cue('boss', { act: Math.min(3, Math.floor(area / 9.5)) })
        holding = false
      })
      at(show, () => {
        perFrame = null
        if (sample0) S().input.sample = sample0
      })
    }

    // ==== 새로 올리는 곳 트레일러 (REL — 2026-11-03 사용자: "3인칭 모드 및 4분할 화면이 포함된 새로 올리는 곳용 트레일러 · 3개 이내 ·
    // 소리 있는 영상은 45초 이내 · 11 ~ 40 MB 는 11 MB 로 자동 변환 · 총 50 MB(10 MB 하나는 이미)") — 편마다 44초 · 11 MB 안
    if (REL === 1) {
      // 1편 게임 소개: (고르는 화면 — lobbyPhase) → 운동장 쿼터뷰 → 3인칭 → 정조준 → 🌙 → 쿼터뷰 → 무기 모아 보기
      seqPlayground(null)
      seqMoon()
      seqShowcase()
      endCard(tl, 0, 700)
      return tl.done()
    }
    if (REL === 2) {
      // 2편 같이 하기 · 방송: 4분할(같은 판 · 네 화면) → 후원 전투 ☀ 쿼터뷰 → 3인칭 → 🌙
      at(0, () => {
        S().autopilot = false
        document.querySelector('.ending.intro .ending-go')?.click()
        // 파티 레벨 20 (1편처럼 — 낮으면 조작 안내 줄이 뜨고 스킬이 적었다)
        levelUpParty()
        cue('hot', { act: 0 })
      })
      seqSplit(SPLIT_DUR_REL, { text: '같이 하기 · 최대 4명', sub: '같은 판 · 분위기와 시점은 사람마다' })
      seqDonation({ dark: true })
      endCard(tl, 0, 700)
      return tl.done()
    }
    // 1막 마을(제목)을 3인칭으로 천천히 돈다 · 운동장 우두머리 전리품 — 3편과 한 편짜리(REL 4)가 같이 쓴다
    const seqTown = (title) => {
      at(0, () => {
        S().autopilot = false
        document.querySelector('.ending.intro .ending-go')?.click()
        perFrame = null
        ov.showcase = false
        inp().mouseDown.clear()
        inp().fps = true
        goto(0, 'bright')
      })
      at(1.5, () => {
        levelUpParty()
        const p = st().players[0]
        // 마을 가운데(NPC 들의 가운데 — 모닥불 곁)에서 6칸 떨어져 그쪽을 보며 천천히 돈다 (울타리만 보였다)
        const npcs = M.world.townNpcs(0)
        const cx = npcs.reduce((a, n) => a + n.x, 0) / npcs.length
        const cy = npcs.reduce((a, n) => a + n.y, 0) / npcs.length
        let a0 = Math.atan2(p.y - cy, p.x - cx)
        for (let k = 0; k < 16 && !clearRay(cx, cy, a0, 6.5 * T); k++) a0 += Math.PI / 8
        p.x = cx + Math.cos(a0) * 6 * T
        p.y = cy + Math.sin(a0) * 6 * T
        const base0 = a0 + Math.PI - 0.25
        inp().yaw = base0
        inp().pitch = -0.1
        let t = 0
        perFrame = both(() => {
          t += 1 / FPS
          inp().yaw = base0 + t * 0.14
        }, botsBehind(3, true))
        cue('calm')
        if (title) ov.title = { ...title, at: now() - 1300 }
        holding = false
      })
      at(2.2, () => ov.title && (ov.title.out = now()))
      at(1.6, () => {})
    }
    const seqBosses = () => {
      seqBoss(9, 'bright', { dist: 6.5, show: 2.9 })
      seqBoss(18, 'dark', { dist: 7, show: 2.9 })
      seqBoss(27, 'bright', { dist: 7, show: 2.9 })
      seqBoss(34, 'dark', { dist: 7.5, show: 3.8, moon: true })
    }
    // 지역 여섯을 🌙 · ☀ 번갈아 짧게 — 막마다 다른 동네 · 다른 괴물 (view: q = 쿼터뷰 · t = 3인칭)
    const seqWorld = () => {
      const list = [[6, 'dark', 'q'], [11, 'bright', 't'], [20, 'dark', 'q'], [22, 'bright', 'q'], [29, 'dark', 'q'], [14, 'bright', 't']]
      list.forEach(([area, skin, view], i) => {
        at(0, () => goto(area, skin))
        at(1.2, () => {
          place(view === 't' ? 9 : 5)
          // 자리마다 다른 무기 — 탄 모양 · 소리가 달라진다
          equipWeapon(['shotgun', 'rifle', 'flamer', 'smg', 'shotgun', 'rifle'][i])
          inp().fps = view === 't'
          if (view === 't') {
            tpp(area, { n: 14, hp: 1.8, spread: 0.6 })
            aimOn({ storm: true })
          } else {
            quarter(area, 34, 0.72)
            perFrame = both(botCursor(), skillStorm())
          }
          cue('hot', { act: Math.min(3, Math.floor(area / 9.5)) })
          holding = false
        })
        const w0 = tl.t
        every(w0 + 0.5, w0 + 2.6, 0.5, () => (view === 't' ? ahead() < 14 && spawnAhead(K(area), 6, 5, 10, 0.6, 1.8) : alive() < 40 && spawn(K(area), 10, 5, 11)))
        at(2.6, () => inp().mouseDown.clear())
      })
    }
    // 여덟 장면 + 로고 (3×3) — 가운데에서 물러나며 모두 보인다
    const seqGrid = () => {
      if (!SLIDES.grid) return
      at(0, () => {
        dissolve(260)
        perFrame = null
        S().autopilot = false
        inp().mouseDown.clear()
        M.stream.tried = false
        ov.split = null
        ov.showcase = false
        ov.slide = { file: 'grid', at: now(), dur: 2.6, fx: 0.5, fy: 0.5, z0: 2.2, z1: 1 }
        cue('calm', { style: 'bright' })
      })
      at(4.2, () => {})
    }
    const seqLoot = () => {
      // 전리품: 사람마다 따로 · 등급마다 빛기둥 (희귀 · 전설 · 신화 · 세트) — 싸우는 둘레로 쏟아진다 (자동 줍기는 꺼 둔 채라 바닥에 남는다)
      at(0, () => goto(1, 'bright'))
      at(1.2, () => {
        place()
        inp().fps = false
        // 가깝게 — 멀면 빛기둥 · 이름표가 작았다
        S().renderer.setDebugZoom(1.0)
        spawn(K(1), 10, 5, 10)
        S().autopilot = true
        perFrame = botCursor()
        holding = false
      })
      const sl = tl.t
      const LOOT = [
        [0, 'rifle', 4], [1, '', 3], [3, '', 2], [0, 'smg', 3], [2, '', 4], [4, '', 3], [1, '', 2], [0, 'sniper', 4], [3, '', 3], [2, '', 2], [4, '', 4], [0, 'shotgun', 3],
      ]
      let li = 0
      const lootRng = M.rng.makeRng(1103)
      every(sl + 0.3, sl + 3.6, 0.28, () => {
        const s = st()
        const p = s.players[0]
        const [slot, w, rarity] = LOOT[li++ % LOOT.length]
        const a = Math.random() * Math.PI * 2
        const d = (1.2 + Math.random() * 2.2) * T
        // 게임과 같은 굴림(옵션 · 이름) — 부위 · 등급만 정한다 (dropLoot 와 같게)
        const it = M.items.rollItem(lootRng, 880000 + li, 20, w || p.weapon, 'boss', 0, rarity, slot)
        it.rarity = rarity
        const x = p.x + Math.cos(a) * d
        const y = p.y + Math.sin(a) * d
        s.drops.push({ id: s.nextDropId++, owner: 0, x, y, item: it, gold: 0, pot: 0, ttl: 60 * 240, lock: 20 })
        s.events.push({ type: 'loot', owner: 0, x, y, rarity })
      })
      every(sl + 0.5, sl + 5, 0.7, () => alive() < 18 && spawn(K(1), 5, 6, 10))
      at(5.2, () => {})
    }
    if (REL === 3) {
      // 3편 세계 · 막 보스: 1막 마을(제목) → 막 보스 넷 예고(깨우지 않는다) → 운동장 우두머리 전리품
      seqTown({ text: '배도라지 알PG', sub: '걸어서 이어지는 4막 · 막 보스 넷' })
      seqBosses()
      seqLoot()
      endCard(tl, 0, 700)
      return tl.done()
    }
    if (REL === 4) {
      // 한 편짜리(2026-11-13 사용자: "2분 이내 webm 하나 · 네이버 카페 · 게임의 특성과 흥미 요소가 잘 보이게"):
      // (고르는 화면) → 운동장 쿼터뷰 → 3인칭 → 정조준 → 🌙 → 무기 → 마을 → 막 보스 넷 → 전리품 → 4분할 같이 하기 → 후원 전투
      // 2026-12-23 (사용자: "소개 영상 다시" — 그래픽 · 소리를 전부 새로 만든 뒤): 지역을 두루 보이는 싸움 여섯(seqWorld)과
      // 여덟 장면 모음(seqGrid — "그 화면이 퀄리티가 올라갔다는 게 확실하게 보이더라")을 더하고 마을 · 전리품은 뺐다
      seqPlayground(null)
      seqMoon()
      seqWorld()
      seqShowcase()
      seqBosses()
      seqSplit(SPLIT_DUR_REL, { text: '같이 하기 · 최대 4명', sub: '같은 판 · 분위기와 시점은 사람마다' })
      seqDonation({ dark: true, title: { text: '방송 연동 · 치지직', sub: '채팅은 괴물의 입으로 · 후원은 판 위의 사건으로' } })
      seqGrid()
      endCard(tl, 0, 300)
      return tl.done()
    }

    // ==== 패치 플레이 영상 (patch_1025_views)
    seqPlayground({ text: '배도라지 알PG', sub: '시점 · 모드를 게임 중에 바꾼다' })
    seqMoon()
    seqShowcase()
    seqSplit(SPLIT_DUR)
    seqDonation()
    seqBoss(34, 'dark', { dist: 7.5, show: 5.0, moon: true })
    endCard(tl, 0, 700)
    return tl.done()
  }
  // 걷기만 하는 장면은 없게 (2026-10-24 사용자: "이동만 하는 장면이 길어서 루즈해지는 것은 빼고") — 괴물은 늘 가까이 · 앞으로 걸어가는 이동은 없앴다
  // ---- 1. 쿼터뷰 난전 + 제목 (☀ 놀이터): 사방에서 몰려오는 떼 · 쏘며 비켜 걷기 · 구르기
  at(0, () => {
    S().autopilot = false
    // 첫 판 소개 글(HTML)을 닫는다 — UI 겹을 담으면서 영상에 덮여 찍혔다
    document.querySelector('.ending.intro .ending-go')?.click()
    goto(1, 'bright')
  })
  at(1.5, () => {
    place()
    levelUpParty()
    S().renderer.setDebugZoom(0.66)
    spawn(K(1), 50, 5, 12)
    S().autopilot = true
    perFrame = both(botCursor(), skillStorm())
    cue('hot', { act: 0 })
    // 첫 장이 썸네일이 된다 — 첫 장부터 제목이 다 떠 있게
    ov.title = { text: '배도라지 알PG', sub: '3인칭 업데이트', at: now() - 1300 }
    holding = false
  })
  at(2.0, () => (ov.title.out = now()))
  const a0 = tl.t
  every(a0 + 0.4, a0 + 7.5, 0.4, () => alive() < 60 && spawn(K(1), 14, 6, 12))
  at(7.5, () => {})
  // ---- 2. 3인칭 (2막 숲): 화면 가운데 조준점으로 겨누며 옆걸음
  at(0, () => {
    goto(11, 'dark')
    S().autopilot = false
  })
  at(1.2, () => {
    place()
    inp().fps = true
    inp().pitch = -0.1
    mv = mover('hold')
    perFrame = both(tppAimer(), mv, botsBehind())
    spawnAhead(K(11), 12, 5, 9, 0.8, 1.6)
    holding = false
  })
  const b0 = tl.t
  every(b0 + 0.4, b0 + 8.5, 0.4, () => ahead() < 14 && spawnAhead(K(11), 8, 6, 10, 0.8, 1.6))
  at(2.5, () => mv.strafe('KeyD'))
  at(2.2, () => mv.strafe('KeyA'))
  at(2.2, () => mv.strafe(''))
  at(1.6, () => {})
  // ---- 3. 정조준(오른쪽 버튼): 1인칭으로 당겨 머리를 맞힌다 — 금빛 히트마커
  at(0, () => {
    goto(11, 'dark')
    place()
    inp().fps = true
    inp().pitch = -0.05
    inp().mouseDown.add(2)
    mv = mover('back')
    perFrame = both(tppAimer({ head: true }), mv, botsBehind())
    spawnAhead(K(11), 9, 7, 11, 0.45, 2)
  })
  at(0.45, () => (holding = false))
  const c0 = tl.t
  every(c0 + 0.5, c0 + 6, 0.45, () => ahead() < 8 && spawnAhead(K(11), 4, 7, 11, 0.45, 2))
  at(6, () => {})
  // ---- 4. 화염방사기로 바꿔 끼고 3인칭 (3막 시장): 몰려오는 무리를 태운다 — 무기 모양도 바뀐다
  at(0, () => goto(22, 'bright'))
  at(1.2, () => {
    place()
    inp().fps = true
    inp().pitch = -0.14
    equipWeapon('flamer')
    mv = mover('flame')
    perFrame = both(tppAimer({ range: 6 }), mv, botsBehind())
    spawnAhead(K(22), 16, 5, 10, 0.6, 1.3)
    holding = false
  })
  const d0 = tl.t
  every(d0 + 0.8, d0 + 7.5, 0.7, () => ahead() < 14 && spawnAhead(K(22), 7, 6, 10, 0.6, 1.3))
  at(7.5, () => {})
  // ---- 5. 무기 모아 보기 (따로 그린 3D — 게임 화면 아님)
  at(0, () => {
    dissolve(260)
    perFrame = null
    mv.stop()
    inp().mouseDown.clear()
    for (const m of st().monsters) m.hp = 0
    showcaseStart()
  })
  at(SC_DUR, () => {})
  // ---- 6. 후원 전투 (4막 균열 · 쿼터뷰): 채팅 · 후원 표 · 후원이 연달아 — 좀비 떼 → 정예 무리 → 총잡이 무리 → 괴물 대행진 (2026-10-24 사용자: "도네이션 들어오는 전투 화면도")
  // 막 보스 · 중간보스 · 지옥문(보스) · 시야 축소 · 봉인 · 흔들림은 쓰지 않는다 (보스 장면은 넣지 않는다 · 화면이 가려진다)
  const don = (amount, text) => M.stream.donation({ nick: DON_NICKS[amount % DON_NICKS.length], amount, text })
  at(0, () => {
    goto(29, 'bright')
    inp().fps = false
  })
  at(1.2, () => {
    place()
    equipWeapon('smg')
    S().renderer.setDebugZoom(0.8)
    spawn(K(29), 40, 5, 12)
    S().autopilot = true
    perFrame = both(botCursor(), skillStorm())
    for (let k = 0; k < 4; k++) M.stream.fakeChat(false)
    holding = false
  })
  const e0 = tl.t
  every(e0 + 0.3, e0 + 12.6, 0.45, () => M.stream.fakeChat(false))
  // 괴물이 너무 많으면 후원 소환(대행진)이 자리를 기다리다 다음 장면에서 터졌다 — 34 아래만 보탠다
  every(e0 + 1, e0 + 12.6, 0.6, () => alive() < 34 && spawn(K(29), 12, 6, 12))
  at(0.8, () => don(1000, '좀비 떼 갑니다'))
  at(2.2, () => don(3000, '정예 한번 보자'))
  at(2.2, () => don(6000, '총잡이 출동!!'))
  at(2.6, () => don(9000, '대행진 가즈아'))
  // 대행진은 3초 예고 뒤에 몰려온다 — 몰려와 싸우는 중에 끝낸다 (더 두면 레벨 30 파티가 다 쓸어 화면이 비었다)
  at(5.2, () => {
    perFrame = null
  })
  // ---- 7. 보스 예고 (모드 영상만 — 2026-10-24 사용자: "3인칭으로 1막 보스를 보는 장면 — 전투는 하지 말고 예고편처럼 위압감이 들게" →
  // 같은 날 "어두운 버전으로 · 정면에서" → 2026-10-25 "4막 공포 버전 보스로" — 심연의 옥좌(지역 34)). 보스는 깨우지 않는다(등장 장면 · 경직 · 즉사기는 어떤 영상에도 넣지 않는다 — 2026-10-22 사용자).
  // 🌙 보스 방은 깨기 전에는 등불이 닿는 곳만 보인다 → 정면 6.5칸까지 다가가되, 그동안 판에 "화면 덮임"(BTN_LOADING — 들어선 뒤 12초 안)을 실어
  // 잠든 괴물이 알아채지 못하게 한다(동료 봇도 따라 멈춰 쏘지 않는다). 보스는 나를 보게 돌리고, 발밑에서 얼굴까지 고개를 들어 올려다본다
  if (MODES) {
    let sample0 = null
    at(0, () => {
      // 밀려 있던 후원(대행진 같은)이 보스 방에서 터지지 않게 비운다 · 예고 장면에는 방송 표시(후원 표 · 말풍선)를 끈다
      const sess = S()
      sess.donPending.length = 0
      sess.donSending = null
      M.stream.tried = false
      goto(34, 'dark')
      sess.autopilot = false
      const inp0 = sess.input
      sample0 = inp0.sample.bind(inp0)
      inp0.sample = (...a) => ({ ...sample0(...a), mx: 0, my: 0, buttons: M.input.BTN_LOADING })
    })
    at(1.4, () => {
      const s = st()
      const p = s.players[0]
      const b = s.monsters.find((m) => m.hp > 0 && M.monsters.MONSTER_LIST[m.kind].boss)
      if (!b) return void (holding = false)
      s.monsters = s.monsters.filter((m) => m === b)
      // 보스에게서 입구 쪽(들어선 자리)으로 7.5칸(4막 보스는 더 크다) — 벽이면 조금씩 당긴다
      const ang = Math.atan2(p.y - b.y, p.x - b.x)
      for (let d = 7.5; d > 5; d -= 0.25) {
        if (!clearRay(b.x, b.y, ang, d * T)) continue
        p.x = b.x + Math.cos(ang) * d * T
        p.y = b.y + Math.sin(ang) * d * T
        break
      }
      // 보스가 나를 보게 (정면)
      b.aim = Math.round((Math.atan2(p.y - b.y, p.x - b.x) / (Math.PI * 2)) * 1024) & 1023
      const face = Math.atan2(b.y - p.y, b.x - p.x)
      inp().fps = true
      inp().yaw = face
      inp().pitch = -0.32
      perFrame = both(bossTilt(face), botsBehind(4))
      holding = false
    })
    at(5.0, () => {
      perFrame = null
      if (sample0) S().input.sample = sample0
    })
  }
  endCard(tl, 0, 700)
  return tl.done()
}

/** 무기 칸에 그 무기(같은 계열 변형)를 끼운다 — 손에 든 모양 · 쏘는 총이 바로 바뀐다 */
function equipWeapon(id) {
  const p = st().players[0]
  const wt = M.items.WEAPON_IDS.indexOf(id)
  p.equip[0] = { uid: 990000 + wt, slot: 0, wt, rarity: 3, ilvl: 10, aff: [] }
  p.weapon = id
}
/**
 * 쿼터뷰 걷기: 둘레 괴물 무리의 가운데에서 비켜서며 한쪽으로 돈다 — 방향은 0.9초마다만 정한다
 * (2026-10-24 사용자: "초반 10초가 뚝뚝 끊긴다" — 예전에는 가장 가까운 괴물 반대쪽으로 장마다 정해 1초에 2 ~ 6번 거의 반대로 꺾였다)
 */
function qmover() {
  let cur = ''
  let want = ''
  let t = 0
  let next = 0
  let side = 1
  const set = (w) => {
    if (w === cur) return
    if (cur) for (const c of cur.split('+')) key(c, false)
    if (w) for (const c of w.split('+')) key(c, true)
    cur = w
  }
  const f = () => {
    t += 1 / FPS
    if (t >= next) {
      next = t + 0.9
      const s = st()
      const p = s.players[0]
      const R = S().renderer
      let cx = 0
      let cy = 0
      let n = 0
      for (const q of s.monsters) {
        if (q.hp > 0 && Math.hypot(q.x - p.x, q.y - p.y) < 6 * T) {
          cx += q.x
          cy += q.y
          n++
        }
      }
      // 무리 가운데에서 비켜서는 쪽을 60° 돌려 옆으로 · 없으면 좌우로 · 막혔으면 반대로
      // 한쪽으로 계속 돈다 — 막혔을 때만 반대로 (번갈아 돌면 1초마다 거의 반대로 꺾였다)
      let a = n ? Math.atan2(p.y - cy / n, p.x - cx / n) + side * 1.05 : side > 0 ? 0 : Math.PI
      if (!clearRay(p.x, p.y, a, 2.5 * T)) {
        side = -side
        a = n ? Math.atan2(p.y - cy / n, p.x - cx / n) + side * 1.05 : side > 0 ? 0 : Math.PI
        if (!clearRay(p.x, p.y, a, 2.5 * T)) a += Math.PI
      }
      const sp = R.worldToScreen(p.x / T, 0, p.y / T)
      const sq = R.worldToScreen((p.x + Math.cos(a) * T) / T, 0, (p.y + Math.sin(a) * T) / T)
      const dx = sq.x - sp.x
      const dy = sq.y - sp.y
      want = [Math.abs(dx) > Math.abs(dy) * 0.4 ? (dx > 0 ? 'KeyD' : 'KeyA') : '', Math.abs(dy) > Math.abs(dx) * 0.4 ? (dy > 0 ? 'KeyS' : 'KeyW') : ''].filter(Boolean).join('+')
    }
    set(want)
  }
  f.stop = () => set('')
  f.strafe = () => {}
  return f
}
/**
 * 쿼터뷰 장면은 단군란도 게임의 자동 플레이(봇 조종 — S().autopilot)로 싸운다 (2026-10-24 사용자: "초반에 몬스터도 많지 않은데 단군란 혼자 움직이는 게
 * 빨리 감기 한 것 같고 실제 플레이 영상 같지가 않다 — 정상적으로 플레이한 영상만"). 조준점은 봇이 겨누는 자리를 부드럽게 따라간다
 */
function botCursor() {
  return () => {
    const p = st().players[0]
    const R = S().renderer
    const inp = S().input
    const a = (p.aim / 1024) * Math.PI * 2
    const d = Math.max(3 * T, Math.min(9 * T, p.aimDist || 5 * T))
    const sc = R.worldToScreen((p.x + Math.cos(a) * d) / T, 0.8, (p.y + Math.sin(a) * d) / T)
    const k = Math.min(1, (0.35 * 60) / FPS)
    inp.mouse.x += (sc.x - inp.mouse.x) * k
    inp.mouse.y += (sc.y - inp.mouse.y) * k
  }
}
/** 보스 예고: 정면에서 발밑(-0.32)부터 얼굴(+0.3)까지 천천히 고개를 들고, 다 든 뒤에도 아주 천천히 흔들려 멈춘 장이 되지 않게 */
function bossTilt(face) {
  let t = 0
  return () => {
    t += 1 / FPS
    const inp = S().input
    const k = ease(Math.min(1, t / 3))
    inp.yaw = face + 0.04 * Math.sin(t * 0.6)
    inp.pitch = -0.32 + 0.66 * k + 0.015 * Math.sin(t * 0.5) * k
  }
}
/** 3인칭 · 정조준: 동료 셋을 내 뒤 양옆(시선 뒤 3칸)에 세운다 — 앞에 서면 화면 가운데를 가렸다 (그 자리에서 쏘고 스킬을 쓴다) */
function botsBehind(dist = 3, wide = false) {
  return () => {
    const s = st()
    const p = s.players[0]
    const yaw = S().input.yaw
    s.players.forEach((q, i) => {
      if (i === 0 || !q.alive || q.area !== p.area) return
      // wide: 둘은 양옆(조금 뒤) · 하나는 카메라 너머 뒤 — 바로 뒤 3칸이면 카메라(3.2칸 뒤) 코앞이라 화면 구석에 크게 찍혔다 (2026-10-25)
      const a = wide ? yaw + (i === 2 ? Math.PI : (i - 2) * 1.9) : yaw + Math.PI + (i - 2) * 0.75
      const dd = wide && i === 2 ? dist + 2.5 : dist
      const x = p.x + Math.cos(a) * dd * T
      const y = p.y + Math.sin(a) * dd * T
      const map = window.__bd.map()
      if (map.tiles[Math.floor(y / T) * map.w + Math.floor(x / T)] !== 0) return
      q.x = x
      q.y = y
    })
  }
}
/**
 * 파티 넷을 레벨 20 · 스킬 랭크 4(3랭크 변형)로 — 스킬 효과가 많이 보이게 (2026-10-24 사용자: "레벨을 올려 놓고 · 스킬도 많이" →
 * 2026-10-25 "레벨은 조금 낮춰서 몬스터가 너무 빨리 없어지지 않게" — 30 이면 레벨 22 괴물이 한두 발에 쓰러졌다)
 */
function levelUpParty() {
  for (const p of st().players) {
    p.level = 20
    p.xp = 0
    p.build = { r: [4, 4, 4, 4, 4, 4, 1, 1, 1, 1], m3: [1, 1, 1, 1, 1, 1, 0, 0, 0, 0], m5: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], s: [0, 1, 2, 3] }
    M.sim.autoAttr(p)
    M.sim.recalc(p)
    p.hp = p.maxHp
  }
}
/**
 * 스킬 자주: 1.2초마다 내 일반 스킬(Q · E · 1 · 2)의 재사용 대기 · 집중만 채운다 — 자동 플레이가 스스로 쓴다.
 * 궁극기 · 동료 봇은 원래 대기시간대로 (모두 늘 채우면 궁극기 빛이 겹쳐 화면 가운데가 하얗게 날아갔다)
 */
function skillStorm() {
  let t = 0
  let next = 0
  return () => {
    t += 1 / FPS
    if (t < next) return
    next = t + 1.2
    const p = st().players[0]
    for (const k of [0, 1, 3, 4]) p.cd[k] = 0
    p.focus = 100
  }
}

/** 시선(3인칭 yaw)에서 가장 멀리 트인 쪽 — 괴물을 그쪽에 부르고 그쪽을 본다 */
function openDir() {
  const map = window.__bd.map()
  const p = st().players[0]
  let best = 0
  let bl = -1
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2
    let l = 0
    while (l < 18 * T && map.tiles[Math.floor((p.y + Math.sin(a) * l) / T) * map.w + Math.floor((p.x + Math.cos(a) * l) / T)] === 0) l += 8
    if (l > bl) {
      bl = l
      best = a
    }
  }
  return best
}
/** 시선 앞쪽 부채꼴(±spread)에 괴물을 부른다 — 체력 배율 hp (맞을 때마다 히트마커 · 체력 잔상이 보이게 몇 번은 맞고 쓰러진다) */
function spawnAhead(kinds, n, r0, r1, spread, hp) {
  const s = st()
  const map = window.__bd.map()
  const p = s.players[0]
  const yaw = S().input.yaw
  let made = 0
  for (let i = 0; made < n && i < n * 60; i++) {
    const a = yaw + (Math.random() * 2 - 1) * spread
    const d = (r0 + Math.random() * (r1 - r0)) * T
    const x = p.x + Math.cos(a) * d
    const y = p.y + Math.sin(a) * d
    const tx = Math.floor(x / T)
    const ty = Math.floor(y / T)
    if (tx < 1 || ty < 1 || tx >= map.w - 1 || ty >= map.h - 1 || map.tiles[ty * map.w + tx] !== 0) continue
    // 울타리(벽) 너머는 안 된다 — 그쪽으로 걸어가다 울타리에 막혀 화면이 가렸다
    if (!clearRay(p.x, p.y, a, d)) continue
    const m = M.dungeon.makeMonster(s, kinds[made % kinds.length], x, y, 1, hp, 60, 22)
    m.st = 1
    m.target = 0
    s.monsters.push(m)
    made++
  }
}
/** (x, y) 에서 a 쪽으로 len 까지 벽이 없나 */
function clearRay(x, y, a, len) {
  const map = window.__bd.map()
  for (let l = 0; l < len; l += 8) if (map.tiles[Math.floor((y + Math.sin(a) * l) / T) * map.w + Math.floor((x + Math.cos(a) * l) / T)] !== 0) return false
  return true
}
const angD = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b))
/**
 * 3인칭 조준 — 손으로 하는 것처럼: 표적을 화면 가운데(조준점)로 끌어온다. 시선(yaw · pitch)을 화면에서 비낀 만큼 부드럽게 돌리고
 * 조준점이 몸에 걸리면 쏜다. 표적은 시선 앞쪽(±72°) 14칸 안에서 가깝고 덜 돌아도 되는 것 — 쓰러지면 다음. head: 머리를 겨눈다
 */
function tppAimer(o = {}) {
  let id = -1
  return () => {
    const s = st()
    const p = s.players[0]
    const R = S().renderer
    const inp = S().input
    const vw = R.hud.canvas.width / R.hud.dpr
    const vh = R.hud.canvas.height / R.hud.dpr
    // 헤드리스는 포인터를 가두지 못해 조준점이 마지막 마우스 자리에 그려졌다 — 가둔 것처럼 가운데
    inp.mouse.x = vw / 2
    inp.mouse.y = vh / 2
    const fx = Math.cos(inp.yaw)
    const fy = Math.sin(inp.yaw)
    const ok = (m) => {
      if (!m || m.hp <= 0 || !R.monsterView.shown.has(m.id)) return false
      const d = Math.hypot(m.x - p.x, m.y - p.y)
      return d < (o.range ?? 14) * T && (m.x - p.x) * fx + (m.y - p.y) * fy > 0.3 * d
    }
    let m = s.monsters.find((q) => q.id === id)
    if (!ok(m)) {
      m = null
      let bd = Infinity
      for (const q of s.monsters) {
        if (!ok(q)) continue
        const sc = Math.hypot(q.x - p.x, q.y - p.y) + Math.abs(angD(Math.atan2(q.y - p.y, q.x - p.x), inp.yaw)) * 6 * T
        if (sc < bd) {
          bd = sc
          m = q
        }
      }
      id = m ? m.id : -1
    }
    if (!m) {
      inp.mouseDown.delete(0)
      return
    }
    const at = R.monsterView.shown.get(m.id)
    const top = M.m3d.monsterTop(m)
    const aim = R.worldToScreen(at.x, top * (o.head ? 0.86 : 0.5), at.z)
    const foot = R.worldToScreen(at.x, 0, at.z)
    const hd = R.worldToScreen(at.x, top, at.z)
    // 한 장에 도는 양은 초당 장 수에 맞춘다 (30fps 기준 값)
    const k = 30 / FPS
    inp.yaw += Math.max(-0.05 * k, Math.min(0.05 * k, ((aim.x - vw / 2) / vw) * 0.45 * k))
    inp.pitch = Math.max(o.minPitch ?? -0.6, Math.min(0.4, inp.pitch - Math.max(-0.03 * k, Math.min(0.03 * k, ((aim.y - vh / 2) / vh) * 0.4 * k))))
    const h = foot.y - hd.y
    if (Math.abs(aim.x - vw / 2) < h * 0.3 && vh / 2 > hd.y && vh / 2 < foot.y) inp.mouseDown.add(0)
    else inp.mouseDown.delete(0)
  }
}
/**
 * 쿼터뷰 조준: 화면 안의 가까운 괴물로 마우스를 **부드럽게** 옮기고 조준점이 닿았을 때만 쏜다. 표적은 쓰러질 때까지 바꾸지 않는다
 * (2026-10-24 사용자: "이상한 조준점을 대고 총을 쏘는 것은 빼고" — 예전에는 매 장 가장 가까운 괴물로 마우스를 순간이동시켜 조준점이 튀며 쐈다)
 */
function quarterAimer() {
  let id = -1
  return () => {
    const s = st()
    const p = s.players[0]
    const R = S().renderer
    const inp = S().input
    const vw = R.hud.canvas.width / R.hud.dpr
    const vh = R.hud.canvas.height / R.hud.dpr
    const onScreen = (m) => {
      const at = m && m.hp > 0 ? R.monsterView.shown.get(m.id) : null
      if (!at) return null
      const sc = R.worldToScreen(at.x, 0.8, at.z)
      return sc.x > vw * 0.06 && sc.x < vw * 0.94 && sc.y > vh * 0.08 && sc.y < vh * 0.8 ? sc : null
    }
    let m = s.monsters.find((q) => q.id === id)
    let sc = onScreen(m)
    if (!sc) {
      let bd = 1e18
      for (const q of s.monsters) {
        const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2
        if (d >= bd) continue
        const c = onScreen(q)
        if (!c) continue
        bd = d
        m = q
        sc = c
      }
      id = sc ? m.id : -1
    }
    if (!sc) {
      inp.mouseDown.delete(0)
      return
    }
    const k = Math.min(1, (0.3 * 60) / FPS)
    inp.mouse.x += (sc.x - inp.mouse.x) * k
    inp.mouse.y += (sc.y - inp.mouse.y) * k
    if (Math.hypot(sc.x - inp.mouse.x, sc.y - inp.mouse.y) < 36) inp.mouseDown.add(0)
    else inp.mouseDown.delete(0)
  }
}
/** 3인칭 걷기: adv = 괴물이 멀면 앞으로 · back = 6칸 안이면 뒤로 · hold = 4칸 · flame = 3.4칸(화염방사기는 가까이 — 더 붙으면 무리가 카메라를 덮었다). strafe 로 옆걸음을 얹는다 (키를 바뀔 때만 누르고 뗀다) */
function mover(mode) {
  let cur = ''
  let side = ''
  const set = (want) => {
    if (want === cur) return
    if (cur) for (const c of cur.split('+')) key(c, false)
    if (want) for (const c of want.split('+')) key(c, true)
    cur = want
  }
  const f = () => {
    const s = st()
    const p = s.players[0]
    let near = Infinity
    for (const q of s.monsters) if (q.hp > 0) near = Math.min(near, Math.hypot(q.x - p.x, q.y - p.y))
    const yaw = S().input.yaw
    // 물러서기도 뒤가 트였을 때만 (3인칭은 벽에 등을 대면 카메라가 벽 속으로 들어가 화면 반이 벽이 됐다)
    const fb = near < (mode === 'back' ? 6 : mode === 'flame' ? 3.4 : 4) * T && clearRay(p.x, p.y, yaw + Math.PI, 2.5 * T) ? 'KeyS' : mode === 'adv' && near > 8 * T && clearRay(p.x, p.y, yaw, 2.5 * T) ? 'KeyW' : ''
    // 옆걸음도 그쪽이 트였을 때만 (울타리에 붙으면 카메라가 코앞으로 당겨졌다)
    const sd = side && clearRay(p.x, p.y, yaw + (side === 'KeyD' ? 1 : -1) * Math.PI * 0.5, 2.5 * T) ? side : ''
    set([fb, sd].filter(Boolean).join('+'))
  }
  f.strafe = (k) => (side = k)
  f.stop = () => {
    side = ''
    set('')
  }
  return f
}
function tap(code) {
  key(code, true)
  setTimeout(() => key(code, false), 0)
}

/** 1편 마을 (약 4초 — 2026-10-17 사용자: "영상 앞부분에 캐릭터 선택 및 마을 장면도"): 고르는 화면이 녹아 사라지며 파티가 마을을 걷는다 */
function partTown(tl = timeline()) {
  const { at } = tl
  at(0, () => {
    dissolve(600)
    holding = true
    ov.cap = null
    S().autopilot = false
    ov.bright = 1.45
    gatherBots()
  })
  at(1.0, () => {
    holding = false
    cue('calm', { town: true })
    caption(L('마을', '대기실'), '상점 · 대장간 · 퀘스트 — 정비하고 출발')
    zoomTo(1.1, 1.0, 4200)
    key('KeyD', true)
  })
  at(2.4, () => key('KeyD', false))
  at(1.6, () => {})
  return tl.done()
}

/**
 * 1편 세계와 전투 (약 15초 — 2026-10-09 사용자: "첫 번째 영상은 특히 임팩트가 세게" · "트레일러에 모든 내용을 넣을 필요는 없고 분량을 줄이라고").
 * 첫 장면부터 괴물 떼 한가운데 철면란 격정 연주 + 섬광 제목 → 궁극기 → 파티 스킬 → 전리품. 정예 장면은 뺐다.
 * ⚠ 2026-10-09 사용자: "캐논 변주곡, 야차라는 말은 트레일러에서 빼" — 자막에 쓰지 않고, 게임 속 스킬 외침도 녹화 중에는 거른다(start — showShout)
 */
function partWorld(tl = timeline()) {
  const { at, every } = tl
  // 들판으로 곧장 (준비하는 동안 영상 멈춤 — 마을 · 고르는 화면은 넣지 않는다)
  at(0, () => {
    dissolve()
    holding = true
    ov.cap = null
    toExit()
    key('KeyF', true)
  })
  at(0.15, () => key('KeyF', false))
  at(1.0, () => {
    if (st().curArea === 0) {
      toExit()
      key('KeyF', true)
    }
  })
  at(0.15, () => key('KeyF', false))
  at(1.0, () => {
    S().autopilot = true
    S().renderer.setDebugZoom(0.7)
    ov.bright = undefined
    const spot = openSpot()
    if (spot) {
      st().players[0].x = spot.x
      st().players[0].y = spot.y
    }
    gatherBots()
    spawn([0, 0, 1, 2], 80, 3, 10)
    // 격정 연주를 장면 내내 (forceCanon — 캐논 선율이 끊기지 않게) · 처음 한 번 스킬로 켠다
    ov.canon = true
    const p = st().players[0]
    p.focus = 100
    p.cd[1] = 0
  })
  // 첫 장면: 섬광과 함께 제목이 박힌다
  at(1.0, () => {
    holding = false
    cue('hot', { act: 0 })
    flash(SELECT ? 0.5 : 1)
    zoomTo(1.22, 1.0, 1700)
    // 제목은 고르는 화면에서 이미 보였다 — 고르는 화면 없이 뜰 때만(start({ select: false }))
    if (!SELECT) ov.title = { text: '배도라지 알PG', sub: L('계란이 된 배도라지 크루의 쿼터뷰 슈팅 RPG', '계란이 된 배도라지 크루의 놀이 섬 슈팅 RPG'), at: now() }
  })
  const open = tl.t
  tl.push(open + 1.9, () => ov.title && (ov.title.out = now()))
  tl.push(open + (SELECT ? 0.5 : 2.3), () => caption('고기 바이올린', '철면란 격정 연주 — 휘두를 때마다 선율이 흐른다'))
  tl.push(open + 2.7, () => (snap = 'shot_fight' + (BRIGHT ? '_bright' : '')))
  every(open + 0.6, open + 6.8, 0.7, () => alive() < 75 && spawn([0, 1, 0, 2], 26, 3, 9))
  // 궁극기 — 몰려 있을 때 쿨다운을 비워 둔다 (봇은 둘레에 다섯 넘게 몰리면 쓴다)
  tl.push(open + 4.2, () => {
    spawn([0, 0, 2], 30, 2, 5)
    st().players[0].cd[2] = 0
  })
  tl.push(open + 4.6, () => {
    caption('궁극기', '둘레의 괴물 떼를 한 번에 날려 버린다')
    flash(0.55)
    zoomTo(1.0, 1.1, 2600)
  })
  at(7.2, () => {})
  // 파티 스킬 — 넷이 함께
  cut(at, () => {
    gatherBots()
    for (const q of st().players) {
      q.focus = 100
      q.cd = q.cd.map(() => 0)
    }
    spawn([0, 0, 1, 2], 60, 4, 10)
    caption('스킬마다 다른 효과', '불길 · 충격파 · 빛기둥 · 음파 — 탱커 · 딜러 · 힐러가 함께')
    zoomTo(1.0, 1.06, 4500)
  })
  const party = tl.t
  every(party + 0.6, party + 4.0, 0.8, () => alive() < 60 && spawn([0, 1, 2], 20, 4, 10))
  at(4.2, () => {})
  // 전리품 — Alt 로 겹친 이름 펼치기
  cut(at, () => {
    ov.canon = false
    for (const m of st().monsters) m.hp = 0
    gatherBots()
    dropLoot()
    caption('나만의 전리품', '마법 · 희귀 · 전설 · 신화 — Alt 를 누르면 겹친 이름이 펼쳐진다')
    zoomTo(1.0, 1.06, 3600)
  })
  at(0.8, () => key('AltLeft', true))
  at(2.6, () => key('AltLeft', false))
  endHere(tl, 0.1)
  return tl.done()
}

/** 막 보스 넷. final = false 면 1 · 2막(1편 끝 · 약 10초) · true 면 3막 + 최종 보스(2편 첫 장면 · 약 10초) */
function partBoss(tl = timeline(), final = false) {
  const { at } = tl
  const boss = (area, kind, dist, capText, capSub, pats, stay, extra) => {
    at(0, () => {
      dissolve()
      holding = true
      ov.cap = null
      ov.don = false
      for (const m of st().monsters) m.hp = 0
      warpParty(area)
      window.__bd.zoom(GIANT_ZOOM)
      // 보스 방은 붉은 색감 · 어두운 바닥이라 보스가 묻혔다 (2026-10-08 영상 확인) → 조금 더 밝게
      ov.bright = 1.5
    })
    at(1.2, () => faceBoss(kind, dist))
    at(0.35, () => {
      holding = false
      caption(capText, capSub)
      sfxCues.push({ t: vidSec() + 0.45, line: kind })
      zoomTo(1.0, 1.05, stay * 1000)
      if (extra) extra()
    })
    for (const [dt, ph] of pats) tl.push(tl.t + dt, () => bossPat(kind, ph))
  }
  at(0, () => {
    holding = true
    S().autopilot = true
    cue('boss')
  })
  if (final) return partFinal(tl, boss)
  boss(9, 3, 180, L('1막 도살자', '1막 술래 버섯왕'), L('돌진 · 회전 베기 · 갈고리', '돌진 · 회전 베기 · 잠자리채'), [[0.3, 1], [1.8, 2]], 5.4, () => {
    ov.title = { text: L('막 보스 넷', '놀이 넷'), sub: L('저마다의 보스 방 · 저마다의 패턴', '저마다의 술래 · 저마다의 규칙'), at: now() }
  })
  tl.push(tl.t + 1.8, () => ov.title && (ov.title.out = now()))
  // 경직 장면은 넣지 않는다 (2026-10-22 사용자: "보스 경직 · 즉사기는 영상으로 먼저 봐 버리면 게임의 흥미가 떨어진다")
  at(5.4, () => {})
  boss(18, 8, 190, L('2막 거미 여왕', '2막 여왕벌'), L('거미줄 부채 · 도약 · 새끼 부르기 · 독 안개', '꿀 부채 · 도약 · 꿀벌 부르기 · 꽃가루 안개'), [[0.3, 0], [1.9, 1]], 4.2)
  // 1편 끝: 여왕을 쓰러뜨린다 — 막을 끝냈다는 배너 · 퀘스트 알림이 뜨지 않게 이 방을 이미 잡은 방으로 적어 둔다 (bossDown 이 나지 않는다)
  at(3.4, () => {
    const s0 = st()
    if (!s0.killed.includes(s0.curArea)) s0.killed.push(s0.curArea)
    const q = s0.monsters.find((m) => m.kind === 8 && m.hp > 0)
    if (q) q.hp = 1
  })
  at(0.35, () => cue('win'))
  endHere(tl, 0.9)
  return tl.done()
}

/** 2편 첫 장면: 3막 보스 → 최종 보스 — 거대한 보스 장면이 썸네일이 된다 (2026-10-17 사용자: "영상에 3막 보스도 다시 추가해줘") */
function partFinal(tl, boss) {
  const { at } = tl
  boss(27, 12, 190, L('3막 관리인', '3막 진행요원 반장'), L('충격파 십자 · 내려찍기 · 방패병', '충격파 십자 · 내려찍기 · 진행요원 부르기'), [[0.3, 2], [2.3, 1]], 4.2)
  at(4.2, () => {})
  boss(34, 15, 210, L('최종 보스 — 심연의 군주', '최종 보스 — 파티 드래곤'), L('체력이 줄면 분노 — 광선 · 지옥불 · 그림자', '체력이 줄면 신이 난다 — 무지개 광선 · 축포 · 유령'), [[0.3, 4], [2.0, 3]], 4.6, () => {
    cue('rage')
    const lord = st().monsters.find((m) => m.kind === 15 && m.hp > 0)
    // 부른 보스(sum)로 바꾸지 않는다 — 게임은 부른 보스를 거대하게(4배) 그리지 않아 파티 드래곤이 작게 나왔다 (2026-10-09 사용자)
    if (lord) lord.hp = Math.round(lord.maxHp * 0.6)
  })
  tl.push(tl.t + 2.6, () => (snap = 'shot_boss' + (BRIGHT ? '_bright' : '')))
  // 쓰러뜨린다 → 느린 화면이 조금 보이고 끝 (다음 편으로)
  at(4.2, () => {
    const lord = st().monsters.find((m) => m.kind === 15 && m.hp > 0)
    if (lord) lord.hp = 1
    // 쓰러져도 엔딩 창이 열리지 않게 — 이 방을 이미 잡은 방으로 적어 둔다 (bossDown 이 나지 않는다 · 영상은 이어서 다음 편을 뜬다)
    const s0 = st()
    if (!s0.killed.includes(s0.curArea)) s0.killed.push(s0.curArea)
  })
  at(0.35, () => cue('win'))
  endHere(tl, 0.9)
  return tl.done()
}

/** 3편 방송 연동 (약 17초 — 말풍선 · !참여 · 후원 이벤트 · 큰 후원 예고 · !응원. 결과 알림 · 방해 효과는 뺐다 — 분량) */
function partStream(tl = timeline()) {
  const { at, every } = tl
  const t = { get v() { return tl.t } }
  const A = tl.A
  at(0, () => {
    dissolve()
    holding = true
    ov.cap = null
    S().autopilot = true
    for (const m of st().monsters) m.hp = 0
    warpParty(1)
    window.__bd.zoom(1)
  })
  at(1.2, () => {
    const spot = openSpot()
    if (spot) {
      st().players[0].x = spot.x
      st().players[0].y = spot.y
    }
    gatherBots()
  })
  at(0.3, () => {
    holding = false
    cue('hot', { act: 0 })
    ov.title = { text: '치지직 방송 연동', sub: '시청자가 함께 만드는 판', at: now() }
  })
  at(1.8, () => ov.title && (ov.title.out = now()))
  at(0.4, () => {
    ov.don = true
    caption('시청자 채팅이 말풍선으로', '괴물 머리 위에 — 욕 · 링크는 가려서')
    for (let i = 0; i < 4; i++) M.stream.fakeChat(false)
    spawn([0, 1, 2, 0], 50, 5, 12)
  })
  const cz = tl.t
  every(cz + 0.3, cz + 16, 0.35, () => M.stream.fakeChat(false))
  every(cz + 1, cz + 16, 1.0, () => alive() < 55 && spawn([0, 1, 2, 0], 18, 6, 12))
  A.push({ t: cz + 1.0, fn: () => M.stream.chat({ nick: '지나가던계란', text: '여기서 같이 해요 www.abc.com' }) })
  const JOIN = ['콩떡이', '밤톨계란', '국밥한그릇', '새벽두시', '고양이집사', '치즈볶이', '감자튀김', '달걀귀신']
  at(2.6, () => {
    caption('채팅에 !참여 — 괴물에 내 이름', '추첨으로 정예 · 우두머리 머리 위에 시청자 이름')
    elites()
    elites()
  })
  A.push({ t: t.v + 0.2, fn: () => JOIN.forEach((nick) => M.stream.chat({ nick, text: '!참여' })) })
  every(t.v + 0.4, t.v + 2.6, 0.4, () => (S().nameNextAt = 0))
  A.push({ t: t.v + 1.8, fn: () => { for (const v of S().vnames.values()) M.stream.chat({ nick: v.nick, text: '내가 이 괴물이다 ㅋㅋ' }) } })
  at(3.2, () => {
    caption('후원 금액마다 이벤트', L('좀비 떼', '괴물 떼') + ' · 시야 축소 · 정예 무리 · 중간보스 · 막 보스')
    M.stream.fakeDonation(1000)
    M.stream.fakeDonation(5000)
  })
  at(3.2, () => {
    caption('큰 후원은 3초 예고', '3 · 2 · 1 — 방송인이 준비할 틈')
    M.stream.fakeDonation(10000)
  })
  endHere(tl, 3.4)
  return tl.done()
}

/**
 * 2편 뒤 묶음 (약 10초 — 저주받은 상자 → 끝 카드).
 * ⚠ 2026-10-09 사용자: "트레일러에 도전의 문, 도전 놀이는 빼" — 도전의 문 · 도전 놀이 12단계 · 수호자 장면을 뺐다. 대기실 둘러보기 · 숙련도 전에 뺐다(분량)
 */
function partEndgame(tl = timeline()) {
  const { at, every } = tl
  // 저주받은 상자 (4막 들판 — 방송 연동에 이어서 녹이며)
  at(0, () => {
    dissolve()
    holding = true
    ov.cap = null
    // 방송 연동 장면의 후원 표 · 후원 효과 · 응원 아군은 여기까지 (이어 붙인 2편에서 다음 장면까지 따라왔다)
    ov.don = false
    for (const q of st().players) if (q.don) q.don.fill(0)
    st().allies = undefined
    for (const m of st().monsters) m.hp = 0
    S().autopilot = true
    S().renderer.setDebugZoom(0.74)
    ov.bright = 1.45
    warpParty(29)
    window.__bd.zoom(1)
  })
  at(1.3, () => {
    const spot = openSpot()
    const s = st()
    const p = s.players[0]
    if (spot) {
      p.x = spot.x
      p.y = spot.y
    }
    gatherBots()
    s.objects.push({ id: 990001, kind: 4, x: p.x + 50, y: p.y - 30, used: false, v: 1, t: -1 })
  })
  at(0.3, () => {
    holding = false
    cue('hot', { act: 3 })
    caption(L('저주받은 상자', '깜짝 상자'), '열면 괴물 물결 셋 — 다 막으면 희귀 이상이 꼭')
    zoomTo(1.0, 1.05, 5200)
  })
  const ch = tl.t
  // 물결마다 1.6초쯤 싸우다 쓰러뜨린다 (셋째 물결까지)
  every(ch + 1.6, ch + 5.0, 1.6, () => {
    for (const m of st().monsters) if (m.pack === 7000 + 990001 && m.hp > 0) m.hp = Math.min(m.hp, 1)
  })
  at(5.2, () => {})
  endCard(tl, 0, 700)
  return tl.done()
}

// ---------- 소리 (오프라인) ----------
function liteState(s) {
  return {
    phase: s.phase,
    phaseTimer: s.phaseTimer,
    mode: s.mode,
    // fx — 고기 바이올린의 캐논 소리가 격정 연주(FX_FREEAMMO)인지 본다 (sfx canon)
    players: s.players.map((p) => ({ x: p.x, y: p.y, alive: p.alive, weapon: p.weapon, char: p.char, fx: [...p.fx] })),
    // x · y — 곁의 괴물 옆 소리(sfx ambientVoice)가 가까운 괴물을 고른다
    monsters: s.monsters.map((m) => ({ hp: m.hp, st: m.st, kind: m.kind, maxHp: m.maxHp, x: m.x, y: m.y })),
  }
}

/**
 * 소리 없이 부르기만 받는 가짜 소리판 — 조각 앞의 몇 초를 "되풀이 제한 · 동시 음원 · 토큰"만 맞추려고 흘려 보낼 때 (소리는 안 만든다)
 */
function dummyAudio(getT) {
  const noop = new Proxy(function () {}, {
    get(_t, k) {
      if (k === 'value' || k === 'length' || k === 'duration' || k === 'numberOfChannels') return 0
      if (k === Symbol.toPrimitive) return () => 0
      return noop
    },
    apply: () => noop,
    set: () => true,
  })
  return new Proxy(
    {},
    {
      get(_t, k) {
        if (k === 'currentTime') return getT()
        if (k === 'state') return 'running'
        if (k === 'sampleRate') return 0
        return noop
      },
    },
  )
}

/** 게임의 소리판(sfx)을 오프라인 소리판에 옮긴 사본 — 되풀이 제한 시각 · 동시 음원 수를 가상 시각에 맞춘다 */
function cloneSfx(live, ctx, master, bgm, noise, clock) {
  const sx = Object.assign(Object.create(Object.getPrototypeOf(live)), live)
  Object.assign(sx, { ctx, master, bgmGain: bgm, noise, mutedFlag: false, busRef: new WeakMap(), live: 0, tokens: 36, tokenAt: 0, bgmTimer: 0, bgmOn: false, fighting: false, boss: 0, intensity: 0, lineBufs: new Map(), lineLoading: new Set(), verbIr: null, loadLine: () => {}, speak: () => {} })
  // 되풀이 제한의 시각(last… · kindVoice · nextIdle)을 비운다 — 살아 있는 게임에서 복사한 **실제 시각**(수십만 ms)이 그대로면
  // 가상 시각(0 부터)과 비교해 늘 "방금 냈다"가 되어 괴물 소리 · 맞는 소리 · 폭발 … 이 영상 내내 하나도 나지 않았다 (2026-09-24 사용자:
  // "trailer_hq 에서는 왜 몬스터 잡는데 몬스터 소리가 안 들려?")
  for (const k of Object.keys(sx)) if (/^last[A-Z]/.test(k) && k !== 'lastCountdownSec' && typeof sx[k] === 'number') sx[k] = -1e9
  sx.kindVoice = new Map()
  sx.nextIdle = 0
  sx.dropped = 0
  // 동시에 울리는 소리 수(live): 오프라인에서는 끝났다는 알림(onended)이 렌더링 때에야 와서 **줄지 않고 쌓이기만** 했다 —
  // 56 을 넘은 뒤로는 남(봇 · 괴물)의 소리가 모두 빠졌다. 소리마다 가상 시각으로 끝(0.45초 뒤)을 적어 두고 단서마다 센다
  const ends = []
  const fin0 = sx.finish
  sx.finish = function (src, chain, bus, counted) {
    fin0.call(this, src, chain, bus, false)
    if (counted) {
      ends.push(clock() + 0.45)
      this.live = ends.length
    }
  }
  // 계측: 괴물 소리가 실제로 몇 번 났나
  const meter = { voiced: 0, asked: 0 }
  const voice0 = sx.voice
  sx.voice = function (...a) {
    meter.asked++
    const lv = this.lastVoice
    const lb = this.lastBossRoar
    voice0.apply(this, a)
    if (this.lastVoice !== lv || this.lastBossRoar !== lb) meter.voiced++
  }
  return { sx, ends, meter }
}

/**
 * 영상 소리 (2026-09-25 사용자 고른 개선 13 — "영상 한 편의 소리만 10분쯤 걸린다"): 효과음을 **CPU 수만큼 시간 조각으로 나눠 동시에** 그린다.
 * 조각마다 앞 2.5초를 가짜 소리판으로 흘려 되풀이 제한 · 동시 음원 · 토큰을 한 번에 그릴 때와 같게 맞춘 뒤 제 몫만 그린다.
 * 조각을 더한 뒤 마지막 한 번에 배경음 · 보스 대사를 얹고 압축기(게임과 같은 값)를 지난다 — 섞은 뒤 압축하므로 한 번에 그린 것과 같은 소리.
 */
async function renderAudio(durSec) {
  const live = S().sfx
  const rate = 48000
  const len = Math.ceil(rate * durSec)
  const t0 = performance.now()
  const noise = new AudioBuffer({ length: rate, sampleRate: rate, numberOfChannels: 1 })
  {
    const d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  const pn = performance.now
  let fakeT = 0
  // ---- 효과음 조각들
  const K = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1))
  const WARM = 2.5
  const TAIL = 4
  const cues = sfxCues.filter((c) => c.line === undefined)
  const chunks = []
  let voiced = 0
  let asked = 0
  let dropped = 0
  for (let k = 0; k < K; k++) {
    const a = (durSec * k) / K
    const b = (durSec * (k + 1)) / K
    const off = new OfflineAudioContext(2, Math.ceil(rate * (b - a + TAIL)), rate)
    const proxy = new Proxy(off, {
      get(tg, key) {
        if (key === 'currentTime') return fakeT - a
        if (key === 'state') return 'running'
        const v = Reflect.get(tg, key)
        return typeof v === 'function' ? v.bind(tg) : v
      },
    })
    const master = off.createGain()
    master.gain.value = 0.8
    master.connect(off.destination)
    // 보스를 잡을 때의 승리음(bossWin)은 효과음 흐름에서 배경음 줄로 나간다 — 조각에도 진짜 줄이 있어야 한다
    const cbgm = off.createGain()
    cbgm.gain.value = 0.5
    cbgm.connect(master)
    const dummy = dummyAudio(() => fakeT - a)
    const { sx, ends, meter } = cloneSfx(live, dummy, dummy.createGain(), dummy.createGain(), noise, () => fakeT)
    for (const c of cues) {
      if (c.t < a - WARM) continue
      if (c.t >= b) break
      // 앞 몇 초는 가짜로 (제한만 맞춘다) · 제 몫은 진짜 소리판에
      const real = c.t >= a
      sx.ctx = real ? proxy : dummy
      sx.master = real ? master : dummy.createGain()
      sx.bgmGain = real ? cbgm : dummy.createGain()
      fakeT = c.t
      performance.now = () => c.t * 1000
      while (ends.length && ends[0] <= c.t) ends.shift()
      sx.live = ends.length
      try {
        if (c.donate !== undefined) sx.donate(c.donate)
        else if (c.count !== undefined) sx.countTick(c.count)
        else sx.onEvents(c.ev, c.st, c.lp)
      } catch (e) {
        log.push('소리 ' + e)
      }
      if (!real) {
        // 가짜 구간의 계측은 세지 않는다 (앞 조각이 이미 셌다)
        meter.voiced = 0
        meter.asked = 0
        sx.dropped = 0
      }
    }
    performance.now = pn
    voiced += meter.voiced
    asked += meter.asked
    dropped += sx.dropped ?? 0
    chunks.push({ a, off })
  }
  // ---- 배경음 · 보스 대사: 조각들과 **같이** 그린다 (따로 한 판 — 압축은 마지막에 한 번)
  const mctx = new OfflineAudioContext(2, len, rate)
  const master = mctx.createGain()
  master.gain.value = 0.8
  master.connect(mctx.destination)
  const bgm = mctx.createGain()
  // 배경음 (2026-09-24 사용자: "효과음만 있으니 허전하다 — 어둡고 무서운 배경음"): 효과음 1,500여 개 사이에서 들리게 0.2 → 0.5 (약 +8dB)
  bgm.gain.value = 0.5
  bgm.connect(master)
  const fproxy = new Proxy(mctx, {
    get(tg, key) {
      if (key === 'currentTime') return fakeT
      if (key === 'state') return 'running'
      const v = Reflect.get(tg, key)
      return typeof v === 'function' ? v.bind(tg) : v
    },
  })
  const { sx } = cloneSfx(live, fproxy, master, bgm, noise, () => fakeT)
  // 배경음: 단서 사이마다 이어서 깐다
  const songs = []
  const segs = music.map((m, i) => ({ ...m, to: music[i + 1]?.t ?? durSec }))
  for (const s of segs) {
    if (s.kind === 'win') {
      fakeT = s.t
      sx.bossWin()
    }
    sx.boss = s.kind === 'boss' ? 1 : s.kind === 'rage' ? 2 : 0
    // 막 · 마을마다 곡 (2026-10-08 퀄리티 2차 4단계 — 복사한 sfx 는 처음이 '마을' 이라 던전 장면에도 마을 곡이 깔릴 뻔했다)
    sx.musicTown = !!s.town
    sx.musicAct = s.act ?? 0
    sx.ending = false
    sx.intensity = s.kind === 'hot' || s.kind === 'boss' || s.kind === 'rage' ? 1 : s.kind === 'win' ? 0.4 : 0
    // 게임과 같은 고르기(sfx.bgmNow) · 곡이 바뀌면 1.2초 엇바꾼다
    sx.bgmStyle = s.style ?? (BRIGHT ? 'bright' : 'dark')
    sx.fighting = s.kind === 'hot'
    const name = sx.bgmNow().music
    const prev = songs[songs.length - 1]
    if (prev?.name === name) prev.to = s.to
    else songs.push({ name, t: s.t, to: s.to })
  }
  for (const q of songs) {
    const src = mctx.createBufferSource()
    src.buffer = await mctx.decodeAudioData(await (await fetch(`/bedorage-rpg/music/${q.name}.ogg`)).arrayBuffer())
    src.loop = true
    const g = mctx.createGain()
    g.gain.setValueAtTime(0, q.t)
    g.gain.linearRampToValueAtTime(1, q.t + 1.2)
    g.gain.setValueAtTime(1, Math.max(q.t + 1.2, q.to))
    g.gain.linearRampToValueAtTime(0, Math.max(q.t + 1.2, q.to) + 1.2)
    src.connect(g).connect(bgm)
    src.start(q.t)
    src.stop(Math.max(q.t + 1.2, q.to) + 1.3)
  }
  const monEv = sfxCues.reduce((n, c) => n + (c.ev ?? []).filter((e) => e.type === 'mdeath' || e.type === 'wake' || e.type === 'windup').length, 0)
  log.push(`괴물 소리 ${voiced}번 / 부름 ${asked} (괴물 깸 · 공격 · 쓰러짐 단서 ${monEv}) · 빠진 소리 ${dropped}`)
  // 처음 10초에 무슨 소리가 몰렸나 (초반이 정신없다는 말을 잴 때)
  const head = {}
  for (const c of sfxCues) if (c.t < 10) for (const e of c.ev ?? []) head[e.type] = (head[e.type] ?? 0) + 1
  log.push(`처음 10초 소리 단서 ${Object.entries(head).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
  // 보스 대사 — 게임과 **같은 가공**(sfx.bossLine — 음 내리기 · 겹치기 · 메아리 · 긴 잔향)으로.
  // 보스 목소리 영상은 즉사기 순간에, 소개 영상은 보스가 나올 때(2026-09-24 사용자: "즉사기는 쓰지 않지만 보스 나왔을 때 각 보스의
  // 대사 일부분이 들리도록" — lineCue). 소리 파일은 게임이 싣는 것(public/voice — tools/bossvoice.ps1)
  {
    let n = 0
    for (const k of [3, 8, 12, 15]) {
      try {
        // 밝은 판은 밝은 대사(boss_<번호>_b.wav) — sfx.lineKey 처럼 1000 을 더한 칸에
        const res = await fetch(`/bedorage-rpg/voice/boss_${k}${BRIGHT ? '_b' : ''}.wav?${Date.now()}`)
        if (res.ok) sx.lineBufs.set(k + (BRIGHT ? 1000 : 0), await mctx.decodeAudioData(await res.arrayBuffer()))
        // 등장 대사 (2026-10-22 — sfx.lineKey 처럼 2000 을 더한 칸)
        const ri = await fetch(`/bedorage-rpg/voice/boss_${k}_in${BRIGHT ? '_b' : ''}.wav?${Date.now()}`)
        if (ri.ok) sx.lineBufs.set(k + (BRIGHT ? 1000 : 0) + 2000, await mctx.decodeAudioData(await ri.arrayBuffer()))
      } catch (e) {
        log.push(`목소리 ${k} ` + e)
      }
    }
    for (const c of sfxCues) {
      if (c.line !== undefined) {
        fakeT = c.t
        if (sx.bossLine(c.line)) n++
      }
      for (const e of ULT ? c.ev ?? [] : []) {
        if (e.type !== 'bossUlt') continue
        fakeT = c.t + 0.1
        if (sx.bossLine(e.kind)) n++
      }
      for (const e of c.ev ?? []) {
        if (e.type !== 'bossCut') continue
        fakeT = c.t + 0.1
        if (sx.bossLine(e.kind, true)) n++
      }
    }
    log.push(`보스 목소리 ${n}번 (소리 파일 ${sx.lineBufs.size}개)`)
  }
  const bufs = await Promise.all([...chunks.map((c) => c.off.startRendering()), mctx.startRendering()])
  const t1 = performance.now()
  // ---- 더하기 (조각은 제 자리에 · 배경음은 처음부터)
  const mix = new OfflineAudioContext(2, len, rate)
  const sum = mix.createBuffer(2, len, rate)
  bufs.forEach((buf, k) => {
    const at = k < chunks.length ? Math.round(chunks[k].a * rate) : 0
    for (let ch = 0; ch < 2; ch++) {
      const dst = sum.getChannelData(ch)
      const src = buf.getChannelData(ch)
      const n = Math.min(src.length, len - at)
      for (let i = 0; i < n; i++) dst[at + i] += src[i]
    }
  })
  // 조각 경계 확인: 경계 앞뒤 0.25초의 소리 크기가 전체 평균에 견주어 비지 않았나 (이어 붙인 자리가 뚝 끊기면 여기서 드러난다)
  {
    const d = sum.getChannelData(0)
    const rms = (from, to) => {
      let q = 0
      const i0 = Math.max(0, Math.floor(from * rate))
      const i1 = Math.min(d.length, Math.floor(to * rate))
      for (let i = i0; i < i1; i++) q += d[i] * d[i]
      return Math.sqrt(q / Math.max(1, i1 - i0))
    }
    const all = rms(0, durSec)
    const at = chunks.slice(1).map((c) => rms(c.a - 0.25, c.a + 0.25) / (all || 1))
    log.push(`조각 경계 소리 크기(평균 대비) ${at.map((v) => v.toFixed(2)).join(' · ')}`)
  }
  // ---- 마지막 한 번: 더한 것 → 압축기(게임과 같은 값) → 끝에서 옅어진다
  const comp = mix.createDynamicsCompressor()
  comp.threshold.value = -14
  comp.knee.value = 18
  comp.ratio.value = 6
  comp.attack.value = 0.003
  comp.release.value = 0.16
  const out = mix.createGain()
  comp.connect(out)
  out.connect(mix.destination)
  const fx = mix.createBufferSource()
  fx.buffer = sum
  fx.connect(comp)
  fx.start(0)
  out.gain.setValueAtTime(1, Math.max(0, durSec - 1.8))
  out.gain.linearRampToValueAtTime(0, durSec)
  const res = await mix.startRendering()
  log.push(`소리 그리기 ${((performance.now() - t0) / 1000).toFixed(1)}초 (효과음 조각 ${K}개 + 배경음 동시에 ${((t1 - t0) / 1000).toFixed(1)}초)`)
  return res
}

async function encodeAudio(buf) {
  const chunks = []
  let head = null
  const ae = new AudioEncoder({
    output: (c, meta) => {
      const b = new Uint8Array(c.byteLength)
      c.copyTo(b)
      chunks.push({ data: b, ts: c.timestamp })
      if (!head && meta?.decoderConfig?.description) head = new Uint8Array(meta.decoderConfig.description)
    },
    error: (e) => log.push('소리 인코더 ' + e),
  })
  ae.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 })
  const L = buf.getChannelData(0)
  const R = buf.getChannelData(1)
  for (let o = 0; o < L.length; o += 48000) {
    const n = Math.min(48000, L.length - o)
    const data = new Float32Array(n * 2)
    data.set(L.subarray(o, o + n), 0)
    data.set(R.subarray(o, o + n), n)
    ae.encode(new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((o / 48000) * 1e6), data }))
  }
  await ae.flush()
  ae.close()
  const ok = head && head.length >= 19 && new TextDecoder().decode(head.subarray(0, 8)) === 'OpusHead'
  return { chunks, head: ok ? head : opusHead() }
}

// ---------- 녹화 ----------
/** 진단: 영상 없이 첫 sec 초를 돌며 장면별 상태를 모은다 (까만 장면 찾기) */
let diag = null
// ---------- 여는 장면: 캐릭터 고르는 화면 (2026-09-24 사용자: "처음에 마을에서 시작하지 말고, 12 캐릭터 고르는 화면부터") ----------
/**
 * 로비의 모닥불 장면(3D — 발판 위의 12명)을 화면 가득 담아, 한 사람씩 불 앞으로 나오게 하며 이름 · 역할 · 무기를 자막으로.
 * 마지막은 철면란(주인공). 영상에 담은 뒤 방을 만들어(봇 채우기) 판을 연다 — 그동안은 영상에 넣지 않는다.
 * 돌려주는 값: 담았나 (로비가 아니면 false — 이미 판 안에서 부르면 예전처럼 마을부터)
 */
async function lobbyPhase(ve) {
  const L = window.__lobby
  const bf = L?.bonfire
  const cv = document.querySelector('#bonfire')
  if (!bf || !cv) return false
  M.chars = await sameModule('/src/core/characters.ts')
  M.weapons = await sameModule('/src/core/weapons.ts')
  // 로비는 지난 분위기를 기억한다 — 모닥불 장면도 뜨는 분위기로 (방 만들기 창의 분위기는 startGameFromLobby 가 고른다)
  ;(await sameModule('/src/game/skin.ts')).setSkin(BRIGHT ? 'bright' : 'dark')
  const { CHARACTERS, PLAYABLE, ROLE_INFO } = M.chars
  const { WEAPONS } = M.weapons
  // 무대를 화면 가득 (오른쪽 패널 · 아래 카드 자리를 비우지 않는다 — 영상에는 캔버스만 담는다)
  // 발판 무대는 위쪽 3/4 에 — 불 앞으로 걸어 나온 사람(카메라 쪽)이 아래에서 잘리지 않게
  bf.frame = () => ({ x0: cv.clientWidth * 0.03, x1: cv.clientWidth * 0.97, y0: cv.clientHeight * 0.01, y1: cv.clientHeight * 0.8 })
  bf.renderer.setPixelRatio(1)
  bf.resize()
  const realNow = performance.now.bind(performance)
  vt = realNow()
  performance.now = () => vt
  bf.last = vt
  // 첫 장이 영상의 썸네일이 된다 (2026-10-17 사용자: "첫 장면이 썸네일이 돼서 적절치 않아") — 검은 데서 · 섬광에서 열지 않고
  // 제목이 이미 다 박힌 모닥불 장으로 시작한다
  Object.assign(ov, { don: false, title: null, cap: null, end: null, xfade: null, fade: { a: 0, from: 0, to: 0, at: vt, dur: 1 }, flash: { a: 0, at: 0 }, zoom: { from: 1, to: 1, at: vt, dur: 1 } })
  // 넷만 눌러 본다 (2026-09-24 사용자: "12개를 모두 클릭할 필요는 없다 — 침착란 · 단군란 · 매직란 · 철면란만")
  const order = ['chim', 'dangun', 'magic', 'cheolmyeon'].filter((id) => PLAYABLE.includes(id))
  bf.select(null)
  const A = []
  const at = (t, fn) => A.push({ t, fn })
  at(0, () => {
    cue('calm')
    zoomTo(1.1, 1.0, 5000)
    ov.title = { logo: REL === 4 ? (BRIGHT ? 'b' : 'd') : null, text: '배도라지 알PG', sub: BRIGHT ? '계란이 된 배도라지 크루의 놀이 섬 슈팅 RPG' : '계란이 된 배도라지 크루의 쿼터뷰 슈팅 RPG', at: now() - 1300 }
  })
  at(1.6, () => (ov.title.out = now()))
  at(1.9, () => caption('배도라지 크루 12명', '탱커 3 · 딜러 6 · 힐러 3 — 누구로 떠날까'))
  // 한 사람 1.05초 — 0.72초로는 불 앞에 다 나오기 전에 다음 사람으로 넘어갔다
  const STEP = 1.05
  order.forEach((id, i) => {
    at(2.5 + i * STEP, () => {
      const c = CHARACTERS[id]
      bf.select(id)
      caption(c.name, `${ROLE_INFO[c.role].name} · ${WEAPONS[c.weapon].name}`)
    })
  })
  // 끝은 검게 닫지 않는다 — 마을 장면(partTown)이 이 장을 녹이며 연다
  const end = 2.5 + order.length * STEP + 0.3
  const t0 = vt
  let ai = 0
  for (let i = 0; i < FPS * 30; i++) {
    vt += 1000 / FPS
    const sec = (vt - t0) / 1000
    while (ai < A.length && A[ai].t <= sec) A[ai++].fn()
    if (sec > end) break
    bf.loop()
    cancelAnimationFrame(bf.raf)
    g.fillStyle = '#000'
    g.fillRect(0, 0, W, H)
    const z = ov.zoom
    const k = z.from + (z.to - z.from) * ease((now() - z.at) / z.dur)
    const s = Math.max(W / cv.width, H / cv.height) * k
    g.filter = BRIGHT ? 'none' : 'brightness(1.3)'
    g.drawImage(cv, (W - cv.width * s) / 2, (H - cv.height * s) / 2, cv.width * s, cv.height * s)
    g.filter = 'none'
    drawOverlay()
    const vf = new VideoFrame(out, { timestamp: Math.round((vid * 1e6) / FPS), duration: Math.round(1e6 / FPS) })
    ve.encode(vf, { keyFrame: vid % (FPS * 2) === 0 })
    vf.close()
    vid++
    if (ve.encodeQueueSize > 8) await ve.flush()
  }
  performance.now = realNow
  ov.cap = null
  ov.title = null
  log.push(`로비 ${vidSec().toFixed(1)}초 (캔버스 ${cv.width}×${cv.height})`)
  return true
}

/** 로비에서 방을 만들고(봇 채우기) 판을 연다 — 진짜 시간으로 기다린다 (영상에는 넣지 않는다) */
async function startGameFromLobby() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const btn = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t)
  // 패치 플레이 영상은 SMG 단군란 — 초당 12발(소총의 두 배)이라 히트마커가 쉬지 않는다 (2026-10-24 사용자: "침착란은 공속이 느려 끊겨 보인다" →
  // 주펄란으로 뜬 뒤 "캐릭터만 단군란으로"). 단군란은 소음기 특성이라 총소리가 작다 — 맞히는 소리 · 처치 소리는 그대로
  window.__lobby?.selectChar?.(P24 ? 'dangun' : 'cheolmyeon')
  // 파티: 나 철면란(탱커) · 딜러 침착란 · 단군란 · 힐러 매직란 (2026-09-24 사용자)
  // 패치 플레이 영상의 동료: 철면란(고기 바이올린) · 주펄란(SMG 힐러) · 침착란(소총) — 2026-10-24 사용자: "봇을 추가해서 4개의 캐릭터가 전투"
  // 시점 · 모드 영상(TPPV)은 철면란 대신 원거리 딜러 기열란(소총) — 2026-10-25 사용자: "철면란 빼고 다른 원거리 딜러 · 초반 소리가 겹쳐 정신없다"(고기 바이올린 선율)
  if (window.__lobby) window.__lobby.botChars = P24 ? [TPPV ? 'giyeol' : 'cheolmyeon', 'jupeol', 'chim'] : BOT_CHARS
  btn('게임 만들기')?.click()
  await sleep(700)
  // 로비는 지난 분위기를 기억한다 — 🌙 판을 뜰 때도 직접 고른다 (2026-10-17 패치 플레이 영상 두 벌)
  document.querySelector(`#seg-skin button[data-v="${BRIGHT ? 'bright' : 'dark'}"]`)?.click()
  await sleep(200)
  btn('만들기')?.click()
  await sleep(1600)
  // 봇 채우기
  const cb = document.querySelector('input[type=checkbox]')
  if (cb && !cb.checked) cb.click()
  await sleep(900)
  btn('▶ 게임 시작')?.click()
  for (let k = 0; k < 160 && !(window.__session && window.__bd?.phase?.() === 'playing'); k++) await sleep(250)
  // 마을 준비 (셰이더 · 바닥 · 모델)
  await sleep(4500)
  log.push('판 ' + (window.__bd?.phase?.() ?? '없음'))
}

/** 개발 서버는 고친 파일을 ?t= 꼬리표가 붙은 주소로 준다 — 게임이 쓰는 그 사본을 불러야 판에 닿는다 */
async function sameModule(path) {
  const url = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes(path)).sort((a, b) => b.length - a.length)[0]
  return import(url ?? '/bedorage-rpg' + path)
}

export async function start(opts = {}) {
  if (running) return 'already'
  running = true
  log = []
  music = []
  sfxCues = []
  vid = 0
  holding = false
  snap = null
  saves.length = 0
  M = {
    dungeon: await import('/bedorage-rpg/src/core/dungeon.ts'),
    world: await import('/bedorage-rpg/src/core/world.ts'),
    items: await import('/bedorage-rpg/src/core/items.ts'),
    rng: await import('/bedorage-rpg/src/core/rng.ts'),
    // 개발 서버는 고친 파일을 ?t= 꼬리표가 붙은 주소로 준다 — 게임이 쓰는 그 사본을 불러야 시험 후원이 판에 닿는다
    stream: (await sameModule('/src/game/stream.ts')).stream,
    // 영상에 그리는 후원 표 (금액표 · 원 표기)
    streamMod: await sameModule('/src/game/stream.ts'),
    // 보스 방으로 옮기기(warpPlayer)는 게임이 쓰는 sim 사본이어야 한다 (모듈 안 상태 — 묶인 지역 · 소환 대기열)
    sim: await sameModule('/src/core/sim.ts'),
    chars: await sameModule('/src/core/characters.ts'),
    skills: await sameModule('/src/core/skills.ts'),
    settings: await sameModule('/src/ui/settings.ts'),
    m3d: await sameModule('/src/render3d/monsters3d.ts'),
    monsters: await sameModule('/src/core/monsters.ts'),
    weapons: await sameModule('/src/core/weapons.ts'),
    input: await sameModule('/src/core/input.ts'),
    c3d: await sameModule('/src/render3d/character3d.ts'),
    sky: await sameModule('/src/render3d/sky.ts'),
  }
  out = document.createElement('canvas')
  out.width = W
  out.height = H
  g = out.getContext('2d')
  prev = document.createElement('canvas')
  prev.width = W
  prev.height = H
  pg = prev.getContext('2d')
  await document.fonts?.ready
  // 영상은 **두 벌**을 한 번에 뜬다 (2026-09-24 사용자: "화질 괜찮은 버전도 만들고, 낮춘 버전으로 해서 2개를 항상"):
  //  trailer.webm    — 게시판용(파일당 40 MB): 720 후보 셋 중 **38 MB 안에서 가장 큰 것**.
  //                    VP8 은 비트레이트를 지키지 못한다 — 2초마다 키 프레임(1080 한 장 수백 KB)과 파티클 많은 화면이 바닥을 올려
  //                    1.9 · 2.4 Mbps 가 1분 37초에 44.5 · 45.9 MB 였다 → 키 프레임 8초마다 · 720 후보를 더해 뜬 뒤에 크기로 고른다
  //  trailer_hq.webm — 고화질: 1080 · 가변 16 Mbps · 키 2초 (크기는 상관없다)
  // 같은 장을 인코더 넷에 넣는다 — 게임을 한 번만 돌린다. 소리는 한 번 만들어 모두에 붙인다
  // 두 편을 한 글에 올리려면(게시판 글 하나 50 MB) 편마다 20 MB 안으로 — start({ lowMax: 20_000_000 }) (예전 네 편은 12 MB)
  let LOW_MAX = opts.lowMax ?? 38_000_000
  // 영상 종류: 소개 영상(trailer) · 보스 목소리(boss_voice — 즉사기 넷 + 대사 목소리, TTS 는 소개 영상에 넣지 않는다)
  ULT = opts.mode === 'ult'
  NOTES = opts.mode === 'notes'
  P24 = opts.mode === 'patch24'
  MODES = P24 && !!opts.modes
  REL = P24 ? Math.max(0, Math.min(4, opts.rel | 0)) : 0
  TPPV = P24 && (!!opts.tppv || REL > 0)
  FPS = opts.fps ?? (P24 ? 60 : 30)
  perFrame = null
  // 밝은 분위기 영상: 로비 모닥불 · 방 만들기 · 판 모두 밝게 (분위기는 방 설정 — 방 만들기 창에서 '밝게' 를 누른다)
  // 2026-10-08 사용자: "트레일러는 이제 철면수심전용 버전에서만 만들어" — 기본이 밝은 분위기 (공포스러움은 skin: 'dark' 일 때만)
  BRIGHT = opts.skin !== 'dark'
  if (BRIGHT) {
    try {
      localStorage.setItem('brpg.skin', 'bright')
    } catch {}
    ;(await sameModule('/src/game/skin.ts')).setSkin('bright')
  }
  PART = Math.max(1, Math.min(3, opts.part ?? 1))
  // 트레일러 1편은 캐릭터 고르는 화면(모닥불 앞 12명)부터 — 처음 보는 사람용
  SELECT = REL === 1 || REL === 4 || (!ULT && !NOTES && !P24 && PART !== 2 && opts.select !== false)
  // 패치 플레이 영상 (2026-10-17 사용자: "트레일러 영상도 이제 이름을 패치 플레이 영상으로 · 어두운 버전 · 철면수심 버전 2개 다") — patch1_dark · patch1_bright …
  const BASE = ULT ? 'boss_voice' + (BRIGHT ? '_bright' : '') : `${PART === 3 ? 'intro' : 'patch' + PART}_${BRIGHT ? 'bright' : 'dark'}`
  // 한 편 소개(part 3 · 49초)는 새 사이트 한도(파일당 20 MB) 안에서 — 2026-10-22 계측: 3.6 → 21.7 MB · 3.1 → 18.9 MB · 2.6 → 16.1 MB
  const RATES = PART === 3 ? [3_600_000, 3_100_000, 2_600_000] : [opts.bitrate ?? 3_000_000, 2_200_000, 1_500_000]
  if (PART === 3 && !opts.lowMax) LOW_MAX = 19_500_000
  // 패치 영상은 고화질 한 벌만 (1080 · 가변 24 Mbps · 키 2초)
  // 10월 23일 이후 패치 영상: 공지용 720(20 MB 안 — 셋 중 가장 큰 것) + 고화질 1080
  if (P24 && !opts.lowMax) LOW_MAX = 19_500_000
  // 새로 올리는 곳: 11 ~ 40 MB 는 11 MB 로 자동 변환(화질 손실)된다 — 11 MB 안에서 가장 큰 것
  if (REL && !opts.lowMax) LOW_MAX = REL === 4 ? 38_000_000 : 10_900_000 // 한 편짜리(REL 4)는 네이버 카페 — 파일당 40 MB
  const P24NAME = REL ? (REL === 4 ? 'trailer_final' : `trailer${REL}_${['', 'intro', 'together', 'world'][REL]}`) : TPPV ? 'patch_1025_views' : MODES ? 'patch_1024_modes' : 'patch_1024_play'
  const encs = P24
    ? [
        // 720p60 은 20 MB 안에서 가장 큰 것 · 고화질은 1080p60 VP9 고비트레이트(용량 상관없이 — 사용자) — VP9 를 못 쓰면 VP8 40 Mbps
        // 모드 영상은 🌙 장면이 압축이 안 돼 1.9 Mbps 도 23.5 MB 였다 — 더 낮은 후보까지
        // 모드 영상은 🌙 장면이 압축이 안 돼 VP8 은 비트레이트를 낮춰도 22 MB 였다 → 720 도 VP9
        // 트레일러는 11 MB 안에서 가장 큰 것 — 짧은 편(30초)은 3 Mbps 까지 쓴다
        ...(REL === 4 ? [3_100_000, 2_700_000, 2_400_000, 2_100_000] : REL ? [3_000_000, 2_600_000, 2_300_000, 2_000_000, 1_700_000] : MODES || TPPV ? [2_000_000, 1_600_000, 1_300_000] : [3_000_000, 2_400_000, 1_900_000]).map((bitrate) => ({ name: P24NAME, ...(MODES || TPPV ? { codec: 'vp09.00.40.08' } : {}), w: 1280, h: 720, bitrate, mode: 'constant', low: true, key: FPS * 8, chunks: [] })),
        (await VideoEncoder.isConfigSupported({ codec: 'vp09.00.41.08', width: W, height: H, bitrate: 24_000_000, framerate: FPS })).supported
          ? { name: P24NAME + '_hq', codec: 'vp09.00.41.08', w: W, h: H, bitrate: opts.hqBitrate ?? 24_000_000, mode: 'variable', low: false, key: FPS * 2, chunks: [] }
          : { name: P24NAME + '_hq', w: W, h: H, bitrate: opts.hqBitrate ?? 40_000_000, mode: 'variable', low: false, key: FPS * 2, chunks: [] },
      ]
    : NOTES ? [{ name: BRIGHT ? 'patchnote' : 'patchnote_dark', w: W, h: H, bitrate: opts.hqBitrate ?? 24_000_000, mode: 'variable', low: false, key: FPS * 2, chunks: [] }] : [
    // 2026-09-24 계측(1분 37초): 1080 2.2 Mbps → 42.5 MB(넘침) · 720 2.2 → 28.6 · 720 1.5 → 22.9 — 1080 은 게시판에 못 맞춘다 → 720 셋
    ...RATES.map((bitrate) => ({ name: BASE, w: 1280, h: 720, bitrate, mode: 'constant', low: true, key: FPS * 8, chunks: [] })),
    { name: BASE + '_hq', w: W, h: H, bitrate: opts.hqBitrate ?? 16_000_000, mode: 'variable', low: false, key: FPS * 2, chunks: [] },
  ]
  // 720 후보에 넣을 작은 장
  const small = document.createElement('canvas')
  small.width = 1280
  small.height = 720
  const sg = small.getContext('2d')
  for (const e of encs) {
    e.enc = new VideoEncoder({
      output: (c) => {
        const b = new Uint8Array(c.byteLength)
        c.copyTo(b)
        e.chunks.push({ data: b, ts: c.timestamp, key: c.type === 'key' })
      },
      error: (err) => log.push(`영상 인코더(${e.name}) ` + err),
    })
    e.enc.configure({ codec: e.codec ?? 'vp8', width: e.w, height: e.h, bitrate: e.bitrate, bitrateMode: e.mode, framerate: FPS })
    e.n = 0
  }
  // 인코더 하나처럼 쓴다 (로비 장면 · 게임 장면이 같은 것을 부른다). 키 프레임은 인코더마다 제 간격으로
  const ve = {
    encode: (vf) => {
      let sf = null
      for (const e of encs) {
        const keyFrame = e.n++ % e.key === 0
        if (e.w === W) {
          e.enc.encode(vf, { keyFrame })
          continue
        }
        if (!sf) {
          sg.drawImage(out, 0, 0, small.width, small.height)
          sf = new VideoFrame(small, { timestamp: vf.timestamp, duration: vf.duration })
        }
        e.enc.encode(sf, { keyFrame })
      }
      sf?.close()
    },
    flush: () => Promise.all(encs.map((e) => e.enc.flush())),
    get encodeQueueSize() {
      return Math.max(...encs.map((e) => e.enc.encodeQueueSize))
    },
    close: () => {
      for (const e of encs) e.enc.close()
    },
  }
  const chunks = encs[0].chunks

  await loadPics()
  // 여는 장면: 캐릭터 고르는 화면 — 로비에서 부르면 모닥불 장면을 담고 방을 만들어 판을 연다
  Object.defineProperty(window, 'devicePixelRatio', { get: () => 1, configurable: true })
  // 패치 영상은 게임 그대로의 HUD 크기 (보통) — 소개 영상은 작게
  localStorage.setItem('brpg.hud', NOTES || P24 ? 'normal' : 'tiny')
  if (NOTES)
    for (const f of SLIDE_FILES) {
      const img = new Image()
      // 🌙 판은 🌙 스크린샷 (SHOT_SKIN=dark SHOT_SUFFIX=_dark node tools/patchshots.mjs)
      img.src = `/bedorage-rpg/docs/img/${NOTES_DIR}/${f}${BRIGHT ? '' : '_dark'}.png`
      await img.decode().then(() => (SLIDES[f] = img), () => log.push('사진 없음 ' + f))
    }
  // 고르는 화면은 1편에만 — 다른 편은 로비에서 부르면 판만 연다 (이미 판 안이면 그대로 이어서)
  if (!S()) {
    // 2026-10-17: 1편은 다시 고르는 화면 → 마을로 연다(사용자: "첫 장면이 썸네일이 돼서 적절치 않아 · 캐릭터 선택 및 마을 장면도") — 끄려면 start({ select: false })
    if (!SELECT) await startGameFromLobby()
    else if (await lobbyPhase(ve)) await startGameFromLobby()
  }
  if (!S()) {
    log.push('판이 없다 — 로비나 판 안에서 부를 것')
    running = false
    return log
  }
  const sess = S()
  // 창 없는 크롬은 가둔 마우스를 가끔 스스로 놓는다 — 게임은 Esc 로 알고 메뉴를 열어 끝까지 덮였다 (2026-12-25). 영상에서는 가두지 않는다
  sess.input.lockPointer = () => {}
  // 1080 게임 화면 · HUD 작게 (2026-09-24 사용자: "소개 영상에서 HUD 크기를 작게, 1080 해상도로 된 게임 화면을 캡쳐") —
  // 전에는 미리보기 창 크기(1280 안팎)로 그린 화면을 1920×1080 으로 늘려 HUD 가 크고 3D 가 흐릿했다.
  // 창(미리보기의 크기 흉내)을 1920×1080 으로 두고 · 화면 배율 1 · HUD '작게'(논리 2258×1270 을 0.85 배로 보임) · 화질 높게
  // → 3D · HUD 캔버스가 1920×1080 그대로 = 늘리지 않고 담는다
  if (innerWidth !== W || innerHeight !== H) log.push(`⚠ 창 ${innerWidth}×${innerHeight} — ${W}×${H} 여야 1080 으로 뜬다 (미리보기 창 크기를 맞출 것)`)
  sess.applyGfx('high')
  sess.fit()
  const glc0 = [...document.querySelectorAll('.game-stage canvas')].filter((c) => c.width > 0)
  log.push('캔버스 ' + glc0.map((c) => `${c.width}×${c.height}`).join(' · '))
  // 영상에 나오는 괴물의 실사 모델을 먼저 받아 굽는다 — 녹화 도중 처음 나오면 도형 모습에서 실사로 한순간 바뀌어 튀어 보였다
  // 들판 떼 · 막 보스 넷과 그 부하(새끼 거미 · 방패병 · 그림자) · 포격 악마 · 총잡이 넷(v1.6.7 — 막마다 무리에 섞인다)
  const kinds = [...new Set([0, 1, 2, 3, 6, 8, 9, 12, 13, 14, 15, 16, 17, 18, 19, ...(P24 ? P24_AREAS.flatMap(kindsOf) : [])])]
  sess.renderer.monsterView.prefetch(kinds)
  for (let k = 0; k < 120; k++) {
    const r = window.__bd.models()
    if (kinds.every((x) => r.ready.includes(x) || r.failed.includes(x))) break
    await new Promise((res) => setTimeout(res, 250))
  }
  log.push('모델 ' + JSON.stringify(window.__bd.models().ready))
  // 가상 시계 — 게임 · 렌더러 · HUD 가 모두 이 시각을 본다
  const realNow = performance.now.bind(performance)
  vt = realNow()
  const t0 = vt
  performance.now = () => vt
  sess.ticker.stop()
  sess.lastTick = vt
  sess.last = vt
  // 게임 자체의 화면 갱신(rAF)을 막는다 — 녹화 중에 새어 나온 갱신이 **실제 시각**(rAF 타임스탬프 · 가상 시계보다 앞)으로 그려
  // 세션 시계(last)가 앞질러 다음 장들이 시간 0 으로 그려지고(멈춘 장) 후원 표 갱신 시각도 밀렸다(2026-10-24 — 표가 안 보였다).
  // 아직 걸려 있는 옛 갱신이 부르더라도 가상 시계를 넘지 않게 한다
  const rafFrame0 = sess.rafFrame
  const frame0 = sess.frame
  sess.rafFrame = () => {}
  sess.frame = (t) => frame0(Math.min(t, vt))
  // 자동 줍기를 끈다 — 가방이 찬 캐릭터로 뜨면 "가방이 가득 찼습니다" 가 영상 내내 떴다 · 전리품 기둥도 바닥에 남는다
  for (const q of st().players) q.autoPick = 0
  // 영상용: 카메라를 가깝게 (캐릭터가 크게 보이게)
  sess.renderer.setDebugZoom(0.74)
  // 레벨업 알림 글은 영상에 넣지 않는다 (빛 고리 · 불티는 그대로) — 빈 세이브(1 레벨)로 뜨면 보스 장면 위에
  // "단군란 레벨 5 · 침착란 레벨 5 · 레벨 5!" 가 세 줄 겹쳐 메인 사진을 가렸다 (2026-10-06 노트북에서 처음 뜰 때)
  // 스킬 외침에서 쓰지 않는 말 (2026-10-09 사용자: "캐논 변주곡, 야차라는 말은 트레일러에서 빼") — 궁극기 "야차의 포효!!" 가 머리 위에 떴다
  // 모드를 바꾸면(session.switchSkin) 렌더러 · HUD 를 새로 만든다 — 그때마다 다시 건다(녹화 루프가 장마다 본다). 전에는 모드를 바꾼 뒤
  // 보스 안내 · 3인칭 설명 글이 영상에 떴다 (2026-10-25)
  const patchRenderer = () => {
    const R = sess.renderer
    if (R.__vidPatched) return
    R.__vidPatched = true
    const shout0 = R.showShout
    R.showShout = function (p, text, ally) {
      if (/야차|캐논/.test(text)) return
      return shout0.call(this, p, text, ally)
    }
    const hud = R.hud
    // 패치 플레이 영상: 업적 띠는 뺀다
    if (P24) {
      const banner0 = hud.banner.bind(hud)
      hud.banner = (title, ...rest) => (String(title).startsWith('업적') ? undefined : banner0(title, ...rest))
    }
    const notice0 = hud.notice.bind(hud)
    hud.notice = (text, color, life) => {
      // 패치 플레이 영상은 알림 글을 뺀다 (사용자: "글이 너무 많다") — 후원 알림 띠 · 예고는 renderer.banner · startDonWarn 이라 그대로 뜬다
      if (P24) return
      if (/(^|\s)레벨 \d+/.test(text) && !text.includes('지역 레벨')) return
      notice0(text, color, life)
    }
  }
  patchRenderer()
  // 소리는 모아 두었다가 따로 그린다 (라이브 소리는 내지 않는다)
  const sfx = sess.sfx
  sfx.onEvents = (ev, s, lp) => {
    // 시점 · 모드 영상은 처음 11초에 동료가 낸 총소리 · 맞히는 소리와 벽 맞는 소리 · 괴물 깨는 · 공격 예고 · 휘두르는 소리 · 내가 맞는 소리를 뺀다 — 맞는 소리만 초당 24번이었다
    // (2026-10-25 사용자: "초반 10초에 소리가 겹쳐서 너무 정신없다")
    if (TPPV && vidSec() < 11) ev = ev.filter((e) => !((e.type === 'fire' && e.p !== lp) || (e.type === 'mhit' && e.by !== lp) || e.type === 'wall' || e.type === 'wake' || e.type === 'windup' || e.type === 'swipe' || e.type === 'hurt'))
    if (!holding && !ov.showcase && !ov.split && ev.length) sfxCues.push({ t: vidSec(), ev: structuredClone(ev), st: liteState(s), lp })
  }
  sfx.donate = (big) => {
    if (!holding) sfxCues.push({ t: vidSec(), donate: big })
  }
  sfx.countTick = (sec) => {
    if (!holding) sfxCues.push({ t: vidSec(), count: sec })
  }
  sfx.updateSteps = () => {}
  Object.assign(ov, { don: false, canon: false, title: null, cap: null, end: null, xfade: null, bright: undefined, showcase: false, split: null, fade: { a: 0, from: 0, to: 0, at: vt, dur: 1 }, flash: { a: 0, at: 0 }, zoom: { from: 1, to: 1, at: vt, dur: 1 } })
  if (P24) {
    if (TPPV) await splitSetup()
    await showcaseSetup()
    watchUi()
  }

  diag = []
  const acts = ULT ? ultScenes() : P24 ? patch24Scenes() : NOTES ? notesScenes() : scenes(PART)
  let ai = 0
  let skipWhy = ''
  // WebGL 컨텍스트를 잃으면(가려진 창 · GPU 메모리) 그동안은 게임도 녹화도 멈추고 되살아나길 기다린다 — 안 그러면 까만 장면이 들어간다
  const glc = [...document.querySelectorAll('.game-stage canvas')].filter((c) => c.width > 0)[0]
  let lost = false
  let settle = 0
  const prepWait = { n: 0, ms: 0 }
  const onLost = (e) => {
    e.preventDefault()
    lost = true
    log.push(`WebGL 잃음 (영상 ${vidSec().toFixed(1)}초)`)
  }
  const onBack = () => {
    lost = false
    settle = FPS
    log.push(`WebGL 되살아남 (영상 ${vidSec().toFixed(1)}초)`)
  }
  glc?.addEventListener('webglcontextlost', onLost)
  glc?.addEventListener('webglcontextrestored', onBack)
  const gaveUp = new Set()
  try {
    for (let i = 0; i < FPS * 240; i++) {
      if (lost) {
        await ve.flush()
        await new Promise((r) => setTimeout(r, 250))
        i--
        continue
      }
      vt += 1000 / FPS
      const gsec = (vt - t0) / 1000
      let stop = false
      while (ai < acts.length && acts[ai].t <= gsec) {
        const a = acts[ai++]
        if (!a.fn) stop = true
        else a.fn()
      }
      if (stop) break
      god()
      patchRenderer()
      perFrame?.()
      if (!holding) pullBots()
      if (ov.canon) forceCanon()
      // 준비를 기다리는 동안 진짜 시계로 돈 판이 가상 시계를 앞질러 있으면 되돌린다 — 안 그러면 따라잡을 때까지 판이 멈춘 채 담겼다 (2026-12-25)
      if (sess.lastTick > vt - 1000 / FPS) sess.lastTick = vt - 1000 / FPS
      sess.tick()
      god()
      // 영상에서는 화면 흔들림 · 당김을 끈다 (2026-09-23 사용자: "치지직 장면의 화면 흔들림 — 너무 정신없다")
      // 세션 시계가 가상 시계를 앞서 있으면(새어 나온 갱신) 되돌린다 — 장마다 dt 가 늘 한 장 몫이 되게
      if (sess.last > vt - 1000 / FPS) sess.last = vt - 1000 / FPS
      sess.renderer.shake = 0
      // 패치 플레이 영상은 맞힐 때 화면 반동 · 조준점 반동을 남긴다 (타격감 — 2026-10-24 사용자: "덕코프 영상에 비해 타격감이 떨어진다")
      if (!P24) {
        sess.renderer.punch = 0
        sess.renderer.kick = 0
      }
      sess.frame(vt)
      // 준비가 덜 된 장은 담지 않는다 (2026-10-09 사용자: "2편 3막 보스 처음이 그냥 검은 화면 · 파티 드래곤이 큰 크기가 아니라 작은 크기"):
      // 새 지역 셰이더(areaCompiling — 그동안 3D 를 그리지 않고 어둡다)와 괴물 모델(비동기 컴파일 — 그동안 작은 도형 괴물)은 **진짜 시간**으로
      // 준비되는데, 가상 시계는 순식간에 흘러 그 사이 장이 그대로 담겼다 → 준비가 끝날 때까지 가상 시계를 멈추고 기다린 뒤 그 장을 다시 그린다
      // 다른 모드의 지역에 들어서면 준비가 끝날 때 렌더러가 새것으로 바뀐다 — 늘 지금 것을 본다 (옛것만 보면 40초를 헛기다리고 그 뒤 장면이 통째로 비었다, 2026-12-25)
      let R = sess.renderer
      // 첫 준비(prepareStart — 판을 열 때 셰이더 전부)도: 끝나기 전에는 3D 를 그리지 않는다(창이 가려져 있으면 수십 초)
      // 1인칭으로 바꾸는 준비(fpsPrep — 그동안은 쿼터뷰로 그린다)도 기다린다
      // 지역 덮개(covering — v1.10.7 부터 빛 수마다 데우기가 끝날 때까지 몇 초 쥔다)도: 그동안 장을 담지 않으면 가상 시계만 흘러 장면이 통째로 지나갔다
      // (2026-10-24 패치 영상이 32초로 잘렸다) → 가상 시계를 멈춘 채 화면만 그려(데우기는 그리기 안에서 돈다) 걷힐 때까지 기다린다
      // 한 번 40초를 넘긴 준비는 그 뒤로 기다리지 않는다 — 끝나지 않는 준비가 하나 있으면 장마다 40초씩 쌓여 녹화가 30분 넘게 멈췄다 (2026-10-25 두 번)
      const waits = { ready: () => !R.ready, covering: () => !!R.covering, skin: () => !!sess.skinJob, fpsPrep: () => R.fpsPrep === 'busy', models: () => (R.monsterView?.models ?? []).some((mk) => mk && mk.asked && !mk.shown) }
      const unready = () => Object.entries(waits).some(([k, f]) => !gaveUp.has(k) && f())
      if (unready()) {
        const w0 = realNow()
        // 방금 그린 장이 걸어 둔 화면 신호를 먼저 끊는다 — 기다리는 동안 그 신호가 진짜 시각으로 그리면 세션 시계(last)가 가상 시계를 앞질러
        // 그 뒤로 장 간격이 0 이 되었다(페이드가 줄지 않아 장면이 통째로 빠졌다 — 2026-10-24)
        cancelAnimationFrame(sess.raf)
        clearTimeout(sess.raf)
        // 기다리는 동안은 진짜 시계로 — 렌더러의 "늦어도 몇 초 뒤 덮개를 걷는다"(HOLD_MAX)가 performance.now 로 재는데, 가상 시계가 멈춰 있어
        // 끝내 오지 않았다(2026-11-03 트레일러 3편: 마을 → 1막 보스 방에서 덮개가 40초 넘게 남아 그 뒤가 통째로 빠졌다). 판 시각(sess.last)은 그대로
        const vNow = performance.now
        performance.now = realNow
        while (unready() && realNow() - w0 < 40000) {
          sess.frame(vt)
          R = sess.renderer
          cancelAnimationFrame(sess.raf)
          clearTimeout(sess.raf)
          await new Promise((r) => setTimeout(r, 16))
        }
        performance.now = vNow
        if (unready()) {
          const stuck = Object.entries(waits).filter(([k, f]) => !gaveUp.has(k) && f()).map(([k]) => k)
          for (const k of stuck) gaveUp.add(k)
          log.push(`⚠ 준비 40초 넘김 (영상 ${vidSec().toFixed(1)}초): ${stuck.join(' · ')} — 그 뒤로는 기다리지 않는다`)
          console.log(`준비 40초 넘김: ${stuck.join(' · ')}`)
        }
        prepWait.n++
        prepWait.ms += realNow() - w0
        sess.last = Math.min(sess.last, vt)
        sess.frame(vt)
        R = sess.renderer
      }
      // 지역에 들어설 때의 어둠(페이드)도 담지 않는다 — 게임은 흐르고 영상만 멈춘다
      const areaFade = (R.fade?.t ?? 0) > 0.01
      if (opts.diag && i % (opts.diag.every ?? 10) === 0) {
        const me = st().players[0]
        const R = sess.renderer
        let pl = 0
        R.scene.traverseVisible((o) => {
          if (o.isPointLight && !o.userData.pad) pl++
        })
        const c = [...document.querySelectorAll('.game-stage canvas')].filter((x) => x.width > 0)
        const b = (cv) => {
          g.clearRect(0, 0, 64, 36)
          g.drawImage(cv, 0, 0, 64, 36)
          const d = g.getImageData(0, 0, 64, 36).data
          let sum = 0
          for (let k = 0; k < d.length; k += 4) sum += d[k] + d[k + 1] + d[k + 2]
          return Math.round((sum / (d.length / 4) / 3) * 10) / 10
        }
        diag.push({ nm: st().monsters.filter((m) => m.hp > 0).length, hold: holding, t: +((vt - t0) / 1000).toFixed(2), tick: st().tick, hs: +R.hitStop.toFixed(3), last: Math.round(sess.last - vt), bots: st().players.slice(1).map((q) => [Math.round(q.x), Math.round(q.y), q.aim]), acc: +sess.acc.toFixed(1), area: st().curArea, alive: me.alive, x: Math.round(me.x), y: Math.round(me.y), cam: R.camera.position.toArray().map((v) => +v.toFixed(1)), pl, gl: b(c[0]), hud: b(c[1]), progs: R.gl.info.programs.length, calls: R.gl.info.render.calls, mapOpen: R.mapOpen, lost: R.gl.getContext().isContextLost() })
        if (opts.diag.shots?.includes(i)) {
          const sc = document.createElement('canvas')
          sc.width = 960
          sc.height = 540
          const sg = sc.getContext('2d')
          for (const x of c) sg.drawImage(x, 0, 0, 960, 540)
          await fetch('/__shot', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'diag-' + i, data: sc.toDataURL('image/jpeg', 0.8) }) })
        }
      }
      if (opts.diag && (vt - t0) / 1000 > opts.diag.sec) break
      // 짧게 떠 볼 때 (영상 maxSec 초에서 멈춤)
      if (opts.maxSec && vidSec() > opts.maxSec) break
      cancelAnimationFrame(sess.raf)
      clearTimeout(sess.raf)
      if (settle > 0) settle--
      if (opts.why) {
        const why = holding ? 'hold' : areaFade ? 'fade' : settle ? 'settle' : 'rec'
        if (why !== skipWhy) {
          log.push(`장 ${vid} · 판 ${gsec.toFixed(1)}초 → ${why}${why === 'fade' ? ` (덮개 ${R.covering} · fade ${R.fade?.t?.toFixed(2)})` : ''}`)
          skipWhy = why
        }
      }
      if (!holding && !areaFade && settle === 0 && !opts.diag) {
        g.fillStyle = '#000'
        g.fillRect(0, 0, W, H)
        if (ov.split) await splitPrep()
        if (P24 && window.__grabUi && !ov.showcase && !ov.split && uiDirty && uiAge >= 4) {
          uiDirty = false
          uiAge = 0
          await grabUi()
        }
        uiAge++
        drawGame()
        drawXfade()
        if (snap) {
          const name = snap
          snap = null
          // 폴더를 정해 뜰 때(start({ dir }))는 사진을 남기지 않는다 — docs/img/ 의 예전 공지 사진(shot_*.jpg)을 덮었다 (2026-10-22)
          if (!opts.noSave && !opts.dir) saves.push(fetch('/__shot', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, dir: 'img', data: out.toDataURL('image/jpeg', 0.92) }) }).then((r) => r.text()))
        }
        drawOverlay()
        const vf = new VideoFrame(out, { timestamp: Math.round((vid * 1e6) / FPS), duration: Math.round(1e6 / FPS) })
        ve.encode(vf, { keyFrame: vid % (FPS * 2) === 0 })
        vf.close()
        vid++
      }
      // 인코더가 따라오게 가끔 기다린다 (창이 가려져 있으면 한 번에 1초쯤 걸린다)
      // 장마다 한 번은 쉰다 (2026-10-24 사용자: "패치 영상이 시작 부분에서 특히 버벅거린다"): 예전에는 인코더가 밀릴 때(8장)만 쉬어 그 사이
      // 장들이 같은 그림으로 담겼다 — 움직임이 적은 장면에서 8 ~ 9장마다 한 번만 움직였다. 쉬지 않는 동안 화면 갱신이 다음 장에 닿지 않는다
      if (ve.encodeQueueSize > 8) await ve.flush()
      else await new Promise((r) => setTimeout(r, 0))
    }
    await ve.flush()
    log.push(`영상 ${vid}장 (${vidSec().toFixed(1)}초) · 조각 ${chunks.length} · 준비 기다림 ${prepWait.n}번 ${(prepWait.ms / 1000).toFixed(1)}초`)
  } finally {
    glc?.removeEventListener('webglcontextlost', onLost)
    glc?.removeEventListener('webglcontextrestored', onBack)
    performance.now = realNow
    delete sfx.onEvents
    delete sfx.donate
    delete sfx.countTick
    delete sfx.updateSteps
    sess.rafFrame = rafFrame0
    sess.frame = frame0
    sess.lastTick = realNow()
    sess.last = realNow()
    sess.renderer.setDebugZoom(1)
    delete sess.renderer.showShout
    delete sess.renderer.hud.banner
    sess.ticker.start()
  }
  ve.close()
  if (opts.diag) {
    running = false
    return diag
  }
  const dur = vidSec()
  const abuf = await renderAudio(dur)
  log.push(`소리 ${abuf.duration.toFixed(1)}초 · 효과음 단서 ${sfxCues.length}`)
  // 확인만 (영상 · 사진을 저장하지 않는다 — 소리 그리기 시간 · 계측을 볼 때: start({ noSave: true }))
  if (opts.noSave) {
    running = false
    return log
  }
  const au = await encodeAudio(abuf)
  // 저장 폴더: 패치 영상은 그날 폴더 · start({ dir: 'release-<날짜>' }) 면 그 폴더 (예전 공지에 붙은 같은 이름 영상을 덮지 않게)
  const saveDir = opts.outDir ?? (P24 ? (REL === 4 ? 'release-2026-12-25' : REL ? 'release-2026-11-03' : TPPV ? 'patch-2026-10-25' : P24_DIR) : NOTES ? NOTES_DIR : opts.dir)
  const mux = (e) => muxWebM({ width: e.w, height: e.h, video: e.chunks, audio: au.chunks, opusHead: au.head, durationMs: dur * 1000, codec: e.codec?.startsWith('vp09') ? 'V_VP9' : 'V_VP8' })
  // 게시판용: 38 MB 안에서 가장 큰 것 — 같은 크기대면 1080 을 먼저 (모두 넘으면 가장 작은 것)
  const lows = encs.filter((e) => e.low).map((e) => { const file = mux(e); return { e, file, size: file.byteLength ?? file.size } })
  const fit = lows.filter((x) => x.size <= LOW_MAX).sort((a, b) => b.size - a.size)[0] ?? lows.sort((a, b) => a.size - b.size)[0]
  log.push('게시판용 후보 ' + lows.map((x) => `${x.e.h}p ${(x.e.bitrate / 1e6).toFixed(1)} Mbps → ${(x.size / 1e6).toFixed(1)} MB`).join(' · '))
  for (const { e, file } of [...(fit ? [fit] : []), ...encs.filter((e) => !e.low).map((e) => ({ e, file: mux(e) }))]) {
    // 16 MB 조각으로 보낸다 — 한 번에 보내면 Playwright(헤드리스 녹화 — tools/patchvideo.mjs)가 요청 본문을 통째로 받다 512 MB 한도에 걸려 죽었다
    const blob = file instanceof Blob ? file : new Blob([file])
    let res = null
    for (let o = 0, k = 0; o < blob.size; o += 16e6, k++)
      res = await fetch(`/__save?name=${e.name}&ext=webm${saveDir ? `&dir=${saveDir}` : ''}${k ? '&append=1' : ''}`, { method: 'POST', body: blob.slice(o, o + 16e6) })
    log.push(`저장 ${await res.text()} · 모두 ${(blob.size / 1e6).toFixed(1)} MB (${e.h}p ${(e.bitrate / 1e6).toFixed(1)} Mbps ${e.mode === 'constant' ? '고정' : '가변'})`)
  }
  log.push('사진 ' + (await Promise.all(saves)).join(' · '))
  running = false
  return log
}

export const status = () => ({ running, vid, sec: +vidSec().toFixed(1), log })

/** 확인용: 방금 뜬 영상의 소리 단서로 소리만 다시 그려 괴물 소리 계측을 본다 (영상은 다시 뜨지 않는다) */
export async function audioCheck() {
  const n0 = log.length
  const dur = sfxCues.length ? sfxCues[sfxCues.length - 1].t + 2 : 5
  const buf = await renderAudio(dur)
  return { dur: +buf.duration.toFixed(1), log: log.slice(n0), cues: sfxCues.length }
}

/** 배경음만 그려 초마다 크기(RMS · 최고)를 잰다 — 소리를 내지 않고 섞음 비율을 맞출 때 (2026-09-24) */
export async function musicTest(plan = [[0, 'calm'], [18, 'hot'], [30, 'boss'], [40, 'rage']], sec = 48) {
  music = plan.map(([t, kind]) => ({ t, kind }))
  sfxCues = []
  const buf = await renderAudio(sec)
  const L = buf.getChannelData(0)
  const out = []
  for (let s0 = 0; s0 < sec; s0 += 2) {
    let sum = 0
    let pk = 0
    const a = Math.floor(s0 * buf.sampleRate)
    const b = Math.min(L.length, Math.floor((s0 + 2) * buf.sampleRate))
    for (let i = a; i < b; i++) {
      sum += L[i] * L[i]
      pk = Math.max(pk, Math.abs(L[i]))
    }
    out.push([s0, +(20 * Math.log10(Math.sqrt(sum / (b - a)) + 1e-9)).toFixed(1), +(20 * Math.log10(pk + 1e-9)).toFixed(1)])
  }
  return out
}
