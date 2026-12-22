// 모형 정면 그림 (표정 · 괴물 새로 그리기의 바탕): node tools/art/view.mjs <a.glb> <out.png> [방향(라디안) = 0] [위에서 보는 각 = 0.08]
// 개발 서버(5173)가 켜져 있어야 한다
import { chromium } from 'playwright'
import { readFileSync, writeFileSync } from 'node:fs'
import { gpuLaunch } from '../gpu.mjs'
const [src, out, yaw = '0', pitch = '0.08'] = process.argv.slice(2)
const b = await chromium.launch(gpuLaunch())
const p = await b.newPage({ viewport: { width: 1024, height: 1024 } })
p.on('pageerror', (e) => console.log('오류', e.message))
await p.goto('http://localhost:5173/bedorage-rpg/tools/art/view.html?s=1024')
await p.waitForFunction(() => window.ready)
const r = await p.evaluate(([d, y, t]) => { window.bg = 0xd8d8d8; return window.show(d, [y], false, t) }, [readFileSync(src).toString('base64'), +yaw, +pitch])
writeFileSync(out, Buffer.from(r.out[0].split(',')[1], 'base64'))
await b.close()
