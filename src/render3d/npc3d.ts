// 마을 사람: 계란 몸 모형(hd/char/npc_*) 하나에 발 · 곁의 물건(화로 · 도가니 · 지팡이 · 깃발) · 보관함은 궤짝 · 시련의 문은 돌문 + 소용돌이.
// 그림만 — 자리 · 말 걸기는 그대로(core/world townNpcs). 가만히 서서 숨 쉬듯 통통 (renderer3d updateMarkers 가 userData.npc 로 움직인다).

import * as THREE from 'three'
import type { NpcId } from '../core/world'
import { charPart } from './hd/charBody'
import { CHAR_SIZE } from './hd/charSizes'
import { kitMesh, runeRing, vortex } from './hd/props'
import { bodyMat } from './toon'

const lam = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) => bodyMat({ color, ...extra })

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const o = new THREE.Mesh(geo, m)
  o.position.set(x, y, z)
  o.castShadow = true
  return o
}

/** 모형 하나가 몸 · 머리 · 옷이다 — 발 · 곁의 물건만 붙인다 */
function hdNpc(f: THREE.Group, id: NpcId, key: string, bright: boolean): void {
  const [w] = CHAR_SIZE[key].s
  const part = charPart(key, 0xf2dcc0)
  // 밤 마을: 흰 수염 · 얼굴이 등불을 곧장 받아 하얗게 타 번졌다
  part.mat.color.setScalar(bright ? 1 : 0.55)
  const egg = mesh(part.geo, part.mat, 0, 0.09, 0)
  egg.receiveShadow = true
  f.add(egg)
  const shoe = lam(0x2e241e)
  for (const s of [-1, 1]) {
    const foot = mesh(new THREE.SphereGeometry(0.11, 18, 12), shoe, s * w * 0.2, 0.065, 0.07)
    foot.scale.set(1, 0.62, 1.4)
    f.add(foot)
  }
  const put = (name: string, x: number, z: number, r = 0): void => {
    const k = kitMesh(name)
    k.position.set(x, 0, z)
    k.rotation.y = r
    f.add(k)
  }
  if (id === 'smith') put('d_forge', w * 0.5 + 0.55, 0.15, 0.4)
  else if (id === 'forger') put('d_crucible', w * 0.5 + 0.55, 0.1)
  else if (key === 'npc_elder') {
    const x = w * 0.5 + 0.06
    f.add(mesh(new THREE.CylinderGeometry(0.026, 0.034, 1.35, 10), lam(0x6a4a2a), x, 0.675, 0.16), mesh(new THREE.TorusGeometry(0.085, 0.024, 8, 18, 4.6), lam(0x7a5632), x, 1.42, 0.16))
  } else if (key === 'npc_momo') {
    const x = w * 0.5 + 0.03
    const flag = mesh(new THREE.PlaneGeometry(0.36, 0.24), lam(0xffd36e, { side: THREE.DoubleSide }), x + 0.19, 1.18, 0.14)
    f.add(mesh(new THREE.CylinderGeometry(0.016, 0.016, 1, 8), lam(0xffffff), x, 0.82, 0.14), flag)
  }
}

/** 마을 사람 하나 (bright = 철면수심전용) */
export function buildNpc(id: NpcId, bright: boolean): THREE.Group {
  const f = new THREE.Group()
  const sk = bright ? 'b_' : 'd_'
  if (id === 'trial') {
    // 빛(PointLight)은 두지 않는다 — 마을 빛 수가 바뀌면 셰이더를 다시 짠다
    const sw = vortex(bright ? 0xff5ab8 : 0x8a3cff, bright ? 0xfff0fa : 0xe8d0ff, bright)
    sw.scale.set(0.62, 0.98, 1)
    sw.position.y = 1.05
    f.add(kitMesh(`${sk}trial`), sw, runeRing(bright ? 0xff5ab8 : 0x9a5aff, 0xffffff, bright, 1.5))
  } else if (id === 'stash') f.add(kitMesh(`${sk}stash`))
  else hdNpc(f, id, id === 'elder' && bright ? 'npc_momo' : `npc_${id}`, bright)
  return f
}
