// 주변광(IBL): 그 지역의 하늘 · 지평선 · 땅 빛을 작은 장면으로 만들어 굽는다 — PBR 재질의 쇠 · 물기 · 그늘이 이것을 비춘다.
// 사진 파일(HDR) 없이 색 다섯 개로 만든다. 툰 · Lambert 재질에는 영향이 없다.

import * as THREE from 'three'
import type { HdLook } from './look'

type Air = HdLook['env']
/** 구운 그림은 그 렌더러 것이다 (대기실 · 판이 렌더러가 다르다) */
const all = new WeakMap<THREE.WebGLRenderer, Map<Air, THREE.Texture>>()

/** 그래픽 맥락을 잃으면 구운 그림의 내용도 사라진다 — 다시 굽게 */
export function envForget(gl: THREE.WebGLRenderer): void {
  all.delete(gl)
}

export function envFor(gl: THREE.WebGLRenderer, e: Air): THREE.Texture {
  let made = all.get(gl)
  if (!made) all.set(gl, (made = new Map()))
  const old = made.get(e)
  if (old) return old
  const col = (c: number, k: number): THREE.Vector3 => {
    const q = new THREE.Color(c)
    return new THREE.Vector3(q.r * k, q.g * k, q.b * k)
  }
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    uniforms: { t: { value: col(e.top, e.k) }, h: { value: col(e.horizon, e.k) }, g: { value: col(e.ground, e.k) }, s: { value: col(e.sun, e.k * 14) } },
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    // 하늘 그러데이션 + 해(달) 원반과 무리 + 옅은 구름 띠
    fragmentShader: `uniform vec3 t; uniform vec3 h; uniform vec3 g; uniform vec3 s; varying vec3 d;
      void main() { vec3 n = normalize( d ); vec3 c = n.y > 0.0 ? mix( h, t, pow( n.y, 0.55 ) ) : mix( h * 0.6, g, pow( -n.y, 0.35 ) );
      float a = max( 0.0, dot( n, normalize( vec3( 8.0, 18.0, 10.0 ) ) ) );
      c += s * ( smoothstep( 0.985, 0.995, a ) + 0.05 * pow( a, 24.0 ) );
      c *= 1.0 + 0.35 * sin( n.x * 5.0 + sin( n.z * 4.0 ) * 2.0 ) * smoothstep( 0.0, 0.3, n.y );
      gl_FragColor = vec4( c, 1.0 ); }`,
  })
  const scene = new THREE.Scene()
  const geo = new THREE.SphereGeometry(10, 32, 16)
  scene.add(new THREE.Mesh(geo, mat))
  const pm = new THREE.PMREMGenerator(gl)
  const tone = gl.toneMapping
  gl.toneMapping = THREE.NoToneMapping
  const tex = pm.fromScene(scene, 0.02).texture
  gl.toneMapping = tone
  pm.dispose()
  geo.dispose()
  mat.dispose()
  made.set(e, tex)
  return tex
}
