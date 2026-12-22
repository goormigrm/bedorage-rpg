// 멀리서 쓰는 가벼운 판 (2026-12-23): 모형 하나가 3,500 ~ 9,000면이라 맵 하나에 삼각형 300만이 넘었다 — 화질을 낮춰도 줄지 않는 몫이라 약한 PC 가 못 버틴다.
// 정점은 그대로 두고 색인만 하나 더 만들어 같은 색인 버퍼 뒤에 붙인다. 고르기는 drawRange 로.
import * as THREE from 'three'

/** 화질이 내려가면(그림자 · 후처리를 끄는 단계) 가벼운 판을 훨씬 가까이부터 쓰고 풀을 솎는다 — session 의 자동 화질이 renderer.setQuality 로 */
export const detail = { rich: true }

/** geo.index 뒤에 tris 면짜리 판을 붙인다. geo.userData.lod = [가까운 판 길이, 가벼운 판 길이] */
export async function addLod(geo: THREE.BufferGeometry, tris: number, error = 0.06): Promise<void> {
  const src = geo.index
  if (!src) return
  const hi = Uint32Array.from(src.array)
  geo.setDrawRange(0, hi.length)
  if (hi.length < tris * 3 * 1.4) return
  try {
    const { MeshoptSimplifier: S } = await import('meshoptimizer/simplifier')
    await S.ready
    const [lo] = S.simplify(hi, geo.attributes.position.array as Float32Array, 3, tris * 3, error, ['Prune'])
    const all = new (src.array.constructor as Uint16ArrayConstructor)(hi.length + lo.length)
    all.set(hi)
    all.set(lo, hi.length)
    geo.setIndex(new THREE.BufferAttribute(all, 1))
    geo.userData.lod = [hi.length, lo.length]
  } catch (e) {
    console.warn('가벼운 판을 못 만들었다', e) // 늘 자세한 판으로
  }
}

/** 가벼운 판(far)으로 그릴까 */
export function setLod(geo: THREE.BufferGeometry, far: boolean): void {
  const l = geo.userData.lod as [number, number] | undefined
  if (l) geo.setDrawRange(far ? l[0] : 0, far ? l[1] : l[0])
}
