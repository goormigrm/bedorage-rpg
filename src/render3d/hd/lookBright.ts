// ☀ 밝은 분위기의 HD 지역 모습 (놀이동산 · 과자 나라). 소품 이름 = tools/art/kit.json 의 b_*

import type { HdLook } from './look'
import type { KitLook, Pick } from './place'

const env = (top: number, horizon: number, ground: number, k = 0.95): HdLook['env'] => ({ top, horizon, ground, sun: 0xfff0d0, k })
const p = (n: string, w: number, s: [number, number], o: Partial<Pick> = {}): Pick => ({ n: `b_${n}`, p: w, s, ...o })
const F = { face: true }
const W = { wall: true }

const GRASS = { n: 12, h: 0.24, root: 0x3f8a2c, tip: 0x9fdc5a, dry: 0xd8e878 }
const gift = p('gift', 3, [0.85, 1], F)
const ball = p('ball', 2, [0.85, 1])
const flower = p('flower', 0.03, [0.6, 1], { flat: true })
const balloon = p('balloon', 0.008, [0.85, 1.05], W)
const lamp = p('lampb', 0.006, [0.95, 1.05], { wall: true, light: [2.0, 0xffe0a0] })
const treeA = p('tree_a', 4, [0.8, 1.2])
const treeB = p('tree_b', 4, [0.8, 1.2])
const hedge = p('hedge', 7, [0.98, 1.12])

const base = (e: HdLook['env'], fog: number, k = 2.6): Pick3 => ({ env: e, sun: { color: 0xfff0d2, k }, fog: { color: fog, alpha: 0.5, far: 60 } })
type Pick3 = { [k in 'env' | 'sun' | 'fog']: HdLook[k] }
const SKY = env(0x7fbcff, 0xfff0dc, 0xcfc09a)

const town = (set: string, fog: number, grass = true, out: Pick[] = [treeA, treeB]): HdLook => ({
  ground: { set, tile: [2.6, 2.4, 2.6, 2.2], rough: [0.9, 0.9, 0.7, 0.6] },
  splat: { grass: 0.7, wet: 0, road: 1 },
  grass: grass ? { ...GRASS, n: 7 } : undefined,
  kit: {
    wall: [p('fence', 1, [0.98, 1.04], F)],
    crate: [gift, ball, p('bucket', 1, [0.8, 0.95])],
    yard: lamp,
    prop: [p('gift', 0.04, [0.55, 0.8], W), p('ball', 0.025, [0.5, 0.7], W), p('bucket', 0.02, [0.7, 0.85], W), balloon, flower],
    block: [p('house_a', 1, [1, 1]), p('tentb', 1, [1, 1]), p('house_b', 1, [1, 1]), p('stallb', 1, [1, 1])],
    out: { n: 90, list: out },
  },
  ...base(SKY, fog),
})

const inside = (o: { set: string; tile?: HdLook['ground']['tile']; rough?: HdLook['ground']['rough']; wet?: number; pool?: HdLook['ground']['pool']; wall: string; color: number; cap: number; h?: number; pier?: number; wtile?: number; kit: Pick2; fog: number; e?: HdLook['env'] }): HdLook => ({
  ground: { set: o.set, tile: o.tile ?? [2.8, 2.4, 2.6, 2.4], rough: o.rough ?? [0.45, 0.6, 0.6, 0.7], pool: o.pool },
  splat: { grass: 0.6, wet: o.wet ?? 0, road: 0.95 },
  mason: { set: o.wall, h: o.h ?? 1.9, tile: o.wtile ?? 2.4, pier: o.pier ?? 5, color: o.color, capColor: o.cap, rough: 0.6 },
  kit: { wall: [], ...o.kit },
  ...base(o.e ?? env(0xa8ccff, 0xfff0e0, 0xd8c4a8, 0.9), o.fog, 2.3),
})
type Pick2 = Omit<KitLook, 'wall'>

