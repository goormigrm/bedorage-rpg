// 준비 일꾼: 본 화면을 멈추지 않고 셈한다 (부르는 쪽은 offload.ts)
import { lodIndex, stripPixels } from './prepJobs'

const jobs = { lod: lodIndex, strip: stripPixels }
export type Jobs = typeof jobs

onmessage = async (e: MessageEvent<{ id: number; job: keyof Jobs; args: unknown[] }>) => {
  const { id, job, args } = e.data
  try {
    const out = await (jobs[job] as (...a: unknown[]) => Promise<Uint8Array | Uint32Array[]>)(...args)
    postMessage({ id, out }, { transfer: (Array.isArray(out) ? out : [out]).map((a) => a.buffer) })
  } catch (err) {
    postMessage({ id, err: String(err) })
  }
}
