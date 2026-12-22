// 시야 (덕코프식 전장의 안개). 렌더 전용 — sim 은 모든 것을 알고, 여기서 보이는 것만 그린다.
// 시야는 내(또는 우리 팀) 위치에서 360° 로 벽까지 뻗은 다각형 ∩ 반경 원. 그 밖의 바닥·벽 윗면은 어둡게 덮고,
// 적은 시야 안(벽에 가리지 않고 반경 안)일 때만 그린다. 탄·이펙트는 그대로 보인다(총성이 나는 곳을 알 수 있게).

import * as THREE from 'three'
import { isBright } from '../game/skin'
import { hdLook } from './hd/look'
import { capPointLights } from './toon'
import { GameMap, TILE, blocksSight, rayBlocked } from '../core/map'

/** 시야 반경 (타일). 13 → 15 (2026-09-23 — 카메라를 높이면서 화면 가장자리가 어둠에 먹히지 않게 같이 늘렸다) */
export const VIEW_RADIUS_TILES = 15
export const VIEW_RADIUS_PX = VIEW_RADIUS_TILES * TILE
const RAYS = 360
/** 마스크 해상도 (타일당 px). GPU 로 그리니 비용은 작다 — 넓은 맵은 조금 낮춘다 */
function pxFor(map: GameMap): number {
  const tiles = map.w * map.h
  return tiles > 4000 ? 8 : 12
}

export interface Viewer {
  /** sim 좌표 (px) */
  x: number
  y: number
}

/** 격자 DDA: (x,y) 타일 단위에서 방향 (dx,dy) 로 벽에 닿거나 maxDist 까지 간 점 */
function castRay(map: GameMap, x: number, y: number, dx: number, dy: number, maxDist: number): { x: number; y: number } {
  let tx = Math.floor(x)
  let ty = Math.floor(y)
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0
  const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity
  const tDeltaY = stepY !== 0 ? Math.abs(1 / dy) : Infinity
  let tMaxX = stepX > 0 ? (tx + 1 - x) / dx : stepX < 0 ? (tx - x) / dx : Infinity
  let tMaxY = stepY > 0 ? (ty + 1 - y) / dy : stepY < 0 ? (ty - y) / dy : Infinity
  let t = 0
  let guard = map.w + map.h + 4
  while (guard-- > 0) {
    if (tMaxX < tMaxY) {
      t = tMaxX
      tMaxX += tDeltaX
      tx += stepX
    } else {
      t = tMaxY
      tMaxY += tDeltaY
      ty += stepY
    }
    if (t >= maxDist) {
      t = maxDist
      break
    }
    if (blocksSight(map, tx, ty)) break
  }
  return { x: x + dx * t, y: y + dy * t }
}

/** 시야 판정: 어느 시청자에게서든 반경 안이고 벽에 가리지 않으면 보인다 (sim 좌표 px) */
export function canSee(map: GameMap, viewers: Viewer[], x: number, y: number, radiusPx = VIEW_RADIUS_PX): boolean {
  for (const v of viewers) {
    const dx = x - v.x
    const dy = y - v.y
    if (dx * dx + dy * dy > radiusPx * radiusPx) continue
    if (!rayBlocked(map, v.x, v.y, x, y)) return true
  }
  return false
}

/**
 * 구조물 안개: 벽 · 나무 · 소품의 재질이 **세계 좌표로 시야 마스크를 직접 읽어** 안개색으로 섞는다(fogStructures) — 타일마다 덮개를 씌우면
 * 둥근 덤불 · 높이가 제각각인 모형 위에 반투명 네모 상자가 떠 보인다.
 * 곁의 바닥이 보이면 보이는 것으로 친다(네 방향 0.7칸 — 시야 쪽 벽 면이 반쯤 흐려지지 않게). 모든 재질이 같은 uniform 을 본다
 */
