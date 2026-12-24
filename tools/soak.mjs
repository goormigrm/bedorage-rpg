// 혼자 하는 판을 여러 조건으로 오래 돌려 멈춤 · 다운을 찾는다 (2026-12-23 방송 중 다운). 리눅스 · 윈도우 노드 둘 다에서 돈다.
//   node tools/soak.mjs '<JSON 설정>'   설정: name url min skin char view w h drive(bot|human|monkey) chat(초당 줄) don(초마다) join(시청자 수) warp(초마다 지역) hide(초마다 가림) skinEvery lobbyEvery level cpu(배율로 늦춤) heap(MB 한도) start(지역)
// url 은 stream 을 window.__stream 으로 내놓은 시험 빌드(HANDOVER). 끝나면 한 줄 요약(JSON) · 자세한 것은 out/<name>/log.txt · 멈춘 순간 사진 stop_*.jpg
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const { chromium } = await import('playwright').catch(() => import('playwright-core'))
const C = { name: 'x', url: 'http://localhost:4176/bedorage-rpg/', min: 12, skin: 'bright', char: 'cheolmyeon', view: 'quarter', w: 1920, h: 1080, drive: 'human', chat: 0, don: 0, join: 0, warp: 60, hide: 0, skinEvery: 0, lobbyEvery: 0, cpu: 1, ...JSON.parse(process.argv[2] ?? '{}') }
const OUT = `${process.env.OUT ?? '.frames/soak/out'}/${C.name}`; mkdirSync(OUT, { recursive: true }); writeFileSync(`${OUT}/log.txt`, '')
const t0 = Date.now(), min = () => (Date.now() - t0) / 60000, sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => appendFileSync(`${OUT}/log.txt`, `[${min().toFixed(2)}] ${a.join(' ')}\n`)
const bad = new Map(), note = (k) => { bad.set(k, (bad.get(k) ?? 0) + 1); if (bad.get(k) <= 3) log('!!!', k) }
let relay = 0, seed = [...C.name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7); const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32), pick = (a) => a[(rnd() * a.length) | 0]
const wsl = existsSync('/dev/dxg'), args = ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info', '--ignore-gpu-blocklist', ...(wsl ? ['--use-gl=angle', '--use-angle=gl-egl'] : [`--use-angle=${C.angle ?? 'd3d11'}`]), ...(C.heap ? [`--js-flags=--max-old-space-size=${C.heap}`] : []), ...(C.args ?? [])]
const browser = await chromium.launch({ channel: C.channel ?? 'chrome', headless: C.headed !== true, args, ...(wsl ? { env: { GALLIUM_DRIVER: 'd3d12', ...process.env } } : {}) })
browser.on('disconnected', () => { if (!done) note('브라우저가 죽음') })
let done = false
const page = await (await browser.newContext({ viewport: { width: C.w, height: C.h } })).newPage()
page.on('crash', () => note('탭이 죽음(crash)'))
page.on('pageerror', (e) => note('오류 ' + String(e.stack ?? e).replace(/\s+/g, ' ').slice(0, 420)))
page.on('console', (m) => { const t = m.text(); if (/relay failure|WebSocket/.test(t)) { relay++; return } if (m.type() === 'error' || /context lost|GL_INVALID|WebGL: |OUT_OF_MEMORY/i.test(t)) note('콘솔 ' + t.replace(/\s+/g, ' ').slice(0, 260)) })
page.on('dialog', (d) => d.dismiss().catch(() => {}))
if (C.save) C.saved = JSON.parse(readFileSync(C.save, 'utf8'))
await page.addInitScript((C) => {
  if (C.saved && !localStorage.getItem('brpg.save.v1')) for (const k in C.saved) localStorage.setItem(k, C.saved[k])
  if (!localStorage.getItem('brpg.skin')) { localStorage.setItem('brpg.skin', C.skin); localStorage.setItem('brpg.view', C.view) }
  const raf = window.requestAnimationFrame.bind(window), held = []; window.requestAnimationFrame = (f) => (window.__hid ? held.push(f) : raf(f)); window.__hide = (on) => { window.__hid = on; if (!on) for (const f of held.splice(0)) raf(f) }
  // 오래 멈춘 프레임을 페이지 안에서도 센다
  const F = (window.__f = { n: 0, long: [], last: performance.now() }); const loop = () => { const n = performance.now(), d = n - F.last; F.n++; if (d > 300) F.long.push([Math.round(n / 1000), Math.round(d)]); F.last = n; requestAnimationFrame(loop) }; requestAnimationFrame(loop)
  // 시험 방이 진짜 대기실 목록에 뜨지 않게 이 PC 안의 중계기로 (real=1 이면 공개 중계기 그대로)
  if (!C.real) { const W = window.WebSocket, map = new Map(); window.WebSocket = class extends W { constructor(u, p) { const s = String(u); if (/^wss:/.test(s)) { if (!map.has(s)) map.set(s, map.size); super(`ws://localhost:${C.relay ?? 7777}/r${map.get(s)}`) } else super(u, p) } } }
  window.__pcMade = 0; const N = window.RTCPeerConnection; window.RTCPeerConnection = class extends N { constructor(...a) { super(...a); window.__pcMade++ } }
}, C)
const click = (t) => page.evaluate((t) => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t && !b.disabled); b?.click(); return !!b }, t)
const lobbyReady = () => page.waitForFunction(() => !!document.querySelector('#btn-host') && !document.querySelector('#boot:not(.done)'), null, { timeout: 90000 })
/** 사람처럼 방을 만들고 시작한다 */
const enter = async () => {
  await lobbyReady(); await sleep(1500)
  await page.evaluate(([c, saved]) => { if (saved) window.__lobby?.loadSlot?.(1); window.__lobby?.selectChar?.(c) }, [C.char, !!C.saved]); await sleep(400)
  await click('게임 만들기'); await sleep(800); if (C.tier) await page.evaluate((t) => document.querySelectorAll('#seg-tier button')[t]?.click(), C.tier); await sleep(200); await click('만들기'); await sleep(2500); await click('▶ 게임 시작')
  await page.waitForFunction(() => window.__bd?.phase?.() === 'playing' && window.__session?.renderer?.ready && !document.querySelector('.game-load'), null, { timeout: 180000 })
  await sleep(1500)
  await page.evaluate(({ C }) => {
    document.querySelector('.ending.intro .ending-go')?.click()
    const S = window.__session; window.__auto = C.drive !== 'monkey'
    if (C.start !== undefined) for (const p of S.state.players) { p.wps = 0x7fffffff; p.level = Math.max(p.level, C.level ?? 30) }
    const inp = S.input, s0 = inp.sample.bind(inp)
    inp.sample = (...a) => {
      const base = s0(...a); if (!window.__auto) return base
      const o = S.botFor(S.cfg.localPlayer, 'normal'), r = (o.aim / 1024) * Math.PI * 2
      if (inp.fps) { const d = Math.atan2(Math.sin(r - inp.yaw), Math.cos(r - inp.yaw)); inp.yaw += Math.max(-0.09, Math.min(0.09, d * 0.25)); inp.pitch = -0.1 }
      return { ...base, ...o, cmd: base.cmd || o.cmd, arg: base.cmd ? base.arg : o.arg }
    }
  }, { C })
}
// 답이 없으면 그때 돌고 있던 자리를 적는다 (끝없는 되풀이를 찾는다)
const dbg = await page.context().newCDPSession(page); await dbg.send('Debugger.enable')
dbg.on('Debugger.paused', async (e) => { log('돌고 있던 자리', JSON.stringify(e.callFrames.slice(0, 25).map((f) => `${f.functionName}@${f.url.split('/').at(-1)}:${f.location.lineNumber + 1}:${f.location.columnNumber}`))); await dbg.send('Debugger.resume').catch(() => {}) })
if (C.cpu > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: C.cpu })
const T0 = Date.now()
await page.goto(C.url + '?shot=1&nocheck=1' + (C.q ?? ''))
await enter(); log('판 시작', ((Date.now() - T0) / 1000).toFixed(1) + '초', '방', await page.evaluate(() => window.__session.cfg.link?.code))
const feed = () => page.evaluate((C) => {
  const t = window.__stream; if (!t || window.__fed) return; window.__fed = true; t.tried = true
  const say = ['ㅋㅋㅋㅋㅋㅋㅋ', '와 미쳤다', '{:d_70:}{:d_71:}', '저거 피해!!', '아니 이걸 죽네 ㅋㅋ', '🥚🥚🥚', '형 뒤에', '가'.repeat(180), '!참여', '!참여', 'ㄷㄷㄷ', 'https://example.com/aaa', '   ', '<b>안녕</b>', '배도라지 화이팅'], names = Array.from({ length: 900 }, (_, i) => ['익명의알', '철수', '방구석', 'viewer_', '김치전'][i % 5] + i)
  let k = 0
  if (C.chat) setInterval(() => { for (let i = 0; i < Math.ceil(C.chat / 10); i++) t.chat?.({ nick: names[(Math.random() * names.length) | 0], text: say[k++ % say.length] }) }, 100)
  const am = [1000, 1500, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 20000, 30000, 100000]; let d = 0
  if (C.don) setInterval(() => t.donation({ nick: d % 5 ? '후원' + (d % 9) : '익명의 후원자', amount: am[d++ % am.length], text: say[d % say.length] }), C.don * 1000)
}, C).catch((e) => note('채팅 흉내 실패 ' + String(e).slice(0, 120)))
if (C.chat || C.don) await feed()
const st = () => page.evaluate(() => { const S = window.__session, F = window.__f; if (!S || !document.querySelector('.game-root')) return { lobby: true, fr: F.n, long: F.long.splice(0) }
  const s = S.state, p = s.players[S.cfg.localPlayer], g = S.renderer.gl, i = g.info
  return { tick: s.tick, phase: s.phase, area: p.area, lv: p.level, hp: Math.round(p.hp), alive: p.alive, out: p.out, fr: F.n, long: F.long.splice(0), heap: Math.round(performance.memory.usedJSHeapSize / 1e6), geo: i.memory.geometries, tex: i.memory.textures, prog: i.programs.length, lost: g.getContext().isContextLost(), q: S.gfx.level, mon: S.view().monsters.length, drops: S.view().drops.length, dom: document.getElementsByTagName('*').length, cov: S.renderer.covering, load: !!S.loadEl, paused: S.paused, over: S.overlay.hidden ? '' : S.overlay.innerText.replace(/\s+/g, ' ').slice(0, 60), errbtn: document.querySelector('.errbtn')?.textContent ?? '', pc: window.__pcMade, msg: S.message, hidden: document.hidden } })
