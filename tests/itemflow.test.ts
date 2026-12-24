// 아이템은 늘지도 사라지지도 않는다 (2026-12-24): 네 사람이 마을에서 가방 · 상점 · 보관함 · 대장장이 · 줍기 명령을 아무 순서 · 아무 인자로 보낼 때,
// 틱마다 모든 아이템 번호(uid)의 자리를 견준다. 새로 생긴 것은 그 틱에 새 번호를 받은 것뿐이고, 없어진 것은 팔기 · 재료 · 시간이 다 된 전리품 ·
// 진열 갈기뿐이다(개수까지). 골드는 거래 · 줍기 · 보상으로만 바뀐다.
import { describe, expect, it } from 'vitest'
import {
  BTN_USE, CMD_AUTOPICK, CMD_BAGUP, CMD_BUY, CMD_DROP, CMD_EQUIP, CMD_EQUIP_BEST, CMD_FORGE, CMD_GAMBLE, CMD_LOCK, CMD_PICK, CMD_QUEST, CMD_RELEVEL, CMD_SELL, CMD_SELL_ALL,
  CMD_SHOPNEW, CMD_SORT, CMD_STASHUP, CMD_STASH_PUT, CMD_STASH_TAKE, CMD_UNEQUIP, CMD_UPGRADE, Input,
} from '../src/core/input'
import { FORGE_SET, Item, SET_SWAP_NEED, SLOT_COUNT, WEAPON_IDS, forgeNeed, rollItem, upgradeNeed } from '../src/core/items'
import { makeRng, rand, randInt } from '../src/core/rng'
import { canWield, createState, step } from '../src/core/sim'
import { GameState } from '../src/core/state'
import { NpcId, QUESTS, townNpcs } from '../src/core/world'
import { ALL_CHARS, idle, invariants, richSheet, world } from './_fuzz'

const TOWN = 28
type Seat = 'equip' | 'bag' | 'stash' | 'drop' | 'shop'
interface At { it: Item; seat: Seat; p: number; ttl: number; lk: boolean }

/** 판의 모든 아이템: uid → 자리. 같은 uid 가 두 번 나오면 dup 에 */
function census(s: GameState, dup: number[]): Map<number, At> {
  const m = new Map<number, At>()
  const put = (it: Item | null, seat: Seat, p: number, ttl = 0) => {
    if (!it) return
    if (m.has(it.uid)) dup.push(it.uid)
    m.set(it.uid, { it, seat, p, ttl, lk: !!it.lk })
  }
  for (const p of s.players) {
    for (const it of p.equip) put(it, 'equip', p.id)
    for (const it of p.bag) put(it, 'bag', p.id)
    for (const it of p.stash) put(it, 'stash', p.id)
  }
  // 묶인 지역의 배열은 state.drops 와 같은 것이다
  for (const a of s.areas) for (const d of a.drops) put(d.item, 'drop', d.owner, d.ttl)
  for (const it of s.shop) put(it, 'shop', -1)
  return m
}

/** 명령 [번호 · 곁에 있어야 하는 NPC · 인자] — 아무 인자나 섞되 뜻 있는 것이 많게 */
const CMDS: [number, NpcId | null, (r: ReturnType<typeof makeRng>, s: GameState, p: number) => number][] = [
  [CMD_EQUIP, null, (r) => randInt(r, 0, 40)],
  [CMD_EQUIP, null, (r) => randInt(r, 0, 12)],
  [CMD_UNEQUIP, null, (r) => randInt(r, 0, 7)],
  [CMD_DROP, null, (r) => (rand(r) < 0.3 ? 100 + randInt(r, 0, 7) : randInt(r, 0, 20))],
  [CMD_EQUIP_BEST, null, () => 0],
  [CMD_LOCK, null, (r) => (rand(r) < 0.3 ? 100 + randInt(r, 0, 7) : randInt(r, 0, 20))],
  [CMD_AUTOPICK, null, (r) => randInt(r, 0, 32)],
  [CMD_PICK, null, (r, s) => (s.drops.length ? s.drops[randInt(r, 0, s.drops.length)].id : randInt(r, 0, 256))],
  [CMD_SORT, 'stash', (r) => randInt(r, 0, 2)],
  [CMD_SELL, 'merchant', (r) => randInt(r, 0, 40)],
  [CMD_SELL_ALL, 'merchant', (r) => (rand(r) < 0.1 ? 1 : 0)],
  [CMD_BUY, 'merchant', (r, s) => (s.shop.length && rand(r) < 0.9 ? s.shop[randInt(r, 0, s.shop.length)].uid : randInt(r, 0, 256))],
  [CMD_UPGRADE, 'smith', (r) => (rand(r) < 0.4 ? 100 + randInt(r, 0, 6) : randInt(r, 0, 20))],
  [CMD_UPGRADE, 'smith', (r) => randInt(r, 0, 20)],
  [CMD_RELEVEL, 'smith', (r) => (rand(r) < 0.4 ? 100 + randInt(r, 0, 6) : randInt(r, 0, 20))],
  [CMD_FORGE, 'forger', (r) => randInt(r, 1, 4) * 16 + randInt(r, 0, SLOT_COUNT)],
  [CMD_FORGE, 'forger', (r) => randInt(r, 0, 256)],
  [CMD_GAMBLE, 'gambler', (r) => randInt(r, 0, 32)],
  [CMD_STASH_PUT, 'stash', (r) => (rand(r) < 0.1 ? 200 : randInt(r, 0, 20))],
  [CMD_STASH_TAKE, 'stash', (r) => (rand(r) < 0.1 ? 200 : randInt(r, 0, 30))],
  [CMD_BAGUP, null, () => 0],
  [CMD_STASHUP, 'stash', () => 0],
  [CMD_QUEST, 'elder', (r) => randInt(r, 0, 70)],
]

