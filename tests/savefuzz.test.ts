// 망가진 세이브 (2026-12-24): 손댄 파일 · 쓰다 끊긴 저장 · 옛 판 모양을 아무렇게나 비틀어 넣어도 — 다듬은 기록은 한 번 더 다듬어도 · JSON 을 거쳐도
// 그대로여야 하고(다르면 사람마다 다른 판이 된다), 그 기록으로 연 판은 불변식을 지키고, 저장 칸은 예외 없이 읽히고 다시 적힌다.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ALL_CHARS, fuzzInput, invariants, richSheet, world } from './_fuzz'
import { emptySheet, sanitizeSheet } from '../src/core/items'
import { rand, randInt, type Rng } from '../src/core/rng'
import { createState, hashState, step } from '../src/core/sim'
import { MAX_RANK } from '../src/core/skills'
import { emptyStats } from '../src/core/stats'

const SEEDS = Number(process.env.FUZZ_SEEDS) || 1
const TICKS = Number(process.env.FUZZ_TICKS) || 600
const ODD: unknown[] = [null, true, false, '', 'x', '7', '-1', 0, -1, 0.5, 1.5, 3, 29, 30, 31, 255, 999, 2 ** 31, 2 ** 40, 2 ** 53, 1e300, -1e300, Infinity, [], [null], [[]], [1, 'x', null, -5, 1e300], {}, { toString: 1, valueOf: 1 }, { length: 1e9 }]
const odd = (r: Rng): unknown => structuredClone(ODD[randInt(r, 0, ODD.length)])

/** 깊은 곳 아무 데나 n 군데를 비튼다: 이상한 값으로 · 지우기 · 목록을 길게 늘이기 · 모르는 칸 더하기 */
function bend<T>(r: Rng, good: T, n: number): T {
  const root = structuredClone(good)
  for (; n > 0; n--) {
    let at = root as unknown as Record<string, unknown>
    for (;;) {
      const keys = Object.keys(at)
      if (keys.length === 0) break
      const k = keys[randInt(r, 0, keys.length)]
      const v = at[k]
      if (v && typeof v === 'object' && rand(r) < 0.75) {
        at = v as Record<string, unknown>
        continue
      }
      const how = rand(r)
      // 목록에서 지우면 뒤가 당겨진다 (구멍은 JSON 에 없다)
      if (how < 0.15) Array.isArray(at) ? at.splice(Number(k), 1) : delete at[k]
      else if (how < 0.25 && Array.isArray(v) && v.length) at[k] = Array.from({ length: 5000 }, (_, i) => structuredClone(v[i % v.length]))
      else if (how < 0.3) at[`z${k}`] = 1
      else at[k] = odd(r)
      break
    }
  }
  return root
}
/** 있을 만한 기록 한 벌 — 모든 칸이 차 있다 */
const full = (i: number) => {
  const char = ALL_CHARS[i % ALL_CHARS.length]
  const lv = [30, 12, 30, 5][i % 4]
  const sh = richSheet(char, lv, 1 + (i % 4), i + 1)
  const item = (k: number) => ({ ...sh.equip.find((x) => x)!, uid: 5000 + k })
  return { ...sh, bag: [0, 1, 2, 3].map(item), stash: [10, 11, 12].map(item), stashMax: 80, bagMax: 40, gpity: 3, potMax: 6, playSec: [10, 20, 30], twps: [0, 3, 7], tq: [[], sh.quests, sh.quests], stats: { ...emptyStats(), kills: 10, bosses: 3 }, attr: [1, 1, 0, 0], rift: 5, mst: [1, 1, 0, 0], mlv: 4, mxp: 10 }
}

describe('비튼 기록', () => {
  it('다듬은 기록은 다시 다듬어도 · JSON 을 거쳐도 같다', () => {
    const r: Rng = { s: 11 }
    for (let i = 0; i < 500 * SEEDS; i++) {
      const raw = bend(r, full(i), randInt(r, 1, 12))
      const sh = sanitizeSheet(raw)
      const { build: _b, ...rest } = sh
      const wire = JSON.parse(JSON.stringify(sh))
      const { build: _w, ...restWire } = wire
      // build 는 모양만 본다 — 판이 다시 본다(sanitizeBuild · 아래 시험의 해시)
      expect(restWire).toEqual(JSON.parse(JSON.stringify(rest, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? `수가 아님 ${v}` : v))))
      expect(sanitizeSheet(structuredClone(sh))).toEqual(sh)
    }
  })

  /** 넷이 비튼 기록으로 연 판 g 를 ticks 틱 돌린다 — 앞 둘은 조금만(다듬기를 넘어가는 비틀기가 많게) · 뒤 둘은 마구 */
  const play = (g: number, ticks: number) => {
    const r: Rng = { s: 101 + g * 13 }
    const chars = [0, 1, 2, 3].map((i) => ALL_CHARS[(g * 4 + i) % ALL_CHARS.length])
    const sheets = chars.map((_, i) => sanitizeSheet(bend(r, full(g * 4 + i), i < 2 ? 4 : 20)))
    const open = (sh: typeof sheets) => createState({ seed: 5, chars, mode: 'dungeon', sheets: sh, area: [0, 3, 12, 1][g % 4] } as Parameters<typeof createState>[0], world(5))
    const a = open(sheets)
    const b = open(JSON.parse(JSON.stringify(sheets)))
    const ir: Rng = { s: g + 7 }
    for (let t = 0; t < ticks; t++) {
      const inputs = chars.map(() => fuzzInput(ir))
      step(a, world(5), inputs)
      if (t < 60) step(b, world(5), inputs)
      if (t === Math.min(ticks, 60) - 1) expect(hashState(b), `판 ${g}`).toBe(hashState(a))
      // 같은 아이템이 두 벌 든 기록(목록 늘이기)은 uid 가 처음부터 겹친다 — 그것만 뺀다
      if (t % 100 === 0) expect(invariants(a).filter((x) => !x.includes('겹침')), `판 ${g} ${t}틱`).toEqual([])
      for (const p of a.players) for (const n of p.build.r) if (!Number.isInteger(n) || n < 0 || n > MAX_RANK) throw new Error(`판 ${g}: 스킬 랭크 ${n}`)
    }
  }

  it('비튼 기록으로 판을 많이 열어 본다: 불변식 · 기록을 JSON 으로 받은 사람도 같은 판', () => {
    for (let g = 0; g < 60 * SEEDS; g++) play(g, 1)
  })
  it(`그중 셋은 ${TICKS}틱을 돈다`, () => {
    for (let g = 1000; g < 1000 + 3 * SEEDS; g++) play(g, TICKS)
  })
})

