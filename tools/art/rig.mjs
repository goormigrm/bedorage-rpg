// 새로 만든 괴물 겉모습(glb)을 있던 괴물의 뼈대에 입힌다 — 동작은 그대로, 몸만 새것.
//   node tools/art/rig.mjs <뼈대.glb> <새 모형.glb> <out.glb> [--tex 1024] [--turn 도] [--hide 재질이름]
// 방법: 두 모형을 기본 자세(그림을 그린 자세)에서 겹치고 → 새 점마다 가장 가까운 옛 겉면의 뼈 무게를 옮겨 → 이웃끼리 고르게 편다.
// 묶는 자세(inverseBind)를 이 기본 자세로 다시 적으므로 점은 그 자리 그대로 쓴다. 새 모형은 정면 그림으로 만들었으니 정면(+z)을 본다 — 뒤에서 찍은 그림이면 --turn 180
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import os from 'node:os'
import fs from 'node:fs'
import * as THREE from 'three'
const req = createRequire(process.env.GLTF_TOOLS ?? os.homedir() + '/work/tools/gltf/x.js')
const load = (n) => import(pathToFileURL(req.resolve(n)).href)
const [{ NodeIO }, F, { ALL_EXTENSIONS }, { default: sharp }] = await Promise.all(['@gltf-transform/core', '@gltf-transform/functions', '@gltf-transform/extensions', 'sharp'].map(load))
const [rigF, newF, outF, ...rest] = process.argv.slice(2)
const o = {}
for (let i = 0; i < rest.length; i += 2) o[rest[i].slice(2)] = rest[i + 1]
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const old = await io.read(rigF)
const neu = await io.read(newF)
const M4 = (n) => new THREE.Matrix4().fromArray(n.getWorldMatrix())

// ---------- 옛 겉면: 기본 자세의 점 · 뼈 무게
const root = old.getRoot()
const skins = root.listSkins()
const joints = [...new Set(skins.flatMap((s) => s.listJoints()))]
const J = new Map(joints.map((j, i) => [j, i]))
const OP = [] // 점 xyz
const OW = [] // 점마다 [뼈, 무게] 목록
const OT = [] // 삼각형
const v = new THREE.Vector3()
const parent = (n) => n.getParentNode?.() ?? n.listParents().find((p) => p.propertyType === 'Node')
for (const n of root.listNodes()) {
  const mesh = n.getMesh()
  if (!mesh) continue
  const skin = n.getSkin()
  let K = null
  if (skin) {
    const inv = skin.getInverseBindMatrices()
    K = skin.listJoints().map((j, i) => M4(j).multiply(new THREE.Matrix4().fromArray(inv.getElement(i, []))))
  }
  let up = n
  while (up && !J.has(up)) up = parent(up)
  for (const p of mesh.listPrimitives()) {
    if (o.hide && p.getMaterial()?.getName() === o.hide) continue
    const base = OP.length / 3
    const P = p.getAttribute('POSITION'), SI = p.getAttribute('JOINTS_0'), SW = p.getAttribute('WEIGHTS_0')
    for (let i = 0; i < P.getCount(); i++) {
      v.fromArray(P.getElement(i, []))
      if (K) {
        const si = SI.getElement(i, []), sw = SW.getElement(i, [])
        const r = new THREE.Vector3(), t = new THREE.Vector3()
        const w = []
        let sum = 0
        for (let c = 0; c < 4; c++) if (sw[c] > 0) { r.addScaledVector(t.copy(v).applyMatrix4(K[si[c]]), sw[c]); w.push([J.get(skin.listJoints()[si[c]]), sw[c]]); sum += sw[c] }
        r.divideScalar(sum || 1)
        for (const e of w) e[1] /= sum
        OP.push(r.x, r.y, r.z); OW.push(w)
      } else {
        v.applyMatrix4(M4(n)); OP.push(v.x, v.y, v.z); OW.push([[J.get(up) ?? 0, 1]])
      }
    }
    const I = p.getIndices()
    const c = I ? I.getCount() : P.getCount()
    for (let t = 0; t < c; t += 3) OT.push(base + (I ? I.getScalar(t) : t), base + (I ? I.getScalar(t + 1) : t + 1), base + (I ? I.getScalar(t + 2) : t + 2))
  }
}
const ob = new THREE.Box3().setFromArray(OP)
const os3 = ob.getSize(new THREE.Vector3()), oc = ob.getCenter(new THREE.Vector3())
const H = Math.max(os3.x, os3.y, os3.z)

