// 배포 전 화면 시험 (2026-10-08 퀄리티 7단계 — 품질 지키기). **원격 개발 PC 에서 푸시 전에** 돌린다 — 실패하면 올리지 않는다.
// 2026-10-24 부터 GitHub Actions(deploy.yml)는 빌드 · 배포만 한다(사용자: "PC 에서 진행하고 깃허브에는 올리는 것만") — 손으로 돌릴 때 check 를 켜면 거기서도 돈다.
// 노트북에서는 돌리지 않는다(사용자: 노트북에서 localhost 금지 — 노트북에서 올렸으면 Actions 를 check 로 돌린다: gh workflow run deploy -f check=true).
//
//   npx vite preview --port 4173 --strictPort &   (빌드한 dist 를 띄운다)
//   node tools/uitest.mjs                          (헤드리스 크로미움 · 1366×768)
//
// 보는 것 (2026-10-08 고친 UI 결함이 되돌아오지 않게):
//  - 두 분위기(공포스러움 · 철면수심전용)로 판이 열리고, 그동안 잡히지 않은 오류가 없다
//  - 가방 칸 이름이 비지 않는다 · 가방 창이 스킬 바를 덮지 않는다
//  - 설명 풍선이 화면 안에 있고 마우스를 올린 칸을 덮지 않는다
//  - 가운데 창은 한 번에 하나 (스킬 창을 연 채 상인에게 말 걸면 상인 창만) · 창이 열려 있으면 사격이 막힌다

import { chromium } from 'playwright'

const URL = process.env.UITEST_URL ?? 'http://localhost:4173/bedorage-rpg/?shot=1'
const fails = []
const check = (cond, msg) => {
  if (!cond) fails.push(msg)
  console.log(`${cond ? '✓' : '✗'} ${msg}`)
}
// 게임 결함이 아닌 오류 (P2P · 네트워크 · 소리 자동 재생 · 헤드리스 GPU)
const IGNORE = /WebSocket|fetch|NetworkError|NotAllowedError|AbortError|ICE|RTCPeerConnection|WebGL|GPU|tracker|relay|nostr|mqtt/i

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
})

/** 덮개(시작 · 모드 바꾸기의 로딩 화면 · 지역 덮개)가 걷힐 때까지 — 사람도 그때부터 누른다. 떠 있는 동안의 G 는 게임이 받지 않는다 (session.switchSkin) */
const uncovered = (page, ms = 90_000) =>
  page.waitForFunction(() => {
    const s = window.__session
    return !s.loadEl && s.renderer.ready && !s.renderer.covering && s.renderer.fpsPrep !== 'busy'
  }, null, { timeout: ms }).catch(() => {})

/** 판 하나를 연다 (skin = dark | bright) — 열린 page 를 돌려준다 */
async function openGame(skin) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  const errors = []
  page.on('pageerror', (e) => {
    const s = String(e?.stack ?? e)
    if (!IGNORE.test(s)) errors.push(s)
  })
  // 셰이더 컴파일 오류는 잡히지 않은 오류가 아니라 console.error 로 온다 — 화면이 까매지므로 배포를 막는다 (2026-10-08: 후처리 합성 셰이더가
  // toneMappingExposure 를 두 번 선언해 v0.87.0 ~ 0.91.0 동안 후처리가 켜지면 3D 화면이 까맸다)
  page.on('console', (m) => {
    const t = m.text()
    if (m.type() === 'error' && /Shader Error|WebGLProgram|VALIDATE_STATUS/i.test(t)) errors.push(`셰이더 오류: ${t.slice(0, 300)}`)
  })
  await page.goto(URL, { waitUntil: 'load' })
  await page.evaluate(() => {
    localStorage.setItem('brpg.tut', '["off"]')
    localStorage.setItem('brpg.muted', '1')
  })
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '게임 만들기'), null, { timeout: 60_000 })
  await page.evaluate(async (skin) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const btn = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t)
    btn('게임 만들기')?.click()
    await sleep(800)
    document.querySelector(`#seg-skin button[data-v="${skin}"]`)?.click()
    await sleep(300)
    btn('만들기')?.click()
    await sleep(2500)
    ;[...document.querySelectorAll('button')].find((b) => b.textContent.includes('게임 시작'))?.click()
  }, skin)
  await page.waitForFunction(() => window.__bd?.phase?.() === 'playing', null, { timeout: 120_000 })
  await page.waitForTimeout(3000)
  await uncovered(page)
  await page.evaluate(() => document.querySelector('.ending .ending-go')?.click())
  await page.waitForTimeout(500)
  return { page, errors }
}

