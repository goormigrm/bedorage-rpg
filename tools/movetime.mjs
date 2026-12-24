// 지역을 옮길 때의 덮개 시간 · 멈춤을 잰다 (2026-12-24): 진짜 문으로 걸어 다니며, 덮개가 걸린 시간 · 가장 긴 장면 간격 · 판(시뮬)이 멈춘 시간을 적는다.
//   npm run build && npx vite preview --port 4173 --strictPort &   →   CPUT=4 SEED=11 node tools/movetime.mjs 4173 14 2 1,2,3 [사진 폴더]
//   뜻: <포트> <지역에 머무는 초(그동안 다음 지역을 미리 준비한다)> <문 앞에서 걷는 초> <지역 차례> · CPUT = CPU 를 몇 배 느리게 · SEED = 같은 모드 · 시점 차례로
// 옛 판과 견줄 때는 두 판을 번갈아 재어라 — 이 PC 는 다른 일이 돌아 차례로 재면 거꾸로 나온 적이 있다.
// 윈도우 크롬을 WSL 에서 띄워 재면 화면 합성이 소프트웨어라(chrome://gpu "Compositing: Software only") HUD · 덮개를 화면에 올리는 값이 몇 배로 부푼다. 병렬 셰이더 컴파일은 거꾸로 거기서만 된다.
import { chromium } from 'playwright'
import { gpuLaunch } from './gpu.mjs'
const [port, stay, near] = process.argv.slice(2).map(Number), walk = process.argv[5].split(',').map(Number), dir = process.argv[6], sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await chromium.launch(gpuLaunch('--mute-audio')), p = await b.newPage({ viewport: { width: 1920, height: 1080 } })
await p.addInitScript(() => { localStorage.setItem('brpg.muted', '1'); localStorage.setItem('brpg.skin', 'dark'); localStorage.setItem('brpg.view', 'quarter'); localStorage.setItem('brpg.tut', '["off"]') })
p.on('pageerror', (e) => console.log('오류', String(e.stack ?? e).slice(0, 300)))
await p.goto(`http://localhost:${port}/bedorage-rpg/?shot=1&nocheck=1`)
const click = (t) => p.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t && !b.disabled)?.click(), t)
await p.waitForFunction(() => !!document.querySelector('#btn-host') && !document.querySelector('#boot:not(.done)'), null, { timeout: 90000 }); await sleep(1200)
await click('게임 만들기'); await sleep(600); await click('만들기'); await sleep(2000)
if (process.env.SEED) await p.evaluate((s) => { crypto.getRandomValues = (a) => (a.fill(Number(s)), a); Math.random = ((x) => () => (x = (x * 16807) % 2147483647) / 2147483647)(Number(s)) }, process.env.SEED)
await click('▶ 게임 시작')
await p.waitForFunction(() => { const S = window.__session; return S?.renderer?.ready && !S.loadEl && !S.renderer.covering && !document.querySelector('.game-load') }, null, { timeout: 180000 })
if (process.env.CPUT) { const c = await p.context().newCDPSession(p); await c.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.CPUT) }) }
await p.evaluate(() => {
  document.querySelector('.ending.intro .ending-go')?.click()
  const S = window.__session
  setInterval(() => { for (const q of S.state.players) { q.hp = q.maxHp; q.downed = false } for (const m of S.state.monsters) m.pow = 0 }, 50)
  window.__m = { gaps: [], stalls: [] }
  let last = performance.now(), lt = S.state.tick, at = last
  const c = new MessageChannel(); c.port1.onmessage = () => { const n = performance.now(); if (n - last > 40) window.__m.gaps.push(Math.round(n - last)); last = n; if (S.state.tick !== lt) { if (n - at > 60) window.__m.stalls.push(Math.round(n - at)); lt = S.state.tick; at = n } c.port2.postMessage(0) }; c.port2.postMessage(0)
})
const take = () => p.evaluate(() => { const m = window.__m; window.__m = { gaps: [], stalls: [] }; return { gaps: m.gaps, stalls: m.stalls } })
const st = () => p.evaluate(() => { const S = window.__session; return { a: S.viewArea, skin: document.documentElement.classList.contains('skin-bright') ? '☀' : '🌙', fps: S.input.fps, lock: S.input.pointerLocked, sw: document.querySelector('.swcol')?.hidden, job: S.skinJob && `${S.skinJob.area}${S.skinJob.done ? '끝' : '중'}`, lv: S.gfx.level, tex: S.renderer.gl.info.memory.textures, geo: S.renderer.gl.info.memory.geometries } })
const sum = (a) => `${a.length}번 최대 ${Math.max(0, ...a)}`
for (const to of walk) {
  await sleep(stay * 1000); await take()
  await p.evaluate((to) => {
    const S = window.__session, me = S.state.players[0], l = window.__bd.layout(), e = l.exits.find((e) => e.to === to), o = l.exits.find((x) => x.to !== to) ?? { x: me.x, y: me.y }
    S.state.monsters = S.state.monsters.filter((m) => Math.hypot(m.x - e.x, m.y - e.y) > 900)
    me.x = e.arrive.x; me.y = e.arrive.y; me.exitLock = 0
  }, to)
  await sleep(near * 1000)
  const s0 = await st(), g0 = await take()
  await p.evaluate((to) => { const S = window.__session, me = S.state.players[0], e = window.__bd.layout().exits.find((e) => e.to === to); me.x = e.x; me.y = e.y; me.exitLock = 0; window.__t = 0; const a = S.viewArea; const f = () => { if (!window.__t && S.viewArea !== a) window.__t = performance.now(); if (window.__t && !S.renderer.covering && !S.loadEl) { window.__d = performance.now() - window.__t; return } requestAnimationFrame(f) }; window.__d = 0; f() }, to)
  await sleep(200); await p.keyboard.down('KeyF'); await sleep(250); await p.keyboard.up('KeyF')
  if (dir) { await sleep(450); await p.screenshot({ path: `${dir}/${to}_덮개.jpg`, type: 'jpeg', quality: 70 }) }
  await p.waitForFunction(() => window.__d > 0, null, { timeout: 150000 }).catch(() => console.log('못 넘어감', to))
  const d = await p.evaluate(() => window.__d), g1 = await take(); await sleep(1000); const s = await st(), g2 = await take()
  console.log(`${s0.a}→${s.a} ${s0.skin}${s.skin} ${s.fps ? '3인칭' : '쿼터'}${s.fps ? (s.lock ? '(잠금)' : '(안 잠김)') : ''} 덮개 ${(d / 1000).toFixed(2)}초 · 긴 장면 ${sum(g1.gaps)} · 판 멈춤 ${sum(g1.stalls)} | 문 앞(${s0.job}) 장면 ${sum(g0.gaps)} 판 ${sum(g0.stalls)} | 뒤 1초 ${sum(g2.gaps)} | 화질 ${s.lv} 그림 ${s.tex} 도형 ${s.geo}`)
  if (dir) await p.screenshot({ path: `${dir}/${to}.jpg`, type: 'jpeg', quality: 80 })
}
await b.close(); process.exit(0)