// ---------- 새 겉면
const src = neu.getRoot().listNodes().filter((n) => n.getMesh())
if (src.length !== 1 || src[0].getMesh().listPrimitives().length !== 1) throw new Error('새 모형은 조각 하나여야 한다')
const prim = src[0].getMesh().listPrimitives()[0]
const NM = M4(src[0])
const cnt = prim.getAttribute('POSITION').getCount()
const raw = new Float32Array(cnt * 3), rawN = new Float32Array(cnt * 3)
const nm = new THREE.Matrix3().getNormalMatrix(NM)
for (let i = 0; i < cnt; i++) {
  v.fromArray(prim.getAttribute('POSITION').getElement(i, [])).applyMatrix4(NM).toArray(raw, i * 3)
  v.fromArray(prim.getAttribute('NORMAL').getElement(i, [])).applyMatrix3(nm).normalize().toArray(rawN, i * 3)
}
/** 돌리고 상자를 맞춘다: 그림이 보는 면(가로 · 세로)은 한 배율로, 앞뒤는 그 배율의 0.75 ~ 1.3 안에서 따로 */
function place(turn) {
  const R = new THREE.Matrix4().makeRotationY(turn)
  const a = new THREE.BufferAttribute(raw.slice(), 3).applyMatrix4(R)
  const b = new THREE.Box3().setFromBufferAttribute(a), s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3())
  const cl = (x, k) => Math.min(k * 1.3, Math.max(k * 0.75, x))
  const k = Math.sqrt((os3.x / s.x) * (os3.y / s.y))
  const kx = cl(os3.x / s.x, k), ky = cl(os3.y / s.y, k), kz = cl(os3.z / s.z, k)
  const m = new THREE.Matrix4().makeTranslation(oc.x, ob.min.y, oc.z).multiply(new THREE.Matrix4().makeScale(kx, ky, kz)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -b.min.y, -c.z)).multiply(R)
  const n = new THREE.BufferAttribute(rawN.slice(), 3)
  const q = new THREE.Matrix3().getNormalMatrix(m)
  for (let i = 0; i < cnt; i++) v.fromBufferAttribute(n, i).applyMatrix3(q).normalize().toArray(n.array, i * 3)
  return { P: new THREE.BufferAttribute(raw.slice(), 3).applyMatrix4(m).array, N: n.array, k: [kx, ky, kz] }
}
// 옛 삼각형을 칸에 담아 가까운 것만 본다
const CELL = H / 24
const grid = new Map()
const key = (x, y, z) => `${x},${y},${z}`
const tri = new THREE.Triangle()
const ON = []
for (let t = 0; t < OT.length; t += 3) {
  tri.setFromAttributeAndIndices(new THREE.BufferAttribute(new Float32Array(9), 3), 0, 1, 2)
  tri.a.fromArray(OP, OT[t] * 3); tri.b.fromArray(OP, OT[t + 1] * 3); tri.c.fromArray(OP, OT[t + 2] * 3)
  ON.push(tri.getNormal(new THREE.Vector3()))
  const b = new THREE.Box3().setFromPoints([tri.a, tri.b, tri.c])
  for (let x = Math.floor(b.min.x / CELL); x <= Math.floor(b.max.x / CELL); x++) for (let y = Math.floor(b.min.y / CELL); y <= Math.floor(b.max.y / CELL); y++) for (let z = Math.floor(b.min.z / CELL); z <= Math.floor(b.max.z / CELL); z++) {
    const kk = key(x, y, z)
    if (!grid.has(kk)) grid.set(kk, [])
    grid.get(kk).push(t)
  }
}
const cp = new THREE.Vector3(), best = new THREE.Vector3()
/** 가장 가까운 옛 겉면. 마주 보는 면(겨드랑이 · 맞닿은 팔)은 멀게 친다 → [거리, 삼각형] · best = 그 점 */
function near(p, n) {
  const c = [p.x, p.y, p.z].map((q) => Math.floor(q / CELL))
  let bd = Infinity, bt = -1
  for (let r = 0; r < 30; r++) {
    if (bt >= 0 && bd < (r - 1) * CELL) break
    for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) {
      if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) !== r) continue
      for (const t of grid.get(key(c[0] + x, c[1] + y, c[2] + z)) ?? []) {
        tri.a.fromArray(OP, OT[t] * 3); tri.b.fromArray(OP, OT[t + 1] * 3); tri.c.fromArray(OP, OT[t + 2] * 3)
        tri.closestPointToPoint(p, cp)
        const d = cp.distanceTo(p) * (n ? 1 + 0.6 * (1 - n.dot(ON[t / 3])) : 1) + (n ? 0.01 * H * (1 - n.dot(ON[t / 3])) : 0)
        if (d < bd) { bd = d; bt = t; best.copy(cp) }
      }
    }
  }
  return [bd, bt]
}
const deg = +(o.turn ?? 0), pick = place((deg * Math.PI) / 180)
let s = 0, m = 0
for (let i = 0; i < cnt; i += 9, m++) s += near(v.fromArray(pick.P, i * 3).clone())[0]
pick.err = s / m / H; pick.deg = deg
const { P, N } = pick