const VIS_U = {
  visMask: { value: null as THREE.Texture | null },
  visSize: { value: new THREE.Vector2(1, 1) },
  visColor: { value: new THREE.Vector3() },
  visAlpha: { value: 0 },
  visOn: { value: 0 },
  /** 3인칭: 카메라에서 이 거리(칸) 안의 벽 · 나무 · 풀은 점무늬로 비운다 (0 = 끔 — 쿼터뷰 · 정조준) */
  visNear: { value: 0 },
  /** ☀ 쿼터뷰: 거대한 보스 몸에 뚫는 구멍 — 화면(px) 가운데 x · y · 반지름 · 나의 화면 깊이(그보다 앞의 조각만). 반지름 0 = 끔 */
  visHole: { value: new THREE.Vector4(0, 0, 0, 1) },
}
/** 거대한 보스가 나를 가릴 때 내 둘레를 점무늬로 비운다 (renderer3d — ☀ 쿼터뷰만 · 🌙 는 그대로 둔다는 규칙) */
export const setBossHole = (x: number, y: number, r: number, depth: number): void => {
  VIS_U.visHole.value.set(x, y, r, depth)
}
/** 3인칭 카메라 코앞 비우기 거리 (renderer — 3인칭이면 1.3 · 아니면 0) */
export const setNearFade = (d: number): void => {
  VIS_U.visNear.value = d
}

/** 세계(벽 · 상자 · 소품) 재질에 구조물 안개를 붙인다 — 바닥(userData.noVisFog)은 덮개가 맡는다. 무서운 판에서는 visOn 0 이라 그대로 */
export function fogStructures(group: THREE.Object3D): void {
  const bright = isBright()
  group.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || m.userData.noVisFog) return
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    for (const mat of mats) {
      addVisFog(mat)
      // ☀ 는 벽 · 랜드마크도 점광원에 하얗게 날아가지 않게 (toon.ts capPointLights)
      if (bright) capPointLights(mat)
    }
  })
}

function addVisFog(mat: THREE.Material): void {
  if (!mat || mat.userData.visFog || (mat as THREE.ShaderMaterial).isShaderMaterial) return
  mat.userData.visFog = true
  const prev = mat.onBeforeCompile
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r)
    Object.assign(sh.uniforms, VIS_U)
    sh.vertexShader = 'varying vec3 vVisW;\n' + sh.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      {
        vec4 visWp = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
        visWp = instanceMatrix * visWp;
        #endif
        vVisW = ( modelMatrix * visWp ).xyz;
      }`,
    )
    sh.fragmentShader =
      'uniform sampler2D visMask; uniform vec2 visSize; uniform vec3 visColor; uniform float visAlpha; uniform float visOn; uniform float visNear; varying vec3 vVisW;\n' +
      sh.fragmentShader.replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
      // 3인칭: 카메라 코앞(visNear 칸)의 벽 · 나무 · 풀은 2×2 점무늬로 비운다 — 가까울수록 많이 (2026-10-25 검토: 카메라가 나무 · 생울타리 속에 들어갔다)
      if ( visNear > 0.0 ) {
        float vnd = distance( vVisW, cameraPosition ) / visNear;
        vec2 vnc = mod( floor( gl_FragCoord.xy ), 2.0 );
        float vnt = ( vnc.x * 2.0 + vnc.y + 0.5 ) / 4.0;
        if ( vnd < vnt ) discard;
      }
      if ( visOn > 0.5 ) {
        vec2 vuv = vec2( vVisW.x / visSize.x, 1.0 - vVisW.z / visSize.y );
        vec2 vo = vec2( 0.7 / visSize.x, 0.7 / visSize.y );
        float vv = texture2D( visMask, vuv ).r;
        vv = max( vv, texture2D( visMask, vuv + vec2( vo.x, 0.0 ) ).r );
        vv = max( vv, texture2D( visMask, vuv - vec2( vo.x, 0.0 ) ).r );
        vv = max( vv, texture2D( visMask, vuv + vec2( 0.0, vo.y ) ).r );
        vv = max( vv, texture2D( visMask, vuv - vec2( 0.0, vo.y ) ).r );
        gl_FragColor.rgb = mix( gl_FragColor.rgb, visColor, visAlpha * ( 1.0 - vv ) );
      }`,
      )
  }
  const key = mat.customProgramCacheKey.bind(mat)
  mat.customProgramCacheKey = () => `${key()}|visfog`
}

