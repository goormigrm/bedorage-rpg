// 캐릭터 몸(계란) 모형 · 표정 그림: public/hd/char/<이름>.glb · <이름>_<표정>.webp — tools/art/charmesh.py · face.py 가 만든다.
// 표정은 같은 UV 의 색 그림만 바꿔 끼운다. 아직 못 받은 표정이면 평소 얼굴.

import * as THREE from 'three'
import { CHAR_SIZE } from './charSizes'
import { KitPart, glbPart } from './kit'
import { loadTexture } from './load'

export type Face = 'normal' | 'blink' | 'fire' | 'hurt' | 'down' | 'joy'
export const FACES = ['blink', 'fire', 'hurt', 'down', 'joy'] as const

export const charPart = (id: string, skin: number): KitPart => {
  const [w, h, d] = CHAR_SIZE[id].s
  // 받는 동안: 살색 계란
  const egg = new THREE.SphereGeometry(0.5, 24, 18).scale(w, h, d).translate(0, h / 2, 0)
  return glbPart(`char/${id}`, CHAR_SIZE[id].s, egg, '#' + skin.toString(16).padStart(6, '0'))
}

const faces = new Map<string, THREE.Texture | null>()
/** 표정 그림을 그래픽카드에서 내린다 (장면에 붙어 있지 않은 표정까지) — 다시 쓰면 도로 올라간다 */
export function freeFaces(): void {
  for (const t of faces.values()) t?.dispose()
}
export function charFace(id: string, face: Face): THREE.Texture | null {
  if (face === 'normal') return null
  const key = `${id}_${face}`
  const old = faces.get(key)
  if (old !== undefined) return old
  faces.set(key, null)
  const t = loadTexture(`${import.meta.env.BASE_URL}hd/char/${key}.webp`, () => {
    if (!t.image) return
    t.colorSpace = THREE.SRGBColorSpace
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.flipY = false
    t.anisotropy = 4
    faces.set(key, t)
  })
  return null
}
