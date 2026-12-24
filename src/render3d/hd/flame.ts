// 불꽃 (횃불 · 화로 · 양초 · 모닥불): 세운 판이 늘 화면을 보고, 셰이더가 일렁이는 불꽃을 그린다 — 그 맵의 불꽃 전부가 그리기 한 번.
// 전에는 동그란 빛 그림이 커졌다 작아졌다 했다.

import * as THREE from 'three'

export interface Flame { x: number; y: number; z: number; s: number; phase: number; /** 기본 주황 */ color?: number }

export function buildFlames(list: Flame[], time: { value: number }): THREE.Mesh | null {
  if (!list.length) return null
  const g = new THREE.InstancedBufferGeometry()
  const plane = new THREE.PlaneGeometry(1, 1.7).translate(0, 0.55, 0)
  g.index = plane.index
  g.setAttribute('position', plane.getAttribute('position'))
  g.setAttribute('uv', plane.getAttribute('uv'))
  const at = new Float32Array(list.length * 4)
  const tint = new Float32Array(list.length * 4)
  const c = new THREE.Color()
  list.forEach((f, i) => {
    at.set([f.x, f.y, f.z, f.s], i * 4)
    c.setHex(f.color ?? 0xff7a1e)
    tint.set([c.r, c.g, c.b, f.phase], i * 4)
  })
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4))
  g.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 4))
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    // 빛처럼 더하되 불꽃 몸은 뒤를 가린다 — 그냥 더하기는 밝은 바닥 위에서 불꽃이 사라졌다
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uT: time },
    vertexShader: `attribute vec4 aAt; attribute vec4 aTint; varying vec2 vU; varying vec4 vC;
void main() { vU = uv; vC = aTint;
  vec4 mv = modelViewMatrix * vec4( aAt.xyz, 1.0 );
  // 옆은 화면을 따라 · 위는 세상의 위 (위에서 내려다보면 조금 눕혀 짧아지지 않게)
  vec3 up = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz * vec3( 1.0, 1.0, 0.35 ) );
  mv.xyz += ( vec3( position.x, 0.0, 0.0 ) + up * position.y ) * aAt.w;
  gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uT; varying vec2 vU; varying vec4 vC;
float h( vec2 p ) { vec3 q = fract( p.xyx * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); } // sin 해시는 그래픽 장치에 따라 칸 경계가 어긋나 네모로 끊겼다
float n( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + 1.0 ), f.x ), f.y ); }
void main() {
  float t = uT * 1.7 + vC.a * 3.1; float y = vU.y;
  float q = n( vec2( vU.x * 3.0 + vC.a, y * 3.0 - t * 1.9 ) ) * 0.65 + n( vec2( vU.x * 7.0, y * 6.0 - t * 3.3 ) ) * 0.35;
  float x = ( vU.x - 0.5 ) * 2.0 + ( q - 0.5 ) * 0.75 * smoothstep( 0.1, 0.8, y );
  float w = mix( 0.42, 0.04, pow( smoothstep( 0.05, 1.0, y ), 0.8 ) ) * ( 0.75 + 0.5 * q );
  float body = smoothstep( 1.0, 0.0, abs( x ) / max( w, 0.01 ) ) * smoothstep( 0.0, 0.14, y ) * smoothstep( 1.0, 0.55, y + ( 1.0 - q ) * 0.3 );
  float halo = exp( - dot( vec2( vU.x - 0.5, ( y - 0.32 ) * 1.4 ), vec2( vU.x - 0.5, ( y - 0.32 ) * 1.4 ) ) * 26.0 ) * 0.4;
  float core = pow( body, 2.2 ) * smoothstep( 0.75, 0.1, y );
  vec3 col = vC.rgb * ( body * 1.9 + halo ) + mix( vC.rgb, vec3( 1.0, 0.92, 0.7 ), 0.75 ) * core * 1.8;
  float edge = smoothstep( 0.0, 0.12, vU.x ) * smoothstep( 1.0, 0.88, vU.x ) * smoothstep( 0.0, 0.06, y );
  gl_FragColor = vec4( col * edge, min( 1.0, body * 1.3 ) * edge * 0.85 );
  #include <colorspace_fragment>
}`,
  })
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  mesh.userData.noVisFog = true
  return mesh
}
