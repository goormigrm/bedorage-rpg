// 만든 그림 · 모형 · 소리가 빠짐없이 들어 있나 (2026-12-23). 파일이 없으면 게임은 회색 상자 · 합성음으로 넘어가 버려 눈치채기 어렵다.
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { KIT_SIZE } from '../src/render3d/hd/kitSizes'
import { CHAR_SIZE } from '../src/render3d/hd/charSizes'

const json = (n: string) => JSON.parse(readFileSync(`tools/art/${n}.json`, 'utf8')) as Record<string, unknown>
const missing = (files: string[]) => files.filter((f) => !existsSync(`public/${f}`))

describe('그래픽 · 소리 파일', () => {
  it('소품 · 무기 모형과 그 크기가 다 있다', () => {
    const names = Object.keys(json('kit'))
    expect(missing(names.map((n) => `hd/kit/${n}.glb`))).toEqual([])
    expect(names.filter((n) => !KIT_SIZE[n])).toEqual([])
  })
  it('괴물 · 캐릭터 모형이 다 있다', () => {
    expect(missing(Object.keys(json('monsters')).map((n) => `hd/mon/${n}.glb`))).toEqual([])
    const chars = Object.keys(json('chars'))
    expect(missing(chars.map((n) => `hd/char/${n}.glb`))).toEqual([])
    expect(chars.filter((n) => !CHAR_SIZE[n])).toEqual([])
  })
  it('음악 · 효과음이 다 있다', () => {
    const a = json('audio') as { music: object; sfx: Record<string, [string, number, number]>; loop: object }
    expect(missing(Object.keys(a.music).map((n) => `music/${n}.ogg`))).toEqual([])
    expect(missing(Object.entries(a.sfx).flatMap(([n, v]) => Array.from({ length: v[2] }, (_, i) => `sfx/${n}_${i}.ogg`)))).toEqual([])
    expect(missing(Object.keys(a.loop).map((n) => `sfx/${n}_0.ogg`))).toEqual([])
  })
})
