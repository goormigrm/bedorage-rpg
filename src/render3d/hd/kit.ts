// HD 소품 모형 (바위 · 나무 · 묘비 …): public/hd/kit/<이름>.glb 를 받아 채운다. 세계는 곧바로 지어야 하므로(buildWorld 는 동기)
// 크기만 맞는 빈 상자 · 1점 그림으로 먼저 만들고, 파일이 오면 **같은 도형 · 재질 객체에** 내용을 부어 넣는다 —
// 인스턴스 묶음 · 구역 나누기 · 셰이더(그림 칸이 처음부터 있다)가 그대로다. 받는 동안은 지역 덮개가 가린다 (World3D.ready).

import * as THREE from 'three'
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { KIT_SIZE } from './kitSizes'
import { retry } from './load'
import { addLod, detail, setLod } from './lod'

export interface KitPart {
  geo: THREE.BufferGeometry
  /** 멀리서 쓰는 가벼운 판 (정점은 geo 와 같은 것) */
  far: THREE.BufferGeometry
  mat: THREE.MeshStandardMaterial
  size: [number, number, number]
  ready: Promise<void>
}

const parts = new Map<string, KitPart>()
/** 스스로 빛나는 것: 색이 짙고 밝은 자리(숯불 · 수정 · 룬 · 용암 금)만 이 세기로 빛난다 */
const GLOW: Record<string, number> = { d_brazier: 2.6, d_candles: 1.2, d_crystal: 1.8, d_shroom: 1.4, d_lava: 3, d_burnt: 2.6, d_obelisk: 2.4, d_demonp: 1.6, d_egg: 0.7, d_hive: 0.5, d_lamp: 1.6, d_portal: 1.8, d_shrine: 1.8, d_house_a: 1.4, d_house_b: 1.4, d_hut: 1.2, d_maw: 2.6 }
function addGlow(mat: THREE.MeshStandardMaterial, k: number): void {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = { value: k }
    sh.fragmentShader = 'uniform float uGlow;\n' + sh.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `{ vec3 gc = texture2D( map, vMapUv ).rgb; float mx = max( gc.r, max( gc.g, gc.b ) ), mn = min( gc.r, min( gc.g, gc.b ) );
      totalEmissiveRadiance += gc * smoothstep( 0.45, 0.85, ( mx - mn ) / max( mx, 0.001 ) ) * smoothstep( 0.18, 0.6, mx ) * uGlow; }`,
    )
  }
  mat.customProgramCacheKey = () => 'kit-glow'
}

let loader: Promise<GLTFLoader> | null = null

const blank = (rgb: string, srgb: boolean): THREE.Texture => {
  const c = document.createElement('canvas')
  c.width = c.height = 1
  const g = c.getContext('2d')!
  g.fillStyle = rgb
  g.fillRect(0, 0, 1, 1)
  const t = new THREE.Texture(c)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.flipY = false
  t.anisotropy = 4
  t.userData.shared = true // 지역을 떠나도 남는다 (renderer3d markGone)
  t.needsUpdate = true
  return t
}

function pour(dst: THREE.Texture, src: THREE.Texture | null): void {
  if (!src) return
  dst.dispose()
  dst.image = src.image
  dst.needsUpdate = true
}

/** 캐릭터 · 무기 · 마을 소품처럼 자세한 판을 바로 쓰는 것도 가벼운 단계에서는 가벼운 판으로 (0.25초마다 — 늦게 받은 것까지). near = 코앞에서 본다(3인칭) */
export function kitLod(near: boolean): void {
  for (const p of parts.values()) setLod(p.geo, detail.lite && !near)
}

/** 이름의 모형 — 지우지 않고 앱이 도는 동안 같이 쓴다 (dispose 하지 말 것) */
export const kitPart = (name: string): KitPart => glbPart(`kit/${name}`, (KIT_SIZE[name] ?? [1, 1, 1]) as [number, number, number])

/** public/hd/<name>.glb (메시 하나짜리). stand = 받는 동안 보일 도형 (기본: 같은 크기 상자) */
export function glbPart(name: string, size: [number, number, number], stand?: THREE.BufferGeometry, tint = '#555'): KitPart {
  const old = parts.get(name)
  if (old) return old
  const geo = stand ?? (new THREE.BoxGeometry(...size).translate(0, size[1] / 2, 0) as THREE.BufferGeometry)
  const orm = blank('#ffff00', false)
  const mat = new THREE.MeshStandardMaterial({ map: blank(tint, true), normalMap: blank('#8080ff', false), roughnessMap: orm, metalnessMap: orm, aoMap: orm, roughness: 1, metalness: 1 })
  const glow = GLOW[name.replace('kit/', '')]
  if (glow) addGlow(mat, glow)
  const far = new THREE.BufferGeometry()
  const share = (): void => {
    for (const k of ['position', 'normal', 'uv']) far.setAttribute(k, geo.getAttribute(k))
    far.setIndex(geo.index)
    far.userData.lod = geo.userData.lod
    if (geo.userData.lod) setLod(far, true)
    else far.setDrawRange(0, Infinity)
    far.computeBoundingSphere()
  }
  share()
  loader ??= import('three/examples/jsm/loaders/GLTFLoader.js').then((m) => new m.GLTFLoader())
  const ready = loader
    .then((l) => retry(() => l.loadAsync(`${import.meta.env.BASE_URL}hd/${name}.glb`)))
    .then(async (g) => {
      let src: THREE.Mesh | undefined
      g.scene.updateMatrixWorld(true)
      g.scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) src ??= o as THREE.Mesh
      })
      if (!src) return
      const from = src.geometry
      // 양자화한 정점 — 노드 배율까지 넣어 풀어 둔다 (인스턴스 행렬은 칸 단위 그대로)
      const pos = from.getAttribute('position')
      const nrm = from.getAttribute('normal')
      const p = new Float32Array(pos.count * 3)
      const n = new Float32Array(pos.count * 3)
      const v = new THREE.Vector3()
      const nm = new THREE.Matrix3().getNormalMatrix(src.matrixWorld)
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(src.matrixWorld).toArray(p, i * 3)
        v.fromBufferAttribute(nrm, i).applyMatrix3(nm).normalize().toArray(n, i * 3)
      }
      geo.dispose()
      geo.clearGroups()
      geo.setAttribute('position', new THREE.BufferAttribute(p, 3))
      geo.setAttribute('normal', new THREE.BufferAttribute(n, 3))
      geo.setAttribute('uv', from.getAttribute('uv'))
      geo.setIndex(from.index)
      await addLod(geo, 900)
      geo.computeBoundingSphere()
      far.dispose()
      share()
      const m = src.material as THREE.MeshStandardMaterial
      pour(mat.map!, m.map)
      pour(mat.normalMap!, m.normalMap)
      pour(orm, m.roughnessMap ?? m.aoMap)
    })
    .catch((e) => console.warn('모형을 받지 못했다', name, e))
  const part: KitPart = { geo, far, mat, size, ready }
  parts.set(name, part)
  return part
}
