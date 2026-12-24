// 첫 화면에서 받는 js 의 크기 상한 (2026-12-24): 게임 코드(session · 이펙트 · 모형 로더)는 판을 시작할 때 따로 받는다 — 대기실이 실수로 그쪽을
// 바로 부르면(import 한 줄) 첫 화면이 두 배로 무거워지는데 눈으로는 모른다. 빌드한 뒤 돌린다: npm run build && node tools/firstload.mjs [dist]
import { readFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

/** 상한 (gzip KB). v2.4.0 은 첫 화면 291 · 판을 시작할 때 더 받는 것 254 — 여유 5%. 까닭이 있어 넘기면 여기를 올린다 */
const MAX = { '첫 화면': 306, '판 시작': 267 }

const dir = `${process.argv[2] ?? 'dist'}/assets`
const code = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => [f, readFileSync(`${dir}/${f}`, 'utf8')]))
/** 이 파일이 곧바로 끌어오는 것까지 모두 */
const closure = (f, seen = new Set()) => {
  if (seen.has(f)) return seen
  seen.add(f)
  for (const m of code[f].matchAll(/(?:import|from) ?"\.\/([^"]+\.js)"/g)) closure(m[1], seen)
  return seen
}
const entry = /src="[^"]*\/assets\/([^"]+\.js)"/.exec(readFileSync(`${dir}/../index.html`, 'utf8'))[1]
// 입구(entry.ts)는 곧바로 main 을 부른다
const main = /import\("\.\/(main-[^"]+\.js)"/.exec(code[entry])[1]
const first = closure(main, closure(entry))
const session = Object.keys(code).find((f) => f.startsWith('session-'))
const play = session && !first.has(session) ? [...closure(session)].filter((f) => !first.has(f)) : []

let bad = !play.length
if (bad) console.log('session 이 첫 화면에 딸려 온다')
for (const [name, files] of [['첫 화면', [...first]], ['판 시작', play]]) {
  const kb = files.map((f) => gzipSync(code[f], { level: 9 }).length / 1024)
  const sum = kb.reduce((a, b) => a + b, 0)
  const over = sum > MAX[name]
  bad ||= over
  console.log(`${over ? '넘음' : '좋음'}  ${name} ${sum.toFixed(1)} / ${MAX[name]} KB — ${files.map((f, i) => `${f.split('-')[0]} ${kb[i].toFixed(1)}`).join(' · ')}`)
}
process.exit(bad ? 1 : 0)
