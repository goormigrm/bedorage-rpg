// 봇 자리의 캐릭터 기록 (2026-09-20 사용자: "봇은 1레벨에 아이템 없을 때부터 시작인가?
// 방장의 레벨과 템 수준에 맞게 봇도 생성되게 해 줘 — 안 그러면 하다가 중간에 끄고 다시 할 때 봇들이 너무 약해").
//
// 전에는 `{ ...emptySheet(), level }` 이라 **레벨만** 방장과 같고 장비 · 스킬 · 능력치는 맨몸이었다.
// 이제 그 레벨짜리 한 벌을 굴려 입히고, 스킬 트리와 능력치도 레벨만큼 찍는다 (계측 도구 tools/campaign.ts 와 같은 방식).
//
// **모두의 계산이 같아야 한다**(락스텝): 방 시드 · 방장 레벨 · 자리 번호로만 정한다 — 내 세이브를 섞지 않는다.

import { ATTR_REC, CHARACTERS, CharacterId } from './characters'
import { WEAPONS } from './weapons'
import {
  AFFIXES, Item, LEVEL_CAP, MASTERY_CAP, SLOT_AMULET, SLOT_ARMOR, SLOT_COUNT, SLOT_HELM, SLOT_RING, SLOT_WEAPON, ST_CDR, ST_CRIT, ST_DMG, ST_DR, ST_HP, ST_RATE, ST_SPEED, Sheet, WEAPON_IDS,
  attrFree, emptySheet, masteryFree, rollItem,
} from './items'
import { CMD_ATTR, CMD_SKILL_UP } from './input'
import { makeRng } from './rng'
import { Build, MAX_RANK, ULT_NODE, defaultBuild, freePoints, sanitizeBuild, spentPoints } from './skills'
import { QUESTS, questPoints } from './world'

/** 그 레벨짜리 한 벌 (마법 등급 이상 — 사람도 이쯤이면 주워 갈아입는다) · 게임 중 봇 · 용병이 처지면 다시 굴린다(sim gainXp) */
export function gear(char: CharacterId, level: number, seed: number): (Item | null)[] {
  const rng = makeRng(seed * 131 + level * 7)
  const out: (Item | null)[] = []
  for (let slot = 0; slot < SLOT_COUNT; slot++) out.push(rollItem(rng, 900000 + slot, level, CHARACTERS[char].weapon, 'elite', 0, 1, slot))
  return out
}

/** 봇이 스킬 포인트를 찍는 차례: 칸 스킬 · 궁극기 · 트리 스킬 · 패시브 */
const BOT_ORDER = [0, 1, ULT_NODE, 2, 3, 6, 7, 8, 9]

/**
 * 봇이 다음에 올릴 스킬 칸 (없으면 -1): 차례(BOT_ORDER) 가운데 랭크가 가장 낮은 칸 — 같으면 앞 칸.
 * 판을 시작할 때(build)와 **게임 중 레벨이 올랐을 때**(session botFor — 2026-10-09 사용자: "봇들도 나의 레벨과 맞춰지는데 그 레벨에 맞게
 * 능력치 분배 및 스킬 레벨도 올라가게 되어 있어?" — 예전에는 게임 중 레벨업의 스킬 포인트를 남겨 두었다) 같은 차례를 쓴다
 */
export function botSkillNext(b: Build): number {
  let best = -1
  for (const n of BOT_ORDER) if (b.r[n] < MAX_RANK && (best < 0 || b.r[n] < b.r[best])) best = n
  return best
}

/** 스킬 포인트: 트리 스킬 둘을 열고 남김없이 (botSkillNext 차례로) */
function build(level: number, bonus: number): Sheet['build'] {
  const b = defaultBuild()
  for (const n of [2, 3]) if (b.r[n] === 0) b.r[n] = 1
  let guard = 0
  while (freePoints(level, b, bonus) > 0 && guard++ < 500) {
    const n = botSkillNext(b)
    if (n < 0) break
    b.r[n]++
  }
  return b
}

