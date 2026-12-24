// 그림 · 모형 받기: 망이 잠깐 끊겨도 그 판 내내 회색 상자 · 검은 땅으로 남지 않게 다시 받는다.
import * as THREE from 'three'

/** 실패하면 잠깐 쉬고 다시 (처음 + 세 번) */
export async function retry<T>(get: () => Promise<T>, waits = [600, 2000, 6000]): Promise<T> {
  for (const w of waits) {
    try {
      return await get()
    } catch {
      await new Promise((r) => setTimeout(r, w))
    }
  }
  return get()
}

/**
 * TextureLoader.load 와 같되 다시 받고, 그림 풀기(디코딩)를 본 화면 밖에서 한다 — <img> 로 받으면 처음 올리는 프레임에서 풀어 한 장에 10ms 안팎씩 멈췄다
 * (2026-12-24 계측). done 은 받았든 끝내 못 받았든 한 번. flip = 위아래를 뒤집어 둔다 — ImageBitmap 은 올릴 때 못 뒤집는다(Texture.flipY 무시)
 */
export function loadTexture(url: string, done?: () => void, flip = true): THREE.Texture {
  const t = new THREE.Texture()
  t.flipY = false
  retry(async () => {
    const r = await fetch(url)
    if (!r.ok) throw new Error(`${r.status} ${url}`)
    return createImageBitmap(await r.blob(), { imageOrientation: flip ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  })
    .then((img) => {
      t.image = img
      t.needsUpdate = true
    })
    .catch(() => console.warn('그림을 받지 못했다', url))
    .finally(done)
  return t
}

/** 빛무리 텍스처: 가운데가 밝고 가장자리로 사라지는 원 (명중·벽 섬광) */
export function makeGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 64
  const g = c.getContext('2d')!
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  r.addColorStop(0, 'rgba(255,255,255,1)')
  r.addColorStop(0.35, 'rgba(255,255,255,0.55)')
  r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r
  g.fillRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c)
  t.minFilter = THREE.LinearFilter
  t.magFilter = THREE.LinearFilter
  return t
}

/** 타일 좌표 해시 (0..1) — 같은 맵이면 같은 모습 */
export function hash(tx: number, ty: number, salt = 0): number {
  let h = (Math.imul(tx, 73856093) ^ Math.imul(ty, 19349663) ^ Math.imul(salt + 1, 83492791)) >>> 0
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}
