import * as THREE from 'three'

/**
 * 장면이 그린 도형 · 재질 · 그림을 모두 놓아준다 — 함께 쓰는 것까지. 모형 · 캐릭터 그림은 앱이 도는 내내 남는데 three 는 거기에 'dispose' 듣기를 걸어 두어,
 * 렌더러를 버려도 그 그래픽 메모리(대기실 한 벌 390MB)와 렌더러가 통째로 붙들려 로비를 오갈 때마다 쌓였다 (2026-12-23). 다시 쓰면 새 렌더러가 도로 올린다
 */
export function freeScene(root: THREE.Object3D, keep?: Set<{ dispose(): void }>): void {
  for (const d of sceneParts(root)) if (!keep?.has(d)) d.dispose()
}

export function sceneParts(root: THREE.Object3D): Set<{ dispose(): void }> {
  const seen = new Set<{ dispose(): void }>()
  const take = (v: unknown): void => {
    if ((v as THREE.Texture | undefined)?.isTexture) seen.add(v as THREE.Texture)
  }
  root.traverse((o) => {
    const m = o as THREE.InstancedMesh
    if (m.geometry) seen.add(m.geometry)
    if (m.isInstancedMesh) seen.add(m)
    for (const mat of m.material ? [m.material].flat() : []) {
      seen.add(mat)
      Object.values(mat).forEach(take)
      for (const u of Object.values((mat as THREE.ShaderMaterial).uniforms ?? {})) take(u.value)
    }
  })
  const s = root as THREE.Scene
  take(s.environment)
  take(s.background)
  return seen
}
