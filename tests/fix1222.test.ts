// 2026-12-22 검토 — 화면 · 방송 · 세이브 (docs/개선-검토-2026-12.md D1 · D3 · F1 · F2 · G1 · H2)
import { beforeEach, describe, expect, it } from 'vitest'
import { fitMiniLabel } from '../src/render/miniLabel'
import { badgeScale } from '../src/render3d/monsters3d'
import { CHORUS_COOL, CHORUS_MIN, CHORUS_SAME, Chorus, stream } from '../src/game/stream'
import { DONATE_EVENTS } from '../src/core/donate'
import { clearSlot, clearedTier, exportData, importSave, loadSave, restorable, restoreOld, setActiveSlot, slotSummary } from '../src/game/save'
import { emptySheet } from '../src/core/items'
import { bossBit, emptyStats } from '../src/core/stats'

class MemStore {
  m = new Map<string, string>()
  getItem = (k: string) => this.m.get(k) ?? null
  setItem = (k: string, v: string) => void this.m.set(k, v)
  removeItem = (k: string) => void this.m.delete(k)
}

describe('D1 미니맵 목표 글', () => {
  const w = (s: string) => s.length * 10
  it('들어가면 한 줄 · 넓으면 "→ 어디" 를 아랫줄로 · 그래도 넓으면 …', () => {
    expect(fitMiniLabel('남은 괴물', 200, w)).toEqual(['퀘스트 · 남은 괴물'])
    expect(fitMiniLabel('안내원에게 퀘스트 받기 → 1번 대기실', 180, w)).toEqual(['안내원에게 퀘스트 받기', '→ 1번 대기실'])
    // 넓은 줄은 가운뎃점에서 한 번 더 — 갈 곳 이름이 "무궁화 운…" 으로 잘렸다 (2026-12-24)
    expect(fitMiniLabel('굶주린 굴을 비워라 → 웨이포인트 · 무궁화 운동장', 120, w)).toEqual(['굶주린 굴을 비워라', '→ 웨이포인트', '무궁화 운동장'])
    for (const l of fitMiniLabel('아주아주아주아주긴이름의우두머리를쓰러뜨려라 → 아주긴이름의지역', 100, w)) expect(w(l)).toBeLessThanOrEqual(100)
  })
})

describe('D3 3인칭 진행요원 기호', () => {
  it('곁에서는 없고 · 멀어질수록 커지며 · 화면 크기(배율 / 거리)는 9칸에서보다 커지지 않는다', () => {
    expect(badgeScale(2)).toBe(0)
    for (let d = 3; d < 30; d += 0.5) expect(badgeScale(d) / d).toBeLessThanOrEqual(1 / 9 + 1e-9)
    expect(badgeScale(12)).toBe(1)
  })
})

describe('F1 채팅 합창 — 같은 말은 5분 쉰다', () => {
  const sing = (c: Chorus, text: string, now: number) => Array.from({ length: CHORUS_MIN }, (_, i) => c.add(`시청자${i}`, text, now + i)).filter((r) => r && !r.more).length
  it('"ㅋㅋㅋ" 뒤에 20초가 지나도 다시 안 하고, 다른 말은 한다', () => {
    const c = new Chorus()
    expect(sing(c, 'ㅋㅋㅋㅋ', 0)).toBe(1)
    expect(sing(c, 'ㅋㅋㅋㅋㅋㅋㅋ', CHORUS_COOL + 1000)).toBe(0)
    expect(sing(c, '가즈아', CHORUS_COOL + 2000)).toBe(1)
    expect(sing(c, 'ㅋㅋ', CHORUS_SAME + 5000)).toBe(1)
  })
})

