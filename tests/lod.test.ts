import * as THREE from 'three'
import { expect, it } from 'vitest'
import { addLod, setLod } from '../src/render3d/hd/lod'

it('가벼운 판은 같은 정점을 쓰고 · 처음엔 자세한 판만 그린다', async () => {
  const g = new THREE.TorusKnotGeometry(1, 0.3, 120, 16)
  const hi = g.index!.count
  await addLod(g, 600)
  const [a, b, c] = g.userData.lod as [number, number, number]
  expect(a).toBe(hi)
  expect(b).toBeGreaterThan(300)
  expect(b).toBeLessThan(hi / 2)
  // 저사양용 세 번째 판은 더 가볍다
  expect(c).toBeGreaterThan(0)
  expect(c).toBeLessThan(b)
  expect(g.index!.count).toBe(a + b + c)
  expect(Math.max(...g.index!.array)).toBeLessThan(g.attributes.position.count)
  expect(g.drawRange).toEqual({ start: 0, count: hi })
  setLod(g, true)
  expect(g.drawRange).toEqual({ start: a, count: b })
  setLod(g, false)
  expect(g.drawRange).toEqual({ start: 0, count: hi })
})
