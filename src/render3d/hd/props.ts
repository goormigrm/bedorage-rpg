// 붙박이 물건의 HD 모습: 문(출구 · 다음 막 · 타운 포털 · 시련) · 웨이포인트 · 상자 · 제단 · 항아리 · 보물 더미 (2026-12-23 그래픽 전환 —
// 전에는 검은 원판 · 주황 테 · 상자 도형). 모형 = kit (d_ 🌙 · b_ ☀), 빛 무늬 = decal, 소용돌이 · 빛기둥 = 아래 셰이더 둘.
// 움직임은 시계 하나(tickProps)를 같이 읽는다 — 물건마다 돌리는 코드가 없다.

import * as THREE from 'three'
import { DC_AURA, DC_POOL, decal } from './decal'
import { kitPart } from './kit'
import { KIT_SIZE } from './kitSizes'

const TIME = { value: 0 }
export const tickProps = (t: number): void => void (TIME.value = t)

const NOISE = /* glsl */ `
float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + vec2( 1, 1 ) ), f.x ), f.y ); }`

const light = (o: { frag: string; color: number; hot: number; solid: boolean }): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vU; varying vec3 vN, vV; void main() { vU = uv; vN = normalize( normalMatrix * normal ); vec4 p = modelViewMatrix * vec4( position, 1.0 ); vV = normalize( - p.xyz ); gl_Position = projectionMatrix * p; }',
    fragmentShader: `varying vec2 vU; varying vec3 vN, vV; uniform vec3 uC, uHot; uniform float uT, uA, uSolid;\n${NOISE}\n${o.frag}`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: o.solid ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: { uC: { value: new THREE.Color(o.color) }, uHot: { value: new THREE.Color(o.hot) }, uT: TIME, uA: { value: 1 }, uSolid: { value: o.solid ? 1 : 0 } },
  })

/** 소용돌이 문 (지름 2 인 원판 — 크기는 scale 로) */
export function vortex(color: number, hot: number, solid: boolean): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.CircleGeometry(1, 48),
    light({
      color, hot, solid,
      frag: /* glsl */ `void main() {
  vec2 p = vU * 2.0 - 1.0; float r = length( p ), a = atan( p.y, p.x );
  float s = a + 2.6 * log( r + 0.12 ) + uT * 1.3;
  vec2 q = vec2( cos( s ), sin( s ) ) * ( 1.4 + r );
  float n = vn( q * 2.2 + uT * 0.15 ) * 0.6 + vn( q * 5.1 - uT * 0.2 ) * 0.4;
  float arm = pow( 0.5 + 0.5 * sin( s * 3.0 + n * 4.0 ), 2.0 );
  float rim = exp( - abs( r - 0.93 ) * 26.0 ), core = exp( - r * r * 9.0 );
  float k = clamp( arm * 0.55 * ( 0.35 + n ) + rim + core * 0.7, 0.0, 1.4 );
  vec3 c = mix( uC * ( 0.35 + n * 0.9 ), uHot, clamp( k * 0.8, 0.0, 1.0 ) );
  float al = smoothstep( 1.0, 0.95, r ) * mix( 0.35 + k * 0.75, 0.88 + k * 0.12, uSolid );
  gl_FragColor = vec4( c * mix( 1.5, 1.0, uSolid ), clamp( al, 0.0, 1.0 ) * uA );
  #include <colorspace_fragment>
}`,
    }),
  )
  return m
}

/** 빛기둥: 아래가 밝고 위로 사라진다 · 가장자리는 옅다 */
export function beam(color: number, solid: boolean, r: number, h: number): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.8, r, h, 20, 1, true),
    light({
      color, hot: color, solid,
      frag: /* glsl */ `void main() {
  float f = pow( abs( dot( normalize( vN ), normalize( vV ) ) ), 2.0 );
  float n = vn( vec2( vU.x * 14.0, vU.y * 2.5 - uT * 0.8 ) );
  float al = pow( 1.0 - vU.y, 1.8 ) * f * ( 0.45 + 0.75 * n );
  gl_FragColor = vec4( uC * mix( 1.4, 1.0, uSolid ), min( 1.0, al * uA ) );
  #include <colorspace_fragment>
}`,
    }),
  )
  m.position.y = h / 2
  return m
}

