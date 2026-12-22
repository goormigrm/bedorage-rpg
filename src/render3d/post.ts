// 화면 후처리: 빛 번짐(bloom) + 막마다 색감 (2026-10-08 퀄리티 2차 2단계 — 상용 게임과 견준 검토 G1 · G2).
// 전에는 장면을 화면에 바로 그렸다(후처리 없음). 이제 장면을 HDR 그림(반정밀)에 그리고 —
//  ① 밝은 곳만 1/4 크기로 걸러(문턱 · 부드러운 무릎) ② 1/4 · 1/8 에서 가로세로로 번지게 하고
//  ③ 마지막 한 번에: 장면(FXAA 로 가장자리를 다듬어) + 번짐 → 색감(채도 · 대비 · 그늘/밝은 곳 빛깔) → 톤 매핑(렌더러 것 — 🌙 ACES · ☀ Neutral) → sRGB 로 화면에.
// 가벼운 방식만 쓴다(번짐은 작은 그림에서만). 자동 화질이 낮아지면 끄고 예전처럼 바로 그린다(enabled = false).

import * as THREE from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'

/** 색감 한 벌 (선형 공간 — 톤 매핑 앞) */
export interface Grade {
  /** 번짐 세기 · 문턱(이보다 밝은 것만 번진다 — 1 = 흰 종이) · 무릎(문턱 위로 서서히) */
  bloom: number
  threshold: number
  knee: number
  /** 채도 (1 = 그대로) · 대비 (1 = 그대로 — 중간 회색 둘레로) */
  sat: number
  contrast: number
  /** 그늘 · 밝은 곳에 곱하는 빛깔 (1,1,1 = 그대로) */
  shadow: [number, number, number]
  high: [number, number, number]
  /** 노출 배율 */
  exposure: number
}

export const NEUTRAL: Grade = { bloom: 0.55, threshold: 1, knee: 0.6, sat: 1, contrast: 1, shadow: [1, 1, 1], high: [1, 1, 1], exposure: 1 }

/**
 * 막마다 색감 (공포스러움). 영화처럼 그늘은 차갑게 · 밝은 곳은 따뜻하게를 바탕으로 막의 분위기를 얹는다.
 * 1막 피의 들판 · 묘지(청록 그늘 · 주황 불빛) · 2막 숲 · 늪(초록 그늘) · 3막 하수도 · 폐허(차고 바랜 푸름) · 4막 지옥(붉은 그늘 · 불빛)
 */
const DARK_ACT: Grade[] = [
  { bloom: 0.6, threshold: 0.95, knee: 0.6, sat: 1.06, contrast: 1.08, shadow: [0.9, 1.0, 1.08], high: [1.07, 1.0, 0.9], exposure: 1 },
  { bloom: 0.55, threshold: 0.95, knee: 0.6, sat: 0.96, contrast: 1.06, shadow: [0.9, 1.05, 0.94], high: [1.05, 1.03, 0.88], exposure: 1 },
  { bloom: 0.6, threshold: 0.95, knee: 0.6, sat: 0.84, contrast: 1.1, shadow: [0.88, 0.98, 1.12], high: [1.0, 1.0, 1.03], exposure: 1.02 },
  { bloom: 0.7, threshold: 0.9, knee: 0.6, sat: 1.1, contrast: 1.12, shadow: [1.12, 0.9, 0.86], high: [1.08, 0.97, 0.84], exposure: 1 },
]
/** 마을: 모닥불 곁의 따뜻한 빛 */
const DARK_TOWN: Grade = { bloom: 0.55, threshold: 0.95, knee: 0.6, sat: 1.04, contrast: 1.04, shadow: [0.96, 0.98, 1.04], high: [1.06, 1.0, 0.9], exposure: 1.03 }
/** 철면수심전용(밝은 낮): 장면이 밝아 문턱을 높이고 번짐은 옅게 — 파스텔이 하얗게 날아가지 않게.
 *  채도 1.08 → 1.02: Neutral 톤 매핑은 ACES 처럼 색을 바래게 하지 않아 덜 올린다 (2026-10-17 — 화면 바닥색을 재서) */
