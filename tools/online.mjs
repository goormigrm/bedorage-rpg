// 온라인 버벅임 시험 (2026-12-23 사용자: "실제 브라우저 3~4개 띄워서 온라인 상황에서 버벅임 없이 돌아가는지도 꼭 테스트"):
// 브라우저 N 개(따로 프로세스 · 따로 저장소)가 진짜 중계기 · WebRTC 로 한 방에 모여 봇 손놀림으로 싸우며 지역을 옮긴다. 모드 · 시점은 맵 · 자리마다 다르다(2026-12-24).
// 개발 서버가 있어야 한다(세이브 만들기가 /src 를 부른다). 파일이 바뀌어도 새로 고치지 않게 감시를 끈 서버를 권한다.
//   node tools/online.mjs <지역,지역…> [지역마다 초]
//   PORT(5173) · N(4) · JOIN=1(마지막 사람은 도중 난입) · NET='&lag=35&jitter=25&loss=1'(망 흉내) · PROF=1(긴 프레임마다 무엇을 하고 있었나) · W · H · CHARS · WEAK=1(마지막 사람은 느린 노트북 흉내) · OUT(사진 폴더)
import { chromium } from 'playwright'
import { gpuLaunch } from './gpu.mjs'
const URL = `http://localhost:${process.env.PORT ?? 5173}/bedorage-rpg/?shot=1&nocheck=1${process.env.NET ?? ''}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const t0 = Date.now()
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a)
// WEAK=1: 마지막 사람만 느린 노트북 흉내 (그래픽카드 없이 CPU 로 그리고 CPU 를 반으로 늦춘다 — weak.mjs 와 같은 조건). 남은 사람이 따라 느려지는지 본다
const WEAK = process.env.WEAK === '1'
const openBrowser = (weak) => {
  const o = gpuLaunch('--enable-gpu-rasterization')
  return chromium.launch(weak ? { ...o, env: { ...o.env, GALLIUM_DRIVER: 'llvmpipe', LP_NUM_THREADS: '8' } } : o)
}

async function person(browser, name, { char = 'chim', level = 1, act = 0, w = 1280, h = 720 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => log(name, '페이지 오류', String(e).slice(0, 300)))
  page.on('console', (m) => {
    const t = m.text()
    if (m.type() === 'error' && !/WebSocket|nostr|relay|stun|ERR_|Failed to load resource|handshake/i.test(t)) log(name, '콘솔 오류', t.slice(0, 300))
  })
  // RELAY=7777: 공개 중계기를 두드리지 않게 이 PC 안의 중계기로 (먼저 node tools/crowd/relay.mjs 7777)
  if (process.env.RELAY) await page.addInitScript((port) => { const N = window.WebSocket, map = new Map(); window.WebSocket = class extends N { constructor(u, p) { const s = String(u); if (/^wss:/.test(s)) { if (!map.has(s)) map.set(s, map.size); super(`ws://localhost:${port}/r${map.get(s)}`) } else super(u, p) } } }, process.env.RELAY)
  await page.addInitScript(({ name }) => {
    localStorage.setItem('brpg.muted', '1')
    localStorage.setItem('bd.nick', name)
  }, { name })
  await page.goto(URL)
  await page.waitForFunction(() => !!document.querySelector('#btn-host'), null, { timeout: 90000 })
  // 세이브: 봇 한 벌(그 레벨 장비 · 스킬 · 능력치) + 연 막까지의 퀘스트 · 웨이포인트
  await page.evaluate(async ({ char, level, act }) => {
    const base = location.origin + '/bedorage-rpg/src/'
    const bs = await import(base + 'core/botsheet.ts')
    const world = await import(base + 'core/world.ts')
    const quests = world.QUESTS.map((q) => (q.act < act ? 3 : 0))
    const sh = bs.botSheet(char, level, level, 7, quests, world.questPoints(quests))
    sh.quests = quests
    // 마을 웨이포인트만 (모두 주면 마을 들판 문이 그 막의 가장 먼 곳 — 보스 방으로 곧장 보냈다)
    sh.wps = world.WAYPOINTS.reduce((m, id) => (world.AREAS[id].act <= act && world.AREAS[id].kind === 'town' ? m | world.wpBit(id) : m), 0)
    sh.gold = 5000
    localStorage.setItem('brpg.save.v1', JSON.stringify({ v: 1, chars: { [char]: sh }, updated: Date.now() }))
  }, { char, level, act })
  await page.reload()
  await page.waitForFunction(() => !!document.querySelector('#btn-host') && !!window.__lobby, null, { timeout: 90000 })
  // 열면 늘 새로 시작 — 심은 세이브를 불러온다
  await page.evaluate((char) => (window.__lobby.loadSlot(1), window.__lobby.selectChar(char)), char)
  await sleep(500)
  return { name, page, ctx }
}

