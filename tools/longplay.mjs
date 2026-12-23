// 혼자 방을 만들어 오래 돌린다: node tools/longplay.mjs <이름> <분>   PORT SKIN CHAR VIEW=fps CHAT=1(가짜 채팅 · 후원 — 개발 서버만) G=1(모드를 자주 바꾼다) W H GFX → .frames/long/<이름>/log.txt (멈춤은 "!!!")
import { chromium } from 'playwright'
import { execSync } from 'node:child_process'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { gpuLaunch } from './gpu.mjs'
const [name = 'a', mins = '35'] = process.argv.slice(2), E = process.env
const OUT = `.frames/long/${name}`; mkdirSync(OUT, { recursive: true }); writeFileSync(`${OUT}/log.txt`, '')
const t0 = Date.now(), at = () => ((Date.now() - t0) / 60000).toFixed(2)
const log = (...a) => { const s = `[${at()}분] ${a.join(' ')}`; console.log(s); appendFileSync(`${OUT}/log.txt`, s + '\n') }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const TAG = `--user-agent-tag=${name}-${process.pid}`
const browser = await chromium.launch(gpuLaunch('--mute-audio', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info', TAG))
browser.on('disconnected', () => log('!!! 브라우저 끊김'))
const ctx = await browser.newContext({ viewport: { width: +(E.W ?? 1920), height: +(E.H ?? 1080) } })
const page = await ctx.newPage()
page.on('crash', () => log('!!! 탭이 죽음(crash)'))
page.on('close', () => log('!! 탭 닫힘'))
page.on('framenavigated', (f) => f === page.mainFrame() && log('이동', f.url()))
page.on('pageerror', (e) => log('!!! 페이지 오류', String(e.stack ?? e).slice(0, 700)))
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || /THREE|WebGL|lost|GL_/i.test(t)) log('콘솔', m.type(), t.slice(0, 300)) })
page.on('response', (r) => r.status() >= 400 && log('응답', r.status(), r.url().slice(0, 150)))
await page.addInitScript(({ skin, view }) => { localStorage.setItem('brpg.skin', skin); localStorage.setItem('brpg.view', view) }, { skin: E.SKIN ?? 'bright', view: E.VIEW ?? 'quarter' })