/** 숙련 점수: 네 줄에 고르게 (sim.ts autoMastery 와 같다 — 가장 적은 줄부터, 같으면 앞 줄) */
function masteryOf(mlv: number): number[] {
  const mst = [0, 0, 0, 0]
  for (let n = Math.min(mlv, MASTERY_CAP * 4); n > 0; n--) {
    let k = -1
    for (let i = 0; i < 4; i++) if (mst[i] < MASTERY_CAP && (k < 0 || mst[i] < mst[k])) k = i
    if (k < 0) break
    mst[k]++
  }
  return mst
}

/** 능력치: 캐릭터 추천대로 6:4 (사람이 C 창에서 "추천대로" 를 누른 셈 — sim.ts autoAttr 과 같다) */
function attrOf(char: CharacterId, level: number): number[] {
  const [a, b] = ATTR_REC[char]
  const out = [0, 0, 0, 0]
  for (let n = attrFree(level, out); n > 0; n--) {
    if (out[a] * 4 <= out[b] * 6) out[a]++
    else out[b]++
  }
  return out
}

/**
 * 방장의 **템 수준** — 낀 것들의 평균 아이템 레벨. 세 칸도 안 끼고 있으면 그냥 레벨로 본다.
 * (레벨만 보면 "장비를 갈아입지 않은 방장" 곁에 봇만 좋은 걸 입고 서 있게 된다)
 */
export function gearLevelOf(s: { level: number; equip: (Item | null)[] } | undefined): number {
  if (!s) return 1
  const on = (s.equip ?? []).filter((e): e is Item => !!e)
  if (on.length < 3) return Math.max(1, Math.floor(s.level))
  return Math.max(1, Math.round(on.reduce((a, e) => a + e.ilvl, 0) / on.length))
}

/**
 * 봇 한 명의 기록. level · ilvl · quests · questBonus · mlv 는 **방장**의 것을 쓴다 — 모두가 같은 값을 넣어야 판이 어긋나지 않는다.
 * seed 는 방 시드에 자리 번호를 섞은 값 (자리마다 다른 한 벌). mlv = 방장의 숙련 레벨(레벨 30 뒤) — 봇도 그만큼 고르게 나눠 든다
 */
export function botSheet(char: CharacterId, level: number, ilvl: number, seed: number, quests: number[] = [], questBonus = 0, mlv = 0): Sheet {
  const lv = Math.max(1, Math.floor(level))
  const m = lv >= LEVEL_CAP ? Math.max(0, Math.floor(mlv)) : 0
  return { ...emptySheet(), level: lv, equip: gear(char, Math.max(1, Math.floor(ilvl)), seed), build: build(lv, questBonus), attr: attrOf(char, lv), quests: [...quests], spx: Math.max(0, questBonus - questPoints(quests)), mlv: m, mst: masteryOf(m) }
}

/**
 * 게임 중 봇 자리가 쓸 명령 하나 (없으면 null) — 레벨이 오르면 포인트를 스스로 쓴다: 능력치는 추천대로(CMD_ATTR 10) ·
 * 스킬은 판을 시작할 때와 같은 차례로(CMD_SKILL_UP — botSkillNext) · 숙련은 고르게(CMD_ATTR 11). 명령으로 보내 모두의 sim 이 같게 (session botFor)
 */
export function botSpendCmd(p: { level: number; attr: number[]; build: Build; spBonus: number; mlv: number; mst: number[] }): { cmd: number; arg: number } | null {
  if (attrFree(p.level, p.attr) > 0) return { cmd: CMD_ATTR, arg: 10 }
  if (freePoints(p.level, p.build, p.spBonus) > 0) {
    const n = botSkillNext(p.build)
    if (n >= 0) return { cmd: CMD_SKILL_UP, arg: n }
  }
  if (masteryFree(p.mlv, p.mst) > 0) return { cmd: CMD_ATTR, arg: 11 }
  return null
}

