// HD 지역 모습표 (2026-12-23 그래픽 전환). 열쇠 = 분위기(d 🌙 · b ☀) + 맵 id — 모든 맵이 두 분위기 다 있다 (tests/skin.test.ts).

import type { GrassLook } from './grass'
import type { GroundLook } from './ground'
import { HD_BRIGHT } from './lookBright'
import type { MasonLook } from './mason'
import type { KitLook, Pick } from './place'

export interface HdLook {
  ground: GroundLook
  /** 섞기: 풀 많기 · 물웅덩이 · 길 (0 ~ 1) */
  splat: { grass: number; wet: number; road: number }
  /** 벽 너머 땅은 어둠에 묻힌다 (굴 · 실내) */
  indoor?: boolean
  grass?: GrassLook
  kit: KitLook
  /** 이어 지은 벽 (실내) — 있으면 kit.wall 은 비워 둔다 */
  mason?: MasonLook
  /** 하늘(위) · 지평선 · 땅에서 튄 빛 색 + 세기 — 주변광(IBL)을 이 색으로 굽는다 */
  env: { top: number; horizon: number; ground: number; sun: number; k: number }
  /** 달 · 해 */
  sun: { color: number; k: number }
  /** 시야 밖 색 · 진하기 (전에는 거의 검정 0.86 이라 화면 대부분이 빈 검정이었다) */
  fog: { color: number; alpha: number; far: number }
}

const env = (top: number, horizon: number, ground: number, sun: number, k = 1): HdLook['env'] => ({ top, horizon, ground, sun, k })
const FIRE = 0xff8a3a

// ---------------------------------------------------------------- 🌙 소품 (이름 = tools/art/kit.json)
const rockA: Pick = { n: 'd_rock_a', p: 4, s: [0.85, 1.25], sink: 0.12 }
const rockB: Pick = { n: 'd_rock_b', p: 4, s: [0.8, 1.15], sink: 0.1 }
const rockC: Pick = { n: 'd_rock_c', p: 0.8, s: [0.8, 1.1], sink: 0.1 }
const bones: Pick = { n: 'd_bones', p: 0.007, s: [0.55, 0.85], sink: 0.04, flat: true }
const brazier: Pick = { n: 'd_brazier', p: 1, s: [0.95, 1.05], flame: [0.86, 0.62], light: [1.3, FIRE] }
const candles: Pick = { n: 'd_candles', p: 0.02, s: [0.8, 1], wall: true, flame: [1.36, 0.2, 0xff9a3a], light: [1.6, 0xffa050] }
const rubble: Pick = { n: 'd_grate', p: 2, s: [0.75, 0.95] }
const barrel: Pick = { n: 'd_barrel', p: 3, s: [0.85, 1], face: true }
const pillar: Pick = { n: 'd_pillar_a', p: 0.09, s: [0.95, 1.05] }

const TOWN: Omit<HdLook, 'env' | 'sun' | 'fog'> = {
  ground: { set: 'd_town', tile: [3.0, 2.8, 2.6, 2.8], rough: [0.92, 0.95, 0.75, 0.9] },
  splat: { grass: 0.55, wet: 0.3, road: 0.95 },
  grass: { n: 5, h: 0.24, root: 0x2a2816, tip: 0x7a7444, dry: 0xa08a58 },
  kit: {
    wall: [{ n: 'd_palis', p: 1, s: [1.02, 1.1], face: true }],
    crate: [barrel, { n: 'd_sacks', p: 2, s: [0.85, 0.95] }],
    yard: { n: 'd_lamp', p: 1, s: [0.95, 1], light: [2.05, 0xffb060] },
    prop: [{ n: 'd_sacks', p: 0.05, s: [0.65, 0.85], wall: true }, { ...barrel, p: 0.05, s: [0.7, 0.9], wall: true }, { n: 'd_cart', p: 0.015, s: [0.8, 0.9], wall: true }, { ...brazier, p: 0.02, wall: true, s: [0.8, 0.9] }],
    block: [{ n: 'd_house_a', p: 1, s: [1, 1] }, { n: 'd_tent', p: 1, s: [1, 1] }, { n: 'd_house_b', p: 1, s: [1, 1] }, { n: 'd_stall', p: 1, s: [1, 1] }],
    out: { n: 90, list: [{ n: 'd_tree_a', p: 3, s: [0.8, 1.3] }, { n: 'd_pine', p: 3, s: [0.8, 1.3] }, rockB] },
  },
}
const town = (e: HdLook['env'], sun: number, fog: number, over: Partial<HdLook> = {}): HdLook => ({ ...TOWN, env: e, sun: { color: sun, k: 2.6 }, fog: { color: fog, alpha: 0.3, far: 60 }, ...over })

