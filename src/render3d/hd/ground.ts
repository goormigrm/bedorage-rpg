// HD 바닥 (2026-12-23 그래픽 전환): 사진에서 뜬 재질 넷(색 · 노멀 · 높이)을 섞기 지도로 — 높이를 견줘 섞어 돌 틈에 흙이, 흙 위에 풀이 앉는다.
// 전에는 칸당 24px 캔버스 그림 한 장이라 단색 판으로 보였다. 재질은 tools/art/packground.py (Poly Haven CC0).

import * as THREE from 'three'
import type { GameMap } from '../../core/map'
import { retry } from './load'
import { IF_LITE } from './lod'
import { MARGIN, type Splat } from './splat'

const SIZE = 1024
const LAYERS = 4
const cache = new Map<string, Promise<[THREE.DataArrayTexture, THREE.DataArrayTexture]>>()

async function strip(url: string, srgb: boolean): Promise<THREE.DataArrayTexture> {
  const bmp = await retry(async () => {
    const r = await fetch(url)
    if (!r.ok) throw new Error(`${r.status} ${url}`)
    return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' })
  })
  const c = new OffscreenCanvas(SIZE, SIZE * LAYERS)
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(bmp, 0, 0)
  bmp.close()
  const t = new THREE.DataArrayTexture(new Uint8Array(g.getImageData(0, 0, SIZE, SIZE * LAYERS).data.buffer), SIZE, SIZE, LAYERS)
  t.format = THREE.RGBAFormat
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

const KEEP = 3 // 지금 · 바로 앞 · 짓는 중 — 한 벌이 그래픽 메모리 약 44MB 라 다 붙들면 1.4GB 까지 갔다

/** 재질 묶음 받기 (최근 KEEP 벌만 둔다 — 버린 것은 브라우저 캐시에서 다시 받는다) */
export function groundSet(key: string): Promise<[THREE.DataArrayTexture, THREE.DataArrayTexture]> {
  let p = cache.get(key)
  if (!p) {
    const url = `${import.meta.env.BASE_URL}hd/ground/${key}`
    p = Promise.all([strip(`${url}_c.webp`, true), strip(`${url}_n.webp`, false)])
    p.catch(() => cache.delete(key)) // 끝내 못 받았으면 다음에 들를 때 처음부터
  }
  // 다시 쓴 것을 맨 뒤로 — 맨 앞이 가장 오래된 것
  cache.delete(key)
  cache.set(key, p)
  for (const [k, old] of cache) {
    if (cache.size <= KEEP) break
    cache.delete(k)
    void old.then((ts) => ts.forEach((t) => t.dispose())).catch(() => {})
  }
  return p
}

const empty = (() => {
  let t: THREE.DataArrayTexture | null = null
  return () => {
    if (!t) {
      t = new THREE.DataArrayTexture(new Uint8Array(LAYERS * 4).fill(60), 1, 1, LAYERS)
      t.needsUpdate = true
    }
    return t
  }
})()

export interface GroundLook {
  set: string
  /** 재질마다 한 장이 덮는 칸 수 */
  tile: [number, number, number, number]
  /** 재질마다 거칠기 */
  rough: [number, number, number, number]
  /** 웅덩이에 고인 것 (없으면 맑은 물): 색 · 스스로 내는 빛 (용암 · 늪물 · 젤리) */
  pool?: { color: number; glow: number }
}

/** 바닥 판 하나 (맵 + 둘레 MARGIN 칸) */
export function buildGround(map: GameMap, sp: Splat, look: GroundLook, time: { value: number }): { mesh: THREE.Mesh; ready: Promise<void>; dispose(): void } {
  const uni = {
    hdC: { value: empty() as THREE.Texture },
    hdN: { value: empty() as THREE.Texture },
    hdMix: { value: sp.mix as THREE.Texture },
    hdMask: { value: sp.mask as THREE.Texture },
    hdSize: { value: new THREE.Vector2(sp.w, sp.h) },
    hdTile: { value: new THREE.Vector4(...look.tile.map((v) => 1 / v)) },
    hdRough: { value: new THREE.Vector4(...look.rough) },
    hdPool: { value: new THREE.Vector4(...new THREE.Color(look.pool?.color ?? 0).toArray(), look.pool ? 1 : 0) },
    hdGlow: { value: look.pool?.glow ?? 0 },
    hdT: time,
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 })
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni)
    sh.vertexShader = 'varying vec3 vHdW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vHdW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;')
    sh.fragmentShader =
      `precision highp sampler2DArray;
uniform sampler2DArray hdC; uniform sampler2DArray hdN; uniform sampler2D hdMix; uniform sampler2D hdMask;
uniform vec2 hdSize; uniform vec4 hdTile; uniform vec4 hdRough; uniform vec4 hdPool; uniform float hdGlow; uniform float hdT; varying vec3 vHdW;
vec3 hdNrm; float hdRgh; float hdAo; vec3 hdEm;
float hdH( vec2 p ) { vec3 q = fract( p.xyx * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); } // sin 해시는 그래픽 장치에 따라 칸 경계가 어긋나 네모로 끊겼다
float hdNoise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( hdH( i ), hdH( i + vec2( 1, 0 ) ), f.x ), mix( hdH( i + vec2( 0, 1 ) ), hdH( i + 1.0 ), f.x ), f.y ); }
// 되풀이 무늬 감추기: 낮은 잡음으로 자리를 옮긴 두 장을 섞는다
void hdTap( float l, vec2 uv, vec2 dx, vec2 dy, float k, out vec3 c, out vec3 n ) {
  float t = k * 6.0; float i = floor( t ); float f = smoothstep( 0.25, 0.75, fract( t ) );
  vec2 a = sin( vec2( 3.0, 7.0 ) * i ), b = sin( vec2( 3.0, 7.0 ) * ( i + 1.0 ) );
  ${IF_LITE}
  c = textureGrad( hdC, vec3( uv, l ), dx, dy ).rgb; n = vec3( 0.5 ); return;
  #endif
  c = textureGrad( hdC, vec3( uv + a, l ), dx, dy ).rgb; n = textureGrad( hdN, vec3( uv + a, l ), dx, dy ).rgb;
  if ( f > 0.0 ) { c = mix( c, textureGrad( hdC, vec3( uv + b, l ), dx, dy ).rgb, f ); n = mix( n, textureGrad( hdN, vec3( uv + b, l ), dx, dy ).rgb, f ); }
}
` +
      sh.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
  {
    vec2 suv = ( vHdW.xz + ${MARGIN.toFixed(1)} ) / hdSize;
    vec4 w = texture2D( hdMix, suv ); vec4 mk = texture2D( hdMask, suv );
    float k = hdNoise( vHdW.xz * 0.21 );
    vec3 cs[4]; vec3 ns[4]; vec4 hh = vec4( 0.0 );
    vec2 dx = dFdx( vHdW.xz ), dy = dFdy( vHdW.xz );
    for ( int i = 0; i < 4; i ++ ) {
      cs[i] = vec3( 0.0 ); ns[i] = vec3( 0.5, 0.5, 0.0 );
      if ( w[i] > 0.01 ) { hdTap( float( i ), vHdW.xz * hdTile[i], dx * hdTile[i], dy * hdTile[i], k, cs[i], ns[i] ); hh[i] = ns[i].z; }
    }
    // 높이 섞기: 비율 + 높이가 큰 재질이 위로
    vec4 s = w + hh * 0.75 * step( 0.01, w ); s *= step( 0.01, w );
    float top = max( max( s.x, s.y ), max( s.z, s.w ) ) - 0.16;
    vec4 b = max( s - top, 0.0 ); b /= b.x + b.y + b.z + b.w;
    vec3 c = cs[0] * b.x + cs[1] * b.y + cs[2] * b.z + cs[3] * b.w;
    vec3 n = ns[0] * b.x + ns[1] * b.y + ns[2] * b.z + ns[3] * b.w;
    c *= 0.78 + 0.5 * mk.b;
    // 물웅덩이: 낮은 데부터 고인다
    float wet = smoothstep( 0.0, 0.22, mk.g * 1.1 - n.z * 0.7 );
    hdNrm = vec3( ( n.xy * 2.0 - 1.0 ) * mix( 1.25, 0.04, wet ), 0.0 );
    hdNrm.z = sqrt( max( 0.05, 1.0 - dot( hdNrm.xy, hdNrm.xy ) ) );
    hdRgh = mix( dot( hdRough, b ) + ( 0.5 - n.z ) * 0.22, 0.06, wet );
    hdEm = vec3( 0.0 );
    if ( hdPool.a > 0.5 ) {
      // 고인 것: 천천히 흐르는 결 · 가장자리는 짙다 · 용암은 식은 껍질 사이로 빛난다
      vec2 q = vHdW.xz * 0.9; float f1 = hdNoise( q + hdT * 0.06 ), f2 = hdNoise( q * 2.3 - hdT * 0.09 + f1 * 2.0 );
      float vein = pow( 1.0 - abs( f2 * 2.0 - 1.0 ), 3.0 );
      vec3 liq = hdPool.rgb * ( 0.55 + 0.6 * f1 );
      c = mix( c, mix( liq, liq * 0.18, step( 0.01, hdGlow ) * ( 1.0 - vein ) ), wet ) * mix( 1.0, 0.7, mk.g * ( 1.0 - wet ) );
      hdEm = hdPool.rgb * hdGlow * ( wet * ( 0.25 + 1.6 * vein ) + mk.g * ( 1.0 - wet ) * 0.12 );
      hdRgh = mix( hdRgh, 0.7, wet * step( 0.6, hdGlow ) );
    } else c *= mix( 1.0, 0.42, max( wet, mk.g * 0.6 ) );
    hdAo = mk.r * mk.a; hdEm *= mk.a;
    // 흰 바닥이 햇빛에 1을 넘으면 번짐이 위에 선 캐릭터까지 허옇게 덮는다 — 밝은 색만 눌러 둔다
    c *= mix( 1.0, 0.66, smoothstep( 0.3, 0.85, dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ) );
    diffuseColor.rgb *= c * mix( 0.55, 1.0, mk.r ) * mk.a;
  }`,
        )
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += hdEm;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( hdRgh, 0.05, 1.0 );')
        .replace('#include <normal_fragment_maps>', 'normal = normalize( ( viewMatrix * vec4( hdNrm.x, hdNrm.z, hdNrm.y, 0.0 ) ).xyz );')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= hdAo; reflectedLight.indirectSpecular *= hdAo;')
  }
  mat.customProgramCacheKey = () => 'hd-ground'
  const geo = new THREE.PlaneGeometry(sp.w, sp.h)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(map.w / 2, 0, map.h / 2)
  mesh.receiveShadow = true
  const ready = groundSet(look.set).then(([c, n]) => {
    uni.hdC.value = c
    uni.hdN.value = n
  })
  return {
    mesh,
    ready,
    dispose() {
      geo.dispose()
      mat.dispose()
      sp.mix.dispose()
      sp.mask.dispose()
    },
  }
}
