// 혼자 하는 판을 화면 없이 빠르게 많이 돌린다 (2026-12-23 방송 중 다운): 판마다 새 던전 시드 · 캐릭터 · 레벨 · 난이도로 10분치(3만 6천 틱)를
// 사람 손놀림 비슷한 봇 + 아무 명령 + 문 · 포털 · 지역 옮기기 + 후원 이벤트로 돌리며 예외 · NaN · 오래 걸린 틱 · 끝없이 느는 것을 찾는다.
//   npx esbuild tools/simsoak.ts --bundle --platform=node --format=esm --outfile=.frames/soak/sim.mjs && node .frames/soak/sim.mjs <첫 시드> <판 수> [틱]
import { botInput, makeBot } from '../src/core/bot'
import { DONATE_EVENTS } from '../src/core/donate'
import { BTN_USE, CMD_DONATE, CMD_DONATE_HI, type Input } from '../src/core/input'
import { makeRng, rand, randInt } from '../src/core/rng'
import { areaView, createState, hashState, step, warpPlayer } from '../src/core/sim'
import { AREAS, areaLayout, buildAreaMap } from '../src/core/world'
import type { GameMap } from '../src/core/map'
import { ALL_CHARS, fuzzInput, hopSpot, invariants, richSheet } from '../tests/_fuzz'

const [first = 1, count = 10, ticks = 36000] = process.argv.slice(2).map(Number)
const GO = AREAS.filter((a) => !a.retired).map((a) => a.id)
for (let seed = first; seed < first + count; seed++) {
  const r = makeRng(seed * 7919)
  const chars = [0, 1, 2, 3].map(() => ALL_CHARS[randInt(r, 0, ALL_CHARS.length)])
  const lv = rand(r) < 0.5 ? 1 : randInt(r, 2, 31), act = lv < 8 ? 0 : lv < 15 ? 1 : lv < 22 ? 2 : 4, tier = lv >= 30 ? randInt(r, 0, 3) : 0
  const maps = new Map<number, GameMap>()
  let slowMap = 0
  const mapOf = (id: number): GameMap => {
    let m = maps.get(id)
    if (!m) { const t = performance.now(); maps.set(id, (m = buildAreaMap(seed, id))); slowMap = Math.max(slowMap, performance.now() - t) }
    return m
  }
  const donGap = [0, 1200, 300, 60][randInt(r, 0, 4)], noise = [0, 0.01, 0.1][randInt(r, 0, 3)], hop = [600, 2400, 7200][randInt(r, 0, 3)]
  const tag = `시드 ${seed} ${chars[0]} Lv${lv} 난이도${tier} 후원${donGap} 잡음${noise} 이동${hop}`
  let s, t = 0
  const max = { mon: 0, drop: 0, shot: 0, ev: 0, ms: 0, msAt: '' }
  try {
    s = createState({ seed, chars, tier, deathRule: 0, mode: 'dungeon', targetKills: 0, sheets: chars.map((c, i) => (lv === 1 ? undefined : richSheet(c, lv, act, seed + i))), follow: [-1, 0, 0, 0] } as Parameters<typeof createState>[0], mapOf)
    const bots = chars.map((_, i) => makeBot(seed + i * 7919))
    let use = 0, don = 0
    for (; t < ticks; t++) {
      if (t % hop === hop - 1) {
        // 문 앞에 서서 F · 가끔 먼 지역으로 · 가끔 NPC 곁
        const p = s.players[0], k = rand(r)
        if (k < 0.6 && AREAS[p.area]) { const ex = areaLayout(p.area, mapOf(p.area)).exits; if (ex.length) { const e = ex[randInt(r, 0, ex.length)]; p.x = e.x; p.y = e.y; p.exitLock = 0; use = 40 } }
        else if (k < 0.8) warpPlayer(s, mapOf, 0, GO[randInt(r, 0, GO.length)])
        else hopSpot(s, mapOf, r, 0)
      }
      const inputs: Input[] = s.players.map((p, i) => (p.left ? fuzzInput(r, 0) : botInput(areaView(s!, p.area), mapOf(p.area), i, bots[i], 'normal')))
      if (rand(r) < noise) inputs[0] = fuzzInput(r, 0.6)
      if (use-- > 0) inputs[0] = { ...inputs[0], mx: 0, my: 0, buttons: use % 10 < 5 ? BTN_USE : 0 }
      if (donGap && t % donGap === donGap - 1) {
        const id = DONATE_EVENTS[randInt(r, 0, DONATE_EVENTS.length)].id, seq = don++ % 16
        inputs[0] = { ...inputs[0], cmd: id < 16 ? CMD_DONATE : CMD_DONATE_HI, arg: (id & 15) | (seq << 4) }
      }
      const t0 = performance.now()
      step(s, mapOf, inputs)
      const ms = performance.now() - t0
      if (ms > max.ms) { max.ms = ms; max.msAt = `${t}/지역${s.players[0].area}` }
      if (t % 60 === 0) {
        const v = areaView(s, s.players[0].area)
        max.mon = Math.max(max.mon, v.monsters.length); max.drop = Math.max(max.drop, v.drops.length); max.shot = Math.max(max.shot, (v as unknown as { bullets?: unknown[] }).bullets?.length ?? 0); max.ev = Math.max(max.ev, s.events.length)
      }
      if (t % 600 === 0) { const bad = invariants(s); if (bad.length) { console.log(`!!! 불변식 ${tag} 틱 ${t}: ${bad.slice(0, 5).join(' · ')}`); break } }
      if (s.phase === 'over') { console.log(`!!! 판이 끝남 ${tag} 틱 ${t}`); break }
    }
    console.log(`ok ${tag} 틱${t} 막Lv${s.players[0].level} 몹${max.mon} 템${max.drop} 탄${max.shot} 이벤트${max.ev} 최악틱 ${max.ms.toFixed(0)}ms@${max.msAt} 맵 ${slowMap.toFixed(0)}ms 글 ${(JSON.stringify(s).length / 1e6).toFixed(1)}MB ${hashState(s)}`)
  } catch (e) {
    console.log(`!!! 예외 ${tag} 틱 ${t}: ${(e as Error).stack?.split('\n').slice(0, 5).join(' | ')}`)
  }
}
