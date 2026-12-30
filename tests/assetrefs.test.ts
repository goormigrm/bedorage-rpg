// 소스가 부르는 그림 · 모형 · 소리가 public 에 모두 있나 (2026-12-24). assets.test.ts 는 만드는 도구의 목록(tools/art/*.json)이 구워졌는지를,
// 여기서는 게임이 실제로 부르는 이름(표 · 글자)이 파일로 있는지를 본다 — 이름 하나가 틀리면 회색 상자 · 빈 아이콘 · 합성음이 돼 눈치채기 어렵다.
// 안 쓰는 파일 보기: UNUSED=1 npx vitest run tests/assetrefs.test.ts
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { CHARACTER_LIST } from '../src/core/characters'
import { BASE_TYPES, Item, MEATS, WEAPON_IDS } from '../src/core/items'
import { BOSS_PATS, MONSTER_LIST } from '../src/core/monsters'
import { setSkin } from '../src/game/skin'
import { CHAR_SKILLS, PASSIVES, TREE_ACTIVE } from '../src/core/skills'
import { AREAS, NPC_NAMES } from '../src/core/world'
import { weaponArt } from '../src/render/art'
import { FACES } from '../src/render3d/hd/charBody'
import { HD } from '../src/render3d/hd/look'
import { CUTE_SPECS, MODEL_SPECS } from '../src/render3d/monsterModels'