const btn = (page, text) => page.evaluate((t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t && !b.disabled)?.click() ?? null, text)

async function host(p, { lim = 5, size = 4 } = {}) {
  await btn(p.page, '게임 만들기')
  await sleep(600)
  await p.page.evaluate(({ lim, size }) => {
    document.querySelector(`#seg-lvlim button[data-v="${lim}"]`)?.click()
    document.querySelector(`#seg-size button[data-v="${size}"]`)?.click()
  }, { lim, size })
  await btn(p.page, '만들기')
  await sleep(1500)
}

async function roomRow(p, hostName) {
  return p.page.evaluate((n) => {
    const row = [...document.querySelectorAll('#rooms .room')].find((r) => r.innerText.includes(n))
    if (!row) return null
    const b = row.querySelector('button[data-code]')
    return { text: row.innerText.replace(/\s+/g, ' '), disabled: !!b?.disabled, title: row.querySelector('.pill')?.getAttribute('title') ?? '' }
  }, hostName)
}

async function waitRoom(p, hostName, ms = 60000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const r = await roomRow(p, hostName)
    if (r) return r
    await p.page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '새로고침')?.click())
    await sleep(2000)
  }
  return null
}

async function join(p, hostName) {
  await p.page.evaluate((n) => {
    const row = [...document.querySelectorAll('#rooms .room')].find((r) => r.innerText.includes(n))
    row?.querySelector('button[data-code]')?.click()
  }, hostName)
}

