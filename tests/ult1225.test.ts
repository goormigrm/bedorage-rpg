// 궁극기 열둘 (2026-12-25 사용자: "궁극기는 버프보다는 광역기나 이펙트가 화려한 움직임이 들어가는 궁극기로"):
// 모두 둘레의 떼를 직접 친다 · 몸의 자리는 옮기지 않는다 · 끝나면 공연이 풀린다 · 같은 입력이면 같은 판.
import { describe, expect, it } from 'vitest'
import { BTN_FIRE, BTN_ULT, Input } from '../src/core/input'
import { TILE, TILE_FLOOR, buildMap } from '../src/core/map'
import { makeMonster } from '../src/core/dungeon'
import { createState, hashState, step } from '../src/core/sim'
import { CharacterId, PLAYABLE } from '../src/core/characters'
import { CHAR_SKILLS, FX_KENWANG, FX_SHOW, FX_WHIRL, SHOW, ULT_NODE } from '../src/core/skills'
import { COUNTDOWN_TICKS, GameState, MS_RECOVER } from '../src/core/state'

const inp = (buttons = 0): Input => ({ mx: 0, my: 0, aim: 0, buttons, char: 0, aimDist: 25 })

function play(c: CharacterId, mode: 'dungeon' | 'arena', ticks: number, rank = 1): { s: GameState; hurt: number[]; shows: number; moved: number } {
  const map = buildMap(mode === 'arena' ? 'yard' : 'crypt', 1, 7)
  const s = createState({ area: 4, seed: 7, chars: mode === 'arena' ? [c, 'dangun'] : [c], noMonsters: true, mode, targetKills: 9 }, map)
  const all = (b = 0) => s.players.map((_, i) => inp(i === 0 ? b : 0))
  for (let i = 0; i < COUNTDOWN_TICKS + 1; i++) step(s, map, all())
  const p = s.players[0]
  // 둘레 6칸이 빈 곳
  find: for (let ty = 8; ty < map.h - 8; ty++)
    for (let tx = 8; tx < map.w - 8; tx++) {
      let ok = true
      for (let dx = -5; dx <= 5 && ok; dx++) for (let dy = -5; dy <= 5 && ok; dy++) ok = map.tiles[(ty + dy) * map.w + tx + dx] === TILE_FLOOR
      if (!ok) continue
      p.x = tx * TILE + 16
      p.y = ty * TILE + 16
      break find
    }
  p.build.r[ULT_NODE] = rank
  // 떼: 앞뒤 옆 (멈춰 선 괴물)
  const ms = mode === 'arena' ? [] : [[2, 0], [2.5, 1], [-2, 0], [0, 2], [0, -2]].map(([dx, dy], k) => {
    const m = makeMonster(s, 0, p.x + dx * TILE, p.y + dy * TILE, 900 + k, 1)
    m.hp = m.maxHp = 1e6
    m.st = MS_RECOVER
    m.t = 99999
    s.monsters.push(m)
    return m
  })
  if (mode === 'arena') {
    s.players[1].x = p.x + 2 * TILE
    s.players[1].y = p.y
    s.players[1].hp = s.players[1].maxHp = 1e6
    s.players[1].invuln = 0
  }
  p.hp = p.maxHp = 1e6
  p.cd[2] = 0
  const x0 = p.x
  const y0 = p.y
  let shows = 0
  for (let t = 0; t < ticks; t++) {
    step(s, map, all(t === 0 ? BTN_ULT : 0))
    shows += s.events.filter((e) => e.type === 'show').length
  }
  return { s, hurt: mode === 'arena' ? [s.players[1].maxHp - s.players[1].hp] : ms.map((m) => m.maxHp - m.hp), shows, moved: Math.abs(p.x - x0) + Math.abs(p.y - y0) }
}

describe('궁극기 열둘 — 광역 · 움직임', () => {
  for (const c of PLAYABLE)
    it(`${c} ${CHAR_SKILLS[c][2]}: 떼를 직접 치고, 자리는 그대로, 끝나면 풀린다`, () => {
      const r = play(c, 'dungeon', 760)
      // 다섯 마리 중 적어도 앞의 둘은 크게 · 합쳐서 1500 넘게 (앞만 치는 것은 앙코르 · 천사의 한 발뿐)
      expect(r.hurt[0]).toBeGreaterThan(400)
      expect(r.hurt.reduce((a, b) => a + b, 0)).toBeGreaterThan(1500)
      if (c !== 'tongdak') expect(r.hurt.every((d) => d > 0)).toBe(true)
      expect(r.shows).toBeGreaterThan(0)
      expect(r.moved).toBe(0)
      const p = r.s.players[0]
      expect([p.fx[FX_SHOW], p.fx[FX_WHIRL], p.fx[FX_KENWANG]]).toEqual([0, 0, 0])
    })

  it('랭크가 오르면 더 아프다 (열둘 모두)', () => {
    for (const c of PLAYABLE) {
      const sum = (rank: number) => play(c, 'dungeon', 760, rank).hurt.reduce((a, b) => a + b, 0)
      expect(sum(4), c).toBeGreaterThan(sum(1) * 1.25)
    }
  })

  it('같은 입력이면 같은 판', () => {
    for (const c of PLAYABLE) expect(hashState(play(c, 'dungeon', 200).s), c).toBe(hashState(play(c, 'dungeon', 200).s))
  })

  it('투기장: 눈앞의 적을 치되 한 번에 끝내지는 않는다', () => {
    for (const c of PLAYABLE) {
      if (c === 'dangun') continue // 투기장의 무대는 느리게만 한다
      const [d] = play(c, 'arena', 760).hurt
      expect(d, c).toBeGreaterThan(60)
      expect(d, c).toBeLessThan(720) // 주방 대참사 700 (예전 그대로)
    }
  })

  it('아홉 목숨: 그동안 무적이고 쏘지 못한다', () => {
    const map = buildMap('crypt', 1, 7)
    const s = createState({ area: 4, seed: 7, chars: ['oknyang'], noMonsters: true, mode: 'dungeon' }, map)
    for (let i = 0; i < COUNTDOWN_TICKS + 1; i++) step(s, map, [inp()])
    const p = s.players[0]
    p.cd[2] = 0
    step(s, map, [inp(BTN_ULT)])
    for (let t = 0; t < SHOW.ninelives!.t - 1; t++) {
      step(s, map, [inp(BTN_FIRE)])
      expect(p.invuln).toBeGreaterThan(0)
      expect(s.bullets.length).toBe(0)
    }
    let shot = false
    for (let t = 0; t < 3; t++) {
      step(s, map, [inp(BTN_FIRE)])
      shot ||= s.events.some((e) => e.type === 'fire')
    }
    expect(shot).toBe(true)
  })
})
