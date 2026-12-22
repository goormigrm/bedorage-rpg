import { expect, it } from 'vitest'
import { retry } from '../src/render3d/hd/load'

it('받기 실패는 다시 — 끝내 안 되면 그 오류를 낸다', async () => {
  let n = 0
  const flaky = async () => {
    if (++n < 3) throw new Error('끊김')
    return 'ok'
  }
  expect(await retry(flaky, [1, 1, 1])).toBe('ok')
  expect(n).toBe(3)
  n = -99
  await expect(retry(flaky, [1, 1])).rejects.toThrow('끊김')
  expect(n).toBe(-96)
})