/** "레벨 맞춤" 의 장비 한 벌: 모두 같은 희귀 Lv30 — 옵션도 똑같이 굴린 정도의 85% (무기 종류만 제 것) */
const EVEN_KIT: { slot: number; bt?: number; aff: number[] }[] = [
  { slot: SLOT_WEAPON, aff: [ST_DMG, ST_RATE, ST_CRIT] },
  { slot: SLOT_HELM, bt: 1, aff: [ST_DR, ST_HP, ST_CRIT] },
  { slot: SLOT_ARMOR, bt: 1, aff: [ST_HP, ST_DR, ST_SPEED] },
  { slot: SLOT_RING, bt: 0, aff: [ST_DMG, ST_HP, ST_RATE] },
  { slot: SLOT_AMULET, bt: 1, aff: [ST_SPEED, ST_HP, ST_CDR] },
]
/** 보통을 다 깬 Lv30 의 퀘스트 스킬 포인트 */
const EVEN_SP = questPoints(QUESTS.map(() => 3))

/**
 * 투기장 **레벨 맞춤** (2026-12-22 사용자 "너의 권고대로 다 진행해" — I1): 새로 온 시청자(Lv1)와 키운 사람(Lv30)이 붙으면 0승 23패라
 * 싸움이 안 됐다. 모두 Lv30 · 같은 장비 한 벌 · 추천 능력치로 붙는다 — 스킬은 **자기가 찍은 것** 그대로이고, 모자란 포인트만 봇 차례로 채운다
 * (처음 온 사람도 트리 스킬 넷을 쓴다). 무기 종류(소총 · 석궁 …)도 끼고 있던 것 그대로.
 * 가방 · 보관함은 비운다(판 안에서 제 장비로 갈아 끼지 못하게). `even` 표가 있으면 어떤 길로도 저장되지 않는다(save.ts commitSheet).
 * 같은 기록에서 모두가 같은 답을 낸다(락스텝) · 다시 하기로 한 번 더 거쳐도 같다
 */
export function evenSheet(s: Sheet | undefined, char: CharacterId): Sheet {
  const own = s ?? emptySheet()
  const b = sanitizeBuild(own.build)
  for (const n of [2, 3]) if (b.r[n] === 0 && freePoints(LEVEL_CAP, b, EVEN_SP) > 0) b.r[n] = 1
  while (freePoints(LEVEL_CAP, b, EVEN_SP) > 0) {
    const n = botSkillNext(b)
    if (n < 0) break
    b.r[n]++
  }
  // 안 고른 변형은 첫째로 (판 안에서 고를 틈이 없다)
  for (let n = 0; n <= ULT_NODE; n++) {
    if (b.r[n] >= 3 && !b.m3[n]) b.m3[n] = 1
    if (b.r[n] >= MAX_RANK && !b.m5[n]) b.m5[n] = 1
  }
  const base = CHARACTERS[char].weapon
  const held = own.equip[SLOT_WEAPON]
  const wt = held && WEAPONS[WEAPON_IDS[held.wt]]?.family === WEAPONS[base].family ? held.wt : WEAPON_IDS.indexOf(base)
  const equip = EVEN_KIT.map(
    (k): Item => ({
      uid: 900000 + k.slot,
      slot: k.slot,
      wt: k.slot === SLOT_WEAPON ? wt : -1,
      rarity: 2,
      ilvl: LEVEL_CAP,
      aff: k.aff.flatMap((i) => [i, Math.round((AFFIXES[i].base + AFFIXES[i].per * LEVEL_CAP) * 0.85)]),
      ...(k.bt !== undefined ? { bt: k.bt } : {}),
    }),
  )
  return { ...emptySheet(), level: LEVEL_CAP, gold: own.gold, stats: own.stats, equip, build: b, attr: attrOf(char, LEVEL_CAP), spx: spentPoints(b) - (LEVEL_CAP - 1), even: 1 }
}
