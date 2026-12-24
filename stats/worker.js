// 배도라지RPG 운영 기록 (Cloudflare Workers) — 2026-12-24 사용자: "일일 누적 접속자나 플레이 횟수, 타임을 운영자인 나만 확인할 수 있는 페이지"
//
// 게임(src/net/stats.ts)이 접속 · 판 시작 · 논 1분을 이름 없는 번호로 보내면 날마다 세어 두고, 이 워커의 첫 화면에서 비밀번호를 넣은 사람에게만 보인다.
// 채팅 · 후원 · 닉네임 · IP 는 받지도 적지도 않는다. 치지직 프록시(proxy/)와는 따로다 — 이쪽이 멈춰도 게임 · 방송 연동은 그대로.
//
// 배포 (stats 폴더에서 · proxy 와 같은 Cloudflare 계정):
//   npx wrangler login                     # 처음 한 번 (브라우저에서 Cloudflare 로그인)
//   npx wrangler deploy                    # → https://bedorage-stats.<계정>.workers.dev
//   npx wrangler secret put ADMIN_KEY      # 운영자 비밀번호 (영문 · 숫자 12자 넘게). 정하기 전에는 아무도 못 연다
// 보기: 그 주소를 열고 사용자 이름은 아무거나, 비밀번호는 ADMIN_KEY
// 시험: npx wrangler dev --port 8799 --var ADMIN_KEY:test-key  →  node check.mjs

import { DurableObject } from 'cloudflare:workers'

const GAME = 'https://goormigrm.github.io'
/** 한국 날짜 */
const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
/** 한 주소에서 하루에 새로 셀 수 있는 사람 — 장난으로 부풀리지 못하게 (PC방 · 학교는 넘지 않을 만큼) */
const NEW_PER_IP = 60
/** 한 주소에서 하루에 틀릴 수 있는 비밀번호 */
const WRONG_PER_IP = 20

export class Stats extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.sql.exec('CREATE TABLE IF NOT EXISTS seen (day TEXT, id TEXT, plays INTEGER, mins INTEGER, at INTEGER, PRIMARY KEY (day, id)) WITHOUT ROWID')
    this.forget(today())
  }

  /** 주소별 셈은 기억에만 둔다(적지 않는다) — 날이 바뀌면 비운다 */
  forget(day) {
    if (this.day === day) return
    this.day = day
    this.fresh = new Map()
    this.wrong = new Map()
  }

  hit(kind, id, ip) {
    const day = today()
    const now = Date.now()
    this.forget(day)
    const row = this.sql.exec('SELECT at FROM seen WHERE day = ? AND id = ?', day, id).toArray()[0]
    if (!row) {
      const n = (this.fresh.get(ip) ?? 0) + 1
      if (n > NEW_PER_IP) return
      this.fresh.set(ip, n)
      this.sql.exec('INSERT INTO seen VALUES (?, ?, 0, 0, 0)', day, id)
    }
    if (kind === 'play') this.sql.exec('UPDATE seen SET plays = MIN(plays + 1, 200) WHERE day = ? AND id = ?', day, id)
    // 1분마다 오는 신호가 45초 안에 또 오면(탭 둘 · 장난) 세지 않는다
    else if (kind === 'min' && now - (row?.at ?? 0) > 45_000) this.sql.exec('UPDATE seen SET mins = mins + 1, at = ? WHERE day = ? AND id = ?', now, day, id)
  }

  /** 비밀번호가 맞으면 기록을, 아니면 null */
  async report(given, ip) {
    this.forget(today())
    const wrong = this.wrong.get(ip) ?? 0
    if (!this.env.ADMIN_KEY || wrong >= WRONG_PER_IP) return null
    const hash = (s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
    if (!crypto.subtle.timingSafeEqual(await hash(given), await hash(this.env.ADMIN_KEY))) {
      this.wrong.set(ip, wrong + 1)
      return null
    }
    // shortcut: 볼 때마다 모든 줄을 훑는다 — 하루 천 명씩 몇 해가 쌓여 느려지면 지난 날을 날마다 한 줄로 접는다
    const days = this.sql.exec(`SELECT day, COUNT(*) AS people, SUM(first) AS fresh, SUM(plays) AS plays, SUM(mins) AS mins
      FROM (SELECT *, day = MIN(day) OVER (PARTITION BY id) AS first FROM seen) GROUP BY day ORDER BY day DESC`).toArray()
    return { today: today(), days }
  }
}

const num = (n) => n.toLocaleString('ko-KR')
const time = (m) => (m < 60 ? `${m}분` : `${num(Math.floor(m / 60))}시간${m % 60 && m < 6000 ? ` ${m % 60}분` : ''}`)

