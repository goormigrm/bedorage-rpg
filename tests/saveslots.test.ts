// 세이브: 페이지를 열면 늘 새로 시작 · 이어 하기는 골라서 (2026-12-24 사용자) · 칸마다 따로 (2026-10-17)
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptySheet } from '../src/core/items'

describe('세이브', () => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  }

  // 페이지를 새로 여는 것 = 모듈을 새로 읽는 것
  beforeEach(() => vi.resetModules())
  const hero = (level: number, char = 'cheolmyeon', xp = 10) => ({ char, level, xp, gold: 50, equip: [null, null, null, null, null], bag: [], bagMax: 30, gpity: 0, stats: undefined, stashMax: 30, stash: [], wps: 0, potMax: 4, build: undefined, attr: [0, 0, 0, 0], mlv: 0, mxp: 0, mst: [0, 0, 0, 0], riftBest: 0, quests: [] }) as never
  const put = (slot: number, level: number, updated: number) =>
    mem.set(slot === 1 ? 'brpg.save.v1' : `brpg.save.v1.s${slot}`, JSON.stringify({ v: 1, chars: { cheolmyeon: { ...emptySheet(), level } }, updated }))

  it('열면 새로 시작 — 하던 세이브는 그대로 두고 빈 칸에 적는다 · 다시 열면 또 새로 시작', async () => {
    mem.clear()
    put(1, 30, 5)
    let save = await import('../src/game/save')
    expect(save.activeSlot()).toBe(0)
    expect(save.levelOf('cheolmyeon')).toBe(1)
    // 들어갔다 그냥 나온 판은 목록에 남지 않는다
    save.commitSheet(hero(1, 'chim', 0))
    expect(save.activeSlot()).toBe(0)
    save.commitSheet(hero(4, 'chim'))
    expect(save.activeSlot()).toBe(2)
    save.commitSheet(hero(5, 'chim'))
    expect(save.levelOf('chim')).toBe(5)
    expect(save.slotSummary(2)).toMatchObject({ char: 'chim', level: 5 })
    expect(save.slotSummary(1)?.level).toBe(30)
    vi.resetModules()
    save = await import('../src/game/save')
    expect(save.activeSlot()).toBe(0)
    expect(save.levelOf('chim')).toBe(1)
    // 골라서 불러오면 이어 한다
    save.setActiveSlot(2)
    expect(save.levelOf('chim')).toBe(5)
  })

  it('칸이 다 차면 가장 덜 키운 것 자리에 — 마지막에 하던 것은 두고, 비운 것은 되살아난다', async () => {
    mem.clear()
    const save = await import('../src/game/save')
    for (let n = 1; n <= save.SAVE_SLOTS; n++) put(n, 10 + n, n)
    put(3, 2, 99) // 가장 낮지만 마지막에 한 것
    put(6, 4, 50)
    save.commitSheet(hero(3))
    expect(save.activeSlot()).toBe(6)
    expect(save.slotSummary(6)?.level).toBe(3)
    expect(save.slotSummary(3)?.level).toBe(2)
    expect(save.restorable(6)?.level).toBe(4)
    expect(save.restoreOld(6)).toBe(6) // 빈 칸이 없으니 맞바꾼다
    expect(save.restorable(6)?.level).toBe(3)
    save.clearSlot(8)
    expect(save.restoreOld(6)).toBe(8) // 빈 칸이 있으면 거기로
    expect([save.slotSummary(6)?.level, save.slotSummary(8)?.level]).toEqual([4, 3])
  })

  it('예전 세이브는 칸 1 · 칸마다 캐릭터 · 보관함이 따로', async () => {
    const save = await import('../src/game/save')
    mem.clear()
    mem.set('brpg.save.v1', JSON.stringify({ v: 1, chars: { cheolmyeon: { ...emptySheet(), level: 30 } }, stash: [{ uid: 7, slot: 3, wt: -1, rarity: 2, ilvl: 20, aff: [] }], updated: 1 }))
    save.setActiveSlot(1)
    expect(save.levelOf('cheolmyeon')).toBe(30)
    expect(save.sheetOf('cheolmyeon').stash?.length).toBe(1)
    save.setActiveSlot(2)
    expect(save.activeSlot()).toBe(2)
    // 칸 2: 모두 1레벨 · 보관함 비었음
    expect(save.levelOf('cheolmyeon')).toBe(1)
    expect(save.sheetOf('cheolmyeon').stash?.length ?? 0).toBe(0)
    expect(save.slotSummary(1)).toEqual({ top: '철면란', level: 30, count: 1, char: 'cheolmyeon', updated: 1 })
    expect(save.slotSummary(2)).toBeNull()
    // 이상한 칸 번호는 받지 않는다
    save.setActiveSlot(9)
    expect(save.activeSlot()).toBe(2)
  })

  it('판의 기록은 판을 연 칸에 적힌다 · 칸 비우기는 그 칸만', async () => {
    const save = await import('../src/game/save')
    save.commitSheet(hero(4), 0, [], 2)
    expect(save.loadSave(2).chars.cheolmyeon?.level).toBe(4)
    expect(save.loadSave(1).chars.cheolmyeon?.level).toBe(30)
    save.clearSlot(2)
    expect(save.slotSummary(2)).toBeNull()
    expect(save.slotSummary(1)?.level).toBe(30)
    // 비우기 전 것은 백업 열쇠에 한 벌
    expect(JSON.parse(mem.get('brpg.save.v1.s2.bak')!).chars.cheolmyeon.level).toBe(4)
  })
})