// ---------------------------------------------------------------- 공포스러움
{
  const { page, errors } = await openGame('dark')
  check(true, '공포스러움 판이 열린다')

  // 가방: 여러 종류를 채우고 연다
  await page.evaluate(() => {
    const p = window.__bd.state().players[window.__bd.me()]
    p.bag.length = 0
    let u = 90000
    for (let wt = 0; wt < 18; wt++) p.bag.push({ uid: u++, slot: 0, wt, rarity: wt % 5, ilvl: 10, aff: wt % 5 ? [0, 10] : [] })
    for (const [slot, n] of [[1, 4], [2, 3], [3, 4], [4, 4]]) for (let bt = 0; bt < n && p.bag.length < p.bagMax; bt++) p.bag.push({ uid: u++, slot, wt: 0, bt, rarity: bt % 4, ilvl: 10, aff: [5, 10] })
  })
  await page.keyboard.press('KeyI')
  await page.waitForTimeout(600)
  const bag = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.inv .cell:not(.empty)')]
    const inv = document.querySelector('.inv').getBoundingClientRect()
    return { n: cells.length, empty: cells.filter((c) => !c.querySelector('b')?.textContent?.trim()).length, bottom: inv.bottom, h: innerHeight }
  })
  check(bag.n > 0 && bag.empty === 0, `가방 칸 이름이 비지 않는다 (${bag.n}칸 중 빈 이름 ${bag.empty})`)
  check(bag.bottom <= bag.h - 140, `가방 창이 스킬 바를 덮지 않는다 (아래 끝 ${Math.round(bag.bottom)} / 화면 ${bag.h})`)

  // 설명 풍선: 맨 아래 줄 오른쪽 칸에 마우스
  const cell = page.locator('.inv .cell:not(.empty)').last()
  await cell.hover()
  await page.waitForTimeout(300)
  const box = await cell.boundingBox()
  const tip = await page.evaluate((c) => {
    // 풍선은 가방용 · 마을용 둘이다 — 지금 보이는 것
    const t = [...document.querySelectorAll('.inv-tip')].find((e) => !e.hidden)
    if (!t) return null
    const r = t.getBoundingClientRect()
    const overlap = !(r.right <= c.x || r.left >= c.x + c.width || r.bottom <= c.y || r.top >= c.y + c.height)
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight, overlap, cell: `${Math.round(c.x)},${Math.round(c.y)} ~ ${Math.round(c.x + c.width)},${Math.round(c.y + c.height)}` }
  }, box)
  check(!!tip, '아이템에 마우스를 올리면 설명 풍선이 뜬다')
  if (tip) {
    check(tip.l >= 0 && tip.t >= 0 && tip.r <= tip.w && tip.b <= tip.h, `설명 풍선이 화면 안에 있다 (${Math.round(tip.l)},${Math.round(tip.t)} ~ ${Math.round(tip.r)},${Math.round(tip.b)})`)
    check(!tip.overlap, `설명 풍선이 마우스를 올린 칸을 덮지 않는다 (칸 ${tip.cell})`)
  }
  // 오른클릭은 끼기 · 땅에 끌어다 놓으면 물어보고 버리기 (2026-12-24)
  const mine = () => page.evaluate(() => {
    const p = window.__bd.state().players[window.__bd.me()]
    return { bag: p.bag.map((b) => b.uid), eq: p.equip.map((b) => b?.uid ?? 0) }
  })
  const helm = (await page.evaluate(() => window.__bd.state().players[window.__bd.me()].bag.findIndex((b) => b.slot === 1)))
  const was = await mine()
  await page.locator('.inv .cell').nth(helm).click({ button: 'right' })
  await page.waitForTimeout(500)
  const put = await mine()
  check(put.eq[1] === was.bag[helm] && put.bag.length === was.bag.length - (was.eq[1] ? 0 : 1), '가방 칸을 오른클릭하면 바로 낀다 (버려지지 않는다)')
  const toGround = async (sel) => {
    const c = await page.locator(sel).boundingBox()
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2)
    await page.mouse.down()
    await page.mouse.move(500, 420, { steps: 6 })
    const cue = await page.evaluate(() => !!document.querySelector('.drag-ghost.out'))
    await page.mouse.up()
    await page.waitForTimeout(300)
    return cue
  }
  check(await toGround('.inv [data-bag="0"]'), '땅 위로 끌면 "버리기" 표가 뜬다')
  check((await mine()).bag.length === put.bag.length && (await page.locator('.inv-ask').isVisible()), '땅에 놓으면 버리기 전에 묻는다')
  await page.locator('.inv-ask [data-no]').click()
  check((await mine()).bag.length === put.bag.length && (await page.locator('.inv-ask').count()) === 0, '취소하면 그대로다')
  await toGround('.inv [data-bag="0"]')
  await page.keyboard.press('Escape')
  check((await page.locator('.inv-ask').count()) === 0 && (await page.locator('.inv').isVisible()), 'Esc 는 묻는 창만 닫는다')
  await toGround('.inv [data-bag="0"]')
  await page.locator('.inv-ask [data-yes]').click()
  await page.waitForTimeout(500)
  const gone = await mine()
  check(gone.bag.length === put.bag.length - 1 && !gone.bag.includes(put.bag[0]), '버리기를 누르면 그 아이템만 버린다')
  await toGround('.inv [data-eq="1"]')
  await page.locator('.inv-ask [data-yes]').click()
  await page.waitForTimeout(500)
  check((await mine()).eq[1] === 0, '끼고 있는 것도 끌어다 버릴 수 있다')
  await page.locator('.inv [data-bag="1"]').click({ modifiers: ['Shift'] })
  await page.waitForTimeout(400)
  await toGround('.inv [data-bag="1"]')
  check((await page.locator('.inv-ask').count()) === 0 && (await page.locator('.inv-note').isVisible()), '잠근 것은 버릴 수 없다고 알린다')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)

  // 가운데 창은 하나: 스킬 창(K)을 연 채 상인에게 F
  await page.mouse.move(683, 300)
  await page.keyboard.press('KeyK')
  await page.waitForTimeout(400)
  await page.evaluate(() => {
    const p = window.__bd.state().players[window.__bd.me()]
    p.x = 336
    p.y = 336
  })
  await page.waitForTimeout(500)
  await page.keyboard.press('KeyF')
  await page.waitForTimeout(600)
  const wins = await page.evaluate(() => ({
    open: [...document.querySelectorAll('.tp, .wpp')].filter((e) => !e.hidden).map((e) => e.className),
    ui: window.__session.input.uiOpen,
  }))
  check(wins.open.length === 1, `가운데 창은 하나만 열린다 (${wins.open.join(' | ') || '없음'})`)
  check(wins.ui === true, '창이 열려 있으면 사격 · 스킬이 막힌다')
  await page.keyboard.press('KeyI')
  await page.keyboard.press('KeyI')
  await page.waitForTimeout(300)
  check((await page.evaluate(() => window.__session.input.uiOpen)) === true, '가방을 열고 닫아도 마을 창이 열려 있으면 사격이 막힌 채다')

  // 보관함 (2026-10-08 개편): 왼쪽 보관함 + 오른쪽 가방이 같이 열리고, 겹치지 않고, 화면 안 · 한 탭 60칸 · 칸을 누르면 옮겨진다
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    const p = window.__bd.state().players[window.__bd.me()]
    p.x = 21 * 32 + 16
    p.y = 20 * 32 + 16 + 30
  })
  await page.waitForTimeout(500)
  await page.keyboard.press('KeyF')
  await page.waitForTimeout(700)
  const st = await page.evaluate(() => {
    const sp = document.querySelector('.tp.stashp')
    const inv = document.querySelector('.inv')
    if (!sp || sp.hidden || !inv) return null
    const a = sp.getBoundingClientRect()
    const b = inv.getBoundingClientRect()
    return {
      invOpen: !inv.hidden,
      overlap: !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top),
      inside: a.left >= 0 && a.top >= 0 && a.right <= innerWidth && b.right <= innerWidth && a.bottom <= innerHeight - 100,
      cells: sp.querySelectorAll('.st-grid .cell').length,
      bag: window.__bd.state().players[window.__bd.me()].bag.length,
      a: `${Math.round(a.left)}~${Math.round(a.right)}`,
      b: `${Math.round(b.left)}~${Math.round(b.right)}`,
    }
  })
  check(!!st, '보관함 곁에서 F — 보관함 창이 열린다')
  if (st) {
    check(st.invOpen, '보관함과 같이 가방 창이 열린다')
    check(!st.overlap, `보관함 창과 가방 창이 겹치지 않는다 (보관함 ${st.a} · 가방 ${st.b})`)
    check(st.inside, '보관함 창이 화면 안에 있고 스킬 바를 덮지 않는다')
    check(st.cells === 60, `보관함 한 탭은 60칸 (${st.cells})`)
    // 가방 첫 칸을 누르면 보관함으로
    await page.locator('.inv .cell:not(.empty)').first().click()
    await page.waitForTimeout(500)
    const moved = await page.evaluate(() => window.__bd.state().players[window.__bd.me()].bag.length)
    check(moved === st.bag - 1, `보관함이 열려 있으면 가방 칸을 누르면 보관함으로 간다 (${st.bag} → ${moved})`)
  }
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)

  // 시련 (2026-10-08 퀄리티 2차 7단계): 시련의 문 곁에서 F → 단계 창 → 열고 들어가기 → 시련 지역
  await page.evaluate(() => {
    const p = window.__bd.state().players[window.__bd.me()]
    p.quests[15] = 3
    p.x = 15 * 32 + 16 + 30
    p.y = 10 * 32 + 16
  })
  // 앞 시험의 Esc 두 번이 메뉴를 열어 두었으면 닫는다 (메뉴가 열려 있으면 F 가 NPC 창을 열지 않는다)
  if (await page.evaluate(() => !document.getElementById('overlay').hidden)) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
  }
  await page.waitForTimeout(500)
  await page.keyboard.press('KeyF')
  await page.waitForTimeout(700)
  const tr = await page.evaluate(() => {
    const w = [...document.querySelectorAll('.tp')].find((e) => !e.hidden)
    if (!w) return null
    const r = w.getBoundingClientRect()
    return { go: !!w.querySelector('.tr-go'), face: !!w.querySelector('.tp-talk img.tp-face'), text: w.textContent.slice(0, 60), inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }
  })
  const why = tr ? tr.text : await page.evaluate(() => `창 없음 · 메뉴 ${!document.getElementById('overlay').hidden} · ${JSON.stringify((({ x, y, area }) => ({ x, y, area }))(window.__bd.state().players[window.__bd.me()]))}`)
  check(!!tr && tr.go, `시련의 문 곁에서 F — 단계를 고르는 창이 열린다 (${why})`)
  if (tr?.go) {
    check(tr.inside, '시련의 문 창이 화면 안에 있다')
    check(tr.face, 'NPC 창 위에 초상 · 대사 상자가 있다')
    await page.locator('.tr-go').click()
    await page.waitForTimeout(2500)
    const area = await page.evaluate(() => window.__bd.state().players[window.__bd.me()].area)
    check(area >= 100, `열고 들어가기 — 시련 지역으로 간다 (지역 ${area})`)

    // 3인칭 조준 (2026-10-24 v1.10.17): 곁 · 뒤(카메라와 나 사이)에 붙은 괴물이 조준을 끌어가 캐릭터가 혼자 돌던 결함 — 시선과 30° 안
    await page.evaluate(() => window.__session.setView(true)) // 던전에서는 B 를 받지 않는다 (2026-12-24)
    await page.waitForTimeout(1500)
    const turn = await page.evaluate(async () => {
      const S = window.__session
      const inp = S.input
      const p = window.__bd.state().players[window.__bd.me()]
      const m = window.__bd.view().monsters.find((q) => q.hp > 0)
      if (!inp.fps || !m) return `3인칭 ${inp.fps} · 괴물 ${!!m}`
      const sleep = (ms) => new Promise((res) => setTimeout(res, ms))
      const frames = (n) => new Promise((res) => { const f = () => (--n <= 0 ? res() : requestAnimationFrame(f)); requestAnimationFrame(f) })
      // GitHub 서버(SwiftShader)는 한 장이 수백 ms — 3인칭 준비가 끝나고, 렌더러가 새 시선을 받아 몇 장 그린 뒤에 잰다
      // (250ms 만 기다리면 바뀌기 전 시선으로 겨눈 값을 재 87° 로 실패했다)
      for (let i = 0; i < 240 && S.renderer.fpsPrep !== 'done'; i++) await sleep(250)
      const settle = async () => {
        for (let i = 0; i < 200 && S.renderer.fpsYaw !== inp.yaw; i++) await sleep(50)
        await frames(3)
      }
      let worst = 0
      for (let k = 0; k < 4; k++) {
        inp.yaw = k * 1.57
        inp.pitch = k === 3 ? 0.45 : -0.2
        const fx = Math.cos(inp.yaw)
        const fy = Math.sin(inp.yaw)
        for (const [f, r] of [[0, 26], [-60, 12]]) {
          m.x = p.x + fx * f - fy * r
          m.y = p.y + fy * f + fx * r
          await settle()
          const a = (inp.sample(S.renderer, p.x, p.y).aim / 1024) * Math.PI * 2
          worst = Math.max(worst, (Math.abs(Math.atan2(Math.sin(a - inp.yaw), Math.cos(a - inp.yaw))) * 180) / Math.PI)
        }
      }
      return Math.round(worst)
    })
    check(typeof turn === 'number' && turn < 30, `3인칭: 곁 · 뒤의 괴물이 조준을 끌어가지 않는다 (시선과 최대 ${turn}°)`)
    await page.evaluate(() => window.__session.setView(false))
  }

  // 녹음 효과음 (2026-10-08 S4 — Kenney CC0 · public/sfx): 판에 들어오면 받아서 푼다 (묶음 19)
  const smp = await page.evaluate(async () => {
    const left = () => [...(window.__session?.sfx?.samples ?? [['-', []]])].filter(([, l]) => l.length === 0).map(([g]) => g)
    for (let i = 0; i < 60 && left().length > 0; i++) await new Promise((r) => setTimeout(r, 250))
    return left()
  })
  check(smp.length === 0, `효과음 묶음을 모두 받아 풀었다 (못 받은 묶음 ${smp.join(' · ') || '없음'})`)

  check(errors.length === 0, `잡히지 않은 오류 없음 (공포스러움)${errors.length ? '\n    ' + errors.slice(0, 3).join('\n    ') : ''}`)
  await page.close()
}

