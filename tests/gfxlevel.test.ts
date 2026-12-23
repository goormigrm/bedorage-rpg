import { describe, expect, it } from 'vitest'
import { GFX_STEPS, gfxLost, newGfx, startLevel, tuneGfx } from '../src/game/gfxlevel'

const HD = 1920 * 1080
/** ms 간격으로 sec 초를 흘린다. 돌려주는 것 = 끝난 시각 */
const run = (g: ReturnType<typeof newGfx>, ms: number | ((lv: number) => number), sec: number, t = 0): number => {
  for (const end = t + sec * 1000; t < end; ) {
    const d = typeof ms === 'number' ? ms : ms(g.level)
    t += d
    tuneGfx(g, d, t)
  }
  return t
}
/** 첫 단계에 full ms 걸리는 GPU 가 60Hz 화면에 그리는 간격 */
const gpu = (full: number) => (lv: number) => Math.max(1, Math.ceil((full * GFX_STEPS[lv].cost) / 16.7)) * 16.7

describe('자동 화질', () => {
  it('그래픽 장치를 잃었다 되찾으면 가벼운 단계로 내리고 10분은 올리지 않는다', () => {
    const g = newGfx()
    gfxLost(g, 0)
    expect(GFX_STEPS[g.level].lite).toBe(true)
    const was = g.level
    const t = run(g, 16.7, 590)
    expect(g.level).toBe(was)
    run(g, 16.7, 60, t)
    expect(g.level).toBeLessThan(was)
  })
  it('아주 느린 PC(6fps)도 몇 초 안에 내려간다', () => {
    const g = newGfx()
    run(g, 170, 3)
    expect(g.level).toBeGreaterThan(3)
  })
  it('내장 그래픽: 60fps 가 나오는 단계에 머물고, 오르내리기를 되풀이하지 않는다', () => {
    const g = newGfx()
    let t = run(g, gpu(100), 30)
    expect(gpu(100)(g.level)).toBeLessThan(18)
    let moves = 0
    for (let i = 0, was = g.level; i < 600; i++) {
      t = run(g, gpu(100), 1, t)
      if (g.level !== was) moves++
      was = g.level
    }
    expect(moves).toBeLessThan(12)
  })
  it('빠른 PC 는 멈칫 몇 번에 바닥으로 떨어지지 않고, 곧 되오른다', () => {
    const g = newGfx()
    let t = 0
    for (let i = 0; i < 6; i++) {
      tuneGfx(g, 240, (t += 240))
      t = run(g, 16.7, 0.1, t)
    }
    expect(g.level).toBeLessThan(3)
    run(g, 16.7, 20, t)
    expect(g.level).toBe(0)
  })
  it('시작 단계: 빠른 카드는 첫 단계 · 내장 그래픽은 가벼운 단계 · 지난 판은 두 단계까지만 믿는다', () => {
    expect(startLevel(0.4, HD, -1)).toBe(0)
    expect(startLevel(0, HD, -1)).toBe(0)
    expect(GFX_STEPS[startLevel(2, HD, -1)].lite).toBe(true)
    expect(startLevel(20, HD, -1)).toBe(GFX_STEPS.length - 1)
    expect(startLevel(0.1, HD, 7)).toBe(2)
    expect(startLevel(2, HD, 0)).toBe(startLevel(2, HD, -1) - 2)
  })
})