describe('비튼 저장 칸 · 파일', () => {
  const mem = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) })
  beforeEach(() => {
    mem.clear()
    vi.resetModules()
  })
  const good = (n: number) => ({ v: 1, chars: { cheolmyeon: full(n), chim: full(n + 1), dangun: { ...emptySheet(), level: 3 } }, stash: full(n).stash, stashMax: 80, last: 'chim', updated: 1000 + n })
  /** 칸마다 저장되는 글 — 비튼 것 · 통째로 이상한 것 · 쓰다 끊긴 것 */
  const text = (r: Rng, n: number): string => {
    const d = rand(r) < 0.05 ? odd(r) : bend(r, good(n), randInt(r, 1, 6))
    if (rand(r) < 0.2 && d && typeof d === 'object') (d as Record<string, unknown>)[['chars', 'last', 'updated', 'stash', 'v'][randInt(r, 0, 5)]] = odd(r)
    // JSON 의 1e999 는 읽으면 Infinity 다
    const s = JSON.stringify(d, (_k, v) => (v === Infinity ? '∞' : v)).replace(/"∞"/g, '1e999')
    return rand(r) < 0.1 ? s.slice(0, randInt(r, 0, s.length)) : s
  }
  const hero = (level: number) => ({ char: 'chim', level, xp: 10, gold: 50, equip: [null, null, null, null, null], bag: [], bagMax: 40, gpity: 0, stats: emptyStats(), stashMax: 60, stash: [], wps: 0, potMax: 4, attr: [0, 0, 0, 0], mlv: 0, mxp: 0, mst: [0, 0, 0, 0], riftBest: 0, quests: [], spBonus: 0 }) as never

  it('칸을 읽는 곳 모두 예외가 없고, 그 칸에 이어 한 것은 다시 읽힌다', async () => {
    const save = await import('../src/game/save')
    const r: Rng = { s: 23 }
    for (let i = 0; i < 250 * SEEDS; i++) {
      mem.set('brpg.save.v1', text(r, i))
      if (rand(r) < 0.5) mem.set('brpg.save.v1.bak', text(r, i + 1))
      if (rand(r) < 0.5) mem.set('brpg.save.v1.old', text(r, i + 2))
      const was = mem.get('brpg.save.v1')!
      save.setActiveSlot(1)
      try {
        const sum = save.slotSummary(1)
        if (sum) {
          expect(ALL_CHARS).toContain(sum.char)
          expect(typeof sum.top + Number.isFinite(sum.level) + Number.isFinite(sum.updated)).toBe('stringtruetrue')
        }
        for (const c of ALL_CHARS) expect(save.sheetOf(c).level).toBeGreaterThanOrEqual(1)
        save.playTimeOf('chim')
        save.clearedTier('chim')
        save.restorable(1)
        save.backupNag()
        save.exportData()
        save.commitSheet(hero(9), i % 3, [{ act: 1, sec: 5 }])
        expect(save.levelOf('chim')).toBe(9)
        expect(save.restoreOld(1)).toBeGreaterThanOrEqual(0)
      } catch (e) {
        throw new Error(`${(e as Error).message}\n${i}번째 글: ${was.slice(0, 300)}`)
      }
      for (const k of [...mem.keys()]) if (k !== 'brpg.save.v1') mem.delete(k)
    }
  })

  it('가져온 파일이 무엇이든: 받거나 "아니다" 로 끝나고, 있던 칸은 그대로다', async () => {
    const save = await import('../src/game/save')
    const r: Rng = { s: 41 }
    let took = 0
    for (let i = 0; i < 200 * SEEDS; i++) {
      mem.clear()
      for (let n = 1; n <= 8; n++) if (n !== 3) mem.set(n === 1 ? 'brpg.save.v1' : `brpg.save.v1.s${n}`, JSON.stringify(good(n)))
      const before = new Map(mem)
      const file = rand(r) < 0.5 ? text(r, 50) : `{"slots":[${text(r, 50)},null,${text(r, 51)}]}`
      let got: { chars: number; slots: number[] } | null = null
      try {
        got = await save.importSave({ text: async () => file } as File)
      } catch (e) {
        // 화면에 그대로 뜨는 글 — 아니라는 말이거나 JSON 이 깨졌다는 말이다
        if (!(e instanceof SyntaxError)) expect((e as Error).message).toBe('세이브 파일이 아닙니다')
      }
      if (got) {
        took++
        expect(got.chars).toBeGreaterThan(0)
        for (const n of got.slots) expect(save.loadSave(n).v).toBe(1)
      }
      for (const [k, v] of before) if (!got?.slots.some((n) => k === (n === 1 ? 'brpg.save.v1' : `brpg.save.v1.s${n}`))) expect(mem.get(k)).toBe(v)
      if (!got) expect(mem.size).toBe(before.size)
    }
    expect(took).toBeGreaterThan(50)
  })
})
