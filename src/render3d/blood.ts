// 바닥 자국 (2026-09-24 사용자: "몬스터 시체의 핏자국을 동그라미가 아니라 몇 가지 핏자국 모양으로 미리 만들어 놓고 — 동그라미는 너무 어색해").
// 그려 둔 그림 한 장(public/hd/fx/decal.webp 4×3 칸 — tools/art/fx.py)에서 인스턴스마다 칸 번호(aTile)로 골라 바닥에 붙인다 — 그리기 호출 하나.
//   0~2 쓰러진 자리: 웅덩이 · 3~5 튄 자국(+x 쪽으로 뻗는다 — 맞은 방향 뒤로 눕힌다) · 6~7 작은 방울(명중) · 8 폭발 그을음 · 9 금
// RGB = 두께(가장자리가 볼록한 액체 — 등불 · 총구 빛에 번들거린다) · A = 모양. 색은 인스턴스 색이 곱해진다.

import { isBright } from '../game/skin'
import * as THREE from 'three'
import { fxTexture } from './fxAtlas'

const COLS = 4
const ROWS = 3
/** 한 판에 남는 수 (오래된 것부터 덮어쓴다) */
export const BLOOD_MAX = 160
/** 남는 시간(초) — 끝 3초 동안 줄어들며 사라진다 */
export const BLOOD_LIFE = 30
/** ☀ 물감: 원색이라 떨어진 아이템 · 회복 구슬과 섞여 싸움 뒤 바닥이 어지러웠다 → 옅게 · 빨리 스러지게 (2026-12-22 검토 D6) */
const PAINT_LIFE = 9
const PAINT_ALPHA = 0.5

export const SPLAT_POOL = [0, 1, 2]
export const SPLAT_SPRAY = [3, 4, 5]
export const SPLAT_DROPS = [6, 7]
export const SCORCH = [8]
export const CRACK = [9]

interface Splat {
  x: number
  z: number
  /** 한 변 (월드) */
  s: number
  r: number
  life: number
  age: number
}

/** 바닥 핏자국 묶음 (renderer3d 가 들고 있다) */
/** 밝은 분위기의 물감 색 */
const PAINT = [0xff6fa8, 0x4fd6b0, 0xffc845, 0x6aa8ff, 0xb98cff]

export class BloodDecals {
  readonly mesh: THREE.InstancedMesh
  private data: (Splat | undefined)[] = []
  private next = 0
  private tile: THREE.InstancedBufferAttribute
  private o = new THREE.Object3D()
  private col = new THREE.Color()

  constructor() {
    const geo = new THREE.PlaneGeometry(1, 1)
    geo.rotateX(-Math.PI / 2)
    this.tile = new THREE.InstancedBufferAttribute(new Float32Array(BLOOD_MAX), 1)
    geo.setAttribute('aTile', this.tile)
    const tex = fxTexture('decal')
    const mat = new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 3, roughness: 0.2, metalness: 0, transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
    // 인스턴스마다 칸을 고른다 · 얇은 가장자리는 묽게(밝게) · 그을음과 금은 번들거리지 않게
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aTile;\nvarying float vTile;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>\n  vTile = aTile;\n  vMapUv = vBumpMapUv = (vMapUv + vec2(mod(aTile, ${COLS}.0), ${ROWS - 1}.0 - floor(aTile / ${COLS}.0))) / vec2(${COLS}.0, ${ROWS}.0);`)
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vTile;')
        .replace('#include <map_fragment>', '  vec4 ink = texture2D(map, vMapUv);\n  diffuseColor.a *= ink.a;\n  diffuseColor.rgb *= mix(1.8, 1.0, ink.r);')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vTile > 7.5 ? 1.0 : roughness;')
    }
    this.mesh = new THREE.InstancedMesh(geo, mat, BLOOD_MAX)
    // 인스턴스 색을 처음부터 둔다 — 셰이더 갈래(instancingColor)가 첫 자국 때 바뀌면 덮개 동안 데운 것을 못 쓴다
    this.mesh.setColorAt(0, this.col)
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1
  }

  /**
   * 핏자국 하나. size = 대략의 크기(월드 — 예전 원의 반지름 감), kinds = 고를 모양들, ang = 튄 방향(라디안, x→z 평면 — 없으면 아무렇게나).
   */
  add(x: number, z: number, size: number, kinds: number[], ang?: number): void {
    const i = this.next
    this.next = (this.next + 1) % BLOOD_MAX
    const r = ang === undefined ? Math.random() * Math.PI * 2 : -ang + (Math.random() - 0.5) * 0.5
    this.data[i] = { x, z, s: size * (kinds[0] >= 8 ? 2 : 2.2) * (0.85 + Math.random() * 0.35), r, life: isBright() ? PAINT_LIFE : BLOOD_LIFE, age: 0 }
    this.tile.setX(i, kinds[Math.floor(Math.random() * kinds.length)])
    this.tile.needsUpdate = true
    if (kinds[0] >= 8) {
      this.mesh.setColorAt(i, this.col.setHex(isBright() ? 0x6a4a52 : 0x060505))
    } else if (isBright()) {
      // 밝은 분위기: 물감 얼룩 (분홍 · 민트 · 노랑 · 하늘 — 2026-10-06 사용자 "피 대신 물감 · 색종이")
      this.mesh.setColorAt(i, this.col.setHex(PAINT[Math.floor(Math.random() * PAINT.length)]))
    } else {
      const shade = 0.075 + Math.random() * 0.055
      this.mesh.setColorAt(i, this.col.setRGB(shade, shade * 0.035, shade * 0.03))
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
    this.mesh.count = Math.max(this.mesh.count, i + 1)
  }

  update(dt: number): void {
    const o = this.o
    ;(this.mesh.material as THREE.MeshStandardMaterial).opacity = isBright() ? PAINT_ALPHA : 0.92
    for (let i = 0; i < this.mesh.count; i++) {
      const d = this.data[i]
      if (!d) continue
      d.life -= dt
      d.age += dt
      // 번지며 생긴다(0.25초) · 끝 3초 동안 줄어들며 사라진다
      const grow = Math.min(1, 0.55 + d.age * 1.8)
      const k = d.life <= 0 ? 0 : Math.min(1, d.life / 3) * grow
      o.position.set(d.x, 0.02, d.z)
      o.rotation.set(0, d.r, 0)
      o.scale.set(d.s * k, 1, d.s * k)
      o.updateMatrix()
      this.mesh.setMatrixAt(i, o.matrix)
    }
    this.mesh.instanceMatrix.needsUpdate = true
  }

  clear(): void {
    this.data = []
    this.next = 0
    this.mesh.count = 0
  }
}