/**
 * 괴물 재질에 3인칭 카메라 코앞 점무늬만 붙인다 (시야 안개는 아니다 — 괴물은 시야 끝에서 따로 어둡게 녹인다 · MonsterView.edgeShade).
 * 3인칭은 카메라가 캐릭터 뒤라 뒤에서 쫓아온 괴물 · 거대한 보스가 카메라와 나 사이를 덮었다 (2026-10-25 검토). 첫 컴파일 전에 붙인다
 */
export function addNearFade(mat: THREE.Material, hole = false): void {
  if (!mat || mat.userData.nearFade || mat.userData.visFog || (mat as THREE.ShaderMaterial).isShaderMaterial) return
  mat.userData.nearFade = true
  const prev = mat.onBeforeCompile
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r)
    sh.uniforms.visNear = VIS_U.visNear
    if (hole) sh.uniforms.visHole = VIS_U.visHole
    sh.vertexShader = 'varying vec3 vNearW;\n' + sh.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      {
        vec4 nw = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
        nw = instanceMatrix * nw;
        #endif
        vNearW = ( modelMatrix * nw ).xyz;
      }`,
    )
    sh.fragmentShader =
      (hole ? 'uniform vec4 visHole;\nfloat vhBayer( vec2 a ) { a = floor( a ); return fract( a.x / 2.0 + a.y * a.y * 0.75 ); }\n' : '') +
      'uniform float visNear; varying vec3 vNearW;\n' +
      sh.fragmentShader.replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
      if ( visNear > 0.0 ) {
        float vnd = distance( vNearW, cameraPosition ) / visNear;
        vec2 vnc = mod( floor( gl_FragCoord.xy ), 2.0 );
        if ( vnd < ( vnc.x * 2.0 + vnc.y + 0.5 ) / 4.0 ) discard;
      }${
        // 가운데는 다 비우고 가장자리로 갈수록 촘촘해진다 (4×4 순서 점무늬 — 2×2 는 고리 셋으로 층이 져 보였다)
        hole
          ? `
      if ( visHole.z > 0.0 && gl_FragCoord.z < visHole.w ) {
        float vhd = distance( gl_FragCoord.xy, visHole.xy ) / visHole.z;
        if ( ( 1.0 - vhd ) * 1.7 > vhBayer( 0.5 * gl_FragCoord.xy ) * 0.25 + vhBayer( gl_FragCoord.xy ) ) discard;
      }`
          : ''
      }`,
      )
  }
  const key = mat.customProgramCacheKey.bind(mat)
  mat.customProgramCacheKey = () => `${key()}|nearfade${hole ? '|hole' : ''}`
}

/** 벽 끝을 부드럽게: 광선 끝에서 바깥으로 이만큼(타일) 흐려지는 띠 — 예전 캔버스 흐림(0.35 타일)을 대신한다 */
const FEATHER = 0.45
/** 한 번에 보는 사람 (파티 넷) */
const MAX_VIEWERS = 4

/**
 * 시야 마스크. **GPU 에서 그린다** (2026-09-23 최적화): 예전에는 맵 크기 캔버스(864×648 등)에 흐림 필터로 매 프레임 다시 그려
 * 통째로 WebGL 텍스처로 올렸는데, 그 복사가 한 프레임 GPU 약 10ms 로 괴물 100마리 그리기보다 비쌌다.
 * 이제 보는 사람마다 광선 부채꼴(가장자리 흐림 띠 포함)을 작은 렌더 타깃에 MAX 섞기로 그린다 — 삼각형 천여 개.
 * 마스크의 R = 보임(0~1). 덮개 재질이 어둠색 · (1 - 보임) × 진하기로 칠한다. 보는 자리 · 반경이 그대로면 다시 그리지 않는다.
 */
