// 툰 그림체 (2026-10-08 퀄리티 2차 3단계 G8 — 사용자 결정 "둘 다 툰으로 묶기"): 사실적인 괴물 · 매끈한 계란 · 각진 바위가
// 한 화면에서 따로 놀던 것을 캐릭터 · 괴물 · 마을 사람부터 한 그림체로 묶는다.
//  ① 명암 3단(MeshToonMaterial + 계단 그러데이션) ② 먹선: 시선과 거의 수직인 가장자리를 어둡게 — 둥근 몸에 외곽선이 생긴다.
// 따로 한 번 더 그리지 않고(뒤집은 껍질 · 화면 윤곽선 없이) 셰이더 몇 줄이라 가볍다. 괴물의 프레임 셰이더와 이어 붙인다(chain).

import * as THREE from 'three'

/**
 * 점광원 하나가 주는 빛의 상한 (2026-10-08 영상 확인): 등불 · 횃불 · 모닥불 바로 곁의 계란 · 괴물이 1 을 훌쩍 넘게 밝아져
 * 툰 명암이 한 단으로 뭉개지고 빛 번짐(후처리)까지 붙어 하얀 덩어리로 보였다 — 마을에서 파티가 모이면 특히. 바닥 · 벽은 그대로
 */
const POINT_CAP = 1.25
const LIGHTS_CAPPED = THREE.ShaderChunk.lights_fragment_begin.replace(
  'getPointLightInfo( pointLight, geometryPosition, directLight );',
  `getPointLightInfo( pointLight, geometryPosition, directLight );
		directLight.color = min( directLight.color, vec3( ${POINT_CAP.toFixed(2)} ) );`,
)

/**
 * ☀ 바닥 · 벽 · 랜드마크용 점광원 상한 (2026-11-12 그래픽 검토): 파스텔 바닥은 해 빛만으로 거의 1 이라 총구 섬광 · 스킬 빛(세기 6 ~ 40) · 횃불이 얹히면
 * 무늬가 씻겨 흰 판이 됐다(3인칭에서는 유리 징검다리 윗면 · 먼 벽 위가 화면을 가로지르는 흰 띠). 점광원 하나가 더하는 빛을 낮게 묶는다 — 색 기운만 남는다
 */
export function capPointLights(mat: THREE.Material, cap = 0.16): void {
  if (mat.userData.pcap || !(mat as THREE.MeshLambertMaterial).isMeshLambertMaterial) return
  mat.userData.pcap = true
  const prev = mat.onBeforeCompile
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r)
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <lights_fragment_begin>',
      THREE.ShaderChunk.lights_fragment_begin.replace(
        'getPointLightInfo( pointLight, geometryPosition, directLight );',
        `getPointLightInfo( pointLight, geometryPosition, directLight );
		directLight.color = min( directLight.color * 0.25, vec3( ${cap.toFixed(2)} ) );`,
      ),
    )
  }
  const key = mat.customProgramCacheKey.bind(mat)
  mat.customProgramCacheKey = () => `${key()}|floorcap`
}

/**
 * 먹선에 얹는 것 (2026-11-12 그래픽 최종 — 캐릭터 · 무기 · ☀ 괴물):
 *  rim  = 림 빛 — 화면 위쪽을 보는 가장자리(하늘빛을 받는 쪽)는 먹선 대신 밝은 테. 한 색 덩어리(둥근 몸 · 4배로 커진 ☀ 보스)에 입체가 생긴다
 *  spec = 쇠의 반짝임 — 화면 왼쪽 위를 보는 면에 또렷한 흰 점(툰 재질은 반사광이 없어 총 · 칼이 플라스틱처럼 보였다)
 *  moon = 달빛 테 (2026-11-13 2차 — 🌙 실사 괴물): 위쪽 가장자리에 차가운 푸른빛을 아주 옅게. 제 색을 밝히는 rim 과 달리 어두운 몸은 어두운 채 윤곽만 선다.
 *         인스턴스 색(시야 가장자리 어둡게 · monsters3d edgeShade)을 따라 같이 어두워진다
 * 켠 것마다 셰이더가 다르다(프로그램 키) — 새 갈래를 쓰는 물체는 warmKit · queueWarm 을 거친다
 */
export interface ToonFx { rim?: number; spec?: number; moon?: number }

