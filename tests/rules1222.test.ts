// 2026-12-22 규칙 · 밸런스 (docs/개선-검토-2026-12.md B · E · H · I)
import { describe, expect, it } from 'vitest'
import { BTN_FIRE, BTN_SKILL1, BTN_ULT, CMD_BUY, CMD_EQUIP_BEST, CMD_FORGE, CMD_GAMBLE, CMD_QUEST, CMD_RESPEC, Input } from '../src/core/input'
import { CharacterId, PLAYABLE } from '../src/core/characters'
import { makeMonster } from '../src/core/dungeon'
import { buildMap } from '../src/core/map'
import { GameState, MS_CHASE } from '../src/core/state'
import { botSheet, evenSheet } from '../src/core/botsheet'
import {
  FORGE_SET, Item, LEG_BLOOD, QUEST_ALL, RARITY_MYTHIC, SETS, SLOT_AMULET, SLOT_ARMOR, SLOT_COUNT, SLOT_HELM, SLOT_RING, ST_CDR, Sheet, emptySheet, gamblePrice, itemScore, itemValue,
  rollItem, sanitizeSheet, setMaterials, setSwapPrice, shopPrice,
} from '../src/core/items'
import { BOSS_PLANS, MONSTER_LIST, TIERS, xpGapMul } from '../src/core/monsters'
import { makeRng } from '../src/core/rng'
import { createState, joinPlayer, step } from '../src/core/sim'
import {
  FX_GUARD, FX_WHIRL, GUARD_UPTIME, MAX_RANK, TREE_SIZE, ULT_NODE, defaultBuild, focusCost, freePoints, modNames, nodeSkill, rankText, spentPoints, SKILLS,
} from '../src/core/skills'
import {
  ACTS, AREAS, GUEST_PACKS, QUESTS, actPackKinds, areaLevel, areaPacks, buildAreaMap, guestAct, questPoints, riftId, riftScale, tierSheet, townNpcs,
} from '../src/core/world'
import { snapshot } from '../src/core/sim'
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

/** 맵은 하나를 같이 쓴다 — 시전마다 만들면 이 파일만 1분이 걸린다 */
const crypt = buildMap('crypt', 1, 99)

/** 괴물 여섯에 둘러싸인 둘 (둘째 = 총 든 동료) — 스킬 한 번 쓰고 n 틱 */
function cast(char: CharacterId, node: number, b: { r?: number; m3?: number; m5?: number }, n = 80, tweak?: (s: GameState) => void) {
  const map = crypt
  const build = defaultBuild()
  build.r[node] = b.r ?? 1
  build.m3[node] = b.m3 ?? 0
  build.m5[node] = b.m5 ?? 0
  if (node !== ULT_NODE) build.s = [node, ...[0, 1, 2, 3, 4].filter((k) => k !== node).slice(0, 3)]
  const s = createState({ seed: 99, chars: [char, 'uwon'], area: 4, noMonsters: true, sheets: [{ ...emptySheet(), level: 30, build }, { ...emptySheet(), level: 30 }] }, map)
  const p = s.players[0]
  s.players[1].x = p.x + 40
  s.players[1].y = p.y
  s.monsters = Array.from({ length: 6 }, (_, i) => {
    const m = makeMonster(s, 0, p.x + [50, 70, 40, -50, 0, 60][i], p.y + [0, 25, -30, 0, 55, -50][i], 950, 500)
    m.st = MS_CHASE
    m.cd = 9999
    m.elite = i === 0 ? 1 : 0
    return m
  })
  // 5% — 능력치(정신)가 저절로 오르면서 5랭크 치유가 30% 에서 가득 차 변형의 차이가 잘렸다 (2026-12-24)
  for (const q of s.players) q.hp = Math.round(q.maxHp * 0.05)
  p.cd = [0, 0, 0, 0, 0]
  p.focus = 100
  tweak?.(s)
  const hp0 = s.monsters.reduce((a, m) => a + m.hp, 0)
  const trail: number[] = []
  let cd = 0
  for (let t = 0; t < n; t++) {
    step(s, map, [{ ...idle(), aimDist: 12, buttons: (t === 0 ? (node === ULT_NODE ? BTN_ULT : BTN_SKILL1) : 0) | BTN_FIRE }, idle()])
    if (t === 0) cd = p.cd[node === ULT_NODE ? 2 : 0]
    let h = 0
    for (const m of s.monsters) h += m.hp * 7 + m.vuln * m.vulnPct + m.taunt * 3 + m.mark + m.slow + m.stun
    for (const q of s.players) h += q.hp * 11 + q.pierceShots * 101 + q.carpetDmg * 17 + q.invuln * 13 + q.fx.reduce((a, v, i) => a + v * (i + 2), 0)
    trail.push(Math.round(h * 1000))
  }
  return { s, p, trail: trail.join(), cd, dmg: hp0 - s.monsters.reduce((a, m) => a + m.hp, 0), cost: focusCost(SKILLS[nodeSkill(p, node)], build, node) }
}

