// 무거운 셈을 일꾼(Web Worker)에게: 모형 하나를 받을 때마다 가벼운 판을 만들고(8 ~ 25ms) 땅 그림을 점으로 푸느라(40ms) 게임을 시작한 뒤와
// 다음 지역을 미리 받는 동안 화면이 잔걸음으로 끊겼다 (2026-12-24 계측 — 저사양 노트북 사용자: "초기 로딩때, 맵이동때 조금씩").
// PC 가 바쁘면 크롬이 일꾼을 몇 분씩 안 돌리거나 못 띄운다(game/ticker.ts) → 말이 없으면 본 화면이 그 자리에서 한다.
import type { Jobs } from './prep.worker'
import { lodIndex, stripPixels } from './prepJobs'

const here: Jobs = { lod: lodIndex, strip: stripPixels }
type Out = { [K in keyof Jobs]: Awaited<ReturnType<Jobs[K]>> }
/** 이만큼 아무 답이 없으면 일꾼을 믿지 않는다 (ms) */
const SILENT = 4000

let worker: Worker | null | undefined
let heard = 0
let ids = 0
const waiting = new Map<number, { ok(v: unknown): void; no(e: unknown): void }>()

function give(): void {
  worker?.terminate()
  worker = null
  for (const w of waiting.values()) w.no(new Error('일꾼이 없다'))
  waiting.clear()
}

function start(): Worker | null {
  if (worker !== undefined) return worker
  try {
    worker = new Worker(new URL('./prep.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; out?: unknown; err?: string }>) => {
      heard = performance.now()
      const w = waiting.get(e.data.id)
      waiting.delete(e.data.id)
      if (e.data.err) w?.no(new Error(e.data.err))
      else w?.ok(e.data.out)
    }
    worker.onerror = give
  } catch {
    worker = null
  }
  return worker
}

/** 일꾼에게 맡긴다. 못 하면 여기서 한다 — 그림을 못 받은 것(실패)도 여기서 한 번 더 해 보고 던진다 */
export async function offload<K extends keyof Jobs>(job: K, ...args: Parameters<Jobs[K]>): Promise<Out[K]> {
  const w = start()
  if (w)
    try {
      return await new Promise<Out[K]>((ok, no) => {
        const id = ++ids
        if (waiting.size === 0) heard = performance.now()
        waiting.set(id, { ok: ok as (v: unknown) => void, no })
        w.postMessage({ id, job, args })
        const watch = (): void => {
          if (!waiting.has(id)) return
          if (performance.now() - heard > SILENT) give()
          else setTimeout(watch, SILENT)
        }
        setTimeout(watch, SILENT)
      })
    } catch {
      /* 아래에서 */
    }
  return (here[job] as (...a: unknown[]) => Promise<Out[K]>)(...args)
}
