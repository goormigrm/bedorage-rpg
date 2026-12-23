// 약한 PC 흉내 (2026-12-23 저사양 자동 최적화): GPU 없이 CPU 로 그리는 llvmpipe(코어 수로 세기를 고른다) + CPU 늦추기로 자동 화질이 어디까지 내려가 몇 fps 로 도는지 본다.
//   node tools/weak.mjs [bright|dark] [지역 …]      THREADS=16 CPU=2 LV=(단계 묶기) W=1366 H=768 PORT=5173 GFX=(주소에 붙일 말) SHOT=폴더
// 진짜 GPU 로 재려면 THREADS=0. 화질 저장(localStorage)은 새 브라우저라 늘 비어 있다 — TWICE=1 이면 새로고침해 두 번째 판도 잰다
import { chromium } from 'playwright'
import { gpuLaunch } from './gpu.mjs'

const E = process.env
const THREADS = Number(E.THREADS ?? 16)
if (THREADS) Object.assign(process.env, { GALLIUM_DRIVER: 'llvmpipe', LP_NUM_THREADS: String(THREADS) })
const skin = process.argv[2] === 'bright' ? 'bright' : 'dark'
const areas = process.argv.slice(3).map(Number)
const AREAS = areas.length ? areas : [0, 1, 11]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await chromium.launch(gpuLaunch('--mute-audio'))
const page = await browser.newPage({ viewport: { width: Number(E.W ?? 1366), height: Number(E.H ?? 768) }, deviceScaleFactor: 1 })
page.on('pageerror', (e) => console.log('페이지 오류:', String(e).slice(0, 300)))
page.on('console', (m) => m.type() === 'error' && console.log('콘솔 오류:', m.text().slice(0, 300)))
const cdp = await page.context().newCDPSession(page)
await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(E.CPU ?? 2) })

async function game() {
  const t0 = Date.now()
  await page.goto(`http://localhost:${E.PORT ?? 5173}/bedorage-rpg/?shot=1${E.GFX ? '&' + E.GFX : ''}`)
  await page.waitForFunction(() => !!document.querySelector('#btn-host'), null, { timeout: 120000 })
  console.log(`대기실 ${((Date.now() - t0) / 1000).toFixed(1)}초`)
  await sleep(4000)
  await page.evaluate(async (skin) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const btn = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t)
    window.__lobby?.selectChar?.('cheolmyeon')
    btn('게임 만들기')?.click()
    await sleep(1500)
    document.querySelector(`#seg-skin button[data-v="${skin}"]`)?.click()
    await sleep(500)
    btn('만들기')?.click()
    await sleep(3000)
    const cb = document.querySelector('input[type=checkbox]')
    if (cb && !cb.checked) cb.click()
    await sleep(2000)
    btn('▶ 게임 시작')?.click()
  }, skin)
  const t1 = Date.now()
  await page.waitForFunction(() => window.__bd?.phase?.() === 'playing' && window.__session?.renderer?.ready, null, { timeout: 300000 })
  console.log(`시작 → 판 ${((Date.now() - t1) / 1000).toFixed(1)}초 · 처음 화질 ${JSON.stringify(await page.evaluate(() => window.__session.gfx))}`)
  await page.evaluate((lv) => {
    document.querySelector('.ending.intro .ending-go')?.click()
    // LV: 단계를 묶어 그 단계가 얼마나 가벼운지 잰다
    if (lv !== null) {
      const S = window.__session
      S.gfx.level = lv
      S.gfx.mode = 'fixed'
      S.applyGfxLevel()
    }
    const iv = (window.__iv = [])
    let last = performance.now()
    // 그린 프레임만 센다 (rAF 가 아니라 draw)
    const r = window.__session.renderer
    const d = r.draw
    window.__cpu = 0
    r.draw = function (...a) {
      const t = performance.now()
      iv.push(t - last)
      last = t
      d.apply(this, a)
      window.__cpu += performance.now() - t
    }
  }, E.LV ? Number(E.LV) : null)
  for (const area of AREAS) {
    await page.evaluate(async (area) => {
      const u = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/core/sim.ts'))
      const { warpPlayer } = await import(u)
      const s = window.__bd.state()
      if (s.players[0].area !== area) for (let i = 0; i < s.players.length; i++) warpPlayer(s, window.__session.mapOf, i, area)
    }, area)
    const rows = []
    const secs = Number(E.SECS ?? 24)
    for (let t = 0; t < secs; t += 3) {
      const a = await page.evaluate(async () => {
        window.__iv.length = 0
        window.__cpu = 0
        const t0 = performance.now()
        const k0 = window.__bd.state().tick
        await new Promise((r) => setTimeout(r, 3000))
        const iv = window.__iv
        const dt = performance.now() - t0
        return { fps: (iv.length * 1000) / dt, max: Math.max(0, ...iv), lv: window.__session.gfx.level, cpu: window.__cpu / Math.max(1, iv.length), tick: ((window.__bd.state().tick - k0) * 1000) / dt }
      })
      rows.push(`${a.fps.toFixed(0)}fps/${a.max.toFixed(0)}ms L${a.lv} cpu${a.cpu.toFixed(0)} t${a.tick.toFixed(0)}`)
    }
    console.log(`지역 ${area}: ` + rows.join(' | '))
    if (E.SHOT) await page.screenshot({ path: `${E.SHOT}/weak-${skin}-${area}.png` })
  }
}
await game()
if (E.TWICE) await game()
await browser.close()
