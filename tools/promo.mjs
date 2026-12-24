// 소개글 사진 (2026-12-23 사용자: "글은 안 읽더라 — 영상 1개 · 사진 5장 · 진짜 배포하는 게임처럼 게임 특성을 잘 담은 5장" · "8장을 한 장에"):
//   node tools/promo.mjs                → 다섯 장 모두   ·   node tools/promo.mjs hero duo   → 고른 것만
//   OUT=v2.1.0 PORT=5174 node tools/promo.mjs   → docs/img/<OUT>/ (git 밖)
// 게임을 그대로 띄워 찍는다: hero(12명 + 로고) · party(4인 전투) · duo(같은 순간의 🌙 / ☀) · live(치지직) · cells(모음에 들어갈 여덟 장) → sheet(두 줄 네 칸)
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
import { gpuLaunch } from './gpu.mjs'

const OUT = `docs/img/${process.env.OUT ?? 'v2.1.0'}`
const CELLS = '.frames/cells'
mkdirSync(OUT, { recursive: true })
mkdirSync(CELLS, { recursive: true })
const args = process.argv.slice(2)
const want = (n) => !args.length || args.includes(n)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch(gpuLaunch('--enable-gpu-rasterization'))

async function newPage() {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  page.on('pageerror', (e) => console.log('페이지 오류:', String(e).slice(0, 300)))
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(9999)
    localStorage.setItem('brpg.muted', '1')
    localStorage.setItem('brpg.hud', 'normal')
    localStorage.setItem('brpg.tut', '["off"]') // 첫 판 안내 줄
  })
  return page
}