describe('B1 · B4 스킬 칸 72개 — 찍은 것은 무언가를 바꾼다', () => {
  it('랭크 · 3랭크 첫째 · 5랭크 둘 모두 효과가 있다 (재사용만 줄던 29칸 · 이름뿐이던 변형 21개)', () => {
    const dead: string[] = []
    for (const c of PLAYABLE)
      for (let n = 0; n <= ULT_NODE; n++) {
        const id = nodeSkill({ char: c }, n)
        const r1 = cast(c, n, { r: 1 })
        const r5 = cast(c, n, { r: 5 })
        const say = (what: string) => dead.push(`${c} ${SKILLS[id].name} ${what}`)
        if (r1.trail === r5.trail) say('랭크')
        if (cast(c, n, { r: 5, m3: 1 }).trail === r5.trail) say(modNames(id, 0)[0])
        for (const v of [1, 2]) {
          const x = cast(c, n, { r: 5, m5: v })
          if (x.trail === r5.trail && x.cd === r5.cd && x.cost === r5.cost) say(modNames(id, 1)[v - 1])
        }
      }
    expect(dead).toEqual([])
  })

  it('공격 스킬 일곱은 랭크만큼 위력이 오른다: 수류탄 · 관통 저격 · 주방 대참사 (5랭크 = 1.6배)', () => {
    const only = (c: CharacterId, n: number, r: number, ticks: number) => {
      // 사격을 빼고 스킬만 — 무기 피해가 섞이지 않게 멀리 쏘지 않는다
      const map = crypt
      const build = defaultBuild()
      build.r[n] = r
      const s = createState({ seed: 17, chars: [c], area: 4, noMonsters: true, sheets: [{ ...emptySheet(), level: 30, build }] }, map)
      const p = s.players[0]
      const m = makeMonster(s, 0, p.x + 50, p.y, 950, 500)
      m.st = MS_CHASE
      m.cd = 9999
      s.monsters = [m]
      p.cd = [0, 0, 0, 0, 0]
      p.focus = 100
      const hp = m.hp
      for (let t = 0; t < ticks; t++) {
        m.x = p.x + 50
        m.y = p.y
        step(s, map, [{ ...idle(), aimDist: 12, buttons: t === 0 ? (n === ULT_NODE ? BTN_ULT : n === 0 ? BTN_SKILL1 : 1 << 8) : 0 }])
      }
      return hp - m.hp
    }
    for (const [c, n, t] of [['chim', 1, 60], ['oknyang', 1, 20], ['seungwoo', ULT_NODE, 40]] as [CharacterId, number, number][]) {
      const lo = only(c, n, 1, t)
      expect(lo).toBeGreaterThan(0)
      expect(only(c, n, 5, t) / lo).toBeCloseTo(1.6, 1)
    }
  })

  it('받는 피해 감소는 다 겹쳐도 재사용의 70% 까지 — 처음 지속보다 짧아지지는 않는다', () => {
    const max = { r: 5, m3: 1, m5: 1 }
    const plain = cast('cheolmyeon', 0, max, 1)
    expect(plain.p.fx[FX_GUARD]).toBeGreaterThan(240)
    for (const cdr of [0, 40, 70]) {
      const x = cast('cheolmyeon', 0, max, 1, (s) => (s.players[0].st[ST_CDR] = cdr))
      expect(x.p.fx[FX_GUARD]).toBeLessThanOrEqual(Math.max(240, Math.round(x.cd * GUARD_UPTIME) + 1))
      expect(x.p.fx[FX_GUARD]).toBeGreaterThanOrEqual(240)
    }
  })

  it('나눔: 주방 대참사를 나눠 받은 동료의 회전도 피해가 있다 (0 피해이던 것)', () => {
    const { s } = cast('seungwoo', ULT_NODE, { r: 5, m5: 2 }, 1)
    expect(s.players[1].fx[FX_WHIRL]).toBeGreaterThan(0)
    expect(s.players[1].carpetDmg).toBeGreaterThan(0)
  })

  it('스킬 창 글: 강화 · 조종은 "오래", 공격은 "위력" — 랭크 설명도 같다', () => {
    expect(modNames('ironwall', 0)[0]).toMatch(/지속/)
    expect(rankText('ironwall')).toMatch(/지속/)
    expect(modNames('grenade', 0)[0]).toMatch(/위력/)
    expect(rankText('grenade')).toMatch(/위력/)
    expect(rankText('chim_mark')).toMatch(/지속/)
    expect(rankText('firstaid')).toMatch(/회복/)
  })
})

