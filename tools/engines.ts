// 브라우저 안에서 도는 쪽 — tools/engines.mjs 가 묶어 크롬 · 파이어폭스 · 웹킷에 똑같이 넣는다 (2026-12-24).
// 락스텝이라 한 방의 브라우저가 서로 달라도 맵과 판 계산은 끝자리까지 같아야 한다.
import { botInput, makeBot } from '../src/core/bot'
import { CharacterId } from '../src/core/characters'
import { DONATE_EVENTS } from '../src/core/donate'
import { CMD_DONATE, CMD_DONATE_HI, Input } from '../src/core/input'
import { xpNeed } from '../src/core/items'
import { makeRng, rand, randInt } from '../src/core/rng'
import { areaView, createState, hashState, step, warpPlayer } from '../src/core/sim'
import { GameMap, buildMap } from '../src/core/map'
import { MAP_LIST } from '../src/core/maps'
import { makePvpBot, pvpBotInput } from '../src/core/pvpbot'
import { GameState } from '../src/core/state'
import { AREAS, RIFT_MAX, areaLayout, buildAreaMap, riftId, riftScale } from '../src/core/world'
import { ALL_CHARS, fuzzInput, hopSpot, richSheet, world } from '../tests/_fuzz'

const GO = AREAS.filter((a) => !a.retired).map((a) => a.id)
const fnv = (s: string): number => {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h >>> 0
}
const mapHash = (m: GameMap, l?: unknown): number => fnv(JSON.stringify({ ...m, tiles: [...m.tiles], l }))
const EVERY = 60

/** 투기장 판 하나: 봇 넷 개인전 */
function arena(seed: number, ticks: number, chars: CharacterId[]): { hashes: number[]; s: GameState } {
  const map = buildMap(MAP_LIST[seed % MAP_LIST.length].id, 4, seed)
  const s = createState({ seed, chars, mode: 'arena', targetKills: 99, area: 0 }, map)
  const bots = chars.map((_, i) => makePvpBot(seed * 7 + i))
  const hashes: number[] = []
  for (let t = 0; t < ticks; t++) {
    step(s, map, chars.map((_, i) => pvpBotInput(s, map, i, bots[i], 'normal')))
    if (t % EVERY === EVERY - 1) hashes.push(hashState(s))
  }
  return { hashes, s }
}

/** 판 하나: 4인 봇 + 잡음 명령 + 후원 + 지역 옮기기. rift > 0 이면 그 단계의 시련에서 싸운다 · -1 이면 투기장 */
function run(seed: number, ticks: number, rift: number, tier: number): { hashes: number[]; s: GameState } {
  const mapOf = world(seed)
  const r = makeRng(seed * 7919 + rift)
  const chars = [0, 1, 2, 3].map(() => ALL_CHARS[randInt(r, 0, ALL_CHARS.length)])
  if (rift < 0) return arena(seed, ticks, chars)
  const s = createState({ seed, chars, tier, deathRule: 0, sheets: chars.map((c, i) => richSheet(c, 30, 4, seed + i)), follow: [-1, 0, 0, 0] }, mapOf)
  if (rift > 0) {
    s.rift = { area: riftId(rift, rift % 4), stage: rift, kills: 0, need: 0, boss: 0, t: 0, by: 0, last: 0 }
    s.riftN = rift + 1
    for (let i = 0; i < 4; i++) warpPlayer(s, mapOf, i, s.rift.area)
  }
  const bots = chars.map((_, i) => makeBot(seed + i * 7919))
  const hashes: number[] = []
  let don = 0
  for (let t = 0; t < ticks; t++) {
    // 시련은 앞 절반만 싸우고 막대를 채워 수호자까지 본다
    if (rift > 0 && t === ticks >> 1) s.rift!.kills = s.rift!.need
    if (rift === 0 && t % 500 === 499) rand(r) < 0.7 ? warpPlayer(s, mapOf, 0, GO[randInt(r, 0, GO.length)]) : hopSpot(s, mapOf, r, 0)
    const inputs: Input[] = s.players.map((p, i) => (p.left ? fuzzInput(r, 0) : botInput(areaView(s, p.area), mapOf(p.area), i, bots[i], 'normal')))
    if (rand(r) < 0.03) inputs[0] = fuzzInput(r, 0.6)
    if (t % 400 === 399) {
      const id = DONATE_EVENTS[randInt(r, 0, DONATE_EVENTS.length)].id
      inputs[0] = { ...inputs[0], cmd: id < 16 ? CMD_DONATE : CMD_DONATE_HI, arg: (id & 15) | (don++ % 16 << 4) }
    }
    step(s, mapOf, inputs)
    if (t % EVERY === EVERY - 1) hashes.push(hashState(s))
  }
  return { hashes, s }
}

;(globalThis as Record<string, unknown>).engines = {
  /** 식에서 나온 표: 견줘서 다르면 어느 줄인지 그대로 보인다 */
  tables: () => ({
    riftScale: Array.from({ length: RIFT_MAX }, (_, i) => JSON.stringify([0, 1, 2].map((t) => riftScale(i + 1, t)))),
    xpNeed: Array.from({ length: 30 }, (_, i) => xpNeed(i + 1)),
  }),
  /** 시드 하나의 맵: 모든 지역 + 시련 넷(자리까지) + 투기장 맵 × 인원 배율 */
  maps: (seed: number) => [
    ...[...GO, ...[0, 1, 2, 3].map((a) => riftId(seed % 50, a))].map((id) => {
      const m = buildAreaMap(seed, id)
      return `지역 ${id}:${mapHash(m, areaLayout(id, m))}`
    }),
    ...MAP_LIST.flatMap((d) => ([1, 2, 4] as const).map((k) => `${d.id}×${k}:${mapHash(buildMap(d.id, k, seed))}`)),
  ],
  trace: (seed: number, ticks: number, rift: number, tier: number) => run(seed, ticks, rift, tier).hashes,
  /** 갈린 해시 번호 k 까지 다시 돌려 그때의 판 (이벤트는 뺀다 — 해시와 같게) */
  stateAt: (seed: number, k: number, rift: number, tier: number) => {
    const { events: _e, evSpans: _s, ...rest } = run(seed, (k + 1) * EVERY, rift, tier).s
    return JSON.stringify(rest)
  },
}