/** 판을 연다: 나 + 봇 셋 */
async function openGame(char = 'uwon', bots = ['cheolmyeon', 'pungwol', 'oknyang']) {
  const page = await newPage()
  await page.goto(`http://localhost:${process.env.PORT ?? 5174}/bedorage-rpg/?shot=1&gfx=high`)
  await page.waitForFunction(() => !!document.querySelector('#btn-host'), null, { timeout: 60000 })
  await sleep(1500)
  await page.evaluate(
    async ({ char, bots }) => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      const btn = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t)
      window.__lobby?.selectChar?.(char)
      if (window.__lobby) window.__lobby.botChars = bots
      btn('게임 만들기')?.click()
      await sleep(700)
      btn('만들기')?.click()
      await sleep(1600)
      const cb = document.querySelector('#chk-bots, input[type=checkbox]')
      if (cb && !cb.checked) cb.click()
      await sleep(900)
      btn('▶ 게임 시작')?.click()
    },
    { char, bots },
  )
  await page.waitForFunction(() => window.__bd?.phase?.() === 'playing' && window.__session?.renderer?.ready, null, { timeout: 120000 })
  await sleep(2500)
  await page.evaluate(async () => {
    document.querySelector('.ending.intro .ending-go')?.click()
    document.head.insertAdjacentHTML('beforeend', '<style>.czbadge { visibility: hidden }</style>') // "연결 안 됨" (가짜 채팅이라)
    // 게임이 쓰는 그 모듈 사본
    const same = (path) => import(performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes(path)).sort((a, b) => b.length - a.length)[0] ?? '/bedorage-rpg' + path)
    const M = {}
    for (const n of ['sim', 'dungeon', 'monsters', 'items', 'rng', 'world', 'characters', 'weapons']) M[n] = await same(`/src/core/${n}.ts`)
    M.stream = (await same('/src/game/stream.ts')).stream
    M.c3d = await same('/src/render3d/character3d.ts')
    const T = 32
    const S = window.__session
    const H = (window.__h = { M, S, T })
    H.me = () => S.state.players[0]
    H.wall = (x, y) => { const m = window.__bd.map(); return m.tiles[Math.floor(y / T) * m.w + Math.floor(x / T)] !== 0 }
    H.ray = (x, y, a, len) => { for (let l = 0; l < len; l += 8) if (H.wall(x + Math.cos(a) * l, y + Math.sin(a) * l)) return false; return true }
    /** 둘레 r 칸이 트인 가장 가까운 자리로 파티를 */
    H.open = (r = 5, far = 16) => {
      const m = window.__bd.map(), p = H.me()
      let best = null
      for (let y = r + 1; y < m.h - r - 1; y++) for (let x = r + 1; x < m.w - r - 1; x++) {
        let ok = true
        for (let b = -r; b <= r && ok; b++) for (let a = -r; a <= r && ok; a++) ok = m.tiles[(y + b) * m.w + x + a] === 0
        // 지역 문 · 웨이포인트(도착한 자리)의 안내 화살표가 안 보이게 열두 칸 넘게 떨어진 곳
        const d = Math.abs(Math.hypot(x - p.x / T, y - p.y / T) - far)
        if (ok && (!best || d < best[0])) best = [d, x, y]
      }
      if (best) { p.x = (best[1] + 0.5) * T; p.y = (best[2] + 0.5) * T }
      H.gather()
    }
    H.gather = (k = 70, off = 2.1) => S.state.players.forEach((q, i) => i && ((q.x = H.me().x + Math.cos(i * 2.1 + off) * k), (q.y = H.me().y + Math.sin(i * 2.1 + off) * k)))
    H.clear = () => (S.state.monsters.length = 0)
    H.level = (lv = 24) => {
      for (const p of S.state.players) {
        p.level = lv; p.xp = 0
        p.build = { r: [4, 4, 4, 4, 4, 4, 1, 1, 1, 1], m3: [1, 1, 1, 1, 1, 1, 0, 0, 0, 0], m5: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], s: [0, 1, 2, 3] }
        M.sim.autoAttr(p); M.sim.recalc(p); p.hp = p.maxHp
      }
    }
    /** 이 지역에 나오는 괴물 (보스 · 도망치는 것 빼고) */
    H.kinds = (area) => { const k = [...new Set(S.state.monsters.filter((m) => m.hp > 0).map((m) => m.kind))].filter((k) => !M.monsters.MONSTER_LIST[k].boss && M.monsters.MONSTER_LIST[k].attack !== 'flee'); return k.length ? k : [0, 1, 2] }
    H.spawn = (kinds, n, r0, r1, { yaw = null, spread = 0.7, hp = 9 } = {}) => {
      const p = H.me()
      for (let i = 0, made = 0; made < n && i < n * 60; i++) {
        const a = yaw === null ? Math.random() * Math.PI * 2 : yaw + (Math.random() * 2 - 1) * spread
        const d = (r0 + Math.random() * (r1 - r0)) * T
        if (!H.ray(p.x, p.y, a, d + 16)) continue
        const m = M.dungeon.makeMonster(S.state, kinds[made++ % kinds.length], p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 1, hp, 0, 22)
        m.st = 1; m.target = 0
        S.state.monsters.push(m)
      }
    }
    /** 가장 멀리 트인 쪽 */
    H.far = () => { let b = [0, -1]; for (let k = 0; k < 32; k++) { const a = (k / 32) * Math.PI * 2; let l = 0; while (l < 20 * T && !H.wall(H.me().x + Math.cos(a) * l, H.me().y + Math.sin(a) * l)) l += 8; if (l > b[1]) b = [a, l] } return b[0] }
    setInterval(() => { for (const p of S.state.players) { p.hp = p.maxHp; p.downed = false; if (H.calm && p !== H.me()) p.cd.fill(600) } for (const m of S.state.monsters) m.pow = 0 }, 50) // 맞으면 화면이 붉어진다
    H.hush = () => (S.renderer.hud.notice = () => {}) // 조작 · 보스 안내 줄은 사진에 안 넣는다
    H.hush()
    // 쿼터뷰에서 가장 가까운 괴물을 겨눠 쏘고 스킬을 돌려 쓴다 (자동 조종은 0.5초에 한 장만 그려 못 쓴다)
    let n = 0
    setInterval(() => {
      if (!H.auto || S.paused) return
      const p = H.me(), R = S.renderer
      const m = S.state.monsters.filter((m) => m.hp > 0).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0]
      if (!m) return void S.input.mouseDown.clear()
      const at = R.worldToScreen(m.x / T, 0.7, m.y / T)
      S.input.mouse.x = at.x; S.input.mouse.y = at.y
      S.input.mouseDown.add(0)
      if (!H.quiet && ++n % 12 === 0) { const c = ['KeyQ', 'KeyE', 'Digit1', 'Digit2', 'KeyR'][(n / 12) % 5]; for (const t of ['keydown', 'keyup']) setTimeout(() => window.dispatchEvent(new KeyboardEvent(t, { code: c, key: c.at(-1).toLowerCase(), bubbles: true })), t === 'keyup' ? 80 : 0); p.cd.fill(0); p.focus = 100 }
    }, 60)
    H.level()
    /** 카메라를 손에 쥔다: at · look = [앞으로, 오른쪽, 높이] (칸, 기준점 o 와 방향 yaw) — 땅 · 하늘 · 빛 · 후처리는 게임 그대로 */
    H.cam = (o, yaw, at, look, fov = 40) => {
      const R = S.renderer, dx = Math.cos(yaw), dz = Math.sin(yaw)
      const w = ([f, r, h]) => [o[0] + dx * f - dz * r, h, o[1] + dz * f + dx * r]
      R.scene.traverse((v) => { if (v.userData.npc !== undefined) v.visible = false }) // 마을 사람이 뒤에 겹친다
      R.placeCamera = () => {
        const c = R.camera
        c.position.set(...w(at)); c.lookAt(...w(look))
        c.fov = fov; c.near = 0.1; c.far = 72; c.updateProjectionMatrix()
        R.fpsCam = true
        if (R.sky) { R.sky.mesh.visible = true; R.sky.mesh.position.copy(c.position) }
        R.lightRef.set(o[0], 0, o[1]); R.placeSun(o[0], o[1])
      }
    }
    /** 캐릭터를 세운다: list = [이름, 앞으로, 오른쪽, 높이, 도는 각] — 카메라(앞쪽 반대편)를 본다 */
    H.stand = (o, yaw, list) => {
      const R = S.renderer, dx = Math.cos(yaw), dz = Math.sin(yaw)
      H.unstand()
      H.rigs = list.map(([id, f, r, h, turn, face]) => {
        const rig = M.c3d.buildCharacter(M.characters.CHARACTERS[id])
        rig.root.position.set(o[0] + dx * f - dz * r, h, o[1] + dz * f + dx * r)
        rig.root.rotation.y = Math.atan2(-dx, -dz) + turn
        rig.setFace?.(face ?? 'base')
        R.scene.add(rig.root)
        return rig
      })
    }
    H.unstand = () => { H.rigs?.forEach((v) => v.root.removeFromParent()); H.rigs = null }
    H.uncam = () => { delete S.renderer.placeCamera; H.unstand(); document.querySelector('#promo')?.remove(); S.paused = false }
  })
  return page
}
const settle = (page) => page.waitForFunction(() => { const R = window.__session.renderer; return R.ready && !R.covering && !R.areaCompiling && !R.qualityBusy }, null, { timeout: 90000 })
async function skin(page, s) {
  for (let i = 0; i < 5; i++) {
    await settle(page)
    // 맵마다 저절로 바뀌는 모드(2026-12-24) 대신 찍을 모드로 — 시점은 view() 가 정한 그대로
    if (await page.evaluate((s) => { const S = window.__session; S.moodOf = () => ({ skin: s, fps: S.input.fps }); return !!document.querySelector('.skin-bright') === (s === 'bright') || void S.startSkinJob(s, false) }, s)) break
    // 뒤에서 준비가 끝나면 바뀐다 (그동안 다시 부르면 그만둔다)
    await page.waitForFunction(() => !window.__session.skinJob, null, { timeout: 90000 })
  }
  await sleep(1200)
  await page.evaluate(() => window.__h.hush())
}
async function warp(page, area) {
  await page.evaluate((area) => { const { M, S } = window.__h; for (let i = 0; i < S.state.players.length; i++) if (S.state.players[i].area !== area) M.sim.warpPlayer(S.state, S.mapOf, i, area) }, area)
  await sleep(1500)
  await settle(page)
  await sleep(3800) // 지역 이름 띠가 사라질 때까지
}
/** 시점: 3인칭이면 yaw 쪽을 본다 */
async function view(page, third, yaw, pitch = -0.1) {
  await page.evaluate(({ third, yaw, pitch }) => { const { S } = window.__h; S.setView(third); if (third) { S.input.yaw = yaw; S.input.pitch = pitch } }, { third, yaw, pitch })
  await sleep(1100)
}
const file = (n) => (n.includes('/') ? n : `${OUT}/${n}`)
async function shot(page, name) {
  await page.screenshot({ path: file(name), type: 'jpeg', quality: 93 })
  console.log('찍음', file(name))
}
/** 3D 그림과 얹은 것만 남기고 화면 표시를 감춘다 */
const hud = (page, on) =>
  page.evaluate((on) => {
    document.querySelector('#promo-hide')?.remove()
    window.__session.renderer.gl.domElement.id = 'gl3d'
    if (!on) document.head.insertAdjacentHTML('beforeend', '<style id="promo-hide">body * { visibility: hidden !important } #gl3d, #promo, #promo * { visibility: visible !important }</style>')
  }, on)
