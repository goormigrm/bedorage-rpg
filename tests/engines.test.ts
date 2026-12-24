// 브라우저 엔진이 달라도 같은 판 (2026-12-24): 락스텝이라 크롬 · 파이어폭스 · 사파리의 판 계산이 끝자리까지 같아야 한다.
// 삼각함수 · 거듭제곱 · hypot 은 표준이 "근삿값" 만 요구해 엔진마다 끝자리가 다르다 — core 에서는 허락한 곳 말고는 못 쓴다.
// 실제 브라우저끼리 견주는 것은 tools/engines.mjs (크롬 · 파이어폭스 · 웹킷)
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { xpNeed } from '../src/core/items'
import { RIFT_MAX, riftScale } from '../src/core/world'

/** 어느 엔진에서나 값이 하나로 정해진 것 (sqrt 는 IEEE 가 정확히 반올림하라고 정했다) */
const EXACT = new Set(['PI', 'abs', 'ceil', 'floor', 'imul', 'max', 'min', 'round', 'sign', 'sqrt', 'trunc'])
/** 엔진마다 다르지만 괜찮은 곳 — 파일: 이름 → 몇 번. 늘리기 전에 tools/engines.mjs 로 견준다 */
const ALLOWED: Record<string, Record<string, number>> = {
  // 1/65536 로 반올림한 표를 만들 때만
  'fixedmath.ts': { sin: 1, cos: 1 },
  // 다음 레벨 경험치 — 정수로 반올림한다 (아래에서 .5 와의 거리를 본다)
  'items.ts': { pow: 1 },
  // aheadAngle: 3인칭으로 들어섰을 때 카메라가 볼 쪽 (화면만)
  'world.ts': { atan2: 1 },
}

describe('엔진이 달라도 같은 판', () => {
  it('core 는 엔진마다 끝자리가 다른 함수 · 시계 · 진짜 무작위를 쓰지 않는다', () => {
    const bad: string[] = []
    for (const f of readdirSync('src/core')) {
      const code = readFileSync(`src/core/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')
      const got: Record<string, number> = {}
      for (const [, name] of code.matchAll(/\bMath\.(\w+)/g)) if (!EXACT.has(name)) got[name] = (got[name] ?? 0) + 1
      if (JSON.stringify(got) !== JSON.stringify(ALLOWED[f] ?? {})) bad.push(`${f} ${JSON.stringify(got)}`)
      // a ** b 도 Math.pow 다 — 제곱만은 어느 엔진이나 a × a 로 셈한다 / 이름만 떼어 쓰면 위에서 못 본다
      for (const m of code.matchAll(/\*\*(?!\s*2\b(?!\.)).{0,12}|\}\s*=\s*Math\b|=\s*Math\s*$|\b(Date|performance|crypto|Intl|localeCompare)\b/gm)) bad.push(`${f} ${m[0]}`)
    }
    expect(bad).toEqual([])
  })

  it('시련 배율 표: 단계마다 1.14배 · 1.06배 (표에 틀린 줄이 없다)', () => {
    const at = Array.from({ length: RIFT_MAX }, (_, i) => riftScale(i + 1))
    expect(at[0]).toMatchObject({ hp: 1, pow: 1 })
    for (let i = 1; i < RIFT_MAX; i++) {
      expect(at[i].hp / at[i - 1].hp).toBeCloseTo(1.14, 12)
      expect(at[i].pow / at[i - 1].pow).toBeCloseTo(1.06, 12)
    }
  })

  it('레벨 경험치: 반올림 경계에서 멀어 끝자리가 달라도 같은 정수', () => {
    for (let l = 1; l < 30; l++) {
      const raw = 560 * Math.pow(l, 1.1) * (l >= 24 ? 1 + 0.35 * (l - 23) : 1)
      expect(xpNeed(l)).toBe(Math.round(raw))
      expect(Math.abs(raw - Math.floor(raw) - 0.5)).toBeGreaterThan(1e-6)
    }
  })
})
