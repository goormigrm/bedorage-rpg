// 2026-12-22 규칙 · 밸런스 (docs/개선-검토-2026-12.md B · E · H · I)
import { describe, expect, it } from 'vitest'
import { CMD_QUEST, CMD_RESPEC, Input } from '../src/core/input'
import { botSheet } from '../src/core/botsheet'
import { QUEST_ALL, Sheet, emptySheet, sanitizeSheet } from '../src/core/items'
import { createState, joinPlayer, step } from '../src/core/sim'
import { MAX_RANK, TREE_SIZE, defaultBuild, freePoints, spentPoints } from '../src/core/skills'
import { QUESTS, buildAreaMap, questPoints, tierSheet, townNpcs } from '../src/core/world'
import { playerSheet } from '../src/game/save'

const idle = (): Input => ({ mx: 0, my: 0, aim: 0, buttons: 0, char: 0, aimDist: 0 })
const DONE = QUESTS.map(() => 3)
const NORMAL_SP = questPoints(DONE)

/** 보통을 다 깬 Lv30 — 37점을 모두 찍었다 */
function veteran(): Sheet {
  const build = defaultBuild()
  for (let k = 0; freePoints(30, build, NORMAL_SP) > 0; k++) if (build.r[k % TREE_SIZE] < MAX_RANK) build.r[k % TREE_SIZE]++
  return sanitizeSheet({ ...emptySheet(), level: 30, gold: 99999, quests: DONE, build })
}

describe('B2 퀘스트 스킬 포인트는 세 난이도의 합', () => {
  const town = buildAreaMap(5, 0)
  const enter = (s: Sheet, tier: number) => createState({ seed: 5, chars: ['chim'], area: 0, tier, sheets: [tierSheet(s, tier)] }, town)
  const free = (p: { level: number; build: Sheet['build']; spBonus: number }) => freePoints(p.level, p.build!, p.spBonus)

  it('보통을 다 깬 세이브로 악몽 · 지옥에 들어가도 남은 포인트가 음수가 아니다', () => {
    const v = veteran()
    expect(spentPoints(v.build!)).toBe(29 + NORMAL_SP)
    for (const tier of [0, 1, 2]) expect(free(enter(v, tier).players[0])).toBe(0)
  })

  it('악몽 퀘스트의 "스킬 포인트 1" 은 찍을 수 있는 포인트가 된다', () => {
    const s = enter(veteran(), 1)
    const p = s.players[0]
    const e = townNpcs(0).find((q) => q.id === 'elder')!
    p.x = e.x
    p.y = e.y + 30
    p.quests = p.quests.map((_, i) => (i < 4 ? 2 : 0))
    step(s, town, [{ ...idle(), cmd: CMD_QUEST, arg: QUEST_ALL }])
    expect(free(p)).toBe(QUESTS.slice(0, 4).reduce((a, q) => a + (q.sp ?? 0), 0))
    // 세이브로 나갔다가 보통 · 악몽 어디로 들어와도 같은 합
    const back = sanitizeSheet({ ...veteran(), tq: [[], p.quests] })
    expect(enter(back, 0).players[0].spBonus).toBe(p.spBonus)
    expect(enter(back, 1).players[0].spBonus).toBe(p.spBonus)
  })

  it('악몽 마을에서 재분배해도 찍은 만큼 다 돌아온다', () => {
    const s = enter(veteran(), 1)
    step(s, town, [{ ...idle(), cmd: CMD_RESPEC, arg: 0 }])
    expect(free(s.players[0])).toBe(29 + NORMAL_SP)
  })

  it('난입 · 다시 하기 기록 · 방 봇도 같은 합 · 세이브에는 spx 가 남지 않는다', () => {
    const v = veteran()
    const s = createState({ seed: 5, chars: ['chim', 'magic'], area: 0, tier: 1, absent: [false, true], sheets: [tierSheet(v, 1), undefined] }, town)
    joinPlayer(s, town, 1, 'magic', 0, tierSheet(v, 1))
    expect(free(s.players[1])).toBe(0)
    const again = playerSheet(s.players[0])
    expect(enter(again, 1).players[0].spBonus).toBe(s.players[0].spBonus)
    expect('spx' in sanitizeSheet(again)).toBe(false)
    const bot = botSheet('uwon', 30, 30, 7, tierSheet(v, 1).quests!, NORMAL_SP)
    const b = createState({ seed: 5, chars: ['uwon'], area: 0, tier: 1, sheets: [bot] }, town).players[0]
    expect(free(b)).toBe(0)
  })

  it('세 난이도를 다 깨도 찍을 칸이 남은 만큼만 센다', () => {
    const full = defaultBuild()
    full.r = full.r.map(() => MAX_RANK)
    expect(freePoints(30, full, NORMAL_SP * 3)).toBe(0)
  })
})