describe('B3 집중은 무기마다 다르게 찬다', () => {
  /** 괴물 하나를 세워 두고 5초 쏘아(치명타 없이) 찬 집중 */
  const gain = (c: CharacterId) => {
    const s = createState({ seed: 17, chars: [c], area: 4, noMonsters: true }, crypt)
    const p = s.players[0]
    const m = makeMonster(s, 0, p.x + 60, p.y, 950, 5000)
    m.st = MS_CHASE
    m.cd = 9999
    s.monsters = [m]
    p.focus = 0
    let got = 0
    for (let t = 0; t < 300; t++) {
      m.x = p.x + 60
      m.y = p.y
      const f = p.focus
      step(s, crypt, [{ ...idle(), buttons: BTN_FIRE, aimDist: 60 }])
      got += Math.max(0, p.focus - f)
      p.focus = 0
    }
    return got / 5
  }
  it('초당 차는 양이 무기 계열 사이에서 두 배 반 안쪽 (전에는 SMG 가 저격의 여덟 배)', () => {
    const v = (['uwon', 'chim', 'magic', 'oknyang', 'seungwoo', 'cheolmyeon', 'juwoojae'] as CharacterId[]).map(gain)
    expect(Math.min(...v)).toBeGreaterThan(5)
    expect(Math.max(...v) / Math.min(...v)).toBeLessThan(2.6)
  })
})

/** 마을 상인들 곁의 한 사람 */
function townsman(npc: string, tier = 0, sheet: Partial<Sheet> = {}) {
  const map = buildAreaMap(5, 0)
  const s = createState({ seed: 5, chars: ['chim'], area: 0, tier, sheets: [{ ...emptySheet(), level: 30, gold: 9_999_999, ...sheet }] }, map)
  const p = s.players[0]
  const e = townNpcs(0).find((q) => q.id === npc)!
  p.x = e.x
  p.y = e.y + 30
  return { s, p, cmd: (c: number, arg: number) => step(s, map, [{ ...idle(), cmd: c, arg }]) }
}
const piece = (uid: number, slot: number, set: number, ilvl = 30, up = 0): Item => {
  const it = rollItem(makeRng(uid * 7 + 1), uid, ilvl, 'rifle', 'forge', 0, RARITY_MYTHIC, slot)
  it.set = set
  delete it.leg
  if (up) it.up = up
  return it
}

