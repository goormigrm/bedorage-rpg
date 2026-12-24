// 주우면 바로 끼기 (2026-12-24 사용자: "낮은 등급 아이템을 안줍게 해놨더라도 지금 장착 아이템이 없거나 더좋은 아이템이 드랍되면 바로 줍고, 입는 것 까지")
import { describe, expect, it } from 'vitest'
import { CMD_AUTOPICK, CMD_DROP, CMD_EQUIP_BEST, CMD_LOCK, Input } from '../src/core/input'
import { Item, SLOT_HELM, SLOT_WEAPON, WEAPON_IDS, rollItem, wearGain } from '../src/core/items'
import { buildMap } from '../src/core/map'
import { makeRng } from '../src/core/rng'
import { createState, step } from '../src/core/sim'

const idle = (): Input => ({ mx: 0, my: 0, aim: 0, buttons: 0, char: 0, aimDist: 0 })
const rng = makeRng(5)
let uid = 9000
const roll = (rarity: number, ilvl: number, slot: number, wt?: string): Item => {
  const it = rollItem(rng, uid++, ilvl, 'smg', 'chest', 0, rarity, slot)
  it.rarity = rarity
  if (wt) it.wt = WEAPON_IDS.indexOf(wt as never)
  return it
}

/** 자동 줍기를 모두 끈 SMG 캐릭터(침착맨이 아니어도 된다 — 무기는 p.weapon 계열) 한 명 */
function game() {
  const map = buildMap('crypt', 1, 7)
  const s = createState({ area: 4, seed: 7, chars: ['chim'], noMonsters: true }, map)
  const p = s.players[0]
  const cmd = (c: number, arg: number) => step(s, map, [{ ...idle(), cmd: c, arg }])
  cmd(CMD_AUTOPICK, 0)
  p.bag.length = 0
  p.equip.fill(null)
  /** 발밑에 내 것으로 떨어뜨리고 주울 때까지 */
  const fall = (it: Item, owner = 0) => {
    s.drops.length = 0
    s.drops.push({ id: s.nextDropId++, owner, x: p.x, y: p.y, item: it, gold: 0, pot: 0, ttl: 9999, lock: 0 })
    const ev: { type: string; worn?: boolean }[] = []
    for (let t = 0; t < 30; t++) {
      step(s, map, [idle()])
      ev.push(...s.events)
    }
    return ev.find((e) => e.type === 'pickup')
  }
  return { s, p, cmd, fall }
}

describe('주우면 바로 끼기', () => {
  it('끈 등급이라도 빈 칸이면 줍고 낀다 · 더 좋으면 바꿔 끼고 전 것은 가방에 · 못한 것은 그대로 둔다', () => {
    const { s, p, fall } = game()
    const a = roll(0, 5, SLOT_HELM)
    expect(fall(a)?.worn).toBe(true)
    expect(p.equip[SLOT_HELM]).toBe(a)
    expect(p.bag).toEqual([])
    const b = roll(1, 15, SLOT_HELM)
    expect(fall(b)?.worn).toBe(true)
    expect(p.equip[SLOT_HELM]).toBe(b)
    expect(p.bag).toEqual([a])
    expect(fall(roll(0, 3, SLOT_HELM))).toBeUndefined()
    expect(s.drops.length).toBe(1)
  })
  it('같은 레벨 · 같은 등급은 바꿔 끼지 않는다', () => {
    const { p, fall } = game()
    const list = Array.from({ length: 40 }, () => roll(2, 12, SLOT_HELM)).sort((x, y) => wearGain(x, [null, y, null, null, null]))
    fall(list[0])
    const best = list.find((x) => wearGain(x, p.equip) > 1)!
    expect(best).toBeDefined()
    expect(fall(best)?.worn).toBe(false)
    expect(p.equip[SLOT_HELM]).toBe(list[0])
  })
  it('잠근 장비는 저절로 바뀌지 않는다 (줍기 · 좋은 장비 끼기) · 버려지지도 않는다', () => {
    const { p, cmd, fall } = game()
    const a = roll(1, 4, SLOT_HELM)
    fall(a)
    cmd(CMD_LOCK, 100 + SLOT_HELM)
    const b = roll(2, 20, SLOT_HELM)
    expect(fall(b)).toBeUndefined()
    p.bag.push(b)
    cmd(CMD_EQUIP_BEST, 0)
    cmd(CMD_DROP, 100 + SLOT_HELM)
    expect(p.equip[SLOT_HELM]).toBe(a)
    cmd(CMD_LOCK, 100 + SLOT_HELM)
    cmd(CMD_EQUIP_BEST, 0)
    expect(p.equip[SLOT_HELM]).toBe(b)
  })
  it('무기는 종류가 다르면 가방에만 넣는다 (빈 칸이면 낀다) · 못 끼는 무기는 줍지 않는다', () => {
    const { p, fall } = game()
    const fam = p.weapon === 'shotgun' ? ['shotgun', 'doublebarrel'] : p.weapon === 'mg' ? ['mg', 'launcher'] : [p.weapon, p.weapon === 'smg' ? 'flamer' : 'crossbow']
    const a = roll(0, 3, SLOT_WEAPON, fam[0])
    expect(fall(a)?.worn).toBe(true)
    const b = roll(1, 20, SLOT_WEAPON, fam[1])
    expect(fall(b)?.worn).toBe(false)
    expect(p.bag).toEqual([b])
    expect(fall(roll(4, 30, SLOT_WEAPON, 'cello'))).toBeUndefined()
  })
  it('가방이 가득 차도 빈 칸에 낄 것은 줍는다 · 바꿔 낄 것은 자리가 있어야 한다', () => {
    const { p, fall } = game()
    while (p.bag.length < p.bagMax) p.bag.push(roll(0, 1, SLOT_WEAPON, 'cello'))
    expect(fall(roll(0, 5, SLOT_HELM))?.worn).toBe(true)
    expect(p.bag.length).toBe(p.bagMax)
    expect(fall(roll(2, 20, SLOT_HELM))).toBeUndefined()
    expect(p.bag.length).toBe(p.bagMax)
  })
  it('버린 것은 도로 줍지 않는다 — 낀 것도 바로 버릴 수 있다', () => {
    const { s, p, cmd, fall } = game()
    const a = roll(1, 9, SLOT_HELM)
    fall(a)
    cmd(CMD_DROP, 100 + SLOT_HELM)
    expect(p.equip[SLOT_HELM]).toBeNull()
    s.drops[s.drops.length - 1].lock = 0
    s.drops[s.drops.length - 1].x = p.x
    s.drops[s.drops.length - 1].y = p.y
    cmd(0, 0)
    expect(s.drops.some((d) => d.item === a)).toBe(true)
  })
})