const open = async (page, area, sk, r = 5, far = 16) => {
  await skin(page, sk)
  await warp(page, area)
  return page.evaluate(({ r, far }) => { const H = window.__h; const k = H.kinds(); H.open(r, far); H.S.state.drops.length = 0; H.S.state.monsters = H.S.state.monsters.filter((m) => Math.hypot(m.x - H.me().x, m.y - H.me().y) > 26 * H.T); return { k, yaw: H.far() } }, { r, far })
}
/** 3인칭 싸움: 앞쪽 부채꼴로 몰려오는 무리를 가운데 조준점으로 쏜다. ☀ 는 스킬 빛이 바닥을 허옇게 덮어 총과 스킬 하나만 */
async function fight3(page, { k, yaw }, sk, n = 22, o = {}) {
  await view(page, true, yaw, o.pitch ?? -0.1)
  await page.evaluate(({ k, yaw, n, o, bright }) => {
    const H = window.__h, p = H.me()
    H.calm = bright
    // 동료는 앞 양옆으로 — 화면 가운데(괴물)를 가리지 않게
    ;[[2.6, -0.75], [3.4, 0.8], [4.6, 1.05]].forEach(([d, a], i) => { const q = H.S.state.players[i + 1]; q.x = p.x + Math.cos(yaw + a) * d * H.T; q.y = p.y + Math.sin(yaw + a) * d * H.T })
    H.spawn(k, n, o.r0 ?? 4.5, o.r1 ?? 10, { yaw, spread: o.spread ?? 0.6, hp: 40 })
  }, { k, yaw, n, o, bright: sk === 'bright' })
  await sleep(500)
  await page.evaluate(() => { const H = window.__h; H.S.input.mouse.x = 960; H.S.input.mouse.y = 540; H.S.input.mouseDown.add(0); const p = H.me(); p.cd.fill(0); p.focus = 100 })
  if (o.key !== '') await page.keyboard.press(o.key ?? 'KeyE')
}
/** 쿼터뷰 싸움: 가장 가까운 괴물을 쏘게 두고 여러 장 — 고르는 것은 눈으로 (zoom 이 작을수록 가깝다) */
async function fightQ(page, { k }, sk, n = 40, zoom = 0.62, o = {}) {
  await view(page, false)
  await page.evaluate(({ k, n, zoom, o, bright }) => { const H = window.__h; H.S.renderer.setDebugZoom(zoom); H.calm = bright; H.gather(o.gap ?? 95); H.spawn(k, n, o.r0 ?? 3.2, o.r1 ?? 8, { hp: 40 }); H.quiet = H.auto = true; if (!bright) for (const p of H.S.state.players) { p.cd.fill(0); p.focus = 100 } }, { k, n, zoom, o, bright: sk === 'bright' })
}
const calm = (page) => page.evaluate(() => { const H = window.__h; H.auto = H.calm = false; H.S.input.mouseDown.clear(); H.clear() })
/** 잠든 보스 앞 (깨우지 않는다 — 등장 장면 · 즉사기는 어디에도 안 싣는다) */
async function boss(page, area, sk, dist = 7, pitch = 0.06) {
  await skin(page, sk)
  await page.evaluate(() => { const H = window.__h; H.sample ??= H.S.input.sample.bind(H.S.input); H.S.input.sample = (...a) => ({ ...H.sample(...a), mx: 0, my: 0, buttons: 0 }) })
  await warp(page, area)
  await page.evaluate(({ dist, pitch }) => {
    const { S, T, M, ray } = window.__h, s = S.state, p = s.players[0]
    const b = s.monsters.find((m) => m.hp > 0 && M.monsters.MONSTER_LIST[m.kind].boss)
    if (!b) return
    s.monsters = [b]
    // 카메라 뒤까지 트인 쪽에서 본다 (바위 · 기둥이 앞을 가리지 않게)
    let a = 0, best = -1
    for (let k = 0; k < 48; k++) { const t = (k / 48) * Math.PI * 2; let l = 0; while (l < (dist + 5) * T && ray(b.x, b.y, t, l + 8) && ray(b.x + Math.cos(t + 1.57) * 40, b.y + Math.sin(t + 1.57) * 40, t, l + 8) && ray(b.x - Math.cos(t + 1.57) * 40, b.y - Math.sin(t + 1.57) * 40, t, l + 8)) l += 8; if (l > best) [a, best] = [t, l] }
    const d = Math.min(dist, best / T - 1)
    p.x = b.x + Math.cos(a) * d * T; p.y = b.y + Math.sin(a) * d * T
    b.aim = Math.round((a / (Math.PI * 2)) * 1024) & 1023
    s.players.forEach((q, i) => { if (i) { const w = [0, -78, 78, 128][i]; q.x = p.x - Math.cos(a) * 20 + Math.cos(a + 1.57) * w; q.y = p.y - Math.sin(a) * 20 + Math.sin(a + 1.57) * w } })
    S.setView(true)
    S.input.yaw = a + Math.PI; S.input.pitch = pitch
  }, { dist, pitch })
  await sleep(6500) // 이름 띠가 사라질 때까지
  await page.evaluate(() => (window.__h.S.paused = true))
  await sleep(300)
}
const wake = (page) => page.evaluate(() => { const H = window.__h; H.S.paused = false; if (H.sample) { H.S.input.sample = H.sample; H.sample = null } })