const BRIGHT_GRADE: Grade = { bloom: 0.3, threshold: 1.2, knee: 0.6, sat: 1.02, contrast: 1.02, shadow: [1.0, 0.98, 1.05], high: [1.03, 1.01, 0.97], exposure: 1 }

/** 지역의 색감. 보스가 깨어 있으면 대비 · 번짐을 조금 올린다 */
export function gradeFor(act: number, town: boolean, bright: boolean, boss: boolean): Grade {
  const g = bright ? BRIGHT_GRADE : town ? DARK_TOWN : DARK_ACT[Math.max(0, Math.min(DARK_ACT.length - 1, act))]
  if (!boss) return g
  return { ...g, contrast: g.contrast + 0.05, bloom: g.bloom + 0.12, sat: g.sat + 0.04 }
}

const VERT = /* glsl */ `
precision highp float;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
attribute vec3 position;
attribute vec2 uv;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

/** 밝은 곳 거르기 + 1/4 로 줄이기 (네 점 평균 — 깜빡임을 줄인다) */
const BRIGHT = /* glsl */ `
precision highp float;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThr;
uniform float uKnee;
varying vec2 vUv;
vec3 pick(vec2 o) {
  vec3 c = texture2D(tSrc, vUv + o * uTexel).rgb;
  float l = max(c.r, max(c.g, c.b));
  float k = clamp((l - uThr) / max(uKnee, 1e-4), 0.0, 1.0);
  return c * k * k;
}
void main() {
  vec3 c = pick(vec2(-1.0, -1.0)) + pick(vec2(1.0, -1.0)) + pick(vec2(-1.0, 1.0)) + pick(vec2(1.0, 1.0));
  // 아주 밝은 한 점이 번쩍이지 않게 상한
  gl_FragColor = vec4(min(c * 0.25, vec3(8.0)), 1.0);
}
`

/** 9 탭 가우스 번짐 (방향 uDir) */
const BLUR = /* glsl */ `
precision highp float;
uniform sampler2D tSrc;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.2270270270;
  c += texture2D(tSrc, vUv + uDir * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tSrc, vUv - uDir * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tSrc, vUv + uDir * 3.2307692308).rgb * 0.0702702703;
  c += texture2D(tSrc, vUv - uDir * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}