describe('F2 새로 고침에서 기다리던 후원', () => {
  it('이벤트 · 이름 · 글만 적고(금액 없음) 한 번만 돌아온다 · 오래된 것은 버린다', () => {
    const st = new MemStore() as unknown as Storage
    const ev = DONATE_EVENTS[0].id
    stream.takeKept()
    stream.keep([{ ev, nick: '가', text: '힘내' }])
    stream.pendingDonations = () => [{ ev, nick: '나', text: '' }]
    stream.saveForReload(st, 1000)
    stream.pendingDonations = null
    expect(st.getItem('brpg.don.wait')).not.toMatch(/amount/)
    stream.takeKept()
    stream.loadFromReload(st, 2000)
    expect(stream.takeKept().map((d) => d.nick)).toEqual(['가', '나'])
    stream.loadFromReload(st, 2000)
    expect(stream.takeKept()).toEqual([])
    stream.keep([{ ev, nick: '가', text: '' }])
    stream.saveForReload(st, 0)
    stream.takeKept()
    stream.loadFromReload(st, 60 * 60_000)
    expect(stream.takeKept()).toEqual([])
  })
  it('기다리는 것이 없으면 아무것도 남기지 않는다', () => {
    const st = new MemStore() as unknown as Storage
    stream.takeKept()
    stream.saveForReload(st)
    expect(st.getItem('brpg.don.wait')).toBeNull()
  })
})

describe('G1 세이브 백업 · 되살리기', () => {
  const put = (slot: number, level: number, bosses = 0) =>
    localStorage.setItem(slot === 1 ? 'brpg.save.v1' : `brpg.save.v1.s${slot}`, JSON.stringify({ v: 1, chars: { chim: { ...emptySheet(), level, stats: { ...emptyStats(), bosses } } }, updated: 1 }))
  const file = (o: unknown) => ({ text: async () => JSON.stringify(o) }) as File
  beforeEach(() => {
    ;(globalThis as { localStorage?: unknown }).localStorage = new MemStore()
    setActiveSlot(1)
  })
  it('한 파일에 키운 칸이 모두 들어가고, 가져오면 목록에 더해진다 — 있던 것은 그대로 · 같은 파일을 두 번 가져와도 늘지 않는다', async () => {
    put(1, 12)
    put(3, 30)
    const f = JSON.parse(JSON.stringify(exportData()))
    expect(f.slots.map((s: { chars: { chim?: { level: number } } } | null) => s?.chars.chim?.level ?? null)).toEqual([12, null, 30, null, null, null, null, null])
    f.slots[0].updated = 100
    f.slots[2].updated = 200
    put(1, 5)
    put(3, 2)
    expect(await importSave(file(f))).toEqual({ chars: 2, slots: [2, 4] })
    expect([1, 2, 3, 4].map((n) => loadSave(n).chars.chim!.level)).toEqual([5, 12, 2, 30])
    expect((await importSave(file(f))).slots).toEqual([2, 4])
    expect(slotSummary(5)).toBeNull()
  })
  it('옛 파일(한 칸)은 빈 칸에 · 세이브가 아니면 거절한다', async () => {
    put(1, 3)
    expect(await importSave(file({ v: 1, chars: { chim: { ...emptySheet(), level: 9 } } }))).toEqual({ chars: 1, slots: [2] })
    expect(loadSave(2).chars.chim!.level).toBe(9)
    await expect(importSave(file({ a: 1 }))).rejects.toThrow()
  })
  it('비운 칸은 그 칸에 다른 게임이 저장된 뒤에도 되살아난다 (빈 칸으로)', () => {
    put(1, 21)
    clearSlot(1)
    expect(slotSummary(1)).toBeNull()
    put(1, 3)
    expect(restoreOld(1)).toBe(2)
    expect(slotSummary(2)?.level).toBe(21)
    expect(slotSummary(1)?.level).toBe(3)
    expect(restorable(1)).toBeNull()
  })
  it('H2 깬 난이도: 없음 0 · 보통 1 · 지옥 3', () => {
    put(1, 30)
    expect(clearedTier('chim')).toBe(0)
    put(1, 30, bossBit(3, 0))
    expect(clearedTier('chim')).toBe(1)
    put(1, 30, bossBit(3, 0) | bossBit(3, 2))
    expect(clearedTier('chim')).toBe(3)
  })
})