function page({ today, days }) {
  const sum = (k) => days.reduce((a, d) => a + d[k], 0)
  const now = days[0]?.day === today ? days[0] : { people: 0, plays: 0, mins: 0 }
  const tile = (label, value) => `<div class="tile"><span>${label}</span><b>${value}</b></div>`
  const rows = days
    .map((d) => `<tr><th>${d.day}</th><td>${num(d.people)}</td><td>${num(d.fresh)}</td><td>${num(d.plays)}</td><td>${time(d.mins)}</td><td>${time(Math.round(d.mins / d.people))}</td></tr>`)
    .join('')
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>배도라지 알PG 운영 기록</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css">
<style>
:root { color-scheme: light dark; --bg: #f7f5fc; --card: #fff; --line: #e4def3; --ink: #1f1a2e; --sub: #655d7a; --key: #6d3fd1 }
@media (prefers-color-scheme: dark) { :root { --bg: #14111d; --card: #1e1a2b; --line: #352e4a; --ink: #f1edfb; --sub: #a9a0c2; --key: #b79bff } }
* { box-sizing: border-box; margin: 0 }
body { font-family: Pretendard, "Malgun Gothic", sans-serif; background: var(--bg); color: var(--ink); padding: 24px 16px 48px; word-break: keep-all; font-variant-numeric: tabular-nums }
main { max-width: 860px; margin: auto }
h1 { font-size: 22px; color: var(--key) }
h2 { font-size: 15px; margin: 24px 0 8px }
.tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px }
.tile { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px }
.tile span { display: block; font-size: 13px; color: var(--sub) }
.tile b { font-size: clamp(16px, 4.4vw, 26px) }
.scroll { overflow-x: auto; background: var(--card); border: 1px solid var(--line); border-radius: 12px }
table { width: 100%; border-collapse: collapse; font-size: 14px; white-space: nowrap }
th, td { padding: 9px 12px; text-align: right; border-top: 1px solid var(--line) }
th { font-weight: 600 }
th:first-child { text-align: left }
thead th { border: 0; color: var(--sub); font-size: 13px }
p { margin-top: 14px; font-size: 13px; line-height: 1.6; color: var(--sub) }
</style></head><body><main>
<h1>배도라지 알PG 운영 기록</h1>
<h2>오늘 (${today})</h2>
<div class="tiles">${tile('접속자', `${num(now.people)}명`)}${tile('플레이 횟수', `${num(now.plays)}번`)}${tile('플레이 시간', time(now.mins))}</div>
<h2>지금까지</h2>
<div class="tiles">${tile('접속자', `${num(sum('fresh'))}명`)}${tile('플레이 횟수', `${num(sum('plays'))}번`)}${tile('플레이 시간', time(sum('mins')))}</div>
<h2>날마다</h2>
<div class="scroll"><table><thead><tr><th>날짜</th><th>접속자</th><th>처음 온 사람</th><th>플레이 횟수</th><th>플레이 시간</th><th>한 사람 평균</th></tr></thead><tbody>${rows || '<tr><td colspan="6">아직 기록이 없습니다</td></tr>'}</tbody></table></div>
<p>접속자는 브라우저 하나를 한 명으로 셉니다. 플레이 횟수는 사람마다 한 번씩이라 넷이 한 판이면 4번입니다.<br>
플레이 시간은 게임 화면이 보이는 동안만 1분 단위로 셉니다. 날짜는 한국 시간입니다.</p>
</main></body></html>`
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    const ip = request.headers.get('CF-Connecting-IP') ?? ''
    const stats = env.STATS.get(env.STATS.idFromName('all'))

    if (pathname === '/hit' && request.method === 'POST') {
      if (request.headers.get('Origin') !== GAME || Number(request.headers.get('Content-Length') ?? 999) > 60) return new Response(null, { status: 403 })
      const m = /^(visit|play|min) ([0-9a-f-]{36})$/.exec(await request.text())
      if (!m) return new Response(null, { status: 400 })
      await stats.hit(m[1], m[2], ip)
      return new Response(null, { status: 204 })
    }

    if (pathname !== '/' || request.method !== 'GET') return new Response(null, { status: 404 })
    let given = ''
    try {
      const raw = atob((request.headers.get('Authorization') ?? '').replace(/^Basic /, ''))
      given = new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0))).replace(/^[^:]*:/, '')
    } catch {
      // 틀린 머리말 — 비밀번호가 빈 것으로
    }
    const data = given ? await stats.report(given, ip) : null
    if (!data) return new Response('운영자만 볼 수 있습니다', { status: 401, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'WWW-Authenticate': 'Basic realm="bedorage-stats", charset="UTF-8"', 'Cache-Control': 'no-store' } })
    return new Response(page(data), {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline' https://cdn.jsdelivr.net; font-src https://cdn.jsdelivr.net",
      },
    })
  },
}
