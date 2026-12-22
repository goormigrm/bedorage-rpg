// 3인칭 하늘: 카메라를 따라가는 안쪽 구 하나. 그림은 public/hd/sky (Poly Haven CC0 하늘의 위 반쪽 — 가로 360° · 세로 0 ~ 90°).
// ☀ 낮: 구름 그림 그대로 · 지평선은 그 지역 안개색(먼 땅이 녹아든다).
// 🌙 밤: 구름은 밝기만 쓰고 그 지역의 하늘빛으로 물들인다 · 달과 달 둘레의 빛 · 달은 구름 뒤에 걸린다. 실내 · 굴은 안개색 어둠만.
// 쿼터뷰는 하늘이 보이지 않아 3인칭만.

import * as THREE from 'three'
import type { HdLook } from './hd/look'

/** 달의 방향 (세계 — 높이 22° · 고정). 3인칭 시선(input.yaw)으로는 π - MOON_AZ (tools/trailer.js 3인칭 영상) */
export const MOON_EL = (22 * Math.PI) / 180
export const MOON_AZ = 0.62 * Math.PI * 2
/** 그림에서 가장 밝은 자리(해)의 u — 달 자리에 맞춘다 */
const SUN_U = { night: 0.574, storm: 0.465, bright: 0.593 }

export class Sky {
  readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>
  private readonly tex = new Map<string, THREE.Texture>()
  private readonly u = {
    uTex: { value: null as THREE.Texture | null },
    uMoon: { value: null as THREE.Texture | null },
    uShift: { value: 0 },
    uFog: { value: new THREE.Color() },
    uTop: { value: new THREE.Color() },
    uHz: { value: new THREE.Color() },
    uSun: { value: new THREE.Color() },
    uOpen: { value: 1 },
  }

  /** 구 반지름은 카메라 끝보다 안쪽 — 🌙 3인칭은 48칸 너머를 그리지 않는다 */
  constructor(private readonly night: boolean) {
    const ce = Math.cos(MOON_EL)
    const m = [-Math.cos(MOON_AZ) * ce, Math.sin(MOON_EL), Math.sin(MOON_AZ) * ce].map((v) => v.toFixed(5)).join(', ')
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      defines: night ? { NIGHT: 1 } : {},
      vertexShader: 'varying vec3 vDir; varying vec2 vUv; void main() { vDir = position; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
uniform sampler2D uTex;
uniform sampler2D uMoon;
uniform float uShift;
uniform vec3 uFog;
uniform vec3 uTop;
uniform vec3 uHz;
uniform vec3 uSun;
uniform float uOpen;
varying vec3 vDir;
varying vec2 vUv;
void main() {
  vec3 d = normalize(vDir);
  float el = asin(clamp(d.y, 0.0, 1.0)) / 1.5707963;
  vec3 t = texture2D(uTex, vec2(vUv.x + uShift, max(0.002, vUv.y * 2.0 - 1.0))).rgb;
  #ifdef NIGHT
  const vec3 M = vec3(${m});
  float cloud = dot(t, vec3(0.3, 0.59, 0.11));
  float near = max(dot(d, M), 0.0);
  float body = smoothstep(0.12, 0.75, cloud);
  vec3 c = uTop * 0.22 + mix(uTop, uHz, 0.6) * body * body * 2.2;
  c += uSun * (pow(near, 60.0) * 0.55 + pow(near, 8.0) * 0.22) * (0.12 + body);
  vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), M));
  vec2 q = vec2(dot(d, r), dot(d, cross(M, r))) / 0.075;
  if (near > 0.9 && dot(q, q) < 1.0) {
    vec4 mo = texture2D(uMoon, q * 0.5 + 0.5);
    c = mix(c, mo.rgb * (0.4 + 0.6 * uSun) * 1.7, mo.a * (1.0 - 0.55 * body));
  }
  float rise = smoothstep(0.02, 0.2, el);
  #else
  vec3 c = mix(t, t * uHz * 1.7, 0.3) * 1.15;
  float rise = smoothstep(0.0, 0.16, el);
  #endif
  gl_FragColor = vec4(mix(uFog, c, rise * uOpen), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
      side: THREE.BackSide,
      depthWrite: false,
    })
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(night ? 40 : 60, 48, 24), mat)
    this.mesh.renderOrder = -10
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    if (night) this.u.uMoon.value = this.load('moon')
  }

  private load(name: string): THREE.Texture {
    let t = this.tex.get(name)
    if (!t) {
      t = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}hd/sky/${name}.webp`)
      t.colorSpace = THREE.SRGBColorSpace
      t.wrapS = THREE.RepeatWrapping
      this.tex.set(name, t)
    }
    return t
  }

  /** 그 지역의 공기로 (지역을 옮길 때): 붉은 하늘은 폭풍 구름 */
  setAir(air: HdLook['env'], fog: number, indoor: boolean): void {
    this.u.uFog.value.set(fog)
    this.u.uTop.value.set(air.top)
    this.u.uHz.value.set(air.horizon)
    this.u.uSun.value.set(air.sun)
    this.u.uOpen.value = indoor ? 0 : 1
    if (indoor) return
    const kind = !this.night ? 'bright' : this.u.uTop.value.r > this.u.uTop.value.b ? 'storm' : 'night'
    this.u.uTex.value = this.load(kind)
    this.u.uShift.value = SUN_U[kind] - MOON_AZ / (Math.PI * 2)
  }

  dispose(): void {
    for (const t of this.tex.values()) t.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