/** 바닥 무늬 (시계를 같이 쓴다) */
function mark(shape: number, color: number, hot: number, solid: boolean, r: number, a = 1): THREE.Mesh {
  const d = decal(shape, color, hot, solid, 0.25)
  d.material.uniforms.uT = TIME as THREE.IUniform
  d.material.uniforms.uA.value = a
  d.material.uniforms.uS.value.set(r, r)
  d.scale.setScalar(r)
  d.position.y = 0.05
  return d
}

export function kitMesh(name: string, scale = 1): THREE.Mesh {
  const p = kitPart(name)
  const m = new THREE.Mesh(p.geo, p.mat)
  m.scale.setScalar(scale)
  m.castShadow = m.receiveShadow = true
  m.userData.sharedGeo = true
  return m
}

/** 빛나는 자리(짙은 색)의 색조를 바꾼 재질 — 같은 돌문을 문마다 다른 빛으로 */
const tints = new Map<string, THREE.MeshStandardMaterial>()
function tinted(name: string, color: number): THREE.MeshStandardMaterial {
  const key = `${name}:${color}`
  let m = tints.get(key)
  if (!m) {
    m = kitPart(name).mat.clone()
    const c = { value: new THREE.Color(color) }
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTint = c
      sh.fragmentShader = 'uniform vec3 uTint;\n' + sh.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `{ vec3 gc = texture2D( map, vMapUv ).rgb; float mx = max( gc.r, max( gc.g, gc.b ) ), mn = min( gc.r, min( gc.g, gc.b ) );
        float gk = smoothstep( 0.4, 0.8, ( mx - mn ) / max( mx, 0.001 ) ) * smoothstep( 0.15, 0.5, mx );
        diffuseColor.rgb = mix( diffuseColor.rgb, uTint * mx * 0.4, gk ); totalEmissiveRadiance += uTint * mx * gk * 2.6; }`,
      )
    }
    m.customProgramCacheKey = () => 'kit-tint'
    tints.set(key, m)
  }
  return m
}

/** 돌문 고리 (☀ 무지개 문) + 소용돌이 + 발치 빛. size = 모형 배율 */
export function gate(bright: boolean, color: number, hot: number, size = 1): THREE.Group {
  const g = new THREE.Group()
  const name = bright ? 'b_portalb' : 'd_portal'
  const ring = kitMesh(name, size)
  if (!bright) ring.material = tinted(name, color)
  const [w, h] = KIT_SIZE[name] ?? [2.4, 2.6]
  const v = vortex(color, hot, bright)
  // 고리 구멍의 자리 · 크기 (모형을 재서 적었다)
  if (bright) {
    v.scale.set(w * 0.27 * size, h * 0.36 * size, 1)
    v.position.y = h * 0.42 * size
  } else {
    v.scale.setScalar(h * 0.31 * size)
    v.position.y = h * 0.57 * size
  }
  const l = new THREE.PointLight(color, 10, 7, 1.5)
  l.position.set(0, 1.2 * size, 0.5)
  g.add(ring, v, mark(DC_POOL, color, hot, bright, 1.5 * size, 0.5), l)
  g.rotation.y = Math.PI / 4
  return g
}

/** 타운 포털: 틀 없이 공중에 열린 길쭉한 소용돌이. tall = 시련 뒤 마을로 가는 문 (하늘로 솟는 빛기둥) */
export function rift(bright: boolean, tall: boolean): THREE.Group {
  const g = new THREE.Group()
  const color = tall ? (bright ? 0x8a3cff : 0x9a5aff) : bright ? 0x2a6cff : 0x3a7cff
  const hot = tall ? 0xf0dcff : 0xd8ecff
  const v = vortex(color, hot, bright)
  v.scale.set(0.68, 1.05, 1)
  v.position.y = 1.12
  const l = new THREE.PointLight(color, 10, 7, 1.4)
  l.position.set(0, 1.2, 0.3)
  g.add(v, mark(DC_AURA, color, hot, bright, 1.15, 0.9), beam(color, bright, tall ? 0.75 : 0.6, tall ? 9 : 2.6), l)
  g.rotation.y = Math.PI / 4
  return g
}