/**
 * 캐릭터 · 괴물 · 무기의 재질 (2026-12-23 그래픽 전환 — 툰 3단 명암 · 먹선을 PBR 로 바꿨다): 거칠기 · 쇠 · 주변광(scene.environment)을 받고,
 * 가장자리에는 먹선 대신 하늘빛 테가 돈다 — 어두운 들판에서도 윤곽이 선다. spec 은 쇠붙이(총 · 칼)
 */
export function bodyMat(p: THREE.MeshStandardMaterialParameters = {}, fx: ToonFx = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: fx.spec ? 0.38 : 0.62, metalness: fx.spec ? 0.35 : 0, ...p })
  addRim(m, fx.rim ?? fx.moon ?? 0.5)
  return m
}

function addRim(mat: THREE.Material, k: number): void {
  if (mat.userData.rim) return
  mat.userData.rim = k
  const prev = mat.onBeforeCompile
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r)
    sh.uniforms.uRim = { value: k }
    sh.fragmentShader = 'uniform float uRim;\n' + sh.fragmentShader.replace('#include <lights_fragment_begin>', LIGHTS_CAPPED).replace(
      '#include <opaque_fragment>',
      `{
        float rk = pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 3.0 ) * smoothstep( -0.2, 0.7, normal.y ) * uRim;
        #ifdef USE_COLOR
          rk *= min( 1.0, dot( vColor.rgb, vec3( 0.334 ) ) * 1.6 );
        #endif
        outgoingLight += rk * ( diffuseColor.rgb * 0.5 + 0.1 ) * vec3( 0.6, 0.8, 1.25 );
      }
      #include <opaque_fragment>`,
    )
  }
  const key = mat.customProgramCacheKey.bind(mat)
  mat.customProgramCacheKey = () => `${key()}|rim`
}

/** 괴물 겉모습 (2026-12-23): glow = 그림에서 밝고 진한 색(눈 · 룬 · 산성 · 용암)이 스스로 빛나는 세기 · suit = 흰 옷에만 입히는 색. 첫 컴파일 전에 단다 */
export function monsterSkin(mat: THREE.Material, glow: number, suit?: number): void {
  if (!glow && suit === undefined) return
  const prev = mat.onBeforeCompile
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r)
    sh.uniforms.uSkin = { value: new THREE.Vector4(...new THREE.Color(suit ?? 0xffffff).toArray(), glow) }
    sh.fragmentShader = 'uniform vec4 uSkin;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float skHi = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
        float skSat = ( skHi - min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) ) ) / max( skHi, 1e-3 );
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * uSkin.rgb, ( 1.0 - smoothstep( 0.1, 0.35, skSat ) ) * smoothstep( 0.12, 0.35, skHi ) );`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * uSkin.a * 1.6 * smoothstep( 0.45, 0.85, skHi ) * smoothstep( 0.5, 0.85, skSat );`)
  }
  const key = mat.customProgramCacheKey.bind(mat)
  mat.customProgramCacheKey = () => `${key()}|skin`
}

/** 무기: 가장자리에 도는 등급 색 빛(전설부터 숨 쉬듯) · 짙고 밝은 색(에너지 심 · 불씨 · 렌즈)은 스스로 빛난다 */
const auraT = { value: 0 }
export const tickAura = (): void => void (auraT.value = performance.now() / 1000)
export function weaponAura(mat: THREE.Material, color: number, rarity: number): void {
  const prev = mat.onBeforeCompile
  const c = new THREE.Color(color)
  const aura = { value: new THREE.Vector4(c.r, c.g, c.b, rarity >= 3 ? 1.5 : rarity * 0.45) }
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r)
    sh.uniforms.uAura = aura
    sh.uniforms.uAuraT = auraT
    sh.fragmentShader = 'uniform vec4 uAura;\nuniform float uAuraT;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { float hi = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
        float st = ( hi - min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) ) ) / max( hi, 1e-3 );
        totalEmissiveRadiance += diffuseColor.rgb * 1.6 * smoothstep( 0.6, 0.9, hi ) * smoothstep( 0.55, 0.85, st );
        float fr = pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 2.2 );
        totalEmissiveRadiance += uAura.rgb * uAura.a * fr * ( uAura.a > 1.0 ? 0.75 + 0.25 * sin( uAuraT * 3.0 ) : 1.0 ); }`)
  }
  const key = mat.customProgramCacheKey.bind(mat)
  mat.customProgramCacheKey = () => `${key()}|aura`
}