// ---------------------------------------------------------------- 철면수심전용
{
  const { page, errors } = await openGame('bright')
  const bright = await page.evaluate(() => !!document.querySelector('.skin-bright'))
  check(bright, '철면수심전용 판이 열리고 창이 캔디 나이트 색이다')
  await page.keyboard.press('KeyI')
  await page.waitForTimeout(500)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(1500)
  check(errors.length === 0, `잡히지 않은 오류 없음 (철면수심전용)${errors.length ? '\n    ' + errors.slice(0, 3).join('\n    ') : ''}`)
  await page.close()
}

// ---------------------------------------------------------------- 흐름 (2026-11-12 버그 검사 — ☀ 판)
// 지역 옮김과 시점 바꾸기(B)가 겹칠 때(같은 날 "Cannot read properties of undefined (reading 'isReady')" 가 한 번 났다 — 싸운 직후 마을로
// 넘어가며 B) · 창을 연 채 지역 옮김 · 분위기(G) 왕복 · 쓰러졌다 일어나기 · 함정 상자 · 설정 바꾸고 새로 고침 — 잡히지 않은 오류 0
{
  const { page, errors } = await openGame('bright')
  const me = () =>
    page.evaluate(() => {
      const p = window.__bd.state().players[window.__bd.me()]
      return { area: p.area, alive: p.alive, downed: p.downed, hp: Math.round(p.hp), tick: window.__bd.tick() }
    })
  /** 덮개 · 3인칭 준비가 끝날 때까지 */
  const settle = async (ms = 60_000) => {
    await page.waitForTimeout(400)
    await uncovered(page, ms)
    await page.waitForTimeout(400)
  }
  /** 판 입력 키는 틱에 잡히게 잠깐 눌러 둔다 */
  const hold = async (code, ms = 300) => {
    await page.keyboard.down(code)
    await page.waitForTimeout(ms)
    await page.keyboard.up(code)
  }
  /** 지금 지역의 k 번째 출구에 서서 F — with 가 있으면 F 와 같이 그 키도 (덮개가 내려오는 동안) */
  const useExit = async (k, withKey) => {
    await page.evaluate((k) => {
      const p = window.__bd.state().players[window.__bd.me()]
      const e = window.__bd.layout().exits[k]
      p.x = e.x
      p.y = e.y
      p.exitLock = 0
    }, k)
    await page.waitForTimeout(300)
    await page.keyboard.down('KeyF')
    if (withKey) {
      await page.waitForTimeout(120)
      await page.keyboard.press(withKey)
    }
    await page.waitForTimeout(300)
    await page.keyboard.up('KeyF')
  }
  const town = (await me()).area

  // 자동 화질이 가벼운 단계(3 ↔ 4)를 오르내린다 — 두 번째로 내려가는 순간 그림이 영영 멈췄다 (v2.1.1 까지 — 마을에서 단계마다 1.5초씩 두면 늘 났다)
  const drawn = await page.evaluate(async () => {
    const S = window.__session
    const R = S.renderer
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    let n = 0
    const draw = R.draw
    R.draw = (...a) => (draw.apply(R, a), n++)
    S.autoQuality = () => {}
    for (const l of [3, 4, 3, 4, 3, 4]) {
      S.gfx.level = l
      S.applyGfxLevel()
      await wait(1500)
      for (let k = 0; k < 300 && R.qualityBusy; k++) await wait(50)
    }
    await wait(500)
    const n0 = n
    await wait(2500)
    delete R.draw
    delete S.autoQuality
    return n - n0
  })
  check(drawn > 0, `화질이 가벼운 단계를 세 번 오르내려도 그림이 이어진다 (2.5초에 ${drawn}장)`)

  // 1. 마을 → 들판, 덮개가 내려오는 동안 B(3인칭)
  await useExit(0, 'KeyB')
  await settle()
  const f1 = await me()
  check(f1.area !== town, `마을 문에서 F — 들판으로 간다 (지역 ${town} → ${f1.area}) · 옮기는 중 B`)

  // 2. 싸운다(쏜다 — 탄 · 이펙트 재질이 만들어진다) → 창을 연 채 → 마을로 넘어가며 B
  for (let round = 0; round < 2; round++) {
    await page.mouse.move(900, 380)
    await page.mouse.down()
    await page.waitForTimeout(1500)
    await page.mouse.up()
    await page.keyboard.press('KeyI')
    await page.waitForTimeout(300)
    const back = await page.evaluate((town) => window.__bd.layout().exits.findIndex((e) => e.to === town), town)
    await useExit(Math.max(0, back), 'KeyB')
    await settle()
    const t1 = await me()
    check(t1.area === town, `싸운 직후 가방을 연 채 마을로 — 넘어가며 B (${round + 1}번째 · 지역 ${t1.area})`)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    if (await page.evaluate(() => !document.getElementById('overlay').hidden)) await page.keyboard.press('Escape')
    await useExit(0, round === 0 ? 'KeyB' : undefined)
    await settle()
  }
  const f2 = await me()
  check(f2.area !== town, `다시 들판 (지역 ${f2.area})`)

  // 3. 던전에서는 모드 · 시점이 맵마다 정해져 있다 — B · G 는 안내만 (2026-12-24)
  const mood = () => page.evaluate(() => ({ fps: window.__session.input.fps, bright: window.__session.renderer.bright, want: window.__session.moodOf(window.__session.viewArea), sw: !window.__session.swcol.hidden }))
  const m0 = await mood()
  check(m0.fps === m0.want.fps && m0.bright === (m0.want.skin === 'bright') && !m0.sw, `들판의 모드 · 시점은 그 맵의 것 (${m0.want.skin} · ${m0.want.fps ? '3인칭' : '쿼터뷰'}) · 스위치는 숨는다`)
  await page.keyboard.press('KeyB')
  await page.keyboard.press('KeyG')
  await page.waitForTimeout(500)
  const m1 = await mood()
  check(m1.fps === m0.fps && m1.bright === m0.bright && !(await page.evaluate(() => !!window.__session.skinJob)), '들판에서 B · G 는 바꾸지 않는다')
  await useExit(await page.evaluate((town) => Math.max(0, window.__bd.layout().exits.findIndex((e) => e.to === town)), town))
  await settle()
  const b0 = (await mood()).bright

  // 마을에서 분위기 바꾸기(G) 왕복 — 하던 모드로 계속 도는 동안 뒤에서 준비하고, 다 되면 덮개 없이 넘어간다 (2026-12-24)
  for (const want of [!b0, b0]) {
    await page.keyboard.press('KeyG')
    const r = await page.evaluate(async () => {
      const S = window.__session
      const t0 = S.state.tick
      const was = S.renderer
      let cover = false
      let mid = 0
      for (const end = performance.now() + 90_000; S.skinJob && performance.now() < end; ) {
        await new Promise((r) => setTimeout(r, 50))
        cover ||= !!S.loadEl || S.renderer.covering
        if (S.renderer === was) mid = S.state.tick - t0
      }
      return { bright: !!document.querySelector('.skin-bright'), cover, mid, map: S.renderer !== was && S.renderer.map === S.map }
    })
    check(r.bright === want && !r.cover && r.mid > 0 && r.map, `G — ${want ? '☀ 로 돌아온다' : '🌙 로 바뀐다'} (준비하는 동안 판이 ${r.mid}틱 돌았다 · 덮개 ${r.cover ? '있음' : '없음'})`)
  }
  await page.keyboard.press('KeyG')
  await page.waitForTimeout(300)
  await page.keyboard.press('KeyG')
  check(await page.evaluate(() => !window.__session.skinJob && !!document.querySelector('.skin-bright')) === b0, 'G 두 번 — 준비하다 그만두면 하던 모드 그대로')
  const t0 = (await me()).tick
  await page.waitForTimeout(1000)
  check((await me()).tick > t0, '분위기를 바꾼 뒤에도 판이 돈다')

  await useExit(0)
  await settle()

  // 4. 함정 상자가 터진 상태(v1.10.41 — 저주받은 상자의 마지막 물결 · state.ts OBJ_CURSED = 4 · CURSE_WAVES = 3)를 곁에 놓는다 — 정예 무리가 덮친다
  const pack0 = await page.evaluate(() => {
    const s = window.__bd.state()
    const p = s.players[window.__bd.me()]
    s.objects.push({ id: 99001, kind: 4, x: p.x + 24, y: p.y, used: false, v: 3, t: -1, trap: true })
    return window.__bd.view().monsters.filter((m) => m.pack === 7000 + 99001).length
  })
  // 몇 틱이면 덮치지만, 이웃 맵을 짓는 셰이더 준비로 이 PC 의 크롬이 1초 넘게 서 있을 때가 있다
  await page.waitForFunction(() => window.__bd.view().monsters.some((m) => m.pack === 7000 + 99001), null, { timeout: 10_000 }).catch(() => {})
  const pack1 = await page.evaluate(() => window.__bd.view().monsters.filter((m) => m.pack === 7000 + 99001).length)
  if (pack1 === 0) console.log('    ', JSON.stringify(await me()), await page.evaluate(() => { const s = window.__bd.state(); return JSON.stringify([s.curArea, s.objects.find((o) => o.id === 99001), s.monsters.length, s.tick]) }))
  check(pack0 === 0 && pack1 > 0, `함정 상자가 터지면 무리가 덮친다 (${pack0} → ${pack1}마리)`)

  // 5. 쓰러졌다 일어나기: 혼자면 쓰러진 뒤 마을에서 일어난다
  await page.evaluate(() => {
    const p = window.__bd.state().players[window.__bd.me()]
    p.invuln = 0
    p.hp = 0
    p.downed = true
    p.downTimer = 60
  })
  await page.waitForFunction(() => {
    const p = window.__bd.state().players[window.__bd.me()]
    return p.alive && !p.downed && p.hp > 0
  }, null, { timeout: 60_000 }).catch(() => {})
  await settle()
  const up = await me()
  check(up.alive && !up.downed && up.hp > 0, `쓰러졌다 일어난다 (지역 ${up.area} · 체력 ${up.hp})`)

  // 6. 설정을 바꾸고 새로 고침 — 값이 남고 대기실이 다시 열린다
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  const set = await page.evaluate(() => {
    const before = JSON.stringify(Object.entries(localStorage).filter(([k]) => !k.startsWith('brpg.save')))
    const b = [...document.querySelectorAll('.srow .seg[data-set] button')].find((x) => x.offsetParent && !x.classList.contains('on') && x.parentElement.dataset.set !== '소리')
    if (!b) return null
    const name = b.parentElement.dataset.set
    b.click()
    const after = Object.entries(localStorage).filter(([k]) => !k.startsWith('brpg.save'))
    return { name, changed: JSON.stringify(after) !== before, after: JSON.stringify(after) }
  })
  check(!!set && set.changed, `메뉴의 설정을 바꾸면 저장된다 (${set?.name ?? '설정 칸 없음'})`)
  await page.reload({ waitUntil: 'load' })
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '게임 만들기'), null, { timeout: 60_000 }).catch(() => {})
  const kept = await page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => !k.startsWith('brpg.save'))))
  check(!!set && kept === set.after, '새로 고쳐도 설정이 그대로다 · 대기실이 다시 열린다')
  // 캐릭터는 새로 시작하고, 불러오기에서 골라야 이어진다 (2026-12-24)
  const fresh = await page.locator('.char .lv').count()
  await page.click('#btn-load')
  const saves = await page.locator('.ld [data-load]:not([data-load="0"])').count()
  await page.locator('.ld [data-load]:not([data-load="0"])').first().click({ timeout: 5000 }).catch(() => {})
  await page.waitForTimeout(500)
  await page.evaluate(() => document.querySelector('#btn-load').click())
  const loaded = await page.evaluate(() => document.querySelector('.ld.on [data-load]')?.dataset.load)
  check(fresh === 0 && saves === 1 && loaded === '1', `다시 접속하면 처음부터 · 불러오기에서 고르면 이어진다 (레벨 표시 ${fresh}개 · 저장 ${saves}개 · 고른 자리 ${loaded})`)

  check(errors.length === 0, `잡히지 않은 오류 없음 (흐름 — 지역 옮김 + B · G 왕복 · 함정 상자 · 쓰러짐 · 새로 고침)${errors.length ? '\n    ' + errors.slice(0, 3).join('\n    ') : ''}`)
  await page.close()
}

await browser.close()
if (fails.length) {
  console.log(`\n화면 시험 실패 ${fails.length}개 — 배포하지 않는다`)
  process.exit(1)
}
console.log('\n화면 시험 통과')