const [areasS = '0,1,11,29', secS = '35'] = process.argv.slice(2)
const N = Number(process.env.N ?? 4), w = Number(process.env.W ?? 1280), h = Number(process.env.H ?? 720), LATE = process.env.JOIN === '1'
const CH = ['chim', 'magic', 'oknyang', 'seungwoo'], names = ['방장', '손님B', '손님C', '손님D']
const chars = process.env.CHARS?.split(',') ?? CH
const bs = await Promise.all(Array.from({ length: N }, (_, i) => openBrowser(WEAK && i === N - 1)))
const P = []
for (let i = 0; i < N; i++) P.push(await person(bs[i], names[i], { char: chars[i], level: 30, act: 3, w, h }))
for (const [i, p] of P.entries()) await p.page.evaluate((s) => localStorage.setItem('brpg.skin', s), i % 2 ? 'bright' : 'dark')
if (WEAK) await (await P[N - 1].ctx.newCDPSession(P[N - 1].page)).send('Emulation.setCPUThrottlingRate', { rate: 2 })
log('사람', N, `${w}x${h}`, URL, WEAK ? '· 마지막 사람은 느린 노트북 흉내' : '')
await host(P[0], { lim: 0 })
const inGame = (p) => p.page.waitForFunction(() => window.__bd?.phase?.() === 'playing' && window.__session?.renderer?.ready && !window.__session.renderer.covering && !document.querySelector('.game-load'), null, { timeout: 150000 })
const rec = (p, i) => p.page.evaluate(async (i) => {
  document.querySelector('.ending.intro .ending-go')?.click()
  const S = window.__session, R = S.renderer
  window.__sim = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/core/sim.ts')))
  const F = (window.__f = []); let last = performance.now(), lt = -1, la = last
  // [끝난 때, 프레임 간격, 틱, 덮개, 지역, 이 프레임 그리기 ms, 셰이더 수]
  const d0 = R.draw; let draw = 0; R.draw = function (...a) { const s = performance.now(); d0.apply(this, a); draw = performance.now() - s }
  const SL = (window.__slow = []), rb = R.gl.renderBufferDirect
  R.gl.renderBufferDirect = function (...x) { const t = performance.now(); rb.apply(this, x); const d = performance.now() - t; if (d > 20 && !R.covering) { const m = x[3], o = x[4], path = []; for (let q = o, i = 0; i < 5 && q; i++, q = q.parent) path.push(q.name || q.type); SL.push(`${S.viewArea} 틱${S.state.tick} ${d.toFixed(0)}ms ${m.type} [${m.transparent ? '투명 ' : ''}${m.opacity} ${['map', 'normalMap', 'alphaMap', 'emissiveMap', 'aoMap'].filter((k) => m[k])} side${m.side} vc${+m.vertexColors} at${m.alphaTest} ${m.customProgramCacheKey?.().slice(0, 60)}] 묶음${+!!o.isInstancedMesh} 색${+!!o.instanceColor} 뼈${+!!o.isSkinnedMesh} 받${+o.receiveShadow} ${path.join('<')} ${Object.keys(x[2].attributes)} 렌더러${R === window.__session.renderer}`.replace(/\s+/g, ' ')) } }
  const loop = () => { const n = performance.now(), t = window.__bd.tick(); F.push([n, n - last, t, S.renderer.covering ? 1 : 0, S.viewArea, draw, S.renderer.gl.info.programs.length]); last = n; requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
  const inp = S.input, s0 = inp.sample.bind(inp); window.__warps = []; const done = new Set()
  inp.sample = (...a) => {
    const base = s0(...a), st = S.state, lp = S.cfg.localPlayer
    for (const [T, to] of window.__warps) if (st.tick === T && !done.has(T)) { done.add(T); st.players.forEach((q, k) => { if (!q.left && !q.vacant && q.area !== to) window.__sim.warpPlayer(st, S.mapOf, k, to) }) }
    if (!window.__auto) return base
    const o = S.botFor(lp, 'normal'), me = st.players[lp], r = (o.aim / 1024) * Math.PI * 2
    if (inp.fps) { const d = Math.atan2(Math.sin(r - inp.yaw), Math.cos(r - inp.yaw)); inp.yaw += Math.max(-0.09, Math.min(0.09, d * 0.25)); inp.pitch = -0.1 }
    else { const d = (o.aimDist ?? 40) * 4, q = S.renderer.worldToScreen((me.x + Math.cos(r) * d) / 32, 0.6, (me.y + Math.sin(r) * d) / 32); inp.mouse.x += (q.x - inp.mouse.x) * 0.3; inp.mouse.y += (q.y - inp.mouse.y) * 0.3 }
    return { ...base, ...o, cmd: base.cmd, arg: base.arg }
  }
  window.__auto = true
}, i)
const first = LATE ? P.slice(0, -1) : P
for (const p of first.slice(1)) { const t = Date.now(); if (!(await waitRoom(p, '방장', 90000))) { log(p.name, '방을 못 찾음'); process.exit(1) } log(p.name, '방 찾음', ((Date.now() - t) / 1000).toFixed(1) + '초'); await join(p, '방장'); await sleep(2500) }
for (const p of first.slice(1)) await btn(p.page, '준비')
await sleep(1500); await btn(P[0].page, '▶ 게임 시작')
await Promise.all(first.map(inGame)); log('시작')
const PROF = process.env.PROF === '1', cdps = new Map()
const prof = async (p) => { if (!PROF) return; const c = await p.ctx.newCDPSession(p.page); await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 1000 }); await c.send('Profiler.start'); await p.page.evaluate(() => { const __syncMark = () => { const e = performance.now() + 60; let k = 0; while (performance.now() < e) k += Math.sqrt(k + 1); return k }; window.__syncAt = performance.now(); __syncMark() }); cdps.set(p, c) }
for (const [i, p] of first.entries()) { await prof(p); await rec(p, i); if (i % 2 === 0) await p.page.keyboard.press('KeyB') }
const live = [...first]
const one = async (p) => p.page.evaluate(() => { const b = window.__bd, n = b.net(); return { tick: b.tick(), st: b.stalls(), delay: b.delay(), rtt: Math.round(n.rtt), peers: n.peers, res: b.resyncs(), gfx: b.gfx(), prog: b.gpu(), mon: window.__session.view().monsters.length, h: b.hashes() } })
const marks = [], areas = areasS.split(',').map(Number)
for (const [k, a] of areas.entries()) {
  const ticks = await Promise.all(live.map((p) => p.page.evaluate(() => window.__bd.tick()))), T = Math.max(...ticks) + 90
  for (const p of live) await p.page.evaluate(([T, a]) => window.__warps.push([T, a]), [T, a])
  if (k === 1 && LATE) {
    const p = P[N - 1]; await sleep(6000); const t = Date.now()
    if (await waitRoom(p, '방장', 90000)) { await join(p, '방장'); await inGame(p); log(p.name, '난입 끝', ((Date.now() - t) / 1000).toFixed(1) + '초'); await rec(p, N - 1); live.push(p) } else log('난입할 방을 못 찾음')
  }
  await sleep(Number(secS) * 1000)
  const s = await Promise.all(live.map(one))
  log(`지역 ${a}:`, s.map((x, i) => `${live[i].name} t${x.tick} 멈춤${x.st.count}/${x.st.ms}ms 기다림${x.st.waits}/${x.st.waitMs}ms 지연${x.delay} rtt${x.rtt} 리싱크${x.res} 화질${x.gfx.level ?? JSON.stringify(x.gfx)} 몹${x.mon}`).join('\n      '))
  const hs = s.map((x) => x.h), common = Object.keys(hs[0]).filter((t) => hs.every((q) => t in q)); log('  해시 같음', common.filter((t) => hs.every((q) => q[t] === hs[0][t])).length + '/' + common.length)
  if (process.env.OUT) await Promise.all(live.map((p, i) => p.page.screenshot({ path: `${process.env.OUT}/on-${a}-${i}.jpg`, type: 'jpeg', quality: 80 })))
}
const profs = []
for (const p of live) { const L = await p.page.evaluate(() => window.__slow); if (L.length) console.log('느린 그리기', p.name, '\n  ' + L.join('\n  ')) }
for (const p of live) if (cdps.has(p)) { const { profile } = await cdps.get(p).send('Profiler.stop'); profs.push([p, profile, await p.page.evaluate(() => [window.__syncAt, window.__f])]) }
for (const [p, pr, [syncAt, f]] of profs) {
  const by = new Map(pr.nodes.map((n) => [n.id, n])), par = new Map(); for (const n of pr.nodes) for (const c of n.children ?? []) par.set(c, n.id)
  const at = []; let t = pr.startTime; pr.samples.forEach((s, i) => { t += pr.timeDeltas[i]; at.push(t) })
  const mark = pr.samples.findIndex((s) => { for (let n = s; n; n = par.get(n)) if (by.get(n).callFrame.functionName === '__syncMark') return true; return false })
  const off = at[mark] / 1000 - syncAt
  console.log('=== 긴 프레임 속', p.name, '표시', mark)
  let area = -1, a0 = 0
  for (const x of f) { if (x[4] !== area) { area = x[4]; a0 = x[0] } if (x[1] < 60 || (x[3] && !process.env.COV)) continue
    const lo = (x[0] - x[1] + off) * 1000, hi = (x[0] + off) * 1000, inc = new Map(), self = new Map()
    pr.samples.forEach((s, i) => { if (at[i] < lo || at[i] > hi) return; const d = (pr.timeDeltas[i] ?? 0) / 1000, seen = new Set(); const nm = (n) => { const c = by.get(n).callFrame; return `${c.functionName || '(익명)'}@${c.url.split('/').pop().split('?')[0]}:${c.lineNumber + 1}` }
      self.set(nm(s), (self.get(nm(s)) ?? 0) + d); for (let n = s; n; n = par.get(n)) { const k = nm(n); if (!seen.has(k)) { seen.add(k); inc.set(k, (inc.get(k) ?? 0) + d) } } })
    const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([n, v]) => `${n} ${v.toFixed(0)}`).join(' · ')
    console.log(`${area}+${((x[0] - a0) / 1000).toFixed(1)}s ${x[1].toFixed(0)}ms${x[3] ? ' (덮개)' : ''}\n   안: ${top(inc, 14)}\n   제: ${top(self, 5)}`) }
}
const out = await Promise.all(live.map((p) => p.page.evaluate(() => ({ f: window.__f }))))
await Promise.all(bs.map((b) => b.close()))
const q = (a, p) => a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(1) : '-'
console.log('사람 · 지역 | fps | p50 p95 p99 최대 | 분당 >34 >50 >100ms | 판이 멈춘 것(틱이 100ms 넘게 안 감)/분 · 최대 | 덮개 초')
for (const [i, o] of out.entries()) for (const a of new Set(o.f.map((x) => x[4]))) {
  const all = o.f.filter((x) => x[4] === a), f = all.filter((x) => !x[3]).slice(1), g = f.map((x) => x[1]).sort((x, y) => x - y), sum = g.reduce((x, y) => x + y, 0), min = sum / 60000
  let fr = 0, mx = 0, t0 = null, tk = -1; for (const x of f) { if (x[2] !== tk) { if (t0 !== null) { const d = x[0] - t0; if (d > 100 && d < 60000) fr++; mx = Math.max(mx, d < 60000 ? d : 0) } tk = x[2]; t0 = x[0] } }
  console.log(live[i].name, a, '|', (g.length / (sum / 1000)).toFixed(0), '|', q(g, 0.5), q(g, 0.95), q(g, 0.99), g.at(-1)?.toFixed(0), '|', (g.filter((x) => x > 34).length / min).toFixed(1), (g.filter((x) => x > 50).length / min).toFixed(1), (g.filter((x) => x > 100).length / min).toFixed(1), '|', (fr / min).toFixed(1), mx.toFixed(0), '|', (all.filter((x) => x[3]).reduce((s, x) => s + x[1], 0) / 1000).toFixed(1))
}
process.exit(0)