export class Vision {
  readonly group = new THREE.Group()
  private rt: THREE.WebGLRenderTarget | null = null
  private mat: THREE.ShaderMaterial
  private geos: THREE.BufferGeometry[] = []
  private fogScene = new THREE.Scene()
  private fogCam: THREE.OrthographicCamera
  private fans: { mesh: THREE.Mesh; geo: THREE.BufferGeometry; pos: Float32Array; alpha: Float32Array; mat: THREE.ShaderMaterial }[] = []
  private key = ''
  private dirty = true
  private px: number
  private readonly clear = new THREE.Color()
  private readonly fogColor: THREE.Vector3
  private readonly fogAlpha: number

  constructor(readonly map: GameMap) {
    this.px = pxFor(map)
    const hd = hdLook(map.id, isBright())
    // 화면(빛 값)에 섞으므로 색도 빛 값으로
    const c = new THREE.Color(hd.fog.color)
    this.fogColor = new THREE.Vector3(c.r, c.g, c.b)
    this.fogAlpha = hd.fog.alpha
    this.mat = new THREE.ShaderMaterial({
      uniforms: { mask: { value: null }, color: { value: this.fogColor }, alpha: { value: this.fogAlpha } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader:
        'uniform sampler2D mask; uniform vec3 color; uniform float alpha; varying vec2 vUv;' +
        'void main() { float v = texture2D(mask, vUv).r; gl_FragColor = vec4(color, alpha * (1.0 - v)); }',
      transparent: true,
      depthWrite: false,
    })
    // 마스크 좌표 = 타일 (x 오른쪽, y 아래). 덮개 uv 는 (x / w, 1 - y / h)
    this.fogCam = new THREE.OrthographicCamera(0, map.w, 0, map.h, -10, 10)
    for (let i = 0; i < MAX_VIEWERS; i++) this.fans.push(this.makeFan())

    // 바닥 덮개 (구조물은 재질이 스스로 안개를 섞는다 — fogStructures)
    const floorGeo = new THREE.PlaneGeometry(map.w, map.h)
    const floor = new THREE.Mesh(floorGeo, this.mat)
    floor.rotation.x = -Math.PI / 2
    floor.position.set(map.w / 2, 0.035, map.h / 2)
    floor.renderOrder = 10
    this.group.add(floor)
    this.geos.push(floorGeo)
  }

  /** 보는 사람 하나의 부채꼴: 가운데 1 + 광선 끝 RAYS + 흐림 띠 끝 RAYS */
  private makeFan(): Vision['fans'][number] {
    const n = 1 + RAYS * 2
    const pos = new Float32Array(n * 3)
    const alpha = new Float32Array(n)
    const idx: number[] = []
    for (let i = 0; i < RAYS; i++) {
      const c0 = 1 + i
      const c1 = 1 + ((i + 1) % RAYS)
      const f0 = 1 + RAYS + i
      const f1 = 1 + RAYS + ((i + 1) % RAYS)
      idx.push(0, c0, c1, c0, f0, c1, c1, f0, f1)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('edge', new THREE.BufferAttribute(alpha, 1))
    geo.setIndex(idx)
    const mat = new THREE.ShaderMaterial({
      uniforms: { center: { value: new THREE.Vector2() }, radius: { value: VIEW_RADIUS_TILES } },
      vertexShader:
        'attribute float edge; varying float vEdge; varying vec2 vP;' +
        'void main() { vEdge = edge; vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // 반경의 74% 부터 가장자리까지 옅어진다 (예전 캔버스 방사 그라데이션과 같다)
      fragmentShader:
        'uniform vec2 center; uniform float radius; varying float vEdge; varying vec2 vP;' +
        'void main() { float d = distance(vP, center); float v = vEdge * (1.0 - smoothstep(radius * 0.74, radius, d)); gl_FragColor = vec4(v, v, v, 1.0); }',
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.frustumCulled = false
    mesh.visible = false
    this.fogScene.add(mesh)
    return { mesh, geo, pos, alpha, mat }
  }

  /** 시청자(들) 기준으로 마스크 모양을 다시 잰다. radius 는 타일 단위 (스코프 조준 시 넓어진다). 그리기는 draw() */
  update(viewers: Viewer[], radiusTiles = VIEW_RADIUS_TILES): void {
    // 보는 자리(2px 단위) · 반경이 그대로면 그대로 둔다 — 서 있을 때는 광선도 그리기도 없다
    let key = radiusTiles.toFixed(2)
    for (let i = 0; i < viewers.length && i < MAX_VIEWERS; i++) key += '|' + Math.round(viewers[i].x / 2) + ',' + Math.round(viewers[i].y / 2)
    if (key === this.key) return
    this.key = key
    this.dirty = true
    const map = this.map
    for (let k = 0; k < MAX_VIEWERS; k++) {
      const f = this.fans[k]
      const v = viewers[k]
      f.mesh.visible = !!v
      if (!v) continue
      const cx = v.x / TILE
      const cy = v.y / TILE
      f.pos[0] = cx
      f.pos[1] = cy
      f.alpha[0] = 1
      for (let i = 0; i < RAYS; i++) {
        const a = (i / RAYS) * Math.PI * 2
        const dx = Math.cos(a)
        const dy = Math.sin(a)
        const p = castRay(map, cx, cy, dx, dy, radiusTiles)
        const o = (1 + i) * 3
        f.pos[o] = p.x
        f.pos[o + 1] = p.y
        f.alpha[1 + i] = 1
        const q = (1 + RAYS + i) * 3
        f.pos[q] = p.x + dx * FEATHER
        f.pos[q + 1] = p.y + dy * FEATHER
        f.alpha[1 + RAYS + i] = 0
      }
      ;(f.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true
      ;(f.geo.attributes.edge as THREE.BufferAttribute).needsUpdate = true
      f.mat.uniforms.center.value.set(cx, cy)
      f.mat.uniforms.radius.value = radiusTiles
    }
  }

  /** 바뀌었으면 마스크를 렌더 타깃에 그린다 (본 장면을 그리기 전에) */
  draw(gl: THREE.WebGLRenderer): void {
    if (!this.rt) {
      const w = Math.min(2048, this.map.w * this.px)
      const h = Math.min(2048, this.map.h * this.px)
      this.rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, stencilBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
      this.mat.uniforms.mask.value = this.rt.texture
      this.dirty = true
    }
    // 구조물 안개 uniform 은 모든 세계 재질이 같이 본다 — 지금 그리는 시야의 것으로
    VIS_U.visMask.value = this.rt.texture
    VIS_U.visSize.value.set(this.map.w, this.map.h)
    VIS_U.visColor.value.copy(this.fogColor)
    VIS_U.visAlpha.value = this.fogAlpha
    VIS_U.visOn.value = this.group.visible ? 1 : 0
    if (!this.dirty) return
    this.dirty = false
    const prevRt = gl.getRenderTarget()
    gl.getClearColor(this.clear)
    const prevA = gl.getClearAlpha()
    gl.setRenderTarget(this.rt)
    gl.setClearColor(0x000000, 1)
    gl.clear(true, false, false)
    gl.render(this.fogScene, this.fogCam)
    gl.setRenderTarget(prevRt)
    gl.setClearColor(this.clear, prevA)
  }

  setVisible(v: boolean): void {
    this.group.visible = v
    if (!v) VIS_U.visOn.value = 0
  }

  dispose(): void {
    this.rt?.dispose()
    this.mat.dispose()
    for (const g of this.geos) g.dispose()
    for (const f of this.fans) {
      f.geo.dispose()
      f.mat.dispose()
    }
  }
}
