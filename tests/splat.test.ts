import { describe, expect, it } from 'vitest'
import { buildAreaMap } from '../src/core/world'
import { field, makeSplat, prepSplat } from '../src/render3d/hd/splat'

describe('바닥 섞기 지도 나눠 만들기', () => {
  const map = buildAreaMap(7, 1)
  const opt = { grass: 1, wet: 0.5, road: 1 }
  const prep = (): number => {
    let n = 0
    for (const _ of prepSplat(map, opt, false)) n++
    return n
  }

  it('여러 걸음으로 나눠 만들어도 한 번에 만든 것과 같고 · 한 번만 꺼내 쓴다', () => {
    const once = makeSplat(map, opt, false)
    expect(prep()).toBeGreaterThan(50)
    const pre = makeSplat(map, opt, false)
    // 값 하나하나를 toEqual 로 견주면 2초 넘게 걸려, PC 가 바쁠 때 시간 초과로 떨어졌다
    const same = (a: ArrayBufferView, b: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength))
    expect(same(pre.mix.image.data as Uint8Array, once.mix.image.data as Uint8Array)).toBe(true)
    expect(same(pre.mask.image.data as Uint8Array, once.mask.image.data as Uint8Array)).toBe(true)
    expect(makeSplat(map, opt, false)).not.toBe(pre)
  })

  it('그 사이 분위기가 바뀌었으면(다른 비율) 미리 만든 것을 쓰지 않는다', () => {
    prep()
    const bare = makeSplat(map, { ...opt, grass: 0 }, false)
    expect(Math.max(...Array.from({ length: 200 }, (_, i) => bare.grass(i % map.w, i % map.h)))).toBe(0)
  })

  it('한 줄씩 셈한 잡음이 점마다 셈한 것과 끝자리까지 같다 (땅 무늬가 그대로)', () => {
    const h2 = (x: number, y: number, s: number): number => {
      const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453
      return v - Math.floor(v)
    }
    const sm = (t: number): number => t * t * (3 - 2 * t)
    const noise = (x: number, y: number, s: number): number => {
      const [ix, iy] = [Math.floor(x), Math.floor(y)]
      const [fx, fy] = [sm(x - ix), sm(y - iy)]
      return (h2(ix, iy, s) * (1 - fx) + h2(ix + 1, iy, s) * fx) * (1 - fy) + (h2(ix, iy + 1, s) * (1 - fx) + h2(ix + 1, iy + 1, s) * fx) * fy
    }
    for (const [k, seed, ox] of [[0.6, 17, 0], [0.33, 23, 40]]) {
      const row = field(300, k, seed, ox)
      // 차례로 · 건너뛰며 · 되돌아가며 (앞 줄의 격자를 이어 쓴다)
      for (const y of [0, 1, 2, 3, 40, 41, 299, 7]) {
        const got = row(y)
        for (let x = 0; x < 300; x++) {
          const [u, v] = [(x / 4) * k + ox, (y / 4) * k]
          const want = noise(u, v, seed) * 0.5 + noise(u * 2.1, v * 2.1, seed + 1) * 0.3 + noise(u * 4.3, v * 4.3, seed + 2) * 0.2
          if (got[x] !== want) expect(`${x},${y}: ${got[x]}`).toBe(want)
        }
      }
    }
  })
})
