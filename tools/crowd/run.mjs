// 시청자가 몰린 방송 흉내 (2026-12-23 방송 중 끊김): 방장 브라우저 하나 + 가짜 시청자 N 명. 공개 중계기를 두드리지 않게 이 PC 안의 중계기만 쓴다.
//   node tools/crowd/relay.mjs 7777 &   ·   감시 없는 개발 서버(VP=5174)와 빌드한 판(PORT=4173 — vite preview)을 띄운 채로
//   node tools/crowd/run.mjs <시청자 수> <못 붙는 비율 0~1> <초>     MODE=room 이면 시청자가 모두 그 방에 들어가려고 한다
// 볼 것: "연결 살아 있음"(500 이 브라우저 한도) · 시청자 쪽 rooms 의 합(방이 보인 사람) · 틱과 fps
import { chromium } from 'playwright'
import { execSync } from 'node:child_process'
import { gpuLaunch } from '../gpu.mjs'
import { buildSync } from 'esbuild'
buildSync({ entryPoints: ['tools/crowd/viewer.ts'], bundle: true, format: 'esm', target: 'esnext', outfile: '.frames/crowd/viewer.js' })
const [V = 100, bad = 0.2, sec = 300] = process.argv.slice(2).map(Number), E = process.env, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), RELAY = +(E.RELAY ?? 7777)
const shim = (RELAY) => { const N = window.WebSocket, map = new Map(); window.WebSocket = class extends N { constructor(u, p) { const s = String(u); if (/^wss:/.test(s)) { if (!map.has(s)) map.set(s, map.size); super(`ws://localhost:${RELAY}/r${map.get(s)}`) } else super(u, p) } } }
const b = await chromium.launch(gpuLaunch('--mute-audio', '--enable-precise-memory-info')), page = await b.newPage({ viewport: { width: 1920, height: 1080 } })
const t0 = Date.now(), log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}초]`, ...a), errs = new Map()
page.on('pageerror', (e) => { const k = String(e).slice(0, 160); if (!errs.has(k)) log('!!! 페이지 오류', k); errs.set(k, (errs.get(k) ?? 0) + 1) })
page.on('crash', () => log('!!! 탭이 죽음'))
await page.addInitScript(shim, RELAY)
await page.addInitScript(() => { localStorage.setItem('brpg.skin', 'bright'); const N = window.RTCPeerConnection, L = (window.__pcs = new Set()); window.__made = 0; window.RTCPeerConnection = class extends N { constructor(...a) { super(...a); L.add(this); window.__made++ } } })
await page.goto(`http://localhost:${E.PORT ?? 4173}/bedorage-rpg/?shot=1`)
await page.waitForFunction(() => !!document.querySelector('#btn-host'), null, { timeout: 90000 }); await sleep(1500)
await page.evaluate(async () => { const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), btn = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t); btn('게임 만들기')?.click(); await sleep(800); btn('만들기')?.click(); await sleep(3000); btn('▶ 게임 시작')?.click() })
await page.waitForFunction(() => window.__bd?.phase?.() === 'playing' && window.__session?.renderer?.ready && !document.querySelector('.game-load'), null, { timeout: 150000 }); await sleep(3000)
await page.evaluate(() => { document.querySelector('.ending.intro .ending-go')?.click()
  const S = window.__session, F = (window.__f = { n: 0, long: 0, max: 0, last: performance.now() }); const loop = () => { const n = performance.now(), d = n - F.last; F.n++; if (d > 50) F.long++; F.max = Math.max(F.max, d); F.last = n; requestAnimationFrame(loop) }; requestAnimationFrame(loop)
  const inp = S.input, s0 = inp.sample.bind(inp); inp.sample = (...a) => ({ ...s0(...a), ...S.botFor(S.cfg.localPlayer, 'normal'), cmd: 0, arg: 0 })})
const code = await page.evaluate(() => window.__session.cfg.link.code)
await page.evaluate(() => { const p = window.__bd.state().players[0], e = window.__bd.layout().exits[0]; p.x = e.x; p.y = e.y; p.exitLock = 0 }); await page.keyboard.down('KeyF'); await sleep(500); await page.keyboard.up('KeyF'); await sleep(4000)
const st = async () => page.evaluate(() => { const F = window.__f, c = {}; let live = 0; for (const p of window.__pcs) { if (p.connectionState === 'closed') { window.__pcs.delete(p); continue } live++; c[p.connectionState] = (c[p.connectionState] ?? 0) + 1 } const r = { tick: window.__bd.tick(), f: F.n, long: F.long, max: Math.round(F.max), live, made: window.__made, c, heap: Math.round(performance.memory.usedJSHeapSize / 1e6), on: window.__session.cfg.lobby?.onlineCount?.() }; F.max = 0; F.long = 0; return r })
const rss = () => execSync('ps -eo pid,ppid,rss,args --sort=-rss | grep -- "--type=renderer" | grep -v grep | head -1').toString().trim().split(/\s+/)[2] / 1024 | 0
let p = await st(), t = Date.now()
const show = async (tag) => { const s = await st(), dt = (Date.now() - t) / 1000; log(tag, `틱/초 ${((s.tick - p.tick) / dt).toFixed(0)} fps ${((s.f - p.f) / dt).toFixed(0)} 50ms넘는프레임 ${s.long} 최대 ${s.max}ms · 연결 살아 있음 ${s.live} 만든 것 ${s.made} ${JSON.stringify(s.c)} 로비 ${s.on} 힙 ${s.heap}`); p = s; t = Date.now() }
await sleep(10000); await show('시청자 전')
const cb = await Promise.all(Array.from({ length: Math.ceil(V / 25) }, () => chromium.launch({ args: ['--mute-audio', '--disable-features=WebRtcHideLocalIpsWithMdns'] }))), vp = []
for (const [i, c] of cb.entries()) { const k = Math.min(25, V - i * 25), q = await c.newPage(); vp.push(q); await q.goto(`http://localhost:${E.VP ?? 5174}/bedorage-rpg/tools/crowd/crowd.html?mode=${E.MODE ?? 'lobby'}&code=${code}&k=${k}&badk=${Math.round(k * bad)}&relay=${RELAY}`) }
log('시청자', V, '명 들어옴')
const end = Date.now() + sec * 1000
while (Date.now() < end) { await sleep(15000); await show('방송 중'); if (((Date.now() - t0) / 15000 | 0) % 4 === 0) log('  시청자 쪽', JSON.stringify(await Promise.all(vp.map((q) => q.evaluate(() => window.__v)))), '오류', JSON.stringify([...errs])) }
await page.screenshot({ path: `.frames/crowd/end_${V}.jpg`, type: 'jpeg', quality: 80 })
await Promise.all([b, ...cb].map((x) => x.close()))