// ---------- 무게 옮기기 → 고르게 펴기 (UV 로 갈라진 같은 자리 점은 한 점으로)
const id = new Int32Array(cnt)
const seen = new Map()
const rep = []
for (let i = 0; i < cnt; i++) {
  const kk = [0, 1, 2].map((c) => Math.round((P[i * 3 + c] / H) * 20000)).join()
  if (!seen.has(kk)) { seen.set(kk, rep.length); rep.push(i) }
  id[i] = seen.get(kk)
}
const nj = joints.length
let W = new Float32Array(rep.length * nj)
const nn = new THREE.Vector3(), bary = new THREE.Vector3()
const far = new Uint8Array(rep.length)
rep.forEach((i, r) => {
  const [, t] = near(v.fromArray(P, i * 3).clone(), nn.fromArray(N, i * 3))
  tri.a.fromArray(OP, OT[t] * 3); tri.b.fromArray(OP, OT[t + 1] * 3); tri.c.fromArray(OP, OT[t + 2] * 3)
  if (!tri.getBarycoord(best, bary)) bary.set(1, 0, 0)
  if (best.distanceTo(v) > 0.05 * H) far[r] = 1
  bary.toArray().forEach((b, c) => { for (const [j, w] of OW[OT[t + c]]) W[r * nj + j] += Math.max(0, b) * w })
})
const adj = rep.map(() => new Set())
const I = prim.getIndices()
for (let t = 0; t < I.getCount(); t += 3) {
  const a = id[I.getScalar(t)], b = id[I.getScalar(t + 1)], c = id[I.getScalar(t + 2)]
  adj[a].add(b).add(c); adj[b].add(a).add(c); adj[c].add(a).add(b)
}
// 믿을 수 없는 자리는 지우고 겉면을 따라 이웃에서 메운다: 옛 겉면에서 먼 점 · 제 뼈의 큰 덩어리와 떨어진 섬(엉덩이에 닿은 손 …)
const main = rep.map((_, r) => { let m = 0; for (let j = 1; j < nj; j++) if (W[r * nj + j] > W[r * nj + m]) m = j; return m })
const flood = (ok) => { // ok 끼리 이어진 덩어리들
  const seen = new Uint8Array(rep.length), out = []
  for (let r = 0; r < rep.length; r++) {
    if (seen[r]) continue
    const g = [r]; seen[r] = 1
    for (let q = 0; q < g.length; q++) for (const a of adj[g[q]]) if (!seen[a] && ok(g[q], a)) { seen[a] = 1; g.push(a) }
    out.push(g)
  }
  return out
}
const part = flood((a, b) => main[a] === main[b]), big = new Map()
for (const g of part) big.set(main[g[0]], Math.max(big.get(main[g[0]]) ?? 0, g.length))
for (const g of part) if (g.length < 0.5 * big.get(main[g[0]])) for (const r of g) far[r] = 1
let fixed = 0
for (const g of flood(() => true)) {
  let front = g.filter((r) => !far[r])
  const hole = g.filter((r) => far[r])
  if (!front.length || !hole.length) continue // 따로 떨어진 조각(이빨 · 장식)은 가까운 뼈 그대로
  fixed += hole.length
  const done = new Set(front)
  while (front.length) { // 가까운 이웃 값으로 채운 뒤
    const next = []
    for (const r of front) for (const a of adj[r]) if (!done.has(a)) { done.add(a); W.copyWithin(a * nj, r * nj, (r + 1) * nj); next.push(a) }
    front = next
  }
  for (let it = 0; it < 150; it++) for (const r of hole) for (let j = 0; j < nj; j++) { // 고르게 편다
    let q = 0
    for (const a of adj[r]) q += W[a * nj + j]
    W[r * nj + j] = q / adj[r].size
  }
}
for (let it = 0; it < 6; it++) {
  const X = W.slice()
  adj.forEach((s, r) => {
    if (!s.size) return
    for (let j = 0; j < nj; j++) {
      let q = 0
      for (const a of s) q += W[a * nj + j]
      X[r * nj + j] = 0.5 * W[r * nj + j] + (0.5 * q) / s.size
    }
  })
  W = X
}
const JI = new Uint16Array(cnt * 4), JW = new Float32Array(cnt * 4)
for (let i = 0; i < cnt; i++) {
  const w = W.subarray(id[i] * nj, (id[i] + 1) * nj)
  const top = [...w.keys()].sort((a, b) => w[b] - w[a]).slice(0, 4)
  const s = top.reduce((q, j) => q + w[j], 0)
  top.forEach((j, c) => { JI[i * 4 + c] = w[j] > 0 ? j : 0; JW[i * 4 + c] = w[j] / s })
}