await page.addInitScript(() => {
  // 그래픽 메모리 어림: 만들고 지운 텍스처 · 버퍼 · 렌더버퍼의 바이트
  const P = WebGL2RenderingContext.prototype, M = (window.__vram = { tex: 0, buf: 0, rb: 0, big: new Map() })
  const bpp = (f) => ({ 0x8058: 4, 0x8c43: 4, 0x881a: 8, 0x8814: 16, 0x8229: 1, 0x822b: 2, 0x8c3a: 4, 0x81a6: 4, 0x8cac: 4, 0x88f0: 4, 0x8051: 3, 0x8c41: 3, 0x822d: 2, 0x822f: 4, 0x822e: 4, 0x8230: 8 }[f] ?? 4)
  const size = new WeakMap(), cur = new WeakMap(), nm = { tex: new WeakMap() }
  const bound = (gl, t) => gl.getParameter({ 0x0de1: 0x8069, 0x8513: 0x8514, 0x806f: 0x806a, 0x8c1a: 0x8c1d }[t] ?? 0x8069)
  const set = (o, k, b, d) => { if (!o) return; const old = size.get(o)?.[1] ?? 0; M[k] += b - old; size.set(o, [k, b]); if (b > 4e6 || old > 4e6) { if (b) M.big.set(o, d); else M.big.delete(o) } }
  const wrap = (n, f) => { const g = P[n]; P[n] = function (...a) { const r = g.apply(this, a); try { f(this, a) } catch {} return r } }
  wrap('texStorage2D', (gl, [t, l, f, w, h]) => set(bound(gl, t), 'tex', w * h * bpp(f) * (l > 1 ? 1.333 : 1) * (t === 0x8513 ? 6 : 1), `${w}x${h} f${f.toString(16)} l${l}`))
  wrap('texStorage3D', (gl, [t, l, f, w, h, d]) => set(bound(gl, t), 'tex', w * h * d * bpp(f) * (l > 1 ? 1.333 : 1), `${w}x${h}x${d} f${f.toString(16)}`))
  wrap('texImage2D', (gl, a) => { if (a[1] !== 0 || a.length < 9) return; const t = a[0] >= 0x8515 && a[0] <= 0x851a ? 0x8513 : a[0]; set(bound(gl, t), 'tex', a[3] * a[4] * bpp(a[2]) * (t === 0x8513 ? 6 : 1), `${a[3]}x${a[4]} f${a[2].toString(16)} img`) })
  wrap('renderbufferStorage', (gl, [t, f, w, h]) => set(gl.getParameter(0x8ca7), 'rb', w * h * bpp(f)))
  wrap('renderbufferStorageMultisample', (gl, [t, n, f, w, h]) => set(gl.getParameter(0x8ca7), 'rb', w * h * bpp(f) * Math.max(1, n), `rb ${w}x${h} x${n}`))
  wrap('bufferData', (gl, [t, d]) => set(gl.getParameter({ 0x8892: 0x8894, 0x8893: 0x8895, 0x8a11: 0x8a28 }[t] ?? 0x8894), 'buf', typeof d === 'number' ? d : d?.byteLength ?? 0, 'buf'))
  for (const n of ['deleteTexture', 'deleteBuffer', 'deleteRenderbuffer']) { const g = P[n]; P[n] = function (o) { if (o && size.has(o)) { const [k, b] = size.get(o); M[k] -= b; size.delete(o); M.big.delete(o) } return g.call(this, o) } }
})
await page.goto(`http://localhost:${E.PORT ?? 4173}/bedorage-rpg/?shot=1${E.GFX ?? ''}`)
await page.waitForFunction(() => !!document.querySelector('#btn-host'), null, { timeout: 90000 }); await sleep(2000)
await page.evaluate(async (char) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), btn = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t)
  window.__lobby?.selectChar?.(char); await sleep(500)
  btn('게임 만들기')?.click(); await sleep(800); btn('만들기')?.click(); await sleep(3000); btn('▶ 게임 시작')?.click()
}, E.CHAR ?? 'cheolmyeon')
await page.waitForFunction(() => window.__bd?.phase?.() === 'playing' && window.__session?.renderer?.ready && !document.querySelector('.game-load'), null, { timeout: 150000 })
log('판 시작', await page.evaluate(() => { const s = window.__session; return JSON.stringify({ mode: s.cfg.mode, n: s.state.players.length, bots: s.cfg.bots, lock: !!s.lockstep, gfx: s.gfx }) }))
await sleep(2000)
await page.evaluate(() => {
  document.querySelector('.ending.intro .ending-go')?.click()
  const S = window.__session, F = (window.__f = { n: 0, long: [], last: performance.now() })
  const loop = () => { const n = performance.now(), d = n - F.last; F.n++; if (d > 250) F.long.push([Math.round(n / 1000), Math.round(d), S.renderer.covering ? 1 : 0]); F.last = n; requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
  window.__auto = true
  const inp = S.input, s0 = inp.sample.bind(inp)
  inp.sample = (...a) => {
    const base = s0(...a); if (!window.__auto) return base
    const o = S.botFor(S.cfg.localPlayer, 'normal'), me = S.state.players[S.cfg.localPlayer], r = (o.aim / 1024) * Math.PI * 2
    if (inp.fps) { const d = Math.atan2(Math.sin(r - inp.yaw), Math.cos(r - inp.yaw)); inp.yaw += Math.max(-0.09, Math.min(0.09, d * 0.25)); inp.pitch = -0.1 }
    return { ...base, ...o, cmd: base.cmd, arg: base.arg }
  }
  document.querySelectorAll('canvas').forEach((c) => c.addEventListener('webglcontextlost', () => console.error('WebGL 맥락 잃음')))
})
const st = async () => { const { usedJSHeapSize: h } = {}; return page.evaluate(() => {
  const S = window.__session, s = S.state, p = s.players[S.cfg.localPlayer], g = S.renderer.gl, i = g.info, F = window.__f
  const r = { tick: s.tick, phase: s.phase, area: p.area, lv: p.level, hp: Math.round(p.hp), alive: p.alive, down: p.downed, fr: F.n, long: F.long.splice(0), heap: Math.round(performance.memory.usedJSHeapSize / 1e6), geo: i.memory.geometries, tex: i.memory.textures, prog: i.programs.length, lost: g.getContext().isContextLost(), q: S.gfx.level, mon: S.view().monsters.length, drops: S.view().drops.length, dom: document.getElementsByTagName('*').length, load: !!S.loadEl, cov: S.renderer.covering, st: window.__bd.stalls?.(), vram: window.__vram ? [window.__vram.tex, window.__vram.buf, window.__vram.rb].map((x) => Math.round(x / 1e6)) : 0, audio: S.sfx?.ctx?.state, voices: S.sfx?.live ?? S.sfx?.voices?.length }
  return r }) }
const rss = () => { try { const all = execSync(`ps -eo pid,rss,args | grep -- '${TAG}\\|--type=' | grep -v grep`, { maxBuffer: 1e8 }).toString().split('\n'); const root = execSync(`pgrep -f -- '${TAG}' | head -1`).toString().trim(); const kids = execSync(`ps -eo pid,ppid,rss,args`, { maxBuffer: 1e8 }).toString().split('\n').map((l) => l.trim().split(/\s+/)); const set = new Set([root]); for (let k = 0; k < 5; k++) for (const l of kids) if (set.has(l[1])) set.add(l[0]); const o = {}; for (const l of kids) if (set.has(l[0])) { const t = (l.join(' ').match(/--type=([\w-]+)/) ?? [0, 'main'])[1]; o[t] = Math.max(o[t] ?? 0, Math.round(l[2] / 1024)) } return `탭 ${o.renderer} GPU ${o['gpu-process']} 본체 ${o.main}` } catch (e) { return 'ps ' + String(e).slice(0, 60) } }
let prev = await st(), pt = Date.now(), n = 0, moved = 0
const path = [1, 2, 3, 2, 1, 0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1, 0]
const end = t0 + +mins * 60000
if (E.CHAT) await page.evaluate(async () => { const M = await import('/bedorage-rpg/src/game/stream.ts'); const t = M.stream ?? M; window.__stream = t; setInterval(() => t.fakeChat(false), 400); let k = 0; const am = [1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 20000, 30000]; setInterval(() => t.donation({ nick: '시험' + (k % 7), amount: am[k++ % am.length], text: '시험 후원' }), 20000) }).catch((e) => log('채팅 흉내 실패', String(e).slice(0, 200)))
let pi = 0, areaT = Date.now()
while (Date.now() < end) {
  await sleep(10000); n++
  let s; try { s = await Promise.race([st(), sleep(20000).then(() => { throw new Error('20초 동안 답 없음') })]) } catch (e) { log('!!! 상태를 못 읽음', String(e).slice(0, 200)); if (page.isClosed() || !browser.isConnected()) break; continue }
  const dt = (Date.now() - pt) / 1000
  const line = `지역${s.area} Lv${s.lv} 체력${s.hp}${s.alive ? '' : ' 죽음'}${s.down ? ' 쓰러짐' : ''} 틱/초 ${((s.tick - prev.tick) / dt).toFixed(0)} fps ${((s.fr - prev.fr) / dt).toFixed(0)} 화질${s.q} 힙${s.heap} 도형${s.geo} 그림${s.tex} 셰이더${s.prog} 그래픽메모리${s.vram} 몹${s.mon} 템${s.drops} DOM${s.dom} ${n % 3 === 0 ? rss() : ''}${s.lost ? ' !!! 맥락 잃음' : ''}${s.load ? ' 로딩중' : ''}${s.cov ? ' 덮개' : ''} ${s.phase} 긴프레임${JSON.stringify(s.long)}`
  if (n % 3 === 0 || s.lost || s.phase !== 'playing' || (s.tick - prev.tick) / dt < 45 || s.long.some((x) => x[1] > 1000)) log(line)
  if (s.phase === 'over' || (s.tick - prev.tick) / dt < 5) { await page.screenshot({ path: `${OUT}/stop_${n}.jpg`, type: 'jpeg', quality: 80 }).catch(() => {}); log('사진 stop_' + n) }
  prev = s; pt = Date.now()
  if (n % 30 === 0) await page.screenshot({ path: `${OUT}/s_${n}.jpg`, type: 'jpeg', quality: 80 }).catch(() => {})
  // 지역마다 45 ~ 90초 싸우고 문으로 다음 지역 (문 앞에 세우고 F)
  if (Date.now() - areaT > (s.area === 0 ? 25000 : 75000) && s.alive && !s.down && !s.cov) {
    const to = path[pi % path.length]
    const ok = await page.evaluate((to) => { const p = window.__bd.state().players[window.__bd.me()], ex = window.__bd.layout().exits, e = ex.find((q) => q.to === to); if (!e) return JSON.stringify(ex.map((q) => q.to)); window.__auto = false; p.x = e.x; p.y = e.y; p.exitLock = 0; return true }, to)
    if (ok === true) { await sleep(300); await page.keyboard.down('KeyF'); await sleep(500); await page.keyboard.up('KeyF'); await sleep(500); await page.evaluate(() => { window.__auto = true }); pi++; areaT = Date.now() } else { log('문 없음', to, ok); pi++ }
  }
  // 가끔 창 · 시점
  if (n % 7 === 0) { for (const k of ['KeyI', 'KeyI', 'KeyK', 'KeyK', 'KeyM', 'KeyM']) { await page.keyboard.press(k); await sleep(400) } }
  if (n % 23 === 0) await page.keyboard.press('KeyB')
  if (E.G && n % 40 === 0) await page.keyboard.press('KeyG')
}
log('끝', JSON.stringify(await st().catch((e) => String(e))))
await browser.close()