export function waypoint(bright: boolean): THREE.Group {
  const g = new THREE.Group()
  const top = (KIT_SIZE[bright ? 'b_wp' : 'd_wp'] ?? [2.6, 0.3])[1]
  const a = mark(DC_AURA, bright ? 0x1a7cff : 0x4aa0ff, bright ? 0x0a4ac0 : 0xd0e8ff, bright, 1.0)
  a.position.y = top + 0.02
  const l = new THREE.PointLight(0x6aa8ff, 7, 6, 1.5)
  l.position.y = 1
  const b = beam(bright ? 0x4a9cff : 0x5aa8ff, bright, 0.85, 2.4)
  b.position.y += top
  g.add(kitMesh(bright ? 'b_wp' : 'd_wp'), a, b, l)
  return g
}

/** 뚜껑 자리 (키의 몇 배) */
const LID = 0.56
const cut = new Map<string, Promise<{ body: THREE.BufferGeometry; lid: THREE.BufferGeometry }>>()
/** 닫힌 상자 모형을 뚜껑 높이에서 둘로 나눈다 (점은 같이 쓰고 면 목록만 다르다) */
function split(name: string): Promise<{ body: THREE.BufferGeometry; lid: THREE.BufferGeometry }> {
  let c = cut.get(name)
  if (!c) {
    const p = kitPart(name)
    c = p.ready.then(() => {
      const pos = p.geo.getAttribute('position')
      const idx = p.geo.index!
      const y = p.size[1] * LID
      const out: [number[], number[]] = [[], []]
      for (let i = 0; i < idx.count; i += 3) {
        const v = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)]
        out[(pos.getY(v[0]) + pos.getY(v[1]) + pos.getY(v[2])) / 3 > y ? 1 : 0].push(...v)
      }
      const [body, lid] = out.map((v) => {
        const g = new THREE.BufferGeometry()
        for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, p.geo.getAttribute(k))
        g.setIndex(v)
        g.boundingSphere = p.geo.boundingSphere
        return g
      })
      p.mat.side = THREE.DoubleSide
      return { body, lid }
    })
    cut.set(name, c)
  }
  return c
}

/** 열리는 상자: 자식 가운데 userData.lid 가 뚜껑 (rotation.x 를 음수로 돌리면 뒤로 젖혀진다) */
export function chest(name: string): THREE.Group {
  const g = new THREE.Group()
  const p = kitPart(name)
  const [w, h, d] = p.size
  const lid = new THREE.Group()
  lid.position.set(0, h * LID, -d * 0.42)
  lid.userData.lid = true
  const dark = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.84, d * 0.8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x140c06 }))
  dark.position.y = h * (LID - 0.08)
  g.add(dark, lid)
  void split(name).then((c) => {
    const body = new THREE.Mesh(c.body, p.mat)
    const top = new THREE.Mesh(c.lid, p.mat)
    top.position.set(0, -h * LID, d * 0.42)
    for (const m of [body, top]) m.castShadow = m.receiveShadow = m.userData.sharedGeo = true
    g.add(body)
    lid.add(top)
  })
  return g
}

/** 저주받은 상자 둘레의 룬 고리 · 제단 바닥 빛 */
export const runeRing = (color: number, hot: number, bright: boolean, r: number): THREE.Mesh => mark(DC_AURA, color, hot, bright, r)

const USED = ['portal|b_portalb', 'wp', 'cursed', 'goldc', 'chest', 'hoard', 'urn1', 'shrine', 'fire', 'stash', 'trial']
/** 지역 덮개가 걷히기 전에 받아 둔다 (한 번 받으면 그대로) */
export const loadProps = (bright: boolean): Promise<unknown> =>
  Promise.all(USED.map((n) => kitPart(bright ? (n.split('|')[1] ?? `b_${n}`) : `d_${n.split('|')[0]}`).ready))