describe('E1 도박 · 상인은 난이도를 따른다', () => {
  it('보통은 값도 물건 레벨도 그대로 · 악몽 · 지옥은 물건이 그 난이도만큼 높고 값에 골드 배율이 붙는다', () => {
    const at = [0, 1, 2].map((tier) => {
      const t = townsman('gambler', tier)
      const g = t.p.gold
      t.cmd(CMD_GAMBLE, 1)
      const m = townsman('merchant', tier)
      const it = m.s.shop[0]
      const g2 = m.p.gold
      m.cmd(CMD_BUY, it.uid & 255)
      return { ilvl: t.p.bag[0].ilvl, paid: g - t.p.gold, shop: it.ilvl, shopPaid: g2 - m.p.gold, want: shopPrice(it, TIERS[tier]) }
    })
    expect(at[0]).toMatchObject({ ilvl: 32, paid: 810, shop: 31 })
    expect([at[1].ilvl, at[2].ilvl]).toEqual([42, 52])
    expect([at[1].shop, at[2].shop]).toEqual([41, 51])
    for (const [tier, a] of at.entries()) {
      expect(a.paid).toBe(gamblePrice(30, TIERS[tier]))
      expect(a.shopPaid).toBe(a.want)
    }
    expect(at[1].paid).toBeGreaterThan(at[0].paid * TIERS[1].gold)
  })
})

describe('E2 "좋은 장비 끼기" 는 전설 효과와 맞춘 세트를 본다', () => {
  const ring = (uid: number, rarity: number, ilvl: number) => rollItem(makeRng(uid), uid, ilvl, 'rifle', 'forge', 0, rarity, SLOT_RING)
  it('수치가 조금 나은 희귀 때문에 전설 효과를 버리지 않는다 · 훨씬 나으면 바꾼다', () => {
    const { p, cmd } = townsman('stash')
    const leg = ring(1, 3, 20)
    leg.leg = LEG_BLOOD
    // 수준이 전설보다 2 ~ 5 높은 희귀 / 10 넘게 높은 희귀
    const find = (lo: number, hi: number) => {
      for (let u = 100; u < 4000; u++) {
        const it = ring(u, 2, 20 + (u % 25))
        const d = itemScore(it) - itemScore(leg)
        if (d > lo && d < hi) return it
      }
      throw new Error('없음')
    }
    p.equip[SLOT_RING] = leg
    p.bag = [find(2, 5)]
    cmd(CMD_EQUIP_BEST, 0)
    expect(p.equip[SLOT_RING]!.uid).toBe(leg.uid)
    const big = find(10, 30)
    p.bag.push(big)
    cmd(CMD_EQUIP_BEST, 0)
    expect(p.equip[SLOT_RING]!.uid).toBe(big.uid)
  })

  it('두 부위 맞춘 세트는 뜯지 않고 같은 세트의 더 좋은 조각으로만 바꾼다 · 한 부위면 바꾼다', () => {
    const { p, cmd } = townsman('stash')
    p.equip[SLOT_HELM] = piece(1, SLOT_HELM, 0, 20)
    p.equip[SLOT_ARMOR] = piece(2, SLOT_ARMOR, 0, 20)
    const better = piece(3, SLOT_HELM, 3, 40)
    p.bag = [better]
    cmd(CMD_EQUIP_BEST, 0)
    expect(p.equip[SLOT_HELM]!.uid).toBe(1)
    const same = piece(4, SLOT_HELM, 0, 30)
    p.bag.push(same)
    cmd(CMD_EQUIP_BEST, 0)
    expect(p.equip[SLOT_HELM]!.uid).toBe(4)
    p.equip[SLOT_ARMOR] = null
    cmd(CMD_EQUIP_BEST, 0)
    expect(p.equip[SLOT_HELM]!.uid).toBe(3)
  })
})