const hell = (o: { sun: number; fog: number; wet?: number; kit: KitLook; mason?: MasonLook; k?: number; indoor?: boolean }): HdLook => ({
  ground: { set: 'd_hell', tile: [3.2, 3.4, 2.4, 3.0], rough: [0.9, 0.8, 0.7, 0.85], pool: { color: 0xff4a0a, glow: 2.4 } },
  splat: { grass: 0.6, wet: o.wet ?? 0.75, road: 0.9 },
  kit: o.kit,
  mason: o.mason,
  indoor: o.indoor,
  env: env(0x2a1018, 0xa83a18, 0x4a1408, 0xff9a5a, o.k ?? 0.8),
  sun: { color: o.sun, k: 2.0 },
  fog: { color: o.fog, alpha: 0.72, far: 46 },
})

export const HD: Record<string, HdLook> = {
  // ================================================================ 🌙 1막 무너진 성당
  d_town1: town(env(0x2c4070, 0x7088b8, 0x241c14, 0xa8c0ff), 0x9db4e8, 0x203050),
  d_fields: {
    ground: { set: 'd_fields', tile: [3.2, 2.6, 3.4, 2.8], rough: [0.92, 0.95, 0.78, 0.9] },
    splat: { grass: 0.95, wet: 0.35, road: 0.92 },
    grass: { n: 13, h: 0.36, root: 0x1c2612, tip: 0x5f7436, dry: 0x9a8a58 },
    kit: {
      wall: [rockA, rockB, rockC, { n: 'd_wall_a', p: 2.4, s: [0.85, 1], face: true }],
      over: [{ n: 'd_tree_a', p: 0.09, s: [0.75, 1.15] }, { n: 'd_tree_b', p: 0.04, s: [0.8, 1.1] }],
      crate: [barrel, { n: 'd_cart', p: 2, s: [0.9, 1] }, { n: 'd_rock_a', p: 2, s: [0.65, 0.75], sink: 0.08 }],
      prop: [{ n: 'd_tomb_a', p: 0.014, s: [0.8, 1.05], face: true, sink: 0.05 }, { n: 'd_tomb_b', p: 0.009, s: [0.8, 1.05], face: true, sink: 0.05 }, bones, { ...brazier, p: 0.004, wall: true }],
      big: [{ n: 'd_mauso', p: 1, s: [1, 1] }],
      out: { n: 130, list: [{ n: 'd_tree_a', p: 4, s: [0.8, 1.4] }, rockA, rockB] },
    },
    env: env(0x2a3d66, 0x5f78a8, 0x1a1712, 0x9db8ff),
    sun: { color: 0x9db4e8, k: 2.6 },
    fog: { color: 0x192847, alpha: 0.7, far: 50 },
  },
  d_cave: {
    indoor: true,
    ground: { set: 'd_cave', tile: [3.2, 2.4, 2.6, 2.8], rough: [0.85, 0.7, 0.85, 0.8] },
    splat: { grass: 0.5, wet: 0.8, road: 0.6 },
    kit: {
      wall: [{ ...rockA, s: [1.05, 1.5] }, { ...rockB, s: [1.0, 1.4] }, { n: 'd_stalag_a', p: 5, s: [0.9, 1.3], sink: 0.08 }],
      over: [{ n: 'd_support', p: 0.03, s: [0.95, 1.1], face: true }, { n: 'd_crystal', p: 0.05, s: [0.8, 1.2], light: [1.6, 0x4a9aff] }],
      crate: [{ n: 'd_minecart', p: 3, s: [0.85, 0.95] }, { ...rockA, p: 2, s: [0.65, 0.75] }, barrel],
      prop: [bones, { n: 'd_shroom', p: 0.012, s: [0.5, 0.9], wall: true, light: [0.7, 0x3ad8c0] }, { ...brazier, p: 0.012, wall: true }],
      out: { n: 60, list: [{ ...rockA, s: [1.2, 2] }, { n: 'd_stalag_a', p: 3, s: [1, 1.8] }] },
    },
    env: env(0x16202c, 0x2c3c4c, 0x120f0c, 0x7aa0c8, 0.7),
    sun: { color: 0x8aa8d0, k: 1.3 },
    fog: { color: 0x0f1522, alpha: 0.82, far: 40 },
  },
  d_cathedral: {
    ground: { set: 'd_cathedral', tile: [2.6, 2.4, 2.2, 2.6], rough: [0.7, 0.55, 0.45, 0.85] },
    splat: { grass: 0.5, wet: 0.25, road: 0.9 },
    mason: { set: 'd_cap', h: 2.4, tile: 2.4, pier: 4, capColor: 0xb8b8c0 },
    kit: {
      wall: [], over: [pillar],
      crate: [{ n: 'd_pew', p: 4, s: [0.85, 0.95], face: true }, { n: 'd_statue', p: 1.4, s: [0.8, 0.95], face: true }, { n: 'd_pillar_b', p: 2, s: [0.8, 0.95] }, { n: 'd_altar', p: 1, s: [0.9, 1], face: true, light: [1.5, 0xffa050] }],
      prop: [candles, bones, { n: 'd_urn', p: 0.012, s: [0.6, 0.8], wall: true }],
    },
    env: env(0x1c2438, 0x4a4a60, 0x1a1612, 0xa0b0ff, 0.7),
    sun: { color: 0x9aaee0, k: 1.5 },
    fog: { color: 0x13172a, alpha: 0.78, far: 44 },
  },
  d_crypt: {
    ground: { set: 'd_crypt', tile: [2.8, 2.4, 2.6, 2.8], rough: [0.72, 0.75, 0.6, 0.9] },
    splat: { grass: 0.7, wet: 0.7, road: 0.7 },
    mason: { set: 'd_crypt', cap: 'd_cap', h: 1.9, tile: 2.2, pier: 5, capColor: 0x8a9690 },
    kit: {
      wall: [], over: [{ ...pillar, p: 0.05, s: [0.72, 0.78] }],
      crate: [{ n: 'd_sarco', p: 5, s: [0.85, 0.95], face: true }, { n: 'd_urn', p: 1.5, s: [0.95, 1.1] }],
      prop: [{ ...bones, p: 0.02 }, candles, { n: 'd_urn', p: 0.02, s: [0.55, 0.8], wall: true }],
    },
    env: env(0x14202a, 0x2c4048, 0x10120e, 0x80b0c8, 0.65),
    sun: { color: 0x86a8c8, k: 1.2 },
    fog: { color: 0x0d1519, alpha: 0.82, far: 40 },
  },
  d_butchery: {
    ground: { set: 'd_butchery', tile: [2.2, 2.6, 2.4, 2.6], rough: [0.7, 0.6, 0.8, 0.75], pool: { color: 0x2a0303, glow: 0 } },
    splat: { grass: 0.6, wet: 0.7, road: 0.8 },
    mason: { set: 'd_brick', cap: 'd_cap', h: 2.0, tile: 2.2, pier: 4, capColor: 0x8a7a74, color: 0xb8a8a0 },
    kit: {
      wall: [], over: [],
      crate: [{ n: 'd_block', p: 4, s: [0.9, 1], face: true }, { n: 'd_cage', p: 2, s: [0.85, 0.95] }, { n: 'd_rack', p: 2, s: [0.85, 0.95], face: true }, barrel, { n: 'd_sacks', p: 1.5, s: [0.8, 0.95] }],
      prop: [{ ...bones, p: 0.024 }, { ...brazier, p: 0.012, wall: true, s: [0.75, 0.85] }],
    },
    env: env(0x20100e, 0x5a2a1c, 0x1c0c08, 0xff9a70, 0.7),
    sun: { color: 0xd8a088, k: 1.2 },
    fog: { color: 0x190a08, alpha: 0.8, far: 40 },
  },
  // ================================================================ 🌙 2막 숲
  d_town2: town(env(0x20384a, 0x5a8088, 0x1c1e14, 0xa8d8e0), 0x9cc4d0, 0x183438, {
    ground: { set: 'd_forest', tile: [3.0, 2.8, 2.6, 2.8], rough: [0.92, 0.9, 0.85, 0.9] },
    grass: { n: 8, h: 0.3, root: 0x16240e, tip: 0x56763a, dry: 0x7a8450 },
  }),
  d_forest: {
    ground: { set: 'd_forest', tile: [3.0, 3.0, 2.6, 2.8], rough: [0.92, 0.85, 0.85, 0.9] },
    splat: { grass: 0.9, wet: 0.5, road: 0.85 },
    grass: { n: 14, h: 0.4, root: 0x10200c, tip: 0x4a7034, dry: 0x6a7a44 },
    kit: {
      wall: [{ n: 'd_pine', p: 6, s: [0.85, 1.25] }, { n: 'd_tree_c', p: 3, s: [0.8, 1.1] }, { n: 'd_tree_a', p: 1.5, s: [0.9, 1.2] }, rockA],
      over: [{ n: 'd_root', p: 0.12, s: [0.7, 1] }],
      crate: [{ n: 'd_log', p: 4, s: [0.85, 0.95] }, { n: 'd_rock_a', p: 2, s: [0.65, 0.75], sink: 0.08 }, { n: 'd_tree_b', p: 2, s: [0.75, 0.9] }],
      prop: [{ n: 'd_shroom', p: 0.012, s: [0.5, 1], light: [0.8, 0x3ad8c0] }, bones],
      big: [{ n: 'd_trunk', p: 1, s: [1, 1] }, { n: 'd_hut', p: 1, s: [1, 1], light: [1.2, FIRE] }],
      out: { n: 220, list: [{ n: 'd_pine', p: 5, s: [1, 1.7] }, { n: 'd_tree_c', p: 2, s: [1, 1.4] }] },
    },
    env: env(0x1c3440, 0x4a7078, 0x14180e, 0x9ad0d8, 0.95),
    sun: { color: 0x9cc8d8, k: 2.3 },
    fog: { color: 0x152e32, alpha: 0.74, far: 44 },
  },
  d_swamp: {
    ground: { set: 'd_swamp', tile: [3.0, 2.8, 2.8, 2.8], rough: [0.75, 0.8, 0.7, 0.8], pool: { color: 0x2c4a10, glow: 0.12 } },
    splat: { grass: 0.8, wet: 1, road: 0.7 },
    grass: { n: 11, h: 0.44, root: 0x141c08, tip: 0x5e6e2a, dry: 0x7e7a3c },
    kit: {
      wall: [{ n: 'd_mangrove', p: 5, s: [0.85, 1.2] }, { n: 'd_tree_a', p: 2, s: [0.9, 1.2] }, { n: 'd_reeds', p: 4, s: [0.95, 1.3] }, rockB],
      over: [{ n: 'd_reeds', p: 0.3, s: [0.7, 1.1] }, { n: 'd_root', p: 0.08, s: [0.7, 1] }],
      crate: [{ n: 'd_log', p: 4, s: [0.85, 0.95] }, { n: 'd_tree_b', p: 3, s: [0.75, 0.9] }],
      prop: [{ n: 'd_shroom', p: 0.02, s: [0.6, 1.2], light: [0.8, 0x7ad83a] }, { n: 'd_reeds', p: 0.02, s: [0.45, 0.65], wall: true }, bones],
      big: [{ n: 'd_hut', p: 1, s: [1, 1], light: [1.2, FIRE] }, { n: 'd_trunk', p: 1, s: [1, 1] }],
      out: { n: 160, list: [{ n: 'd_mangrove', p: 4, s: [1, 1.5] }, { n: 'd_reeds', p: 3, s: [1, 1.6] }] },
    },
    env: env(0x243018, 0x68783c, 0x181a0a, 0xc8d880, 0.9),
    sun: { color: 0xb8c890, k: 2.0 },
    fog: { color: 0x1d2a11, alpha: 0.76, far: 42 },
  },
  d_hollow: {
    indoor: true,
    ground: { set: 'd_forest', tile: [2.8, 3.0, 2.6, 2.8], rough: [0.85, 0.8, 0.85, 0.85] },
    splat: { grass: 0.8, wet: 0.7, road: 0.6 },
    kit: {
      wall: [{ ...rockA, s: [1.05, 1.5] }, { ...rockB, s: [1, 1.4] }, { n: 'd_root', p: 4, s: [0.9, 1.3] }, { n: 'd_stalag_a', p: 2, s: [0.9, 1.2] }],
      over: [{ n: 'd_shroom', p: 0.16, s: [1.1, 2.0], light: [1.8, 0x3ad8c0] }],
      crate: [{ n: 'd_log', p: 3, s: [0.85, 0.95] }, { n: 'd_shroom', p: 3, s: [1.1, 1.3], light: [1.1, 0x3ad8c0] }, { ...rockA, p: 2, s: [0.65, 0.75] }],
      prop: [{ n: 'd_shroom', p: 0.03, s: [0.4, 0.9], light: [0.6, 0x3ad8c0] }, bones],
      out: { n: 60, list: [{ ...rockA, s: [1.2, 2] }, { n: 'd_root', p: 3, s: [1.2, 1.8] }] },
    },
    env: env(0x102428, 0x205048, 0x0e120c, 0x6ad8c0, 0.7),
    sun: { color: 0x7ac8b8, k: 1.2 },
    fog: { color: 0x0a1d1d, alpha: 0.82, far: 40 },
  },
  d_nest: {
    indoor: true,
    ground: { set: 'd_nest', tile: [3.0, 2.8, 2.8, 2.8], rough: [0.6, 0.5, 0.7, 0.7], pool: { color: 0x6a3a06, glow: 0.35 } },
    splat: { grass: 0.8, wet: 0.7, road: 0.6 },
    kit: {
      wall: [{ n: 'd_hive', p: 6, s: [0.95, 1.3] }, { ...rockB, p: 2, s: [1, 1.4] }],
      over: [{ n: 'd_web', p: 0.12, s: [0.9, 1.3] }],
      crate: [{ n: 'd_egg', p: 4, s: [0.8, 0.95], light: [0.9, 0xffa030] }, { n: 'd_web', p: 2, s: [0.8, 0.95] }],
      prop: [{ n: 'd_egg', p: 0.025, s: [0.4, 0.65], wall: true, light: [0.7, 0xffa030] }, { ...bones, p: 0.02 }],
      out: { n: 50, list: [{ n: 'd_hive', p: 4, s: [1.2, 2] }] },
    },
    env: env(0x241a0c, 0x6a4618, 0x1c1206, 0xffc070, 0.75),
    sun: { color: 0xd8b078, k: 1.3 },
    fog: { color: 0x1d1308, alpha: 0.8, far: 40 },
  },
  // ================================================================ 🌙 3막 지하도
  d_town3: town(env(0x342c24, 0x8a7858, 0x241c12, 0xffd8a0), 0xd8bc90, 0x2c2418),
  d_sewer: {
    ground: { set: 'd_sewer', tile: [2.4, 2.8, 2.4, 2.6], rough: [0.6, 0.65, 0.55, 0.8], pool: { color: 0x24380e, glow: 0.08 } },
    splat: { grass: 0.6, wet: 1, road: 0.8 },
    mason: { set: 'd_sewer', cap: 'd_cap', h: 1.95, tile: 2.2, pier: 5, capColor: 0x7e8a78 },
    kit: {
      wall: [], over: [{ n: 'd_pipe', p: 0.05, s: [1.2, 1.4], face: true }],
      crate: [{ n: 'd_pipe', p: 3, s: [0.8, 0.9] }, rubble, barrel],
      prop: [{ ...bones, p: 0.014 }, { n: 'd_shroom', p: 0.012, s: [0.4, 0.7], wall: true, light: [0.6, 0x7ad83a] }],
    },
    env: env(0x1a2214, 0x4a5430, 0x14160a, 0xd8d890, 0.65),
    sun: { color: 0xb8bc88, k: 1.2 },
    fog: { color: 0x11170d, alpha: 0.8, far: 40 },
  },
  d_cistern: {
    indoor: true,
    ground: { set: 'd_crypt', tile: [2.8, 2.4, 2.6, 2.8], rough: [0.5, 0.55, 0.45, 0.7], pool: { color: 0x0c3440, glow: 0.15 } },
    splat: { grass: 0.6, wet: 1, road: 0.6 },
    kit: {
      wall: [{ ...rockA, s: [1.05, 1.5] }, { ...rockB, s: [1, 1.4] }, { n: 'd_pillar_b', p: 2, s: [1.1, 1.4] }],
      over: [{ ...pillar, p: 0.06 }],
      crate: [{ n: 'd_fountain', p: 3, s: [0.8, 0.9] }, rubble, { n: 'd_pillar_b', p: 2, s: [0.8, 0.95] }],
      prop: [{ ...bones, p: 0.01 }, { n: 'd_crystal', p: 0.012, s: [0.4, 0.7], wall: true, light: [0.8, 0x4ac8ff] }],
      out: { n: 50, list: [{ ...rockA, s: [1.2, 2] }] },
    },
    env: env(0x10242e, 0x2a5868, 0x0a1214, 0x7ad0e8, 0.75),
    sun: { color: 0x86bcd0, k: 1.3 },
    fog: { color: 0x0a1922, alpha: 0.8, far: 40 },
  },
  d_ruins: {
    ground: { set: 'd_ruins', tile: [3.0, 2.8, 2.6, 2.6], rough: [0.9, 0.95, 0.8, 0.9] },
    splat: { grass: 0.7, wet: 0.2, road: 0.9 },
    grass: { n: 6, h: 0.3, root: 0x2c2814, tip: 0x8a7e44, dry: 0xb09a60 },
    mason: { set: 'd_sand', cap: 'd_sand', h: 2.3, tile: 2.4, pier: 5, capColor: 0xb0a898 },
    kit: {
      wall: [], over: [{ n: 'd_arch', p: 0.03, s: [0.9, 1], face: true }, { ...pillar, p: 0.05 }],
      crate: [{ n: 'd_stall', p: 1, s: [0.46, 0.5], face: true }, { n: 'd_pillar_b', p: 3, s: [0.8, 0.95] }, { n: 'd_cart', p: 2, s: [0.85, 0.95] }, { n: 'd_sacks', p: 2, s: [0.8, 0.95] }],
      prop: [bones, { n: 'd_urn', p: 0.016, s: [0.6, 0.85], wall: true }, { ...brazier, p: 0.01, wall: true }],
    },
    env: env(0x2c2838, 0x8a6a50, 0x2a2014, 0xffc890, 0.9),
    sun: { color: 0xe0b890, k: 2.0 },
    fog: { color: 0x261d19, alpha: 0.74, far: 46 },
  },
  d_rite: {
    ground: { set: 'd_rite', tile: [2.8, 2.2, 2.4, 2.6], rough: [0.5, 0.45, 0.4, 0.8], pool: { color: 0x5a0a28, glow: 0.9 } },
    splat: { grass: 0.6, wet: 0.45, road: 0.9 },
    mason: { set: 'd_slate', cap: 'd_cap', h: 2.4, tile: 2.2, pier: 4, capColor: 0x8a80a0 },
    kit: {
      wall: [], over: [{ ...pillar, p: 0.06 }],
      crate: [{ n: 'd_obelisk', p: 3, s: [0.7, 0.85], light: [1.3, 0xff3a3a] }, { n: 'd_altar', p: 2, s: [0.9, 1], face: true, light: [1.5, 0xff7050] }, { n: 'd_statue', p: 1.5, s: [0.8, 0.9], face: true }],
      prop: [{ ...candles, p: 0.03 }, { ...bones, p: 0.014 }],
    },
    env: env(0x1c1230, 0x4a2a5a, 0x140c18, 0xd080ff, 0.7),
    sun: { color: 0xb09ae0, k: 1.3 },
    fog: { color: 0x170d26, alpha: 0.8, far: 42 },
  },
  d_archive: {
    ground: { set: 'd_archive', tile: [2.6, 2.4, 2.2, 2.6], rough: [0.6, 0.95, 0.5, 0.65] },
    splat: { grass: 0.55, wet: 0, road: 0.9 },
    mason: { set: 'd_wood', cap: 'd_cap', h: 1.95, tile: 2.6, pier: 3, color: 0xc8b8a8, capColor: 0x8a7a6a },
    kit: {
      wall: [], over: [{ n: 'd_shelf', p: 0.42, s: [1.02, 1.08], face: true }],
      crate: [{ n: 'd_shelf', p: 3, s: [0.72, 0.8], face: true }, { n: 'd_desk', p: 3, s: [0.85, 0.95], face: true, light: [1.2, 0xffa050] }, { n: 'd_barrel', p: 1, s: [0.85, 0.95] }],
      prop: [{ ...candles, p: 0.03 }],
    },
    env: env(0x20180f, 0x5c4024, 0x1a1008, 0xffc890, 0.75),
    sun: { color: 0xd8b48c, k: 1.2 },
    fog: { color: 0x19110a, alpha: 0.8, far: 40 },
  },
  d_wardroom: {
    ground: { set: 'd_ward', tile: [2.4, 2.8, 2.4, 2.8], rough: [0.45, 0.7, 0.4, 0.8], pool: { color: 0x1a2c20, glow: 0 } },
    splat: { grass: 0.6, wet: 0.6, road: 0.85 },
    mason: { set: 'd_plaster', cap: 'd_cap', h: 2.0, tile: 2.6, pier: 0, capColor: 0x7a8480 },
    kit: {
      wall: [], over: [{ n: 'd_cabinet', p: 0.08, s: [1.0, 1.1], face: true }],
      crate: [{ n: 'd_bed', p: 4, s: [0.75, 0.85], face: true }, { n: 'd_cabinet', p: 2, s: [0.75, 0.85], face: true }, { n: 'd_cage', p: 1.5, s: [0.8, 0.9] }],
      prop: [{ ...bones, p: 0.012 }],
    },
    env: env(0x16221e, 0x3c5a50, 0x101410, 0xa0e8d0, 0.7),
    sun: { color: 0xa0ccc0, k: 1.2 },
    fog: { color: 0x0d1715, alpha: 0.82, far: 38 },
  },
  // ================================================================ 🌙 4막 심연
  d_town4: town(env(0x301420, 0x8a3a28, 0x2a100a, 0xffa070), 0xe09a78, 0x301410, {
    ground: { set: 'd_hell', tile: [3.2, 3.4, 2.4, 3.0], rough: [0.9, 0.8, 0.7, 0.85] },
    grass: undefined,
  }),
  d_rift: hell({
    sun: 0xf0a080, fog: 0x280e0b,
    kit: {
      wall: [{ n: 'd_lava', p: 5, s: [0.95, 1.4] }, { ...rockA, p: 3 }, { n: 'd_spike', p: 2, s: [0.8, 1.1] }],
      over: [{ n: 'd_burnt', p: 0.07, s: [0.8, 1.2] }],
      crate: [{ n: 'd_lava', p: 3, s: [0.6, 0.7], light: [1, 0xff5a1a] }, { ...rockA, p: 2, s: [0.65, 0.75] }],
      prop: [{ ...bones, p: 0.014 }, { ...brazier, p: 0.006, wall: true }],
      big: [{ n: 'd_maw', p: 1, s: [1, 1], light: [1.4, 0xff5a1a] }],
      out: { n: 120, list: [{ n: 'd_lava', p: 3, s: [1.2, 2.2] }, { n: 'd_spike', p: 2, s: [1.2, 2] }, { n: 'd_burnt', p: 2, s: [1, 1.5] }] },
    },
  }),
  d_ashen: {
    ...hell({
      sun: 0xd8c0b8, fog: 0x201d1b, wet: 0.35, k: 0.85,
      kit: {
        wall: [{ ...rockA, p: 4 }, { ...rockB, p: 3 }, { n: 'd_burnt', p: 3, s: [0.8, 1.15] }],
        over: [{ n: 'd_burnt', p: 0.08, s: [0.9, 1.3] }],
        crate: [{ n: 'd_tree_b', p: 2, s: [0.75, 0.9] }, { ...rockA, p: 2, s: [0.65, 0.75] }, { n: 'd_cart', p: 1, s: [0.85, 0.95] }],
        prop: [{ ...bones, p: 0.024 }, { n: 'd_tomb_b', p: 0.01, s: [0.8, 1], face: true }],
        big: [{ n: 'd_ruinh', p: 1, s: [1, 1] }],
        out: { n: 140, list: [{ n: 'd_burnt', p: 5, s: [1, 1.7] }, rockA] },
      },
    }),
    env: env(0x2c2828, 0x7a5a50, 0x241a16, 0xffc8a8, 0.9),
  },
  d_pit: hell({
    indoor: true,
    sun: 0xe89070, fog: 0x240b07, wet: 1,
    kit: {
      wall: [{ n: 'd_lava', p: 5, s: [1.1, 1.5] }, { ...rockA, p: 3, s: [1.05, 1.5] }, { n: 'd_spike', p: 2, s: [0.9, 1.1] }],
      over: [],
      crate: [{ n: 'd_lava', p: 4, s: [0.6, 0.7], light: [1, 0xff5a1a] }, { n: 'd_cage', p: 1.5, s: [0.8, 0.9] }],
      prop: [{ ...bones, p: 0.02 }],
      out: { n: 60, list: [{ n: 'd_lava', p: 3, s: [1.4, 2.2] }] },
    },
  }),
  d_maze: {
    ...hell({
      sun: 0xb090c8, fog: 0x140b1d, wet: 0.4, k: 0.7,
      mason: { set: 'd_slate', cap: 'd_palace', h: 2.0, tile: 2.2, pier: 4, color: 0xb8a0b0, capColor: 0x8a6a78 },
      kit: {
        wall: [], over: [{ n: 'd_demonp', p: 0.05, s: [0.85, 0.95], face: true }],
        crate: [{ n: 'd_obelisk', p: 3, s: [0.65, 0.8], light: [1.2, 0xff3a3a] }, { n: 'd_spike', p: 2, s: [0.5, 0.6] }, { n: 'd_cage', p: 2, s: [0.8, 0.9] }],
        prop: [{ ...bones, p: 0.018 }],
      },
    }),
    env: env(0x1c1024, 0x502448, 0x180a12, 0xff80c0, 0.7),
  },
  d_stair: hell({
    sun: 0xe8a088, fog: 0x240e0d, wet: 0.45,
    mason: { set: 'd_palace', cap: 'd_palace', h: 2.4, tile: 2.6, pier: 4, capColor: 0x9a7a70 },
    kit: {
      wall: [], over: [{ n: 'd_demonp', p: 0.06, s: [0.95, 1.05], face: true }],
      crate: [{ n: 'd_demonp', p: 2, s: [0.55, 0.65], face: true }, { ...brazier, p: 3 }, { n: 'd_spike', p: 2, s: [0.5, 0.6] }],
      prop: [{ ...bones, p: 0.014 }, { ...brazier, p: 0.01, wall: true }],
    },
  }),
  d_throne: hell({
    sun: 0xf0907a, fog: 0x280b0b, wet: 0.4,
    mason: { set: 'd_palace', cap: 'd_palace', h: 2.1, tile: 2.6, pier: 3, capColor: 0x9a7a70 },
    kit: {
      wall: [], over: [{ n: 'd_demonp', p: 0.09, s: [0.95, 1.05], face: true }],
      crate: [{ n: 'd_throne', p: 0.6, s: [0.6, 0.65], face: true }, { ...brazier, p: 4 }, { n: 'd_demonp', p: 2, s: [0.55, 0.65], face: true }],
      prop: [{ ...bones, p: 0.018 }, { ...brazier, p: 0.012, wall: true }],
    },
  }),
}

