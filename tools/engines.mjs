// 브라우저 엔진이 달라도 같은 판인가 (2026-12-24): 크롬과 파이어폭스가 한 방에 들어가면 락스텝이라 맵과 판 계산이 끝자리까지 같아야 한다.
// 판 계산만 묶어(tools/engines.ts) 크롬 · 파이어폭스 · 웹킷에 똑같이 넣고, 식의 표 · 맵 · 판 해시를 크롬 것과 견준다. 갈리면 처음 갈린 값까지 찾는다.
//   PLAYWRIGHT_BROWSERS_PATH=<폴더> npx playwright install firefox     (한 번 — 깔린 엔진만 견준다)
//   PLAYWRIGHT_BROWSERS_PATH=<폴더> node tools/engines.mjs [맵 시드 수] [판 수] [판마다 틱] [첫 시드]
import { build } from 'esbuild'
import { chromium, firefox, webkit } from 'playwright'

const [MAPS = 60, GAMES = 24, TICKS = 3000, FIRST = 1] = process.argv.slice(2).map(Number)
const { outputFiles } = await build({ entryPoints: ['tools/engines.ts'], bundle: true, write: false, format: 'iife', target: 'es2022' })
const pages = {}
const open = []
for (const [name, type, opt] of [['크롬', chromium, { channel: 'chrome' }], ['파이어폭스', firefox], ['웹킷', webkit]]) {
  try {
    const b = await type.launch(opt)
    open.push(b)
    const p = await b.newPage()
    await p.addScriptTag({ content: outputFiles[0].text })
    pages[name] = p
    console.log(`${name} ${b.version()}`)
  } catch (e) {
    console.log(`${name} — 안 깔림: ${String(e).split('\n')[0]}`)
  }
}
const names = Object.keys(pages)
const base = names[0]
/** 모든 엔진에서 같은 함수를 부른다 */
const all = async (fn, ...args) => {
  const out = await Promise.all(names.map((n) => pages[n].evaluate(([f, a]) => globalThis.engines[f](...a), [fn, args])))
  return Object.fromEntries(names.map((n, i) => [n, out[i]]))
}
let bad = 0
const fail = (text) => {
  bad++
  console.log('다름 · ' + text)
}
/** 두 판에서 갈린 값들의 길 */
function differ(a, b, path = '', out = []) {
  if (out.length >= 12) return out
  if (a && b && typeof a === 'object' && typeof b === 'object') for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differ(a[k], b[k], `${path}.${k}`, out)
  else if (a !== b) out.push(`${path} ${a} / ${b}`)
  return out
}

const tables = await all('tables')
for (const n of names.slice(1)) for (const k in tables[base]) {
  const rows = tables[base][k].flatMap((v, i) => (v !== tables[n][k][i] ? [i + 1] : []))
  if (rows.length) fail(`${n} 표 ${k}: ${rows.length}줄 (${rows.slice(0, 20)}) — ${tables[base][k][rows[0] - 1]} / ${tables[n][k][rows[0] - 1]}`)
}
console.log(`표 확인 끝`)

let maps = 0
for (let seed = FIRST; seed < FIRST + MAPS; seed++) {
  const m = await all('maps', seed)
  maps += m[base].length
  for (const n of names.slice(1)) {
    const d = m[base].filter((v, i) => v !== m[n][i])
    if (d.length) fail(`${n} 맵 시드 ${seed}: ${d}`)
  }
}
console.log(`맵 ${maps}장 확인 끝`)

for (let g = 0; g < GAMES; g++) {
  // 넷에 하나는 투기장 · 하나는 이어진 세계 · 둘은 시련 (단계를 고루)
  const seed = FIRST + g
  const rift = g % 4 === 0 ? 0 : g % 4 === 1 ? -1 : 1 + ((g * 7) % 60)
  const tier = g % 3
  const what = `시드 ${seed} · ${rift === 0 ? '세계' : rift < 0 ? '투기장' : `시련 ${rift}단계`} · 난이도 ${tier}`
  const h = await all('trace', seed, TICKS, rift, tier)
  let ok = true
  for (const n of names.slice(1)) {
    const k = h[base].findIndex((v, i) => v !== h[n][i])
    if (k < 0) continue
    ok = false
    const s = await all('stateAt', seed, k, rift, tier)
    fail(`${n} 판 ${what} · 틱 ${(k + 1) * 60} 부터 — ${differ(JSON.parse(s[base]), JSON.parse(s[n])).join(' · ')}`)
  }
  if (ok) console.log(`같음 · ${what} · 해시 ${h[base].length}개 · 끝 ${h[base].at(-1)}`)
}
for (const b of open) await b.close()
console.log(bad ? `${bad}건 다름` : '모두 같음')
process.exit(bad ? 1 : 0)