describe('E3 세트 조각 둘 → 고른 세트 · 부위', () => {
  const arg = (set: number, slot: number) => FORGE_SET + set * SLOT_COUNT + slot
  it('고른 조각 하나가 나오고 재료 둘과 골드가 든다 · 높은 강화는 이어받는다', () => {
    const { p, cmd } = townsman('forger', 1)
    p.bag = [piece(1, SLOT_HELM, 1, 30), piece(2, SLOT_RING, 2, 34, 3)]
    const g = p.gold
    cmd(CMD_FORGE, arg(0, SLOT_AMULET))
    expect(p.bag.length).toBe(1)
    expect(p.bag[0]).toMatchObject({ set: 0, slot: SLOT_AMULET, rarity: RARITY_MYTHIC, ilvl: 33, up: 3 })
    expect(p.bag[0].leg).toBeUndefined()
    expect(g - p.gold).toBe(setSwapPrice(33, TIERS[1].gold))
    expect(sanitizeSheet({ ...emptySheet(), bag: p.bag }).bag.length).toBe(1)
  })

  it('맞추는 세트의 다른 부위 · 잠근 것은 녹이지 않는다 (같은 부위 둘째는 녹인다)', () => {
    const lock = { ...piece(9, SLOT_RING, 2), lk: 1 as const }
    const bag = [piece(1, SLOT_HELM, 0), piece(2, SLOT_ARMOR, 0), lock]
    expect(setMaterials(bag, [], [null, null, null, null, null], 0)).toEqual([])
    const twice = [...bag, piece(3, SLOT_HELM, 0), piece(4, SLOT_ARMOR, 1)]
    const use = setMaterials(twice, [], [null, null, null, null, null], 0).map((k) => twice[k].uid)
    expect(use.length).toBe(2)
    expect(use).toContain(4)
    expect([1, 3].filter((u) => use.includes(u)).length).toBe(1)
    // 끼고 있는 부위가 있으면 가방의 같은 부위는 녹여도 된다
    const equip = [null, piece(7, SLOT_HELM, 0), null, null, null]
    expect(setMaterials(bag, [], equip, 0).map((k) => bag[k].uid)).toEqual([1])
    // 가방의 것이 낀 것보다 좋으면(방금 벼린 것) 남긴다
    expect(setMaterials([piece(5, SLOT_HELM, 0, 40)], [], equip, 0)).toEqual([])
  })

  it('조각이 모자라거나 · 그 세트에 없는 부위거나 · 골드가 없으면 아무 일도 없다', () => {
    const { p, cmd } = townsman('forger')
    p.bag = [piece(1, SLOT_HELM, 1), piece(2, SLOT_RING, 2)]
    const bad = SETS.findIndex((d) => !d.slots.includes(SLOT_RING))
    cmd(CMD_FORGE, arg(bad, SLOT_RING))
    expect(p.bag.length).toBe(2)
    p.gold = 100
    cmd(CMD_FORGE, arg(0, SLOT_AMULET))
    expect(p.bag.length).toBe(2)
    p.gold = 9e6
    p.bag.pop()
    cmd(CMD_FORGE, arg(0, SLOT_AMULET))
    expect(p.bag.length).toBe(1)
    expect(arg(SETS.length - 1, SLOT_COUNT - 1)).toBeLessThan(256)
    expect(itemValue(p.bag[0])).toBeGreaterThan(0)
  })
})

