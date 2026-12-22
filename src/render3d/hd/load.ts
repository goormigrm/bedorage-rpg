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

/** TextureLoader.load 와 같되 다시 받는다. done 은 받았든 끝내 못 받았든 한 번 */
export function loadTexture(url: string, done?: () => void): THREE.Texture {
  const t = new THREE.Texture()
  retry(() => new THREE.ImageLoader().loadAsync(url))
    .then((img) => {
      t.image = img
      t.needsUpdate = true
    })
    .catch(() => console.warn('그림을 받지 못했다', url))
    .finally(done)
  return t
}