const src = (f: string) => readFileSync(`src/${f}`, 'utf8')
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]))
const both = (f: (k: string) => string[]) => ['d', 'b'].flatMap(f)
const count = (text: string, re: RegExp) => (re.exec(text)?.[1].match(/^ {2}['`]/gm) ?? []).length

/** 부르는 파일 (public 아래 길) — 갈래마다 */
const asks: Record<string, string[]> = {}
beforeAll(async () => {
  // 브라우저에만 있는 것 (소리 표는 모듈 안에 있다 — tests/sfxbatch.test.ts 와 같다)
  const g = globalThis as Record<string, unknown>
  g.window ??= globalThis
  const { Sfx } = (await import('../src/audio/sfx')) as unknown as { Sfx: { SAMPLE_GROUPS: Record<string, number>; VOICES: string[]; TOYS: Record<string, number> } }
  const npcs = Object.keys(NPC_NAMES)
  const chars = CHARACTER_LIST.map((c) => c.id)
  // 문서고(3막 시련)는 폐허 그림을 같이 쓴다 (renderer3d placeArt)
  const places = [...new Set(AREAS.filter(Boolean).map((a) => (a.map === 'archive' ? 'ruins' : a.map))), 'rift']
  const ui = (list: string[]) => list.map((n) => `hd/ui/${n}.webp`)
  asks.얼굴 = ui([...chars, ...npcs.map((n) => `npc_${n}`), 'npc_momo', 'npc_trial_b'].map((n) => `face/${n}`))
  asks.무기그림 = ui(WEAPON_IDS.flatMap((w) => MEATS.map((_, uid) => weaponArt(w, { uid } as Item))))
  asks.아이템그림 = ui(BASE_TYPES.flatMap((t, slot) => t.map((_, bt) => `item/${['', 'helm', 'armor', 'ring', 'neck'][slot]}${bt}`)))
  asks.스킬그림 = ui([...Object.values(CHAR_SKILLS).flat(), ...Object.values(TREE_ACTIVE).flat(), ...PASSIVES.map((_, i) => `pas${i}`), 'dash'].map((s) => `skill/${s}`))
  asks.지역그림 = ui(both((k) => places.map((m) => `place/${k}_${m}`)))
  asks.바탕 = [...ui(both((k) => [`logo_${k}`, `lobby_${k}`, `ground_${k}_c`, `ground_${k}_n`, `hud/panel_${k}`, `hud/orb_${k}`, `hud/slot_${k}`])), 'mood/dark.jpg', 'mood/bright.jpg']
  // 그림 이야기: 한 장에 한 줄 — 글 줄 수만큼 그림이 있어야 한다
  const tale = src('ui/ending.ts')
  const lines = (name: string) => count(tale, new RegExp(`const ${name} = \\[\\n([\\s\\S]*?)\\n\\]`))
  asks.이야기 = ui([['d_in', 'INTRO'], ['b_in', 'INTRO_BRIGHT'], ['d_end', 'LINES'], ['b_end', 'LINES_BRIGHT']].flatMap(([key, name]) => Array.from({ length: Math.max(1, lines(name)) }, (_, i) => `story/${key}${i + 1}`)))
  // 지역의 땅 · 벽 · 소품 (hd/look.ts · lookBright.ts 의 표)
  const looks = Object.values(HD)
  const kit = new Set<string>()
  const dig = (v: unknown): void => {
    if (!v || typeof v !== 'object') return
    const n = (v as { n?: unknown }).n
    if (typeof n === 'string') kit.add(n)
    Object.values(v).forEach(dig)
  }
  looks.forEach((l) => dig(l.kit))
  asks.땅 = [...new Set(looks.map((l) => l.ground.set))].flatMap((s) => [`hd/ground/${s}_c.webp`, `hd/ground/${s}_n.webp`])
  asks.벽 = [...new Set(looks.flatMap((l) => (l.mason ? [l.mason.set, (l.mason as { cap?: string }).cap ?? l.mason.set] : [])))].flatMap((s) => [`hd/wall/${s}_c.webp`, `hd/wall/${s}_n.webp`])
  // 표에 없는 소품: 글자 그대로 부르는 것 ('d_forge' · 'w_rifle') · 분위기를 앞에 붙여 부르는 것(props.ts USED · 대기실 put)
  for (const f of walk('src/render3d')) if (!f.includes('kitSizes') && !f.includes('/look')) for (const m of readFileSync(f, 'utf8').matchAll(/'([dbw]_[a-z]\w*)'/g)) kit.add(m[1])
  const used = /const USED = \[(.*?)\]/s.exec(src('render3d/hd/props.ts'))![1].match(/[\w|]+/g)!
  for (const n of used) kit.add(`d_${n.split('|')[0]}`).add(n.split('|')[1] ?? `b_${n}`)
  const [dark, bright, all] = (() => {
    const t = src('ui/bonfire.ts')
    const i = t.indexOf('if (bright) {\n      put(')
    const j = t.indexOf('} else {', i)
    const names = (x: string) => [...x.matchAll(/put\((?:p\.back \? )?'(\w+)'(?: : '(\w+)')?/g)].flatMap((m) => [m[1], m[2]].filter(Boolean))
    return [names(t.slice(j)), names(t.slice(i, j)), names(t.slice(0, i))]
  })()
  for (const n of [...dark, ...all]) kit.add(`d_${n}`)
  for (const n of [...bright, ...all]) kit.add(`b_${n}`)
  asks.소품 = [...kit].map((n) => `hd/kit/${n}.glb`)
  asks.사람 = [...chars, 'npc_momo', ...npcs.filter((n) => n !== 'stash' && n !== 'trial').map((n) => `npc_${n}`)].map((n) => `hd/char/${n}.glb`)
  asks.표정 = chars.flatMap((c) => FACES.map((f) => `hd/char/${c}_${f}.webp`))
  asks.괴물 = [...new Set([...MODEL_SPECS, ...CUTE_SPECS].flatMap((s) => (s ? [s.file] : [])))].map((f) => `hd/mon/${f}.glb`)
  asks.하늘 = ['bright', 'storm', 'night', 'moon'].map((n) => `hd/sky/${n}.webp`)
  asks.이펙트 = [.../fxTexture\(name: ([^)]*)\)/.exec(src('render3d/fxAtlas.ts'))![1].matchAll(/'(\w+)'/g)].map((m) => `hd/fx/${m[1]}.webp`)
  // 소리
  asks.효과음 = [...Object.entries(Sfx.SAMPLE_GROUPS), ...Object.entries(Sfx.TOYS), ...Sfx.VOICES.flatMap((v) => ['wake', 'atk', 'die'].map((a) => [`m_${v}_${a}`, 2] as [string, number]))].flatMap(([n, c]) => Array.from({ length: c }, (_, i) => `sfx/${n}_${i}.ogg`))
  const bgm = /bgmNow\(\)[\s\S]*?\n {2}\}/.exec(src('audio/sfx.ts'))![0]
  asks.환경음 = [...bgm.matchAll(/'(amb_\w+)'/g)].map((m) => `sfx/${m[1]}_0.ogg`)
  asks.음악 = ['arena', 'd_lord', 'd_fight1', 'd_fight2', 'b_fight', ...both((k) => ['title', 'town', 'boss', 'end', 'act1', 'act2', 'act3', 'act4'].map((n) => `${k}_${n}`))].map((n) => `music/${n}.ogg`)
  asks.대사 = MONSTER_LIST.flatMap((m, k) => (m.boss ? ['', '_in'].flatMap((a) => ['', '_b'].map((b) => `voice/boss_${k}${a}${b}.ogg`)) : []))
})

describe('소스가 부르는 파일', () => {
  it('모두 public 에 있다', () => {
    const missing = Object.entries(asks).flatMap(([k, list]) => list.filter((f) => !existsSync(`public/${f}`)).map((f) => `${k}: ${f}`))
    expect(missing).toEqual([])
    // 표를 못 읽어 빈 채로 통과하지 않게
    for (const [k, list] of Object.entries(asks)) expect(list.length, k).toBeGreaterThan(3)
    if (process.env.UNUSED) {
      const all = new Set(Object.values(asks).flat())
      console.log(walk('public').map((f) => f.slice(7)).filter((f) => !all.has(f)).join('\n'))
    }
  })

  it('고기 악기의 그림은 고기마다 다르다 (모두 소고기로 보였다 — 2026-12-25)', () => {
    for (const w of ['violin', 'cello'] as const) expect(new Set(MEATS.map((_, uid) => weaponArt(w, { uid } as Item))).size).toBe(MEATS.length)
  })

  it('보스 즉사기의 글과 목소리가 같은 말이다 (글을 고치면 tools/art/voice.py 로 다시 읽힌다)', async () => {
    await import('../src/game/skinText')
    const { say } = JSON.parse(readFileSync('tools/art/voice.json', 'utf8')) as { say: Record<string, [string, string]> }
    const lines = () => BOSS_PATS.flatMap((p) => (p.line ? [p.line] : []))
    const dark = lines()
    setSkin('bright')
    const bright = lines()
    setSkin('dark')
    const bosses = MONSTER_LIST.flatMap((m, k) => (m.boss ? [k] : []))
    expect(bosses.map((k) => say[k]?.[0])).toEqual(dark)
    expect(bosses.map((k) => say[`${k}_b`]?.[0])).toEqual(bright)
  })

  it('이름을 불러 트는 효과음은 받는 묶음에 있다 (없으면 말없이 합성음이 난다)', async () => {
    const { Sfx } = (await import('../src/audio/sfx')) as unknown as { Sfx: { SAMPLE_GROUPS: Record<string, number> } }
    const names = [...src('audio/sfx.ts').matchAll(/this\.sample\('(\w+)'/g)].map((m) => m[1])
    expect(names.length).toBeGreaterThan(20)
    expect(names.filter((n) => !(n in Sfx.SAMPLE_GROUPS))).toEqual([])
  })
})