describe('H1 악몽 · 지옥은 다른 싸움이다', () => {
  const fights = AREAS.filter((a) => a.kind !== 'town' && !a.retired)
  it('지역 레벨: 보통 그대로 · 악몽 24 ~ 40 · 지옥 34 ~ 50 · 시련(레벨 30)은 예전과 같다', () => {
    for (const a of fights) expect(areaLevel(a.id, 0)).toBe(a.level)
    for (const [tier, lo, hi] of [[1, 24, 40], [2, 34, 50]]) {
      const lv = fights.map((a) => areaLevel(a.id, tier))
      expect([Math.min(...lv), Math.max(...lv)]).toEqual([lo, hi])
      for (const a of fights) for (const b of fights) if (a.level < b.level) expect(areaLevel(a.id, tier)).toBeLessThanOrEqual(areaLevel(b.id, tier))
      expect(areaLevel(riftId(0, 2), tier)).toBe(30 + TIERS[tier].lvl)
      // 만렙이 악몽 첫 들판에서도 경험치를 거의 다 받는다 (전에는 5% — 그래서 숙련만 바닥 40% 를 두었다)
      expect(xpGapMul(30, areaLevel(1, tier))).toBeGreaterThanOrEqual(0.85)
    }
  })

  it('무리: 보통 · 시련은 손대지 않는다(같은 배열) · 악몽은 다음 막 · 지옥은 다다음 막의 무리가 40%', () => {
    for (const a of fights) {
      expect(areaPacks(a.id, 0)).toBe(a.packs ?? ACTS[a.act].packs)
      for (const tier of [1, 2]) {
        const guest = ACTS[guestAct(a.act, tier)].packs
        expect(guestAct(a.act, tier)).not.toBe(a.act)
        const packs = areaPacks(a.id, tier)
        expect(packs.reduce((x, p) => x + p.w, 0)).toBeCloseTo(1, 5)
        expect(packs.slice(-guest.length).reduce((x, p) => x + p.w, 0)).toBeCloseTo(GUEST_PACKS, 5)
        // 렌더러의 모델 미리 받기 · 소환이 섞인 종류를 다 안다
        const known = actPackKinds(a.act, tier)
        for (const p of packs) for (const g of p.groups) expect(known.has(g[0])).toBe(true)
      }
    }
    expect(areaPacks(riftId(0, 1), 2)).toBe(ACTS[1].packs)
  })

  it('시련의 괴물 힘은 예전 그대로 — 악몽 · 지옥의 피해 배율을 받지 않는다', () => {
    for (const tier of [1, 2]) {
      expect(TIERS[tier].pow).toBeGreaterThan(1)
      expect(riftScale(5, tier).pow * TIERS[tier].pow).toBeCloseTo(Math.pow(1.06, 4), 6)
      expect(riftScale(5, tier).hp).toBe(riftScale(5).hp)
    }
    expect(riftScale(5, 0).pow).toBeCloseTo(Math.pow(1.06, 4), 6)
  })

  it('실제로 다른 막의 괴물이 서 있다 · 보통에는 없다', () => {
    const map = buildAreaMap(9, 1)
    const kinds = (tier: number) => new Set(createState({ seed: 9, chars: ['chim'], area: 1, tier }, map).monsters.map((m) => m.kind))
    const own = actPackKinds(0)
    expect([...kinds(0)].filter((k) => !own.has(k) && MONSTER_LIST[k].id !== 'goblin')).toEqual([])
    expect([...kinds(1)].filter((k) => !own.has(k) && MONSTER_LIST[k].id !== 'goblin').length).toBeGreaterThan(0)
  })

  it('막 보스: 악몽 · 지옥은 처음부터 분노 차례(배너 없이) · 보통은 0단계부터', () => {
    for (const a of AREAS.filter((x) => x.boss !== undefined)) {
      const map = buildAreaMap(9, a.id)
      for (const tier of [0, 1, 2]) {
        const s = createState({ seed: 9, chars: ['chim'], area: a.id, tier, sheets: [{ ...emptySheet(), level: 30 }] }, map)
        const b = s.monsters.find((m) => m.kind === a.boss)!
        expect(b.stage).toBe(tier > 0 ? 1 : 0)
        b.st = MS_CHASE
        b.hitTick = 0
        b.target = 0
        let rage = 0
        for (let t = 0; t < 30; t++) {
          step(s, map, [idle()])
          rage += s.events.filter((e) => e.type === 'bossRage').length
        }
        expect(rage).toBe(0)
        // 체력이 떨어질 때의 분노(배너 · 졸개 부르기)는 난이도와 상관없이 일어난다 — 배너의 단계도 보통과 같다
        b.hp = Math.round(b.maxHp * 0.2)
        const last = BOSS_PLANS[MONSTER_LIST[a.boss!].id]!.stages.length
        const said: number[] = []
        for (let t = 0; t < 5; t++) {
          step(s, map, [idle()])
          for (const e of s.events) if (e.type === 'bossRage') said.push(e.stage)
        }
        expect(said).toEqual([last])
        expect(b.stage).toBe(last + (tier > 0 ? 1 : 0))
      }
    }
  })
})