function run(seed: number, ticks: number): Record<string, number> {
  const mapOf = world(31)
  const r = makeRng(seed)
  const chars = [0, 1, 2, 3].map(() => ALL_CHARS[randInt(r, 0, ALL_CHARS.length)])
  const s = createState({ seed, chars, area: TOWN, sheets: chars.map((c, i) => richSheet(c, [8, 20, 30, 30][i], 4, seed + i)) }, mapOf)
  const npc = new Map(townNpcs(TOWN).map((n) => [n.id, n]))
  /** 아무 무기 · 등급 · 세트의 새 아이템 (판의 번호표를 쓴다) */
  const roll = () => rollItem(r, s.nextItemUid++, randInt(r, 1, 31), WEAPON_IDS[randInt(r, 0, WEAPON_IDS.length)], 'boss', rand(r), randInt(r, 0, 5))
  for (const p of s.players) for (let i = 0; i < 18; i++) p.bag.push(roll())
  /** 정말 있었던 일의 수 — 명령이 조건에 닿지 않아 헛돌면 시험이 아무것도 안 본다 */
  const seen: Record<string, number> = {}
  const count = (k: string) => (seen[k] = (seen[k] ?? 0) + 1)

  for (let t = 0; t < ticks; t++) {
    // ---- 판을 흔든다: 돈 · 바닥 전리품 · 이룬 퀘스트 · 모두 한자리에 ----
    const p = s.players[randInt(r, 0, 4)]
    if (t % 50 === 0) p.gold = rand(r) < 0.2 ? randInt(r, 0, 300) : 900_000
    if (t % 40 === 0) p.quests = QUESTS.map(() => randInt(r, 0, 4))
    const together = rand(r) < 0.25
    if (together || rand(r) < 0.15)
      for (let k = 0; k < 3; k++) s.drops.push({ id: s.nextDropId++, owner: rand(r) < 0.5 ? -1 : p.id, x: p.x + randInt(r, -20, 21), y: p.y + randInt(r, -20, 21), item: roll(), gold: 0, pot: 0, ttl: randInt(r, 1, 90), lock: randInt(r, 0, 3) })
    if (rand(r) < 0.1) s.drops.push({ id: s.nextDropId++, owner: p.id, x: p.x, y: p.y, item: null, gold: randInt(r, 1, 500), pot: 0, ttl: 90, lock: 0 })
    const inputs: Input[] = s.players.map((q) => {
      let [cmd, at, arg] = CMDS[randInt(r, 0, CMDS.length)]
      // 진열 갈기는 한 틱에 한 사람만 (둘이 갈면 앞 사람의 새 진열이 보이기도 전에 바뀐다)
      if (q.id === t % 4 && rand(r) < 0.05) [cmd, at, arg] = [CMD_SHOPNEW, 'merchant', () => 0]
      const spot = together ? p : at ? npc.get(at)! : q
      q.x = spot.x
      q.y = spot.y
      return { ...idle(), aim: randInt(r, 0, 1024), buttons: rand(r) < 0.5 ? BTN_USE : 0, cmd, arg: arg(r, s, q.id) & 255 }
    })

    // ---- 한 틱 ----
    const before = census(s, [])
    const uid0 = s.nextItemUid
    const gold0 = s.players.map((q) => q.gold)
    // 이 명령이 먹으면 없어질 재료의 수 (명령이 돌기 전 물건으로)
    const mats = s.players.map((q, i) => {
      const { cmd, arg = 0 } = inputs[i]
      const it = cmd === CMD_UPGRADE ? (arg >= 100 ? q.equip[arg - 100] : q.bag[arg]) : null
      return it ? upgradeNeed(it) : cmd === CMD_FORGE ? (arg >= FORGE_SET ? SET_SWAP_NEED : forgeNeed(arg >> 4)) : 0
    })
    step(s, mapOf, inputs)

    // ---- 견준다 ----
    const bad: string[] = invariants(s)
    const dup: number[] = []
    const after = census(s, dup)
    if (dup.length) bad.push(`복제 ${dup}`)
    for (let u = uid0; u < s.nextItemUid; u++) if (!after.has(u)) bad.push(`새 물건 ${u} 가 어디에도 없다`)
    for (const u of after.keys()) if (!before.has(u) && !(u >= uid0 && u < s.nextItemUid)) bad.push(`없던 물건 ${u}`)
    const gone = s.players.map(() => 0)
    const shopNew = s.events.some((e) => e.type === 'trade' && e.what === 'shopNew')
    for (const [u, a] of before) {
      if (after.has(u)) continue
      if (a.seat === 'drop' && a.ttl <= 1) count('시간 다 됨')
      else if (a.seat === 'shop' && shopNew) count('진열 갈기')
      else if ((a.seat === 'bag' || a.seat === 'stash') && !a.lk) gone[a.p]++
      else bad.push(`${a.seat}${a.lk ? '(잠금)' : ''} 의 ${u} 가 사라졌다 (p${a.p} · 명령 ${inputs[a.p]?.cmd})`)
    }
    for (const q of s.players) {
      const mine = s.events.filter((e) => (e.type === 'trade' || e.type === 'gold' || e.type === 'questReward') && e.p === q.id)
      let want = 0
      let gold = gold0[q.id]
      for (const e of mine) {
        if (e.type === 'gold') gold += e.n
        if (e.type === 'questReward') gold += QUESTS[e.q].gold ?? 0
        if (e.type !== 'trade') continue
        count(e.what)
        gold += e.gold
        if (e.what === 'sell') want += 1
        else if (e.what === 'sellAll') want += e.uid
        else if (e.what === 'upgrade' || e.what === 'forge') want += mats[q.id]
      }
      if (gone[q.id] !== want) bad.push(`p${q.id} 명령 ${inputs[q.id].cmd}(${inputs[q.id].arg}): ${want}개 써야 하는데 ${gone[q.id]}개 사라졌다`)
      if (q.gold !== gold) bad.push(`p${q.id} 명령 ${inputs[q.id].cmd}: 골드 ${gold0[q.id]} → ${q.gold} (까닭이 있는 것은 ${gold})`)
      const w = q.equip[0]
      if (w && !canWield(q, w)) bad.push(`p${q.id} 못 끼는 무기 ${WEAPON_IDS[w.wt]}`)
    }
    for (const e of s.events) if (e.type === 'pickup' || e.type === 'equip' || e.type === 'questReward' || e.type === 'bagFull') count(e.type)
    if (bad.length) throw new Error(`시드 ${seed} 틱 ${t}: ${bad.slice(0, 6).join(' · ')}`)
  }
  return seen
}

describe('아이템은 늘지도 사라지지도 않는다', () => {
  it('네 사람 × 무작위 명령 수천 번: 복제 · 까닭 없는 소멸 · 넘친 칸 · 음수 골드 · 못 끼는 무기 없음', () => {
    const all: Record<string, number> = {}
    // 오래 돌릴 때: FUZZ_SEEDS=1,2,3 FUZZ_TICKS=5000 (fuzz.test.ts 와 같다)
    for (const seed of (process.env.FUZZ_SEEDS ?? '5,6,7').split(',').map(Number))
      for (const [k, n] of Object.entries(run(seed, Number(process.env.FUZZ_TICKS ?? 700)))) all[k] = (all[k] ?? 0) + n
    if (process.env.FUZZ_SEEDS) console.log(all)
    // 모든 길을 정말 지났나
    for (const k of ['sell', 'sellAll', 'buy', 'upgrade', 'relevel', 'forge', 'gamble', 'stash', 'stashAll', 'shopNew', 'bagUp', 'stashUp', 'pickup', 'equip', 'bagFull', 'questReward', '시간 다 됨', '진열 갈기'])
      expect(all[k], k).toBeGreaterThan(3)
  })
})