`

/**
 * 구석 그늘 (AO — 2026-12-23): 장면 깊이만으로 반 크기에서. 화면 점마다 둘레 12곳의 깊이를 보고 얼마나 막혔나 잰다(Alchemy AO).
 * 물체가 바닥 · 벽에 닿는 자리에 그늘이 져야 떠 보이지 않는다 — 전에는 없어서 모든 것이 스티커처럼 떠 있었다.
 * 결과 r = 열린 정도 · g = 눈에서의 거리(번짐이 물체 경계를 넘지 않게)
 */
const AO = /* glsl */ `
precision highp float;
uniform sampler2D tDepth;
uniform vec4 uProj; // 1/P00, 1/P11, near, far
uniform vec2 uPx;
uniform float uRadius;
varying vec2 vUv;
float viewZ(vec2 uv) {
  float d = texture2D(tDepth, uv).r;
  return uProj.z * uProj.w / (uProj.w - d * (uProj.w - uProj.z));
}
vec3 at(vec2 uv) { float z = viewZ(uv); return vec3((uv * 2.0 - 1.0) * uProj.xy * z, -z); }
void main() {
  vec3 p = at(vUv);
  float z = -p.z;
  if (z > 60.0) { gl_FragColor = vec4(1.0, z, 0.0, 1.0); return; }
  vec3 r = at(vUv + vec2(uPx.x, 0.0)) - p, l = p - at(vUv - vec2(uPx.x, 0.0));
  vec3 u = at(vUv + vec2(0.0, uPx.y)) - p, d = p - at(vUv - vec2(0.0, uPx.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
  vec2 k = uRadius / (z * uProj.xy) * 0.5;
  float o = 0.0;
  for (int i = 0; i < 12; i++) {
    float f = (float(i) + 0.5) / 12.0;
    float t = a + f * 6.2831853 * 3.0;
    vec3 v = at(vUv + vec2(cos(t), sin(t)) * k * f) - p;
    float vv = dot(v, v);
    float q = max(uRadius * uRadius - vv, 0.0);
    o += q * q * q * max((dot(v, n) - 0.012 * z * 0.12) / (vv + 0.004), 0.0);
  }
  o *= 5.0 / (pow(uRadius, 6.0) * 12.0) * uRadius;
  gl_FragColor = vec4(clamp(1.0 - o, 0.0, 1.0), z, 0.0, 1.0);
}
`
const AO_BLUR = /* glsl */ `
precision highp float;
uniform sampler2D tSrc;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec2 c = texture2D(tSrc, vUv).rg;
  float s = c.r, w = 1.0;
  for (int i = -3; i <= 3; i++) {
    if (i == 0) continue;
    vec2 q = texture2D(tSrc, vUv + uDir * float(i)).rg;
    float k = max(0.0, 1.0 - abs(q.g - c.g) * 4.0) * (1.0 - abs(float(i)) * 0.2);
    s += q.r * k; w += k;
  }
  gl_FragColor = vec4(s / w, c.g, 0.0, 1.0);
}
`

const COMP = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform sampler2D tBloomA;
uniform sampler2D tBloomB;
uniform sampler2D tAo;
uniform float uBloom;
uniform float uSat;
uniform float uContrast;
uniform vec3 uShadow;
uniform vec3 uHigh;
uniform float uExposure;
uniform vec2 uPx;
varying vec2 vUv;
// FXAA (빠른 판 — 9 탭): 장면 그림의 MSAA 4 를 대신한다. 2026-10-22 계측: 반정밀 MSAA 4 가 1080p 에서 GPU 4.5ms(전체의 40%) — 이것은 0.5ms 안
float fxLuma(vec3 c) { return sqrt(dot(min(c, vec3(1.0)), vec3(0.299, 0.587, 0.114))); }
vec3 fxaa(vec2 uv) {
  vec3 nw = texture2D(tScene, uv + vec2(-1.0, -1.0) * uPx).rgb;
  vec3 ne = texture2D(tScene, uv + vec2(1.0, -1.0) * uPx).rgb;
  vec3 sw = texture2D(tScene, uv + vec2(-1.0, 1.0) * uPx).rgb;
  vec3 se = texture2D(tScene, uv + vec2(1.0, 1.0) * uPx).rgb;
  vec3 m = texture2D(tScene, uv).rgb;
  float lnw = fxLuma(nw), lne = fxLuma(ne), lsw = fxLuma(sw), lse = fxLuma(se), lm = fxLuma(m);
  float lo = min(lm, min(min(lnw, lne), min(lsw, lse)));
  float hi = max(lm, max(max(lnw, lne), max(lsw, lse)));
  // 가장자리가 아니면 살짝 또렷하게 (재질 결이 산다)
  if (hi - lo < max(0.0312, hi * 0.125)) return max(m + (m - 0.25 * (nw + ne + sw + se)) * 0.35, vec3(0.0));
  vec2 dir = vec2(-((lnw + lne) - (lsw + lse)), (lnw + lsw) - (lne + lse));
  float red = max((lnw + lne + lsw + lse) * 0.03125, 1.0 / 128.0);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), vec2(-8.0), vec2(8.0)) * uPx;
  vec3 a = 0.5 * (texture2D(tScene, uv - dir * (1.0 / 6.0)).rgb + texture2D(tScene, uv + dir * (1.0 / 6.0)).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture2D(tScene, uv - dir * 0.5).rgb + texture2D(tScene, uv + dir * 0.5).rgb);
  float lb = fxLuma(b);
  return lb < lo || lb > hi ? a : b;
}
// toneMappingExposure 는 아래 tonemapping_pars_fragment 가 선언한다 — 여기서 또 선언하면 컴파일이 깨져 화면이 까맸다 (v0.87.0 ~ 0.91.0)
#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>
void main() {
  vec3 c = fxaa(vUv);
  // 스스로 빛나는 것(이펙트 · 불꽃)은 그늘지지 않는다
  c *= mix(texture2D(tAo, vUv).r, 1.0, smoothstep(0.7, 1.6, max(c.r, max(c.g, c.b))));
  c += (texture2D(tBloomA, vUv).rgb * 0.6 + texture2D(tBloomB, vUv).rgb * 0.8) * uBloom;
  c *= uExposure;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSat);
  c *= mix(uShadow, uHigh, smoothstep(0.02, 0.7, l));
  c = 0.18 * pow(max(c, vec3(0.0)) / 0.18, vec3(uContrast));
  // 가장자리를 살짝 어둡게 (눈이 가운데로)
  vec2 vq = vUv - 0.5;
  c *= 1.0 - dot(vq, vq) * 0.55;
  gl_FragColor = vec4(c, 1.0);
  #if defined(NEUTRAL_TONE_MAPPING)
    gl_FragColor.rgb = NeutralToneMapping(gl_FragColor.rgb);
  #elif defined(ACES_FILMIC_TONE_MAPPING)
    gl_FragColor.rgb = ACESFilmicToneMapping(gl_FragColor.rgb);
  #endif
  #ifdef SRGB_TRANSFER
    gl_FragColor = sRGBTransferOETF(gl_FragColor);
  #endif
}
`

const mat = (frag: string, uniforms: Record<string, THREE.IUniform>, defines?: Record<string, string>) =>
  new THREE.RawShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, ...(defines ? { defines } : {}), depthTest: false, depthWrite: false })