describe('I1 투기장 "레벨 맞춤" — 빌린 레벨 · 장비는 저장되지 않는다', () => {
  const yard = buildMap('yard', 2, 7)
  const arena = (sheets: (Sheet | undefined)[]) => createState({ seed: 7, chars: ['chim', 'uwon'], mode: 'arena', targetKills: 3, sheets }, yard)
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  }

  it('Lv1 새 캐릭터와 Lv30 이 같은 레벨 · 장비 · 체력 규칙으로 붙고, 스킬은 자기가 찍은 것이 남는다', () => {
    const own = veteran()
    own.build!.s = [3, 0, 2, 1]
    own.build!.m3[0] = 2
    const s = arena([evenSheet(own, 'chim'), evenSheet(undefined, 'uwon')])
    const [a, b] = s.players
    expect([a.level, b.level]).toEqual([30, 30])
    expect(a.equip.map((it) => [it!.slot, it!.rarity, it!.ilvl, it!.aff])).toEqual(b.equip.map((it) => [it!.slot, it!.rarity, it!.ilvl, it!.aff]))
    expect(a.build).toMatchObject({ r: own.build!.r, s: [3, 0, 2, 1] })
    expect(a.build.m3[0]).toBe(2)
    expect(spentPoints(b.build)).toBe(29 + NORMAL_SP)
    expect([freePoints(30, a.build, a.spBonus), freePoints(30, b.build, b.spBonus)]).toEqual([0, 0])
    expect([a.bag.length, a.stash.length]).toEqual([0, 0])
    // 다시 하기로 한 번 더 거쳐도 같다
    expect(evenSheet(playerSheet(a), 'chim')).toEqual(evenSheet(own, 'chim'))
  })

  it('판 끝 · 나가기 · 새로 고침 · 다시 하기 · 난입 · 리싱크 어느 길로도 세이브가 바뀌지 않는다', async () => {
    const save = await import('../src/game/save')
    mem.clear()
    const mine = { ...veteran(), level: 12, xp: 345, gold: 678 }
    mine.build = defaultBuild()
    const seedState = arena([sanitizeSheet(mine), undefined])
    save.commitSheet(seedState.players[0])
    const before = JSON.stringify([...mem])
    expect(save.sheetOf('chim')).toMatchObject({ level: 12, gold: 678 })

    const raw = save.sheetOf('chim')
    const s = arena([evenSheet(raw, 'chim'), evenSheet(undefined, 'uwon')])
    const p = s.players[0]
    p.gold += 9999
    p.stats.kills += 50
    // 세이브를 쓰는 곳은 commitSheet 하나다 (session saveMine — 판 끝 · 나가기 · pagehide · 30초 · 다시 하기가 모두 이것)
    save.commitSheet(p)
    // 다시 하기: 판 상태에서 기록을 만들어 새 판으로
    const again = arena([evenSheet(playerSheet(p), 'chim'), evenSheet(playerSheet(s.players[1]), 'uwon')])
    save.commitSheet(again.players[0])
    // 레벨 맞춤을 거치지 않고 그 기록이 그대로 새 판에 들어가도(길이 하나 빠져도) 표가 따라간다
    save.commitSheet(arena([playerSheet(p), undefined]).players[0])
    // 리싱크 · 난입한 사람은 판을 JSON 으로 받는다
    save.commitSheet(JSON.parse(JSON.stringify(snapshot(s))).players[0])
    joinPlayer(s, yard, 1, 'chim', 1, evenSheet(raw, 'chim'))
    save.commitSheet(s.players[1])
    expect(JSON.stringify([...mem])).toBe(before)
    // 보통 판은 그대로 저장된다
    seedState.players[0].gold = 700
    save.commitSheet(seedState.players[0])
    expect(save.sheetOf('chim').gold).toBe(700)
  })

  it('방 메시지로 온 기록이 표를 달고 와도 지워진다 · 세이브를 쓰는 곳은 commitSheet 뿐이다', async () => {
    expect('even' in sanitizeSheet({ ...emptySheet(), even: 1 })).toBe(false)
    const { readFileSync } = await import('node:fs')
    const session = readFileSync('src/game/session.ts', 'utf8')
    expect(session.match(/commitSheet\(/g)?.length).toBe(1)
    expect(session).not.toMatch(/brpg\.save/)
  })
})
