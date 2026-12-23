// 자동 화질의 단계와 오르내리는 규칙 (2026-12-23 저사양 노트북). 그리기 · 브라우저를 모르는 셈만 — tests/gfxlevel.test.ts

/**
 * scale = 3D 해상도 배율 · rich = 그림자와 후처리 · lite = 가벼운 모형과 셰이더(render3d/hd/lod.ts).
 * cost = 첫 단계에 견준 GPU 비용 — 멈춘 한 장면을 RTX 4080S 와 CPU 렌더러(llvmpipe)로 단계마다 그려 재고 그 사이로 잡았다
 */
export const GFX_STEPS = [
  { scale: 1, rich: true, lite: false, cost: 1 },
  { scale: 0.85, rich: true, lite: false, cost: 0.76 },
  { scale: 0.72, rich: false, lite: false, cost: 0.6 },
  { scale: 0.6, rich: false, lite: false, cost: 0.48 },
  { scale: 0.7, rich: false, lite: true, cost: 0.2 },
  { scale: 0.55, rich: false, lite: true, cost: 0.15 },
  { scale: 0.42, rich: false, lite: true, cost: 0.115 },
  { scale: 0.32, rich: false, lite: true, cost: 0.09 },
]
const LAST = GFX_STEPS.length - 1

export interface Gfx {
  mode: 'auto' | 'high'
  level: number
  /** 프레임 간격의 평균 (ms) */
  ema: number
  /** 느린 · 빠른 채로 지난 시간 (ms) */
  slow: number
  fast: number
  /** 이때까지는 올리지 않는다 · 올렸다가 느려져 되돌린 횟수 */
  holdUntil: number
  fails: number
  /** 이번 단계의 최근 프레임 간격 */
  recent: number[]
}
export const newGfx = (): Gfx => ({ mode: 'auto', level: 0, ema: 16.7, slow: 0, fast: 0, holdUntil: 0, fails: 0, recent: [] })

/** 판을 시작할 단계. probe = render3d/gpuProbe 의 ms (0 = 못 쟀다) · pixels = 배율 1 의 화소 수 · saved = 지난 판이 끝난 단계 (없으면 -1) */
export function startLevel(probe: number, pixels: number, saved: number): number {
  // 1920×1080 첫 단계 한 장은 probe 의 30배쯤 걸린다 (4080S 24배 · llvmpipe 37배). 화소와 무관한 몫(정점)이 셋에 하나
  const full = probe * 30 * (0.35 + (0.65 * pixels) / 2_073_600)
  let guess = GFX_STEPS.findIndex((s) => full * s.cost < 14)
  if (guess < 0) guess = LAST
  // 지난 판에 겪은 단계가 어림보다 낫다 — 다만 그때만 바빴을(다른 프로그램 · 배터리) 수 있어 어림에서 두 단계까지만
  return saved < 0 ? guess : Math.max(0, Math.min(LAST, Math.max(guess - 2, Math.min(guess + 2, saved))))
}

/** 그래픽 장치가 멈췄다 되살아났다 (메모리 부족이 흔한 까닭): 그림을 적게 쓰는 가벼운 단계로 내리고 10분은 올리지 않는다 */
export function gfxLost(g: Gfx, now: number): void {
  if (g.mode !== 'auto') return
  g.level = Math.max(g.level, GFX_STEPS.findIndex((s) => s.lite))
  g.holdUntil = now + 600_000
}

/**
 * 프레임 간격 하나를 넣는다. 단계가 바뀌었으면 true.
 * 평균이 24ms(약 42fps)를 2초(아주 느리면 1초) 넘게 넘으면 내린다: 조금 느리면 한 단계, 많이 느리면 비용표로 어림해 한 번에.
 * 전에는 120ms 넘는 간격을 "잠깐 멈춤"으로 보고 버려, 정작 6fps 로 도는 노트북에서는 한 단계도 내려가지 않았다.
 * 60fps 에 붙어(18ms 아래) 있으면 한 단계 올려 본다 — 올렸다가 다시 느려지면 1분, 되풀이할수록 두 배씩 오래 올리지 않는다
 */
export function tuneGfx(g: Gfx, ms: number, now: number): boolean {
  // 1초 넘게 빈 것은 탭이 가려졌던 것
  if (g.mode !== 'auto' || !(ms > 0) || ms > 1000) return false
  const v = Math.min(ms, 250)
  g.ema = g.ema * 0.92 + v * 0.08
  g.recent.push(v)
  if (g.recent.length > 60) g.recent.shift()
  g.slow = g.ema > 24 ? g.slow + v : 0
  g.fast = g.ema < 18 ? g.fast + v : 0
  let to = g.level
  if (g.slow > (g.ema > 45 ? 1000 : 2000) && g.level < LAST) {
    if (now < g.holdUntil) g.holdUntil = now + 60000 * 2 ** Math.min(4, g.fails++)
    to++
    // 늘 느린가 · 몇 장만 멈칫했나: 빠른 쪽 1/3 자리의 간격으로 — 난입 · 지역 이동의 멈칫 몇 번에 바닥까지 떨어지지 않게
    const usual = [...g.recent].sort((a, b) => a - b)[Math.floor(g.recent.length / 3)]
    if (usual > 40) while (to < LAST && GFX_STEPS[to].cost * usual > GFX_STEPS[g.level].cost * 18) to++
  } else if (g.fast > (g.fails ? 8000 : 3000) && g.level > 0 && now > g.holdUntil) {
    to--
    g.holdUntil = now + 8000
  }
  if (to === g.level) return false
  g.level = to
  g.slow = g.fast = 0
  g.ema = 20
  g.recent.length = 0
  return true
}