export class PostFx {
  /** 꺼져 있으면 장면을 화면에 바로 그린다 (자동 화질 낮음 · 오래된 GPU) */
  enabled = true
  /** 반정밀(HDR) 그림에 그릴 수 있는 GPU 인가 — 아니면 늘 끈다 */
  readonly supported: boolean
  readonly grade: Grade = { ...NEUTRAL, shadow: [1, 1, 1], high: [1, 1, 1] }
  private readonly scene: THREE.WebGLRenderTarget
  /** 장면을 그리는 곳 (꺼져 있으면 화면 = null) — 셰이더를 미리 만들 때도 여기를 대상으로 (색공간 · 톤 매핑이 같아야 같은 셰이더) */
  get target(): THREE.WebGLRenderTarget | null {
    return this.enabled ? this.scene : null
  }
  private readonly qa: THREE.WebGLRenderTarget
  private readonly qb: THREE.WebGLRenderTarget
  private readonly ea: THREE.WebGLRenderTarget
  private readonly eb: THREE.WebGLRenderTarget
  private readonly aa: THREE.WebGLRenderTarget
  private readonly ab: THREE.WebGLRenderTarget
  private readonly aoMat: THREE.RawShaderMaterial
  private readonly aoBlurMat: THREE.RawShaderMaterial
  private readonly brightMat: THREE.RawShaderMaterial
  private readonly blurMat: THREE.RawShaderMaterial
  private readonly compMat: THREE.RawShaderMaterial
  private readonly quad = new FullScreenQuad()
  private w = 1
  private h = 1

