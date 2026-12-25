// 스킬마다 고유 연출 (2026-10-08 퀄리티 2차 2.5단계 — 사용자: "스킬은 단순하게 원으로 범위를 표시하던데, 범위는 표시 안 해도 되지만
// 이펙트를 넣는 게 더 좋겠다"). 전에는 거의 모든 스킬이 "시전 고리 + 범위만큼의 원 + 색 입힌 알갱이"였다.
// 도구: 충격파 고리 · 빛기둥 · 부채꼴 · 광선 · 마법진 · 휘두른 자국 · 기호(♪ ✚ ★ …) — 모두 더하기 빛이라 빛 번짐(post.ts)과 어울린다.
// 2026-12-23: 코드로 그리던 흐린 띠 대신 그려 둔 빛 그림(public/hd/fx — tools/art/fx.py)을 쓴다.
// 메시는 종류마다 모아 두고 다시 쓴다(풀). 알갱이 · 연기 · 섬광 · 빛 · 흔들림은 렌더러의 것을 빌려 쓴다(FxHost).

import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { isBright } from '../game/skin'
import { fxTexture } from './fxAtlas'

export interface FxHost {
  glow(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, color: number, size: number): void
  puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, color: number, size: number, alpha?: number): void
  impact(x: number, y: number, z: number, color: number, size: number): void
  light(x: number, y: number, z: number, color: number, intensity: number, dist: number, life: number): void
  shake(k: number): void
}

/** 시전 · 터짐 한 번의 자리 (월드 단위) — aim = 조준 방향(라디안, 월드 x · z) */
export interface FxAt {
  x: number
  z: number
  aim: number
  tx: number
  tz: number
  /** 범위 (월드 단위 · aoe 만) */
  r: number
  ult: boolean
}

type Kind = 'wave' | 'pillar' | 'fan' | 'beam' | 'glyph' | 'rune'

interface Live {
  kind: Kind
  obj: THREE.Object3D
  mat: THREE.MeshBasicMaterial | THREE.SpriteMaterial
  life: number
  max: number
  /** 크기 처음 · 끝 (종류마다 뜻이 다르다) */
  s0: number
  s1: number
  peak: number
  /** 떠오르는 빠르기 (기호) · 도는 빠르기 (땅에 누운 것) */
  vy: number
}

const canvas = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

const ss = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

const HSL = { h: 0, s: 0, l: 0 }

/** 더하기 빛은 밝은 바닥 위에서 파스텔로 바래므로 색을 진하게 눌러 쓴다 (밝은 심은 빛 번짐이 하얗게 만든다). ☀ 는 물감(inkMat)이라 짙은 원색으로 — 흰색은 분홍 · 노랑은 주황 · 연두는 초록 */
const tint = (c: THREE.Color, hex: number, k: number): void => {
  c.setHex(hex)
  if (isBright()) {
    c.getHSL(HSL)
    const h = HSL.s < 0.2 ? 0.92 : HSL.h > 0.08 && HSL.h < 0.18 ? 0.08 : HSL.h >= 0.18 && HSL.h < 0.3 ? 0.3 : HSL.h
    c.setHSL(h, 1, Math.min(HSL.l, 0.54))
    return
  }
  c.setRGB(c.r ** 1.5, c.g ** 1.5, c.b ** 1.5).multiplyScalar(k)
}

/** 발밑에 마법진이 도는 스킬 (버프 · 회복 · 방벽 · 궁극기) 과 그 색 */
const RUNE: Record<string, number> = {
  ironwall: 0x9ac8ff, composure: 0x7ac8ff, broadcast: 0xb99cff, firstaid: 0x7ef0a0, surgery: 0x9affb8, mirror: 0xfff0a0, ninelives: 0xffd86a, kingrage: 0xff5a3a,
  kenwang: 0xd8ff7a, snack: 0xffc06a, encore: 0xffd86a, barrage: 0xff7aa8, overdrive: 0xfff07a, supernova: 0xfff0b0, curtain: 0xd0506a, angelshot: 0xfff0b0, railshot: 0x9ae8ff,
}

export class SkillFx {
  /** 3인칭 카메라 자리 (없으면 끔): 코앞 2.6칸 안의 기호(♪ ✚ ★)는 가까울수록 옅게 — 화면을 덮었다 (2026-11-12 검토) */
  nearCam: THREE.Vector3 | null = null
  private readonly live: Live[] = []
  private readonly pools = new Map<string, THREE.Object3D[]>()
  private readonly glyphTex = new Map<string, THREE.Texture>()
  private readonly geo: { flat: THREE.BufferGeometry; slash: THREE.BufferGeometry; pillar: THREE.BufferGeometry; fans: Map<number, THREE.BufferGeometry>; beams: Map<number, THREE.BufferGeometry> }

