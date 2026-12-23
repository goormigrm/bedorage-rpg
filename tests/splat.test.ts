import { describe, expect, it } from 'vitest'
import { buildAreaMap } from '../src/core/world'
import { makeSplat, prepSplat } from '../src/render3d/hd/splat'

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
})
