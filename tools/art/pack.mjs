// 만든 모형(glb)을 게임용으로 줄인다: 크기 맞춤 · 바닥 가운데로 · 그림 webp · 정점 양자화.
//   node tools/art/pack.mjs <in.glb> <out.glb> [--h 칸 | --w 칸] [--yaw 도] [--tex 1024] [--faces n] [--base 색.png]
// 도구는 저장소 밖(~/work/tools/gltf — npm i @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions sharp meshoptimizer)
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import os from 'node:os'
import fs from 'node:fs'
const req = createRequire(process.env.GLTF_TOOLS ?? os.homedir() + '/work/tools/gltf/x.js')
const load = (n) => import(pathToFileURL(req.resolve(n)).href)
const [{ NodeIO, getBounds }, F, { ALL_EXTENSIONS }, { default: sharp }, { MeshoptSimplifier }] = await Promise.all(['@gltf-transform/core', '@gltf-transform/functions', '@gltf-transform/extensions', 'sharp', 'meshoptimizer'].map(load))
const [inp, out, ...rest] = process.argv.slice(2)
const o = {}
for (let i = 0; i < rest.length; i += 2) o[rest[i].slice(2)] = isNaN(rest[i + 1]) ? rest[i + 1] : Number(rest[i + 1])
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const doc = await io.read(inp)
const scene = doc.getRoot().listScenes()[0]
if (o.base) doc.getRoot().listMaterials()[0].getBaseColorTexture().setImage(fs.readFileSync(o.base)).setMimeType('image/png') // 손본 색 그림 (face.py)
const root = doc.createNode('root')
for (const n of scene.listChildren()) root.addChild(n)
scene.addChild(root)
const rad = ((o.yaw ?? 0) * Math.PI) / 180
root.setRotation([0, Math.sin(rad / 2), 0, Math.cos(rad / 2)])
let b = getBounds(root)
const size = (b) => b.max.map((v, i) => v - b.min[i])
const s0 = size(b)
const k = o.h ? o.h / s0[1] : o.w ? o.w / Math.max(s0[0], s0[2]) : 1
root.setScale([k, k, k])
b = getBounds(root)
root.setTranslation([-(b.min[0] + b.max[0]) / 2, -b.min[1], -(b.min[2] + b.max[2]) / 2])
await doc.transform(F.flatten(), F.clearNodeTransform ? (d) => { for (const n of d.getRoot().listNodes()) if (n.getMesh()) F.clearNodeTransform(n) } : F.noop, F.dedup(), F.weld())
if (o.faces) {
  await MeshoptSimplifier.ready
  let tris = 0
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3
  if (tris > o.faces) await doc.transform(F.simplify({ simplifier: MeshoptSimplifier, ratio: o.faces / tris, error: 0.02 }))
}
const T = o.tex ?? 1024
await doc.transform(
  F.textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [T, T], slots: /baseColor/, quality: 86 }),
  F.textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [T, T], slots: /normal/, quality: 90 }),
  F.textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [T / 2, T / 2], slots: /metallicRoughness|occlusion|emissive/, quality: 82 }),
  F.prune(), F.quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
)
await io.write(out, doc)
const f = getBounds(doc.getRoot().listScenes()[0])
let tris = 0
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3
console.log(out.split('/').pop(), `[${size(f).map((v) => +v.toFixed(2)).join(', ')}]`, tris, '면', (fs.statSync(out).size / 1024).toFixed(0) + 'KB')
// 높이 20칸마다 반지름의 가운데값 (캐릭터 — 팔 · 갑옷 · 투구를 붙일 자리)
if (o.prof) {
  const [w, h] = size(f)
  const R = Array.from({ length: 20 }, () => [])
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    const a = p.getAttribute('POSITION'), n = doc.getRoot().listNodes().find((x) => x.getMesh() === m), M = n.getWorldMatrix(), v = [0, 0, 0]
    for (let i = 0; i < a.getCount(); i++) {
      a.getElement(i, v)
      const q = [0, 1, 2].map((r) => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + M[12 + r])
      R[Math.min(19, Math.max(0, Math.floor((q[1] / h) * 20)))].push(Math.hypot(q[0], q[2]))
    }
  }
  console.log('PROF', JSON.stringify(R.map((l) => (l.sort((x, y) => x - y), +(l[l.length >> 1] ?? 0).toFixed(3)))))
}