try {
  if (want('hero')) {
    // 게임 판에 열둘을 세우고 카메라만 따로 — 땅 · 하늘 · 빛 · 후처리는 게임 그대로
    const page = await openGame()
    for (const [sk, area] of (process.env.HERO ?? 'bright:0,dark:28').split(',').map((v) => v.split(':'))) {
      const { yaw } = await open(page, +area, sk, 4, 0)
      await view(page, true, 0)
      // 파티는 카메라 뒤로 (그 자리 cx · cz 는 먼저 적어 둔다)
      await page.evaluate((yaw) => { const { S, me, T } = window.__h, p = me(), x = p.x, y = p.y; S.hero = [x / T, y / T]; S.state.monsters.length = 0; S.state.players.forEach((q) => { q.x = x - Math.cos(yaw) * 11 * T; q.y = y - Math.sin(yaw) * 11 * T }) }, yaw)
      await sleep(700)
      await page.evaluate(() => (window.__session.paused = true))
      await page.evaluate((yaw) => {
        const H = window.__h
        const back = ['juwoojae', 'giyeol', 'chim', 'magic', 'uwon', 'seungwoo'], front = ['jupeol', 'oknyang', 'cheolmyeon', 'pungwol', 'dangun', 'tongdak']
        H.stand(H.S.hero, yaw, [...back, ...front].map((id, i) => { const f = i >= 6, k = (i % 6) - 2.5; return [id, (f ? -0.75 : 0.75) + Math.abs(k) * (f ? 0.12 : -0.08), k * (f ? 1.26 : 1.4), f ? 0 : 0.42, k * 0.05 + 0.28] }))
        H.cam(H.S.hero, yaw, [-7.1, 0, 2], [0, 0, 1.5])
      }, yaw)
      await hud(page, false)
      await page.evaluate((b) => { const i = new Image(); i.id = 'promo'; i.src = `/bedorage-rpg/hd/ui/logo_${b ? 'b' : 'd'}.webp`; i.style.cssText = 'position:fixed;z-index:9;left:50%;top:26px;height:330px;transform:translateX(-50%);filter:drop-shadow(0 8px 24px rgba(0,0,0,.45))'; document.body.append(i) }, sk === 'bright')
      await sleep(2500)
      await shot(page, `${CELLS}/hero_${sk}_${area}.jpg`)
      await page.evaluate(() => window.__h.uncam())
      await hud(page, true)
    }
    await page.close()
  }
  if (want('party')) {
    const page = await openGame('dangun', ['cheolmyeon', 'chim', 'oknyang'])
    for (const [sk, area] of (process.env.PARTY ?? 'dark:6,dark:20,dark:14,bright:11').split(',').map((v) => v.split(':'))) {
      const at = await open(page, +area, sk)
      await fightQ(page, at, sk, 46)
      for (let i = 0; i < 6; i++) { await sleep(420); await shot(page, `${CELLS}/party_${area}_${i}.jpg`) }
      await calm(page)
    }
    await page.close()
  }
  if (want('duo')) {
    // 넷을 세우고 뒤에서 무리가 몰려온다 — 판을 멈추고 분위기만 바꿔 한 번 더
    const page = await openGame('chim', ['cheolmyeon', 'dangun', 'oknyang'])
    for (const area of (process.env.DUO ?? '6,11,29').split(',')) {
      const at = await open(page, +area, 'dark')
      await view(page, true, at.yaw)
      await page.evaluate(({ k, yaw }) => { const H = window.__h, p = H.me(); H.calm = true; H.gather(30); H.S.hero = [p.x / H.T, p.y / H.T]; H.spawn(k, 34, 3.4, 10, { yaw, spread: 0.62, hp: 40 }) }, at)
      await sleep(900)
      await page.evaluate((yaw) => {
        const H = window.__h, { S, T } = H, o = S.hero
        S.paused = true
        S.state.bullets.length = S.state.mshots.length = S.state.globes.length = S.state.zones.length = 0
        // 넷의 앞 · 사이로 들어온 놈은 뺀다
        S.state.monsters = S.state.monsters.filter((m) => { const x = m.x / T - o[0], y = m.y / T - o[1]; return x * Math.cos(yaw) + y * Math.sin(yaw) > 1.9 })
      }, at.yaw)
      const pose = () => page.evaluate((yaw) => { const H = window.__h; H.S.renderer.rigs.forEach((v) => v?.root.traverse((o) => o.layers.set(31))); H.stand(H.S.hero, yaw, [['chim', 0.5, -0.62, 0, 0.1, 'fire'], ['dangun', 0.5, 0.72, 0, -0.1, 'joy'], ['cheolmyeon', -0.5, -1.25, 0, 0.3, 'fire'], ['oknyang', -0.5, 1.3, 0, -0.3]]); H.cam(H.S.hero, yaw, [-5.2, 0, 1.7], [0, 0, 1.25], 46) }, at.yaw)
      await hud(page, false)
      await pose()
      await sleep(1500)
      await shot(page, `${CELLS}/duo_${area}_d.jpg`)
      await page.evaluate(() => { window.__h.unstand(); delete window.__session.renderer.placeCamera })
      await skin(page, 'bright')
      await hud(page, false)
      await pose()
      await sleep(1500)
      await shot(page, `${CELLS}/duo_${area}_b.jpg`)
      await page.evaluate(() => { window.__h.uncam(); window.__h.S.renderer.rigs.forEach((v) => v?.root.traverse((o) => o.layers.set(0))) })
      await hud(page, true)
      await calm(page)
    }
    await page.close()
  }
  if (want('live')) {
    // 3인칭으로 마주 본 무리의 머리 위에 채팅이 뜬다 · 후원 표 · 후원한 사람 이름이 붙은 정예
    const page = await openGame('seungwoo', ['pungwol', 'giyeol', 'jupeol'])
    for (const [sk, area] of (process.env.LIVE ?? 'bright:11,bright:29').split(',').map((v) => v.split(':'))) {
      const at = await open(page, +area, sk)
      await view(page, true, at.yaw, -0.12)
      await page.evaluate(({ k, yaw }) => {
        const H = window.__h, p = H.me()
        H.calm = true
        H.S.renderer.sayScale = 2.2
        H.M.stream.tried = true // 왼쪽 후원 표
        H.M.stream.donation({ nick: '배도라지팬', amount: 3000, text: '정예 한번 보자' })
      }, at)
      await sleep(4200)
      await page.evaluate(({ k, yaw }) => {
        const H = window.__h, p = H.me(), s = H.S.state
        const el = s.monsters.find((m) => m.elite && m.hp > 0)
        s.monsters = el ? [el] : []
        // 말풍선이 서로 안 겹치게 자리를 정해 둔다 [앞으로, 오른쪽]
        H.spawn(k, 9, 4, 9, { yaw, spread: 0.6, hp: 60 })
        const at = [[6.6, 0.4], [4, -2.9], [4.2, -1], [4, 1.8], [4.3, 3.9], [7, -5.6], [7.2, -2.9], [7, 3], [7, 6], [9, 0.2]]
        s.monsters.forEach((m, i) => { m.x = p.x + (Math.cos(yaw) * at[i][0] - Math.sin(yaw) * at[i][1]) * H.T; m.y = p.y + (Math.sin(yaw) * at[i][0] + Math.cos(yaw) * at[i][1]) * H.T; m.hp = m.maxHp })
        ;[[1.7, -3.4], [1.6, 3.2], [2.8, 5.2]].forEach(([f, r], i) => { const q = s.players[i + 1]; q.x = p.x + (Math.cos(yaw) * f - Math.sin(yaw) * r) * H.T; q.y = p.y + (Math.sin(yaw) * f + Math.cos(yaw) * r) * H.T })
        H.S.renderer.says.clear()
        s.drops.length = s.bullets.length = s.mshots.length = 0
      }, at)
      await sleep(260)
      await page.evaluate(() => {
        const S = window.__h.S, say = [['배도라지팬', '정예 한번 보자', true], ['침착한시청자', '뒤에 뒤에!!'], ['철면수심팬', 'ㅋㅋㅋㅋㅋㅋ'], ['고기바이올린', '가즈아아아'], ['구울사냥꾼', '와 방금 컨트롤'], ['지나가던계란', '이거 무슨 게임이에요?'], ['말랑한두부', '살려주세요ㅠㅠ'], ['계란한판', '나도 때려 줘']]
        S.paused = true
        say.forEach(([n, t, gold], i) => S.state.monsters[i] && S.renderer.monsterSay(S.state.monsters[i].id, n, t, !!gold, false, 60000))
      })
      await sleep(900)
      await shot(page, `${CELLS}/live_${area}.jpg`)
      await page.evaluate(() => (window.__h.S.paused = false))
      await calm(page)
    }
    await page.close()
  }
  if (want('cells')) {
    const page = await openGame('cheolmyeon', ['juwoojae', 'oknyang', 'magic'])
    const list = (process.env.CELL ?? 'b0t,d28t,b11f,d6f,b22q,d20q,b25q,d30q,b9s,d18s,b27s').split(',')
    for (const c of list) {
      const sk = c[0] === 'b' ? 'bright' : 'dark', kind = c.at(-1), area = +c.slice(1, -1)
      if (kind === 's') { await boss(page, area, sk); await shot(page, `${CELLS}/${c}.jpg`); await wake(page); continue }
      const at = await open(page, area, sk, kind === 't' ? 2 : 5, kind === 't' ? 0 : 16)
      if (kind === 't') { await view(page, true, at.yaw, -0.06); await page.evaluate((y) => window.__h.gather(70, y), at.yaw); await sleep(800); await shot(page, `${CELLS}/${c}.jpg`); continue }
      if (kind === 'f') { for (let i = 0; i < 3; i++) { await fight3(page, at, sk, 22, { key: ['', 'KeyE', 'KeyQ'][i] }); await sleep(500); await shot(page, `${CELLS}/${c}_${i}.jpg`); await calm(page) } continue }
      await fightQ(page, at, sk)
      for (let i = 0; i < 3; i++) { await sleep(600); await shot(page, `${CELLS}/${c}_${i}.jpg`) }
      await calm(page)
    }
    await page.close()
  }
  if (want('final')) {
    // 고른 장들로 다섯 장을 만든다 (고르는 것은 눈으로 — .frames/cells 를 보고 PICK 을 고친다)
    const PICK = { party: 'party_6_0', duo: 'duo_11', live: 'live_11', cells: ['b0t', 'd30q_0', 'd6f_1', 'b25q_1', 'b11f_1', 'd20q_1', 'd28t', 'b27s'] }
    const img = (f) => `data:image/${f.endsWith('webp') ? 'webp' : 'jpeg'};base64,${readFileSync(f).toString('base64')}`
    const cell = (n) => img(`${CELLS}/${n}.jpg`)
    const TXT = 'position:absolute;font-family:Black Han Sans;color:#fff;line-height:1.1;text-shadow:0 0 30px rgba(0,0,0,.9),0 5px 16px rgba(0,0,0,.95)'
    const SHADE = '<div style="position:absolute;left:0;top:0;right:0;height:300px;background:linear-gradient(rgba(8,4,16,.82),rgba(8,4,16,0))"></div>'
    const page = await newPage()
    await page.goto(`http://localhost:${process.env.PORT ?? 5174}/bedorage-rpg/?shot=1`)
    await page.waitForFunction(() => !!document.querySelector('#btn-host'), null, { timeout: 60000 })
    const make = async (path, w, h, html, quality = 92) => {
      await page.setViewportSize({ width: w, height: h })
      await page.evaluate(async (html) => {
        document.querySelector('#sheet')?.remove()
        document.body.insertAdjacentHTML('beforeend', `<div id="sheet" style="position:fixed;inset:0;z-index:999999;background:#0a0710;overflow:hidden">${html}</div>`)
        await document.fonts.load('90px "Black Han Sans"', '배도라지')
        await Promise.all([...document.querySelectorAll('#sheet img')].map((i) => i.decode()))
      }, html)
      await sleep(200)
      await page.screenshot({ path, type: 'jpeg', quality })
      console.log('만듦', path)
    }
    const full = (src, more = '') => `<img src="${src}" style="position:absolute;left:0;top:0;width:1920px;height:1080px;${more}">`
    const head = (a, b, at = 'left:0;right:0;text-align:center;top:34px') => `<div style="${TXT};${at}"><div style="font-size:104px">${a}</div>${b ? `<div style="font-size:46px;color:#ffe08a;margin-top:8px">${b}</div>` : ''}</div>`
    await make(`${CELLS}/hero_end.jpg`, 1920, 1080, full(cell('hero_bright_0')), 95)
    await make(`${OUT}/1_대표.jpg`, 1920, 1080, full(cell('hero_bright_0')) + `<div style="${TXT};left:0;right:0;bottom:34px;text-align:center;font-size:62px">설치 없이 브라우저에서 · 최대 4명 · 무료</div>`)
    await make(`${OUT}/2_넷이서.jpg`, 1920, 1080, full(cell(PICK.party)) + SHADE + head('넷이서 몰이사냥', '혼자 와도 봇 셋이 같이 싸운다'))
    // 같은 순간의 가운데를 반씩 — 왼쪽 🌙 · 오른쪽 ☀
    const half = (n, x) => `<div style="position:absolute;left:${x}px;top:0;width:957px;height:1080px;overflow:hidden"><img src="${cell(n)}" style="position:absolute;left:-497px;top:0;width:1920px;height:1080px"></div>`
    await make(`${OUT}/3_두얼굴.jpg`, 1920, 1080, half(`${PICK.duo}_d`, 0) + half(`${PICK.duo}_b`, 963) +
      `<div style="${TXT};left:0;width:957px;top:44px;text-align:center;font-size:92px">공포 모드</div><div style="${TXT};left:963px;width:957px;top:44px;text-align:center;font-size:92px">철면수심 모드</div>` +
      `<div style="${TXT};left:0;right:0;bottom:40px;text-align:center;font-size:56px;text-shadow:none"><span style="background:rgba(16,8,28,.86);border-radius:22px;padding:12px 40px">하다가 <span style="background:#fff;color:#221433;border-radius:12px;padding:0 20px">G</span> 키로 바꾼다</span></div>`)
    await make(`${OUT}/4_방송.jpg`, 1920, 1080, full(cell(PICK.live)) + SHADE + head('시청자가 괴물이 된다', '치지직 채팅 · 후원 연동'))
    await make(`${OUT}/5_모음.jpg`, 1920, 2160, PICK.cells.map((n, i) => `<img src="${cell(n)}" style="position:absolute;left:${(i % 2) * 963}px;top:${Math.floor(i / 2) * 541}px;width:957px;height:537px;object-fit:cover">`).join(''))
    const nine = [...PICK.cells.slice(0, 4), null, ...PICK.cells.slice(4)]
    await make(`${CELLS}/grid.jpg`, 1920, 1080, nine.map((n, i) => {
      const box = `position:absolute;left:${(i % 3) * 642}px;top:${Math.floor(i / 3) * 361}px;width:636px;height:358px`
      return n ? `<img src="${cell(n)}" style="${box}">` : `<div style="${box};background:radial-gradient(#5b3a86,#1a1026);display:flex;align-items:center;justify-content:center"><img src="/bedorage-rpg/hd/ui/logo_b.webp" style="width:600px"></div>`
    }).join(''), 95)
    await page.close()
  }
} finally {
  await browser.close()
}
