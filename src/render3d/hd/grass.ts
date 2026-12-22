// HD 풀: 섞기 지도의 풀 자리에 휘어진 풀잎 포기를 심는다. 바람에 흔들리고, 가까이 지나가는 사람 곁에서 눕는다.
// 판(sim)과 무관한 장식 — 밟히지 않고 시야도 가리지 않는다(키 0.3칸 안팎).

import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { TILE_FLOOR, type GameMap } from '../../core/map'
import type { Splat } from './splat'

export interface GrassLook {
  /** 칸마다 심을 포기 수(풀이 꽉 찬 자리) · 키(칸) */
  n: number
  h: number
  /** 밑동 · 끝 · 마른 끝 색 */
  root: number
  tip: number
  dry: number
}

const h1 = (n: number): number => {
  const v = Math.sin(n * 127.1) * 43758.5453
  return v - Math.floor(v)
}

/** 휘어진 풀잎 여럿 (한 포기) — 법선은 위로 세워 바닥과 같은 빛을 받는다 */
function tuft(seed: number, blades: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  for (let b = 0; b < blades; b++) {
    const r = (k: number): number => h1(seed * 31 + b * 7.3 + k)
    const a = r(1) * Math.PI * 2
    const lean = 0.25 + r(2) * 0.6
    const h = 0.55 + r(3) * 0.45
    const w = 0.035 + r(4) * 0.03
    const [ca, sa] = [Math.cos(a), Math.sin(a)]
    const [ox, oz] = [(r(5) - 0.5) * 0.3, (r(6) - 0.5) * 0.3]
    const pos: number[] = []
    const col: number[] = []
    const seg = 3
    for (let i = 0; i <= seg; i++) {
      const k = i / seg
      const out = lean * k * k * h * 0.7
      const ww = w * (1 - k * k) * (i === seg ? 0 : 1)
      const [cx, cz] = [ox + ca * out, oz + sa * out]
      const y = h * (k - 0.18 * k * k * lean)
      pos.push(cx - sa * ww, y, cz + ca * ww, cx + sa * ww, y, cz - ca * ww)
      col.push(k, k, k, k, k, k)
    }
    const idx: number[] = []
    for (let i = 0; i < seg; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 0.94 : i % 3 === 0 ? ca * 0.24 : sa * 0.24)), 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.setIndex(idx)
    parts.push(g)
  }
  return mergeGeometries(parts)!
}

/** 사람 자리(칸) — 렌더러가 프레임마다 넣는다. 멀리 두면 안 눕는다 */
export const PUSH = { value: Array.from({ length: 4 }, () => new THREE.Vector2(-999, -999)) }

export function buildGrass(map: GameMap, sp: Splat, look: GrassLook, time: { value: number }): { meshes: THREE.InstancedMesh[]; dispose(): void } {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.95 })
  const uni = { gT: time, gP: PUSH, gRoot: { value: new THREE.Color(look.root) }, gTip: { value: new THREE.Color(look.tip) }, gDry: { value: new THREE.Color(look.dry) } }
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni)
    // 정점 색 r = 밑동 0 → 끝 1 (색이 아니라 자리) · 인스턴스 색 r = 마른 정도
    sh.vertexShader = 'uniform float gT; uniform vec2 gP[4]; uniform vec3 gRoot; uniform vec3 gTip; uniform vec3 gDry;\n' + sh.vertexShader
      .replace('#include <color_vertex>', 'vColor = vec4( mix( gRoot, mix( gTip, gDry, instanceColor.r ), color.r ) * ( 0.75 + 0.5 * instanceColor.g ), 1.0 );')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec2 gw = ( modelMatrix * vec4( instanceMatrix[3].xyz, 1.0 ) ).xz;
        float gk = color.r * color.r;
        float gs = sin( gT * 1.4 + gw.x * 0.55 + gw.y * 0.35 ) * 0.6 + sin( gT * 3.1 + gw.x * 1.7 - gw.y ) * 0.25;
        vec2 gv = vec2( 0.16, 0.09 ) * gs;
        float gl = 0.0;
        for ( int i = 0; i < 4; i ++ ) { vec2 d = gw - gP[i]; float r = length( d ); float f = 1.0 - smoothstep( 0.25, 0.85, r ); gv += d / max( r, 0.05 ) * f * 0.55; gl = max( gl, f ); }
        // 인스턴스 회전을 되돌려 세계 방향으로 민다
        mat3 gm = mat3( instanceMatrix ); float gsx = max( length( gm[0] ), 0.001 );
        transformed += ( transpose( gm ) * vec3( gv.x, 0.0, gv.y ) ) / ( gsx * gsx ) * gk * 0.3;
        transformed.y *= 1.0 - gl * 0.45 * color.r;
      }`)
    // 뒷면도 앞면과 같은 빛 (뒤집힌 법선이면 풀잎 절반이 새까맣다)
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;')
  }
  mat.customProgramCacheKey = () => 'hd-grass'
  const geos = [tuft(1, 7), tuft(2, 9), tuft(3, 6)]
  const spots: number[][] = [[], [], []]
  let s = 1
  for (let ty = 0; ty < map.h; ty++)
    for (let tx = 0; tx < map.w; tx++) {
      if (map.tiles[ty * map.w + tx] !== TILE_FLOOR) continue
      for (let k = 0; k < look.n; k++) {
        s++
        const x = tx + h1(s)
        const z = ty + h1(s + 0.37)
        const g = sp.grass(x, z)
        // 가장자리로 갈수록 성기고 낮게
        if (h1(s + 0.61) > g * 1.15 - 0.12) continue
        spots[s % 3].push(x, z, h1(s + 0.13) * 6.28, look.h * (0.55 + 0.6 * h1(s + 0.77)) * (0.55 + 0.45 * g), h1(s + 0.29), h1(s + 0.51))
      }
    }
  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const c = new THREE.Color()
  const meshes = geos.map((g, i) => {
    const a = spots[i]
    const n = a.length / 6
    const m = new THREE.InstancedMesh(g, mat, Math.max(1, n))
    m.count = n
    for (let k = 0; k < n; k++) {
      const [x, z, r, h, dry, lum] = a.slice(k * 6, k * 6 + 6)
      m4.compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, r), new THREE.Vector3(h * 1.25, h, h * 1.25))
      m.setMatrixAt(k, m4)
      m.setColorAt(k, c.setRGB(dry * dry, lum, 0))
    }
    m.receiveShadow = true
    m.userData.thin = i > 0
    return m
  })
  return {
    meshes,
    dispose() {
      for (const g of geos) g.dispose()
      mat.dispose()
    },
  }
}
