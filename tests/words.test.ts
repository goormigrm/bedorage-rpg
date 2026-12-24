// 게임 안 글 (2026-12-24): 분위기를 밝게 바꿔도 어두운 이름이 새지 않나 · 쓰지 않기로 한 낱말이 없나.
// skin.test.ts 는 몇 곳을 골라 본다 — 여기는 표의 모든 칸과 소스에 박힌 모든 글자(주석 말고)를 훑는다
import { readFileSync, readdirSync } from 'node:fs'
import ts from 'typescript'
import { afterEach, describe, expect, it } from 'vitest'
import { bt, setSkin, skinMap } from '../src/game/skin'
import '../src/game/skinText'
import '../src/game/skinThemes'
import { ACTS, AREAS, NPC_NAMES, QUESTS, RIFT_TEXT, buildAreaMap } from '../src/core/world'
import { MONSTER_LIST } from '../src/core/monsters'

afterEach(() => setSkin('dark'))

/** 소스에 박힌 한글 글자 하나. inBt = bt(…) 안에 있다 */
interface Lit { at: string; file: string; text: string; inBt: boolean }
const lits: Lit[] = []
for (const f of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
  if (!f.endsWith('.ts')) continue
  const sf = ts.createSourceFile(f, readFileSync(`src/${f}`, 'utf8'), ts.ScriptTarget.Latest, true)
  const walk = (n: ts.Node, inBt: boolean): void => {
    if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) {
      if (/[가-힣]/.test(n.text)) lits.push({ at: `${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`, file: f, text: n.text, inBt })
    }
    const bt = inBt || (ts.isCallExpression(n) && n.expression.getText(sf) === 'bt')
    ts.forEachChild(n, (c) => walk(c, bt))
  }
  walk(sf, false)
}

describe('밝은 판의 글', () => {
  it('괴물 · 막 · 지역 · 우두머리 · 마을 사람 · 시련 · 퀘스트의 모든 칸에 밝은 글이 있다', () => {
    const all = (): Record<string, string> => {
      const o: Record<string, string> = {}
      for (const m of MONSTER_LIST) o[`괴물 ${m.id}`] = m.name
      ACTS.forEach((a, i) => (o[`막 ${i}`] = a.name))
      for (const a of AREAS) {
        o[`지역 ${a.id}`] = a.name
        if (a.lore) o[`지역 ${a.id} 한 줄`] = a.lore
        if (a.unique) o[`우두머리 ${a.id}`] = a.unique.name
      }
      for (const [k, v] of Object.entries(NPC_NAMES)) o[`마을 ${k}`] = v
      for (const [k, v] of Object.entries(RIFT_TEXT)) o[`시련 ${k}`] = v
      QUESTS.forEach((q, i) => { for (const k of ['name', 'task', 'ask', 'thanks'] as const) o[`퀘스트 ${i} ${k}`] = q[k] })
      return o
    }
    const dark = all()
    setSkin('bright')
    const bright = all()
    expect(Object.keys(dark).length).toBeGreaterThan(150)
    expect(Object.keys(dark).filter((k) => dark[k] === bright[k])).toEqual([])
  })

  it('모든 지역에 밝은 색 · 빛이 있다', () => {
    const none = AREAS.filter((a) => {
      const map = buildAreaMap(11, a.id)
      setSkin('dark')
      const dark = skinMap(map).theme
      setSkin('bright')
      return skinMap(map).theme === dark
    })
    expect(none.map((a) => a.id)).toEqual([])
  })

  const DARK = /도살자|거미|심연|관리인|고블린|시체|촌장|카인|시련|좀비|지옥불|저주|핏빛|해골|구울/
  // 표(core)와 밝은 글을 따로 적은 곳(skin* · 엔딩)은 뺀다
  const inCode = lits.filter((l) => DARK.test(l.text) && !/^(core\/|game\/skin|ui\/ending)/.test(l.file))

  it('코드에 박힌 어두운 이름은 bt() 를 거치고, 거치면 하나도 남지 않는다', () => {
    // bt() 밖에 있어도 되는 것: 변수에 담았다가 bt(t) 로 띄우는 보스 분노 · registerText 로 바꾸는 등장 줄 · 채팅 흉내의 닉네임
    const LATER = /광분한다$|분노한다$|끌어올린다$|거미줄이 아홉|그림자가 흘러나온다|^옥좌에서 심연이|^구울사냥꾼$/
    expect(inCode.length).toBeGreaterThan(30)
    expect(inCode.filter((l) => !l.inBt && !LATER.test(l.text)).map((l) => `${l.at} ${l.text}`)).toEqual([])
    setSkin('bright')
    const left = inCode.filter((l) => !/^옥좌에서|^구울사냥꾼$/.test(l.text) && DARK.test(bt(l.text)))
    expect(left.map((l) => `${l.at} ${bt(l.text)}`)).toEqual([])
  })

  it('바꾼 이름 뒤의 조사가 맞다 (안내원 모모이 → 모모가)', () => {
    setSkin('bright')
    const wrong: string[] = []
    for (const l of inCode) {
      for (const m of bt(l.text).matchAll(/(모모|토끼|상자|드래곤|여왕벌|버섯왕|반장|안내원|놀이|수호자)(이|가|을|를|은|는|과|와)(?![가-힣])/g)) {
        const closed = (m[1].charCodeAt(m[1].length - 1) - 0xac00) % 28 > 0 // 받침이 있나
        if ('이을은과'.includes(m[2]) !== closed) wrong.push(`${l.at} ${m[0]}`)
      }
    }
    expect(wrong).toEqual([])
  })
})

it("게임 안 글에 '덕' · '오리' · '디아블로' 가 없다", () => {
  // 괜찮은 것: 불꽃놀이 언덕 · 날개 퍼덕 · 오리고기 바이올린(2026-10-24 사용자가 고른 고기)
  const BAN = /디아블로|diablo|(?<![언퍼])덕|오리(?!고기)/i
  const html = readFileSync('index.html', 'utf8').replace(/<!--[\s\S]*?-->/g, '')
  expect(lits.length).toBeGreaterThan(2000)
  expect(lits.filter((l) => BAN.test(l.text)).map((l) => `${l.at} ${l.text}`)).toEqual([])
  expect(html.match(BAN)).toBeNull()
})