  constructor(private readonly gl: THREE.WebGLRenderer) {
    this.supported = gl.capabilities.isWebGL2 && (gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float'))
    this.enabled = this.supported
    const rt = (samples = 0, depth = false) =>
      new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthBuffer: depth, stencilBuffer: depth, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter })
    // MSAA 없이 (FXAA 가 맡는다 — COMP). 반정밀 MSAA 4 는 1080p 에서 GPU 4.5ms 였다 (2026-10-22)
    this.scene = rt(0, true)
    // 깊이를 읽어 구석 그늘을 만든다 (스텐실은 캐릭터 윤곽이 쓴다 — 함께 든 형식)
    this.scene.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type)
    this.scene.depthTexture.format = THREE.DepthStencilFormat
    this.aa = rt()
    this.ab = rt()
    this.aoMat = mat(AO, { tDepth: { value: this.scene.depthTexture }, uProj: { value: new THREE.Vector4() }, uPx: { value: new THREE.Vector2() }, uRadius: { value: 0.75 } })
    this.aoBlurMat = mat(AO_BLUR, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
    this.qa = rt()
    this.qb = rt()
    this.ea = rt()
    this.eb = rt()
    this.brightMat = mat(BRIGHT, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThr: { value: 1 }, uKnee: { value: 0.6 } })
    this.blurMat = mat(BLUR, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
    this.compMat = mat(
      COMP,
      {
        tScene: { value: this.scene.texture }, tBloomA: { value: this.qa.texture }, tBloomB: { value: this.ea.texture }, tAo: { value: this.aa.texture },
        uBloom: { value: 0.5 }, uSat: { value: 1 }, uContrast: { value: 1 }, uShadow: { value: new THREE.Vector3(1, 1, 1) }, uHigh: { value: new THREE.Vector3(1, 1, 1) },
        uExposure: { value: 1 }, toneMappingExposure: { value: 1 }, uPx: { value: new THREE.Vector2(1, 1) },
      },
      // 분위기는 렌더러를 만들기 전에 정해진다(session) → 판 도중 바뀌지 않아 define 으로 충분하다
      { [gl.toneMapping === THREE.NeutralToneMapping ? 'NEUTRAL_TONE_MAPPING' : 'ACES_FILMIC_TONE_MAPPING']: '', SRGB_TRANSFER: '' },
    )
  }

  /** 화면 그림 크기 (그리기 버퍼 픽셀) */
  setSize(w: number, h: number): void {
    w = Math.max(1, Math.round(w))
    h = Math.max(1, Math.round(h))
    if (w === this.w && h === this.h) return
    this.w = w
    this.h = h
    this.scene.setSize(w, h)
    ;(this.compMat.uniforms.uPx.value as THREE.Vector2).set(1 / w, 1 / h)
    const hw = Math.max(1, Math.round(w / 2))
    const hh = Math.max(1, Math.round(h / 2))
    this.aa.setSize(hw, hh)
    this.ab.setSize(hw, hh)
    const qw = Math.max(1, Math.round(w / 4))
    const qh = Math.max(1, Math.round(h / 4))
    this.qa.setSize(qw, qh)
    this.qb.setSize(qw, qh)
    this.ea.setSize(Math.max(1, Math.round(qw / 2)), Math.max(1, Math.round(qh / 2)))
    this.eb.setSize(Math.max(1, Math.round(qw / 2)), Math.max(1, Math.round(qh / 2)))
  }

  /** 색감을 g 쪽으로 k(0 ~ 1)만큼 다가간다 — 지역 · 보스 방이 바뀔 때 서서히 */
  blend(g: Grade, k: number): void {
    const o = this.grade
    const lerp = (a: number, b: number) => a + (b - a) * k
    o.bloom = lerp(o.bloom, g.bloom)
    o.threshold = lerp(o.threshold, g.threshold)
    o.knee = lerp(o.knee, g.knee)
    o.sat = lerp(o.sat, g.sat)
    o.contrast = lerp(o.contrast, g.contrast)
    o.exposure = lerp(o.exposure, g.exposure)
    for (let i = 0; i < 3; i++) {
      o.shadow[i] = lerp(o.shadow[i], g.shadow[i])
      o.high[i] = lerp(o.high[i], g.high[i])
    }
  }

  /** 시작 준비 (renderer.prepareStart): 후처리 셰이더 셋을 비동기로 미리 컴파일한다 */
  async warm(camera: THREE.Camera): Promise<void> {
    if (!this.supported) return
    const s = new THREE.Scene()
    for (const m of [this.aoMat, this.aoBlurMat, this.brightMat, this.blurMat, this.compMat]) s.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m))
    await this.gl.compileAsync(s, camera).catch(() => {})
    s.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const gl = this.gl
    if (!this.enabled) {
      gl.setRenderTarget(null)
      gl.render(scene, camera)
      return
    }
    const g = this.grade
    gl.setRenderTarget(this.scene)
    gl.render(scene, camera)
    // ⓪ 구석 그늘 (반 크기 · 번짐 두 번)
    const e = camera.projectionMatrix.elements
    ;(this.aoMat.uniforms.uProj.value as THREE.Vector4).set(1 / e[0], 1 / e[5], camera.near, camera.far)
    ;(this.aoMat.uniforms.uPx.value as THREE.Vector2).set(1 / this.w, 1 / this.h)
    this.pass(this.aoMat, this.aa)
    const ao = this.aoBlurMat.uniforms
    ao.tSrc.value = this.aa.texture
    ;(ao.uDir.value as THREE.Vector2).set(1 / this.aa.width, 0)
    this.pass(this.aoBlurMat, this.ab)
    ao.tSrc.value = this.ab.texture
    ;(ao.uDir.value as THREE.Vector2).set(0, 1 / this.aa.height)
    this.pass(this.aoBlurMat, this.aa)
    // ① 밝은 곳 → 1/4
    this.brightMat.uniforms.tSrc.value = this.scene.texture
    ;(this.brightMat.uniforms.uTexel.value as THREE.Vector2).set(1 / this.w, 1 / this.h)
    this.brightMat.uniforms.uThr.value = g.threshold
    this.brightMat.uniforms.uKnee.value = g.knee
    this.pass(this.brightMat, this.qa)
    // ② 1/4 에서 가로 · 세로, 1/8 로 내려 한 번 더 (넓은 빛무리)
    this.blur(this.qa, this.qb, 1, 0)
    this.blur(this.qb, this.qa, 0, 1)
    this.blur(this.qa, this.ea, 1, 0, 2)
    this.blur(this.ea, this.eb, 1, 0)
    this.blur(this.eb, this.ea, 0, 1)
    // ③ 합치기 → 색감 → 톤 매핑 → 화면
    const u = this.compMat.uniforms
    u.uBloom.value = g.bloom
    u.uSat.value = g.sat
    u.uContrast.value = g.contrast
    ;(u.uShadow.value as THREE.Vector3).set(g.shadow[0], g.shadow[1], g.shadow[2])
    ;(u.uHigh.value as THREE.Vector3).set(g.high[0], g.high[1], g.high[2])
    u.uExposure.value = g.exposure
    u.toneMappingExposure.value = gl.toneMappingExposure
    this.pass(this.compMat, null)
  }

  private blur(src: THREE.WebGLRenderTarget, dst: THREE.WebGLRenderTarget, dx: number, dy: number, step = 1): void {
    this.blurMat.uniforms.tSrc.value = src.texture
    ;(this.blurMat.uniforms.uDir.value as THREE.Vector2).set((dx * step) / src.width, (dy * step) / src.height)
    this.pass(this.blurMat, dst)
  }

  private pass(m: THREE.Material, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = m
    this.gl.setRenderTarget(target)
    this.quad.render(this.gl)
  }

  dispose(): void {
    for (const t of [this.scene, this.aa, this.ab, this.qa, this.qb, this.ea, this.eb]) t.dispose()
    for (const m of [this.aoMat, this.aoBlurMat, this.brightMat, this.blurMat, this.compMat]) m.dispose()
    this.quad.dispose()
  }
}