export const HD_BRIGHT: Record<string, HdLook> = {
  // ================================================================ 1막 무궁화 운동장
  b_town1: town('b_town', 0xbfe3ff),
  b_fields: {
    ground: { set: 'b_fields', tile: [2.6, 2.4, 2.8, 2.6], rough: [0.9, 0.9, 0.7, 0.95] },
    splat: { grass: 0.8, wet: 0, road: 1 },
    grass: GRASS,
    kit: {
      wall: [hedge, p('block_a', 1.2, [0.85, 1]), p('block_b', 1, [0.85, 1])],
      over: [p('tree_a', 0.1, [0.85, 1.15]), p('tree_b', 0.08, [0.85, 1.15])],
      crate: [p('cone', 2, [0.8, 0.95]), p('horse', 2, [0.8, 0.95]), ball, gift],
      prop: [flower, balloon],
      big: [p('castle', 1, [1, 1]), p('carousel', 1, [1, 1])],
      out: { n: 150, list: [treeA, treeB, p('slide', 0.4, [1, 1.2]), p('ferris', 0.3, [1.4, 2])] },
    },
    ...base(SKY, 0xc4e7ff),
  },
  b_cave: {
    ground: { set: 'b_sand', tile: [2.8, 3.2, 2.4, 2.4], rough: [0.95, 0.95, 0.7, 0.6] },
    splat: { grass: 0.6, wet: 0.5, road: 0.8 },
    kit: {
      wall: [p('sand_a', 6, [0.95, 1.2]), p('block_a', 1.5, [0.9, 1.05]), p('slide', 0.7, [0.85, 1])],
      over: [],
      crate: [p('bucket', 4, [0.85, 0.98]), ball, p('horse', 1.5, [0.8, 0.95])],
      prop: [p('bucket', 0.012, [0.4, 0.55], W), balloon],
      out: { n: 90, list: [p('sand_a', 5, [1, 1.7]), treeB] },
    },
    ...base(env(0x86c4ff, 0xfff0d0, 0xe0c080), 0xc4e7ff),
  },
  b_cathedral: inside({
    set: 'b_gym', wall: 'b_plank', color: 0xbfd8ff, cap: 0x8fb4ec, h: 2.1, fog: 0xd4ecff,
    kit: { over: [], crate: [p('gym', 4, [0.8, 0.92], F), p('mat', 3, [0.8, 0.92], F), p('rackb', 2, [0.8, 0.9], F)], prop: [p('hoop', 0.012, [0.75, 0.85], { ...W, ...F }), balloon, p('ball', 0.01, [0.35, 0.5], W)] },
  }),
  b_crypt: inside({
    set: 'b_store', wall: 'b_foam', color: 0xffffff, cap: 0xf3b9d0, wtile: 3, h: 1.7, pier: 0, fog: 0xe3dbff,
    kit: { over: [], crate: [p('rackb', 4, [0.82, 0.92], F), p('mat', 2, [0.8, 0.92], F), p('block_b', 2, [0.75, 0.85]), ball], prop: [p('ball', 0.03, [0.3, 0.55], W), balloon] },
  }),
  b_butchery: inside({
    set: 'b_yard', rough: [0.95, 0.9, 0.7, 0.9], wall: 'b_brick', color: 0xffc0d0, cap: 0xfff0d8, h: 1.7, fog: 0xffe3ec,
    kit: { over: [p('dino', 0.02, [0.8, 0.95])], crate: [p('cone', 3, [0.8, 0.95]), gift, p('horse', 2, [0.8, 0.95]), p('block_a', 1.5, [0.7, 0.8])], prop: [balloon, flower] },
  }),
  // ================================================================ 2막 달고나 숲
  b_town2: town('b_candy', 0xffe0f0, false, [p('candy_a', 3, [0.9, 1.3]), p('candy_b', 4, [0.9, 1.3])]),
  b_forest: {
    ground: { set: 'b_candy', tile: [2.6, 3.0, 2.6, 2.4], rough: [0.75, 0.5, 0.85, 0.85] },
    splat: { grass: 0.7, wet: 0, road: 1 },
    kit: {
      wall: [p('candy_b', 5, [0.85, 1.2]), p('candy_a', 3, [0.85, 1.15]), p('donut', 2, [1, 1.2]), p('hedge', 2, [0.95, 1.1])],
      over: [],
      crate: [p('donut', 3, [0.8, 0.95]), gift, p('jelly', 2, [0.7, 0.85])],
      prop: [p('flower', 0.02, [0.6, 1], { flat: true }), p('donut', 0.006, [0.35, 0.5], W), balloon],
      big: [p('mushh', 1, [1, 1]), p('cakeh', 1, [1, 1])],
      out: { n: 200, list: [p('candy_b', 5, [1, 1.6]), p('candy_a', 3, [1, 1.5])] },
    },
    ...base(env(0x9cc0ff, 0xffe4ee, 0xe0b8c0), 0xffe0f0),
  },
  b_swamp: {
    ground: { set: 'b_jelly', tile: [2.8, 3.0, 2.6, 2.6], rough: [0.35, 0.5, 0.85, 0.75], pool: { color: 0xc060e0, glow: 0.35 } },
    splat: { grass: 0.6, wet: 1, road: 0.95 },
    kit: {
      wall: [p('jelly', 5, [0.95, 1.25]), p('candy_b', 3, [0.9, 1.2]), p('shroomb', 2, [0.9, 1.1])],
      over: [],
      crate: [p('jelly', 3, [0.65, 0.8]), p('donut', 2, [0.8, 0.95])],
      prop: [p('jelly', 0.014, [0.3, 0.45], W), balloon],
      big: [p('mushh', 1, [1, 1]), p('cakeh', 1, [1, 1])],
      out: { n: 140, list: [p('jelly', 3, [1.2, 2]), p('candy_b', 4, [1, 1.6])] },
    },
    ...base(env(0xa8b0ff, 0xf0e4ff, 0xa8d8b0), 0xe4d8ff),
  },
  b_hollow: {
    ground: { set: 'b_choco', tile: [2.6, 2.6, 2.6, 3.0], rough: [0.4, 0.85, 0.85, 0.5] },
    splat: { grass: 0.8, wet: 0, road: 0.95 },
    kit: {
      wall: [p('shroomb', 5, [0.95, 1.25]), p('donut', 3, [1.05, 1.3]), p('dino', 0.8, [0.75, 0.9])],
      over: [],
      crate: [p('donut', 3, [0.8, 0.95]), p('shroomb', 2, [0.55, 0.65]), p('dino', 1, [0.5, 0.6])],
      prop: [p('shroomb', 0.02, [0.25, 0.45], W), balloon],
      out: { n: 90, list: [p('shroomb', 4, [1.2, 2]), p('candy_b', 2, [1, 1.5])] },
    },
    ...base(env(0xffd8b0, 0xffeedd, 0xb07848, 0.9), 0xffeedd),
  },
  b_nest: {
    ground: { set: 'b_honey', tile: [2.8, 2.6, 2.6, 2.6], rough: [0.35, 0.8, 0.7, 0.85], pool: { color: 0xffa818, glow: 0.45 } },
    splat: { grass: 0.5, wet: 0.8, road: 0.9 },
    kit: {
      wall: [p('honey', 6, [0.95, 1.25]), p('honeyp', 2, [1.05, 1.25])],
      over: [],
      crate: [p('honeyp', 4, [0.85, 0.98]), p('honey', 1, [0.55, 0.62])],
      prop: [p('honeyp', 0.02, [0.35, 0.55], W), p('flower', 0.012, [0.6, 1], { flat: true })],
      out: { n: 70, list: [p('honey', 4, [1.2, 2])] },
    },
    ...base(env(0xffe0a0, 0xfff4d6, 0xc89038, 0.9), 0xfff4d6),
  },
  // ================================================================ 3막 구슬 골목 · 물놀이장
  b_town3: town('b_alley', 0xcfeeff),
  b_sewer: inside({
    set: 'b_pool', tile: [2.6, 2.6, 2.2, 2.4], rough: [0.25, 0.3, 0.3, 0.4], wet: 1, pool: { color: 0x2ab8f0, glow: 0.12 },
    wall: 'b_tile', color: 0xa8e4f8, cap: 0xffe08a, h: 1.7, pier: 6, fog: 0xcff2ff,
    kit: { over: [p('pipe', 0.06, [1, 1.15])], crate: [p('float', 3, [0.85, 0.98]), p('pipe', 2, [0.55, 0.62]), p('bucket', 2, [0.8, 0.95])], prop: [p('float', 0.012, [0.4, 0.6], W), balloon] },
  }),
  b_cistern: {
    ground: { set: 'b_pool', tile: [3.0, 2.6, 2.4, 2.4], rough: [0.2, 0.3, 0.3, 0.4], pool: { color: 0x2ab8f0, glow: 0.12 } },
    splat: { grass: 0.6, wet: 1, road: 0.7 },
    kit: {
      wall: [p('pipe', 4, [0.95, 1.15]), p('sand_a', 3, [0.95, 1.2]), p('slide', 1, [0.9, 1])],
      over: [],
      crate: [p('float', 4, [0.85, 0.98]), ball, p('bucket', 2, [0.8, 0.95])],
      prop: [p('float', 0.014, [0.4, 0.6], W), p('ball', 0.008, [0.35, 0.5], W)],
      out: { n: 80, list: [p('sand_a', 4, [1, 1.7]), treeB] },
    },
    ...base(env(0x80c8ff, 0xe8f8ff, 0x90d0d8), 0xc8f0ff),
  },
  b_ruins: inside({
    set: 'b_alley', rough: [0.85, 0.9, 0.7, 0.6], wall: 'b_brick', color: 0xffd0a8, cap: 0xd8f0c8, h: 2.0, pier: 6, fog: 0xdff3ff, e: SKY,
    kit: { over: [p('tree_b', 0.03, [0.8, 1])], crate: [p('marble', 4, [0.85, 0.98]), p('stallb', 1.5, [0.42, 0.46], F), gift, p('arcade', 1, [0.75, 0.85], F)], prop: [p('marble', 0.016, [0.35, 0.55], W), flower, lamp, balloon] },
  }),
  b_rite: inside({
    set: 'b_glass', rough: [0.18, 0.5, 0.25, 0.5], wall: 'b_marble', color: 0xd4c8ff, cap: 0xc8ecff, h: 2.1, pier: 4, fog: 0xe0f4ff,
    kit: { over: [], crate: [p('mirror', 3, [0.7, 0.8], F), p('star', 2, [0.65, 0.75]), p('marble', 2, [0.85, 0.98])], prop: [p('marble', 0.012, [0.35, 0.55], W), balloon, lamp] },
  }),
  b_archive: inside({
    set: 'b_class', wall: 'b_plank', color: 0xffe0b8, cap: 0xa8c9f0, h: 1.9, fog: 0xeaf2ff,
    kit: { over: [p('pencil', 0.2, [0.95, 1.1])], crate: [p('books', 4, [0.8, 0.92]), p('pencil', 1.5, [0.6, 0.7]), p('arcade', 1, [0.75, 0.85], F)], prop: [p('books', 0.018, [0.35, 0.5], W), balloon] },
  }),
  b_wardroom: inside({
    set: 'b_class', wall: 'b_plaster', color: 0xffc8d8, cap: 0x9fe0cf, h: 1.9, fog: 0xffe8ef,
    kit: { over: [p('pencil', 0.1, [0.95, 1.1])], crate: [p('books', 4, [0.8, 0.92]), gift, p('star', 1, [0.6, 0.7])], prop: [p('books', 0.016, [0.35, 0.5], W), balloon] },
  }),
  // ================================================================ 4막 불꽃 축제
  b_town4: town('b_fest', 0xffe4d6, false),
  b_rift: {
    ground: { set: 'b_fest', tile: [3.0, 2.6, 2.8, 2.6], rough: [0.85, 0.8, 0.7, 0.8] },
    splat: { grass: 0.7, wet: 0, road: 1 },
    grass: { n: 9, h: 0.26, root: 0x5a4a90, tip: 0xc8a0f0, dry: 0xffb8d8 },
    kit: {
      wall: [p('firework', 5, [0.85, 1.1]), p('star', 2, [0.85, 1.05]), p('hedge', 3, [0.98, 1.12])],
      over: [p('tentb', 0.015, [0.9, 1.05])],
      crate: [p('firework', 2, [0.5, 0.58]), gift, p('arcade', 1.5, [0.75, 0.85], F)],
      prop: [balloon, lamp, p('star', 0.006, [0.3, 0.45], W)],
      big: [p('carousel', 1, [1, 1]), p('castle', 1, [1, 1])],
      out: { n: 120, list: [p('tentb', 2, [1, 1.6]), p('ferris', 1.5, [1.4, 2.4]), p('firework', 3, [1, 1.6])] },
    },
    ...base(env(0x9890f0, 0xffd8c8, 0xb088b8), 0xffdcd0),
  },
  b_ashen: {
    ground: { set: 'b_fest', tile: [3.0, 2.6, 2.8, 2.6], rough: [0.85, 0.8, 0.7, 0.8] },
    splat: { grass: 0.9, wet: 0, road: 0.9 },
    grass: { n: 11, h: 0.3, root: 0xa08a3a, tip: 0xffe890, dry: 0xffc0d8 },
    kit: {
      wall: [p('firework', 4, [0.85, 1.1]), p('tree_a', 3, [0.85, 1.15]), p('balloon', 2, [0.9, 1.15])],
      over: [],
      crate: [gift, p('firework', 2, [0.5, 0.58]), ball],
      prop: [flower, balloon],
      big: [p('carousel', 1, [1, 1]), p('castle', 1, [1, 1])],
      out: { n: 140, list: [treeA, p('ferris', 1, [1.4, 2.4]), p('firework', 2, [1, 1.6])] },
    },
    ...base(env(0x88b8ff, 0xfff2dc, 0xd8b880), 0xfff2dc),
  },
  b_pit: {
    ground: { set: 'b_ball', tile: [3.0, 2.6, 2.6, 2.0], rough: [0.6, 0.6, 0.7, 0.35] },
    splat: { grass: 0.6, wet: 0, road: 0.9 },
    kit: {
      wall: [p('marble', 3, [1.1, 1.3]), p('block_b', 4, [0.95, 1.1]), p('slide', 1.5, [0.95, 1.05])],
      over: [],
      crate: [p('rackb', 3, [0.82, 0.92], F), ball, p('float', 2, [0.85, 0.98])],
      prop: [p('ball', 0.05, [0.25, 0.5]), balloon],
      out: { n: 80, list: [p('block_a', 3, [1.2, 2]), p('ball', 3, [1.2, 2.4])] },
    },
    ...base(env(0x90c8ff, 0xeaf6ff, 0xc8c0e0), 0xdff2ff),
  },
  b_maze: inside({
    set: 'b_mirror', rough: [0.2, 0.5, 0.35, 0.5], wall: 'b_plaster', color: 0xd8ccff, cap: 0xffc0dc, h: 2.0, pier: 4, fog: 0xf0ecff,
    kit: { over: [], crate: [p('mirror', 5, [0.7, 0.8], F), p('star', 1.5, [0.6, 0.7]), gift], prop: [balloon, lamp] },
  }),
  b_stair: inside({
    set: 'b_castle', rough: [0.25, 0.3, 0.8, 0.5], wall: 'b_stone', color: 0xffd4e4, cap: 0xaee4ff, h: 2.2, pier: 4, fog: 0xffeef6,
    kit: { over: [], crate: [p('star', 3, [0.6, 0.7]), gift, p('chestb', 2, [0.85, 0.95], F)], prop: [balloon, lamp] },
  }),
  b_throne: inside({
    set: 'b_castle', rough: [0.25, 0.3, 0.8, 0.5], wall: 'b_marble', color: 0xffe0b0, cap: 0xffb8d0, h: 1.9, pier: 3, fog: 0xffeef4,
    kit: { over: [], crate: [p('star', 3, [0.6, 0.7]), gift, p('throneb', 0.6, [0.42, 0.46], F)], prop: [balloon, lamp] },
  }),
}
// 투기장
HD_BRIGHT.b_studio = HD_BRIGHT.b_crypt
HD_BRIGHT.b_garage = HD_BRIGHT.b_cathedral
HD_BRIGHT.b_yard = HD_BRIGHT.b_fields
