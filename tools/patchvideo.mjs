// 패치 영상 뜨기 (2026-10-22 사용자: "오늘 업데이트 내역이 잘 보이게 동영상으로도 — 오프닝 · 엔딩 빼고 패치 내역만 · 1개 · 화질 좋게").
// 개발 서버(5173)를 띄운 채로:  node tools/patchvideo.mjs        → docs/img/<NOTES_DIR>/patchnote.webm (tools/trailer.js mode 'notes')
//   SKIN=dark → patchnote_dark.webm · MODE=trailer PART=1|2 DIR=release-<날짜> → 소개 영상(patch<편>_<분위기>.webm)을 그 폴더에
//   MODE=trailer PART=3 DIR=release-<날짜> [SKIN=dark] → 한 편 소개 intro_<분위기>.webm (파일당 20 MB 안 — 새로 올리는 사이트)
//   MODE=patch24 → 10월 23일 이후 패치 플레이 영상 docs/img/patch-2026-10-24/patch_1024_play(_hq).webm (☀ · 720 은 20 MB 안)
//   MODE=patch24 MODES=1 → 같은 영상을 🌙 · ☀ 장면마다 바꿔 가며 patch_1024_modes(_hq).webm
//   MODE=patch24 REL=1|2|3 → 새로 올리는 곳 트레일러 (1 소개 · 2 같이 하기 · 방송 · 3 세계 · 막 보스 — 편마다 44초 · 11 MB 안) docs/img/release-2026-11-03/trailer<편>_*.webm (2편은 tools/splitcap.mjs 먼저)
//   MODE=patch24 REL=4 → 한 편짜리(2분 이내 · 네이버 카페 — 720 은 38 MB 안) docs/img/release-2026-12-25/trailer_final(_hq).webm (tools/promo.mjs cells hero · tools/splitcap.mjs 먼저 — PORT=5174 감시 없는 서버)
//   MODE=patch24 TPPV=1 → 쿼터뷰 ↔ 3인칭 · ☀ ↔ 🌙 를 게임 중에 바꿔 가며 · 보스 예고 뒤에 달 — docs/img/patch-2026-10-25/patch_1025_views(_hq).webm (예전 모두 3인칭 판 patch_1025_tpp 는 그대로 둔다)
//   짧게 확인: MAXSEC=12(영상 12초에서 멈춤) · OUTDIR=patch-0000-1(docs/img 아래 다른 폴더 — 이름은 patch- · release- + 숫자만) ·
//   DIAG=3(녹화 없이 3초 동안 장마다 판 틱 · 위치 · 카메라를 적는다) · WHY=1(장을 담다 / 빼는 까닭) · NOSAVE=1
// 깔린 Chrome(헤드리스) · 1920×1080 · 소리 끔(게임 소리는 영상에만 — trailer.js 가 오프라인으로 그린다)
import { chromium } from 'playwright'
import { gpuLaunch } from './gpu.mjs'

const browser = await chromium.launch(gpuLaunch('--autoplay-policy=no-user-gesture-required'))
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
page.on('pageerror', (e) => console.log('페이지 오류:', String(e).slice(0, 200)))
await page.addInitScript(() => {
  try {
    localStorage.setItem('brpg.muted', '1')
    // 첫 10분 안내 풍선은 끈다 (영상에 "WASD 로 움직인다" 가 떴다)
    localStorage.setItem('brpg.tut', '["off"]')
  } catch {
    /* 저장소 없음 */
  }
})
// HTML UI 만 찍는 통로 (패치 플레이 영상 — 캔버스만 합치면 창 단추 · 시점 스위치 · 후원 표 · 채팅이 빠졌다): 배경을 투명하게 두고
// trailer.js 가 게임 캔버스를 숨긴 채 부른다(UI 가 바뀔 때만 · 초당 최대 15번 — 화면 통째로 장마다 찍으면 장당 0.4초)
const cdp = await page.context().newCDPSession(page)
await cdp.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
await page.exposeFunction('__grabUi', async () => (await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })).data)
await page.goto(`http://localhost:${process.env.PORT ?? 5173}/bedorage-rpg/?shot=1&gfx=high`)
await page.waitForFunction(() => !!document.querySelector('#btn-host'), null, { timeout: 60000 })
await new Promise((r) => setTimeout(r, 2500))
const t0 = Date.now()
const log = await page.evaluate(async (opts) => {
  const t = await import('/bedorage-rpg/tools/trailer.js')
  return t.start(opts)
}, { mode: process.env.MODE === 'trailer' ? undefined : process.env.MODE === 'patch24' ? 'patch24' : 'notes', part: Number(process.env.PART ?? 1), dir: process.env.DIR, skin: process.env.SKIN ?? 'bright', why: !!process.env.WHY, noSave: !!process.env.NOSAVE, maxSec: Number(process.env.MAXSEC ?? 0), modes: !!process.env.MODES, tppv: !!process.env.TPPV, rel: Number(process.env.REL ?? 0), outDir: process.env.OUTDIR, diag: process.env.DIAG ? { sec: Number(process.env.DIAG), every: Number(process.env.EVERY ?? 1) } : undefined })
console.log((Array.isArray(log) ? log : [log]).map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n'))
console.log(`걸린 시간 ${Math.round((Date.now() - t0) / 1000)}초`)
await browser.close()