  constructor(
    private readonly scene: THREE.Scene,
    private readonly host: FxHost,
  ) {
    for (const n of ['ring', 'ray', 'beam', 'shaft', isBright() ? 'circle_b' : 'circle_d'] as const) fxTexture(n) // 첫 스킬에 비지 않게 미리 받는다
    const slash = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
    const uv = slash.getAttribute('uv') // atlas 의 칼자국 칸 (FX.slash = 셋째 줄 끝)
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.75 + uv.getX(i) * 0.25, 0.25 + uv.getY(i) * 0.25)
    const up = new THREE.PlaneGeometry(2.5, 1).translate(0, 0.5, 0)
    this.geo = {
      flat: new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
      slash,
      pillar: mergeGeometries([up.clone().rotateY(Math.PI / 4), up.rotateY(-Math.PI / 4)]),
      fans: new Map(),
      beams: new Map(),
    }
  }

  private glyph(ch: string): THREE.Texture {
    let t = this.glyphTex.get(ch)
    if (!t) {
      t = canvas(64, 64, (g) => {
        g.fillStyle = '#fff'
        g.shadowColor = 'rgba(255,255,255,0.8)'
        g.shadowBlur = 6
        if (ch === '✚') {
          // 십자는 직접 그린다 (글꼴마다 있고 없고가 달라 네모가 나올 수 있다)
          g.beginPath()
          g.roundRect(24, 8, 16, 48, 4)
          g.roundRect(8, 24, 48, 16, 4)
          g.fill()
          return
        }
        g.font = '900 48px "Malgun Gothic", "Segoe UI Symbol", "Apple Symbols", sans-serif'
        g.textAlign = 'center'
        g.textBaseline = 'middle'
        g.shadowColor = 'rgba(255,255,255,0.8)'
        g.shadowBlur = 6
        g.fillText(ch, 32, 34)
      })
      this.glyphTex.set(ch, t)
    }
    return t
  }

  private mat(map: THREE.Texture, color: number, k: number, vertexColors = false): THREE.MeshBasicMaterial {
    const m = new THREE.MeshBasicMaterial({ map, vertexColors, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending })
    m.color.setHex(color).multiplyScalar(k)
    if (isBright()) {
      // ☀ 흰 바닥에는 더할 빛이 없어 묻힌다 (2026-12-25) → 물감처럼 덮는다: 그림의 밝기 = 진하기, 가장 밝은 심만 희게
      m.blending = THREE.NormalBlending
      m.customProgramCacheKey = () => 'ink'
      m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <map_fragment>', `vec4 inkT = texture2D( map, vMapUv );
            float ink = max( inkT.r, max( inkT.g, inkT.b ) ) * inkT.a;
            diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 1. ), smoothstep( .7, 1., ink ) * .8 );
            diffuseColor.a = min( .92, diffuseColor.a * pow( ink, .6 ) );`)
          .replace('#include <color_fragment>', `#ifdef USE_COLOR
            diffuseColor.a *= vColor.r;
            #endif`)
      }
    }
    return m
  }

  private take(key: string, make: () => THREE.Object3D): THREE.Object3D {
    const pool = this.pools.get(key)
    const o = pool?.pop() ?? make()
    o.userData.pool = key
    this.scene.add(o)
    return o
  }

  private push(kind: Kind, obj: THREE.Object3D, mat: Live['mat'], life: number, s0: number, s1: number, peak: number, vy = 0): void {
    // 너무 많으면 가장 오래된 것을 끝낸다
    if (this.live.length > 160) this.end(0)
    this.live.push({ kind, obj, mat, life, max: life, s0, s1, peak, vy })
  }

  // ---------------------------------------------------------------- 도구

  /** 땅에 누운 빛 그림 한 장: r0 → r1 로 퍼진다 (spin = 도는 빠르기) */
  private flat(kind: Kind, key: string, tex: THREE.Texture, geo: THREE.BufferGeometry, x: number, z: number, y: number, rot: number, color: number, r0: number, r1: number, life: number, bright: number, spin = 0): void {
    const m = this.take(key, () => new THREE.Mesh(geo, this.mat(tex, 0xffffff, 1, kind === 'fan'))) as THREE.Mesh
    ;tint((m.material as THREE.MeshBasicMaterial).color, color, bright)
    m.position.set(x, y, z)
    m.rotation.y = rot
    m.scale.setScalar(r0)
    this.push(kind, m, m.material as THREE.MeshBasicMaterial, life, r0, r1, 1, spin)
  }

  /** 땅 위 충격파: r0 → r1 로 퍼지며 사라진다 (그림 속 고리는 반지름의 0.82) */
  wave(x: number, z: number, color: number, r1: number, life = 0.5, r0 = 0.2, bright = 1.6): void {
    this.flat('wave', 'wave', fxTexture('ring'), this.geo.flat, x, z, 0.06, Math.random() * 7, color, r0, r1 * 1.2, life, bright, 0.5)
  }

  /** 땅 위로 터져 나가는 빛살 */
  rays(x: number, z: number, color: number, r: number, life = 0.35, bright = 2): void {
    this.flat('wave', 'rays', fxTexture('ray'), this.geo.flat, x, z, 0.08, Math.random() * 7, color, r * 0.3, r * 1.15, life, bright)
  }

  /** 발밑 마법진: 돌며 떠올랐다 사라진다 (🌙 룬 · ☀ 별 꽃) */
  rune(x: number, z: number, color: number, r = 2, life = 1.2, bright = 1.5): void {
    const n = isBright() ? 'circle_b' : 'circle_d'
    this.flat('rune', n, fxTexture(n), this.geo.flat, x, z, 0.07, Math.random() * 7, color, r * 0.8, r, life, bright, 0.8)
  }

  /** 휘두른 자국: aim 쪽으로 볼록한 초승달이 돌며 지나간다 */
  slash(x: number, z: number, aim: number, r: number, color: number, life = 0.28, bright = 2, y = 0.7): void {
    this.flat('wave', 'slash', fxTexture('atlas'), this.geo.slash, x, z, y, Math.PI - aim + 0.9, color, r * 0.85, r * 1.05, life, bright, -6)
  }

  /** 빛기둥: 바닥에서 솟아 h 높이로 자라며 사라진다 */
  pillar(x: number, z: number, color: number, r = 0.8, h = 3.2, life = 0.9, bright = 1.8): void {
    const m = this.take('pillar', () => new THREE.Mesh(this.geo.pillar, this.mat(fxTexture('shaft'), 0xffffff, 1))) as THREE.Mesh
    const mat = m.material as THREE.MeshBasicMaterial
    tint(mat.color, color, bright * 1.8)
    m.position.set(x, 0, z)
    m.scale.set(r, 0.2, r)
    this.push('pillar', m, mat, life, r, h * 1.35, 1)
  }

  /** 땅 위 부채꼴 (반각 half) — 시전자에서 range 까지 뻗었다 사라진다. 양옆은 꼭짓점 색으로 흐려진다 */
  fan(x: number, z: number, aim: number, half: number, range: number, color: number, life = 0.35, bright = 1.7): void {
    const key = Math.round(half * 100)
    let g = this.geo.fans.get(key)
    if (!g) {
      g = new THREE.CircleGeometry(1, 24, -half * 1.2, half * 2.4).rotateX(-Math.PI / 2)
      const col = new Float32Array(26 * 3).fill(1)
      for (let i = 1; i < 26; i++) col.fill(Math.sin((Math.PI * (i - 1)) / 24) ** 0.7, i * 3, i * 3 + 3)
      g.setAttribute('color', new THREE.BufferAttribute(col, 3))
      this.geo.fans.set(key, g)
    }
    this.flat('fan', `fan${key}`, fxTexture('ray'), g, x, z, 0.5, -aim, color, range * 0.3, range * 1.1, life, bright * 1.4)
  }

  /** 광선: 조준 방향으로 len 만큼 (누운 판 + 세운 판) — 그림은 길이만큼 이어 붙는다 */
  beam(x: number, z: number, aim: number, len: number, color: number, width = 0.6, life = 0.45, y = 0.9, bright = 2.2): void {
    const w = width * 2.4
    const n = Math.max(1, Math.round(len / (w * 1.8)))
    let g = this.geo.beams.get(n)
    if (!g) {
      const p = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0)
      const uv = p.getAttribute('uv')
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * n)
      g = mergeGeometries([p.clone().rotateX(-Math.PI / 2), p])
      this.geo.beams.set(n, g)
    }
    const m = this.take(`beam${n}`, () => new THREE.Mesh(g, this.mat(fxTexture('beam'), 0xffffff, 1))) as THREE.Mesh
    const mat = m.material as THREE.MeshBasicMaterial
    tint(mat.color, color, bright)
    m.position.set(x, y, z)
    m.rotation.y = -aim
    m.scale.set(len, w, w)
    this.push('beam', m, mat, life, w, w * 0.25, 1)
  }

  /** 셰이더 미리 만들기 견본 (꼭짓점 색 있는 갈래 · 없는 갈래 — renderer3d warmKit) */
  warm(): THREE.Object3D {
    this.fan(0, 0, 0, 0.5, 1, 0xffffff)
    const g = this.geo.fans.get(50)!
    this.end(this.live.length - 1)
    return new THREE.Group().add(new THREE.Mesh(g, this.mat(fxTexture('ray'), 0xffffff, 1, true)), new THREE.Mesh(this.geo.flat, this.mat(fxTexture('ring'), 0xffffff, 1)))
  }

  /** 떠오르는 기호 n 개 (♪ ✚ ★ …) */
  glyphs(x: number, z: number, ch: string, color: number, n: number, spread = 0.8, life = 1.1, size = 0.5): void {
    for (let i = 0; i < n; i++) {
      const s = this.take(`g${ch}`, () => new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glyph(ch), transparent: true, depthWrite: false, blending: isBright() ? THREE.NormalBlending : THREE.AdditiveBlending }))) as THREE.Sprite
      const mat = s.material
      if (isBright()) tint(mat.color, color, 1)
      else mat.color.setHex(color).multiplyScalar(1.6)
      const a = Math.random() * Math.PI * 2
      const d = Math.random() * spread
      s.position.set(x + Math.cos(a) * d, 0.8 + Math.random() * 0.8, z + Math.sin(a) * d)
      s.scale.setScalar(size)
      this.push('glyph', s, mat, life * (0.8 + Math.random() * 0.4), size, size * 1.15, 1, 0.9 + Math.random() * 0.6)
    }
  }

  /** 사방으로 튀는 빛 알갱이 */
  sparks(x: number, y: number, z: number, color: number, n: number, speed = 0.1, life = 0.5, size = 0.8, up = 0.08): void {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2
      const sp = speed * (0.4 + Math.random() * 0.8)
      this.host.glow(x, y, z, Math.cos(a) * sp, up * (0.5 + Math.random()), Math.sin(a) * sp, life * (0.7 + Math.random() * 0.6), color, size)
    }
  }

  /** 둘레에 연기 · 먼지 */
  smoke(x: number, z: number, color: number, n: number, r = 1, size = 0.5, alpha = 0.45): void {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2
      const d = Math.random() * r
      this.host.puff(x + Math.cos(a) * d, 0.3, z + Math.sin(a) * d, Math.cos(a) * 0.012, 0.01 + Math.random() * 0.01, Math.sin(a) * 0.012, 0.9 + Math.random() * 0.6, color, size, alpha)
    }
  }

  /** 몸 둘레를 돌며 솟는 알갱이 (버프) */
  spiral(x: number, z: number, color: number, n = 18, r = 0.6, size = 0.7): void {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 4
      const rr = r * (0.8 + Math.random() * 0.4)
      this.host.glow(x + Math.cos(a) * rr, 0.1 + (k / n) * 0.6, z + Math.sin(a) * rr, -Math.sin(a) * 0.025, 0.06 + Math.random() * 0.04, Math.cos(a) * 0.025, 0.8 + Math.random() * 0.4, color, size)
    }
  }

  // ---------------------------------------------------------------- 스킬마다 (기본 스킬 id — 트리 스킬은 base 를 쓴다)

  /** 시전 (sim 'skill' 이벤트). 고유 연출이 있으면 true */
  cast(id: string, c: FxAt): boolean {
    const h = this.host
    const { x, z, aim } = c
    const dx = Math.cos(aim)
    const dz = Math.sin(aim)
    if (c.ult) this.rune(x, z, RUNE[id] ?? 0xffe0a0, 2.4, 1.5)
    else if (RUNE[id]) this.rune(x, z, RUNE[id], 1.7, 1)
    switch (id) {
      case 'ironwall': // 쇳빛 방벽: 솟는 기둥 + 단단한 고리 + 쇳불티
        this.pillar(x, z, 0x9ac8ff, 0.9, 2.6, 0.7)
        this.wave(x, z, 0x9ac8ff, 2.2, 0.4)
        this.sparks(x, 1, z, 0xd8ecff, 14, 0.09)
        return true
      case 'barrage': // 격정 연주: 음표가 쏟아진다
        this.glyphs(x, z, '♪', 0xff7aa8, 7, 1.0)
        this.glyphs(x, z, '♫', 0xffc46a, 4, 1.0)
        this.sparks(x, 1, z, 0xff9ac8, 10, 0.07)
        return true
      case 'roar': // 포효: 시전 땐 짧은 섬광 (충격은 aoe 에서)
        h.impact(x, 1.2, z, 0xffa04a, 3)
        return true
      case 'pierce': // 관통탄: 총구 둘레로 금빛 탄이 장전된다
        this.spiral(x, z, 0xffd86a, 12, 0.45, 0.6)
        this.beam(x, z, aim, 3, 0xffd86a, 0.25, 0.25)
        return true
      case 'grenade': // 던지는 손 (터짐은 aoe)
        this.sparks(x + dx * 0.5, 1, z + dz * 0.5, 0xffc070, 5, 0.05, 0.3, 0.5)
        return true
      case 'composure': // 침착: 푸른 고요 — 몸 둘레 나선 + 조준선 고리
        this.spiral(x, z, 0x7ac8ff, 20, 0.55)
        this.wave(x, z, 0x7ac8ff, 1.6, 0.6, 1.4, 1.2)
        return true
      case 'broadcast': // 생중계: 퍼지는 전파 셋
        for (let i = 0; i < 3; i++) setTimeout(() => this.wave(x, z, 0xb99cff, 9, 0.9, 0.4, 1.3), i * 180)
        this.glyphs(x, z, '●', 0xff5a5a, 1, 0, 1.2, 0.5)
        return true
      case 'fanfire': // 난사: 부채꼴 총구 불
        this.fan(x, z, aim, 0.3, 4, 0xffc070, 0.22, 2.2)
        this.sparks(x + dx * 0.7, 0.9, z + dz * 0.7, 0xffe0a0, 12, 0.14, 0.3, 0.6, 0.03)
        return true
      case 'spotlight': // 무대 조명: 하늘에서 내리꽂는 빛기둥
        this.pillar(c.tx, c.tz, 0xfff0b0, 1.6, 6, 1.1, 1.6)
        this.wave(c.tx, c.tz, 0xfff0b0, 2.4, 0.6)
        return true
      case 'firstaid': // 응급 처치: 초록 빛기둥 + 십자
        this.pillar(x, z, 0x7ef0a0, 1.1, 3, 1.0)
        this.glyphs(x, z, '✚', 0x7ef0a0, 6, 1.4)
        this.wave(x, z, 0x7ef0a0, 4, 0.7)
        return true
      case 'flame': // 소독 화염: 불꽃 부채(던전은 둘레) — 터짐은 aoe
        return true
      case 'surgery': // 대수술: 크게 솟는 초록 기둥 · 십자 비
        this.pillar(x, z, 0x9affb8, 1.6, 5, 1.3, 2)
        this.glyphs(x, z, '✚', 0xb8ffc8, 12, 3, 1.4, 0.6)
        this.wave(x, z, 0x9affb8, 7, 0.9)
        h.light(x, 1.5, z, 0x9affb8, 16, 10, 0.4)
        return true
      case 'pancharge': // 달군 후라이팬: 열기 고리 + 불티
        this.wave(x, z, 0xff8a3a, 3, 0.45)
        this.spiral(x, z, 0xffa040, 16, 0.5)
        this.smoke(x, z, 0x6a5a50, 4, 0.6, 0.35, 0.3)
        return true
      case 'oil': // 기름: 터짐은 aoe
        return true
      case 'kitchen': // 주방 대참사: 칼바람은 show (박자마다)
        this.sparks(x, 0.8, z, 0xffffff, 12, 0.12)
        return true
      case 'catstep': // 고양이 걸음: 사뿐한 빛 · 발자국
        this.glyphs(x, z, '✦', 0xbfe8ff, 3, 0.8, 0.9, 0.45)
        this.spiral(x, z, 0xbfe8ff, 14, 0.45, 0.55)
        return true
      case 'railshot': // 관통 저격: 길고 굵은 광선
        this.beam(x, z, aim, 22, 0x9ae8ff, 0.7, 0.5, 0.9, 2.6)
        h.impact(x + dx * 0.8, 1, z + dz * 0.8, 0x9ae8ff, 3)
        this.sparks(x + dx * 0.8, 1, z + dz * 0.8, 0xd8f8ff, 10, 0.12, 0.3)
        h.shake(0.3)
        return true
      case 'ninelives': // 아홉 목숨: 금빛 아홉 불꽃이 몸을 돈다
        for (let k = 0; k < 9; k++) {
          const a = (k / 9) * Math.PI * 2
          h.glow(x + Math.cos(a) * 0.7, 1.1, z + Math.sin(a) * 0.7, -Math.sin(a) * 0.03, 0.03, Math.cos(a) * 0.03, 1.2, 0xffd86a, 1)
        }
        this.wave(x, z, 0xffd86a, 2, 0.5)
        return true
      case 'flash': // 섬광: 하얗게 번쩍 (기절 고리는 aoe)
        h.impact(x, 1, z, 0xffffff, 6)
        h.light(x, 1.2, z, 0xffffff, 30, 10, 0.12)
        return true
      case 'mirror': // 후광: 머리 위 금빛 고리 + 반짝
        this.wave(x, z, 0xfff0a0, 2.4, 0.6)
        this.pillar(x, z, 0xfff0a0, 0.7, 2.4, 0.8, 1.4)
        this.glyphs(x, z, '✦', 0xfff0a0, 5, 0.9)
        return true
      case 'supernova': // 초신성: 시전 땐 빨려 드는 빛 (터짐은 aoe)
        h.impact(x, 1.2, z, 0xffffff, 5)
        return true
      case 'stunt': // 스턴트: 구르며 부채꼴 총구 불 + 흙먼지
        this.fan(x, z, aim, 0.35, 4, 0xffc070, 0.22, 2)
        this.smoke(x, z, 0xd8c8a8, 8, 0.6, 0.35, 0.45)
        return true
      case 'curtain': // 커튼콜: 붉은 막이 내리듯 — 붉은 파도 + 떨어지는 꽃잎
        this.wave(x, z, 0xd0506a, 7, 0.8)
        for (let k = 0; k < 24; k++) {
          const a = Math.random() * Math.PI * 2
          const d = Math.random() * 6
          h.glow(x + Math.cos(a) * d, 2.2 + Math.random(), z + Math.sin(a) * d, 0, -0.02, 0, 1.2, 0xff5a7a, 0.7)
        }
        return true
      case 'redcarpet': // 레드카펫: 발밑에 붉은 길
        this.beam(x, z, aim, 5, 0xff4a5a, 1.2, 0.8, 0.05, 1.6)
        this.glyphs(x, z, '★', 0xffd86a, 4, 1)
        return true
      case 'overdrive': // 폭주: 노란 번개 기둥 + 튀는 전기
        this.pillar(x, z, 0xfff07a, 0.6, 3.6, 0.5, 2.4)
        this.sparks(x, 1, z, 0xfff07a, 20, 0.16, 0.25, 0.6)
        h.light(x, 1.2, z, 0xfff07a, 18, 8, 0.2)
        return true
      case 'shout': // 고함: 앞으로 퍼지는 부채꼴 음파 (aoe 도 같은 자리)
        this.fan(x, z, aim, 0.5, 6, 0xffb46a, 0.35, 1.8)
        setTimeout(() => this.fan(x, z, aim, 0.5, 6, 0xffb46a, 0.3, 1.2), 110)
        return true
      case 'kingrage': // 킹의 분노: 붉은 불꽃이 솟는다 + 왕관
        this.spiral(x, z, 0xff5a3a, 22, 0.55, 0.8)
        this.glyphs(x, z, '★', 0xffd86a, 3, 0.6, 1.2, 0.6)
        this.wave(x, z, 0xff5a3a, 2.5, 0.45)
        return true
      case 'advice': // 훈수: 채팅이 쏟아진다 — 물음표 · 느낌표
        this.glyphs(x, z, '?', 0xd8a8ff, 5, 3, 1.3, 0.55)
        this.glyphs(x, z, '!', 0xffd86a, 4, 3, 1.3, 0.55)
        this.wave(x, z, 0xb08aff, 8, 0.7)
        return true
      case 'cluck': // 꼬꼬꼬: 깃털 (터짐은 aoe)
        return true
      case 'kenwang': // 켠왕: 버티는 방패 — 초록 금빛 기둥 + 고리
        this.pillar(x, z, 0xd8ff7a, 1.1, 3.4, 1.0)
        this.wave(x, z, 0xd8ff7a, 6, 0.7)
        this.glyphs(x, z, '★', 0xd8ff7a, 3, 0.8, 1.3, 0.55)
        return true
      case 'snack': // 치킨 나눔: 따뜻한 회복 기둥 + 십자
        this.pillar(x, z, 0xffc06a, 1.1, 3, 1)
        this.glyphs(x, z, '✚', 0xffd890, 6, 1.6)
        this.wave(x, z, 0xffc06a, 7, 0.7)
        return true
      case 'trap': // 덫 놓기: 쇳빛 반짝 (터짐은 aoe)
        this.sparks(c.tx, 0.3, c.tz, 0xd8d8e8, 8, 0.05, 0.4, 0.5)
        this.wave(c.tx, c.tz, 0xd8d8e8, 1, 0.4)
        return true
      case 'angelshot': // 천사의 한 발: 굵은 금빛 광선 + 깃털 (던전의 휘두르는 기둥은 show)
        this.beam(x, z, aim, 18, 0xfff0b0, 1.6, 0.5, 0.9, 2.4)
        for (let k = 0; k < 16; k++) {
          const t = Math.random() * 18
          h.glow(x + dx * t, 1 + Math.random(), z + dz * t, 0, 0.02, 0, 1, 0xffffff, 0.8)
        }
        h.light(x + dx * 2, 1.2, z + dz * 2, 0xfff0b0, 24, 12, 0.3)
        h.shake(0.4)
        return true
      case 'catwalk': // 런웨이: 분홍 빛길 + 플래시
        this.beam(x, z, aim, 4, 0xff9ac8, 1, 0.6, 0.05, 1.6)
        this.glyphs(x, z, '✦', 0xffffff, 6, 1.6, 0.8, 0.45)
        return true
      case 'flashbulb': // 플래시 세례: 터짐은 aoe(커서 자리)
        return true
      case 'encore': // 앙코르: 금빛 기둥 + 음표 + 색종이
        this.pillar(x, z, 0xffd86a, 1, 3.6, 1)
        this.glyphs(x, z, '♪', 0xffd86a, 5, 1.2)
        this.glyphs(x, z, '★', 0xff9ac8, 4, 1.2)
        return true
      case 'bladewind': // 칼바람: 시전 땐 짧은 회오리 (터짐은 aoe)
        for (let k = 0; k < 4; k++) setTimeout(() => this.slash(x, z, aim + (k * Math.PI) / 2, 3.2, 0xc8e4ff, 0.28, 1.2), k * 60)
        return true
    }
    return false
  }

  /** 궁극기 공연의 한 박자 (sim 'show' 이벤트 — k 번째). 박자가 잦은 것(레드카펫 · 침착 모드)은 가볍게 */
  show(id: string, k: number, c: FxAt): void {
    const h = this.host
    const { x, z, aim, tx, tz, r } = c
    const boom = (bx: number, bz: number, color: number, br: number, shake: number) => {
      this.rays(bx, bz, color, br * 1.1, 0.4, 2)
      this.wave(bx, bz, color, br, 0.5, 0.3, 2)
      h.impact(bx, 1, bz, color, br * 1.4)
      this.sparks(bx, 0.8, bz, color, 22, 0.18, 0.6, 0.9, 0.14)
      h.light(bx, 1.4, bz, color, 26, br * 3, 0.25)
      h.shake(shake)
    }
    switch (id) {
      case 'roar': // 고기 폭풍: 붉은 고기 자국이 둘레를 휩쓸고 육즙이 튄다 · 끝에는 내리찍기
        if (k === 0) {
          boom(x, z, 0xff6a3a, r, 0.7)
          setTimeout(() => this.wave(x, z, 0xffc890, r * 1.1, 0.5, 0.4, 1.4), 110)
          this.smoke(x, z, 0x8a6a58, 14, r * 0.8, 0.6, 0.45)
          for (let i = 0; i < 6; i++) this.pillar(x + Math.cos(i * 1.047) * r * 0.6, z + Math.sin(i * 1.047) * r * 0.6, 0xff7a3a, 0.5, 2.6, 0.6)
          break
        }
        this.slash(x, z, k * 2.1, r, 0xff5a3a, 0.3, 2.2, 0.8)
        this.slash(x, z, k * 2.1 + Math.PI, r * 0.8, 0xffb070, 0.3, 1.6, 0.6)
        this.sparks(x, 0.9, z, k & 1 ? 0xff8a5a : 0xffd0a0, 9, 0.2, 0.4, 0.9, 0.05)
        this.smoke(x, z, 0xb89a80, 2, r * 0.8, 0.4, 0.3)
        break
      case 'kitchen': // 주방 대참사: 칼바람 · 끝에는 불기둥
        if (k === 0) {
          boom(x, z, 0xff8a3a, r, 0.6)
          this.pillar(x, z, 0xff7a2a, 2, 7, 0.9, 2.2)
          for (let i = 0; i < 40; i++) {
            const a = Math.random() * Math.PI * 2
            const d = Math.random() * r * 0.8
            h.glow(x + Math.cos(a) * d, 0.2, z + Math.sin(a) * d, 0, 0.1 + Math.random() * 0.12, 0, 0.6 + Math.random() * 0.4, i % 3 ? 0xff8a3a : 0xffd26a, 1.1)
          }
          break
        }
        this.slash(x, z, k * 2.1, r, 0xffc890, 0.3, 1.8, 0.8)
        this.slash(x, z, k * 2.1 + Math.PI, r, 0xff7a2a, 0.42, 1.8, 0.6)
        this.sparks(x, 0.8, z, 0xffffff, 6, 0.18, 0.3, 0.7, 0.03)
        break
      case 'barrage': // 격정 연주: 앞으로 뻗는 음파
        this.fan(x, z, aim, 0.38, r, 0xff7aa8, 0.3, 1.8)
        this.glyphs(x + Math.cos(aim) * r * 0.5, z + Math.sin(aim) * r * 0.5, k & 1 ? '♫' : '♪', 0xffa0c0, 2, 0.9, 0.7, 0.45)
        break
      case 'composure': { // 침착 모드: 떠오른 몸에서 적에게 꽂히는 푸른 빛줄기
        const a = Math.atan2(tz - z, tx - x)
        this.beam(x, z, a, Math.hypot(tx - x, tz - z), 0x7ac8ff, 0.22, 0.18, 1.3, 2.6)
        h.impact(tx, 0.9, tz, 0x9ad8ff, 1.3)
        this.sparks(tx, 0.9, tz, 0xbfe8ff, 3, 0.1, 0.3, 0.6)
        break
      }
      case 'surgery': // 대수술: 메스 셋이 둘레를 돌며 벤다 · 초록 십자
        for (let i = 0; i < 3; i++) this.slash(x, z, k * 0.7 + (i * Math.PI * 2) / 3, r * (1 - i * 0.22), i === 1 ? 0xe8fff0 : 0x7af0a0, 0.3, 0.75, 0.5 + i * 0.35)
        this.wave(x, z, 0x9affb8, r, 0.4, r * 0.5, 1)
        this.glyphs(x, z, '✚', 0xb8ffc8, 2, r * 0.6, 0.9, 0.5)
        break
      case 'ninelives': { // 아홉 목숨: 잔상 → 엇갈린 발톱 자국
        const a = Math.atan2(tz - z, tx - x)
        const d = Math.hypot(tx - x, tz - z)
        if (d > 0.3) this.beam(x, z, a, d, 0xffd86a, 0.35, 0.3, 0.7, 2)
        this.slash(tx, tz, a + 0.7, r, 0xffc850, 0.3, 1.3, 0.7)
        this.slash(tx, tz, a - 0.9, r * 0.9, 0xffe8c8, 0.3, 0.8, 1.1)
        h.impact(tx, 1, tz, 0xffd86a, 1.7)
        this.sparks(tx, 0.9, tz, 0xffe8a0, 10, 0.16, 0.35, 0.8)
        h.shake(0.12)
        break
      }
      case 'supernova': // 초신성: 둘레의 빛이 빨려 든다 (터짐은 aoe)
        this.rune(x, z, 0xfff0b0, r * 0.7, 0.9, 1.6)
        for (let i = 0; i < 60; i++) {
          const a = Math.random() * Math.PI * 2
          const d = r * (0.4 + Math.random() * 0.6)
          h.glow(x + Math.cos(a) * d, 0.3 + Math.random(), z + Math.sin(a) * d, (-Math.cos(a) * d) / 42, 0.03, (-Math.sin(a) * d) / 42, 0.7, i % 3 ? 0xffe890 : 0xffffff, 1.1)
        }
        for (let i = 0; i < 3; i++) setTimeout(() => this.wave(x, z, 0xffe890, 0.4, 0.35, r * (1 - i * 0.2), 1.4), i * 160)
        h.light(x, 2, z, 0xfff0b0, 20, r * 2, 0.7)
        break
      case 'redcarpet': // 레드카펫: 돌며 뿌리는 붉은 길과 꽃잎
        if (k % 3 === 0) this.slash(x, z, aim, 1.9, 0xff4a5a, 0.3, 1.8, 0.8)
        if (k % 6 === 0) this.wave(x, z, 0xff4a5a, 3.2, 0.5, 0.6, 1.2)
        this.sparks(x + Math.cos(aim) * 0.7, 0.9, z + Math.sin(aim) * 0.7, k & 1 ? 0xffd86a : 0xff7a8a, 3, 0.16, 0.35, 0.7, 0.05)
        if (k % 10 === 0) this.glyphs(x, z, '★', 0xffd86a, 2, 1.4, 1, 0.5)
        break
      case 'kingrage': // 킹의 분노: 발을 구를수록 커지는 충격파
        this.wave(x, z, 0xff5a3a, r, 0.45, 0.4, 2)
        this.rays(x, z, 0xffb050, r * 0.8, 0.3, 1.4)
        this.smoke(x, z, 0x8a7060, 5 + k * 2, r * 0.7, 0.5, 0.4)
        this.sparks(x, 0.3, z, 0xff8a4a, 8 + k * 3, 0.14 + k * 0.02, 0.5, 0.9, 0.1)
        h.shake(0.18 + k * 0.08)
        if (k >= 3) for (let i = 0; i < 6; i++) this.pillar(x + Math.cos(i * 1.047 + k) * r * 0.6, z + Math.sin(i * 1.047 + k) * r * 0.6, 0xff5a3a, 0.45, 2 + k * 0.3, 0.5)
        if (k === 5) this.glyphs(x, z, '★', 0xffd86a, 6, 2, 1.2, 0.7)
        break
      case 'kenwang': // 켠왕: 거인의 발구름 · 끝에는 "클리어"
        if (k < 0) {
          boom(x, z, 0xd8ff7a, r, 0.8)
          setTimeout(() => boom(x, z, 0xffe07a, r * 0.8, 0.4), 140)
          this.pillar(x, z, 0xd8ff7a, 2.2, 8, 1, 2.2)
          this.glyphs(x, z, '★', 0xffe07a, 12, 3, 1.4, 0.7)
          break
        }
        this.wave(x, z, 0xd8ff7a, r, 0.5, 0.5, 1.8)
        this.smoke(x, z, 0x8a8a68, 7, r * 0.7, 0.5, 0.4)
        this.sparks(x, 0.3, z, 0xe8ff9a, 10, 0.16, 0.45, 0.8, 0.1)
        h.shake(0.22)
        break
      case 'angelshot': // 천사의 한 발: 떠오른 몸에서 뻗는 굵은 기둥이 조준을 따라 돈다
        this.beam(x, z, aim, r, 0xfff0b0, 1.7, 0.26, 1, 2.6)
        this.beam(x, z, aim, r, 0xffffff, 0.6, 0.22, 1, 3)
        for (let i = 0; i < 8; i++) {
          const t = Math.random() * r
          h.glow(x + Math.cos(aim) * t, 0.8 + Math.random(), z + Math.sin(aim) * t, 0, 0.03, 0, 0.7, i & 1 ? 0xffffff : 0xffe8a0, 0.9)
        }
        this.slash(x, z, aim + Math.PI, 1.5, 0xffffff, 0.24, 1.2, 1.9) // 등 뒤의 빛 날개
        h.light(x + Math.cos(aim) * 2, 1.4, z + Math.sin(aim) * 2, 0xfff0b0, 22, 12, 0.2)
        h.shake(0.16)
        break
      case 'encore': // 앙코르: 검무 — 앞으로 날아가는 검기 · 마지막은 둘레 전체와 색종이
        if (k === 4) {
          for (let i = 0; i < 4; i++) this.slash(x, z, i * 1.57, r, i & 1 ? 0xffd86a : 0xff9ac8, 0.42, 1.3, 0.4 + i * 0.3)
          boom(x, z, 0xffd0f0, r, 0.45)
          this.glyphs(x, z, '★', 0xffd86a, 6, r * 0.6, 1.2, 0.5)
          this.glyphs(x, z, '♪', 0xff9ac8, 6, r * 0.6, 1.2, 0.5)
          break
        }
        for (let i = 0; i < 3; i++) setTimeout(() => this.slash(x + Math.cos(aim) * r * 0.22 * i, z + Math.sin(aim) * r * 0.22 * i, aim, r * (0.4 + i * 0.12), i ? 0xffd86a : 0xffb8e0, 0.3, 1.3, 0.8), i * 45)
        this.fan(x, z, aim, 0.75, r, 0xffc0e0, 0.3, 0.7)
        this.glyphs(x, z, '♪', 0xffd86a, 1, 1, 0.9, 0.5)
        h.shake(0.1)
        break
      case 'spotlight': { // 스포트라이트: 무대 위 폭죽 · 막이 내릴 때 한꺼번에
        const col = [0xff7a9a, 0x7ad8ff, 0xffe07a, 0xb99cff, 0x8affa0]
        if (k === 0) {
          boom(x, z, 0xfff0b0, r, 0.6)
          for (let i = 0; i < 6; i++) {
            const a = i * 1.047
            setTimeout(() => {
              h.impact(x + Math.cos(a) * r * 0.6, 1.4, z + Math.sin(a) * r * 0.6, col[i % 5], 3)
              this.sparks(x + Math.cos(a) * r * 0.6, 1.4, z + Math.sin(a) * r * 0.6, col[i % 5], 16, 0.16, 0.7, 0.9, 0.1)
            }, i * 60)
          }
          break
        }
        this.pillar(x, z, col[k % 5], 0.5, 5, 0.5, 2)
        this.rays(x, z, col[k % 5], r, 0.35, 2)
        h.impact(x, 1.2, z, col[k % 5], 3)
        this.sparks(x, 1.2, z, col[k % 5], 24, 0.17, 0.7, 0.9, 0.12)
        this.sparks(x, 1.2, z, 0xffffff, 8, 0.1, 0.5, 0.6, 0.12)
        h.light(x, 1.6, z, col[k % 5], 20, 8, 0.2)
        h.shake(0.12)
        break
      }
    }
  }

  /** 범위 터짐 (sim 'aoe' 이벤트). 고유 연출이 있으면 true */
  aoe(id: string, c: FxAt): boolean {
    const h = this.host
    const { x, z, r } = c
    switch (id) {
      case 'grenade': // 불덩이 + 충격파 + 솟는 연기 + 불티
        this.rays(x, z, 0xffb060, r * 1.2, 0.3)
        h.impact(x, 0.9, z, 0xffa040, r * 1.4)
        this.wave(x, z, 0xff8a3a, r * 1.15, 0.45, 0.3, 1.8)
        this.sparks(x, 0.6, z, 0xffb050, 26, 0.16, 0.6, 0.9, 0.14)
        this.smoke(x, z, 0x3a3530, 10, r * 0.5, 0.7, 0.55)
        h.light(x, 1, z, 0xff8a3a, 30, r * 3, 0.25)
        h.shake(0.35)
        return true
      case 'roar': // 땅을 울리는 충격파 둘 + 흙먼지
        this.wave(x, z, 0xffa04a, r * 1.1, 0.5, 0.4, 1.8)
        setTimeout(() => this.wave(x, z, 0xffd0a0, r * 0.9, 0.4, 0.3, 1.2), 90)
        this.smoke(x, z, 0x8a7a68, 12, r * 0.8, 0.55, 0.4)
        h.shake(0.35)
        return true
      case 'flame': // 불꽃 바다: 솟는 불티 + 연기
        this.wave(x, z, 0xff7a2a, r, 0.4, 0.3, 1.6)
        for (let k = 0; k < 34; k++) {
          const a = Math.random() * Math.PI * 2
          const d = Math.random() * r
          h.glow(x + Math.cos(a) * d, 0.2, z + Math.sin(a) * d, Math.cos(a) * 0.02, 0.08 + Math.random() * 0.08, Math.sin(a) * 0.02, 0.5 + Math.random() * 0.3, k % 3 ? 0xff8a3a : 0xffd26a, 1)
        }
        this.smoke(x, z, 0x4a3a30, 6, r * 0.7, 0.5, 0.4)
        return true
      case 'oil': // 기름 방울 + 바닥에 번지는 빛
        this.wave(x, z, 0xe8d060, r, 0.5, 0.3, 1.1)
        return false // 기름 방울(조각)은 렌더러의 옛 연출을 함께 쓴다
      case 'ironwall': // 철벽: 땅을 쿵 — 쇳빛 충격파 + 흙먼지
        this.wave(x, z, 0x9ac8ff, r, 0.4, 0.3, 1.8)
        this.smoke(x, z, 0x8a8a90, 8, r * 0.7, 0.5, 0.4)
        h.shake(0.25)
        return true
      case 'broadcast': // 생중계 · 엑스레이: 카메라 플래시
      case 'mirror': { // 후광: 금빛으로 터지는 빛
        const col = id === 'mirror' ? 0xfff0a0 : 0xe0d0ff
        this.rays(x, z, col, r, 0.35, 1.8)
        h.impact(x, 1.2, z, col, r)
        h.light(x, 1.4, z, col, 22, r * 2, 0.15)
        return true
      }
      case 'flash': // 섬광 고리
        this.rays(x, z, 0xffffff, r)
        this.wave(x, z, 0xffffff, r * 1.1, 0.3, 0.3, 2.2)
        this.sparks(x, 1, z, 0xffffff, 14, 0.15, 0.25, 0.6)
        return true
      case 'supernova': // 초신성: 흰 핵 · 두 겹 충격파 · 사방으로 튀는 빛 · 크게 흔들림
        this.rays(x, z, 0xfff0b0, r * 1.3, 0.6, 2.4)
        h.impact(x, 1.2, z, 0xffd86a, r * 1.6)
        this.wave(x, z, 0xfff0b0, r * 1.15, 0.6, 0.4, 2.2)
        setTimeout(() => this.wave(x, z, 0xffd86a, r * 0.9, 0.5, 0.3, 1.6), 120)
        this.pillar(x, z, 0xfff0b0, 1.6, 6, 0.7, 2)
        this.sparks(x, 1, z, 0xfff0b0, 40, 0.24, 0.7, 1)
        h.light(x, 1.5, z, 0xfff0b0, 40, r * 3, 0.35)
        h.shake(0.6)
        return true
      case 'cluck': // 꼬꼬꼬: 깃털이 흩날린다 + 충격파
        this.wave(x, z, 0xfff6e0, r, 0.4)
        for (let k = 0; k < 16; k++) {
          const a = Math.random() * Math.PI * 2
          h.puff(x, 0.8, z, Math.cos(a) * 0.05, 0.03, Math.sin(a) * 0.05, 1.2, 0xffffff, 0.18, 0.8)
        }
        return true
      case 'bladewind': // 칼바람: 하얀 바람 고리 + 날리는 조각
        for (let k = 0; k < 3; k++) this.slash(x, z, k * 2.1, r, 0xc8e4ff, 0.4, 0.9, 0.4 + k * 0.4)
        this.wave(x, z, 0xe8f4ff, r * 1.1, 0.4, 0.3, 1.7)
        this.sparks(x, 0.6, z, 0xe8f4ff, 18, 0.2, 0.35, 0.6, 0.02)
        return true
      case 'trap': // 덫이 물었다: 쇳조각 + 충격파 + 섬광
        h.impact(x, 0.6, z, 0xd8d8ff, r * 1.6)
        this.wave(x, z, 0xd8d8ff, r * 1.1, 0.4, 0.3, 1.8)
        this.sparks(x, 0.4, z, 0xfff0d0, 18, 0.14, 0.4)
        h.shake(0.25)
        return true
      case 'flashbulb': // 사진기 섬광: 하얀 번쩍 + 빛살
        this.rays(x, z, 0xffffff, r)
        h.impact(x, 1, z, 0xffffff, r * 2)
        h.light(x, 1.2, z, 0xffffff, 26, r * 3, 0.12)
        this.wave(x, z, 0xffffff, r, 0.3, 0.3, 2)
        this.glyphs(x, z, '✦', 0xffffff, 4, r * 0.6, 0.6, 0.5)
        return true
      case 'echo': // 스킬 변형 "여진": 같은 자리에 한 번 더 — 금빛 충격파 · 불티
        this.rays(x, z, 0xffe08a, r, 0.3, 1.4)
        this.wave(x, z, 0xffe08a, r * 1.05, 0.4, 0.3, 1.6)
        this.sparks(x, 0.6, z, 0xffe08a, 14, 0.14, 0.4, 0.7)
        h.impact(x, 0.8, z, 0xffd86a, r * 1.4)
        return true
      case 'curtain':
      case 'shout':
      case 'catstep':
      case 'pancharge':
      case 'catwalk': // 시전 연출로 충분 — 작은 고리만
        this.wave(x, z, 0xffffff, r * 0.9, 0.3, 0.3, 0.6)
        return true
    }
    return false
  }

  // ---------------------------------------------------------------- 갱신

  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const l = this.live[i]
      l.life -= dt
      if (l.life <= 0) {
        this.end(i)
        continue
      }
      const t = 1 - l.life / l.max
      const e = 1 - (1 - t) * (1 - t) // 빠르게 퍼졌다 느려진다
      const fade = Math.min(1, t * 10) * (1 - t) * (1 - t)
      l.mat.opacity = l.peak * fade * 1.6
      if (l.kind === 'wave' || l.kind === 'rune') {
        l.obj.scale.setScalar(l.s0 + (l.s1 - l.s0) * e)
        l.obj.rotation.y += l.vy * dt
        if (l.kind === 'rune') l.mat.opacity = Math.min(1, t * 6) * Math.min(1, (1 - t) * 2.5)
      }
      else if (l.kind === 'pillar') l.obj.scale.set(l.s0 * (1 + 0.25 * t), 0.2 + (l.s1 - 0.2) * e, l.s0 * (1 + 0.25 * t))
      else if (l.kind === 'fan') l.obj.scale.setScalar(l.s0 + (l.s1 - l.s0) * e)
      else if (l.kind === 'beam') {
        const w = l.s0 + (l.s1 - l.s0) * t
        l.obj.scale.y = w
        l.obj.scale.z = w
      } else if (l.kind === 'glyph') {
        l.obj.position.y += l.vy * dt
        l.obj.scale.setScalar(l.s0 + (l.s1 - l.s0) * t)
        l.mat.opacity = Math.min(1, t * 8) * (1 - t)
        if (this.nearCam) l.mat.opacity *= ss(0.9, 2.6, l.obj.position.distanceTo(this.nearCam))
      }
    }
  }

  private end(i: number): void {
    const l = this.live[i]
    this.scene.remove(l.obj)
    const key = l.obj.userData.pool as string
    let pool = this.pools.get(key)
    if (!pool) this.pools.set(key, (pool = []))
    if (pool.length < 24) pool.push(l.obj)
    this.live.splice(i, 1)
  }

  clear(): void {
    while (this.live.length) this.end(this.live.length - 1)
  }

  dispose(): void {
    this.clear()
    for (const t of this.glyphTex.values()) t.dispose()
    this.geo.flat.dispose()
    this.geo.slash.dispose()
    this.geo.pillar.dispose()
    for (const g of this.geo.beams.values()) g.dispose()
    for (const g of this.geo.fans.values()) g.dispose()
  }
}