// 투기장은 비슷한 지역 것을 훤하게 — 사람끼리 싸우는 곳이라 어디에 숨었는지는 벽이 정하고 어둠이 정하지 않는다
const lit = (l: HdLook): HdLook => ({ ...l, env: { ...l.env, k: l.env.k * 1.6 }, sun: { ...l.sun, k: 3.4 }, fog: { ...l.fog, alpha: 0.55 } })
Object.assign(HD, HD_BRIGHT, { d_studio: lit(HD.d_crypt), d_garage: lit(HD.d_archive), d_yard: lit(HD.d_fields) })

export const hdLook = (mapId: string, bright: boolean): HdLook => HD[`${bright ? 'b' : 'd'}_${mapId}`]

/** 밤 파랑을 눌러 준다: 하늘 · 달빛 · 안개를 회색 쪽으로 — 파랑이 진하면 장난감 같고, 불빛 · 피 · 전리품 빛이 묻힌다 */
const calm = (hex: number, k: number): number => {
  const c = [hex >> 16, (hex >> 8) & 255, hex & 255]
  const g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11
  return c.reduce((v, x) => (v << 8) | Math.round(x + (g - x) * k), 0)
}
for (const l of new Set(Object.keys(HD).filter((id) => id.startsWith('d_')).map((id) => HD[id]))) {
  if ((l.env.top & 255) <= l.env.top >> 16) continue // 붉은 하늘은 그대로
  l.env = { ...l.env, top: calm(l.env.top, 0.42), horizon: calm(l.env.horizon, 0.4), sun: calm(l.env.sun, 0.35) }
  l.sun = { ...l.sun, color: calm(l.sun.color, 0.35) }
  l.fog = { ...l.fog, color: calm(l.fog.color, 0.45) }
}
