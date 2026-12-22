// 바닥에 까는 빛 무늬 (범위 예고 · 장판 · 충격파 · 발밑 고리): 네모 판 한 장에 셰이더로 그린다 (2026-12-23 그래픽 전환 —
// 전에는 다각형 고리 + 한 색 채움이라 종이를 오려 붙인 듯했다). 가장자리 굵기는 크기와 상관없이 칸 단위로 같다.
// 셰이더는 하나뿐이다 (모양 · 결은 값으로 고른다) — 새 장판이 나와도 새로 컴파일하지 않는다.

import * as THREE from 'three'

export const DC_CIRCLE = 0
export const DC_RING = 1
export const DC_CONE = 2
export const DC_LINE = 3
/** 웅덩이 · 불바다: 가장자리가 일렁인다 */
export const DC_POOL = 4
/** 퍼지는 충격파 */
export const DC_WAVE = 5
/** 발밑에서 도는 고리 */
export const DC_AURA = 6

const VERT = /* glsl */ `
varying vec2 vP;
void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`

const FRAG = /* glsl */ `
varying vec2 vP;
uniform vec3 uC, uHot;
uniform float uA, uK, uT, uShape, uIn, uArc, uBody, uPre;
uniform vec2 uS;
float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + vec2( 1, 1 ) ), f.x ), f.y ); }
float fbm( vec2 p ) { return vn( p ) * 0.55 + vn( p * 2.1 + 7.3 ) * 0.3 + vn( p * 4.3 + 1.7 ) * 0.15; }
void main() {
  vec2 p = vP;
  float r = length( p ), a = atan( p.y, p.x ), d, f = r;
  bool line = uShape > 2.5 && uShape < 3.5;
  vec2 w = line ? p * uS : p * uS.x;
  float n = fbm( w * 1.5 + vec2( uT * 0.35, - uT * 0.22 ) );
  float n2 = fbm( w * 2.6 - vec2( uT * 0.2, uT * 0.3 ) );
  if ( uShape < 0.5 ) d = ( 1.0 - r ) * uS.x;
  else if ( uShape < 1.5 ) { d = min( 1.0 - r, r - uIn ) * uS.x; f = 0.0; }
  else if ( uShape < 2.5 ) d = min( 1.0 - r, uArc > 3.1 ? 9.0 : ( uArc - abs( a ) ) * r ) * uS.x;
  else if ( line ) { d = min( min( p.x, 1.0 - p.x ) * uS.x, ( 0.5 - abs( p.y ) ) * uS.y ); f = p.x; }
  else if ( uShape < 4.5 ) { d = ( 0.97 - r ) * uS.x + ( n - 0.5 ) * 0.5; f = 0.0; }
  else d = ( 1.0 - r ) * uS.x;
  float veins = pow( 1.0 - abs( n * 2.0 - 1.0 ), 7.0 ) + pow( 1.0 - abs( n2 * 2.0 - 1.0 ), 9.0 ) * 0.6;
  float in1 = smoothstep( 0.0, 0.03, d ), al, hot;
  if ( uShape > 5.5 ) {
    // 도는 고리: 얇은 선 둘 + 꼬리를 끄는 빛 둘 + 눈금
    float s = fract( a / 6.2832 - uT * 0.18 ), s2 = fract( - a / 6.2832 - uT * 0.11 );
    float ln = exp( - abs( r - 0.92 ) * 60.0 ) + 0.6 * exp( - abs( r - 0.72 ) * 70.0 );
    float tail = pow( s * 2.0 - floor( s * 2.0 ), 3.0 );
    float tick = smoothstep( 0.86, 0.95, sin( a * 24.0 + uT ) ) * smoothstep( 0.05, 0.0, abs( r - 0.82 ) );
    al = ln * ( 0.35 + 0.9 * tail ) + tick * 0.55 * ( 0.4 + s2 ) + exp( - abs( r - 0.84 ) * 9.0 ) * 0.22;
    al *= smoothstep( 1.0, 0.95, r );
    hot = ln * tail;
  } else if ( uShape > 4.5 ) {
    // 충격파: 앞 가장자리가 가장 밝고 안쪽으로 사그라든다
    float e = max( 0.0, d );
    al = in1 * ( exp( - e * 9.0 ) + exp( - e * 2.2 ) * 0.4 * ( 0.4 + n ) );
    hot = exp( - e * 12.0 );
  } else {
    float rim = exp( - abs( d - 0.05 ) * 30.0 );
    float glow = exp( - max( d, 0.0 ) * 2.4 ) * in1;
    float outer = exp( min( d, 0.0 ) * 10.0 ) * ( 1.0 - in1 ) * 0.4;
    float wd = line ? uS.x : uS.x;
    float full = 1.0 - smoothstep( uK - 0.015, uK + 0.015, f );
    float front = uK > 0.985 ? 0.0 : exp( - abs( f - uK ) * wd * 7.0 ) * in1;
    // 웅덩이 · 불바다는 고르게 채우지 않는다 — 식은 데는 바닥이 비치고 갈라진 틈이 밝다
    float fill = uShape > 3.5 ? 0.25 + 1.1 * n * n + 2.2 * veins : 0.9 + 0.8 * n + 1.6 * veins;
    al = rim + glow * ( 0.22 + 0.4 * n ) + in1 * ( uBody * ( uShape > 3.5 ? 0.1 : 0.45 ) + full * uBody * fill ) + front * 0.6 + outer;
    hot = rim * 0.55 + front * 0.6 + veins * full * in1 * 0.7;
  }
  // 네모 판의 끝이 드러나지 않게
  if ( ! line ) al *= 1.0 - smoothstep( 1.06, 1.12, r );
  vec3 col = mix( uC, uHot, clamp( hot, 0.0, 1.0 ) );
  al = clamp( al, 0.0, 1.0 ) * uA;
  gl_FragColor = uPre > 0.5 ? vec4( col * al, al * 0.75 ) : vec4( col, al );
  #include <colorspace_fragment>
}`

