// 이펙트 그림 묶음 (public/hd/fx — tools/art/fx.py 가 만든다). 한 번만 받아 여러 곳(알갱이 · 입자 · 핏자국)이 같이 쓴다.
import * as THREE from 'three'
import { loadTexture } from './hd/load'

/** atlas.webp 의 칸 (4 × 4): RGB = 밝기 · A = 모양 */
export const FX = { smoke: [0, 1, 2, 3], fire: 4, burst: 5, sparks: 6, star: 7, jet: 8, shock: 9, rune: 10, slash: 11, bolt: 12, splash: 13, splash2: 14, drops: 15 } as const

const cache = new Map<string, THREE.Texture>()

/** atlas · decal 말고는 검은 바탕 빛 그림 한 장씩 (더하기로 그린다) */
export function fxTexture(name: 'atlas' | 'decal' | 'ring' | 'ray' | 'beam' | 'shaft' | 'circle_d' | 'circle_b'): THREE.Texture {
  let t = cache.get(name)
  if (!t) {
    t = loadTexture(`${import.meta.env.BASE_URL}hd/fx/${name}.webp`)
    t.anisotropy = 4
    if (name === 'beam') t.wrapS = THREE.RepeatWrapping
    cache.set(name, t)
  }
  return t
}
