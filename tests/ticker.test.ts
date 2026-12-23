// 판을 굴리는 타이머 (game/ticker.ts): 워커가 안 뜨거나 도중에 말이 없어도 판이 멈추지 않는다 (2026-12-23 방송 다운 점검)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Ticker } from '../src/game/ticker'

let alive = true
class FakeWorker {
  onmessage: (() => void) | null = null
  private id: ReturnType<typeof setInterval> | undefined
  postMessage(m: number | 'stop') {
    clearInterval(this.id)
    if (m !== 'stop') this.id = setInterval(() => alive && this.onmessage?.(), m)
  }
  terminate() {
    clearInterval(this.id)
  }
}
const calls = (ms: number, n: { v: number }) => {
  const a = n.v
  vi.advanceTimersByTime(ms)
  return n.v - a
}

describe('판 타이머', () => {
  beforeEach(() => {
    alive = true
    vi.useFakeTimers()
    vi.stubGlobal('Worker', FakeWorker)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('워커가 살아 있으면 워커만 부르고, 말이 끊기면 이어받고, 돌아오면 물러난다', () => {
    const n = { v: 0 }
    const t = new Ticker(() => n.v++)
    t.start()
    expect(calls(1600, n)).toBe(100)
    alive = false
    expect(calls(1600, n)).toBeGreaterThan(85)
    alive = true
    calls(100, n)
    expect(calls(1600, n)).toBe(100)
    t.stop()
    expect(calls(1600, n)).toBe(0)
  })

  it('워커를 못 만들어도 돈다', () => {
    vi.stubGlobal('Worker', class { constructor() { throw new Error('막힘') } })
    const n = { v: 0 }
    const t = new Ticker(() => n.v++)
    t.start()
    expect(calls(1600, n)).toBeGreaterThan(95)
    t.stop()
  })
})