const plane = new THREE.PlaneGeometry(2.3, 2.3)
/** 줄: (0, 0) 에서 +x 로 길이 1 · 폭 1 */
const strip = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0)

export interface DecalMat extends THREE.ShaderMaterial {
  uniforms: Record<'uC' | 'uHot' | 'uA' | 'uK' | 'uT' | 'uShape' | 'uIn' | 'uArc' | 'uBody' | 'uS', THREE.IUniform>
}
export type Decal = THREE.Mesh<THREE.BufferGeometry, DecalMat>

/**
 * 어두운 판 = 빛 더하기(겹칠수록 제 색에 가까워질 뿐 넘치지 않는다 — 그냥 더하면 불바다 서넛이 겹친 자리가 하얗게 타 싸움이 안 보였다) ·
 * 밝은 판(solid) = 보통 섞기 (파스텔 바닥에서 하얗게 묻히지 않게)
 */
export function decal(shape: number, color: number, hot: number, solid: boolean, body = 0.2): Decal {
  const m = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    ...(solid ? {} : { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }),
    uniforms: {
      uC: { value: new THREE.Color(color) }, uHot: { value: new THREE.Color(hot) }, uA: { value: 1 }, uK: { value: 1 }, uT: { value: 0 },
      uShape: { value: shape }, uIn: { value: 0 }, uArc: { value: 4 }, uBody: { value: body }, uS: { value: new THREE.Vector2(1, 1) }, uPre: { value: solid ? 0 : 1 },
    },
  }) as DecalMat
  const o = new THREE.Mesh(shape === DC_LINE ? strip : plane, m) as Decal
  o.rotation.x = -Math.PI / 2
  o.userData.sharedGeo = true
  return o
}