// ---------- 새 파일: 옛 파일에서 겉면을 떼고 새것을 단다
const buf = root.listBuffers()[0]
const acc = (arr, type) => old.createAccessor().setArray(arr).setType(type).setBuffer(buf)
for (const n of root.listNodes()) if (n.getMesh()) n.setMesh(null).setSkin(null)
for (const s of skins) s.dispose()
for (const m of root.listMeshes()) m.dispose()
const inv = new Float32Array(nj * 16)
joints.forEach((j, i) => M4(j).invert().toArray(inv, i * 16))
const skin = old.createSkin('hd').setInverseBindMatrices(acc(inv, 'MAT4'))
for (const j of joints) skin.addJoint(j)
const nmOld = prim.getMaterial()
const tex = (t, name) => t && old.createTexture(name).setImage(t.getImage()).setMimeType(t.getMimeType())
const mat = old.createMaterial('hd').setBaseColorTexture(tex(nmOld.getBaseColorTexture(), 'c')).setNormalTexture(tex(nmOld.getNormalTexture(), 'n')).setMetallicRoughnessTexture(tex(nmOld.getMetallicRoughnessTexture(), 'mr')).setOcclusionTexture(tex(nmOld.getOcclusionTexture(), 'ao'))
const uv = new Float32Array(cnt * 2)
for (let i = 0; i < cnt; i++) uv.set(prim.getAttribute('TEXCOORD_0').getElement(i, []), i * 2)
const np = old.createPrimitive().setMaterial(mat).setIndices(acc(cnt > 65535 ? Uint32Array.from(I.getArray()) : Uint16Array.from(I.getArray()), 'SCALAR'))
  .setAttribute('POSITION', acc(P, 'VEC3')).setAttribute('NORMAL', acc(N, 'VEC3')).setAttribute('TEXCOORD_0', acc(uv, 'VEC2')).setAttribute('JOINTS_0', acc(JI, 'VEC4')).setAttribute('WEIGHTS_0', acc(JW, 'VEC4'))
root.listScenes()[0].addChild(old.createNode('hd').setMesh(old.createMesh('hd').addPrimitive(np)).setSkin(skin))
const T = +(o.tex ?? 1024)
await old.transform(
  F.prune({ keepLeaves: true }), F.resample(),
  F.textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [T, T], slots: /baseColor/, quality: 86 }),
  F.textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [T, T], slots: /normal/, quality: 88 }),
  F.textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [T / 2, T / 2], slots: /metallicRoughness|occlusion/, quality: 80 }),
  F.quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeWeight: 8 }),
)
await io.write(outF, old)
console.log(outF.split('/').pop(), `방향 ${pick.deg} · 어긋남 ${(pick.err * 100).toFixed(1)}% · 메움 ${((fixed / rep.length) * 100).toFixed(1)}% · 배율 ${pick.k.map((x) => x.toFixed(2))} · 점 ${cnt} · 뼈 ${nj} · ${(fs.statSync(outF).size / 1024).toFixed(0)}KB`)