const K = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'KeyQ', 'KeyE', 'KeyR', 'KeyF', 'Digit1', 'Digit2', 'Digit3', 'KeyT', 'KeyI', 'KeyK', 'KeyC', 'KeyJ', 'KeyM', 'KeyB', 'AltLeft', 'KeyN', 'Tab', 'Escape', 'KeyV', 'KeyH', 'KeyX', 'KeyZ', 'Enter'], hold = new Set()
/** 사람 흉내: 봇이 싸우는 동안 창을 열고 닫고 가방 · 상점 단추를 누른다 (human) · 아무 키 · 아무 곳 누르기 (monkey) */
const act = async () => {
  if (C.drive === 'bot') return
  const wild = C.drive === 'monkey'
  for (let i = 0; i < (wild ? 12 : 3); i++) {
    const k = rnd()
    if (k < (wild ? 0.45 : 0.4)) {
      const key = pick(wild ? K : ['KeyI', 'KeyK', 'KeyC', 'KeyJ', 'KeyM', 'Escape', 'KeyB', 'AltLeft', 'KeyF', 'Digit3'])
      if (wild && rnd() < 0.4) { if (hold.has(key)) { hold.delete(key); await page.keyboard.up(key) } else { hold.add(key); await page.keyboard.down(key) } } else await page.keyboard.press(key, { delay: 30 })
    } else if (k < 0.7) await page.mouse.move(rnd() * C.w, rnd() * C.h)
    else if (k < 0.85) { await page.mouse.down({ button: rnd() < 0.3 ? 'right' : 'left' }); await sleep(rnd() * 200); await page.mouse.up(); await page.mouse.up({ button: 'right' }) }
    else {
      // 열린 창의 단추 아무거나 (로비로 · 나가기 · 새로 고침 · 치지직 로그인은 빼고)
      const name = await page.evaluate((x) => { const b = [...document.querySelectorAll('.game-ui button, .game-ui [data-act], .game-ui .cell, .game-ui .slot, .overlay button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 4 && r.height > 4 && !b.disabled && !/로비|나가|새로 고침|로그인|연결|초기화|지우|삭제|모드|분위기|☀|🌙/.test(b.textContent + b.title) }); const q = b[(x * b.length) | 0]; q?.click(); return q ? (q.textContent || q.className).slice(0, 20) : '' }, rnd()).catch(() => '')
      void name
    }
    await sleep(wild ? 40 : 250)
  }
}
let prev = await st(), pt = Date.now(), tWarp = Date.now(), tHide = Date.now(), tSkin = Date.now(), tLobby = Date.now(), tTour = Date.now(), tour = 0, stuck = 0, dark = 0, minFps = 999, maxHeap = 0, n = 0, fpsSum = 0, longest = 0, pausedSince = 0
const areas = new Set(), TOUR = [1, 9, 10, 11, 18, 14, 19, 20, 27, 23, 28, 29, 34, 31, 0, 6, 3]
while (min() < C.min) {
  await Promise.race([act(), sleep(20000)]).catch((e) => log('손', String(e).slice(0, 100)))
  if (Date.now() - pt < 5000) { await sleep(C.drive === 'bot' ? 1000 : 150); continue }
  n++
  let s; try { s = await Promise.race([st(), sleep(25000).then(() => { throw new Error('25초 동안 답 없음') })]) } catch (e) { note('페이지가 답하지 않음 ' + String(e).slice(0, 140)); for (let i = 0; i < 6; i++) { dbg.send('Debugger.pause').catch(() => {}); await sleep(400) } if (page.isClosed() || !browser.isConnected() || bad.has('탭이 죽음(crash)')) break; pt = Date.now(); continue }
  const dt = (Date.now() - pt) / 1000
  if (s.lobby) { note('저절로 로비로 나감'); await page.screenshot({ path: `${OUT}/lobby_${n}.jpg`, type: 'jpeg' }).catch(() => {}); await enter().catch((e) => note('다시 못 들어감 ' + String(e).slice(0, 100))); prev = await st(); pt = Date.now(); continue }
  const tps = (s.tick - prev.tick) / dt, fps = (s.fr - prev.fr) / dt
  areas.add(s.area); fpsSum += fps; if (!s.cov && !s.load) minFps = Math.min(minFps, fps); maxHeap = Math.max(maxHeap, s.heap); for (const [, d] of s.long) longest = Math.max(longest, d)
  if (n % 6 === 0 || tps < 40 || fps < 20 || s.lost) log(`지역${s.area} Lv${s.lv} 체력${s.hp}${s.alive ? '' : ' 죽음'} 틱 ${tps.toFixed(0)} fps ${fps.toFixed(0)} 화질${s.q} 힙${s.heap} 도형${s.geo} 그림${s.tex} 셰이더${s.prog} 몹${s.mon} 템${s.drops} DOM${s.dom} 연결${s.pc}${s.cov ? ' 덮개' : ''}${s.load ? ' 로딩' : ''}${s.paused ? ' 멈춤' : ''}${s.lost ? ' 맥락잃음' : ''} ${s.over} ${s.msg ?? ''} 긴프레임${JSON.stringify(s.long)}`)
  if (s.errbtn) note('오류 단추 ' + s.errbtn)
  if (s.lost) note('그래픽 맥락 잃음')
  // 멈춤: 메뉴를 연 것도 아닌데 판이 10초 넘게 안 간다 · 덮개가 20초 넘게 안 걷힌다
  stuck = tps < 3 && !s.over ? stuck + dt : 0; dark = s.cov || s.load ? dark + dt : 0
  if (stuck > 10) log('멈춘 까닭', JSON.stringify(await page.evaluate(async () => { const S = window.__session, t0 = performance.now(), L = S.lockstep; let calls = 0; const f = S.tick; S.tick = function () { calls++; return f.call(this) }
    const w = await new Promise((r) => { const k = new Worker(URL.createObjectURL(new Blob(['onmessage=()=>postMessage(0)']))); k.onmessage = () => r(Math.round(performance.now() - t0)); k.onerror = (e) => r('오류 ' + e.message); k.postMessage(0); setTimeout(r, 5000, '5초 안에 답 없음') })
    await new Promise((r) => setTimeout(r, 1000)); delete S.tick
    return { 틱부름: calls, 잰시간: Math.round(performance.now() - t0), 새워커: w, acc: S.acc, 지난틱: Math.round(performance.now() - S.lastTick), 기다림: S.stallSince, 다모임: L?.hasAll(S.state.tick), 덮개: S.renderer.covering, 끝남: S.disposed, 워커: !!S.ticker?.worker, 대신: S.ticker?.fallback } }).catch((e) => String(e))))
  if (stuck > 10) { note(`판이 멈춤 ${s.phase} 멈춤표시 ${s.paused} 글 "${s.msg}"`); await page.screenshot({ path: `${OUT}/stop_${n}.jpg`, type: 'jpeg' }).catch(() => {}); stuck = 0 }
  if (dark > 20) { note('덮개가 안 걷힘'); await page.screenshot({ path: `${OUT}/cover_${n}.jpg`, type: 'jpeg' }).catch(() => {}); dark = 0 }
  if (s.over && !/일시정지|메뉴|설정/.test(s.over)) { pausedSince ||= Date.now(); if (Date.now() - pausedSince > 6000) { log('창이 떠 있음', s.over); await page.keyboard.press('Escape'); pausedSince = 0 } } else pausedSince = 0
  if (s.over && n % 2 === 0) await page.evaluate(() => { const S = window.__session; [...S.overlay.querySelectorAll('button')].find((b) => /계속|이어/.test(b.textContent))?.click() })
  if (n % 24 === 0) {
    await page.screenshot({ path: `${OUT}/s_${n}.jpg`, type: 'jpeg', quality: 60 }).catch(() => {})
    // 화면이 통째로 한 색이면 (까만 화면)
  }
  prev = s; pt = Date.now()
  if (C.warp && Date.now() - tWarp > C.warp * 1000 && s.alive && !s.cov && !s.load && !s.over) {
    tWarp = Date.now()
    await page.evaluate((x) => { const L = window.__bd.layout(), p = window.__bd.state().players[window.__bd.me()], e = L.exits[(x * L.exits.length) | 0]; if (!e) return; window.__was = window.__auto; window.__auto = false; p.x = e.x; p.y = e.y; p.exitLock = 0 }, rnd()).catch(() => {})
    await sleep(250); await page.keyboard.down('KeyF'); await sleep(450); await page.keyboard.up('KeyF'); await page.evaluate((m) => { window.__auto = m }, C.drive !== 'monkey').catch(() => {})
  }
  // 웨이포인트로 모든 막을 돈다 (start=0 으로 열어 두고)
  if (C.tour && Date.now() - tTour > C.tour * 1000 && s.alive && !s.cov && !s.load) {
    tTour = Date.now(); const to = TOUR[tour++ % TOUR.length]
    await page.evaluate((to) => { const S = window.__session, p = S.state.players[S.cfg.localPlayer], w = window.__bd.layout().wp, go = () => { p.x = w.x; p.y = w.y; S.input.queueCmd(4, to) }; if (w) go(); else { const e = window.__bd.layout().exits[0]; p.x = e.x; p.y = e.y; p.exitLock = 0 } }, to).catch(() => {})
    await sleep(1500); await page.keyboard.down('KeyF'); await sleep(300); await page.keyboard.up('KeyF')
  }
  if (C.hide && Date.now() - tHide > C.hide * 1000) {
    const d = C.hideFor ? C.hideFor * 1000 : 3000 + rnd() * 20000, q = await st(); await page.evaluate(() => window.__hide(true)); await sleep(d)
    const fx = await page.evaluate(() => { const r = window.__session.renderer; return [r.flashes.length, r.slashes.length, r.trails.length, r.scene.children.length] }); await page.evaluate(() => window.__hide(false)); await sleep(1500)
    prev = await st(); if (prev.tick !== undefined) { log(`가림 ${(d / 1000).toFixed(0)}초 틱 ${((prev.tick - q.tick) / (d / 1000 + 1.5)).toFixed(0)}/초 쌓인 것(빛 · 베기 · 궤적 · 장면) ${fx} 돌아온 뒤 긴프레임${JSON.stringify(prev.long)}`); if (prev.tick - q.tick < d / 1000 * 30) note('가려진 동안 판이 느림') } tHide = pt = Date.now()
  }
  if (C.skinEvery && Date.now() - tSkin > C.skinEvery * 1000) { tSkin = Date.now(); await page.keyboard.press('KeyG') }
  if (C.resize && n % 9 === 0) await page.setViewportSize({ width: 900 + ((rnd() * 1600) | 0), height: 560 + ((rnd() * 800) | 0) })
  if (C.lobbyEvery && Date.now() - tLobby > C.lobbyEvery * 1000) {
    tLobby = Date.now(); for (const k of hold) await page.keyboard.up(k); hold.clear()
    await page.evaluate(() => window.__session.exit()); await enter().catch((e) => note('다시 못 들어감 ' + String(e).slice(0, 160))); prev = await st(); pt = Date.now()
  }
}
const last = await st().catch(() => ({}))
done = true
const sum = { name: C.name, 분: +min().toFixed(1), 문제: [...bad].map(([k, v]) => `${v}× ${k}`), 평균fps: Math.round(fpsSum / Math.max(1, n)), 최저fps: Math.round(minFps), 가장긴프레임: longest, 최대힙: maxHeap, 끝: { 틱: last.tick, 지역: last.area, Lv: last.lv, 그림: last.tex, 도형: last.geo, DOM: last.dom, 연결: last.pc, 화질: last.q }, 다닌지역: areas.size }
log('끝', JSON.stringify(sum)); console.log(JSON.stringify(sum))
await browser.close().catch(() => {}); process.exit(0)
