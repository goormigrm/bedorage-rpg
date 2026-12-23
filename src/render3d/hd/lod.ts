// 멀리서 쓰는 가벼운 판 (2026-12-23): 모형 하나가 3,500 ~ 9,000면이라 맵 하나에 삼각형 300만이 넘었다 — 화질을 낮춰도 줄지 않는 몫이라 약한 PC 가 못 버틴다.
// 정점은 그대로 두고 색인만 하나 더 만들어 같은 색인 버퍼 뒤에 붙인다. 고르기는 drawRange 로.
import * as THREE from 'three'

/**
 * 화질이 내려가면(그림자 · 후처리를 끄는 단계) 가벼운 판을 훨씬 가까이부터 쓰고 풀을 솎는다 — session 의 자동 화질이 renderer.setQuality 로.
 * lite = 내장 그래픽용 바닥 단계: 가장 가벼운 판 · 빛 LITE_LIGHTS 개 · 싼 셰이더
 */
export const detail = { rich: true, lite: false }

/**
 * 가벼운 단계의 점광원 수. 셰이더는 이 수로 가벼운 단계인지 안다(빛 수는 켜진 단계마다 늘 고정이고 다른 단계는 4 · 8 · 16) —
 * 화질을 판 도중에 바꿀 때 새 빛 수의 셰이더를 먼저 나눠 컴파일하는 길(renderer sliceStep)을 그대로 탄다.
 */
export const LITE_LIGHTS = 3
export const IF_LITE = `#if NUM_POINT_LIGHTS == ${LITE_LIGHTS}`

// 싼 셰이더: 요철 · 거칠기 · 쇠 · 구석 그늘 그림을 읽지 않고, 반사광 없이 퍼지는 빛과 주변광만 셈한다. 다른 단계의 셰이더는 그대로다
{
  const C = THREE.ShaderChunk as Record<string, string>
  const skip = (name: string, lite = ''): void => void (C[name] = `${IF_LITE}\n${lite}\n#else\n${C[name]}\n#endif\n`)
  skip('normal_fragment_maps')
  skip('aomap_fragment')
  skip('roughnessmap_fragment', 'float roughnessFactor = roughness;')
  skip('metalnessmap_fragment', 'float metalnessFactor = 0.0;')
  const cut = (name: string, code: string): void => {
    if (!C[name].includes(code)) console.warn('가벼운 셰이더: three 가 바뀌었다', name)
    C[name] = C[name].replace(code, `\n${IF_LITE}\n#else\n${code}\n#endif\n`)
  }
  cut('lights_physical_pars_fragment', 'reflectedLight.directSpecular += irradiance * BRDF_GGX_Multiscatter( directLight.direction, geometryViewDir, geometryNormal, material );')
  cut('lights_fragment_maps', 'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );')
}

/** geo.index 뒤에 tris 면짜리 판과 그 1/3 판을 붙인다. geo.userData.lod = [가까운 판 길이, 가벼운 판 길이, 가장 가벼운 판 길이] */
export async function addLod(geo: THREE.BufferGeometry, tris: number, error = 0.06): Promise<void> {
  const src = geo.index
  if (!src) return
  const hi = Uint32Array.from(src.array)
  geo.setDrawRange(0, hi.length)
  if (hi.length < tris * 3 * 1.4) return
  try {
    const { MeshoptSimplifier: S } = await import('meshoptimizer/simplifier')
    await S.ready
    const pos = geo.attributes.position.array as Float32Array
    const [lo] = S.simplify(hi, pos, 3, tris * 3, error, ['Prune'])
    const uv = geo.attributes.uv
    const flat = new Float32Array(pos.length / 1.5)
    if (uv) for (let i = 0; i < uv.count; i++) flat.set([uv.getX(i), uv.getY(i)], i * 2)
    // 그림 조각의 경계를 넘어 합친다(Permissive) — 안 그러면 조각이 많은 모형은 3,500면에서 더 줄지 않는다. 그림이 덜 밀리게 uv 를 같이 본다
    const [min] = S.simplifyWithAttributes(lo, pos, 3, flat, 2, [1, 1], null, tris, 0.25, ['Prune', 'Permissive'])
    const all = new (src.array.constructor as Uint16ArrayConstructor)(hi.length + lo.length + min.length)
    all.set(hi)
    all.set(lo, hi.length)
    all.set(min, hi.length + lo.length)
    geo.setIndex(new THREE.BufferAttribute(all, 1))
    geo.userData.lod = [hi.length, lo.length, min.length]
  } catch (e) {
    console.warn('가벼운 판을 못 만들었다', e) // 늘 자세한 판으로
  }
}

/** 가벼운 판(far)으로 그릴까 — 가벼운 단계(detail.lite)면 가장 가벼운 판 */
export function setLod(geo: THREE.BufferGeometry, far: boolean): void {
  const l = geo.userData.lod as [number, number, number] | undefined
  if (!l) return
  if (!far) geo.setDrawRange(0, l[0])
  else if (detail.lite) geo.setDrawRange(l[0] + l[1], l[2])
  else geo.setDrawRange(l[0], l[1])
}
