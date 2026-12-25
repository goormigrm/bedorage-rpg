// Three.js 렌더러. sim 상태(prev, curr)를 보간해 그린다. sim 을 절대 바꾸지 않는다.
// 카메라: 고정 피치 55°, 요 45° 고정(camera.ts). HUD 는 2D 캔버스 오버레이. 인원 2~4명.

import * as THREE from 'three'
import { makeGlowTexture } from './hd/load'
import { CHARACTERS, headHitScale } from '../core/characters'
import { inZone, zoneEscape } from '../core/bosszone'
import { angleToRad } from '../core/fixedmath'
import { GameMap, SANDBAG_HP, TILE, TILE_CRATE, TILE_FLOOR, TILE_SANDBAG, TILE_WALL, rayBlocked } from '../core/map'
import { flowAhead, flowField, flowPath } from '../core/flow'
import { LABEL_SEE, OBJ_COL, drawObjMark, objShown } from './objmarks'
import { Bullet, CURSE_WAVES, DASH_GRACE, DASH_TICKS, GameState, MS_WINDUP, OBJ_CHEST, OBJ_CURSED, OBJ_GOLDCHEST, OBJ_SECRET, OBJ_SHRINE, OBJ_URN, SHRINE_NAMES, PLAYER_RADIUS, Monster, PlayerState, REVIVE_TICKS, SimEvent, ZONE_ACID, ZONE_FUSE, ZONE_BURN, ZONE_ECHO, ZONE_TRAP, ZONE_VORTEX, ZONE_WARN, ZS_CIRCLE, ZS_CONE, ZS_LINE, ZS_RING, Zone, isEnemy, isTeamMatch } from '../core/state'
import { FX_CRIT, FX_FREEAMMO, FX_GUARD, CHAR_SKILLS, FX_KENWANG, FX_PARTYDR, FX_RATE, FX_SHOW, FX_WHIRL, SHOW, SkillId, skillShout } from '../core/skills'
import { ACID, BOSS_PATS, EA_SHIELD, LORD, MONSTER_LIST, MonsterDef, PAT, QUEEN, affixNames, bodyR, fromBehind, isBossLike, isGiant, shieldUp } from '../core/monsters'

/** 팔 묶음의 제자리 높이 (내려치기에서 잠깐 올렸다가 되돌린다) */
function armsBaseY(rig: { arms: THREE.Object3D }): number {
  const d = rig.arms.userData as { baseY?: number }
  d.baseY ??= rig.arms.position.y
  return d.baseY
}

/** 보스 등장 배너의 한 줄 (막 보스 넷) */
/** 밝은 분위기의 색종이 (맞음 · 쓰러짐 — 피 대신) */
const CONFETTI = [0xff6fa8, 0x4fd6b0, 0xffc845, 0x6aa8ff, 0xb98cff, 0xffffff]
/** 마을 이름표 높이 — 모자 위 · 궤짝 위 · 시련의 문 위 (npc3d 모양 높이 + 0.3). 사람은 1.8 */
const NPC_LABEL_H: Record<string, number> = { stash: 1.4, trial: 2.8 }

const BOSS_INTRO: Record<string, string> = {
  butcher: '성당 지하의 푸줏간 — 갈고리에 걸린 것은 모두 고기가 된다',
  queen: '늪 깊은 둥지에서 여왕이 깨어났다 — 알이 터지기 전에',
  warden: '지하 감옥의 열쇠를 쥔 자 — 이 문으로 나간 죄수는 없다',
  lord: '옥좌에서 심연이 일어선다 — 마지막 싸움이다',
}
// 밝은 분위기 (2026-10-06 — 계획서 3장): 놀이의 술래
registerText(BOSS_INTRO, 'butcher', '무궁화 운동장의 술래 — 움직이는 게 보이면 바로 달려온다')
registerText(BOSS_INTRO, 'queen', '벌집 궁전의 여왕벌 — 꿀단지를 지키러 깨어났다')
registerText(BOSS_INTRO, 'warden', '규칙을 지키는 진행요원 반장 — 반칙하면 바로 탈락이다')
registerText(BOSS_INTRO, 'lord', '마지막 게임의 주최자 — 파티 드래곤이 기다린다')
import { ACTS, AREAS, NPC_NAMES, QUESTS, RIFT_TEXT, RIFT_TICKS, actBossQuest, actPackKinds, areaDef, areaLayout, areaLevel, areaPath, elderMarks, gateTarget, isRift, isTown, questGuide, townNpcs, WAYPOINTS, wpBit } from '../core/world'
import { betterItem, gateOpen, townPortalSpot } from '../core/sim'
import { SPRITE_NEAR, SpriteFx } from './spritefx'
import { allyGood } from '../core/palette'
import { dmgNumbersOn, shakeScale } from '../ui/settings'
import { PostFx, gradeFor } from './post'
import { AmbientFx, ambientFor } from './ambient'
import { FxAt, SkillFx } from './skillfx'
import { QuarksFx } from './quarksfx'
import { keyLabel } from '../game/keymap'
import { HEAD_AIM_FRAC, PART_HEAD, WEAPONS, WeaponDef } from '../core/weapons'
import { BASE_H, BASE_W, GL_PIXELS, Hud, RenderOptions, STAGE_SCALE, ScreenText, UiRect, VIEW_H, VIEW_K, VIEW_W, canvasRatio, hex, lowAmmo, roundRect } from '../render/hud'
import { dropLabelPanel } from '../render/d4hud'
import { renderMapTiles } from '../render/minimap'
import { PITCH, YAW, worldDirToScreen } from './camera'
import { kitLod, kitPart } from './hd/kit'
import { beam, chest, gate, kitMesh, rift, runeRing, tickProps, vortex, waypoint } from './hd/props'
import { DC_AURA, DC_CIRCLE, DC_CONE, DC_LINE, DC_POOL, DC_RING, DC_WAVE, Decal, decal } from './hd/decal'
import { CharacterRig, buildCharacter, buildGun, enableXray, setRigDisposer, setRigOpacity, makeShield } from './character3d'
import { FACES, Face, charFace, freeFaces } from './hd/charBody'
import { itemMesh } from './weapon3d'
import { VIEW_RADIUS_TILES, Viewer, Vision, canSee, fogStructures, setBossHole, setNearFade } from './vision'
import { fitMiniLabel } from '../render/miniLabel'
import { LITE_LIGHTS, detail } from './hd/lod'
import { Sky } from './sky'
import { envFor, envForget } from './hd/env'
import { PUSH } from './hd/grass'
import { hdLook } from './hd/look'
import { U, World3D, buildWorld, buildWorldSteps } from './world3d'
import { buildNpc } from './npc3d'
import { MonsterView, isQuadruped, monsterTop } from './monsters3d'
import { FX } from './fxAtlas'
import { drawCover, preloadArt } from '../render/art'
import { BloodDecals, SCORCH, SPLAT_DROPS, SPLAT_POOL, SPLAT_SPRAY } from './blood'
import { freeScene, sceneParts } from './free'
import { DARK_VIEW_TILES, DON_DARK, DON_SHAKE } from '../core/donate'
import { type Skin, bt, isBright, registerText, skinMap, withSkin } from '../game/skin'
import type { Tomb } from '../game/stream'
import { ATTR_NAMES, Item, RARITY_COLORS, RARITY_NAMES, SLOT_ARMOR, SLOT_HELM, SLOT_RING, SLOT_WEAPON, WEAPON_IDS, itemColor, itemName, meatOf } from '../core/items'
import { drawFlashBar, drawGhostBar, hpGhost } from '../render/hpGhost'

export { VIEW_W, VIEW_H }
export type { RenderOptions }

export { YAW }
/**
 * 카메라 거리. 15.5 → 18.5 (2026-09-23 사용자: "기본 시점을 조금 더 위에서 — 후원이 추가되면서 몹이 많아져 시야를 넓게").
 * 피치(55°)는 그대로라 높이도 같은 비율로 오른다(12.7 → 15.2). 보이는 땅이 가로세로 약 1.2 배(넓이 약 1.4 배).
 */
const FOLLOW_DIST = 18.5
/** 기준 세로 시야각. 화면이 넓어지면 resize() 가 이 값을 줄여 보이는 면적을 유지한다 */
const BASE_FOV = 40
const GUN_H = 0.95
/** 탄 줄기가 총구에서 판정이 가는 길로 모이는 거리 (칸) */
const MUZZLE_JOIN = 6
/** 조준: 보이는 몸(발 ~ 머리 꼭대기)의 위 이만큼이 머리 — 여기를 겨누면 치명타 (쿼터뷰 · 3인칭 같은 값) */
const HEAD_ZONE = 0.34
/** 탄 묶음 칸 수 (탄 한 발 = 셋까지 — 300발) */
const SHOT_INST = 900
/**
 * 미니맵 창 한 변(px)과 타일당 px. 회전돼 있어 대각선으로는 더 멀리 보인다.
 * 처음 170/11(한 변 ≈ 15칸)은 "보여 주는 게 너무 적다"(2026-09-05) → 190/7 로 넓혔다 (한 변 ≈ 27칸, 대각선 ≈ 38칸).
 */
/** 미니맵 · 전체 지도의 NPC 점 색 (2026-09-20 요청). 가까이 가면 이름표가 뜨므로 눈에 띄는 정도면 된다 */
const NPC_DOT: Record<string, string> = {
  merchant: '#ffd86a',
  smith: '#c8c8c8',
  forger: '#7ae0e0',
  gambler: '#d8a8ff',
  stash: '#c98a4a',
  elder: '#8affa8',
  captain: '#ff9a7a',
  trial: '#b47aff',
}

/**
 * 지역을 옮긴 뒤 덮개를 쥐는 가장 긴 시간 (ms). 4.5초였을 때 노트북(내장 그래픽)은 빛 수마다의 셰이더 준비가 덜 끝난 채 걷혀,
 * 첫 싸움에서 빛 수가 바뀌자 셰이더 16개를 한꺼번에 만들며 0.6초 멈췄다(2026-10-23 계측). 덮개 동안은 움직이지도 맞지도 않으니
 * 준비가 끝날 때까지 쥔다 — 처음 한 번만 길다. 판의 덮임 보호 상한(sim LOADING_MAX)이 이보다 길어야 한다
 */
const HOLD_MAX = 6000
/** 빛 단계 컴파일에 프레임마다 쓰는 시간(ms) — 셰이더 하나 만들기가 7ms 안팎이라 새로 만들 것이 있으면 프레임에 하나꼴 (stageReady) */
const STAGE_MS = 5
/** 프레임에 나눠 하는 컴파일 줄 (sliceStep): 지역 번호표 · 물체들 · 어디까지 · 이미 본 재질 갈래 · 새로 생긴 셰이더 · 다 넘긴 시각 */
type SliceJob = { area: number; objs: THREE.Object3D[]; i: number; seen: Set<string>; fresh: SliceProgram[]; doneAt: number; touched: number }
/** three 의 WebGLProgram 에서 쓰는 것만 (내부 — three 판을 올리면 확인) */
type SliceProgram = { isReady(): boolean; getUniforms?(): unknown; getAttributes?(): unknown }
/** 3인칭 · 1인칭 조준이 시선에서 비낄 수 있는 각 (라디안 ≈ 26°) — 그보다 비낀 괴물 · 땅은 겨누지 않는다 (fpsAim) */
const AIM_CONE = 0.45
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b))
/** 3인칭 카메라: 머리 뒤 거리 · 오른쪽 어깨 (2026-10-24 — 배틀그라운드처럼) */
const TPP_DIST = 3.2
const TPP_SIDE = 0.6
/** 처치 자리 X 가 남는 시간 (초 — drawKillXs) */
const KILLX_LIFE = 0.55

const MINIMAP_SIZE = 190
/**
 * 이펙트 상한 · 재사용 (2026-09-23 최적화 — "4명이 해도 렉이 없게"). 전에는 고리 · 총구 섬광 구를 만들 때마다 도형 · 재질을 새로 만들고
 * **지울 때 해제하지 않아** GPU 메모리가 계속 샜다(SMG 한 사람이 초당 10개 — 세 시간이면 10만 개). 파편은 한 알이 그리기 한 번이라
 * 큰 싸움에서 그리기 호출이 수백 개로 튀었다. 이제 모두 모아 두었다가 다시 쓰고, 파편은 인스턴스 하나로 그린다. 넘치면 오래된 것부터 끝낸다.
 */
const PART_MAX = 1200
/** 색 섞기용 흰색 (바꾸지 말 것) */
const WHITE = new THREE.Color(1, 1, 1)
const RING_MAX = 80
const IMPACT_MAX = 80
/** GPU 에 올릴 그림 — 가벼운 단계는 색만 (나머지는 셰이더가 읽지 않는다 · 메모리가 1/3) */
const LITE_MAPS = ['map', 'alphaMap', 'gradientMap', 'emissiveMap']
const ALL_MAPS = [...LITE_MAPS, 'normalMap', 'aoMap', 'roughnessMap']
/**
 * 켜 두는 점광원 수 — 늘 이만큼 (모자라면 빈 빛으로 채우고 · 넘치면 카메라에서 먼 것부터 끈다). three 는 빛 수를 셰이더에 상수로 박아, 수가 바뀌면 재질 모두가 셰이더를 다시 만든다.
 * 전에는 0 · 4 · 8 · 12 · 16 다섯 단계를 미리 컴파일했다 — 셰이더 250개, 첫 던전 덮개 5초, 단계가 바뀔 때 0.3 ~ 1.2초 멈춤 (2026-12-23 계측). ☀ 는 햇빛이 다 하므로 절반
 */
const lightCount = (bright: boolean, rich = detail.rich, lite = detail.lite): number => (lite ? LITE_LIGHTS : (bright ? 8 : 16) / (rich ? 1 : 2))
const MINIMAP_PX_PER_TILE = 7

/** 파편 한 알 (그리기는 인스턴스 하나로 모아서 — partMesh) */
interface Particle {
  x: number
  y: number
  z: number
  rx: number
  rz: number
  size: number
  r: number
  g: number
  b: number
  vx: number
  vy: number
  vz: number
  life: number
  max: number
  gravity: number
  spin: number
  /** 길쭉한 조각(탄피): 폭은 0.6배 · 길이는 이 배율 (없으면 정육면체) */
  len?: number
}

/** 금화 글의 합치기 표 (m — 괴물 번호 0 이상 · 내가 맞은 피해 -1 - 자리) */
const GOLD_TEXT = -1000

interface WorldText {
  x: number
  z: number
  y: number
  text: string
  life: number
  max: number
  color: string
  big: boolean
  /** 막 뜰 때 튀어 오르는 정도 (기본 0.8, 헤드샷은 더 크게) */
  pop?: number
  /** 옆으로 흐르는 정도 (월드 단위 — 숫자가 한 줄로 쌓이지 않게) */
  dx?: number
  /** 화면에서 옆으로 비킨 자리 (px) — 사람 머리 위 숫자가 이름표를 덮지 않게 (맞은 피해 오른쪽 · 회복 왼쪽) */
  sx?: number
  /** 같은 괴물에 잇달아 맞힌 피해를 한 숫자로 합친다 (2026-10-08 손맛) — 그 괴물 · 합 */
  m?: number
  sum?: number
}

interface DuckVis {
  sx: number
  sy: number
  vsx: number
  vsy: number
  walk: number
  flash: number
  /** 피격 플래시 색 (몸통 빨강 · 머리 금색) */
  flashColor: number
  deadT: number
  fall: number
  /** 피격 튐 쿨다운 (한 틱에 여러 발 맞아도 한 번만) */
  hitCd: number
  /** 근접 휘두르기 (1 → 0) */
  swing: number
  /** 재장전 중 총을 몸 앞으로 끌어당긴 각도(팔 y 회전). 휘두르기와 같은 축이라 따로 둔다 */
  reloadSwing: number
  /** 쏜 직후 총의 반동 (1 → 0 · 팔이 뒤로 밀리고 총구가 들린다 — 2026-11-12) */
  gunKick: number
  /** 표정: 쏜 뒤 찌푸린 얼굴이 남는 시간 · 기쁜 얼굴이 남는 시간 (초) */
  fireT: number
  joyT: number
  /** 움직이는 쪽으로 기우는 몸 (조준 방향 기준 앞 · 옆 — 부드럽게 따라간다) */
  leanF: number
  leanS: number
  /** 지난 프레임 자리 (기울기 계산) */
  px: number
  pz: number
  /** 궁극기 공연: 솟아오른 정도(0 ~ 1) · 커진 정도(켠왕) · 아홉 목숨이 지금 할퀴는 자리 */
  lift: number
  grow: number
  sx0: number
  sz0: number
}

interface Flash {
  light: THREE.PointLight
  life: number
}

interface Ring {
  mesh: Decal
  life: number
  max: number
  r0: number
  r1: number
  /** 가장 진할 때의 투명도 */
  peak: number
  /** 가는 고리 (넓은 범위 표시 — 두꺼운 고리는 반경의 15% 라 12칸이면 2칸 가까운 띠가 화면을 덮었다) */
  thin: boolean
}

/** 근접 베기 궤적 (2026-09-19 손맛 — 무기의 사거리 · 각도 그대로의 부채꼴이 번쩍 지나간다) */
/** 근접 궤적 띠: 칼끝이 호를 따라 쓸고 꼬리가 따라온다(초승달) (spawnTrail — 위치를 매 프레임 다시 쓴다) */
interface SwingTrail {
  mesh: THREE.Mesh
  t: number
  /** 쓰는 데 걸리는 초 · 그 뒤 사라지는 초 */
  sweep: number
  fade: number
  /** 시작 각(월드 — 바닥에서 x 축 기준) · 쓸어 가는 각(음수 = 시작 각에서 줄어드는 쪽) */
  a0: number
  span: number
  rIn: number
  rOut: number
  peak: number
}
/** 띠 마디 수 */
const TRAIL_N = 24

interface Slash {
  mesh: THREE.Mesh
  life: number
  max: number
  /** 이만큼(초) 기다렸다 보인다 — 바이올린 · 첼로는 부채꼴을 세 조각으로 오른쪽 → 왼쪽 차례로 쓴다 */
  delay?: number
  /** 처음 진하기 */
  peak?: number
}

/** 빠른 감정 표현 (키 1·2·3, 폰은 버튼). 글은 여기 한 곳에서 정한다 */
/** 말풍선 · 후원 이름표 글꼴 */
const SAY_FONT = '"IBM Plex Sans KR", "Malgun Gothic", sans-serif'

/** 빈 빛을 만들어 두는 수 (lightCount 의 가장 큰 값) */
const LIGHT_MAX = 16
/** 덮개 동안 함께 컴파일하는 셰이더 수 (prepStep) */
const WARM_PAR = 8

export const EMOTES: Record<number, string> = { 1: 'ㅋㅋㅋ', 2: '굿 👍', 3: '미안 🙏' }

/** 총성 위치 표시 (단군란 패시브): 안 보이는 상대가 쏘면 그 자리를 잠깐 알려 준다 */
interface Ping {
  x: number
  z: number
  life: number
  max: number
}

export class Renderer3D {
  readonly canvas: HTMLCanvasElement
  hud: Hud
  private gl: THREE.WebGLRenderer
  /** GL 맥락을 넘겨준 앞 렌더러 — 덮개가 걷히면 치운다 (constructor prev) */
  private retired?: Renderer3D
  /**
   * 1인칭 (2026-10-24 사용자: "쿼터뷰 ↔ 1인칭 시점 전환 — 모드 전환처럼". session 이 프레임마다 넣는다): 그 자리 사람의 눈높이에서
   * 시선(fpsYaw — sim 각도 · fpsPitch — 위 +) 쪽을 본다. -1 = 쿼터뷰. 그 사람 몸은 숨긴다(카메라가 몸 안에 있다) · 죽거나 남을 보면 쿼터뷰로
   */
  fpsPlayer = -1
  fpsYaw = 0
  fpsPitch = 0
  /** 괴물 시야 판정 (monsterView.update — 시야 밖은 그리지 않는다) */
  private cullFrustum = new THREE.Frustum()
  private cullMat = new THREE.Matrix4()
  private cullSphere = new THREE.Sphere()
  /** 지난 프레임을 3인칭 · 1인칭 카메라로 그렸다 (쿼터뷰로 돌아갈 때 시야각 · 가까운 면을 되돌린다) */
  private fpsCam = false
  /** 그중 1인칭(정조준)이었다 — 내 몸 · 손에 든 총 */
  private fpsFirst = false
  /** 3인칭 카메라가 벽에 막혀 당겨진 거리 (가까우면 내 몸을 숨긴다) */
  private tppDist = TPP_DIST
  /**
   * 1인칭 준비: 쿼터뷰에서는 화면 밖이라 한 번도 안 그린 물체의 셰이더 · 텍스처를 먼저 (2026-10-24 계측: 처음 돌아볼 때 셰이더 11개로 0.4초 멈췄다).
   * 끝날 때까지는 쿼터뷰로 그린다. 지역을 옮기면(setMap) 다시
   */
  private fpsPrep: 'none' | 'busy' | 'done' = 'none'
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private world: World3D
  private vision: Vision
  /** 시야 밖(안 보이는) 플레이어 */
  private hidden: boolean[] = []
  /**
   * 화면에 그리는 위치. sim 위치를 그대로 쓰면, 상대 입력이 늦어 멈췄다가
   * 한꺼번에 여러 틱을 처리할 때 **순간이동처럼** 보인다.
   * 그래서 실제 이동 속도보다 조금 빠른 상한을 두고 따라가게 한다(리스폰처럼 멀면 즉시 이동).
   */
  private dispPos: { x: number; z: number }[] = []
  /** 마지막으로 본 뒤 남은 시간 — 경계에서 깜빡이지 않도록 (초) */
  private seenT: number[] = []
  /** 스코프(저격 정조준) 중인가 */
  private scoped = false
  /** 가방 가득 알림을 마지막으로 띄운 때 (performance.now) */
  private bagWarnAt = -1e9
  private miniCanvas: HTMLCanvasElement | null = null
  /** 모래주머니 내구도 표시 캐시 (타일 인덱스 → 마지막으로 칠한 비율) */
  private bagShown = new Map<number, number>()
  private lastViewer: Viewer | null = null
  private rigs: CharacterRig[] = []
  private rigChars: string[] = []
  private vis: DuckVis[] = []
  private aimSmooth: number[] = []
  /** 피격 후 체력 바를 보여 줄 남은 시간(초). 상대는 맞았을 때만 보인다 */
  private hitShow: number[] = []
  /** 회복 구슬 (id → 빛나는 구). 디아블로의 붉은 체력 구슬 */
  private globeMeshes = new Map<number, THREE.Group>()
  /** 몬스터 (인스턴스 렌더) */
  private monsterView: MonsterView
  /** 다른 모드의 괴물 모형 — 그 모드로 돌아갈 때 다시 쓴다 (버리면 바꿀 때마다 덮개 뒤에서 2 ~ 5초씩 다시 구웠다) */
  private spare?: MonsterView
  /** 마지막으로 그린 판 (조준점 — aimPoint) */
  private lastCurr: GameState | null = null
  /** 시야 밖이라 숨긴 몬스터 id · 경계에서 깜빡이지 않게 남은 시간 */
  private hiddenM = new Set<number>()
  /** 이미 등장을 알린 보스 (몬스터 번호) */
  private bossSeen = new Set<number>()
  private seenM = new Map<number, number>()
  /** 몬스터 투사체 (빛나는 구슬) */
  /**
   * 몬스터 투사체: 점 하나(Points)에 자리 · 색 · 크기를 싣는다 (2026-10-25 검토 — 탄마다 스프라이트 하나라 재의 들판에서 그리기 호출이 79번까지).
   * 크기는 월드 칸(스프라이트와 같다 — uScale 이 화면 높이 / 2tan(fov/2)) · 더하기 빛 · 안개 없음(총성처럼 멀리서도 보이게)
   */
  private readonly shotCap = 256
  private readonly shotPos = new Float32Array(256 * 3)
  private readonly shotCol = new Float32Array(256 * 3)
  private readonly shotSize = new Float32Array(256)
  private readonly shotPts: THREE.Points = (() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.shotPos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aColor', new THREE.BufferAttribute(this.shotCol, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aSize', new THREE.BufferAttribute(this.shotSize, 1).setUsage(THREE.DynamicDrawUsage))
    g.setDrawRange(0, 0)
    const m = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: null }, uScale: { value: 500 } },
      vertexShader:
        'attribute float aSize; attribute vec3 aColor; varying vec3 vColor; uniform float uScale;' +
        'void main() { vColor = aColor; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uScale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }',
      fragmentShader:
        'uniform sampler2D uMap; varying vec3 vColor;' +
        'void main() { vec4 t = texture2D(uMap, gl_PointCoord); gl_FragColor = vec4(vColor * t.rgb, t.a); }',
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const pts = new THREE.Points(g, m)
    pts.frustumCulled = false
    return pts
  })()
  /** 던전: 플레이어마다 드는 등불 — 디아블로의 빛 반경. 어둠과 시야 제한이 겹쳐 분위기를 만든다 */
  private lanterns: THREE.PointLight[] = []
  /** 거대한 막 보스를 카메라 쪽에서 비추는 빛 (등불 반경 밖으로 몸이 나가 검은 덩어리로 보였다 — 2026-09-24) */
  private giantLight = new THREE.PointLight(0xffb48c, 0, 30, 1.1)
  /** 3인칭 하늘 — ☀ 낮 하늘 · 🌙 달 · 달빛 구름 (2026-10-25 사용자: "아예 검은 하늘보다는 달과 달에 비친 구름") */
  /** 이 렌더러의 모드 — 뒤에서 준비하는 동안(bgStep) 늦게 오는 콜백(괴물 모델 도착)도 제 모드로 셈하게 붙박는다 */
  readonly bright = isBright()
  private readonly sky: Sky | null = new Sky(!this.bright)
  /** 스킬 연출: 땅의 무대(스포트라이트) · 던진 수류탄 · 버프 고리 */
  private zoneMeshes = new Map<number, THREE.Group>()
  private throwMeshes = new Map<number, THREE.Mesh>()
  private auras: Decal[] = []
  /** 투기장: 나를 마지막으로 죽인 사람 (복수 알림) */
  private lastKiller = -1
  /** 계단 (층마다) */
  /** 전체 지도(M) 가 열려 있다 */
  mapOpen = false
  /** 다음 막으로 가는 문 (보스를 잡으면 보인다) */
  private gate: THREE.Group | null = null
  /** 지역의 붙박이 표시(출구 · 웨이포인트) — 맵이 바뀌면 새로 만든다 */
  private markers: THREE.Group | null = null
  private markersFor: GameMap | null = null
  /** 타운 포털 (주인 → 푸른 문) */
  private portalMeshes = new Map<number, THREE.Group>()
  /** 지역 물건 (상자 · 항아리 · 제단) */
  private objMeshes = new Map<number, THREE.Group>()
  /** 바닥 전리품 (id → 빛기둥). 내 것과 버려진 것만 보인다 (개인 전리품) */
  private dropMeshes = new Map<number, THREE.Group>()
  private localForDrops = -1
  /**
   * 탄 묶음 (2026-11-13 2차): 탄 한 발이 빛줄기 판 둘 + 꼬리 하나로 그리기 호출 세 번이었다(넷이 연사하면 100번 넘게) →
   * 같은 판 · 같은 그림이라 인스턴스 하나에 모으고 무기마다 다른 색은 인스턴스 색으로 (탄이 없으면 숨긴다)
   */
  private shotInst!: THREE.InstancedMesh
  private readonly shotObj = new THREE.Object3D()
  private readonly shotHead = new THREE.Vector3()
  private readonly shotTail = new THREE.Vector3()
  private readonly bulletPrev = new Map<number, { x: number; y: number }>()
  /** 탄 꼬리 (덕코프식 트레이서 — 총구에서 탄까지 가늘고 긴 빛줄): 탄마다 바닥과 나란한 판 하나 */
  /** 명중·벽 섬광 (카메라를 보는 스프라이트, 커지며 사라진다) */
  private impacts: { sprite: THREE.Sprite; life: number; max: number; size: number }[] = []
  private particles: Particle[] = []
  private partMesh!: THREE.InstancedMesh
  /** 빛 알갱이(불꽃 · 마법 — 더하기 빛) · 연기와 먼지 (spritefx.ts — 2026-10-08 퀄리티 2차 1단계). 위 partMesh 는 피 · 뼈 · 색종이 · 탄피 같은 조각만 */
  private glow!: SpriteFx
  private puff!: SpriteFx
  /** 화면 후처리 — 빛 번짐 · 막마다 색감 (post.ts — 2026-10-08 퀄리티 2차 2단계) */
  private post!: PostFx
  /** 공중에 떠다니는 것 — 먼지 · 반딧불 · 불티 · 반짝이 (ambient.ts — G7). 보던 지역이 바뀌면 종류를 바꾼다 */
  private ambient!: AmbientFx
  private ambientArea = -2
  /** 스킬마다 고유 연출 (skillfx.ts — 2026-10-08 퀄리티 2차 2.5단계) */
  private skillFx!: SkillFx
  /** three.quarks 이펙트 (그래픽 개편 E — 명중 · 처치 · 총구 · 베기 · 금화) */
  private quarks!: QuarksFx
  /**
   * 시작 준비가 끝났나 (prepareStart). 그전에는 3D 를 그리지 않는다 — 첫 그림에서 마을의 모든 재질 셰이더를 한꺼번에 **동기로**
   * 컴파일하느라 내장 GPU(윈도우 크롬 = ANGLE · D3D)에서 몇 초 동안 화면이 멈춘 채 까맸다 (2026-10-08 사용자: "방을 만들고 들어가면 5초쯤 까맸다").
   * 그동안 세션이 로딩 화면을 띄우고, 셰이더는 병렬로(KHR_parallel_shader_compile) 컴파일한다
   */
  ready = false
  private readonly partDummy = new THREE.Object3D()
  private slashPool: THREE.Mesh[] = []
  private trailPool: THREE.Mesh[] = []
  private trails: SwingTrail[] = []
  /**
   * 떨어진 것 · 장판의 도형 · 재질은 같이 쓴다 (2026-09-23 최적화): 전에는 금화 한 더미에 원기둥 6 개 · 아이템 하나에 원기둥 + 상자를
   * 새로 만들고 주울 때 해제하지 않아 GPU 메모리가 샜다(몇 시간이면 수천 개).
   */
  private dropRes = {
    /** 등급마다 빛기둥 · 바닥 고리 견본 하나 (도형 · 재질을 같이 쓴다) */
    beams: [] as THREE.Mesh[],
    rings: [] as THREE.Mesh[],
    /** 떨어진 아이템 모형 (종류 · 등급마다 하나 — 떨어진 것마다 clone, 도형 · 재질은 같이 쓴다) */
    items: new Map<string, THREE.Object3D>(),
  }
  /** 떨어진 아이템의 모습: 무기 = 손에 드는 그 무기 · 나머지 = 칸마다 작은 모형. 등급 색 빛이 가장자리에 돈다 (weapon3d weaponMat) */
  private dropShape(it: Item): THREE.Object3D {
    const wid = it.slot === SLOT_WEAPON ? (WEAPON_IDS[it.wt] ?? 'rifle') : ''
    const key = `${it.slot}:${wid}:${wid ? meatOf(it) : 0}:${it.rarity}`
    let o = this.dropRes.items.get(key)
    if (!o) {
      const m = wid ? buildGun(WEAPONS[wid as keyof typeof WEAPONS], 0.42, meatOf(it), it.rarity).group : itemMesh(it.slot === SLOT_HELM ? 'd_it_helm' : it.slot === SLOT_ARMOR ? 'd_it_armor' : it.slot === SLOT_RING ? 'd_it_ring' : 'd_it_neck', it.rarity)
      // 손 자리(원점)가 아니라 가운데를 축으로 돈다 · 근접 무기는 길어서 줄인다
      const box = new THREE.Box3().setFromObject(m)
      const k = Math.min(1.5, 0.62 / (box.max.z - box.min.z))
      m.scale.multiplyScalar(k)
      m.position.sub(box.getCenter(new THREE.Vector3()).multiplyScalar(k))
      o = new THREE.Group().add(m)
      this.dropRes.items.set(key, o)
    }
    return o.clone()
  }
  private ringPool: Decal[] = []
  private impactPool: THREE.Sprite[] = []
  private lightPool: THREE.PointLight[] = []
  /** 빛 상한으로 잠깐 끈 빛 (다음 프레임 처음에 되살리고 다시 잰다) */
  private capped: THREE.PointLight[] = []
  /** 3D 해상도 배율 (setRenderScale) */
  private renderScale = 1
  private readonly tmpColor = new THREE.Color()
  private readonly tmpV3 = new THREE.Vector3()
  private readonly tmpS3 = new THREE.Vector3()
  private readonly tmpM4 = new THREE.Matrix4()
  private readonly tmpCol = new THREE.Color()
  private readonly tmpV2 = new THREE.Vector2()
  private readonly tmpQ = new THREE.Quaternion()
  private readonly tmpE = new THREE.Euler()
  private texts: WorldText[] = []
  /** 이번 프레임에 놓인 바닥 이름표 (지역 · 아이템 — 겹치면 비킨다) · 그 밑에 그리지 않을 반투명 DOM 자리 */
  private labelRects: UiRect[] = []
  private uiRects: UiRect[] = []
  /** 이번 프레임에 그린 아이템 이름 자리 (펼치기 중 누르면 그 아이템 — dropAt) */
  private dropHits: (UiRect & { id: number })[] = []
  /**
   * 지역을 넘을 때 화면이 툭 바뀌지 않게: 새 지역이 검게(웨이포인트 · 포털은 푸른 빛으로) 시작해 0.45초에 걸쳐 밝아진다
   * (2026-10-08 퀄리티 2차 1단계). 세계 · 이름표만 덮고 HUD 패널은 그 위에 그린다
   */
  private fade = { t: 0, max: 0.45, rgb: '0,0,0' }
  /** 다음 프레임은 색감을 서서히가 아니라 바로 맞춘다 (지역을 막 넘었다) */
  private gradeSnap = true
  private flashes: Flash[] = []
  private rings: Ring[] = []
  private slashes: Slash[] = []
  /** 무기마다 베기 부채꼴 모양 (한 번 만들어 둔다) */
  private slashGeo = new Map<string, THREE.BufferGeometry>()
  private pings: Ping[] = []
  /** 팀 신호 (같은 편이 찍은 "여기"). 지면 마커 + 화면 밖이면 가장자리 화살표 */
  private marks: { x: number; z: number; life: number; max: number; mesh: THREE.Mesh }[] = []
  /** 빠른 감정 표현 말풍선 (플레이어 번호 → 글·끝나는 시각) */
  private emotes = new Map<number, { text: string; until: number; ally?: boolean; shout?: boolean }>()
  /**
   * 괴물 말풍선 (방송 채팅 · 후원 글 — 2026-09-23). 괴물 id → 누가 · 무엇을 · 언제까지 · 마지막으로 그린 자리.
   * 괴물이 죽어도 말풍선은 제 시간까지 그 자리(시체 위)에 남는다 — 사용자: "죽어도 일정 시간은 떠 있도록"
   */
  private says = new Map<number, { nick: string; text: string; until: number; gold: boolean; warn?: boolean; x?: number; z?: number; top?: number }>()
  /** 막 보스 즉사기 경고 (화면 가장자리 붉게 · 가운데 큰 글 — 예고가 끝날 때까지) */
  private ultWarn: { name: string; hint: string; t0: number; until: number } | null = null
  /** 큰 후원 예고 (2026-09-26 방송 개선 2): 가운데에 3 · 2 · 1 과 "○○님의 막 보스!" */
  private donWarn: { title: string; t0: number; until: number } | null = null

  /** 큰 후원 예고를 띄운다 (until 에 일어난다) */
  donCountdown(title: string, until: number): void {
    this.donWarn = { title, t0: performance.now(), until }
  }
  /** 후원 소환 괴물의 이름표: (부른 사람, 후원 번호) → "○○님의" (세션이 넣는다 — 이름은 sim 밖) */
  private summonLabel: ((by: number, seq: number) => string | undefined) | null = null
  /** 이번 프레임에 큰 닉네임을 그린 후원 무리 (drawSay) */
  private sumLead = new Set<string>()

  setSummonLabel(fn: (by: number, seq: number) => string | undefined): void {
    this.summonLabel = fn
    this.hud.d4.summonLabel = fn
  }
  /** 시청자 이름 괴물(2026-09-25 방송 개선 7 — 채팅 "!참여"): 괴물 번호 → 시청자 닉네임 (세션이 넣는다 — 이름은 sim 밖) */
  private viewerLabel: ((id: number) => string | undefined) | null = null

  setViewerLabel(fn: (id: number) => string | undefined): void {
    this.viewerLabel = fn
  }
  /** 시청자 비석 (2026-11-12 — game/stream.ts Tomb): 지금 보는 지역에 남은 이름들 (세션이 넣는다 — 이름은 sim 밖) */
  private tombSource: (() => Tomb[] | undefined) | null = null
  /** 시야 안개가 켜져 있으면 그 반경(sim px) — 비석도 안 보이는 곳에서는 그리지 않는다. 0 = 안개 없음 */
  private fogR = 0

  setTombSource(fn: () => Tomb[] | undefined): void {
    this.tombSource = fn
  }
  /**
   * 채팅 합창 (2026-11-12): 같이 친 시청자들의 "닉네임 글"이 화면을 오른쪽에서 왼쪽으로 가로지른다(탄막) — 괴물들의 말풍선은 세션이 따로 띄운다.
   * 가운데 큰 글로 띄우면 위쪽 배너 · 알림과 겹쳤다. 줄마다 높이가 달라 한곳을 오래 가리지 않는다
   */
  private chorusFx: { nick: string; text: string; t0: number }[] = []

  /** 줄을 더한다 — 합창 중에 끼어든 사람은 뒤이어 떠난다 (줄 사이 0.12초) */
  chorus(text: string, nicks: string[]): void {
    const now = performance.now()
    const t = text.length > 16 ? `${text.slice(0, 15)}…` : text
    const last = this.chorusFx.length > 0 ? this.chorusFx[this.chorusFx.length - 1].t0 : 0
    nicks.forEach((n, i) => this.chorusFx.push({ nick: n.slice(0, 12), text: t, t0: Math.max(now, last + 120) + i * 120 }))
  }

  /** 이 괴물이 지금 화면 안(가장자리 · 아래 HUD 빼고)에 그려지고 있나 */
  isOnScreen(id: number): boolean {
    if (this.hiddenM.has(id)) return false
    const at = this.monsterView.shown.get(id)
    if (!at) return false
    const p = this.worldToScreen(at.x, 1.2, at.z)
    return p.x >= 60 && p.x <= VIEW_W - 60 && p.y >= 80 && p.y <= VIEW_H - 170
  }

  /** 화면 가운데 아래 짧은 알림 (가방이 가득 · 획득 …) */
  notice(text: string, color: string, life?: number, k?: number): void {
    this.hud.notice(text, color, life, k)
  }
  /** 방송 글자 크기 배율 (StreamCfg.textScale — 세션이 넣는다): 시청자 말풍선 · 후원 소환 · 시청자 이름표 */
  sayScale = 1
  private shake = 0
  /** 후원 "화면 흔들림"의 세기 0~1 (걸리면 차오르고 끝나면 빠진다 — updateCamera) */
  private donShake = 0
  /** 손맛 (2026-09-19): 역경직(연출 시간을 잠깐 거의 멈춤) · 카메라 펀치(잠깐 당겨짐) */
  private hitStop = 0
  /**
   * 첫 던전 버벅임 (2026-09-23 사용자: "최초 던전 입장 시 버벅인다 — 처음엔 야영지니까 그동안 나눠서 받거나 그려 둬").
   * 지역에 들어서는 프레임에 몰리던 일 셋을 마을에서 나눠 끝낸다:
   *   ① 다음 지역의 3D 세계 · 시야 덮개 만들기(바닥 텍스처 2016×1488 을 캔버스에 그리기) → `prebuildStep`
   *   ② 그 텍스처를 GPU 로 올리고 재질 셰이더를 컴파일하기 → `prepStep`
   *   ③ **점광원 수가 바뀌면 모든 재질의 셰이더를 다시 컴파일한다**(three 는 빛 수가 셰이더에 박힌다). 마을은 횃불 빛 6 개,
   *      들판은 0 개라 들어서는 순간 화면의 모든 재질이 다시 컴파일됐고, 첫 싸움에서 드랍 · 구슬 · 투사체 빛이 늘 때마다
   *      처음 보는 빛 수가 나와 또 컴파일됐다. → 빛 수를 늘 lightCount 로 맞추고(`padLights`) 마을에서 미리 컴파일한다.
   * v0.43.1 (사용자: "야영지에서도 몇 초 후 약간 버벅인다 — 컴파일에 제한을 둬서 천천히 나눠서"): 한 걸음을 더 잘게 —
   *   바닥은 6 줄씩 · 셰이더는 **새로 만드는 것 하나씩, 다 될 때까지 기다렸다가** 다음 · 텍스처 올리기도 한 걸음에 하나.
   *   컴파일은 본 장면이 아니라 빛만 둔 컴파일 전용 장면(`warmScene`)에 대고 한다 — 본 장면에 대고 하면 그때마다
   *   본 장면의 빛 상태가 바뀌어 화면의 모든 재질이 셰이더를 다시 골랐다.
   */
  private prebuilt = new Map<GameMap, { world: World3D; vision: Vision; bright: boolean }>()
  /** 만드는 중인 지역 (한 걸음씩 — prebuildGen) */
  private prebuilding = new Map<GameMap, { bright: boolean; gen: Generator<void, void> }>()
  /** 빛 수 맞추기용 빈 점광원 (세기 0 · 멀리) */
  private lightPads: THREE.PointLight[] = []
  /** 지금 맞춰 둔 점광원 수 (padLights) */
  private lightSlots = 0
  /** InstancedMesh 몫 그림자 깊이 재질 (instanceColor 없음 · 있음) — splitDepth */
  private readonly instDepth = [new THREE.MeshDepthMaterial(), new THREE.MeshDepthMaterial()]
  /** 컴파일 전용 장면: 반구광 · 해(그림자) · 빈 점광원 LIGHT_MAX 개. 본 장면과 빛 종류 · 수만 같게 맞춘다 */
  private warmScene = new THREE.Scene()
  private warmPads: THREE.PointLight[] = []
  /** 준비 작업 줄 (마을에서 prepStep 이 한 걸음씩): 텍스처 올리기 · 셰이더 컴파일(대상 × 빛 수) · 할 일 */
  private prepJobs: ({ t: 'tex'; tex: THREE.Texture } | { t: 'warm'; obj: THREE.Object3D; n: number; k: string } | { t: 'run'; run: () => void })[] = []
  /** 이미 줄 세운 것 (재질 · 대상 모양 · 빛 수) — 같은 셰이더를 두 번 부르지 않게 */
  private warmKeys = new Set<string>()
  /** GPU 에 올린 텍스처 → 마지막으로 쓴 지역 차례 (areaJob — sweepTextures) */
  private texUsed = new Map<THREE.Texture, number>()
  /** 새로 만든 셰이더가 다 될 때까지(이 시각까지) 다음 컴파일을 미룬다 — 다 됐다는 소식이 안 와도 3초면 넘어간다 */
  private warmUntil = 0
  /** 데우기에서 새로 만들어 컴파일 중인 셰이더 수 — 덮개 동안은 WARM_PAR 개까지 함께 (병렬 컴파일이 될 때) */
  private warmBusy = 0
  /** 버린 지역의 물체 · 텍스처 (줄에 남은 그 일은 건너뛴다 — 버린 텍스처를 올리면 GPU 메모리가 샌다) */
  private gone = new WeakSet<object>()
  private sceneQueued = false
  /** 모델을 미리 받아 둔 막 (-1 = 아직) */
  private prefetchedAct = -1
  private punch = 0
  /** 바닥 핏자국 (인스턴스 — 오래된 것부터 덮어쓴다) */
  private blood: BloodDecals | null = null
  /** 보스 등장 장면 (2026-10-08 퀄리티 5단계): 카메라가 보스 쪽으로 잠깐 다가갔다 돌아온다 (월드 자리 · 지난 초) */
  private bossCut: { x: number; z: number; t: number } | null = null
  /** 등장 배너가 걷히면 "보스는 먼저 공격하기 전에는…" 알림을 띄운다 · 배너를 띄운 때(렌더러 시계) */
  private bossTip = false
  private bossIntroAt = -99
  /** 느린 화면 (보스 처치 — 연출만 느려진다, 판은 그대로) 남은 초 */
  private slowMo = 0
  /** 연속 처치 (2026-10-08 손맛): 2.5초 안에 다음을 잡으면 이어진다 — HUD 숫자 · 처치음 높이 */
  private combo = 0
  private comboAt = -99
  /** 내 총구 빛 · 근접 멈칫을 너무 자주 켜지 않게 (초) */
  private lastMuzzle = -99
  /** 큰 먼지 구름을 마지막으로 피운 때 (탄이 막힌 자리 — 연사가 화면을 덮지 않게) */
  private lastDust = -99
  private lastMeleeStop = -99
  private lastCritStop = -99
  /** 반동: 카메라가 조준 반대쪽으로 밀렸다가 돌아온다 (월드 단위 — 2026-10-08 부터 모든 총, 무기마다 세기) */
  private kick = 0
  private kickDir = 0
  /** 저격 조준경 섬광 (0~1). 스코프 안에서는 총구 화염이 안 보여 쐈는지도 몰랐다(제보) */
  private scopeFlash = 0
  private camTarget = new THREE.Vector3()
  private camDist = FOLLOW_DIST
  /** GPU 상태 (확인용 — __bd.gpu(): 컴파일된 셰이더 · 지오메트리 · 텍스처 수). 첫 던전 버벅임을 재는 데 쓴다 */
  gpuInfo(): { programs: number; geometries: number; textures: number; calls: number; tris: number } {
    const i = this.gl.info
    return { programs: this.gl.info.programs?.length ?? 0, geometries: i.memory.geometries, textures: i.memory.textures, calls: i.render.calls, tris: i.render.triangles }
  }

  /** 확인용 카메라 당김 (__bd.zoom — 모델 모습 보기) */
  private debugZoom = 1
  private camInit = false
  private t = 0
  /** 괴물 탄 궤적을 마지막으로 남긴 때 (this.t) */
  private shotTrailT = 0
  private lastDt = 0.016
  private dpr = 1
  /**
   * 탄 = 빛줄기(덕코프식). 예전에는 구슬 + 짧은 막대라 끝에 동그란 알갱이가 보였다(2026-09-05 제보).
   * 머리는 밝고 꼬리로 갈수록 사라지는 띠 하나. 바닥과 나란한 판 + 세로 판을 겹쳐 어느 각도에서도 보인다.
   */
  private streakGeo = new THREE.PlaneGeometry(1, 1)
  private streakTex = makeStreakTexture()
  private slashTex = makeSlashTexture(true)
  private trailTex = makeSlashTexture(false)
  private glowTex = makeGlowTexture()
  // ☀ 밝은 바닥에서는 더하기 빛이 하얗게 묻힌다 → 보통 섞기 + 진한 색 (2026-11-12 — 꼬리만 그랬고 탄 머리는 그대로 묻혔다).
  // 무기마다 탄이 다르게: 레일건 = 푸른 빛줄 · 석궁 = 짧은 나무 화살 · 유탄 = 굵은 덩이 · 화염 = 붉은 불길
  // 꼬리(tracer): 🌙 는 더하기 빛이라 옅기(0.55)를 색에 곱해 둔다
  private streakCols = this.bright
    ? {
        default: new THREE.Color(0xff8a1a), sniper: new THREE.Color(0xe8452a), shotgun: new THREE.Color(0xff6a2a),
        rail: new THREE.Color(0x1aa8ff), bolt: new THREE.Color(0x7a4a20), boom: new THREE.Color(0x3a6a1a), flame: new THREE.Color(0xff5a1a),
        tracer: null,
      }
    : {
        default: new THREE.Color(0xffe28a), sniper: new THREE.Color(0xffffff), shotgun: new THREE.Color(0xffb060),
        rail: new THREE.Color(0x6adcff), bolt: new THREE.Color(0xe8d8b0), boom: new THREE.Color(0xb8e060), flame: new THREE.Color(0xff8a3a),
        tracer: new THREE.Color(0xffc070).multiplyScalar(0.55),
      }
  /** 🌙 모난 살점 · 돌 조각 · ☀ 네모 색종이 */
  private particleGeo: THREE.BufferGeometry = this.bright ? new THREE.BoxGeometry(0.1, 0.1, 0.1) : new THREE.DodecahedronGeometry(0.055, 0).scale(1.3, 0.7, 0.9)
  private raycaster = new THREE.Raycaster()
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)

  map: GameMap

  constructor(
    readonly container: HTMLElement,
    map: GameMap,
    /**
     * 🌙 ↔ ☀ 를 바꿀 때의 앞 렌더러: 그 GL 맥락을 넘겨받는다 — 새 맥락이면 셰이더 캐시가 비어 첫 판처럼 모두 다시 컴파일해 덮개가 6 ~ 9초였다(2026-10-23 계측).
     * 앞 렌더러의 재질은 이 렌더러의 덮개가 걷힐 때 치운다 — 먼저 치우면 쓰는 재질이 없어진 셰이더를 three 가 지운다
     */
    prev?: Renderer3D,
    /** 앞 렌더러가 계속 그리는 동안 뒤에서 준비한다 (bgStep → front) */
    behind = false,
  ) {
    this.map = map
    this.monsterView = prev?.spare ?? new MonsterView()
    if (prev) {
      prev.spare = undefined
      this.canvas = prev.canvas
      this.renderScale = prev.renderScale
      if (!behind) prev.hud.canvas.remove()
      this.retired = prev
    } else {
      this.canvas = document.createElement('canvas')
      this.canvas.className = 'gl'
    }
    const hudCanvas = document.createElement('canvas')
    hudCanvas.className = 'hud'
    if (!behind) container.append(this.canvas, hudCanvas)
    this.hud = new Hud(hudCanvas)

    this.gl =
      prev?.gl ??
      new THREE.WebGLRenderer({
        canvas: this.canvas,
        // 가장자리는 후처리가 다듬는다. 켜 두면 후처리를 끄는 단계(2 ~)가 MSAA 값 때문에 도로 무거워졌다 (2026-12-23 계측 1.7 → 2.9ms)
        antialias: false,
        // 스텐실: 가려진 캐릭터 윤곽이 제 몸 · 다른 캐릭터 위에 그려지지 않게 (character3d enableXray)
        stencil: true,
        powerPreference: 'high-performance',
        // 스크린샷을 뜰 때만 켠다(기본은 성능 우선). 주소 뒤 ?shot=1
        preserveDrawingBuffer: typeof location !== 'undefined' && location.search.includes('shot=1'),
      })
    // 셰이더 오류 확인은 개발 · 화면 시험(?shot=1 — tools/uitest.mjs 가 빌드한 판에서 콘솔의 셰이더 오류를 잡는다)에서만 (2026-11-12):
    // 켜 두면 처음 쓰는 셰이더마다 컴파일 로그를 동기로 물어 10 ~ 35ms 멈추고, 락스텝이라 모두가 기다린다
    // 계측용 `?shot=1&nocheck=1`: 계측 훅(__session)은 쓰되 확인은 배포판처럼 끈다 (2026-11-13 난입 순간 방장 막힘을 빌드한 판에서 다시 잼)
    this.gl.debug.checkShaderErrors = (import.meta.env.DEV || (typeof location !== 'undefined' && location.search.includes('shot=1'))) && !location.search.includes('nocheck=1')
    this.gl.shadowMap.enabled = detail.rich
    this.gl.outputColorSpace = THREE.SRGBColorSpace
    // 캐릭터가 무기 · 장식을 바꿔 낄 때 옛 재질은 도는 컴파일이 끝난 뒤에 지운다 (character3d setRigDisposer)
    this.takeRigs()
    // ☀ 은 Neutral — ACES 는 파스텔 · 흰색을 회색 쪽으로 바래게 했다(2026-10-17 그래픽 개편 A). Neutral 은 같은 노출에서 어두워 노출을 올린다
    this.tone = this.bright ? [THREE.NeutralToneMapping, 1.2] : [THREE.ACESFilmicToneMapping, 1.05]
    this.useTone()
    this.post = new PostFx(this.gl)

    this.camera = new THREE.PerspectiveCamera(BASE_FOV, VIEW_W / VIEW_H, 0.5, 140)
    this.setAir(map)
    if (this.sky) this.scene.add(this.sky.mesh)
    const pre = prev?.takePrebuilt(map, this.bright)
    this.world = pre?.world ?? buildWorld(map)
    fogStructures(this.world.group)
    this.scene.add(this.world.group)
    this.vision = pre?.vision ?? new Vision(map)
    this.scene.add(this.vision.group)
    this.scene.add(this.monsterView.group)
    // 거대한 막 보스의 걸음마다 발밑 먼지 (2026-11-13 2차 — 4배 몸이 소리 없이 미끄러지듯 걸었다 · 연기 묶음이라 그리기 호출은 그대로)
    this.monsterView.onStep = (x, z, size, n) => {
      const side = n % 2 === 0 ? 1 : -1
      const col = this.bright ? 0xf4e6c8 : 0x5a5248
      for (let k = 0; k < 5; k++) {
        const a = Math.random() * Math.PI * 2
        const r = size * (0.12 + Math.random() * 0.1)
        this.spawnPuff(x + Math.cos(a) * r + side * size * 0.08, 0.15, z + Math.sin(a) * r, Math.cos(a) * 0.012, 0.008 + Math.random() * 0.006, Math.sin(a) * 0.012, 0.7 + Math.random() * 0.3, col, size * 0.22, this.bright ? 0.4 : 0.3)
      }
    }
    // 구운 실사 모델: 텍스처 올리기 · 셰이더 컴파일을 줄 세우고, 다 되면 보이게 한다(show — 그때 모양 키 텍스처를 만든다).
    // 마을이 아니면 줄이 돌지 않지만, 그 괴물이 화면에 나오면 monsters3d 가 바로 보이게 한다 (2026-09-20 · 09-23)
    this.monsterView.setWarm(
      (objs, show) => {
        for (const o of objs) this.queueWarm(o)
        this.prepJobs.push({ t: 'run', run: show })
      },
      (objs) =>
        // 빛 수를 맞춘 뒤에(afterPad) 컴파일한다 — 이 콜백은 그리기 도중(padLights 앞)에 불려, 그 프레임에 켜지고 꺼진 빛 때문에
        // 어중간한 빛 수로 컴파일하고는 보이는 프레임에 다시 만들며 멈췄다 (2026-11-12 계측: 직행 첫 싸움 30 ~ 120ms 다섯 번)
        new Promise<void>((res) =>
          this.afterPad.push(() => {
            // 숨겨 둔 모델도 컴파일되게 그 순간만 보이게 (compile 은 보이는 것만 훑는다 — 부르는 동안 동기로 훑고 끝난다)
            const was = objs.map((o) => o.visible)
            for (const o of objs) o.visible = true
            const jobs = objs.map((o) => this.compileAsync(o, this.scene))
            objs.forEach((o, i) => (o.visible = was[i]))
            // 이 모델은 지금 빛 수로만 컴파일된다 — 다른 빛 단계는 갈 때 다시 컴파일하게 (stageReady)
            this.stageOk.clear()
            void Promise.all(jobs).then(() => res())
          }),
        ),
    )
    this.partMesh = new THREE.InstancedMesh(this.particleGeo, this.bright ? new THREE.MeshBasicMaterial() : new THREE.MeshStandardMaterial({ roughness: 0.35, flatShading: true }), PART_MAX)
    this.partMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(PART_MAX * 3), 3)
    this.partMesh.count = 0
    this.partMesh.frustumCulled = false
    this.scene.add(this.partMesh)
    // ☀ 밝은 바닥에서는 더하기 빛이 하얗게 묻힌다 → 보통 섞기 + 진한 색 (streakCols)
    this.shotInst = new THREE.InstancedMesh(this.streakGeo, this.streakMat(0xffffff, this.bright), SHOT_INST)
    this.shotInst.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(SHOT_INST * 3), 3)
    this.shotInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.shotInst.count = 0
    this.shotInst.visible = false
    this.shotInst.frustumCulled = false
    // 연기 · 빛 알갱이(5 · 6)보다는 먼저 — 묶음은 깊이 정렬이 원점 기준이라 순서를 못박는다
    this.shotInst.renderOrder = 4
    this.shotObj.rotation.order = 'YZX'
    this.scene.add(this.shotInst)
    this.glow = new SpriteFx(900, true)
    this.puff = new SpriteFx(360, false)
    this.scene.add(this.puff.mesh, this.glow.mesh)
    this.ambient = new AmbientFx(ambientFor(0, false, this.bright))
    this.scene.add(this.ambient.points)
    this.skillFx = new SkillFx(this.scene, {
      glow: (x, y, z, vx, vy, vz, life, color, size) => this.spawnGlow(x, y, z, vx, vy, vz, life, color, size),
      puff: (x, y, z, vx, vy, vz, life, color, size, alpha) => this.spawnPuff(x, y, z, vx, vy, vz, life, color, size, alpha),
      impact: (x, y, z, color, size) => this.spawnImpact(x, y, z, color, size),
      light: (x, y, z, color, intensity, dist, life) => {
        const l = this.takeLight(color, intensity, dist, 1.5)
        l.position.set(x, y, z)
        this.flashes.push({ light: l, life })
      },
      // 2026-10-08 사용자: "맵 흔들림이 멀미 날 정도 — 너무 자주 · 너무 심하다" → 스킬 연출의 흔들림은 절반
      shake: (k) => (this.shake = Math.max(this.shake, k * 0.5)),
    })
    this.quarks = new QuarksFx(this.bright)
    this.scene.add(this.quarks.group)
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffcf9a, 0, 10, 1.4)
      l.visible = false
      this.lanterns.push(l)
      this.scene.add(l)
    }
    this.giantLight.visible = false
    this.scene.add(this.giantLight)
    const pad = (): THREE.PointLight => {
      const l = new THREE.PointLight(0x000000, 0, 0.01, 2)
      l.position.set(0, -60, 0)
      l.visible = false
      l.userData.pad = true
      return l
    }
    // 빈 빛: 내려갈 단계의 컴파일을 기다리는 동안(stageReady) 16 → 4 처럼 여러 단계를 채워야 한다 — 모자라면 어중간한 빛 수의 셰이더를 새로 만든다
    for (let i = 0; i < LIGHT_MAX; i++) {
      const l = pad()
      this.lightPads.push(l)
      this.scene.add(l)
    }
    // 컴파일 전용 장면: 세계(buildWorld)와 같은 반구광 하나 · 그림자 드리우는 해 하나 + 점광원
    const wsun = new THREE.DirectionalLight(0xffffff, 1)
    wsun.castShadow = true
    this.warmScene.add(new THREE.HemisphereLight(0xffffff, 0x000000, 1), wsun)
    for (let i = 0; i < LIGHT_MAX; i++) {
      const l = pad()
      this.warmPads.push(l)
      this.warmScene.add(l)
    }
    this.splitDepth(this.scene)
    this.resize()
    if (behind) prev?.useTone()
  }

  /** 색조는 GL 맥락의 값이라, 두 렌더러가 하나를 같이 쓰는 동안(bgStep)에는 그릴 때마다 제 것으로 맞춘다 */
  private readonly tone: [THREE.ToneMapping, number]
  private useTone(): void {
    ;[this.gl.toneMapping, this.gl.toneMappingExposure] = this.tone
  }
  /** 캐릭터의 옛 재질은 도는 컴파일이 끝난 뒤에 지운다 — 두 렌더러가 같이 있는 동안에는 둘 다 */
  private takeRigs(): void {
    setRigDisposer((f) => (this.retired ? this.retired.afterCompiles(() => this.afterCompiles(f)) : this.afterCompiles(f)))
  }

  /**
   * 그림자 깊이 재질을 InstancedMesh 몫으로 따로 둔다 (2026-10-22 최적화): three 는 그림자를 드리우는 것 모두에 깊이 재질 하나를 쓰는데,
   * InstancedMesh(소품 · 괴물)와 보통 Mesh(캐릭터)가 섞여 그 재질의 셰이더가 프레임마다 몇 번씩 바뀌었다(getProgram).
   * 잘라 내는 그림(alphaTest · alphaMap)은 three 가 재질마다 따로 만들므로 건드리지 않는다
   */
  private splitDepth(root: THREE.Object3D): void {
    root.traverse((o) => {
      const m = o as THREE.InstancedMesh
      if (!m.isInstancedMesh || !m.castShadow || m.customDepthMaterial || Array.isArray(m.material)) return
      const mat = m.material as THREE.MeshStandardMaterial
      if (mat.alphaTest > 0 || mat.alphaMap || mat.displacementMap || mat.alphaToCoverage) return
      m.customDepthMaterial = this.instDepth[m.instanceColor ? 1 : 0]
    })
  }

  /** 팀 신호를 찍는다 (sim 밖이라 결정론과 무관하다) */
  addMark(x: number, y: number): void {
    const geo = new THREE.RingGeometry(0.5, 0.72, 24)
    const mat = new THREE.MeshBasicMaterial({ color: 0x7ee0a0, transparent: true, opacity: 0.95, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, depthTest: false })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(x * U, 0.06, y * U)
    mesh.renderOrder = 5
    this.scene.add(mesh)
    this.marks.push({ x: x * U, z: y * U, life: 6, max: 6, mesh })
    if (this.marks.length > 4) {
      const old = this.marks.shift()!
      this.scene.remove(old.mesh)
    }
  }

  /** 빠른 감정 표현: 머리 위 말풍선 2.2초 */
  showEmote(i: number, id: number): void {
    const text = EMOTES[id]
    if (!text) return
    this.emotes.set(i, { text, until: performance.now() + 2200 })
  }

  /**
   * 스킬 외침 (core/skills.ts skillShout): 머리 위 말풍선 — 스킬명만이면 1.5초, 우리 편을 부르는 말이면 초록으로 2.8초.
   * 채팅 말풍선이 떠 있으면 덮지 않는다 (사람이 쓴 글이 먼저)
   */
  showShout(i: number, text: string, ally: boolean): void {
    const cur = this.emotes.get(i)
    const now = performance.now()
    if (cur && cur.until > now && !cur.shout) return
    this.emotes.set(i, { text, until: now + (ally ? 2800 : 1500), ally, shout: true })
  }

  /** 채팅 말풍선: 머리 위에 받은 글 (길면 줄여서) · 글 길이에 따라 3~6초 */
  showSay(i: number, text: string): void {
    const t = text.length > 26 ? `${text.slice(0, 25)}…` : text
    this.emotes.set(i, { text: t, until: performance.now() + Math.min(6000, 3000 + text.length * 60) })
  }

  /**
   * 괴물이 말한다 (방송 채팅 · 후원 글): 머리 위 말풍선에 닉네임과 글. 길면 줄인다. 글 길이만큼 3.5~7초.
   * gold = 후원 글 (금빛 테두리)
   */
  monsterSay(id: number, nick: string, text: string, gold = false, warn = false, ms = 0): void {
    const t = text.length > 30 ? `${text.slice(0, 29)}…` : text
    this.says.set(id, { nick: nick.slice(0, 12), text: t, until: performance.now() + (ms || Math.min(8000, 4500 + text.length * 90)), gold, warn })
  }

  /**
   * 말할 괴물 고르기: 지금 화면에 보이는(시야 안 · 화면 안) 산 괴물 중 말하고 있지 않은 것 하나를 아무렇게나. 없으면 -1.
   * 화면 가운데(내 캐릭터)에 가까울수록 잘 뽑힌다 — 멀리 구석에서 말하면 못 읽는다
   */
  pickSpeaker(curr: GameState): number {
    const now = performance.now()
    let best = -1
    let bestScore = -Infinity
    for (const m of curr.monsters) {
      if (m.hp <= 0 || this.hiddenM.has(m.id)) continue
      const s = this.says.get(m.id)
      if (s && s.until > now) continue
      const at = this.monsterView.shown.get(m.id)
      if (!at) continue
      const p = this.worldToScreen(at.x, 1.2, at.z)
      if (p.x < 40 || p.x > VIEW_W - 40 || p.y < 60 || p.y > VIEW_H - 150) continue
      const d = Math.hypot(p.x - VIEW_W / 2, p.y - VIEW_H / 2)
      const score = Math.random() * 400 - d
      if (score > bestScore) {
        bestScore = score
        best = m.id
      }
    }
    return best
  }

  /** 화면 위쪽 큰 배너 (지역 이름) */
  banner(title: string, sub: string, color?: string): void {
    this.hud.banner(title, sub, color)
  }

  /** 지역의 공기: 배경 · 안개 · 주변광 (HD 지역은 하늘빛을 구운 IBL — 재질이 비춘다) */
  private setAir(map: GameMap): void {
    const hd = hdLook(map.id, this.bright)
    this.scene.background = new THREE.Color(hd.fog.color)
    this.scene.fog = new THREE.Fog(hd.fog.color, 26, hd.fog.far)
    this.sky?.setAir(hd.env, hd.fog.color, !!hd.indoor)
    this.scene.environment = this.warmScene.environment = envFor(this.gl, hd.env)
  }

  /** 장면에서 빼고 제 도형 · 제가 그린 그림을 지운다 (같이 쓰는 것은 userData.sharedGeo · 재질은 셰이더가 지워지지 않게 둔다) */
  private drop(o: THREE.Object3D): void {
    this.scene.remove(o)
    this.markGone(o)
    this.afterCompiles(() =>
      o.traverse((c) => {
        if (!(c instanceof THREE.Mesh)) return
        if (!c.userData.sharedGeo) c.geometry.dispose()
        const map = (c.material as THREE.MeshBasicMaterial).map
        if (map instanceof THREE.CanvasTexture) map.dispose()
      }),
    )
  }

  private bloodLayer(): BloodDecals {
    if (!this.blood) {
      this.blood = new BloodDecals()
      this.scene.add(this.blood.mesh)
    }
    return this.blood
  }

  /** 새 판(새 맵)으로 교체 */
  setMap(map: GameMap): void {
    this.nav = null // 떠나온 지역의 길
    this.emotes.clear()
    this.says.clear()
    // 핏자국 · 시체는 떠나온 지역 것 — 새 지역 바닥에 남지 않게.
    // 핏자국 묶음은 여기서 장면에 넣는다 — 덮개 동안 셰이더를 데우게 (2026-10-23: 첫 타격 때 만들어 첫 싸움에서 100 ~ 330ms 멈췄다)
    this.bloodLayer().clear()
    this.monsterView.clearCorpses()
    this.hud.clearNotices()
    this.skillFx?.clear()
    for (const g of this.portalMeshes.values()) this.drop(g)
    this.portalMeshes.clear()
    for (const g of this.objMeshes.values()) this.drop(g)
    this.objMeshes.clear()
    this.bulletFrom.clear() // 새 판은 탄 번호를 1부터 다시 센다
    this.scene.remove(this.world.group)
    this.scene.remove(this.vision.group)
    const old = [this.world, this.vision]
    for (const d of old) this.markGone(d.group)
    this.afterCompiles(() => old.forEach((d) => d.dispose()))
    this.map = map
    // 만들다 만 것이면 남은 걸음을 지금 끝낸다 (한 일은 그대로 쓴다)
    const job = this.prebuilding.get(map)
    if (job?.bright === this.bright) for (let r = job.gen.next(); !r.done; r = job.gen.next());
    this.prebuilding.clear()
    const pre = this.takePrebuilt(map, this.bright)
    this.world = pre ? pre.world : buildWorld(map)
    fogStructures(this.world.group)
    this.scene.add(this.world.group)
    this.vision = pre ? pre.vision : new Vision(map)
    this.scene.add(this.vision.group)
    // 남은 것은 떠나온 지역의 이웃이었다 — 새 지역에서 필요한 것은 다시 만든다 (GPU 메모리)
    for (const p of this.prebuilt.values()) this.dropPrebuilt(p)
    this.prebuilt.clear()
    this.setAir(map)
    this.miniCanvas = null
    this.bagShown.clear()
    for (const g of this.globeMeshes.values()) this.scene.remove(g)
    this.globeMeshes.clear()
    this.camInit = false
    this.fade = { t: 0.45, max: 0.45, rgb: '0,0,0' }
    // 새 지역은 그 지역 색감으로 바로 (페이드 동안 바뀐다)
    this.gradeSnap = true
    // 새 지역의 셰이더를 **페이드 동안 비동기로** 컴파일한다 — 미리 만들지 못한 지역(던전에서 곧장 넘어온 곳)은 첫 장면에서 셰이더 십여 개를
    // 한꺼번에 컴파일해 1초 넘게 멈췄다(2026-10-08 계측: gl.render 1188ms · 프로그램 97 → 110). 끝날 때까지(늦어도 2.5초) 3D 를 그리지 않고 어둡게 둔다
    const area = ++this.areaJob
    this.fpsPrep = 'none'
    this.areaCompiling = true
    // 컴파일이 끝나도 바로 걷지 않는다: 텍스처를 올리고 몇 장을 덮개 뒤에서 그려 본 뒤 매끄러우면 걷는다 (areaHold — 2026-10-17 사용자:
    // "처음 던전에 들어갔을 때 버벅거림 — 렌더링하는 데 시간이 필요하면 페이드나 로딩 화면으로 안 느껴지게")
    this.areaHold = true
    this.holdAt = performance.now()
    this.holdTex = false
    this.warmGood = 0
    this.holdAvg = 0
    const done = () => {
      if (this.areaJob !== area) return
      this.areaCompiling = false
      // 망이 느려 모형을 늦게 받았어도 데울 틈은 남긴다 — 들어선 때부터 재면 덮개가 준비 없이 걷혀 첫 장면이 1초 멈췄다 (2026-12-23 브라우저 넷 계측)
      this.holdEnd = performance.now() + HOLD_MAX
    }
    this.splitDepth(this.scene)
    this.stageOk.clear()
    this.padLights(true)
    const wait = Promise.all([this.compileAsync(this.scene, this.scene), this.world.ready])
    void Promise.race([wait, new Promise((r) => setTimeout(r, 8000))]).then(done, done)
  }

  /** 덮개를 걷는다 */
  private endHold(): void {
    this.areaHold = false
    this.sweepTextures()
    const old = this.retired
    this.retired = undefined
    if (old) this.release(old)
  }

  /** 다른 렌더러를 치운다 (바꾸기 전 모드 · 준비하다 그만둔 모드) — 이 렌더러가 안 쓰는 것만 (모드를 바꿀 때마다 도형이 30개씩 남았다) */
  private release(old: Renderer3D): void {
    old.afterCompiles(() =>
      this.afterCompiles(() => {
        const keep = new Set([this.scene, this.warmScene, ...(this.kit ? [this.kit] : [])].flatMap((r) => [...sceneParts(r)]))
        for (const r of [old.scene, old.warmScene, ...(old.kit ? [old.kit] : [])]) freeScene(r, keep)
        for (const t of old.texUsed.keys()) if (!this.texUsed.has(t)) t.dispose()
      }),
    )
    old.scene.remove(old.monsterView.group)
    this.spare = old.monsterView
    old.dispose(true)
    this.takeRigs()
  }

  /** 잃었던 그래픽 맥락을 되찾은 뒤: 구운 그림 · 데워 둔 셰이더가 모두 사라졌다 — 지역에 다시 들어선 것처럼 덮개 뒤에서 새로 준비한다 (전에는 어두운 채로 3.6초 굳었다) */
  restore(): void {
    envForget(this.gl)
    this.warmKeys.clear()
    this.drawnKeys.clear()
    this.setMap(this.map)
  }

  /** 지금 도는 비동기 셰이더 컴파일 — 그동안 그 재질을 지우면 three 의 컴파일 확인이 죽는다(currentProgram 이 사라져 "isReady" 오류) */
  private compiling = new Set<Promise<unknown>>()
  private compileAsync(o: THREE.Object3D, scene: THREE.Scene): Promise<unknown> {
    // 실제로 그리는 곳(후처리 장면 그림)을 대상으로 컴파일한다 — 화면에 대고 만들면 색공간 · 톤 매핑이 달라 열쇠가 다른 셰이더가 되어,
    // 데워 둔 것을 못 쓰고 첫 싸움에서 다시 만들며 0.7초 멈췄다 (2026-10-23 계측 — ☀ 판)
    const rt = this.gl.getRenderTarget()
    this.gl.setRenderTarget(this.post.target)
    // 늦어도 6초: 컴파일 확인이 죽으면(위 afterCompiles 설명) three 의 약속은 영영 끝나지 않는다 — 그러면 3인칭 준비(fpsPrep) · 미뤄 둔 정리가 다음 지역까지 멈췄다
    const p = Promise.race([this.gl.compileAsync(o, this.camera, scene).catch(() => {}), new Promise((r) => setTimeout(r, 6000))])
    this.gl.setRenderTarget(rt)
    this.compiling.add(p)
    void p.finally(() => this.compiling.delete(p))
    return p
  }
  /**
   * 도는 컴파일이 끝난 뒤에 한다 (2026-10-17: 마을에 들어서자마자 다른 지역으로 가면 앞 지역 · 이웃 지역 재질을 컴파일하는 중에
   * 지워 "Cannot read properties of undefined (reading 'isReady')" 가 났다 — 오류 보고 단추가 떴다)
   */
  private afterCompiles(f: () => void): void {
    // 기다리는 사이 새 컴파일이 시작됐으면 그것도 기다린다 (2026-11-13 난입 계측에서 같은 오류 재현: 준비 줄에 남아 있던 **떠나온 지역**의
    // 시야 · 세계 데우기가 기다리기 시작한 뒤에 돌기 시작해, 앞 컴파일만 끝나면 그 재질을 지웠다 — 난입 여섯 번에 두 번)
    if (this.compiling.size === 0) f()
    else void Promise.allSettled([...this.compiling]).then(() => this.afterCompiles(f))
  }

  /** 치울 묶음: 준비 줄(데우기 · 텍스처 올리기)이 건너뛰게 표시한다 — 곧 지울 재질을 컴파일하거나 지운 텍스처를 다시 올리지 않게 */
  private markGone(g: THREE.Object3D): void {
    g.traverse((o) => {
      this.gone.add(o)
      const mat = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | THREE.MeshLambertMaterial[] | undefined
      for (const m of Array.isArray(mat) ? mat : mat ? [mat] : []) if (m.map && !m.map.userData.shared) this.gone.add(m.map)
    })
  }

  /** 지역에 들어선 뒤 셰이더를 비동기로 컴파일하는 중 (그동안 3D 를 그리지 않는다 — 페이드가 덮는다) */
  private areaCompiling = false
  private areaJob = 0
  /**
   * 컴파일 뒤 덮개를 쥐고 있는 중: 장면의 텍스처를 한 번에 올리고(첫 던전 바닥 그림 1728 × 1296 을 처음 그릴 때 올리느라 0.45초 멈췄다),
   * 남은 준비 줄을 마저 하며 덮개 뒤에서 그려 보다가, 줄이 비고 열 장 잇달아 매끄러우면(늦어도 HOLD_MAX) 걷는다
   * (세 장이면 GPU 쪽에 밀린 일이 덮개가 걷힌 바로 그 장면에 0.1초 멈춤으로 왔다 — 2026-12-23)
   */
  private areaHold = false
  /** 지역을 옮길 때 덮는 그림 · 이름 (없으면 검은 화면 — 투기장) */
  private card: { art: string; title: string; sub: string } | null = null
  /** 들어선 지역의 덮개 그림과 이름을 정한다 · next = 이웃 지역의 맵 (그림을 미리 받는다) */
  areaCard(map: string, title: string, sub: string, next: string[]): void {
    this.card = { art: placeArt(map), title, sub }
    for (const id of next) preloadArt(placeArt(id))
  }

  /** 덮개: 지역 그림 + 이름 + 한 줄 (HUD 위에 — 다 준비되면 스러진다) */
  private drawCard(alpha: number): void {
    const card = this.card
    if (!card || alpha <= 0) return
    const c = this.hud.ctx
    const now = performance.now()
    c.save()
    c.globalAlpha = alpha
    c.fillStyle = '#000'
    c.fillRect(0, 0, VIEW_W, VIEW_H)
    if (drawCover(c, card.art, VIEW_W, VIEW_H, 1.02 + Math.min(0.06, (now - this.holdAt) * 0.00002))) {
      const g = c.createLinearGradient(0, VIEW_H * 0.55, 0, VIEW_H)
      g.addColorStop(0, 'rgba(0,0,0,0)')
      g.addColorStop(1, 'rgba(0,0,0,0.85)')
      c.fillStyle = g
      c.fillRect(0, VIEW_H * 0.55, VIEW_W, VIEW_H * 0.45)
    }
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.shadowColor = 'rgba(0,0,0,0.9)'
    c.shadowBlur = 12
    c.font = '800 42px "Nanum Myeongjo", serif'
    c.fillStyle = '#f6e3b4'
    c.fillText(card.title, VIEW_W / 2, VIEW_H - 118)
    c.font = '500 15px "IBM Plex Sans KR", "Malgun Gothic", sans-serif'
    c.fillStyle = 'rgba(255,240,214,0.88)'
    c.fillText(card.sub, VIEW_W / 2, VIEW_H - 80)
    // 도는 점 셋
    for (let i = 0; i < 3; i++) {
      c.globalAlpha = alpha * (0.25 + 0.75 * Math.max(0, Math.sin(now / 260 - i * 0.9)))
      c.beginPath()
      c.arc(VIEW_W / 2 + (i - 1) * 16, VIEW_H - 48, 3, 0, Math.PI * 2)
      c.fill()
    }
    c.restore()
  }

  /** 덮개만. 그림 한 장을 브라우저에 넘기는 데 느린 PC 는 90ms 가 든다 (2026-12-24 추적: 덮개 14초 중 6초) — 느리면 0.2초에 한 번만 그리고 그 시간에 준비한다 */
  private coverOnly(): void {
    if (this.holdAvg > 0.05 && performance.now() - this.cardAt < 200) return
    this.cardAt = performance.now()
    this.drawCard(1)
  }

  /** 지역을 옮긴 뒤 화면을 덮고 있는 중 (셰이더 컴파일 · 준비) — 세션이 입력에 BTN_LOADING 으로 실어 판에 알린다 */
  get covering(): boolean {
    return this.waiting || this.areaCompiling || this.areaHold
  }
  /** 새 지역을 다른 모드로 짓는 동안: 덮개만 그린다 (session.syncView → 다 되면 front) */
  waiting = false
  wait(): void {
    this.waiting = true
    this.holdAvg = 0
    this.cardAt = 0
    this.holdAt = performance.now()
    this.hud.clearNotices()
  }
  private holdAt = 0
  private holdEnd = 0
  private holdTex = false
  private warmGood = 0
  /**
   * 덮개 뒤의 보통 프레임 간격(초) — 느린 PC 는 매끄러워도 50ms 를 넘으니 그 1.4배까지는 고른 것으로 친다.
   * 가장 짧은 간격에 맞추면 한 장만 빨라도 그 뒤가 모두 "고르지 않음" 이라 HOLD_MAX 6초를 꽉 채웠다 (2026-12-24 계측 — CPU 를 4배 느리게)
   */
  private holdAvg = 0
  /** 덮개 그림을 마지막으로 그린 때 (ms) */
  private cardAt = 0

  /** 덮개를 쥐어야 할 준비가 남았나 */
  private holdNeeds(): boolean {
    return this.prepJobs.length > 0 || this.undrawn.length > 0 || (!!this.lastCurr && this.lastCurr.mode === 'dungeon' && !isTown(this.lastCurr.curArea) && this.monsterView.busy(new Set(this.lastCurr.monsters.map((m) => m.kind))))
  }

  /** 덮개 뒤에서 올릴 그림 (장면의 것 모두 — 이미 올린 것은 three 가 건너뛴다) */
  private holdQueue: THREE.Texture[] = []
  /** 한 몫 올린다. 남았으면 true — 한꺼번에 올리면 느린 PC 는 0.4 ~ 0.9초를 통째로 멈춰 같이 하는 넷이 다 기다렸다 (2026-12-24 계측) */
  private uploadStep(): boolean {
    const t0 = performance.now()
    const budget = Math.min(60, Math.max(16, this.lastDt * 600))
    while (this.holdQueue.length > 0 && performance.now() - t0 < budget) this.gl.initTexture(this.holdQueue.pop()!)
    return this.holdQueue.length > 0
  }
  private sceneTextures(lite: boolean, root: THREE.Object3D = this.scene): Set<THREE.Texture> {
    const seen = new Set<THREE.Texture>()
    const take = (v: unknown) => {
      if (v && (v as THREE.Texture).isTexture) seen.add(v as THREE.Texture)
    }
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined
      for (const mm of Array.isArray(m) ? m : m ? [m] : []) {
        const r = mm as unknown as Record<string, unknown>
        for (const k of lite ? LITE_MAPS : ALL_MAPS) take(r[k])
        const u = (mm as THREE.ShaderMaterial).uniforms
        if (u) for (const k in u) take(u[k].value)
      }
    })
    return seen
  }

  /** 아무 때나 처음 나올 수 있는 효과 · 소품 (warmKit) — 장면에 없어도 그림을 내리지 않는다 */
  private kit?: THREE.Object3D
  /**
   * 오래 안 쓴 텍스처를 GPU 에서 내린다 (2026-12-23 — 모형 그림은 앱이 도는 내내 남아 지역을 다닐수록 1.2 → 2.3GB, 모드를 바꾸면 3GB 까지 쌓였다.
   * 방송 프로그램과 나눠 쓰는 그래픽카드에서 메모리가 모자라면 화면을 통째로 잃는다). 세 지역 넘게 안 나온 것 · 바꾸기 전 모드의 것만 —
   * 그림 자체는 메모리에 있어 다시 쓰면 three 가 도로 올린다(지역에 들어설 때 덮개 뒤에서)
   */
  private sweepTextures(): void {
    for (const root of this.kit ? [this.scene, this.kit] : [this.scene]) for (const t of this.sceneTextures(false, root)) if (!t.isRenderTargetTexture) this.texUsed.set(t, this.areaJob)
    for (const [t, at] of this.texUsed) {
      if (this.areaJob - at < 3) continue
      this.texUsed.delete(t)
      t.dispose()
    }
  }

  /**
   * 다음 지역을 미리 만드는 **한 걸음** (마을에서 — session.idlePrep). 한 일이 있으면 true, 다 만들었으면 false.
   * 걸음: 세계 → 시야 덮개. 텍스처 올리기 · 셰이더 컴파일은 준비 줄(prepJobs)에 세운다.
   */
  prebuildStep(map: GameMap, s: Skin): boolean {
    const bright = s === 'bright'
    if ((map === this.map && bright === this.bright) || this.prebuilt.get(map)?.bright === bright) return false
    let job = this.prebuilding.get(map)
    if (job?.bright !== bright) this.prebuilding.set(map, (job = { bright, gen: this.prebuildGen(map) }))
    // 잔걸음(바닥 섞기 지도)은 한 번에 몇 ms 만큼 몰아서
    const t0 = performance.now()
    let done = false
    try {
      withSkin(s, () => {
        skinMap(map)
        while (!(done = !!job.gen.next().done) && performance.now() - t0 < 3);
      })
    } finally {
      skinMap(map)
    }
    if (done) this.prebuilding.delete(map)
    return true
  }

  private *prebuildGen(map: GameMap): Generator<void, void> {
    const world = yield* buildWorldSteps(map)
    fogStructures(world.group)
    yield
    const vision = new Vision(map)
    const old = this.prebuilt.get(map)
    if (old) this.dropPrebuilt(old)
    const bright = isBright()
    this.prebuilt.set(map, { world, vision, bright })
    // 다른 모드의 것은 그 모드의 렌더러가 데운다
    if (bright !== this.bright) return
    this.queueWarm(world.group)
    this.queueWarm(vision.group)
  }

  private takePrebuilt(map: GameMap, bright: boolean): { world: World3D; vision: Vision } | undefined {
    const p = this.prebuilt.get(map)
    if (p?.bright !== bright) return undefined
    this.prebuilt.delete(map)
    return p
  }

  private dropPrebuilt(p: { world: World3D; vision: Vision }): void {
    for (const g of [p.world.group, p.vision.group]) this.markGone(g)
    this.afterCompiles(() => {
      p.world.dispose()
      p.vision.dispose()
    })
  }

  /**
   * 대상의 텍스처 올리기 · 셰이더 컴파일을 준비 줄에 세운다.
   * 빛을 쓰는 재질(Lambert 등)은 빛 수 단위마다, 빛을 안 쓰는 재질은 한 번(그 뒤로는 빛 수가 바뀌어도 셰이더를 다시 고르지 않는다).
   * 빛 수 순서는 던전에서 흔한 것부터 — 등불(사람마다 하나)만 켜진 4 · 드랍 빛이 는 8 …
   */
  /**
   * 싸움에서 그때그때 생기는 이펙트(고리 · 섬광 · 파편 · 조각 · 떨어진 아이템)의 재질 갈래 견본 — 장면에는 넣지 않고 준비 줄에서 빛 수마다 데운다.
   * three 는 같은 갈래 · 같은 빛 수면 셰이더를 함께 쓰므로, 견본이 있으면 처음 생기는 이펙트가 셰이더를 새로 만들지 않는다
   * (2026-10-23 계측: 첫 싸움에서 이런 재질이 셰이더를 1 ~ 4 개씩 만들며 70 ~ 120ms 멈췄다 — 양면 투명은 뒷면 · 앞면 둘)
   */
  private warmKitGroup: THREE.Group | null = null
  private warmKit(): THREE.Group {
    if (this.warmKitGroup) return this.warmKitGroup
    const g = new THREE.Group()
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    tex.needsUpdate = true
    const plane = new THREE.PlaneGeometry(1, 1)
    // 계측에서 본 갈래만 (하나 만들 때마다 끝나길 기다려 견본이 많으면 덮개가 길어졌다): 양면 투명(뒷면 · 앞면 둘) 그림 없음 · 있음 · 앞면 투명 · 앞면 불투명 · 스프라이트 · 법선 없는 양면 투명
    // 양면 투명은 모두 forceSinglePass(2026-11-12): three 가 뒷면 · 앞면 두 번 그리며 그때마다 셰이더를 다시 골랐다(싸움 중 43 ~ 77회/프레임).
    // 셰이더 열쇠가 달라지므로 견본도 같은 값이어야 한다 — 양면 투명 재질을 새로 만들면 forceSinglePass: true 를 같이 넣을 것
    g.add(new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, forceSinglePass: true, transparent: true })))
    g.add(new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, forceSinglePass: true, transparent: true })))
    g.add(new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ transparent: true })))
    g.add(new THREE.Mesh(plane, new THREE.MeshBasicMaterial()))
    g.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: tex })))
    g.add(decal(DC_CIRCLE, 0xffffff, 0xffffff, false), vortex(0xffffff, 0xffffff, false), beam(0xffffff, false, 1, 1), kitMesh('d_barrel'), kitMesh('d_shrine'), this.skillFx.warm())
    // 떨어지는 것: 처음 떨어질 때 받으면 빈 상자로 보인다 → 미리 받아 둔다
    for (const n of ['gold', 'flask', 'medkit', 'grenade', 'cross', 'helm', 'armor', 'ring', 'neck']) g.add(kitMesh(`d_it_${n}`))
    // 열리는 상자는 속이 보여 양면이다 (hd/props split) — 처음 보는 상자에서 60 ms
    const open = kitMesh('d_barrel')
    open.material = Object.assign((open.material as THREE.MeshStandardMaterial).clone(), { side: THREE.DoubleSide })
    g.add(open)
    // 법선 없는 도형(꼭짓점만 짠 이펙트) — three 는 법선 유무(vertexNormals)로 셰이더를 가른다 (2026-10-23 계측: 덮개 뒤 양면 투명 둘)
    const bare = new THREE.BufferGeometry()
    bare.setAttribute('position', plane.getAttribute('position'))
    g.add(new THREE.Mesh(bare, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, forceSinglePass: true, transparent: true })))
    // 3인칭 끊김 (2026-10-25 계측 — 처음 그릴 때 20 ~ 49ms 씩): ① 쓰러진 캐릭터가 흐려질 때 재질이 투명으로 바뀌면(setRigOpacity) three 는
    // 불투명과 다른 셰이더를 만든다 ② 봇 · 내가 무기를 바꿔 끼면 처음 보는 무기 모양(부품 · 재질 갈래)을 그 자리에서 만들었다 → 견본을 둔다
    const rig = buildCharacter(CHARACTERS.cheolmyeon)
    setRigOpacity(rig, 0.5)
    g.add(rig.root)
    for (const w of Object.values(WEAPONS)) {
      for (let meat = 0; meat < (w.family === 'violin' ? 3 : 1); meat++) g.add(buildGun(w, 0.42, meat).group)
    }
    this.warmKitGroup = g
    return g
  }

  private queueWarm(root: THREE.Object3D): void {
    const warm: { obj: THREE.Object3D; key: string; lit: boolean }[] = []
    root.traverse((o) => {
      const r = o as THREE.Mesh & { isSprite?: boolean; isPoints?: boolean; isLine?: boolean; isInstancedMesh?: boolean; instanceColor?: unknown; morphTexture?: unknown }
      if (!(r.isMesh || r.isSprite || r.isPoints || r.isLine) || !r.material) return
      for (const m of Array.isArray(r.material) ? r.material : [r.material]) {
        const tm = m as THREE.MeshLambertMaterial
        for (const k of detail.lite ? LITE_MAPS : ALL_MAPS) {
          const t = (tm as unknown as Record<string, THREE.Texture | null | undefined>)[k]
          if (!t) continue
          if (!this.texUsed.has(t)) this.prepJobs.push({ t: 'tex', tex: t })
          this.texUsed.set(t, this.areaJob)
        }
        const g = r.geometry
        const shape = `${r.isInstancedMesh ? 1 : 0}${r.instanceColor ? 1 : 0}${r.morphTexture ? 1 : 0}${g?.morphAttributes?.position ? 1 : 0}${g?.attributes?.color ? 1 : 0}${r.receiveShadow ? 1 : 0}${r.isSprite ? 's' : ''}`
        const lit = !!((m as THREE.MeshLambertMaterial).isMeshLambertMaterial || (m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.MeshPhongMaterial).isMeshPhongMaterial || (m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.ShaderMaterial & { lights?: boolean }).lights)
        // 빛을 안 쓰는 재질은 한 번 셰이더를 가지면 끝이다 — 이미 그려진 것은 건너뛴다
        if (!lit && (this.gl.properties.get(m) as { currentProgram?: unknown }).currentProgram) continue
        warm.push({ obj: o, key: `${m.uuid}|${shape}`, lit })
      }
    })
    const n = lightCount(this.bright)
    for (const w of warm) {
      const k = `${w.key}|${n}`
      if (this.warmKeys.has(k)) continue
      this.warmKeys.add(k)
      this.prepJobs.push({ t: 'warm', obj: w.obj, n, k })
    }
  }

  /**
   * 준비 줄 한 걸음 (마을에서 — session.idlePrep). 할 일이 남았으면 true.
   * - 텍스처는 한 걸음에 하나.
   * - 셰이더는 이미 있는 것(캐시)이면 budgetMs 안에서 이어 가고, **새로 만든 것이 하나 나오면 멈춘다** —
   *   그 셰이더가 다 될 때까지(KHR_parallel_shader_compile) 다음 걸음은 쉰다.
   */
  prepStep(budgetMs = 3): boolean {
    if (!this.sceneQueued) {
      // 캐릭터 · 괴물(도형) · 효과 재질은 장면에 있다 — 던전의 빛 수에서도 쓰게 한 번 줄 세운다
      this.sceneQueued = true
      this.queueWarm(this.scene)
      this.queueWarm((this.kit = this.warmKit()))
    }
    const t0 = performance.now()
    if (t0 < this.warmUntil) return true
    const programs = this.gl.info.programs as unknown[] | null
    const p0 = programs?.length ?? 0
    while (this.prepJobs.length > 0) {
      const job = this.prepJobs.shift()!
      if (job.t === 'tex') {
        if (this.gone.has(job.tex)) continue
        this.gl.initTexture(job.tex)
        return true
      }
      if (job.t === 'run') {
        job.run()
        return true
      }
      // 치워진 물체는 건너뛰되 열쇠는 돌려준다 — 같은 재질을 지금 장면의 물체로 다시 데울 수 있게 (2026-10-23: 마을에서 곧장 나가면
      // 미리 지은 세계가 치워지며 12 · 16칸 데우기가 열쇠만 남기고 빠져, 새 지역 재질이 첫 싸움에서 셰이더를 한꺼번에 만들었다)
      if (this.gone.has(job.obj)) {
        this.warmKeys.delete(job.k)
        continue
      }
      this.warmScene.fog = this.scene.fog
      this.warmPads.forEach((l, i) => (l.visible = i < job.n))
      // 자식은 빼고 그 물체 하나만 (그룹이면 아래 것들이 한꺼번에 컴파일된다).
      // 보이게 해서 컴파일한다 — three 의 compile 은 보이는 것만 훑는다(traverseVisible). 숨겨 둔 실사 괴물 모델(보일 때까지 visible=false)은
      // 그래서 데우기에서 늘 빠져, 처음 화면에 나온 장면에서 동기 컴파일로 멈췄다 (2026-10-08 계측)
      const one = Object.create(job.obj) as THREE.Object3D
      one.children = []
      one.visible = true
      const done = this.compileAsync(one, this.warmScene)
      void done.then(() => this.undrawn.push({ one, of: job.obj }))
      if ((programs?.length ?? 0) > p0) {
        // 덮개 뒤에서는 기다리며 하나씩 할 까닭이 없다 — 하나씩이면 🌙 ↔ ☀ · 새 지역 덮개가 셰이더 75개 × 60ms 로 4 ~ 5초였다 (2026-10-23 계측)
        const par = (this.areaHold || this.retired?.waiting) && this.gl.extensions.has('KHR_parallel_shader_compile') ? WARM_PAR : 1
        if (++this.warmBusy >= par) this.warmUntil = t0 + 3000
        void done.finally(() => {
          this.warmBusy--
          this.warmUntil = 0
        })
        return true
      }
      if (performance.now() - t0 > budgetMs) return true
    }
    return false
  }

  /**
   * 데웠지만 아직 그려 보지 않은 것. 셰이더를 링크해 두어도 그래픽 드라이버는 **처음 그릴 때** 파이프라인을 만든다 — GPU 쪽 일이라 CPU 는 놀면서
   * 화면만 멈춘다. 덮개 뒤에서 한 번씩 그려 둔다 (2026-12-23 브라우저 넷 계측: 첫 던전에서 덮개가 걷히고 1초 동안 130 ~ 290 ms 가 서너 번)
   */
  private undrawn: { one: THREE.Object3D; of: THREE.Object3D }[] = []
  private drawnKeys = new Set<string>()

  /** undrawn 을 budgetMs 만큼 그려 본다 (장면 그림을 그리는 곳에 — 곧이어 진짜 장면이 덮는다) */
  private dryDraw(budgetMs: number): void {
    const t0 = performance.now()
    const rt = this.gl.getRenderTarget()
    this.gl.setRenderTarget(this.post.target)
    while (this.undrawn.length > 0 && performance.now() - t0 < budgetMs) {
      const { one, of } = this.undrawn.pop()!
      if (this.gone.has(of)) continue
      const mesh = one as THREE.InstancedMesh
      const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material
      const prog = (this.gl.properties.get(mat) as { currentProgram?: { id: number } }).currentProgram
      const k = `${prog?.id}|${mat.blending}|${mat.side}|${mat.transparent}|${mat.depthWrite}|${mat.depthTest}|${mesh.castShadow}|${Object.keys(mesh.geometry?.attributes ?? {})}`
      if (!prog || this.drawnKeys.has(k)) continue
      this.drawnKeys.add(k)
      one.frustumCulled = false
      if (mesh.isInstancedMesh) mesh.count = 1
      this.warmScene.children.push(one)
      this.gl.render(this.warmScene, this.camera)
      this.warmScene.children.pop()
    }
    this.gl.setRenderTarget(rt)
  }

  /** 장면에서 지금 켜진 점광원 (빈 빛 제외) */
  private realLights(): THREE.PointLight[] {
    const out: THREE.PointLight[] = []
    this.scene.traverseVisible((o) => {
      if ((o as THREE.PointLight).isPointLight && !o.userData.pad) out.push(o as THREE.PointLight)
    })
    return out
  }

  /**
   * 이 지역에서 장면 전체를 그 빛 단계로 컴파일해 둔 단계 (true = 써도 된다 · false = 컴파일 중). 지역이 바뀌면 비운다.
   * 2026-11-12: 싸움 중 처음 뜬 괴물 모델(마을을 안 거친 직행 · 난입 · 후원 소환)과 숨어 있던 재질(몬스터 탄 점)은 그때의 빛 수로만
   * 컴파일돼 있어, 빛 단계가 바뀌는 프레임에 그 자리에서 컴파일하며 100 ~ 250ms 멈췄다(락스텝이라 모두가 기다린다).
   * → 처음 가는 단계는 먼저 비동기로 컴파일하고, 다 될 때까지 지금 단계에 머문다(오를 때는 먼 빛 몇 개가 잠깐 안 켜진다)
   */
  private stageOk = new Map<number, boolean>()
  /** 이번 프레임 빛 수를 맞춘 뒤(padLights)에 할 컴파일 */
  private afterPad: (() => void)[] = []

  /**
   * 빛 단계를 프레임에 나눠 컴파일하는 중 (2026-11-13 난입 계측 — 빌드한 판 · 셰이더 확인 끔): 장면 전체를 한 번에 컴파일하면 셰이더 **만들기**
   * (글 짜기 · 넘기기 — 하나에 7ms 안팎)가 한 프레임에 몰려, 덮개 뒤 데우기가 덜 끝난 PC 에서는 180개 안팎 1.3초를 통째로 멈췄다
   * (그 사람 입력이 끊겨 락스텝의 모두가 기다렸다 — 난입자의 등불이 빛 단계를 올리는 순간). 재질 갈래마다 하나씩, 프레임에 STAGE_MS 만큼만 한다
   */
  private stageJob: (SliceJob & { n: number }) | null = null

  /** 지금 장면의 그릴 것들로 나눠 컴파일할 줄을 만든다 */
  private sliceJob(): SliceJob {
    const objs: THREE.Object3D[] = []
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.material && (m.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite)) objs.push(o)
    })
    return { area: this.areaJob, objs, i: 0, seen: new Set(), fresh: [], doneAt: 0, touched: 0 }
  }

  /**
   * 줄의 물체를 재질 갈래마다 하나씩, 이번 프레임 몫(STAGE_MS)만큼 컴파일한다 — 부르는 쪽이 그 순간만 빛 수 · 화질 설정을 맞춰 놓고 부른다.
   * 다 넘겼고 새로 만든 셰이더가 모두 준비됐으면 true (없으면 곧바로 · 병렬 컴파일이 안 되는 브라우저는 isReady 가 늘 거짓일 수 있어 1.5초면 넘어간다).
   * keepAll = 모든 재질의 "지금 셰이더"를 되돌린다(화질 바꾸기 — 아직 옛 설정으로 그린다) · 아니면 빛을 안 받는 재질만(빛 단계)
   */
  private sliceStep(j: SliceJob, keepAll: boolean): boolean {
    if (j.i < j.objs.length) {
      const t0 = performance.now()
      const programs = this.gl.info.programs as SliceProgram[] | null
      const p0 = programs?.length ?? 0
      // 실제로 그리는 곳(후처리 장면 그림)을 대상으로 — compileAsync 와 같은 까닭(색공간 · 톤 매핑이 다르면 다른 셰이더)
      const rt = this.gl.getRenderTarget()
      this.gl.setRenderTarget(this.post.target)
      type Props = { currentProgram?: unknown; needsLights?: boolean; uniformsList?: unknown; __version?: number; lightsStateVersion?: number }
      // 한 프레임에 새 셰이더는 둘까지 — 만들기는 가볍지만 한꺼번에 넘기면 GPU 쪽 컴파일이 몰려 그리기가 같이 밀렸다(계측 170ms)
      while (j.i < j.objs.length && performance.now() - t0 < STAGE_MS && (programs?.length ?? 0) - p0 < 2) {
        const o = j.objs[j.i++] as THREE.Mesh
        if (this.gone.has(o)) continue
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        // 같은 재질 · 같은 갈래(인스턴스 · 뼈대 · 도형 속성)는 한 번만 — 셰이더 열쇠가 같다
        const kind = `${(o as unknown as THREE.InstancedMesh).isInstancedMesh ? 'i' : ''}${(o as unknown as THREE.SkinnedMesh).isSkinnedMesh ? 's' : ''}${o.isMesh ? '' : o.type}${o.receiveShadow ? 'r' : ''}|${o.geometry ? Object.keys(o.geometry.attributes).join() : ''}|${o.geometry?.morphAttributes?.position ? 'm' : ''}`
        let fresh = false
        for (const m of mats) {
          const k = `${m.uuid}|${kind}`
          if (!j.seen.has(k)) {
            j.seen.add(k)
            fresh = true
          }
        }
        if (!fresh) continue
        // 빛을 안 받는 재질은 빛 수가 바뀌어도 셰이더를 다시 고르지 않는다(three) — compile 이 바꿔 놓은 "지금 셰이더"(아직 링크 중)를 그대로 써서
        // 다음 그리기가 링크를 기다리며 멈췄다(계측 70ms). 쓰던 것으로 되돌린다
        const keep: [Props, unknown][] = []
        // 아직 한 번도 안 그린 재질(숨겨 둔 이펙트 등): 화질 바꾸기에서는 새 설정의 셰이더가 "지금 셰이더"로 남아, 바꾸기 전에 그려지면 옛 설정에
        // 새 설정 셰이더로 그리며 링크를 기다렸다(계측 100ms) → 다음에 그릴 때 그때의 설정으로 다시 고르게 한다
        const never: Props[] = []
        for (const m of mats) {
          const pr = this.gl.properties.get(m) as Props
          if (pr.currentProgram && (keepAll || !pr.needsLights)) keep.push([pr, pr.currentProgram])
          else if (keepAll && !pr.currentProgram) never.push(pr)
        }
        // 자식은 빼고 그 물체 하나만 · 숨겨 둔 것도 (queueWarm 의 데우기와 같게)
        const one = Object.create(o) as THREE.Object3D
        one.children = []
        one.visible = true
        this.gl.compile(one, this.camera, this.scene)
        for (const [pr, prog] of keep) {
          if (pr.currentProgram === prog) continue
          pr.currentProgram = prog
          pr.uniformsList = null
          // 빛 번호표는 새 빛 수의 것으로 남아 있다 — 이 프레임에 곧바로 바뀌면 three 가 "그대로" 로 알고 옛 셰이더(빛 8)에 새 빛 목록(3)을 넣다 죽는다.
          // 단계가 두 번째로 3 → 4 로 내려갈 때마다 나서, 방송 때 판(v2.1.1)은 그 자리에서 그림이 영영 멈췄다 (2026-12-23). 다음에 그릴 때 다시 고르게
          pr.lightsStateVersion = -1
        }
        for (const pr of never) pr.__version = -1
      }
      this.gl.setRenderTarget(rt)
      // three 는 재질의 "지금 셰이더"만 본다 — 그 사이 그리면 옛 셰이더로 돌아가므로, 이번에 새로 생긴 셰이더를 직접 본다
      if (programs && programs.length > p0) j.fresh.push(...programs.slice(p0))
      if (j.i < j.objs.length) return false
      j.doneAt = performance.now()
    }
    if (!(j.fresh.every((q) => q.isReady()) || performance.now() - j.doneAt > 1500)) return false
    // 처음 쓰는 셰이더는 유니폼 · 속성 목록을 GPU 에 묻는다(하나에 10ms 안팎) — 바꾸는 프레임에 몰리지 않게 미리 하나씩 물어 둔다
    // (계측: 스물넷이 한 프레임에 몰려 320ms). three 내부 메서드라 없으면 건너뛴다
    const t1 = performance.now()
    while (j.touched < j.fresh.length && performance.now() - t1 < STAGE_MS) {
      const q = j.fresh[j.touched++]
      if (!q.isReady()) continue
      try {
        q.getUniforms?.()
        q.getAttributes?.()
      } catch {
        /* 링크 실패한 셰이더 — 그릴 때 three 가 알린다 */
      }
    }
    return j.touched >= j.fresh.length
  }

  /** 빛 단계 n 을 지금 써도 되나 — 처음이면 장면을 그 빛 수로 나눠 컴파일하고(real = 지금 켜진 진짜 빛 수), 다 되면 true */
  private stageReady(n: number, real: THREE.PointLight[]): boolean {
    const st = this.stageOk.get(n)
    if (st === true) return true
    // 덮개 뒤 · 시작 전에는 기다릴 까닭이 없다 (그 단계로 장면을 컴파일한다 — setMap · prepareStart)
    if (!this.ready || this.covering) {
      this.stageOk.set(n, true)
      return true
    }
    let j = this.stageJob
    if (st === undefined || !j || j.n !== n || j.area !== this.areaJob) {
      // 하다 만 다른 단계는 다음에 처음부터 (만든 셰이더는 남아 있어 금방 지나간다)
      if (j && j.n !== n && this.stageOk.get(j.n) === false) this.stageOk.delete(j.n)
      j = this.stageJob = { ...this.sliceJob(), n }
      this.stageOk.set(n, false)
    }
    if (!this.atLights(n, real, () => this.sliceStep(j, false))) return false
    this.stageOk.set(n, true)
    this.stageJob = null
    return true
  }

  /** 그 순간만 빛 수를 n 으로 맞추고 f 를 부른다 (compile 은 부르는 동안 동기로 빛 · 재질을 훑는다): 모자라면 빈 빛 · 넘치면 끈다. real = 지금 켜진 진짜 빛 */
  private atLights(n: number, real: THREE.PointLight[], f: () => boolean): boolean {
    const vis = this.lightPads.map((l) => l.visible)
    this.lightPads.forEach((l, i) => (l.visible = i < n - real.length))
    const over = real.slice(n)
    for (const l of over) l.visible = false
    const ok = f()
    this.lightPads.forEach((l, i) => (l.visible = vis[i]))
    for (const l of over) l.visible = true
    return ok
  }

  /**
   * 화질(그림자 · 후처리 · 가벼운 셰이더)을 판 도중에 바꾼다 — 자동 화질이 두 단계 내려가거나 되올라올 때 (2026-11-13 빌드한 판에서 난입을 다시 잼):
   * 바로 바꾸면 장면의 모든 재질이 다음 그리기에서 셰이더를 새로 만들고 링크를 기다려(30개 안팎 × 30 ~ 60ms) 1 ~ 2초를 통째로 멈췄다 —
   * 난입 순간의 "방장 화면 막힘"이 이것이었다(난입의 작은 멈칫 → 자동 화질이 내려감 → 전체 다시 컴파일 · 락스텝이라 모두가 기다린다).
   * 새 설정으로 먼저 나눠 컴파일해 두고(sliceStep) 다 되면 바꾼다. 덮개 뒤 · 시작 전에는 바로
   */
  setQuality(shadows: boolean, post: boolean, lite = false): void {
    post = post && this.post.supported
    if (!this.ready || this.covering) {
      this.qualityJob = null
      this.applyQuality(shadows, post, lite)
      return
    }
    const is = (q: { shadows: boolean; post: boolean; lite: boolean }): boolean => q.shadows === shadows && q.post === post && q.lite === lite
    const now = is({ shadows: this.gl.shadowMap.enabled, post: this.post.enabled, lite: detail.lite })
    if (this.qualityJob ? is(this.qualityJob) : now) return
    this.qualityJob = now ? null : { ...this.sliceJob(), shadows, post, lite }
  }
  private qualityJob: (SliceJob & { shadows: boolean; post: boolean; lite: boolean; tex?: THREE.Texture[] }) | null = null
  private applyQuality(shadows: boolean, post: boolean, lite: boolean): void {
    detail.lite = lite
    this.setShadows(shadows)
    this.setPost(post)
  }
  private lodAt = -9
  /** 화질을 바꾸는 중인가 (새 셰이더를 만드느라 프레임이 길다 — 자동 화질이 이때는 재지 않는다) */
  get qualityBusy(): boolean {
    return !!this.qualityJob || !!this.stageJob
  }
  /** 프레임마다 (빛 수를 맞춘 뒤): 바꿀 화질 설정으로 한 몫 컴파일하고, 다 됐으면 바꾼다 */
  private qualityStep(): void {
    let j = this.qualityJob
    if (!j) return
    // 그사이 지역이 바뀌었으면 새 장면으로 처음부터 (덮개 뒤라면 바로 바꾼다 — 덮개가 컴파일을 가린다)
    if (this.covering) return this.setQuality(j.shadows, j.post, j.lite)
    if (j.area !== this.areaJob) j = this.qualityJob = { ...j, ...this.sliceJob() }
    // 가벼운 단계에서 올라갈 때: 그동안 안 올린 요철 · 거칠기 그림을 한 프레임에 하나씩 먼저 올린다 (한꺼번에면 멈칫한다)
    if (detail.lite && !j.lite) {
      const next = (j.tex ??= [...this.sceneTextures(false)]).pop()
      if (next) return this.gl.initTexture(next)
    }
    const job = j
    const s0 = this.gl.shadowMap.enabled
    const p0 = this.post.enabled
    this.gl.shadowMap.enabled = j.shadows
    this.post.enabled = j.post
    const n = lightCount(this.bright, j.shadows, j.lite)
    const ok = this.atLights(n, this.realLights(), () => this.sliceStep(job, true))
    this.gl.shadowMap.enabled = s0
    this.post.enabled = p0
    if (!ok) return
    this.qualityJob = null
    this.applyQuality(j.shadows, j.post, j.lite)
    // 새 설정의 셰이더는 그 설정의 빛 수로만 만들었다 — 이번 프레임부터 그 수로
    this.stageOk.clear()
    this.stageOk.set(n, true)
    this.padLights()
  }

  /** 켜진 점광원 수를 늘 lightCount 로 맞춘다 (화질이 바뀔 때만 다른 수로 — 그 수의 셰이더를 나눠 만든 뒤에) */
  private padLights(pick = !this.covering): void {
    let lights = this.realLights()
    const want = lightCount(this.bright)
    if (pick && want !== this.lightSlots && (this.lightSlots === 0 || this.stageReady(want, lights))) this.lightSlots = want
    // 넘치면 카메라가 보는 곳에서 먼 것부터 이번 프레임만 끈다 (다음 프레임 draw 처음에 되살린다)
    // 켜진 수는 늘 단계와 같아야 한다 — 어중간한 수(5 · 6 …)는 그 수의 셰이더를 새로 만든다
    const cap = this.lightSlots
    if (lights.length > cap) {
      // 3인칭은 시선 앞(lightRef) — 몸 둘레로 고르면 등 뒤 빛이 앞의 빛보다 먼저 남았다
      const cx = this.lightRef.x
      const cz = this.lightRef.z
      const wp = this.tmpV3
      const dist = new Map<THREE.PointLight, number>()
      for (const l of lights) {
        l.getWorldPosition(wp)
        dist.set(l, (wp.x - cx) ** 2 + (wp.z - cz) ** 2)
      }
      lights = [...lights].sort((a, b) => (dist.get(a) ?? 0) - (dist.get(b) ?? 0))
      for (let i = cap; i < lights.length; i++) {
        lights[i].visible = false
        this.capped.push(lights[i])
      }
    }
    const need = this.lightSlots - Math.min(lights.length, cap)
    for (let i = 0; i < this.lightPads.length; i++) {
      const on = i < need
      if (this.lightPads[i].visible !== on) this.lightPads[i].visible = on
    }
  }

  /**
   * 3D 해상도 배율 (2026-09-23 최적화 — 느린 PC 에서 자동으로 낮춘다 · 설정의 화질). HUD 글씨는 그대로 또렷하다.
   * 1 = 화면 해상도대로. 바뀌면 캔버스 크기를 다시 잡는다.
   */
  setRenderScale(k: number): void {
    const v = Math.max(0.3, Math.min(1, k))
    if (Math.abs(v - this.renderScale) < 0.01) return
    this.renderScale = v
    this.resize()
  }

  get renderScaleValue(): number {
    return this.renderScale
  }

  /**
   * 시작 준비: 지금 장면(마을 · 캐릭터 · NPC · 효과)과 후처리의 셰이더를 **비동기로** 컴파일하고 나서 그리기 시작한다.
   * 한 번 draw 를 지난 뒤(물체가 다 만들어진 뒤) 부른다. 늦어도 20초면 그냥 시작한다
   */
  async prepareStart(): Promise<void> {
    if (this.ready) return
    const timeout = new Promise<void>((r) => setTimeout(r, 20000))
    try {
      this.padLights()
      // quarks 묶음 셰이더도 이때 컴파일되게 프리셋마다 입자 하나씩 (맵 아래에서 곧 사라진다)
      this.quarks.primeForCompile()
      this.quarks.update(1 / 60)
      await Promise.race([Promise.all([this.compileAsync(this.scene, this.scene), this.post.warm(this.camera)]), timeout])
    } catch {
      /* 컴파일 실패는 그릴 때 다시 — 시작은 막지 않는다 */
    }
    this.ready = true
    // 첫 장면들은 로딩 화면 뒤에서 — 파이프라인을 만드느라 0.3 ~ 0.5초 멈추는 것이 로딩 화면이 걷히는 중에 보였다. 열 장 잇달아 매끄러우면(늦어도 7초) 끝.
    // 지역을 옮길 때처럼 준비 줄까지 마저 한다 — 난입한 사람만 첫 1분에 셰이더를 싸움 중에 만들며 여덟 번 멈췄고, 마을에서 처음 B 를 누르면 0.3초 멈췄다
    this.areaHold = true
    this.holdAt = performance.now()
    // 투기장은 로딩 중에도 카운트다운 3초가 흐른다 — 짧게
    this.holdEnd = this.holdAt + (this.lastCurr?.mode === 'arena' ? 1500 : HOLD_MAX)
    this.holdTex = false
    this.warmGood = 0
    this.holdAvg = 0
    const until = this.holdEnd + 1000
    for (let good = 0, avg = 0, last = performance.now(); (good < 10 || this.areaHold || this.fpsPrep === 'busy') && performance.now() < until; ) {
      await Promise.race([new Promise(requestAnimationFrame), new Promise((r) => setTimeout(r, 500))])
      const now = performance.now()
      good = now - last < Math.max(40, avg * 1.4) ? good + 1 : 0
      avg += (now - last - avg) * 0.2
      last = now
    }
  }

  /**
   * 뒤에서 준비하는 한 걸음 (2026-12-23 모드 바꾸기 — session.stepSkin): 앞 렌더러가 계속 그리는 동안 프레임마다 앞 렌더러의 draw **앞에** 부른다 —
   * 여기서 그린 것은 같은 프레임에 앞 렌더러가 덮어 그려 보이지 않는다. draw = 지금 판으로 이 렌더러의 draw. 다 됐으면 done (→ front) ·
   * value = true 면 그림 받기 · 셰이더 컴파일을 기다리는 중 — 이번 프레임에 더 불러도 헛돈다 (그 소식을 받을 메인 스레드만 막는다)
   */
  bgStep(draw: () => void): IteratorResult<boolean | void, void> {
    this.useTone()
    this.bg ??= this.bgSteps(draw)
    try {
      return this.bg.next()
    } finally {
      this.gl.setRenderTarget(null)
      this.retired?.useTone()
    }
  }
  private bg?: Generator<boolean | void, void>
  private *bgSteps(draw: () => void): Generator<boolean | void, void> {
    this.bloodLayer()
    // 3인칭 준비(placeCamera — 장면을 한꺼번에)는 아래에서 나눠 한다
    this.fpsPrep = 'done'
    // 물체(캐릭터 · 괴물 · NPC)를 만든다 — 준비가 안 끝난 렌더러의 draw 는 그리지 않는다
    draw()
    yield
    let got = false
    void Promise.race([this.world.ready, new Promise((r) => setTimeout(r, 8000))]).then(() => (got = true))
    while (!got) yield true
    this.splitDepth(this.scene)
    draw()
    yield
    for (const t of this.sceneTextures(detail.lite)) {
      const t0 = performance.now()
      this.gl.initTexture(t)
      if (performance.now() - t0 > 1) yield
    }
    this.padLights(true)
    const job = this.sliceJob()
    while (!this.atLights(this.lightSlots, this.realLights(), () => this.sliceStep(job, false))) yield job.doneAt > 0 && job.touched === 0
    let warm = false
    void this.post.warm(this.camera).then(() => (warm = true))
    while (!warm) yield true
    // 준비 줄(이펙트 견본 · 괴물 모형 · 다른 갈래)을 마저 — 망이 느려도 20초면 넘어간다. 그동안 나온 것은 가끔 만들어 둔다
    const end = performance.now() + 20_000
    for (let k = 0; performance.now() < end; k++) {
      if (k % 8 === 0) draw()
      const more = this.prepStep(4)
      if (!more) this.dryDraw(4)
      if (!more && !this.holdNeeds() && this.warmBusy === 0) break
      yield more ? performance.now() < this.warmUntil : this.undrawn.length === 0
    }
    // 진짜 장면을 몇 장 (화면에는 앞 렌더러의 그림이 덮인다)
    this.ready = true
    for (let k = 0; k < 4; k++) {
      draw()
      yield
    }
  }

  /**
   * 뒤에서 준비한 렌더러가 화면을 넘겨받는다. HUD(알림 · 연속 처치) · 말풍선 · 경고는 이어서 쓴다.
   * cover = 새 지역에 들어서는 중 — 말풍선은 두고 오고, 덮개는 진짜 판을 몇 장 매끄럽게 그릴 때까지 쥔다 (setMap 과 같은 규칙)
   */
  front(cover = false): void {
    const old = this.retired
    if (!old) return
    ;[this.hud, old.hud] = [old.hud, this.hud]
    this.mapOpen = old.mapOpen
    this.sayScale = old.sayScale
    this.useTone()
    this.gradeSnap = true
    if (cover) {
      this.card = old.card
      this.fade = { t: 0.45, max: 0.45, rgb: '0,0,0' }
      this.areaHold = true
      this.holdAt = old.holdAt
      this.holdEnd = performance.now() + HOLD_MAX
      return
    }
    this.says = old.says
    this.emotes = old.emotes
    this.ultWarn = old.ultWarn
    this.donWarn = old.donWarn
    // 툭 바뀌지 않게 짧게 밝아진다
    this.fade = { t: 0.3, max: 0.3, rgb: this.bright ? '255,255,255' : '0,0,0' }
    this.endHold()
  }

  /** 준비하다 그만둔다 — 앞 렌더러가 그대로 쓴다 */
  abort(): void {
    const live = this.retired
    this.retired = undefined
    live?.release(this)
  }

  /** 화면 후처리(빛 번짐 · 색감) 켜고 끄기 — 화질 낮음 · 자동 화질 2 단계부터 끈다. GPU 가 못 하면 늘 꺼져 있다 */
  setPost(on: boolean): void {
    this.post.enabled = on && this.post.supported
  }

  get postOn(): boolean {
    return this.post.enabled
  }

  /** 그림자 켜고 끄기 (화질 낮음 · 가장 낮은 자동 단계). 바꾸면 재질 셰이더를 한 번 다시 고른다 */
  setShadows(on: boolean): void {
    detail.rich = on
    if (this.gl.shadowMap.enabled === on) return
    this.gl.shadowMap.enabled = on
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined
      for (const mm of Array.isArray(m) ? m : m ? [m] : []) mm.needsUpdate = true
    })
  }

  /** 마우스 휠 줌 (2026-10-08 퀄리티 2차 5단계 G10): 가까이 · 보통 · 멀리 — 던전만. dir = +1 멀리 · -1 가까이 */
  private zoomStep = (() => {
    try {
      const v = Number(localStorage.getItem('brpg.zoom') ?? '1')
      return v >= 0 && v < ZOOMS.length ? v : 1
    } catch {
      return 1
    }
  })()
  zoom(dir: number): void {
    const n = Math.max(0, Math.min(ZOOMS.length - 1, this.zoomStep + Math.sign(dir)))
    if (n === this.zoomStep) return
    this.zoomStep = n
    try {
      localStorage.setItem('brpg.zoom', String(n))
    } catch {
      /* 이번 판만 */
    }
  }

  /** 확인용: 카메라 거리 배율 (1 = 보통) */
  setDebugZoom(k: number): void {
    this.debugZoom = Math.max(0.15, Math.min(2, k))
  }

  /** 확인용: 괴물 렌더러 */
  debugMonsters(): unknown {
    return this.monsterView
  }

  /** 실사 괴물 모델 상태 (확인용) */
  monsterModels(): { ready: number[]; loading: number[]; failed: number[] } {
    return this.monsterView.modelStatus()
  }

  resize(): void {
    // 화면 해상도대로 그린다(전에는 dpr 만 봐서 큰 창에서 720p 를 늘려 흐릿했다) — 픽셀 수 상한 GL_PIXELS
    this.dpr = canvasRatio(STAGE_SCALE, GL_PIXELS) * this.renderScale
    this.gl.setPixelRatio(this.dpr)
    this.gl.setSize(VIEW_W, VIEW_H, false)
    this.post?.setSize(this.canvas.width, this.canvas.height)
    // 폭이 넓어진 만큼 좌우로 더 보이면 넓은 화면이 유리해진다.
    // 세로 시야를 sqrt(기준비율/현재비율) 만큼 좁혀 **보이는 월드 면적**을 일정하게 맞춘다.
    const a = VIEW_W / VIEW_H
    const a0 = BASE_W / BASE_H
    const halfBase = ((BASE_FOV / 2) * Math.PI) / 180
    const half = Math.atan(Math.tan(halfBase) * Math.sqrt(a0 / a))
    this.camera.aspect = a
    this.camera.fov = (half * 2 * 180) / Math.PI
    this.camera.updateProjectionMatrix()
    this.hud.resize()
  }

  /** 화면 좌표(1280x720 프레임) → sim 좌표(px) */
  private s2wNdc = new THREE.Vector2()
  private s2wHit = new THREE.Vector3()
  private gunPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -GUN_H)
  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    this.raycaster.setFromCamera(this.s2wNdc.set((sx / VIEW_W) * 2 - 1, -(sy / VIEW_H) * 2 + 1), this.camera)
    const hit = this.s2wHit.set(0, 0, 0)
    if (!this.raycaster.ray.intersectPlane(this.gunPlane, hit)) {
      this.raycaster.ray.intersectPlane(this.ground, hit)
    }
    return { x: hit.x / U, y: hit.z / U }
  }

  /** worldToScreen 이 다시 쓰는 벡터 — 프레임마다 수백 번 불려(이름표 · 막대 · 숫자) 새로 만들면 쓰레기 수거가 잦았다 (2026-10-24 최적화) */
  private w2s = new THREE.Vector3()
  worldToScreen(x: number, y: number, z: number): { x: number; y: number } {
    const v = this.w2s.set(x, y, z).project(this.camera)
    // 카메라 뒤(1 · 3인칭)는 화면 밖 먼 곳으로 — 뒤집혀 앞에 비치지 않게. 방향은 카메라 기준 좌우 · 위아래를 살린다(뒤의 땅은 아래쪽):
    // 전에는 늘 왼쪽 위(-1e4, -1e4)라 등 뒤 쓰러진 동료 · 총성 · 신호 화살표가 모두 왼쪽 위를 가리켰다 (2026-10-25 검토)
    if (v.z > 1) {
      const c = this.w2s.set(x, y, z).applyMatrix4(this.camera.matrixWorldInverse)
      const len = Math.hypot(c.x, c.y) || 1
      return { x: VIEW_W / 2 + (c.x / len) * 1e4, y: VIEW_H / 2 - (c.y / len) * 1e4 }
    }
    return { x: ((v.x + 1) / 2) * VIEW_W, y: ((1 - v.y) / 2) * VIEW_H }
  }

  private s2a = new THREE.Vector3()
  private s2b = new THREE.Vector3()
  /**
   * 선분을 화면에 — 카메라 뒤로 넘어간 쪽은 카메라 앞면에서 자른다(1 · 3인칭에서 뒤의 점까지 그으면 선이 화면을 가로질렀다).
   * 둘 다 뒤면 null. cut = 시작점을 잘랐나(이어 그리던 선이면 새로 시작해야 한다)
   */
  private segToScreen(ax: number, ay: number, az: number, bx: number, by: number, bz: number): { x1: number; y1: number; x2: number; y2: number; cut: boolean } | null {
    const inv = this.camera.matrixWorldInverse
    const a = this.s2a.set(ax, ay, az).applyMatrix4(inv)
    const b = this.s2b.set(bx, by, bz).applyMatrix4(inv)
    const zn = -this.camera.near - 0.01
    if (a.z > zn && b.z > zn) return null
    const cut = a.z > zn
    if (cut) a.lerp(b, (a.z - zn) / (a.z - b.z))
    else if (b.z > zn) b.lerp(a, (b.z - zn) / (b.z - a.z))
    a.applyMatrix4(this.camera.projectionMatrix)
    b.applyMatrix4(this.camera.projectionMatrix)
    return { x1: ((a.x + 1) / 2) * VIEW_W, y1: ((1 - a.y) / 2) * VIEW_H, x2: ((b.x + 1) / 2) * VIEW_W, y2: ((1 - b.y) / 2) * VIEW_H, cut }
  }

  /**
   * 1인칭 조준점 (sim px): 화면 가운데에 걸린 괴물(가장 가까운 것) — 머리(위 30%)면 가운데(약점 · 치명타), 몸이면 몸 앞쪽(쿼터뷰 aimPoint 와 같은 규칙).
   * 없으면 가운데 빛줄기가 총 높이에 닿는 곳(위를 볼수록 멀다), 닿지 않으면 시선 쪽 1000px
   */
  fpsAim(me: { x: number; y: number }): { x: number; y: number } {
    const cx = VIEW_W / 2
    const cy = VIEW_H / 2
    const st = this.lastCurr
    const fx = Math.cos(this.fpsYaw)
    const fy = Math.sin(this.fpsYaw)
    let best: { x: number; y: number } | null = null
    let bd = Infinity
    if (st)
      for (const m of st.monsters) {
        if (m.hp <= 0 || this.hiddenM.has(m.id)) continue
        // 시선 앞쪽의 것만 (2026-10-24 사용자: "3인칭에서 캐릭터가 보는 방향이 아니라 혼자 몹 쪽으로 뒤돈다") — 3인칭은 카메라가 캐릭터 뒤라
        // 캐릭터와 카메라 사이(등 뒤)의 괴물이 화면 가운데를 크게 덮으면 그것을 겨누어 뒤로 돌았다
        if ((m.x - me.x) * fx + (m.y - me.y) * fy <= 0) continue
        // 값싼 거리 · 각도 검사를 화면 좌표(괴물마다 두 번)보다 먼저 — 결과는 같고 프레임 · 틱마다 괴물 수백 번 비추던 것이 시선 부채꼴 안만 남는다
        const dx = me.x - m.x
        const dy = me.y - m.y
        const d = Math.hypot(dx, dy) || 1
        if (d >= bd) continue
        // 시선에서 크게 비낀 것은 겨누지 않는다 — 어깨 너머 카메라라 캐릭터 바로 옆의 괴물이 화면 가운데에 걸리면 몸이 그쪽으로 돌았다
        if (Math.abs(angDiff(Math.atan2(-dy, -dx), this.fpsYaw)) > AIM_CONE) continue
        const at = this.monsterView.shown.get(m.id)
        if (!at) continue
        const foot = this.worldToScreen(at.x, 0, at.z)
        // 보이는 몸의 키로 (이름표 높이 monsterTop 은 머리 위 여유가 있어 머리 구역이 몸 위 허공이었다 — 2026-11-13)
        const top = this.worldToScreen(at.x, isGiant(m) ? monsterTop(m) : this.monsterView.bodyTop(m), at.z)
        const h = foot.y - top.y
        if (h <= 0 || cy < top.y - h * 0.06 || cy > foot.y || Math.abs(cx - foot.x) > h * (isQuadruped(m.kind) ? 0.62 : 0.35)) continue
        bd = d
        if (cy < top.y + h * HEAD_ZONE) best = { x: m.x, y: m.y }
        else {
          const k = Math.min(bodyR(m) * 0.7, d * 0.5)
          best = { x: m.x + (dx / d) * k, y: m.y + (dy / d) * k }
        }
      }
    if (best) return best
    const far = { x: me.x + fx * 1000, y: me.y + fy * 1000 }
    // 하늘 쪽을 보면 가운데가 땅에 닿지 않는다(맞은 자리가 맵 모서리가 되어 엉뚱한 쪽을 겨눴다) — 시선 쪽 멀리
    if (this.camera.getWorldDirection(this.tmpV3).y > -0.02) return far
    const w = this.screenToWorld(cx, cy)
    const dx = w.x - me.x
    const dy = w.y - me.y
    const d = Math.hypot(dx, dy)
    if (!(d > 0) || dx * fx + dy * fy <= 0 || d > 1000 || Math.abs(angDiff(Math.atan2(dy, dx), this.fpsYaw)) > AIM_CONE) return far
    // 발치(2칸 안)에 닿으면 각이 조금만 움직여도 크게 흔들린다 — 시선 쪽 2칸 자리로
    if (d < 2 * TILE) return { x: me.x + fx * 2 * TILE, y: me.y + fy * 2 * TILE }
    return w
  }

  /**
   * 사람 머리 위 숫자(맞은 피해 · 회복)가 뜨는 높이: 이름표(키 + 0.2) 글자 위 — 전에는 1.9 · 1.7 고정이라
   * 이름표 위에 겹쳐 떴다 (2026-10-08). 옆으로도 비킨다(WorldText.sx)
   */
  private overName(i: number): number {
    return (this.rigs[i]?.height ?? 1.6) + 0.75
  }

  /** 표정 그림을 미리 받아 한 프레임에 한 장씩 올려 둔다 — 처음 그 표정이 될 때 멈칫하지 않게 */
  private faceJobs: { c: string; f: Face }[] = []
  private warmFaces(c: string): void {
    for (const f of FACES) this.faceJobs.push({ c, f })
  }
  private warmFaceStep(): void {
    const j = this.faceJobs.shift()
    if (!j) return
    const t = charFace(j.c, j.f)
    if (t) this.gl.initTexture(t)
    else this.faceJobs.push(j)
  }

  private ensureRigs(state: GameState): void {
    const chars = state.players.map((p) => p.char)
    if (chars.length !== this.rigChars.length) {
      for (const r of this.rigs) this.scene.remove(r.root)
      this.rigs = chars.map((c) => {
        const r = buildCharacter(CHARACTERS[c])
        enableXray(r)
        this.warmFaces(c)
        return r
      })
      this.rigChars = [...chars]
      for (const r of this.rigs) this.scene.add(r.root)
      this.vis = chars.map(() => newVis())
      this.aimSmooth = chars.map(() => 0)
      this.hitShow = chars.map(() => 0)
      return
    }
    // 캐릭터 교체: 바뀐 사람만 다시 만든다
    for (let i = 0; i < chars.length; i++) {
      if (chars[i] === this.rigChars[i]) continue
      this.scene.remove(this.rigs[i].root)
      const rig = buildCharacter(CHARACTERS[chars[i]])
      enableXray(rig)
      this.warmFaces(chars[i])
      this.scene.add(rig.root)
      this.rigs[i] = rig
      this.rigChars[i] = chars[i]
      this.vis[i] = newVis()
      // 판 도중에 새로 온 캐릭터(난입)는 셰이더가 준비될 때까지 숨겨 둔다 (updateRig)
      if (this.ready && !this.covering) this.rigHold.set(rig, 'new')
    }
  }

  /**
   * 판 도중 새로 만든 캐릭터(난입)의 셰이더 준비 (2026-11-13 빌드한 판에서 3 ~ 4인 난입을 다시 잼 — 셰이더 확인을 꺼도 방장 · 먼저 온 사람이
   * 1.3 ~ 3.1초 통째로 멈췄다): 새 캐릭터 · 무기 · 장식의 재질 갈래(셰이더 30개 안팎)를 처음 그리는 프레임에 컴파일 · 링크를 기다렸다.
   * 무기 · 장식을 끼운 뒤 숨긴 채 비동기로 컴파일하고, 끝나면 보인다(늦어도 compileAsync 의 6초). 그동안 이름표만 먼저 보인다
   */
  private rigHold = new Map<CharacterRig, 'new' | 'busy'>()
  private holdRig(rig: CharacterRig): boolean {
    const st = this.rigHold.get(rig)
    if (!st) return false
    rig.root.visible = false
    if (st === 'new') {
      this.rigHold.set(rig, 'busy')
      // 빛 수를 맞춘 뒤에 컴파일한다 (afterPad — 괴물 모델과 같은 까닭). 숨긴 물체는 그 순간만 보이게 (compile 은 보이는 빛만 세지만 물체는 다 훑는다)
      this.afterPad.push(() => {
        const done = (): void => void this.rigHold.delete(rig)
        // 이 캐릭터는 지금 빛 수로만 컴파일된다 — 다른 빛 단계는 갈 때 다시 (stageReady)
        this.stageOk.clear()
        void this.compileAsync(rig.root, this.scene).then(done, done)
      })
    }
    return true
  }

  // ---------- 이벤트 → 이펙트 ----------
  onEvents(events: SimEvent[], state: GameState, localPlayer: number, names?: string[]): void {
    this.ensureRigs(state)
    // 밝은 분위기: 피 · 뼈 대신 색종이 · 별 (game/skin.ts)
    const bright = this.bright
    // 이름이 없는 자리(영상용 손님 등)는 캐릭터 이름으로 — "undefined 레벨 7" 이 떴다
    const nm = state.players.map((p, i) => names?.[i] ?? CHARACTERS[p.char].name)
    for (const e of events) {
      switch (e.type) {
        case 'bash': {
          // 저격총 개머리판: 후라이팬처럼 휘두른다
          this.vis[e.p].swing = 1
          break
        }
        case 'fire': {
          const w = WEAPONS[e.weapon]
          const v = this.vis[e.p]
          v.fireT = 0.35
          if (w.melee) {
            // 근접: 휘두르는 몸짓 + 베기 궤적 (바이올린 = 넓고 붉은 호 · 장검 = 가늘고 긴 흰 쐐기 · 후라이팬 = 누런 호)
            v.swing = 1
            const pl = state.players[e.p]
            if (pl && !this.hidden[e.p]) {
              const aim = (e.aim / 1024) * Math.PI * 2
              // 후라이팬 · 웍의 얇은 호는 궤적 띠가 대신한다 (바이올린 세 조각 = 실제 맞는 범위 · 장검 쐐기는 남긴다)
              if (w.family !== 'pan') this.spawnSlash(pl.x * U, pl.y * U, aim, w)
              this.spawnTrail(pl.x * U, pl.y * U, aim, w)
            }
            break
          }
          // 단군란 패시브(중계, 투기장): 시야 밖 적의 총성 위치를 1.2초 표시
          if (state.mode === 'arena' && localPlayer >= 0 && state.players[localPlayer].char === 'dangun' && this.hidden[e.p] && state.players[e.p].team !== state.players[localPlayer].team) {
            this.pings.push({ x: e.x * U, z: e.y * U, life: 1.2, max: 1.2 })
          }
          const tip = this.muzzleOf(e.p, new THREE.Vector3())
          // 정조준(1인칭)은 총구가 눈앞이라 불꽃 · 연기를 그만큼 작게
          const near = this.fpsFirst && e.p === this.fpsPlayer
          const nk = near ? 0.3 : 1
          const big = w.family === 'sniper' || w.boom !== undefined
          this.spawnFlash(tip, (big ? 2.6 : w.pellets > 1 ? 1.6 : 1) * nk, (e.aim / 1024) * Math.PI * 2)
          if (!this.hidden[e.p] && !near) this.quarks.burst('muzzle', tip.x, tip.y, tip.z, big ? 8 : w.pellets > 1 ? 6 : 3, { dir: (e.aim / 1024) * Math.PI * 2 })
          // 총구 연기 한 줄기 (내 총만 — 2026-10-08 퀄리티 2차 1단계)
          if (e.p === localPlayer && !w.melee && w.id !== 'flamer') this.spawnPuff(tip.x, tip.y, tip.z, 0, 0.008 * nk, 0, 0.55, 0xb8b0a0, (big ? 0.3 : 0.17) * nk, near ? 0.15 : big ? 0.35 : 0.22)
          v.vsx -= big ? 0.3 : 0.12
          v.vsy += big ? 0.2 : 0.08
          v.gunKick = Math.max(v.gunKick, big ? 1 : w.pellets > 1 ? 0.85 : w.family === 'smg' || w.family === 'mg' ? 0.4 : 0.6)
          if (e.p === localPlayer) {
            if (w.scope) {
              // 저격: 크게 흔들리고, 카메라가 반동으로 뒤로 밀리며, 조준경이 번쩍인다
              this.shake = Math.max(this.shake, 0.18)
              this.kick = 0.8
              this.kickDir = angleToRad(e.aim)
              this.scopeFlash = 1
            } else {
              // 쏠 때마다 흔들던 것을 뺐다 (2026-10-08 멀미) — 산탄 · 폭발 무기만 아주 조금
              if (w.pellets > 1 || w.boom) this.shake = Math.max(this.shake, 0.05)
              // 반동 (2026-10-08 손맛): 모든 총이 쏠 때마다 카메라를 조금 밀어낸다 — 산탄 · 폭발은 크게, 연사 무기는 짧게
              // 반동도 절반쯤 (2026-10-08 멀미 — 연사하면 화면이 계속 출렁였다)
              const kk = w.boom ? 0.3 : w.pellets > 1 ? 0.18 : w.family === 'smg' || w.family === 'mg' ? 0.03 : w.family === 'pistol' ? 0.08 : 0.06
              this.kick = Math.max(this.kick, kk)
              this.kickDir = angleToRad(e.aim)
            }
            // 총구 빛: 둘레 바닥 · 벽이 번쩍 (내 총만 · 70ms 에 한 번 — 빛은 셰이더 비용)
            if (this.t - this.lastMuzzle > 0.07) {
              this.lastMuzzle = this.t
              const light = this.takeLight(0xffb060, big ? 34 : w.pellets > 1 ? 22 : 12, big ? 9 : 6, 1.6)
              light.position.copy(tip)
              this.flashes.push({ light, life: big ? 0.08 : 0.05 })
            }
          }
          // 탄피 (2026-10-08 손맛): 총 옆으로 튀어 바닥에 굴러간다 — 산탄은 붉은 껍데기, 나머지는 놋쇠. 화염방사기 · 쇠뇌 · 발사기는 없다. 정조준 중에는 눈앞이라 화면을 가려 뺀다
          if (!this.hidden[e.p] && !near && !w.boom && w.id !== 'flamer' && w.id !== 'crossbow' && (e.p === localPlayer || Math.random() < 0.4)) {
            const rad = angleToRad(e.aim)
            const side = rad - Math.PI / 2
            const sp = 0.035 + Math.random() * 0.025
            const shell = w.pellets > 1
            this.spawnParticle(
              tip.x - Math.cos(rad) * 0.25, tip.y + 0.05, tip.z - Math.sin(rad) * 0.25,
              Math.cos(side) * sp - Math.cos(rad) * 0.01, 0.07 + Math.random() * 0.04, Math.sin(side) * sp - Math.sin(rad) * 0.01,
              // 크기는 조각 상자(0.1 칸)의 배율 — 예전 0.085 는 1px 도 안 돼 안 보였다(2026-10-17). 바닥에 조금 더 오래 남는다
              // 길쭉한 통 모양으로 (2026-11-13 2차 — 정육면체라 금빛 모래알 같았다)
              2.4, shell ? 0xc8402a : 0xe0b850, shell ? 0.7 : 0.5, shell ? 2 : 2.2,
            )
          }
          break
        }
        case 'wall': {
          // 탄이 막힘 (2026-10-17 사용자: 덕코프처럼 타격감 — 맞은 것마다 다르게): 모래주머니 = 크고 오래 남는 모래 먼지 구름 · 모래알,
          // 벽 · 구조물 = 그 색 먼지 · 부스러기(바닥에 잠깐 남는다) · 🌙 불티. 먼지는 쏜 쪽으로 퍼진다. 큰 구름은 0.05초에 한 번(연사가 화면을 덮지 않게)
          const rad = angleToRad(e.aim)
          const back = rad + Math.PI
          const x = e.x * U
          const z = e.y * U
          const surf = this.surfaceAt(e.x, e.y, rad)
          const bag = surf === TILE_SANDBAG
          const crate = surf === TILE_CRATE
          const th = this.map.theme
          const dustCol = bag ? (bright ? 0xffe0ea : 0xc9a676) : crate ? this.tmpColor.setHex(th.crate).lerp(WHITE, 0.45).getHex() : bright ? 0xfffaf2 : 0xbab2a4
          const chipCol = bag ? (bright ? 0xffc2d6 : 0xb89a62) : crate ? th.crate : bright ? th.wall : 0x8a8478
          const big = this.t - this.lastDust > 0.05
          if (big) this.lastDust = this.t
          for (let i = 0, n = big ? (bag ? 5 : 2) : 1; i < n; i++) {
            const a = back + (Math.random() - 0.5) * 1.7
            const sp = (bag ? 0.022 : 0.016) + Math.random() * 0.02
            this.puff.spawn(
              x + (Math.random() - 0.5) * 0.2, GUN_H * (0.45 + Math.random() * 0.55), z + (Math.random() - 0.5) * 0.2,
              Math.cos(a) * sp, 0.004 + Math.random() * 0.006, Math.sin(a) * sp,
              bag ? 1.1 + Math.random() * 0.7 : 0.6 + Math.random() * 0.3, dustCol, bag ? 0.5 + Math.random() * 0.3 : 0.28 + Math.random() * 0.14,
              { alpha: bag ? 0.75 : 0.5, grow: bag ? 2.8 : 2.2, drag: 0.93 },
            )
          }
          for (let i = 0, n = bag ? 5 : 3; i < n; i++) {
            const a = back + (Math.random() - 0.5) * 1.9
            const sp = 0.04 + Math.random() * 0.08
            this.spawnParticle(x, GUN_H, z, Math.cos(a) * sp, 0.04 + Math.random() * 0.08, Math.sin(a) * sp, bag ? 0.9 : 1.6, chipCol, bag ? 0.45 + Math.random() * 0.3 : 0.8 + Math.random() * 0.6)
          }
          if (!bag && !bright) {
            for (let i = 0; i < 3; i++) {
              const a = back + (Math.random() - 0.5) * 1.8
              const sp = 0.06 + Math.random() * 0.12
              this.spawnGlow(x, GUN_H, z, Math.cos(a) * sp, 0.05 + Math.random() * 0.09, Math.sin(a) * sp, 0.22, 0xffd890, 0.45)
            }
          }
          this.spawnImpact(x, GUN_H, z, bag ? 0xfff0c8 : 0xffe8b0, bag ? 0.6 : 0.8)
          break
        }
        case 'hit': {
          // 투기장: 플레이어가 플레이어를 맞힘 — 덕의 명중 연출 (몸통 빨강 · 머리 금색)
          const v = this.vis[e.p]
          if (!v) break
          const head = e.part === PART_HEAD
          this.hitShow[e.p] = 2.5
          v.flash = head ? 0.22 : 0.15
          v.flashColor = head ? 0xffd84a : 0xff3b30
          if (v.hitCd <= 0) {
            v.hitCd = 0.1
            v.vsx += head ? 0.4 : 0.28
            v.vsy -= head ? 0.34 : 0.24
          }
          if (e.by === localPlayer || e.p === localPlayer)
            this.texts.push({ x: e.x * U, z: e.y * U, y: head ? 2.1 : 1.9, text: head ? `헤드샷 ${e.dmg}` : `${e.dmg}`, life: head ? 1.0 : 0.8, max: head ? 1.0 : 0.8, color: head ? '#ffd84a' : '#ff5a4a', big: head, pop: head ? 1.6 : 0.8 })
          const n = head ? 16 : 10
          for (let k = 0; k < n; k++) {
            const a = Math.random() * Math.PI * 2
            const sp = (head ? 0.1 : 0.07) + Math.random() * 0.13
            const col = head ? (k % 3 === 0 ? 0xfff3c0 : 0xffd84a) : k % 3 === 0 ? 0xff9a6a : 0xff4a3a
            this.spawnGlow(e.x * U, GUN_H, e.y * U, Math.cos(a) * sp, 0.05 + Math.random() * 0.12, Math.sin(a) * sp, 0.24 + Math.random() * 0.12, col, head ? 0.5 : 0.44)
          }
          this.spawnImpact(e.x * U, GUN_H, e.y * U, head ? 0xffd84a : 0xff5a4a, head ? 2.8 : 1.7)
          this.quarks.burst('hit', e.x * U, GUN_H, e.y * U, head ? 6 : 3)
          if (head) this.quarks.burst('hitBig', e.x * U, GUN_H, e.y * U, 3)
          if (e.by === localPlayer) this.hud.hitMark(head)
          if (e.p === localPlayer) {
            this.shake = Math.max(this.shake, 0.1)
            const from = state.players[e.by]
            const me = state.players[e.p]
            if (from && me) {
              const a = this.hitDirAngle(from.x - me.x, from.y - me.y)
              if (a !== null) this.hud.addHitDir(a, e.dmg >= 40)
            }
          }
          break
        }
        case 'skill':
          this.onSkill(e, state, localPlayer)
          break
        case 'loot': {
          // 내 것(또는 버려진 것)만 보인다. 등급이 높을수록 크게 번쩍 — 전설은 주황 기둥이 솟는다
          if (e.owner !== localPlayer && e.owner !== -1) break
          const col = new THREE.Color(RARITY_COLORS[e.rarity]).getHex()
          this.spawnRing(e.x * U, e.y * U, 0.2, 0.6 + e.rarity * 0.4, 0.5, col)
          if (e.rarity >= 2) this.spawnImpact(e.x * U, 0.6, e.y * U, col, 1.5 + e.rarity)
          if (e.rarity >= 1) this.quarks.burst('coin', e.x * U, 0.5, e.y * U, 3 + e.rarity * 3, { color: col })
          break
        }
        case 'bagFull': {
          // 자동 줍기를 하려는데 가방이 가득 — 5초에 한 번만 알린다
          if (e.p !== localPlayer || performance.now() - this.bagWarnAt < 5000) break
          this.bagWarnAt = performance.now()
          this.hud.notice(`가방이 가득 찼습니다 — 마을에서 팔거나 보관하세요 (${keyLabel('bag')} 가방)`, '#ffb0a0')
          break
        }
        case 'pickup': {
          if (e.p !== localPlayer) break
          const me = state.players[e.p]
          const it = [...me.equip, ...me.bag].find((b) => b?.uid === e.uid)
          // 더 좋은데 끼지 않은 것(무기 종류가 다름 · 같은 등급 · 끼고 있는 것을 잠금)은 ▲ 로 알린다
          const tail = e.worn ? '장착' : it && betterItem(me, it) ? `획득 ▲ 지금 것보다 좋습니다 (${keyLabel('bag')} 가방)` : '획득'
          if (it) this.hud.notice(`${it.set !== undefined ? '세트 ' : it.rarity > 0 ? RARITY_NAMES[it.rarity] + ' ' : ''}${itemName(it)} ${tail}`, itemColor(it))
          break
        }
        case 'chain': {
          // 연쇄 번개: 두 점 사이 번쩍
          this.spawnRing(e.x2 * U, e.y2 * U, 0.1, 0.8, 0.3, 0x9ad8ff)
          for (let k = 0; k <= 6; k++) {
            const t = k / 6
            this.spawnGlow((e.x + (e.x2 - e.x) * t) * U, 0.9, (e.y + (e.y2 - e.y) * t) * U, 0, 0.01, 0, 0.25, 0xbfe8ff, 0.7)
          }
          break
        }
        case 'goblinSeen':
          this.hud.banner(bt('보물 고블린!'), '도망치기 전에 잡아라 — 30초 뒤면 문을 열고 사라진다', '#ffd84a')
          this.spawnRing(e.x * U, e.y * U, 0.2, 2.2, 0.8, 0xffd84a)
          break
        case 'streak':
          if (e.p === localPlayer) {
            this.spawnRing(e.x * U, e.y * U, 0.2, 1.8 + e.n * 0.02, 0.7, 0xffd84a)
            this.hud.notice(`연속 처치 ${e.n}! 금화가 쏟아진다`, '#ffd86a')
          }
          break
        case 'goblinGone':
          this.spawnRing(e.x * U, e.y * U, 0.2, 2, 0.8, 0xffd84a)
          this.hud.notice(bt('보물 고블린이 도망쳤다…'), '#ffd86a')
          break
        case 'mheal':
          // 괴물이 스스로 고친다 — 초록은 우리 편 좋은 효과라 **보라**(적이 세지는 것)로 (2026-09-23)
          this.spawnRing(e.x * U, e.y * U, 0.3, e.r * U, 0.8, ENEMY_BUFF)
          break
        case 'allyfx': {
          // 동료를 고치거나 지켜 주는 스킬이 닿는 범위: **초록** (적의 범위 공격은 빨강). 투기장에서 상대 편이 쓴 것은 보라
          const me = localPlayer >= 0 ? state.players[localPlayer] : undefined
          const caster = state.players[e.p]
          const foe = !!me && !!caster && me !== caster && isEnemy(me, caster)
          const col = foe ? ENEMY_BUFF : allyGood()
          // 가는 고리 둘 — 퍼져 나가는 것 · 닿는 끝에 잠깐 남는 것 (두꺼운 띠가 화면을 덮었다 — 2026-09-23 영상에서 확인)
          this.spawnRing(e.x * U, e.y * U, 0.3, e.r * U, 0.6, col, true, 0.7)
          this.spawnRing(e.x * U, e.y * U, e.r * U * 0.985, e.r * U, 0.9, col, true, 0.55)
          break
        }
        case 'summon':
          this.spawnRing(e.x * U, e.y * U, 0.3, 2.4, 0.7, 0xd8c8ff)
          break
        case 'questDone': {
          // 막 보스 퀘스트면 **다음 막으로 가는 문**이 열렸다고 크게 알린다
          // (2026-09-20 사용자: "1막 보스를 잡았는데 어디로 가야 하는지 몰랐다")
          const qd = QUESTS[e.q]
          const nextAct = e.q === actBossQuest(qd.act) ? qd.act + 1 : -1
          if (nextAct > 0 && nextAct < ACTS.length) {
            this.hud.banner(`${qd.act + 1}막을 끝냈다 — ${ACTS[nextAct].name}`, bt(`보스가 섰던 자리에 문이 열렸다 · ${keyLabel('use')} 로 건너간다 (마을 촌장에게도 부탁할 수 있다)`), '#e0a8ff')
          } else {
            this.hud.banner(`퀘스트 이룸 — ${qd.name}`, bt('마을의 촌장 카인에게 보고하라'), '#ffd86a')
          }
          break
        }
        case 'questReward':
          if (e.p === localPlayer) this.hud.notice(`보상: ${QUESTS[e.q].reward}`, '#ffd86a')
          break
        case 'bossCut': {
          // 보스 등장 (sim 이 보스가 깬 틱에 — 그동안 다른 괴물은 멈춘다)
          const m = state.monsters.find((q) => q.id === e.m)
          if (m) this.announce(m)
          break
        }
        case 'rush':
          this.hud.notice(`남은 괴물 ${e.n} — 모두 몰려온다!`, '#ff9a5a')
          break
        case 'shopRestock':
          // 진열이 저절로 새로 들어왔다 (시간 — 마을에 들어선 사람과 같은 마을이면)
          if (localPlayer >= 0 && state.players[e.p]?.area === state.players[localPlayer]?.area) this.hud.notice('상인 진열에 새 물건이 들어왔다', '#ffd86a')
          break
        // ---- 저주받은 상자 (2026-10-08 D4) ----
        case 'trap':
          this.hud.banner(bt('함정 상자!'), '괴물이 덮친다 — 다 잡으면 상자가 열린다', '#c88aff')
          this.spawnRing(e.x * U, e.y * U, 0.4, 4.5, 0.9, 0xb47aff)
          break
        case 'curse':
          if (e.wave === 1) this.hud.banner(bt('저주받은 상자!'), `괴물 물결 ${CURSE_WAVES}개를 막아라 — 다 잡으면 상자가 열린다`, '#c88aff')
          else if (e.wave <= CURSE_WAVES) this.hud.notice(`물결 ${e.wave} / ${CURSE_WAVES}`, '#c88aff')
          else if (e.trap) this.hud.notice('함정을 넘겼다 — 상자가 열렸다', '#ffd86a')
          else this.hud.banner(bt('저주가 풀렸다'), '상자가 열렸다 — 희귀 이상 하나는 꼭 들어 있다', '#ffd86a')
          this.spawnRing(e.x * U, e.y * U, 0.4, e.wave > CURSE_WAVES ? 3 : 4.5, 0.9, e.wave > CURSE_WAVES ? 0xffd86a : 0xb47aff)
          break
        // ---- 시련 (2026-10-08 퀄리티 2차 7단계 D3) ----
        case 'riftOpen':
          if (e.p === localPlayer) this.hud.banner(`${RIFT_TEXT.name} ${e.stage}단계`, `괴물을 잡아 막대를 채우면 수호자가 나온다 · ${Math.round(RIFT_TICKS / 3600)}분 안에`, '#c8a8ff')
          else this.hud.notice(`${nm[e.p]} — ${RIFT_TEXT.name} ${e.stage}단계를 열었다 · 마을의 ${NPC_NAMES.trial}으로 들어간다`, '#c8a8ff')
          break
        case 'riftBoss':
          this.hud.banner(bt('시련의 수호자가 나타났다'), bt('쓰러뜨리면 시련이 끝난다'), '#c8a8ff')
          this.spawnRing(e.x * U, e.y * U, 0.4, 4, 1.1, 0xb47aff)
          this.spawnImpact(e.x * U, 1.2, e.y * U, 0xb47aff, 6)
          break
        case 'riftDone': {
          const mm = Math.floor(e.t / 3600)
          const ss = String(Math.floor((e.t % 3600) / 60)).padStart(2, '0')
          if (e.ok) this.hud.banner(bt(`시련 ${e.stage}단계 성공`), bt(`${mm}:${ss} · 다음 단계가 열렸다 — 보랏빛 문(${keyLabel('use')})으로 마을에 가서 시련의 문에서 다음 단계`), '#d8b8ff')
          else this.hud.banner(bt(`시련 ${e.stage}단계 끝`), bt(`시간 초과(${mm}:${ss}) — 단계는 그대로 · 보랏빛 문(${keyLabel('use')})으로 마을에`), '#ff9a8a')
          break
        }
        case 'mastery': {
          const p = state.players[e.p]
          if (!p) break
          if (e.p === localPlayer) this.hud.notice(`숙련 ${e.level} — 능력치가 올랐다 (${keyLabel('attr')})`, '#d8b8ff')
          this.spawnRing(p.x * U, p.y * U, 0.3, 2.6, 0.8, 0xb47aff)
          for (let k = 0; k < 16; k++) {
            const a = (k / 16) * Math.PI * 2
            this.spawnGlow(p.x * U, 0.4, p.y * U, Math.cos(a) * 0.05, 0.12 + Math.random() * 0.05, Math.sin(a) * 0.05, 1, k % 2 ? 0xb47aff : 0xe8d8ff, 0.7)
          }
          break
        }
        case 'gold':
          if (e.p === localPlayer) this.quarks.burst('coin', e.x * U, 0.4, e.y * U, 6)
          if (e.p === localPlayer) {
            // 잇달아 들어온 금화는 글 하나로 더한다 — 무리를 잡으면 여럿이 포개져 못 읽었다 (2026-12-24)
            const was = this.texts.find((q) => q.m === GOLD_TEXT && q.life > 0.3)
            const sum = Math.round(e.n) + (was?.sum ?? 0)
            if (was) Object.assign(was, { sum, text: `+${sum} 골드`, life: 0.9, x: e.x * U, z: e.y * U, y: 0.9 })
            else this.texts.push({ x: e.x * U, z: e.y * U, y: 0.9, text: `+${sum} 골드`, life: 0.9, max: 0.9, color: '#ffd86a', big: false, pop: 0.4, m: GOLD_TEXT, sum })
          }
          break
        case 'potGet':
          if (e.p === localPlayer) this.texts.push({ x: e.x * U, z: e.y * U, y: 0.9, text: '+물약', life: 0.9, max: 0.9, color: '#ff7a7a', big: false, pop: 0.4 })
          break
        case 'potion': {
          const p = state.players[e.p]
          if (p) this.spawnRing(p.x * U, p.y * U, 0.2, 1.2, 0.5, 0xff4a4a)
          break
        }
        case 'objOpen':
          if (e.kind === OBJ_URN) {
            for (let k = 0; k < 6; k++) {
              const a = Math.random() * Math.PI * 2
              this.spawnParticle(e.x * U, 0.3, e.y * U, Math.cos(a) * 0.05, 0.08, Math.sin(a) * 0.05, 0.7, 0x8a6a4a, 0.6)
              if (k % 2 === 0) this.spawnPuff(e.x * U, 0.25, e.y * U, Math.cos(a) * 0.015, 0.006, Math.sin(a) * 0.015, 0.8, 0xa89070, 0.3)
            }
          } else {
            this.spawnRing(e.x * U, e.y * U, 0.2, 1.6, 0.6, e.kind === OBJ_GOLDCHEST || e.kind === OBJ_SECRET ? 0xffd86a : e.kind === OBJ_CURSED ? 0xb47aff : 0xd8c8a8)
            if (e.kind === OBJ_SECRET && e.p === localPlayer) this.hud.notice('숨은 보물을 찾았다!', '#ffd86a')
          }
          break
        case 'shrine':
          this.spawnRing(e.x * U, e.y * U, 0.3, 2.8, 0.8, [0xff5a3a, 0x5aa8ff, 0xd8a8ff, 0x7aff9a][e.kind] ?? 0xffffff)
          if ((e.to >> localPlayer) & 1) this.hud.notice(`${SHRINE_NAMES[e.kind]} — ${['피해 +25%', '받는 피해 -25%', '경험치 +50%', '이동 +20%'][e.kind]} (30초)`, '#d8c8ff')
          break
        case 'wpFound':
          if (e.p === localPlayer) {
            // 창은 띄우지 않는다 — 알리기만 (2026-09-25 사용자: "찍었을 때 알려만 주고")
            this.hud.notice(`웨이포인트 열림 — ${areaDef(e.area).name} · ${keyLabel('use')} 로 이동 창`, '#7ab8ff')
            const l = areaLayout(e.area, this.map)
            if (l.wp) this.spawnRing(l.wp.x * U, l.wp.y * U, 0.3, 2.4, 0.7, 0x7ab8ff)
          }
          break
        case 'portalCast':
          this.spawnRing(e.x * U, e.y * U, 0.2, 1.4, 1.5, 0x5a8cff)
          break
        case 'portalOpen':
          if (e.p === localPlayer) this.hud.notice(`타운 포털 — ${keyLabel('use')} 로 마을에 드나든다`, '#7ab8ff')
          else this.hud.notice(`${nm[e.p]} 의 타운 포털`, '#7ab8ff')
          break
        case 'areaEnter':
          // 동료가 옮겼다는 알림 — 나도 같은 곳으로 같이 옮겨졌으면(방장이 이끈다) 빼서 알림이 세 줄로 겹치지 않게 (2026-10-26 멀티 점검)
          if (e.p !== localPlayer && e.how !== 'follow' && !events.some((q) => q.type === 'areaEnter' && q.p === localPlayer && q.area === e.area)) this.hud.notice(`${nm[e.p]} — ${areaDef(e.area).name}`, '#a89878')
          // 웨이포인트 · 포털로 왔으면 검은 페이드 대신 푸른 빛에서 밝아진다
          if (e.p === localPlayer && (e.how === 'wp' || e.how === 'portal') && this.fade.t > 0) this.fade.rgb = '170,205,255'
          break
        case 'bossDown': {
          const a = areaDef(e.area)
          if (a.boss !== undefined && a.act === ACTS.length - 1) this.hud.banner(bt('심연이 닫혔다'), `${MONSTER_LIST[e.kind].name}이(가) 쓰러졌다`, '#ffcf6a')
          else if (a.boss !== undefined) this.hud.banner(`${a.act + 1}막을 끝냈다`, bt(`${MONSTER_LIST[e.kind].name}이(가) 쓰러졌다 · 촌장에게 가면 ${a.act + 2}막으로`), '#ffcf6a')
          else this.hud.notice(`우두머리 ${a.unique?.name ?? ''} 쓰러짐!`, '#ffb46a')
          break
        }
        case 'levelup': {
          const p = state.players[e.p]
          if (!p) break
          if (this.vis[e.p]) this.vis[e.p].joyT = 1.8
          if (e.p === localPlayer) this.hud.notice(`레벨 ${e.level} — ${e.attr.map((v, i) => (v > 0 ? `${ATTR_NAMES[i]} +${v} · ` : '')).join('')}스킬 포인트 +1 (${keyLabel('skills')})`, '#ffd86a')
          this.spawnRing(p.x * U, p.y * U, 0.3, 3, 0.8, 0xffd86a)
          this.spawnImpact(p.x * U, 1.2, p.y * U, 0xffd86a, 4)
          for (let k = 0; k < 24; k++) {
            const a = (k / 24) * Math.PI * 2
            this.spawnGlow(p.x * U, 0.4, p.y * U, Math.cos(a) * 0.06, 0.14 + Math.random() * 0.06, Math.sin(a) * 0.06, 1.1, k % 2 ? 0xffd86a : 0xfff3c0, 0.8)
          }
          if (e.p !== localPlayer) this.hud.notice(`${nm[e.p]} 레벨 ${e.level}`, '#ffd86a')
          break
        }
        case 'aoe':
          this.onAoe(e)
          break
        case 'show':
          this.onShow(e)
          break
        case 'hurt': {
          // 플레이어가 몬스터에게 맞음: 빨간 번쩍 + 숫자
          const v = this.vis[e.p]
          if (!v) break
          this.hitShow[e.p] = 2.5
          v.flash = 0.15
          v.flashColor = 0xff3b30
          if (v.hitCd <= 0) {
            v.hitCd = 0.1
            v.vsx += 0.28
            v.vsy -= 0.24
          }
          // 잇달아 맞은 피해는 하나로 합친다 (떼에 둘러싸이면 "-12" 가 머리 위에 줄줄이 쌓였다 — 2026-10-08)
          const hurtKey = -1 - e.p
          const prevHurt = this.texts.find((t) => t.m === hurtKey && t.max - t.life < 0.35)
          if (prevHurt) {
            prevHurt.sum! += Math.round(e.dmg)
            prevHurt.text = `-${prevHurt.sum}`
            prevHurt.life = prevHurt.max
            prevHurt.x = e.x * U
            prevHurt.z = e.y * U
          } else this.texts.push({ x: e.x * U, z: e.y * U, y: this.overName(e.p), sx: 24, text: `-${Math.round(e.dmg)}`, life: 0.8, max: 0.8, color: '#ff8a7a', big: false, pop: 0.6, m: hurtKey, sum: Math.round(e.dmg) })
          if (e.p === localPlayer) {
            // 맞을 때마다 흔들던 것 → 최대 체력의 8% 넘는 큰 피해만 (떼에 둘러싸이면 쉬지 않고 흔들렸다 — 2026-10-08 멀미)
            const hurtMe = state.players[e.p]
            if (hurtMe && e.dmg >= hurtMe.maxHp * 0.08) this.shake = Math.max(this.shake, 0.12)
            const me = state.players[e.p]
            const src = state.monsters.find((m) => m.id === e.by)
            if (src && me) {
              const a = this.hitDirAngle(src.x - me.x, src.y - me.y)
              if (a !== null) this.hud.addHitDir(a, e.dmg >= 30)
            }
          }
          break
        }
        case 'mhit': {
          // 몬스터 명중: 보통은 빨강, 치명타(약점)는 금색으로 더 크게 — 덕의 헤드샷 연출 그대로
          const head = e.crit
          // 쏜 방향 (쏜 사람 → 맞은 자리) — 몸이 밀리고 피가 그쪽으로 튄다 (손맛)
          const dir = this.shotDir(state, e.by, e.x, e.y)
          this.monsterView.hit(e.m, head, dir.x, dir.z)
          const hidden = this.hiddenM.has(e.m)
          // 숫자는 **내가 맞힌 것만** 띄운다 — 동료·폭발 숫자까지 띄우면 무리 싸움에서 화면이 숫자로 덮였다(2026-09-18 확인)
          const mine = e.by === localPlayer
          // 치명타 역경직 · 화면 당김: 연사 무기(SMG · 기관총 · 화염)는 걸지 않고, 나머지도 0.25초에 한 번 — 초당 12발이 치명타마다 멈칫해
          // 화면이 뚝뚝 끊겨 보였다 (2026-10-24 패치 영상 · 단군란)
          if (mine && head && (WEAPONS[state.players[e.by]?.weapon]?.fireInterval ?? 99) >= 8 && this.t - this.lastCritStop > 0.25) {
            this.lastCritStop = this.t
            this.hitStop = Math.max(this.hitStop, 0.045)
            this.punch = Math.max(this.punch, 0.22)
          }
          // 근접 타격감 (2026-10-08 사용자: "전체적으로 근접 무기에 대한 임팩트가 상승하지 않은 것 같다"): 맞은 자리마다 무기 색 섬광 · 불티,
          // 내 공격이면 작은 충격 고리 · 더 긴 멈칫. 격정 연주 중의 바이올린은 음표가 튄다. 흔들림은 쓰지 않는다(멀미)
          {
            const by = e.by >= 0 ? state.players[e.by] : undefined
            const bw = by ? WEAPONS[by.weapon] : undefined
            if (bw?.melee && !hidden) {
              const fam = bw.family
              const col = head ? 0xffd84a : fam === 'violin' ? 0xff6a4a : fam === 'rapier' ? 0xcfe6ff : 0xffcf6a
              this.spawnImpact(e.x * U, 0.8, e.y * U, col, mine ? (head ? 3 : 2.2) : 1.3)
              this.skillFx.sparks(e.x * U, 0.9, e.y * U, col, mine ? 7 : 3, 0.12, 0.32, 0.8, 0.06)
              if (fam === 'violin' && (by!.fx[FX_FREEAMMO] ?? 0) > 0) this.skillFx.glyphs(e.x * U, e.y * U, Math.random() < 0.5 ? '♪' : '♫', Math.random() < 0.5 ? 0xff7aa8 : 0xffc46a, 1, 0.3, 0.8, 0.45)
              if (mine && this.t - this.lastMeleeStop > 0.09) {
                this.lastMeleeStop = this.t
                this.hitStop = Math.max(this.hitStop, head ? 0.08 : 0.05)
                this.punch = Math.max(this.punch, head ? 0.22 : 0.08)
                this.spawnRing(e.x * U, e.y * U, 0.2, head ? 1.6 : 1.1, 0.22, col)
              }
            }
          }
          if (!hidden && mine && dmgNumbersOn()) {
            // 잇달아 맞힌 같은 괴물의 숫자는 하나로 합쳐 커진다 (연사 무기 숫자가 화면을 덮지 않게 · 쌓이는 맛) — 치명타는 치명타끼리
            // (근접 한 번에 "치명 128" 서넛이 같은 자리에 포개져 못 읽었다 — 2026-11-12 검토)
            const prev = this.texts.find((t) => t.m === e.m && t.sum !== undefined && !!t.big === head && t.max - t.life < 0.3)
            if (prev) {
              prev.sum! += e.dmg
              prev.text = head ? `치명 ${prev.sum}` : `${prev.sum}`
              prev.life = prev.max
              prev.pop = head ? 1.4 : Math.min(1.3, 0.5 + prev.sum! / 300)
              prev.x = e.x * U
              prev.z = e.y * U
            } else {
              this.texts.push({
                x: e.x * U, z: e.y * U, y: head ? 1.7 : 1.5,
                text: head ? `치명 ${e.dmg}` : `${e.dmg}`,
                life: head ? 0.9 : 0.6, max: head ? 0.9 : 0.6,
                color: head ? '#ffd84a' : '#ffffff', big: head, pop: head ? 1.4 : 0.5,
                dx: (Math.random() - 0.5) * 0.7, m: e.m, sum: e.dmg,
              })
            }
            if (this.texts.length > 80) this.texts.splice(0, this.texts.length - 80)
          }
          if (!hidden) {
            // 피는 쏜 방향으로 뿜어진다 (사방이 아니라) · 치명타는 금빛 불꽃이 더
            const n = head ? 14 : mine ? 6 : 2
            for (let k = 0; k < n; k++) {
              const spread = (Math.random() - 0.5) * 1.3
              const ca = Math.cos(spread)
              const sa = Math.sin(spread)
              const fx = dir.x * ca - dir.z * sa
              const fz = dir.x * sa + dir.z * ca
              const sp = (head ? 0.11 : 0.07) + Math.random() * 0.1
              const col = bright ? CONFETTI[(k + e.m) % CONFETTI.length] : head ? (k % 3 === 0 ? 0xfff3c0 : k % 3 === 1 ? 0xffd84a : 0x8a1010) : k % 2 === 0 ? 0x7a1010 : 0x3a0a0a
              // 치명타의 금빛 불티는 빛 알갱이로 (피 · 색종이는 조각 그대로)
              if (!bright && head && k % 3 !== 2) this.spawnGlow(e.x * U, 0.8, e.y * U, fx * sp, 0.04 + Math.random() * 0.09, fz * sp, 0.3 + Math.random() * 0.2, col, 0.6)
              else this.spawnParticle(e.x * U, 0.8, e.y * U, fx * sp, 0.04 + Math.random() * 0.09, fz * sp, 0.3 + Math.random() * 0.2, col, head ? 0.45 : 0.4)
            }
            // 바닥 핏자국: 내 치명타는 늘, 내 명중은 가끔 (쏜 방향 뒤쪽에)
            if (mine && (head || Math.random() < 0.25)) this.addBlood(e.x * U + dir.x * 0.5, e.y * U + dir.z * 0.5, head ? 0.36 : 0.22, head ? SPLAT_SPRAY : SPLAT_DROPS, dir)
            this.spawnImpact(e.x * U, 0.8, e.y * U, head ? 0xffd84a : 0xff5a4a, head ? 2.2 : 1.1)
            if (head) this.spawnRing(e.x * U, e.y * U, 0.3, 1.4, 0.35, 0xffd84a)
            // quarks: 맞은 자리 조각 (내 명중은 더) · 치명타 반짝 별
            this.quarks.burst('hit', e.x * U, 0.8, e.y * U, head ? 6 : mine ? 3 : 1)
            if (head || mine) this.quarks.burst('hitBig', e.x * U, 0.85, e.y * U, head ? 3 : 1)
          }
          if (e.by === localPlayer) this.hud.hitMark(head)
          break
        }
        case 'mdeath': {
          // 쓰러짐 (손맛): 쏜 쪽 반대로 날아가 넘어진다 · 바닥에 큰 핏자국 · 내가 잡으면 펀치 · 정예·우두머리·보스는 섬광 · 충격파 · 역경직
          const dir = this.shotDir(state, e.by, e.x, e.y)
          const rank = MONSTER_LIST[e.kind]?.boss !== undefined ? 3 : this.monsterView.rank(e.m)
          const mineKill = e.by === localPlayer
          this.monsterView.died(e, dir.x, dir.z, rank >= 2 ? 1.2 : mineKill ? 2.6 : 1.6)
          if (mineKill) {
            // 졸개를 잡을 때마다 당기던 것을 뺐다 (2026-10-08 멀미) — 정예 · 보스만
            if (rank >= 1) this.punch = Math.max(this.punch, rank >= 2 ? 0.6 : 0.3)
            this.hud.killMark()
            this.killXs.push({ x: e.x * U, z: e.y * U, t: KILLX_LIFE })
            // 연속 처치: 2.5초 안에 다음을 잡으면 이어진다 (HUD 가 셋부터 보인다)
            this.combo = this.t - this.comboAt < 2.5 ? this.combo + 1 : 1
            this.comboAt = this.t
            this.hud.setCombo(this.combo)
          }
          if (rank >= 1) {
            const big = rank >= 2
            const light = this.takeLight(big ? 0xffe0a0 : 0xffc870, big ? 40 : 22, big ? 14 : 8, 1.4)
            light.position.set(e.x * U, 1.4, e.y * U)
            this.flashes.push({ light, life: big ? 0.35 : 0.2 })
            this.spawnRing(e.x * U, e.y * U, 0.3, big ? 5 : 2.8, big ? 0.7 : 0.45, big ? 0xffe0a0 : 0xffc870)
            if (big) this.shake = Math.max(this.shake, 0.3)
            if (mineKill || big) this.hitStop = Math.max(this.hitStop, big ? 0.14 : 0.07)
          }
          if (rank >= 3) {
            // 막 보스 쓰러짐 (2026-10-08 퀄리티 5단계): 1.2초 느린 화면 + 금화 · 별 분수가 솟아 사방에 떨어진다
            for (const pv of this.vis) pv.joyT = 3
            this.slowMo = 1.2
            this.punch = Math.max(this.punch, 1)
            for (let k = 0; k < 48; k++) {
              const a = Math.random() * Math.PI * 2
              const sp = 0.03 + Math.random() * 0.09
              const col = k % 5 === 0 ? 0xffffff : k % 3 === 0 ? 0xffb02a : 0xffd84a
              this.spawnParticle(e.x * U, 1.2, e.y * U, Math.cos(a) * sp, 0.22 + Math.random() * 0.22, Math.sin(a) * sp, 2.4, col, 0.16 + Math.random() * 0.1)
            }
            this.spawnRing(e.x * U, e.y * U, 0.4, 7, 1.0, 0xffe066)
          }
          if (this.hiddenM.has(e.m)) break
          // 핏자국 (2026-09-24 — 동그라미 대신 미리 그린 모양 여덟 · blood.ts): 쓰러진 자리의 웅덩이 + 쏜 방향 뒤로 튄 자국
          if (e.kind !== 1) {
            this.addBlood(e.x * U + dir.x * 0.25, e.y * U + dir.z * 0.25, rank >= 1 ? 0.8 : 0.48, SPLAT_POOL)
            this.addBlood(e.x * U + dir.x * 0.85, e.y * U + dir.z * 0.85, rank >= 1 ? 0.7 : 0.42, SPLAT_SPRAY, dir)
          }
          // quarks 처치 "퐁!": 별 · 사탕(☀) / 핏덩이(🌙)가 위로 터져 떨어지고 + 색종이 · 핏방울 비 + 연기 · 정예 이상은 반짝임
          this.quarks.burst('pop', e.x * U, 0.7, e.y * U, rank >= 1 ? 14 : 8)
          this.quarks.burst('chunks', e.x * U, 0.7, e.y * U, rank >= 1 ? 18 : 10)
          this.quarks.burst('smoke', e.x * U, 0.5, e.y * U, rank >= 1 ? 4 : 2)
          if (rank >= 1) this.quarks.burst('popBig', e.x * U, 1.0, e.y * U, rank >= 2 ? 30 : 14)
          if (bright) {
            // 밝은 분위기: 노란 별 고리 (색종이는 quarks)
            this.spawnRing(e.x * U, e.y * U, 0.2, 1.3, 0.35, 0xffe066)
            break
          }
          // 검붉은 피 · 뼛조각이 튀고 바닥에 얼룩 링
          const bone = e.kind === 1
          // 핏덩이는 quarks 가 맡아 피 파편은 넷만 (뼈 괴물은 뼛조각 그대로)
          for (let k = 0; k < (bone ? 10 : 4); k++) {
            const a = Math.random() * Math.PI * 2
            const sp = 0.03 + Math.random() * 0.07
            const col = bone ? (k % 2 === 0 ? 0xd9d1bb : 0x8a8270) : k % 3 === 0 ? 0x2a0808 : k % 3 === 1 ? 0x6a1212 : 0x8a9478
            this.spawnParticle(e.x * U, 0.6, e.y * U, Math.cos(a) * sp, 0.08 + Math.random() * 0.1, Math.sin(a) * sp, 0.9, col, bone ? 0.8 : 0.7)
          }
          // 뼈 괴물만 먼지 고리 (피는 바닥 핏자국이 대신한다 — 붉은 동그라미가 어색했다)
          if (bone) this.spawnRing(e.x * U, e.y * U, 0.2, 1.1, 0.4, 0xd9d1bb)
          break
        }
        case 'swipe':
          this.monsterView.swiped(e.m)
          break
        case 'stagger': {
          // 보스 경직: 금빛 충격파 · 번쩍 · 흔들림 · 알림 (2026-10-08 F2)
          this.skillFx.wave(e.x * U, e.y * U, 0xffd86a, 5, 0.6, 0.5, 2)
          this.spawnImpact(e.x * U, 1.6, e.y * U, 0xfff0b0, 6)
          this.skillFx.sparks(e.x * U, 1.4, e.y * U, 0xffe080, 30, 0.2, 0.6, 0.9)
          this.quarks.burst('blast', e.x * U, 1.4, e.y * U, 36, { color: 0xffd86a, speed: 1.6 })
          this.quarks.burst('popBig', e.x * U, 1.6, e.y * U, 24)
          this.shake = Math.max(this.shake, 0.25)
          this.hitStop = Math.max(this.hitStop, 0.12)
          this.hud.notice('경직! 3초 — 받는 피해 +25%', '#ffd86a', 2.4)
          break
        }
        case 'boom': {
          // 폭발: 붉은 섬광 + 파편 + 링 + 흔들림. 적의 범위 공격은 빨강(초록은 우리 편 좋은 효과 — 2026-09-23)
          const light = this.takeLight(0xff5a2a, 18, e.r * U * 3, 1.5)
          light.position.set(e.x * U, 1, e.y * U)
          this.flashes.push({ light, life: 0.18 })
          for (let k = 0; k < 8; k++) {
            const a = Math.random() * Math.PI * 2
            const sp = 0.05 + Math.random() * 0.1
            this.spawnParticle(e.x * U, 0.6, e.y * U, Math.cos(a) * sp, 0.1 + Math.random() * 0.12, Math.sin(a) * sp, 0.55, k % 2 ? 0x8a4a3a : 0x4a2a1a, 0.9)
          }
          this.spawnImpact(e.x * U, 0.8, e.y * U, 0xff7a4a, e.r * U * 2.4)
          this.explode(e.x * U, e.y * U, e.r * U)
          this.spawnRing(e.x * U, e.y * U, 0.4, e.r * U, 0.45, ENEMY_AOE)
          // quarks: 사방 불티 · 파편 · 연기 (적의 폭발 — 주황 · 빨강)
          this.quarks.burst('blast', e.x * U, 0.6, e.y * U, 24, { color: 0xff6a3a, speed: Math.max(0.7, (e.r * U) / 2.5) })
          this.quarks.burst('chunks', e.x * U, 0.6, e.y * U, 12)
          this.quarks.burst('smoke', e.x * U, 0.4, e.y * U, 4)
          const me = localPlayer >= 0 ? state.players[localPlayer] : null
          if (me && Math.hypot(me.x - e.x, me.y - e.y) < 500) this.shake = Math.max(this.shake, 0.15)
          break
        }
        case 'shotEnd':
          this.spawnImpact(e.x * U, 0.9, e.y * U, 0xff6a3a, 0.8)
          break
        case 'down': {
          const v = this.vis[e.p]
          if (v) {
            v.fall = 0
            v.flash = 0.3
            v.flashColor = 0xff3b30
          }
          this.spawnRing(e.x * U, e.y * U, 0.3, 1.6, 0.5, 0xff5a4a)
          this.hud.notice(`${nm[e.p]} 쓰러짐`, '#ff8a7a')
          if (e.p === localPlayer) this.shake = Math.max(this.shake, 0.25)
          break
        }
        case 'revive': {
          const v = this.vis[e.p]
          if (v) {
            v.fall = 0
            v.sx = 0.4
            v.sy = 1.5
          }
          this.spawnRing(e.x * U, e.y * U, 1.6, 0.2, 0.6, 0x9fe0ff)
          this.texts.push({ x: e.x * U, z: e.y * U, y: 1.9, text: '부활!', life: 1.0, max: 1.0, color: '#9fe0ff', big: true, pop: 1.2 })
          this.hud.notice(`${nm[e.by]} → ${nm[e.p]} 일으킴`, '#9fe0ff')
          break
        }
        case 'death': {
          const v = this.vis[e.p]
          v.deadT = 0
          v.fall = 0
          const c = CHARACTERS[state.players[e.p].char]
          for (let k = 0; k < 16; k++) {
            const a = Math.random() * Math.PI * 2
            const sp = 0.04 + Math.random() * 0.1
            this.spawnParticle(e.x * U, 1.0, e.y * U, Math.cos(a) * sp, 0.12 + Math.random() * 0.1, Math.sin(a) * sp, 1.3, c.bodyColor, 1.2)
          }
          this.spawnRing(e.x * U, e.y * U, 0.3, 2.2, 0.5, 0xffffff)
          if (state.mode === 'arena' && e.by >= 0) {
            if (e.p === localPlayer) this.lastKiller = e.by
            const revenge = localPlayer >= 0 && e.by === localPlayer && e.p === this.lastKiller
            if (revenge) this.lastKiller = -1
            this.hud.notice(`${nm[e.by]} → ${nm[e.p]}${revenge ? ' · 복수!' : ''}`, '#' + CHARACTERS[state.players[e.by].char].bodyColor.toString(16).padStart(6, '0'))
          } else this.hud.notice(e.out ? `${nm[e.p]} 탈락` : `${nm[e.p]} 사망 · 마을에서 다시 일어납니다`, e.out ? '#ff5a4a' : '#ffb0a4')
          if (e.p === localPlayer) this.shake = Math.max(this.shake, 0.25)
          break
        }
        case 'respawn': {
          this.spawnRing(e.x * U, e.y * U, 1.6, 0.2, 0.6, 0x9fe0ff)
          const v = this.vis[e.p]
          v.sx = 0.3
          v.sy = 1.5
          v.deadT = -1
          break
        }
        case 'dash': {
          const v = this.vis[e.p]
          v.vsx += 0.35
          v.vsy -= 0.3
          // 구르기 먼지 (2026-10-08 퀄리티 2차 1단계)
          const pl = state.players[e.p]
          if (pl && !this.hidden[e.p]) {
            const dust = this.dustColor()
            for (let k = 0; k < 5; k++) {
              const a = Math.random() * Math.PI * 2
              this.spawnPuff(pl.x * U + Math.cos(a) * 0.2, 0.15, pl.y * U + Math.sin(a) * 0.2, Math.cos(a) * 0.012, 0.006, Math.sin(a) * 0.012, 0.6 + Math.random() * 0.3, dust, 0.35, 0.4)
            }
          }
          break
        }
        case 'break': {
          this.world.breakSandbag(e.tx, e.ty)
          this.miniCanvas = null
          // 던전 구조물은 그 색 부스러기 (모래주머니는 모래색)
          const bits = this.map.crateIdx?.includes(e.ty * this.map.w + e.tx) ? this.map.theme.crate : 0xc7ad76
          const cx = (e.tx + 0.5) * 1
          const cz = (e.ty + 0.5) * 1
          for (let i = 0; i < 10; i++) {
            const a = Math.random() * Math.PI * 2
            const sp = 0.03 + Math.random() * 0.07
            if (i % 2 === 0) this.spawnPuff(cx, 0.3, cz, Math.cos(a) * sp * 0.4, 0.01, Math.sin(a) * sp * 0.4, 1, bits, 0.4, 0.5)
            else this.spawnParticle(cx, 0.3, cz, Math.cos(a) * sp, 0.06 + Math.random() * 0.07, Math.sin(a) * sp, 0.7, bits, 0.9)
          }
          this.spawnRing(cx, cz, 0.2, 1.2, 0.4, 0xd6bc84)
          break
        }
        case 'drop': {
          this.spawnRing(e.x * U, e.y * U, 0.2, 1.1, 0.5, 0x7ef0a0)
          break
        }
        case 'heal': {
          // 체력은 물약처럼 틱마다 조금씩 차 소수가 남는다 — "가득 채우기" 회복량이 +37.4 처럼 보였다(2026-09-19) → 정수로, 1 미만은 띄우지 않는다
          const healed = Math.round(e.amount)
          if (healed < 1) break
          this.texts.push({ x: e.x * U, z: e.y * U, y: this.overName(e.p), sx: -24, text: `+${healed}`, life: 0.9, max: 0.9, color: '#7ef0a0', big: true })
          for (let i = 0; i < 8; i++) {
            const a = Math.random() * Math.PI * 2
            const sp = 0.02 + Math.random() * 0.05
            this.spawnGlow(e.x * U, 0.5, e.y * U, Math.cos(a) * sp, 0.07 + Math.random() * 0.05, Math.sin(a) * sp, 0.8, 0x7ef0a0, 0.8)
          }
          break
        }
        case 'blink': {
          // 그림자: 사라진 자리와 나타난 자리에 보랏빛 연기
          for (const [x, y] of [[e.x0, e.y0], [e.x, e.y]]) {
            for (let i = 0; i < 10; i++) {
              const a = Math.random() * Math.PI * 2
              const sp = 0.02 + Math.random() * 0.05
              if (i % 3 === 0) this.spawnGlow(x * U, 0.6, y * U, Math.cos(a) * sp, 0.03 + Math.random() * 0.05, Math.sin(a) * sp, 0.5, 0xb88aff, 0.8)
              else this.spawnPuff(x * U, 0.6, y * U, Math.cos(a) * sp * 0.5, 0.01, Math.sin(a) * sp * 0.5, 0.8, 0x5a3a8a, 0.4, 0.5)
            }
          }
          this.spawnRing(e.x * U, e.y * U, 0.2, 1.4, 0.4, 0xd89aff)
          break
        }
        case 'bossRage': {
          // 보스 분노 (체력 절반 · 군주는 2/3 · 1/3): 새로 쓰는 패턴을 알려 준다
          this.spawnRing(e.x * U, e.y * U, 0.5, 6, 1.0, 0xff5a2a)
          this.spawnImpact(e.x * U, 1.4, e.y * U, 0xff6a3a, 6)
          this.shake = Math.max(this.shake, 0.3)
          const id = MONSTER_LIST[e.kind]?.id
          const [t, sub] =
            id === 'butcher' ? ['도살자가 광분한다', '고기 비 — 발밑의 붉은 원에서 비켜라 · 더 빨라진다']
            : id === 'queen' ? ['거미 여왕이 분노한다', '거미줄이 아홉 갈래 · 도약을 두 번 · 새끼가 쏟아진다']
            : id === 'warden' ? ['관리인이 분노한다', '여진 — 퍼지는 고리는 이미 터진 안쪽으로 피하라']
            : e.stage >= 2 ? ['심연의 군주가 마지막 힘을 끌어올린다', '광선이 두 번 · 더 빠르고 더 자주']
            : ['심연의 군주가 분노한다', '그림자가 흘러나온다 · 지옥불 — 가까이가 먼저, 곧 멀리']
          this.hud.banner(bt(t), bt(sub), '#ff7a4a')
          break
        }
        case 'bzone':
          this.onBossBlast(e, state, localPlayer)
          // 즉사기가 터졌다: 크게 흔들린다
          if (e.kill) this.shake = Math.max(this.shake, 0.45)
          break
        case 'bossUlt': {
          // 막 보스 즉사기: 보스가 대사를 외치고(검붉은 큰 말풍선) · 화면 경고 · 흔들림 (경보음은 sfx)
          const pd = BOSS_PATS[e.pat]
          const ms = (e.t / 60) * 1000
          this.monsterSay(e.m, MONSTER_LIST[e.kind].name, pd?.line ?? '…', false, true, ms + 900)
          this.ultWarn = { name: pd?.name ?? '즉사기', hint: pd?.hint ?? '범위 밖으로', t0: performance.now(), until: performance.now() + ms }
          this.shake = Math.max(this.shake, 0.2)
          break
        }
        case 'ultHit':
          this.spawnRing(e.x * U, e.y * U, 0.2, 2.2, 0.6, 0xff2a1a)
          this.spawnImpact(e.x * U, 1, e.y * U, 0xff2a1a, 3)
          if (e.p === localPlayer) this.shake = Math.max(this.shake, 0.5)
          break
        case 'hook': {
          // 도살자 갈고리: 끌려온 길을 따라 핏빛 사슬
          for (let k = 0; k <= 10; k++) {
            const t = k / 10
            this.spawnParticle((e.x + (e.x2 - e.x) * t) * U, 0.9, (e.y + (e.y2 - e.y) * t) * U, 0, 0.01, 0, 0.35, k % 2 ? 0x8a3a2a : 0xc8b8a8, 0.55)
          }
          this.spawnRing(e.x2 * U, e.y2 * U, 0.1, 1, 0.3, ENEMY_AOE)
          break
        }
        case 'mblock': {
          // 방패병이 탄을 막았다: 쇳소리 불꽃
          for (let i = 0; i < 4; i++) {
            const a = Math.random() * Math.PI * 2
            const sp = 0.04 + Math.random() * 0.08
            this.spawnGlow(e.x * U, GUN_H, e.y * U, Math.cos(a) * sp, 0.05 + Math.random() * 0.06, Math.sin(a) * sp, 0.25, 0xffd890, 0.6)
          }
          this.spawnImpact(e.x * U, GUN_H, e.y * U, 0xffd080, 0.9)
          break
        }
        case 'block': {
          for (let i = 0; i < 5; i++) {
            const a = Math.random() * Math.PI * 2
            const sp = 0.04 + Math.random() * 0.08
            this.spawnGlow(e.x * U, GUN_H, e.y * U, Math.cos(a) * sp, 0.05 + Math.random() * 0.06, Math.sin(a) * sp, 0.3, 0xbfd8ff, 0.7)
          }
          this.texts.push({ x: e.x * U, z: e.y * U, y: 1.6, text: '막음', life: 0.5, max: 0.5, color: '#9fe0ff', big: false })
          this.spawnImpact(e.x * U, GUN_H, e.y * U, 0x9fe0ff, 1.3)
          break
        }
        case 'over':
          this.hud.showOver()
          break
        default:
          break
      }
    }
  }

  private streakMat(color: number, solid = false): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({
      map: this.streakTex, color, transparent: true, blending: solid ? THREE.NormalBlending : THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    })
  }

  /** 탄이 막힌 자리의 겉: 그 칸(지금 바닥이면 탄이 가던 쪽으로 몇 px 더 · 방금 부서진 모래주머니 · 구조물 자리도) */
  private surfaceAt(px: number, py: number, rad: number): number {
    const m = this.map
    for (let k = 0; k < 4; k++) {
      const tx = Math.floor((px + Math.cos(rad) * k * 6) / TILE)
      const ty = Math.floor((py + Math.sin(rad) * k * 6) / TILE)
      if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return TILE_WALL
      const i = ty * m.w + tx
      const t = m.tiles[i]
      if (t !== TILE_FLOOR) return t
      if (m.sandbagIdx.includes(i)) return TILE_SANDBAG
      if (m.crateIdx?.includes(i)) return TILE_CRATE
    }
    return TILE_WALL
  }

  /** 명중·벽·막음 섬광: 카메라를 보는 빛무리가 커지면서 사라진다 */
  private spawnImpact(x: number, y: number, z: number, color: number, size: number): void {
    if (this.impacts.length >= IMPACT_MAX) this.endImpact(0)
    // 정조준: 코앞에서 맞으면 번쩍임이 화면을 덮는다 — 가까울수록 작게
    if (this.fpsFirst) size *= Math.min(1, 0.2 + this.tmpV3.set(x, y, z).distanceTo(this.camera.position) * 0.16)
    let sprite = this.impactPool.pop()
    if (!sprite) sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }))
    const mat = sprite.material
    mat.color.setHex(color)
    mat.opacity = 1
    sprite.position.set(x, y, z)
    sprite.scale.setScalar(size * 0.5)
    this.scene.add(sprite)
    this.impacts.push({ sprite, life: 0.14, max: 0.14, size })
  }

  private spawnFlash(pos: THREE.Vector3, size: number, aim = 0): void {
    const light = this.takeLight(0xffc860, 6 * size, 5, 2)
    light.position.copy(pos)
    // 그려 둔 총구 불꽃: 번지는 별 + 뜨거운 심. 쏠 때마다 돌아가 매번 달라 보인다
    this.glow.spawn(pos.x, pos.y, pos.z, 0, 0, 0, 0.07, 0xffb050, size * 0.75, { tile: FX.star, grow: 1.5, gravity: 0 })
    this.glow.spawn(pos.x + Math.cos(aim) * size * 0.12, pos.y, pos.z + Math.sin(aim) * size * 0.12, 0, 0, 0, 0.05, 0xffd9a0, size * 0.4, { tile: FX.burst, grow: 1.3, gravity: 0 })
    this.flashes.push({ light, life: 0.06 })
  }

  /** 폭발: 불덩이 여럿 → 솟는 검은 연기 + 바닥 그을음 · 금. r = 범위(칸) */
  private explode(x: number, z: number, r: number, color = 0xff8a3a): void {
    const k = Math.min(2.6, r)
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2
      const d = i === 0 ? 0 : k * (0.15 + Math.random() * 0.35)
      this.glow.spawn(x + Math.cos(a) * d, 0.5 + Math.random() * 0.5, z + Math.sin(a) * d, Math.cos(a) * 0.012, 0.012, Math.sin(a) * 0.012, 0.28 + Math.random() * 0.22, color, k * (i === 0 ? 1.7 : 0.9), { tile: i % 2 ? FX.fire : FX.burst, grow: 1.7, gravity: 0 })
    }
    this.glow.spawn(x, 0.7, z, 0, 0, 0, 0.35, 0xffc070, k * 1.3, { tile: FX.sparks, grow: 1.7, gravity: 0, alpha: 0.7 })
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2
      const d = k * Math.random() * 0.5
      this.puff.spawn(x + Math.cos(a) * d, 0.5, z + Math.sin(a) * d, Math.cos(a) * 0.012, 0.014 + Math.random() * 0.01, Math.sin(a) * 0.012, 1.1 + Math.random() * 0.7, this.bright ? 0xfff0e4 : 0x2c2622, k * 0.55, { alpha: 0.6, grow: 2.1 })
    }
    this.blood?.add(x, z, r * 0.85, SCORCH)
  }

  /** 순간 빛 하나 (모아 둔 것을 다시 쓴다) */
  private takeLight(color: number, intensity: number, distance: number, decay: number): THREE.PointLight {
    const l = this.lightPool.pop() ?? new THREE.PointLight()
    l.color.setHex(color)
    l.intensity = intensity
    l.distance = distance
    l.decay = decay
    l.visible = true
    this.scene.add(l)
    return l
  }

  private endFlash(i: number): void {
    const f = this.flashes[i]
    this.scene.remove(f.light)
    this.lightPool.push(f.light)
    this.flashes.splice(i, 1)
  }

  private endImpact(i: number): void {
    const im = this.impacts[i]
    this.scene.remove(im.sprite)
    this.impactPool.push(im.sprite)
    this.impacts.splice(i, 1)
  }

  private endRing(i: number): void {
    const r = this.rings[i]
    this.scene.remove(r.mesh)
    this.ringPool.push(r.mesh)
    this.rings.splice(i, 1)
  }

  /** 빛 알갱이 (불꽃 · 마법 · 번개) — size 는 지난 상자 파편과 같은 눈금이라 자리만 바꿔 부른다 */
  private spawnGlow(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, color: number, size: number): void {
    this.glow.spawn(x, y, z, vx, vy, vz, life, color, size * 0.32, { gravity: 0.1 })
  }

  /** 바닥 먼지 색 — 이 지역 바닥색을 밝힌 것 */
  private dustColor(): number {
    return this.tmpColor.setHex(this.map.theme.floor).lerp(new THREE.Color(0xe8e0d0), 0.45).getHex()
  }

  /** 연기 · 먼지 한 뭉치 — 커지며 옅어진다 */
  private spawnPuff(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, color: number, size: number, alpha = 0.45): void {
    this.puff.spawn(x, y, z, vx, vy, vz, life, color, size, { alpha })
  }

  private spawnParticle(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, color: number, size: number, len?: number): void {
    // 넘치면 가장 오래된 것 자리에 (배열 앞쪽이 대체로 오래됐다)
    if (this.particles.length >= PART_MAX) this.particles.shift()
    const c = this.tmpColor.setHex(color)
    this.particles.push({
      x, y, z, rx: Math.random() * 3, rz: Math.random() * 3, size, r: c.r, g: c.g, b: c.b,
      vx, vy, vz, life, max: life, gravity: 0.35, spin: (Math.random() - 0.5) * 8, len,
    })
  }

  private spawnRing(x: number, z: number, r0: number, r1: number, life: number, color: number, thin = false, peak = 0.9): void {
    if (this.rings.length >= RING_MAX) this.endRing(0)
    // 셰이더는 하나를 같이 쓰고 값(색 · 투명도)이 고리마다 다르다
    const mesh = this.ringPool.pop() ?? decal(DC_WAVE, 0xffffff, 0xffffff, this.bright)
    const u = mesh.material.uniforms
    u.uShape.value = thin ? DC_CIRCLE : DC_WAVE
    u.uBody.value = 0
    ;(u.uC.value as THREE.Color).setHex(color)
    ;(u.uHot.value as THREE.Color).setHex(color).lerp(WHITE, this.bright ? 0.25 : 0.6)
    u.uA.value = peak
    mesh.scale.setScalar(r0)
    u.uS.value.setScalar(r0)
    mesh.position.set(x, 0.03, z)
    this.scene.add(mesh)
    this.rings.push({ mesh, life, max: life, r0, r1, peak, thin })
  }

  /**
   * 근접 궤적 띠 (2026-10-17 그래픽 개편 — 진짜 궤적): 칼끝이 호의 시작(조준 +half, 화면 오른쪽 아래)에서 끝(−half)으로 쓸고,
   * 꼬리가 따라온다(초승달 모양). 재질은 베기 부채꼴과 같은 MeshBasicMaterial(정점 색 없음) → 새 셰이더가 생기지 않는다
   */
  private spawnTrail(x: number, z: number, aim: number, w: WeaponDef): void {
    const range = ((w.meleeRange ?? 60) + 12) * U
    const half = ((w.meleeArc ?? 150) / 1024) * Math.PI * 2
    const thrust = w.family === 'rapier'
    const bright = this.bright
    let mesh = this.trailPool.pop()
    if (!mesh) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((TRAIL_N + 1) * 2 * 3), 3))
      // 그림 좌표(꼬리 0 → 머리 1 · 안 0 → 밖 1)와 법선 — 법선이 있어야 데우기 견본(warmKit 의 그림 있는 양면 투명)과 같은 셰이더를 쓴다
      const uv = new Float32Array((TRAIL_N + 1) * 2 * 2)
      const nor = new Float32Array((TRAIL_N + 1) * 2 * 3)
      for (let i = 0; i <= TRAIL_N; i++) {
        uv[i * 4] = uv[i * 4 + 2] = i / TRAIL_N
        uv[i * 4 + 3] = 1
        nor[i * 6 + 1] = nor[i * 6 + 4] = 1
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
      const idx: number[] = []
      for (let i = 0; i < TRAIL_N; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
      g.setIndex(idx)
      mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: this.trailTex, transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false }))
      mesh.frustumCulled = false
    }
    const mat = mesh.material as THREE.MeshBasicMaterial
    // ☀ 밝은 바닥에서는 더하기 혼합이 하얗게 묻힌다 → 보통 섞기 + 진한 장난감 색 (quarks 와 같은 규칙)
    mat.blending = bright ? THREE.NormalBlending : THREE.AdditiveBlending
    mat.color.setHex(w.family === 'violin' ? (bright ? 0xff5f9e : 0xff7a5a) : thrust ? (bright ? 0x3fc8ff : 0xeaf4ff) : bright ? 0xffb21f : 0xffe2a0)
    mat.opacity = 0
    mesh.position.set(x, 0.5, z)
    this.scene.add(mesh)
    this.trails.push({ mesh, t: 0, sweep: thrust ? 0.07 : 0.1, fade: 0.16, a0: aim + half, span: -2 * half, rIn: range * (thrust ? 0.8 : 0.6), rOut: range * 0.98, peak: bright ? 1 : 0.95 })
  }

  /** 궤적 띠 한 장을 지금 모양으로 (머리 = 지금 칼끝 · 꼬리는 호의 0.55 뒤 — 다 쓴 뒤엔 꼬리가 머리로 따라붙으며 사라진다 · 폭은 초승달) */
  private shapeTrail(tr: SwingTrail): void {
    const x = Math.min(1, tr.t / tr.sweep)
    const head = 1 - (1 - x) * (1 - x)
    const k = tr.t <= tr.sweep ? 0 : Math.min(1, (tr.t - tr.sweep) / tr.fade)
    const tail = Math.max(0, head - 0.55 * (1 - k))
    const pos = tr.mesh.geometry.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i <= TRAIL_N; i++) {
      const f = i / TRAIL_N
      const a = tr.a0 + tr.span * (tail + (head - tail) * f)
      // 초승달: 꼬리 · 머리는 뾰족하고 가운데가 두툼하다 (머리까지 두꺼우면 깃발처럼 보였다)
      const r0 = tr.rOut - (tr.rOut - tr.rIn) * Math.pow(Math.sin(Math.PI * f), 0.85)
      const c = Math.cos(a)
      const sn = Math.sin(a)
      pos.setXYZ(i * 2, c * r0, 0, sn * r0)
      pos.setXYZ(i * 2 + 1, c * tr.rOut, 0, sn * tr.rOut)
    }
    pos.needsUpdate = true
    ;(tr.mesh.material as THREE.MeshBasicMaterial).opacity = tr.peak * (1 - 0.5 * k)
  }

  private spawnSlash(x: number, z: number, aim: number, w: WeaponDef): void {
    if (w.family === 'violin') {
      // 실제로 맞는 부채꼴(사거리 meleeRange + 몸 · 각도 ±meleeArc)을 세 조각으로 — 오른쪽(+z 쪽, 시작)부터 왼쪽으로 쓸어 간다 (2026-10-08)
      const range = ((w.meleeRange ?? 60) + 12) * U
      const half = ((w.meleeArc ?? 150) / 1024) * Math.PI * 2
      for (let j = 0; j < 3; j++) {
        const key = `${w.id}|${j}`
        let g = this.slashGeo.get(key)
        if (!g) {
          g = arcUv(new THREE.RingGeometry(range * 0.38, range, 10, 1, -half + (j * 2 * half) / 3, (2 * half) / 3 + 0.02), 10)
          g.rotateX(-Math.PI / 2)
          this.slashGeo.set(key, g)
        }
        const mesh = this.slashPool.pop() ?? new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: this.slashTex, transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, blending: THREE.AdditiveBlending }))
        mesh.geometry = g
        const mat = mesh.material as THREE.MeshBasicMaterial
        // ☀ 밝은 바닥 · 벽 위에서는 더하기 빛 부채꼴이 흰 판으로 날아갔다 → 궤적 띠처럼 보통 섞기 + 진한 장난감 색 (2026-11-12)
        const bright = this.bright
        mat.blending = bright ? THREE.NormalBlending : THREE.AdditiveBlending
        mat.color.setHex(bright ? (j === 1 ? 0xff9fc4 : 0xff5f9e) : j === 1 ? 0xffb07a : 0xff7a5a)
        mat.opacity = 0
        mesh.scale.setScalar(1)
        mesh.position.set(x, 0.45, z)
        mesh.rotation.y = -aim
        mesh.visible = false
        this.scene.add(mesh)
        this.slashes.push({ mesh, life: 0.17, max: 0.17, delay: j * 0.045, peak: bright ? 0.8 : 1 })
      }
      return
    }
    let geo = this.slashGeo.get(w.id)
    if (!geo) {
      const range = ((w.meleeRange ?? 60) + 12) * U
      const half = ((w.meleeArc ?? 150) / 1024) * Math.PI * 2
      // 휘두르기는 바깥쪽 얇은 호(칼끝이 지나간 자리), 장검은 찌르는 쐐기
      const inner = range * (w.family === 'rapier' ? 0.3 : 0.74)
      geo = arcUv(new THREE.RingGeometry(inner, range, 20, 1, -half, half * 2), 20)
      geo.rotateX(-Math.PI / 2)
      this.slashGeo.set(w.id, geo)
    }
    const color = w.family === 'rapier' ? 0xeaf4ff : 0xffe2a0
    // 재질은 모아 두었다가 다시 쓴다 (2026-09-23): 휘두를 때마다 만들고 0.14초 뒤 해제했더니, 그 셰이더를 쓰는 재질이
    // 하나도 안 남는 순간 three 가 셰이더 프로그램까지 지워 다음 휘두르기에서 다시 컴파일했다(한 번에 100~150ms 멈춤)
    const mesh = this.slashPool.pop() ?? new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: this.slashTex, transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, blending: THREE.AdditiveBlending }))
    mesh.geometry = geo
    const mat = mesh.material as THREE.MeshBasicMaterial
    const bright = this.bright
    mat.blending = bright ? THREE.NormalBlending : THREE.AdditiveBlending
    mat.color.setHex(bright ? (w.family === 'rapier' ? 0x3fc8ff : 0xffb21f) : color)
    mat.opacity = bright ? 0.8 : 0.9
    mesh.scale.setScalar(1)
    mesh.position.set(x, 0.45, z)
    // 링 조각은 +x 가 가운데, 바닥에 눕히면 각이 -z 쪽으로 돈다 → y 축으로 -aim 만큼 돌리면 조준 방향
    mesh.rotation.y = -aim
    this.scene.add(mesh)
    this.slashes.push({ mesh, life: 0.14, max: 0.14 })
  }

  /** 막마다 나오는 괴물 종류 (막 무리 + 그 막 지역의 무리 · 우두머리 · 보스) — 모델 미리 받기용 */
  private static actKinds(act: number, tier: number): number[] {
    // 악몽 · 지옥은 손님 막의 괴물까지 (world.ts actPackKinds)
    const set = actPackKinds(act, tier)
    for (const a of AREAS) {
      if (a.act !== act) continue
      if (a.boss !== undefined) set.add(a.boss)
      if (a.unique) set.add(a.unique.kind)
    }
    return [...set]
  }

  // ---------- 프레임 ----------
  draw(prev: GameState, curr: GameState, alpha: number, dt: number, opts: RenderOptions): void {
    this.lastCurr = curr
    // 덮개는 늦어도 HOLD_MAX — 그리기보다 먼저 본다 (그리기가 거듭 실패하면 덮개가 영영 안 걷혔다)
    if (this.areaHold && !this.areaCompiling && this.ready && performance.now() > this.holdEnd) this.endHold()
    if (this.waiting) {
      this.holdAvg += (dt - this.holdAvg) * 0.2
      return this.coverOnly()
    }
    // 빛 상한으로 지난 프레임에 끈 빛을 먼저 되살린다 — 그 뒤 각자(등불 · 장판 …)가 제 켜짐을 정하고, padLights 가 다시 잰다
    for (const l of this.capped) l.visible = true
    this.capped.length = 0
    this.ensureRigs(curr)
    // 던전: 새 막에 들어서면 그 막 괴물의 실사 모델을 미리 받아 둔다 (마을에 있는 동안 받는다)
    if (curr.mode === 'dungeon') {
      const me = curr.players[opts.viewer ?? opts.localPlayer]
      const act = me ? areaDef(me.area).act : -1
      if (act >= 0 && act !== this.prefetchedAct) {
        this.prefetchedAct = act
        const kinds = Renderer3D.actKinds(act, curr.tier ?? 0)
        // 앞 막 괴물의 모델은 내려놓는다 (GPU 메모리 — 되돌아가면 다시 굽는다)
        this.monsterView.release(new Set(kinds), (f) => this.afterCompiles(f))
        this.monsterView.prefetch(kinds)
      }
    }
    // 역경직: 내 치명타 · 처치 · 정예·보스 쓰러짐에 연출(입자 · 괴물 몸짓)을 잠깐 거의 멈춘다 — sim 은 그대로 (그림만)
    const ts = (opts.timeScale ?? 1) * (this.hitStop > 0 ? 0.08 : 1) * (this.slowMo > 0 ? 0.35 : 1)
    this.hitStop = Math.max(0, this.hitStop - dt)
    this.slowMo = Math.max(0, this.slowMo - dt)
    this.lastDt = dt
    const viewer = opts.viewer ?? opts.localPlayer
    this.scoped =
      viewer >= 0 &&
      curr.players[viewer].alive &&
      curr.players[viewer].ads &&
      WEAPONS[curr.players[viewer].weapon].scope === true
    this.t += dt
    const sdt = dt * ts
    this.updateEffects(sdt)

    const n = curr.players.length
    const pos: { x: number; z: number }[] = []
    for (let i = 0; i < n; i++) {
      const a = prev.players[i]
      const b = curr.players[i]
      if (!a || !b.alive || b.aliveTicks <= 1) pos.push({ x: b.x * U, z: b.y * U })
      else pos.push({ x: (a.x + (b.x - a.x) * alpha) * U, z: (a.y + (b.y - a.y) * alpha) * U })
    }
    // 화면 위치 스무딩: 순간이동을 없앤다
    if (this.dispPos.length !== n) this.dispPos = pos.map((p) => ({ x: p.x, z: p.z }))
    for (let i = 0; i < n; i++) {
      const p = curr.players[i]
      const d = this.dispPos[i]
      const dx = pos[i].x - d.x
      const dz = pos[i].z - d.z
      const dist = Math.hypot(dx, dz)
      // 리스폰·난입·순간이동은 그대로 붙인다 (2타일 넘게 벌어지면 따라잡을 이유가 없다)
      if (!p.alive || p.aliveTicks <= 2 || dist > 2) {
        d.x = pos[i].x
        d.z = pos[i].z
      } else if (dist > 0.0001) {
        // 캐릭터 최고 속도(약 3.7px/tick ≈ 7타일/초)보다 넉넉히 빠른 상한
        const maxStep = Math.max(0.02, 11 * dt)
        const k = Math.min(1, maxStep / dist)
        d.x += dx * k
        d.z += dz * k
      }
      pos[i] = { x: d.x, z: d.z }
    }
    this.updateSandbags(curr)
    this.updateVision(curr, opts)
    this.announceBoss(curr)
    for (let i = 0; i < n; i++) this.updateRig(i, curr.players[i], pos[i], sdt)
    // 시야 밖 괴물 · 시체는 그리지 않는다 (2026-10-24 최적화: 인스턴스 메시는 통째로만 걸러져 ☀ 지역 17 에서 괴물 모델만 삼각형 160만 개 —
    // 화면에 없는 220마리까지 그렸다). 카메라는 이 뒤에 움직이니 지난 프레임 시야에 여유를 둔다
    this.cullMat.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)
    this.cullFrustum.setFromProjectionMatrix(this.cullMat)
    const sph = this.cullSphere
    this.monsterView.faceCam = this.fpsCam ? this.camera.position : null
    this.monsterView.update(prev, curr, alpha, sdt, (m) => this.hiddenM.has(m.id), (x, z, r) => {
      sph.center.set(x, 1, z)
      sph.radius = r + 1.5
      return this.cullFrustum.intersectsSphere(sph)
    })
    this.updateBullets(prev, curr, alpha)
    this.warmFaceStep()
    this.updateShots(prev, curr, alpha)
    this.updateGlobes(curr)
    this.updateDrops(curr, opts.localPlayer)
    this.updateMarkers(curr, opts.localPlayer)
    this.updatePortals(curr)
    this.updateObjects(curr, opts.localPlayer)
    this.updateZones(curr, opts.localPlayer)
    this.updateThrows(curr)
    this.updateAuras(curr, pos)
    this.updateLanterns(curr, pos)
    this.updateGiantLight(curr)
    this.updateCamera(curr, pos, dt, opts)
    // 3인칭(정조준 아님)만 카메라 코앞의 벽 · 나무 · 풀을 점무늬로 비운다
    setNearFade(this.fpsCam && !this.fpsFirst ? 1.3 : 0)
    // ☀ 쿼터뷰: 거대한 보스가 나를 덮으면 내 둘레를 비워 나와 바닥 예고가 보이게 (2026-12-22 검토 D4 · 🌙 쿼터뷰는 그대로)
    const holeAt = opts.localPlayer >= 0 && this.bright && !this.fpsCam && !this.bossCut && curr.monsters.some((m) => m.hp > 0 && isGiant(m)) ? pos[opts.localPlayer] : undefined
    if (holeAt) {
      const v = this.w2s.set(holeAt.x, 0.8, holeAt.z).project(this.camera)
      const sz = this.gl.getDrawingBufferSize(this.tmpV2)
      setBossHole(((v.x + 1) / 2) * sz.x, ((v.y + 1) / 2) * sz.y, sz.y * 0.17, (v.z + 1) / 2)
    } else setBossHole(0, 0, 0, 1)
    // 3인칭: 카메라 코앞의 연기 · 빛 알갱이 · 기호도 옅게 (화면을 덮지 않게 — spritefx SPRITE_NEAR · skillfx nearCam)
    SPRITE_NEAR.value = this.fpsCam && !this.fpsFirst ? 3 : 0
    if (this.bossTip && this.t - this.bossIntroAt > 3.7) {
      this.bossTip = false
      this.hud.notice('보스는 먼저 공격하기 전에는 움직이지 않는다 — 자리를 잡고, 준비되면 공격', '#ffcf6a', 5)
    }
    this.skillFx.nearCam = this.fpsCam && !this.fpsFirst ? this.camera.position : null
    this.updateViewGun(opts.localPlayer >= 0 ? curr.players[opts.localPlayer] : undefined, this.vis[opts.localPlayer]?.swing ?? 0)
    this.world.update(this.t, this.lightRef.x, this.lightRef.z)
    if (Math.abs(this.t - this.lodAt) > 0.25) {
      this.lodAt = this.t
      kitLod(this.fpsCam)
    }
    // 떠다니는 것: 던전만 (투기장은 끈다) · 지역이 바뀌면 그 막 · 분위기의 종류로
    const amb = curr.mode === 'dungeon' && curr.curArea >= 0
    if (amb && curr.curArea !== this.ambientArea) {
      this.ambientArea = curr.curArea
      const a = areaDef(curr.curArea)
      this.ambient.set(ambientFor(a.act, a.kind === 'town', this.bright))
    }
    this.ambient.update(this.t, this.camTarget.x, this.camTarget.z, this.dpr, amb ? 1 : 0)
    this.padLights()
    for (const f of this.afterPad.splice(0)) f()
    this.qualityStep()
    // 빈 묶음(파편 · 빛 알갱이 · 연기 · 핏자국 0개)은 숨긴다 — three 는 0개여도 패스마다 셰이더 고르기 · 유니폼 올리기를 한다 (괴물 묶음과 같은 규칙 · 2026-11-12)
    this.partMesh.visible = this.partMesh.count > 0
    this.glow.mesh.visible = this.glow.count > 0
    this.puff.mesh.visible = this.puff.count > 0
    if (this.blood) this.blood.mesh.visible = this.blood.mesh.count > 0

    // 시작 준비 중에는 그리지 않는다 (물체 만들기 · 갱신은 했다 — 준비가 그것들의 셰이더를 컴파일한다)
    if (!this.ready) return
    // 새 지역 셰이더를 비동기로 컴파일하는 동안: 3D 는 건너뛰고 페이드를 꽉 채워 둔다 (setMap)
    const compiling = this.areaCompiling
    if (compiling || this.areaHold) this.fade.t = this.fade.max
    // 색감: 지역(막 · 마을) · 보스가 깨어 있나에 따라 서서히 바뀐다
    if (this.post.enabled && curr.mode === 'dungeon' && curr.curArea >= 0) {
      const a = areaDef(curr.curArea)
      const boss = curr.monsters.some((m) => m.hp > 0 && m.st !== 0 && MONSTER_LIST[m.kind].boss)
      this.post.blend(gradeFor(a.act, a.kind === 'town', this.bright, boss), this.gradeSnap ? 1 : 1 - Math.exp(-dt * 2.5))
      this.gradeSnap = false
    }
    if (!compiling && this.areaHold && !this.holdTex) {
      this.holdTex = true
      this.holdQueue = [...this.sceneTextures(detail.lite)]
      // 새 지역의 바닥 · 벽 · 괴물 재질도 빛 수마다 데운다 — 준비 줄은 마을에서 한 번만 훑어, 새 지역 재질은 들어선 때의 빛 수로만
      // 컴파일된 채 첫 싸움에서 빛 수가 바뀌자 셰이더 15개를 한꺼번에 만들며 0.6초 멈췄다 (2026-10-23 계측). 이미 데운 것은 warmKeys 가 건너뛴다.
      // 먼저 치워진 물체의 줄을 버리고 열쇠를 돌려준다 (그 재질을 지금 장면 물체로 다시 줄 세우게)
      this.prepJobs = this.prepJobs.filter((j) => {
        if (j.t !== 'warm' || !this.gone.has(j.obj)) return true
        this.warmKeys.delete(j.k)
        return false
      })
      this.queueWarm(this.scene)
    }
    let busy = compiling
    if (!compiling && this.areaHold) {
      busy = this.uploadStep()
      if (!busy) {
        // 준비 줄(빛 수마다의 셰이더 · 텍스처)을 덮개 뒤에서 마저 한다 — 방을 만들고 마을에서 곧장 나오면 남아 있어,
        // 첫 싸움에서 빛 수가 바뀔 때마다 모든 재질을 다시 컴파일하며 0.3초씩 멈췄다 (2026-10-17 계측)
        const t1 = performance.now()
        do busy = this.prepStep(12)
        while (busy && performance.now() - t1 < 12 && performance.now() >= this.warmUntil)
        if (!busy) this.dryDraw(8)
        busy ||= this.holdNeeds() || this.warmBusy > 0
      }
    }
    // 준비가 남은 동안은 덮개만 그린다 — 가려진 3D · HUD 를 그리던 시간에 준비를 한다. 준비가 끝나면 그 밑에서 그려 본다
    // (첫 그리기의 멈칫 — 파이프라인 · 글꼴 — 이 걷힌 화면에 오지 않게)
    if (busy) {
      this.warmGood = 0
      this.holdAvg += (this.lastDt - this.holdAvg) * 0.2
      if (this.card) return this.coverOnly()
    } else {
      const r0 = performance.now()
      this.post.render(this.scene, this.camera)
      if (this.areaHold) {
        const d = this.lastDt
        const even = (performance.now() - r0 < 25 && d < 0.05) || d < this.holdAvg * 1.4
        // 열 장, 느린 PC 는 0.5초어치
        this.warmGood = even ? this.warmGood + Math.max(1, d / 0.05) : 0
        this.holdAvg += (d - this.holdAvg) * 0.2
        // 그림 덮개는 번쩍이고 지나가지 않게 적어도 0.7초
        if (this.card && performance.now() - this.holdAt < 700) this.warmGood = 0
        if (this.warmGood >= 10) this.endHold()
      }
    }

    // HUD
    this.hud.begin(dt)
    const st: ScreenText[] = this.texts.map((t) => {
      const k = t.life / t.max
      const p = this.worldToScreen(t.x, t.y + (1 - k) * 0.8, t.z)
      // 막 뜰 때 크게 튀었다가 제 크기로 (덕코프 숫자 느낌). 헤드샷은 더 크게 튄다
      // 옆으로 흩어지는 것(dx)은 화면 가로로 — 맵 x 에 더하면 쿼터뷰에서 오른쪽 아래로 흘러 숫자마다 뜨는 높이가 달랐다
      return { x: p.x + (t.sx ?? 0) + (t.dx ?? 0) * 40 * (1 - k), y: p.y, text: t.text, k, color: t.color, big: t.big, scale: 1 + (t.pop ?? 0.8) * Math.max(0, (k - 0.72) / 0.28) }
    })
    this.updateNav(curr, opts.localPlayer)
    this.drawMonsterBars(curr)
    this.drawKillXs(dt)
    this.drawTombs()
    this.drawUltWarn()
    this.drawDonWarn()
    this.drawChorus()
    this.drawOrphanSays(curr)
    // 바닥 이름표: 자리 이름(멈춰 있는 것)이 먼저 자리를 잡고, 아이템 이름이 그것을 비킨다 (placeLabel)
    this.uiRects = opts.uiRects ?? []
    this.labelRects.length = 0
    if (!(opts.showHud && this.mapOpen)) this.drawPlaceLabels(curr, opts.localPlayer)
    this.drawDropLabels(curr, opts.localPlayer, opts.itemsHeld === true, opts.cursor)
    this.hud.drawTexts(st)
    this.drawPings()
    this.drawMarkArrows()
    this.drawNameTags(curr, pos, opts)
    {
      // 체력이 30% 아래면 화면 가장자리가 붉게 숨 쉰다 (2026-10-08 손맛 — 심장 소리는 sfx)
      const me = opts.localPlayer >= 0 ? curr.players[opts.localPlayer] : undefined
      const frac = me && me.alive && !me.downed && me.maxHp > 0 ? me.hp / me.maxHp : 1
      this.hud.drawVignette(frac < 0.3 ? (0.3 - frac) / 0.3 : 0)
    }
    if (this.scoped && opts.cursor) {
      const me = pos[opts.localPlayer]
      this.drawScope(opts.cursor, this.worldToScreen(me.x, 0.6, me.z))
    }
    // 커서가 몬스터의 약점 위에 있는가 (보이는 것만) → 조준선 금색 = 지금 쏘면 치명타
    let cursorOn = false
    if (opts.cursor && opts.localPlayer >= 0 && curr.players[opts.localPlayer]?.alive) {
      const me = curr.players[opts.localPlayer]
      const w = this.fpsCam ? this.fpsAim(me) : this.aimPoint(opts.cursor.x, opts.cursor.y, curr, me)
      for (const m of curr.monsters) {
        if (m.hp <= 0 || this.hiddenM.has(m.id)) continue
        // 거대한 보스는 등 뒤에 있을 때만 금색 (sim 과 같은 규칙 — fromBehind)
        const giant = isGiant(m)
        if (Math.hypot(w.x - m.x, w.y - m.y) <= bodyR(m) * (giant ? 1 : HEAD_AIM_FRAC) && (!giant || fromBehind(m, me.x - m.x, me.y - m.y))) {
          cursorOn = true
          break
        }
      }
      if (!cursorOn && curr.mode === 'arena') {
        for (const p of curr.players) {
          if (p.id === me.id || !p.alive || p.left || this.hidden[p.id] || p.team === me.team) continue
          if (Math.hypot(w.x - p.x, w.y - p.y) <= PLAYER_RADIUS * HEAD_AIM_FRAC * headHitScale(p.char)) {
            cursorOn = true
            break
          }
        }
      }
    }
    this.drawDowned(curr, pos, opts)
    this.drawDownedNav(curr, pos, opts)
    this.drawZoneWarn(curr, opts.localPlayer)
    if (this.fade.t > 0) {
      // 실제 시간으로 (느린 화면 · 멈칫과 상관없이)
      this.fade.t = Math.max(0, this.fade.t - Math.min(0.05, this.lastDt))
      const k = this.fade.t / this.fade.max
      const ctx = this.hud.ctx
      ctx.fillStyle = `rgba(${this.fade.rgb},${(k * k * (3 - 2 * k)).toFixed(3)})`
      ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    }
    this.hud.drawMain(curr, { ...opts, cursorOn })
    if (opts.showHud) this.drawMinimap(curr, opts)
    if (opts.showHud && this.mapOpen && curr.mode === 'dungeon') this.drawFullMap(curr, opts)
    this.drawCard(this.fade.t / this.fade.max)
  }

  /** 모래주머니 · 던전 구조물이 닳으면 색이 어두워진다 (곧 터진다는 신호). 구조물은 부서진 것도 여기서 지운다 (재접속 · 리싱크 뒤에도 맞게) */
  private updateSandbags(curr: GameState): void {
    const cover = curr.cover?.[curr.curArea]
    if (cover) {
      for (const key in cover) {
        const i = Number(key)
        const k = Math.round(cover[i] / 200) / 5
        if (this.bagShown.get(i) === k) continue
        this.bagShown.set(i, k)
        if (k <= 0) {
          this.world.breakSandbag(i % this.map.w, Math.floor(i / this.map.w))
        }
        else this.world.setSandbagHealth(i % this.map.w, Math.floor(i / this.map.w), k)
      }
    }
    for (const key in curr.sandbags) {
      const i = Number(key)
      const k = Math.round((curr.sandbags[i] / SANDBAG_HP) * 5) / 5
      if (this.bagShown.get(i) === k) continue
      this.bagShown.set(i, k)
      this.world.setSandbagHealth(i % this.map.w, Math.floor(i / this.map.w), k)
    }
  }

  /** 시야: 나(와 아군)가 보는 곳만 밝히고, 그 밖의 적은 숨긴다. 관전(-1)이나 fog:false 면 전부 보인다 */
  /**
   * 보스 등장 (2026-09-19): 막 보스가 깨어나 처음 눈에 들어오면 이름 배너 · 한 줄 소개 · 화면 흔들림 · 카메라 펀치.
   * 깨어남 이벤트(wake)에는 종류가 없어서, 그리는 쪽이 "깨어 있고 보이는 보스" 를 처음 볼 때 한 번만 알린다.
   */
  /** 등장 장면은 sim 의 bossCut 이벤트로 (announce). 이것은 이미 깨어 있는 보스를 처음 본 때(난입 · 리싱크) */
  private announceBoss(curr: GameState): void {
    if (curr.mode !== 'dungeon') return
    for (const m of curr.monsters) {
      const def = MONSTER_LIST[m.kind]
      if (!def.boss || m.sum !== undefined || m.st === 0 || m.hp <= 0 || this.bossSeen.has(m.id) || this.hiddenM.has(m.id)) continue
      this.announce(m)
    }
  }

  /** 등장 장면 시간 (2초) */
  private endBossCut(dt: number): void {
    const c = this.bossCut
    if (!c) return
    c.t += dt
    if (c.t < 2) return
    this.bossCut = null
  }

  private announce(m: Monster): void {
    const def = MONSTER_LIST[m.kind]
    if (this.bossSeen.has(m.id)) return
    this.bossSeen.add(m.id)
    this.hud.banner(def.name, BOSS_INTRO[def.id] ?? '', '#ff8a5a')
    // 보스 방의 보스는 먼저 맞기 전에는 가만히 있다(v0.61.0) — 처음 온 사람은 모른다 (2026-09-25 사용자 고른 개선 2)
    // 알림은 등장 배너(3.2초 떠 있다 걷힌다)가 옅어진 뒤에 — 같이 띄우면 배너 글 바로 아래에 겹쳤다 (2026-11-12 검토). 머리 이름표도 그동안 숨긴다(drawBossPlate 부르는 곳)
    this.bossIntroAt = this.t
    if (isGiant(m) && m.hitTick < 0) this.bossTip = true
    this.shake = Math.max(this.shake, 0.3)
    this.punch = Math.max(this.punch, 0.5)
    // 등장 장면: 카메라가 보스 쪽으로 다가갔다 돌아온다 (2초). 위아래 검은 띠는 없고 그동안 시야 안개도 걷는다(updateVision) —
    // 2026-10-22 사용자: "암막을 모두 걷어서 보스가 제대로 보이게"
    this.bossCut = { x: m.x * U, z: m.y * U, t: 0 }
    // quarks: 등장 — 발밑에서 솟는 반짝임 · 사방 불티 · 연기
    this.quarks.burst('cast', m.x * U, 0.2, m.y * U, 30, { speed: 1.4 })
    this.quarks.burst('blast', m.x * U, 1.2, m.y * U, 40, { speed: 1.8 })
    this.quarks.burst('smoke', m.x * U, 0.4, m.y * U, 6)
  }

  private updateVision(curr: GameState, opts: RenderOptions): void {
    const lp = opts.viewer ?? opts.localPlayer
    // ☀ 철면수심전용은 시야 안개가 없다 — 다 보인다 (2026-10-08 사용자: "밝은 맵인데 안개가 괜히 성능 낭비와 품질 저하를 부른다 — 아예 없애줘").
    // 후원 "시야 축소" 가 걸린 동안만 안개를 쓴다(돈을 낸 효과 — 그때는 구조물도 재질에서 부드럽게 흐려진다, vision.ts fogStructures)
    const darkNow = lp >= 0 && (curr.players[lp]?.don?.[DON_DARK] ?? 0) > 0
    // 보스 등장 장면 동안은 안개를 걷는다 (2026-10-22 — 카메라가 보스 쪽으로 가는데 보스가 어둠 속이었다)
    const fog = (opts.fog ?? true) && lp >= 0 && (!this.bright || darkNow) && !this.bossCut
    this.vision.setVisible(fog)
    const n = curr.players.length
    if (this.hidden.length !== n) this.hidden = curr.players.map(() => false)
    if (!fog) {
      this.hidden.fill(false)
      this.hiddenM.clear()
      this.monsterView.edgeShade = null
      this.fogR = 0
      return
    }
    const me = curr.players[lp]
    const viewers: Viewer[] = []
    for (const p of curr.players) {
      if (p.team !== me.team || !p.alive || p.left) continue
      viewers.push({ x: p.x, y: p.y })
    }
    if (viewers.length > 0) this.lastViewer = { x: me.alive ? me.x : viewers[0].x, y: me.alive ? me.y : viewers[0].y }
    else if (this.lastViewer) viewers.push(this.lastViewer) // 죽어 있는 동안은 마지막 자리에서 본다
    // 후원 "시야 축소"(옛 이름 암흑 · key dark — core/donate.ts): 보는 사람에게 걸려 있으면 코앞만 보인다 — 동료 시야도 같이 좁힌다(함께 보면 암흑이 풀려 버린다)
    const dark = (me.don?.[DON_DARK] ?? 0) > 0
    const radius = dark ? DARK_VIEW_TILES : VIEW_RADIUS_TILES * (this.scoped ? 1.8 : 1)
    this.vision.update(viewers, radius)
    // 🌙 3인칭: 괴물도 바닥처럼 시야 끝(반경 74% ~)에서 어둡게 녹는다 — 화면 가운데라 툭 나타나는 것이 잘 보였다 (2026-10-25 검토)
    if (this.fpsCam) {
      const r0 = radius * 0.74
      const r1 = radius
      this.monsterView.edgeShade = (x, z) => {
        let d = Infinity
        for (const v of viewers) d = Math.min(d, Math.hypot(x - v.x * U, z - v.y * U))
        const k = Math.min(1, Math.max(0, (d - r0) / (r1 - r0)))
        return 1 - 0.8 * k * k * (3 - 2 * k)
      }
    } else this.monsterView.edgeShade = null
    this.vision.draw(this.gl)
    if (this.seenT.length !== n) this.seenT = curr.players.map(() => 0)
    // 몬스터: 시야 안(벽에 가리지 않고 반경 안)일 때만 그린다. 경계에서 깜빡이지 않게 0.22초 남긴다
    const rpx = radius * 32
    this.fogR = rpx
    // 괴물마다 클로저 · 프레임마다 Set 을 만들지 않는다 (2026-11-12 계측: 여기서 2.6 MB/초)
    const seeAt = (x: number, y: number, br: number) => canSee(this.map, viewers, x, y, rpx + br)
    for (const m of curr.monsters) {
      let near = false
      // 거대한 보스는 몸 가장자리 넷도 본다 — 가운데만 보면 결투장 둘레 벽 뒤로 가운데가 숨는 순간 온몸이 사라졌다
      // (2026-09-24 사용자: "도살자가 갑자기 맵에서 없어진다")
      const br = isGiant(m) ? bodyR(m) : 0
      for (const v of viewers) {
        if ((m.x - v.x) ** 2 + (m.y - v.y) ** 2 <= (rpx + 40 + br) ** 2) {
          near = true
          break
        }
      }
      const vis =
        m.mark > 0 ||
        (near && (seeAt(m.x, m.y, br) || (br > 0 && (seeAt(m.x + br, m.y, br) || seeAt(m.x - br, m.y, br) || seeAt(m.x, m.y + br, br) || seeAt(m.x, m.y - br, br)))))
      const t = vis ? 0.22 : Math.max(0, (this.seenM.get(m.id) ?? 0) - this.lastDt)
      this.seenM.set(m.id, t)
      if (t > 0) this.hiddenM.delete(m.id)
      else this.hiddenM.add(m.id)
    }
    // 사라진 괴물의 기억은 수가 어긋날 때만 훑어 지운다 (위에서 지금 괴물마다 한 칸씩 적었다 — 수가 같으면 남은 것이 없다)
    if (this.seenM.size !== curr.monsters.length) {
      const live = new Set<number>()
      for (const m of curr.monsters) live.add(m.id)
      this.seenM.forEach((_t, id) => {
        if (live.has(id)) return
        this.seenM.delete(id)
        this.hiddenM.delete(id)
      })
    }
    for (let i = 0; i < n; i++) {
      const p = curr.players[i]
      if (!p.alive || p.left) {
        // 죽어 있는 동안은 '보였다' 는 기억을 지운다.
        // 안 그러면 죽기 직전의 기억(0.22초)이 남아, **리스폰하는 순간 새 자리가 미니맵에 잠깐 드러난다.**
        this.seenT[i] = 0
        this.hidden[i] = true
        continue
      }
      const visible = p.team === me.team || canSee(this.map, viewers, p.x, p.y, radius * 32)
      // 경계에서 깜빡이지 않도록 잠깐 남긴다
      if (visible) this.seenT[i] = 0.22
      else this.seenT[i] = Math.max(0, this.seenT[i] - this.lastDt)
      this.hidden[i] = this.seenT[i] <= 0
    }
  }

  /** 저격 조준경: 커서 둘레만 남기고 어둡게 + 십자선 */
  private drawScope(cur: { x: number; y: number }, self: { x: number; y: number }): void {
    const ctx = this.hud.ctx
    // 구멍은 월드 넓이에 묶인다 — 논리 높이가 커져도 보이는 땅이 같게 VIEW_K 를 곱한다
    const r = 210 * VIEW_K
    // 내 주변에도 구멍을 낸다 — 조준경을 켠 채로도 붙는 적을 볼 수 있게
    const rs = 132 * VIEW_K
    const DARK = 'rgba(4,6,4,0.85)'
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, VIEW_W, VIEW_H)
    ctx.arc(cur.x, cur.y, r, 0, Math.PI * 2, true)
    ctx.moveTo(self.x + rs, self.y)
    ctx.arc(self.x, self.y, rs, 0, Math.PI * 2, true)
    ctx.fillStyle = DARK
    ctx.fill('evenodd')
    ctx.restore()
    for (const [cx, cy, rad, inner] of [
      [cur.x, cur.y, r, 0.6],
      [self.x, self.y, rs, 0.45],
    ] as const) {
      const g = ctx.createRadialGradient(cx, cy, rad * inner, cx, cy, rad)
      g.addColorStop(0, 'rgba(0,0,0,0)')
      g.addColorStop(1, DARK)
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(cx, cy, rad, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.strokeStyle = 'rgba(20,24,18,0.95)'
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.arc(cur.x, cur.y, r + 2, 0, Math.PI * 2)
    ctx.stroke()
    // 발사 섬광: 조준경 테두리가 금빛으로 번쩍이고 안쪽이 하얗게 밝아진다 — 쐈다는 걸 눈으로 알게
    if (this.scopeFlash > 0) {
      const f = this.scopeFlash
      ctx.strokeStyle = `rgba(255,214,90,${(0.9 * f).toFixed(3)})`
      ctx.lineWidth = 6 + 10 * f
      ctx.beginPath()
      ctx.arc(cur.x, cur.y, r + 2, 0, Math.PI * 2)
      ctx.stroke()
      const g2 = ctx.createRadialGradient(cur.x, cur.y, 0, cur.x, cur.y, r)
      g2.addColorStop(0, `rgba(255,245,210,${(0.35 * f).toFixed(3)})`)
      g2.addColorStop(1, 'rgba(255,245,210,0)')
      ctx.fillStyle = g2
      ctx.beginPath()
      ctx.arc(cur.x, cur.y, r, 0, Math.PI * 2)
      ctx.fill()
    }
    // 십자선
    ctx.strokeStyle = 'rgba(220,230,210,0.75)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(cur.x - r, cur.y)
    ctx.lineTo(cur.x - 16, cur.y)
    ctx.moveTo(cur.x + 16, cur.y)
    ctx.lineTo(cur.x + r, cur.y)
    ctx.moveTo(cur.x, cur.y - r)
    ctx.lineTo(cur.x, cur.y - 16)
    ctx.moveTo(cur.x, cur.y + 16)
    ctx.lineTo(cur.x, cur.y + r)
    ctx.stroke()
    // 눈금
    ctx.strokeStyle = 'rgba(220,230,210,0.55)'
    for (let i = 1; i <= 4; i++) {
      const y = cur.y + i * 26
      const half = 10 - i
      ctx.beginPath()
      ctx.moveTo(cur.x - half, y)
      ctx.lineTo(cur.x + half, y)
      ctx.stroke()
    }
    ctx.fillStyle = 'rgba(220,230,210,0.9)'
    ctx.beginPath()
    ctx.arc(cur.x, cur.y, 1.6, 0, Math.PI * 2)
    ctx.fill()
  }

  /** 왼쪽 위 미니맵 */
  /**
   * 미니맵 (2026-09-05 재설계): 전체 맵이 아니라 **내 주변만**, 실제 화면과 같은 방향으로 돌린 네모 창.
   * 전에는 맵 전체를 위에서 본 그림이라 "화면에서 위" 와 "미니맵에서 위" 가 45° 어긋나 방향을 한 번 머리로 돌려야 했다.
   * 지금은 월드 방향 → 화면 방향과 같은 회전(카메라 요)을 미니맵에도 걸고, 나를 가운데 둔다.
   * 관전 중이면 보고 있는 사람이 가운데.
   */
  private drawMinimap(curr: GameState, opts: RenderOptions, bake?: CanvasRenderingContext2D): void {
    const map = this.map
    if (!this.miniCanvas) this.miniCanvas = this.world.mapCanvas?.() ?? renderMapTiles(map)
    const ctx = bake ?? this.hud.ctx
    const S = MINIMAP_SIZE
    // 디아블로 4 처럼 오른쪽 위 (그 아래에 목표 추적이 붙는다)
    const x = VIEW_W - 16 - S
    const y = 16
    const cx = x + S / 2
    const cy = y + S / 2
    const lp = opts.localPlayer
    const viewer = opts.viewer ?? lp
    const center = viewer >= 0 ? curr.players[viewer] : null
    // 가운데: 보는 사람. 없으면(시네마틱) 맵 가운데
    const mx = center ? center.x / TILE : map.w / 2
    const my = center ? center.y / TILE : map.h / 2
    // 화면 방향과 맞추는 회전: 월드 +x 가 화면에서 어느 쪽인지
    const d = worldDirToScreen(1, 0)
    const rot = Math.atan2(d.y, d.x)
    if (!bake) {
      // 바탕 · 점은 구워 두고 1초에 30번만 다시 그린다 (hud.baked — 2026-11-12: 괴물 수백을 프레임마다 세 번 훑어 그렸다).
      // 동료 이름 · 목표 화살표는 창 밖(가장자리)에도 그리므로 그 위에 프레임마다
      this.hud.baked('mini', x - 12, y - 12, S + 24, S + 24, 33, (c) => this.drawMinimap(curr, opts, c))
      this.drawMiniMates(curr, opts, x, y, S, mx, my, rot)
      this.drawMiniGoal(x, y, S, mx, my, rot)
      this.drawCompass()
      return
    }
    ctx.save()
    // 테두리: 쇠 바탕 + 금선 두 겹 (한 줄짜리 얇은 테는 싸구려로 보인다 — 2026-09-20)
    const frame = ctx.createLinearGradient(0, y - 6, 0, y + S + 6)
    frame.addColorStop(0, 'rgba(30,25,20,0.92)')
    frame.addColorStop(1, 'rgba(10,9,8,0.92)')
    ctx.fillStyle = frame
    roundRect(ctx, x - 7, y - 7, S + 14, S + 14, 10)
    ctx.fill()
    ctx.strokeStyle = 'rgba(201,162,74,0.55)'
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.strokeStyle = 'rgba(241,213,138,0.22)'
    ctx.lineWidth = 1
    roundRect(ctx, x - 3, y - 3, S + 6, S + 6, 7)
    ctx.stroke()
    // 네 모서리 마름모
    ctx.fillStyle = 'rgba(201,162,74,0.7)'
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const px = x - 7 + dx * (S + 14)
      const py = y - 7 + dy * (S + 14)
      ctx.save()
      ctx.translate(px, py)
      ctx.rotate(Math.PI / 4)
      ctx.fillRect(-2.6, -2.6, 5.2, 5.2)
      ctx.restore()
    }
    // 네모 창 안만 그린다
    ctx.beginPath()
    roundRect(ctx, x, y, S, S, 6)
    ctx.clip()
    ctx.fillStyle = '#05070a'
    ctx.fillRect(x, y, S, S)
    ctx.translate(cx, cy)
    ctx.rotate(rot)
    ctx.scale(MINIMAP_PX_PER_TILE, MINIMAP_PX_PER_TILE)
    ctx.translate(-mx, -my)
    ctx.globalAlpha = 0.92
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(this.miniCanvas, 0, 0, map.w, map.h)
    // 바닥이 너무 밝아 어두운 던전 화면에서 종이처럼 떴다 → 갈색 어둠을 한 겹 덮는다 (2026-09-20)
    ctx.globalAlpha = this.bright ? 0.08 : 0.25
    ctx.fillStyle = '#140e08'
    ctx.fillRect(0, 0, map.w, map.h)
    ctx.globalAlpha = 1
    const rp = 1 / MINIMAP_PX_PER_TILE // 타일 좌표계에서 1px
    this.drawRoute(ctx, rp)
    // 보이는 몬스터: 작은 빨간 점 (잠든 것은 어둡게). 색마다 한 경로로 모아 한 번에 칠한다 — 점마다 색 · 칠하기를 하면 괴물 수백에 수백 번이었다 (2026-10-25)
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath()
      for (const m of curr.monsters) {
        if (m.hp <= 0 || (this.hiddenM.has(m.id) && lp >= 0) || MONSTER_LIST[m.kind].attack === 'flee') continue
        if ((m.st === 0) !== (pass === 0)) continue
        ctx.rect(m.x / TILE - 1.6 * rp, m.y / TILE - 1.6 * rp, 3.2 * rp, 3.2 * rp)
      }
      ctx.fillStyle = pass === 0 ? '#7a3a34' : '#ff5a4a'
      ctx.fill()
    }
    // 정예 · 우두머리는 주황 큰 점 — 무리 속에서 고비가 어디인지 (2026-11-12 검토)
    ctx.beginPath()
    for (const m of curr.monsters) {
      if (m.elite <= 0 || m.hp <= 0 || (this.hiddenM.has(m.id) && lp >= 0)) continue
      ctx.rect(m.x / TILE - 2.4 * rp, m.y / TILE - 2.4 * rp, 4.8 * rp, 4.8 * rp)
    }
    ctx.fillStyle = '#ffa53a'
    ctx.fill()
    // 아직 안 연 상자 · 안 쓴 제단 — 몰려가다 지나치지 않게 (objmarks)
    for (const o of curr.objects) if (objShown(o, center)) drawObjMark(ctx, o.kind, o.x / TILE, o.y / TILE, 6 * rp, rot)
    for (const m of curr.monsters) {
      if (m.hp <= 0 || (this.hiddenM.has(m.id) && lp >= 0)) continue
      if (MONSTER_LIST[m.kind].attack === 'flee') {
        // 보물 고블린: 금빛 큰 점 + 깜빡이는 테
        ctx.fillStyle = '#ffd84a'
        ctx.beginPath()
        ctx.arc(m.x / TILE, m.y / TILE, 3.6 * rp, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = '#ffd84a'
        ctx.lineWidth = 1.4 * rp
        ctx.beginPath()
        ctx.arc(m.x / TILE, m.y / TILE, (6 + Math.sin(this.t * 6) * 1.5) * rp, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
    for (let i = 0; i < curr.players.length; i++) {
      const p = curr.players[i]
      if (!p.alive || p.left) continue
      const mine = i === lp
      const ally = !mine && lp >= 0 && p.team === curr.players[lp].team
      if (!mine && !ally && this.hidden[i] && lp >= 0) continue // 투기장: 안 보이는 적은 미니맵에도 없다
      const px = p.x / TILE
      const py = p.y / TILE
      ctx.fillStyle = p.downed ? '#ff8a7a' : mine ? '#ffd84a' : ally ? '#5aa9ff' : '#ff5a4a'
      ctx.beginPath()
      ctx.arc(px, py, (mine ? 3.6 : 3) * rp, 0, Math.PI * 2)
      ctx.fill()
      if (mine || ally) {
        const r = angleToRad(p.aim)
        ctx.strokeStyle = mine ? '#ffd84a' : '#5aa9ff'
        ctx.lineWidth = 1.6 * rp
        ctx.beginPath()
        ctx.moveTo(px, py)
        ctx.lineTo(px + Math.cos(r) * 10 * rp, py + Math.sin(r) * 10 * rp)
        ctx.stroke()
      }
    }
    // 팀 신호(V): 초록 마름모. 미니맵을 주변만 보여 주게 바꾼 뒤로는 창 밖이면 아래 화면 가장자리 화살표가 맡는다 (2026-09-05)
    for (const m of this.marks) {
      const r = 3.2 * rp
      ctx.globalAlpha = Math.min(1, m.life * 2)
      ctx.fillStyle = '#7ee0a0'
      ctx.beginPath()
      ctx.moveTo(m.x, m.z - r)
      ctx.lineTo(m.x + r, m.z)
      ctx.lineTo(m.x, m.z + r)
      ctx.lineTo(m.x - r, m.z)
      ctx.closePath()
      ctx.fill()
    }
    ctx.globalAlpha = 1
    // 회복 구슬: 초록 십자 (흰 테두리) · 힐팩(투기장): 흰 네모에 빨간 십자
    for (const g of curr.globes) {
      if (g.share) {
        const px = g.x / TILE
        const py = g.y / TILE
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(px - 3 * rp, py - 1.2 * rp, 6 * rp, 2.4 * rp)
        ctx.fillRect(px - 1.2 * rp, py - 3 * rp, 2.4 * rp, 6 * rp)
        ctx.fillStyle = '#1fc85a'
        ctx.fillRect(px - 2.3 * rp, py - 0.6 * rp, 4.6 * rp, 1.2 * rp)
        ctx.fillRect(px - 0.6 * rp, py - 2.3 * rp, 1.2 * rp, 4.6 * rp)
      } else {
        const px = g.x / TILE
        const py = g.y / TILE
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(px - 2.4 * rp, py - 2.4 * rp, 4.8 * rp, 4.8 * rp)
        ctx.fillStyle = '#f25c4c'
        ctx.fillRect(px - 0.7 * rp, py - 1.7 * rp, 1.4 * rp, 3.4 * rp)
        ctx.fillRect(px - 1.7 * rp, py - 0.7 * rp, 3.4 * rp, 1.4 * rp)
      }
    }
    // 출구(주황 네모 — 디아블로도 지역 출구는 지도에 보인다) · 웨이포인트(푸른 마름모) · 타운 포털(푸른 원)
    if (curr.mode === 'dungeon' && curr.curArea >= 0) {
      const l = areaLayout(curr.curArea, this.map)
      for (const e of l.exits) {
        ctx.strokeStyle = isTown(e.to) ? '#ffd88a' : '#ff9a5a'
        ctx.lineWidth = 2 * rp
        ctx.strokeRect(e.x / TILE - 3 * rp, e.y / TILE - 3 * rp, 6 * rp, 6 * rp)
      }
      if (l.wp) {
        ctx.fillStyle = '#7ab8ff'
        ctx.beginPath()
        ctx.moveTo(l.wp.x / TILE, l.wp.y / TILE - 3.5 * rp)
        ctx.lineTo(l.wp.x / TILE + 3.5 * rp, l.wp.y / TILE)
        ctx.lineTo(l.wp.x / TILE, l.wp.y / TILE + 3.5 * rp)
        ctx.lineTo(l.wp.x / TILE - 3.5 * rp, l.wp.y / TILE)
        ctx.fill()
      }
      for (const q of curr.portals) {
        const at = isTown(curr.curArea) ? townPortalSpot(l, q.owner) : q.area === curr.curArea ? q : null
        if (!at) continue
        ctx.strokeStyle = '#5a8cff'
        ctx.lineWidth = 2 * rp
        ctx.beginPath()
        ctx.arc(at.x / TILE, at.y / TILE, 3 * rp, 0, Math.PI * 2)
        ctx.stroke()
      }
      // 마을 NPC (2026-09-20 요청): 종류마다 다른 색 점. 촌장은 맡거나 보고할 것이 있으면 노란 테가 깜빡인다
      const meQ = elderMarks(lp >= 0 ? curr.players[lp]?.quests ?? [] : [])
      for (const n of townNpcs(curr.curArea)) {
        const busy = n.id === 'elder' && (meQ.offer || meQ.report)
        const r = (busy ? 4 : 3.2) * rp
        ctx.beginPath()
        ctx.arc(n.x / TILE, n.y / TILE, r, 0, Math.PI * 2)
        ctx.fillStyle = NPC_DOT[n.id] ?? '#e8d6a8'
        ctx.fill()
        // 바닥색에 묻히지 않게 테두리
        ctx.strokeStyle = 'rgba(8,7,6,0.85)'
        ctx.lineWidth = 1.2 * rp
        ctx.stroke()
        if (busy) {
          ctx.strokeStyle = '#ffd84a'
          ctx.lineWidth = 1.4 * rp
          ctx.beginPath()
          ctx.arc(n.x / TILE, n.y / TILE, r + (2 + Math.sin(this.t * 4) * 1.2) * rp, 0, Math.PI * 2)
          ctx.stroke()
          // 점 위에 ! · ? (2026-09-27 — 미니맵에서도 무엇이 있는지 보이게)
          ctx.save()
          ctx.font = `900 ${Math.round(11 * rp)}px sans-serif`
          ctx.textAlign = 'center'
          ctx.textBaseline = 'alphabetic'
          ctx.lineWidth = 2.5 * rp
          ctx.strokeStyle = 'rgba(8,7,6,0.9)'
          const mk = meQ.report ? '?' : '!'
          // 미니맵은 기울여 그린다 — 글자만 똑바로 세운다
          ctx.translate(n.x / TILE, n.y / TILE)
          ctx.rotate(-rot)
          ctx.strokeText(mk, 0, -r - 3 * rp)
          ctx.fillStyle = '#ffd84a'
          ctx.fillText(mk, 0, -r - 3 * rp)
          ctx.restore()
        }
      }
    }
    // 단군란 패시브(중계): 시야 밖 총성 위치를 미니맵에도 찍는다(창 안이면). 화면 가장자리 화살표만으로는
    // 방향은 알아도 거리를 모른다 (2026-09-05 요청). 좌표는 이미 타일 단위(x·U)
    for (const g of this.pings) {
      const k = 1 - g.life / g.max
      ctx.globalAlpha = Math.min(1, g.life * 2)
      ctx.strokeStyle = '#ffd84a'
      ctx.lineWidth = 1.5 * rp
      ctx.beginPath()
      ctx.arc(g.x, g.z, (3.5 + k * 6) * rp, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = '#ff5a4a'
      ctx.beginPath()
      ctx.arc(g.x, g.z, 3 * rp, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    ctx.restore()
    // 창 테두리 안쪽 십자 눈금 (가운데가 나라는 표시)
    ctx.save()
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(cx - 6, cy)
    ctx.lineTo(cx + 6, cy)
    ctx.moveTo(cx, cy - 6)
    ctx.lineTo(cx, cy + 6)
    ctx.stroke()
    ctx.restore()
  }

  /**
   * 길 안내 (2026-12-24 사용자: "바닥의 화살표 내비게이션이 눈에 잘 안 띈다 — 없애고 미니맵 왼쪽에 실시간 나침반 같은 걸로"):
   * 갈 곳 = 퀘스트가 가리키는 곳, 없으면 다음 지역 출구. 내 자리에서 거기까지의 길을 0.1초마다 흐름장(괴물이 쓰는 길찾기)으로 재서
   * ① 나침반(drawCompass — 지금 걸어갈 방향 · 남은 거리) ② 미니맵 · 전체 지도의 금빛 길 ③ 갈 곳 위의 ▼ 가 함께 쓴다
   */
  private nav: { x: number; y: number; label: string; dir: number; left: number; pts: { x: number; y: number }[] } | null = null
  private navAt = -1
  private updateNav(curr: GameState, lp: number): void {
    if (this.nav && this.t - this.navAt < 0.1) return
    this.navAt = this.t
    this.nav = null
    const me = lp >= 0 ? curr.players[lp] : undefined
    if (!me || !me.alive || me.downed || me.area !== curr.curArea) return
    const to = this.navGoal(curr, lp)
    if (!to) return
    const map = this.map
    const field = flowField(map, Math.floor(to.y / TILE) * map.w + Math.floor(to.x / TILE))
    const left = field[Math.floor(me.y / TILE) * map.w + Math.floor(me.x / TILE)]
    if (!(left >= 0)) return
    const pts = flowPath(map, field, me.x, me.y, 600)
    const at = flowAhead(map, pts, me.x, me.y) ?? to
    this.nav = { ...to, dir: Math.atan2(at.y - me.y, at.x - me.x), left, pts }
  }

  /** 길 안내의 갈 곳 */
  private navGoal(curr: GameState, lp: number): { x: number; y: number; label: string } | null {
    if (curr.mode !== 'dungeon' || curr.curArea < 0) return null
    const q = this.questTarget(curr, lp)
    if (q) return q
    const l = areaLayout(curr.curArea, this.map)
    const def = areaDef(curr.curArea)
    if (def.gate !== undefined && l.special && gateOpen(def, curr.players[lp])) return { ...l.special, label: AREAS[def.gate].name }
    // 이 막에서 더 안쪽(번호가 큰) 지역으로 가는 출구 — 마을 · 앞 지역으로 되돌아가는 출구는 빼고
    let best: { x: number; y: number; to: number; gate?: boolean } | null = null
    for (const e of l.exits) if (!isTown(e.to) && e.to > curr.curArea && (!best || e.to > best.to)) best = e
    return best && { x: best.x, y: best.y, label: AREAS[best.gate ? gateTarget(curr.curArea, curr.players[lp].wps) : best.to].name }
  }

  /** 지도 좌표계(타일)에서 남은 길을 금빛 선으로 */
  private drawRoute(ctx: CanvasRenderingContext2D, px: number): void {
    const n = this.nav
    if (!n || n.pts.length < 2) return
    ctx.save()
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (const q of n.pts) ctx.lineTo(q.x / TILE, q.y / TILE)
    ctx.strokeStyle = 'rgba(30,18,0,0.7)'
    ctx.lineWidth = 4.2 * px
    ctx.stroke()
    ctx.strokeStyle = '#ffd84a'
    ctx.lineWidth = 2.2 * px
    ctx.stroke()
    ctx.restore()
  }

  /** 나침반 바늘의 화면 각도 (서서히 따라간다) */
  private needle = 0
  /** 미니맵 왼쪽의 나침반: 바늘 = 지금 걸어갈 방향 · 아래 = 어디로 · 몇 걸음 */
  private drawCompass(): void {
    const n = this.nav
    if (!n) return
    const ctx = this.hud.ctx
    const R = 60
    const cx = VIEW_W - 16 - MINIMAP_SIZE - 7 - 18 - R
    const cy = 16 + R
    const want = this.screenAngle(Math.cos(n.dir), Math.sin(n.dir))
    this.needle += angDiff(want, this.needle) * (1 - Math.exp(-this.lastDt * 12))
    const north = this.screenAngle(0, -1)
    ctx.save()
    ctx.translate(cx, cy)
    // 판: 미니맵과 같은 쇠 바탕 + 금테
    ctx.beginPath()
    ctx.arc(0, 0, R, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(14,11,9,0.86)'
    ctx.fill()
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(201,162,74,0.85)'
    ctx.stroke()
    // 눈금 · 북쪽 (시점을 돌리면 판이 돈다)
    ctx.strokeStyle = 'rgba(241,213,138,0.5)'
    ctx.lineWidth = 2
    ctx.beginPath()
    for (let k = 1; k < 8; k++) {
      const a = north + (k * Math.PI) / 4
      const r = k % 2 ? R - 7 : R - 10
      ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
      ctx.lineTo(Math.cos(a) * (R - 3), Math.sin(a) * (R - 3))
    }
    ctx.stroke()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '700 13px "IBM Plex Sans KR", "Malgun Gothic", sans-serif'
    ctx.fillStyle = '#ff8a7a'
    ctx.fillText('북', Math.cos(north) * (R - 13), Math.sin(north) * (R - 13))
    const near = n.left < 3
    if (near) {
      // 다 왔다: 바늘 대신 두근거리는 점
      ctx.beginPath()
      ctx.arc(0, 0, 15 + Math.sin(this.t * 6) * 4, 0, Math.PI * 2)
      ctx.fillStyle = '#ffd84a'
      ctx.fill()
    } else {
      ctx.rotate(this.needle)
      ctx.beginPath()
      ctx.moveTo(R - 17, 0)
      ctx.lineTo(-23, -23)
      ctx.lineTo(-11, 0)
      ctx.lineTo(-23, 23)
      ctx.closePath()
      ctx.lineJoin = 'round'
      ctx.lineWidth = 5
      ctx.strokeStyle = 'rgba(30,18,0,0.9)'
      ctx.stroke()
      ctx.fillStyle = '#ffd84a'
      ctx.fill()
      ctx.rotate(-this.needle)
    }
    ctx.lineJoin = 'round'
    ctx.lineWidth = 4
    ctx.strokeStyle = 'rgba(0,0,0,0.85)'
    ctx.font = '700 15px "IBM Plex Sans KR", "Malgun Gothic", sans-serif'
    const rows = [...fitMiniLabel(n.label, 170, (q) => ctx.measureText(q).width), near ? '다 왔습니다' : `${Math.round(n.left)}걸음`]
    rows.forEach((q, i) => {
      ctx.fillStyle = i === rows.length - 1 ? '#fff4d0' : '#ffd84a'
      ctx.strokeText(q, 0, R + 18 + i * 19)
      ctx.fillText(q, 0, R + 18 + i * 19)
    })
    ctx.restore()
  }

  private questTarget(curr: GameState, lp: number): { x: number; y: number; label: string } | null {
    if (lp < 0 || curr.mode !== 'dungeon' || curr.curArea < 0) return null
    const me = curr.players[lp]
    if (!me) return null
    // 시련(☀ 도전 놀이) 안: 막대를 채울 괴물 → 수호자 → 끝나면 마을로 가는 문 (2026-10-08 사용자: "1단계 성공 — 다음 단계가 열렸다고
    // 떴는데 맵을 이동할 수단이 없어 보인다" — 문은 수호자 자리에 생기는데 가리키는 것이 없었다)
    if (isRift(curr.curArea) && curr.rift?.area === curr.curArea) {
      const r = curr.rift
      if (r.boss === 2) {
        const door = curr.portals.find((q) => q.owner < 0 && q.area === curr.curArea)
        return door ? { x: door.x, y: door.y, label: bt('마을로 가는 문 — 시련의 문에서 다음 단계') } : null
      }
      if (r.boss === 1) {
        const gd = curr.monsters.find((m) => m.rg === 1 && m.hp > 0)
        if (gd) return { x: gd.x, y: gd.y, label: bt('시련의 수호자') }
      }
    }
    const g = questGuide(me.quests ?? [], curr.curArea)
    if (!g) return null
    const l = areaLayout(curr.curArea, this.map)
    if (g.area !== curr.curArea) {
      if (isTown(curr.curArea)) {
        // 마을: 출발 문(웨이포인트를 연 가장 먼 곳)과 웨이포인트 가운데 더 가까이 데려다주는 쪽
        const hops = (from: number): number => areaPath(from, g.area)?.length ?? 99
        const far = gateTarget(curr.curArea, me.wps)
        let near = far
        for (const id of WAYPOINTS) if ((me.wps & wpBit(id)) && !isTown(id) && !areaDef(id).retired && hops(id) < hops(near)) near = id
        if (hops(near) === 99) return null
        return near === far ? { x: l.exits[0].x, y: l.exits[0].y, label: `${bt(g.label)} → ${AREAS[far].name}` } : { ...l.wp!, label: `${bt(g.label)} → 웨이포인트 · ${AREAS[near].name}` }
      }
      const hop = areaPath(curr.curArea, g.area)?.[1]
      const e = hop === undefined ? null : l.exits.find((q) => q.to === hop)
      return e ? { x: e.x, y: e.y, label: `${bt(g.label)} → ${AREAS[hop!].name}` } : null
    }
    if (g.npc) {
      const n = townNpcs(curr.curArea).find((q) => q.id === g.npc)
      return n ? { x: n.x, y: n.y, label: bt(g.label) } : null
    }
    const qd = g.quest !== undefined ? QUESTS[g.quest] : null
    if (qd?.goal === 'kill' && l.special) return { x: l.special.x, y: l.special.y, label: qd.name }
    // 비우기: 가장 가까운 괴물 (보물 고블린 빼고)
    let best: { x: number; y: number } | null = null
    let bd = Infinity
    for (const m of curr.monsters) {
      if (m.hp <= 0 || MONSTER_LIST[m.kind].attack === 'flee') continue
      const d = (m.x - me.x) ** 2 + (m.y - me.y) ** 2
      if (d < bd) {
        bd = d
        best = m
      }
    }
    return best ? { x: best.x, y: best.y, label: qd ? `${qd.name} · 남은 괴물` : '남은 괴물' } : null
  }

  /** 미니맵 창 안에 갈 곳이 보이면 깜빡이는 금테 (창 밖은 나침반 · 금빛 길이 알린다) */
  private drawMiniGoal(x: number, y: number, S: number, mx: number, my: number, rot: number): void {
    const t = this.nav
    if (!t) return
    const ctx = this.hud.ctx
    const dx = (t.x / TILE - mx) * MINIMAP_PX_PER_TILE
    const dy = (t.y / TILE - my) * MINIMAP_PX_PER_TILE
    const px = x + S / 2 + dx * Math.cos(rot) - dy * Math.sin(rot)
    const py = y + S / 2 + dx * Math.sin(rot) + dy * Math.cos(rot)
    if (px < x + 6 || px > x + S - 6 || py < y + 6 || py > y + S - 6) return
    const pulse = 0.6 + 0.4 * Math.sin(this.t * 5)
    ctx.save()
    ctx.globalAlpha = pulse
    ctx.strokeStyle = '#ffd84a'
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.arc(px, py, 6 + pulse * 2, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  /**
   * 미니맵의 동료 (2026-09-24 사용자: "미니맵에 동료 이름표 · 미니맵 밖에 있고 같은 맵에 있으면 화살표로 방향 · 쓰러진 동료는 빨간색으로"):
   * 창 안이면 점 위에 이름, 창 밖이면 창 가장자리에 그쪽을 가리키는 화살표 + 이름. 쓰러진 동료는 빨갛게 깜빡인다.
   * 같은 지역만 (다른 지역의 사람은 areaView 에서 left). 회전 · 배율은 drawMinimap 과 같다
   */
  private drawMiniMates(curr: GameState, opts: RenderOptions, x: number, y: number, S: number, mx: number, my: number, rot: number): void {
    const lp = opts.localPlayer
    if (lp < 0 || curr.mode !== 'dungeon') return
    const ctx = this.hud.ctx
    const cx = x + S / 2
    const cy = y + S / 2
    const cr = Math.cos(rot)
    const sr = Math.sin(rot)
    const pulse = 0.55 + 0.45 * Math.sin(this.t * 7)
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.lineWidth = 3
    for (let i = 0; i < curr.players.length; i++) {
      const p = curr.players[i]
      if (i === lp || !p.alive || p.left || p.cameo) continue
      const dx = (p.x / TILE - mx) * MINIMAP_PX_PER_TILE
      const dy = (p.y / TILE - my) * MINIMAP_PX_PER_TILE
      const px = cx + dx * cr - dy * sr
      const py = cy + dx * sr + dy * cr
      const name = opts.names[i] ?? CHARACTERS[p.char].name
      const color = p.downed ? '#ff4a3a' : '#9fd6ff'
      const inside = px > x + 6 && px < x + S - 6 && py > y + 6 && py < y + S - 6
      ctx.font = `700 ${p.downed ? 10 : 9}px "IBM Plex Sans KR", "Malgun Gothic", sans-serif`
      ctx.strokeStyle = 'rgba(0,0,0,0.85)'
      if (inside) {
        if (p.downed) {
          ctx.globalAlpha = pulse
          ctx.strokeStyle = color
          ctx.lineWidth = 1.6
          ctx.beginPath()
          ctx.arc(px, py, 5 + pulse * 2, 0, Math.PI * 2)
          ctx.stroke()
          ctx.lineWidth = 3
          ctx.strokeStyle = 'rgba(0,0,0,0.85)'
          ctx.globalAlpha = 1
        }
        const label = p.downed ? `${name} 쓰러짐` : name
        const hw = ctx.measureText(label).width / 2 + 3
        const lx = Math.max(x + hw, Math.min(x + S - hw, px))
        const ly = Math.max(y + 12, py - 6)
        ctx.strokeText(label, lx, ly)
        ctx.fillStyle = color
        ctx.fillText(label, lx, ly)
        continue
      }
      // 창 밖: 가장자리에 화살표 (창 안쪽으로 7px)
      const a = Math.atan2(py - cy, px - cx)
      const ca = Math.cos(a)
      const sa = Math.sin(a)
      const half = S / 2 - 8
      const t = Math.min(half / Math.max(1e-6, Math.abs(ca)), half / Math.max(1e-6, Math.abs(sa)))
      const ex = cx + ca * t
      const ey = cy + sa * t
      ctx.globalAlpha = p.downed ? pulse : 0.95
      ctx.save()
      ctx.translate(ex, ey)
      ctx.rotate(a)
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.moveTo(7, 0)
      ctx.lineTo(-5, -6)
      ctx.lineTo(-5, 6)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
      ctx.globalAlpha = 1
      const label = p.downed ? `${name} 쓰러짐` : name
      // 글이 창 밖으로 나가지 않게 (글 폭만큼 안쪽으로)
      const hw = ctx.measureText(label).width / 2 + 4
      const lx = Math.max(x + hw, Math.min(x + S - hw, ex - ca * 18))
      const ly = Math.max(y + 12, Math.min(y + S - 4, ey - sa * 14 + 3))
      ctx.strokeText(label, lx, ly)
      ctx.fillStyle = color
      ctx.fillText(label, lx, ly)
    }
    ctx.restore()
  }

  /**
   * 쓰러진 동료 길잡이 (2026-09-24 사용자: "down 된 동료는 빨간색으로 구하기 쉽도록 내 맵상에 네비게이션처럼 화살표"):
   * 내 캐릭터 둘레에 그쪽을 가리키는 빨간 화살표 + 거리(칸), 화면 밖이면 화면 가장자리에도 화살표 + 이름.
   * 내가 쓰러져 있거나 관전 중이면 그리지 않는다
   */
  private drawDownedNav(curr: GameState, pos: { x: number; z: number }[], opts: RenderOptions): void {
    const lp = opts.localPlayer
    if (lp < 0 || curr.mode !== 'dungeon') return
    const me = curr.players[lp]
    if (!me || !me.alive || me.downed || !pos[lp]) return
    const ctx = this.hud.ctx
    const pulse = 0.6 + 0.4 * Math.sin(this.t * 7)
    const sMe = this.worldToScreen(pos[lp].x, 0.9, pos[lp].z)
    for (let i = 0; i < curr.players.length; i++) {
      const p = curr.players[i]
      if (i === lp || !p.alive || !p.downed || p.left || !pos[i]) continue
      const s = this.worldToScreen(pos[i].x, 0.5, pos[i].z)
      const name = opts.names[i] ?? CHARACTERS[p.char].name
      const tiles = Math.round(Math.hypot(p.x - me.x, p.y - me.y) / TILE)
      const inside = s.x > 30 && s.x < VIEW_W - 30 && s.y > 30 && s.y < VIEW_H - 30
      if (!inside) {
        ctx.globalAlpha = pulse
        this.edgeArrow(s, '#ff4a3a', `${name} 쓰러짐 · ${tiles}칸`)
        ctx.globalAlpha = 1
      }
      // 내 둘레의 길잡이 화살표 (가까이 붙으면 — 일으킬 거리 — 숨긴다)
      if (tiles <= 2) continue
      const a = Math.atan2(s.y - sMe.y, s.x - sMe.x)
      const r = 62 * VIEW_K
      const ax = sMe.x + Math.cos(a) * r
      const ay = sMe.y + Math.sin(a) * r
      ctx.save()
      ctx.globalAlpha = pulse
      ctx.translate(ax, ay)
      ctx.rotate(a)
      ctx.fillStyle = '#ff4a3a'
      ctx.strokeStyle = 'rgba(0,0,0,0.7)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(13, 0)
      ctx.lineTo(-6, -9)
      ctx.lineTo(-1, 0)
      ctx.lineTo(-6, 9)
      ctx.closePath()
      ctx.stroke()
      ctx.fill()
      ctx.restore()
      ctx.save()
      ctx.globalAlpha = pulse
      ctx.font = '800 11px "IBM Plex Sans KR", "Malgun Gothic", sans-serif'
      ctx.textAlign = 'center'
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(0,0,0,0.8)'
      const tx = sMe.x + Math.cos(a) * (r + 22)
      const ty = sMe.y + Math.sin(a) * (r + 22) + 4
      const label = `${tiles}칸`
      ctx.strokeText(label, tx, ty)
      ctx.fillStyle = '#ffb0a0'
      ctx.fillText(label, tx, ty)
      ctx.restore()
    }
  }

  /**
   * **전체 지도** (M — 2026-09-20 "RPG 에 보통 있는데 없는 것" 검토): 미니맵은 내 주변만 보여 주므로
   * 지역이 어떻게 생겼는지 · 아직 안 가 본 쪽이 어디인지 알 수 없었다(디아블로의 지도). 화면 위에 반투명으로 덮는다.
   * 미니맵과 **같은 회전**을 써서 화면에서 보이는 방향과 어긋나지 않게 한다. 몬스터는 찍지 않는다 — 길을 보는 창이다.
   */
  private drawFullMap(curr: GameState, opts: RenderOptions): void {
    const map = this.map
    if (!this.miniCanvas) this.miniCanvas = this.world.mapCanvas?.() ?? renderMapTiles(map)
    const ctx = this.hud.ctx
    const lp = opts.viewer ?? opts.localPlayer
    const me = lp >= 0 ? curr.players[lp] : null
    const pad = 40
    const w = VIEW_W - pad * 2
    const h = VIEW_H - pad - 28 - 150 // 아래 끝은 스킬 바 위
    const x = pad
    const y = pad + 28
    ctx.save()
    // 검은 바탕을 깔지 않는다 (2026-10-09 사용자: "지도를 열었을 때 검은 바탕이 게임 화면을 너무 가린다 — 지워도 될 것 같다").
    // 예전에는 화면 전체를 82% 어둡게 덮고 지도 칸도 검게 칠해, 지도 둘레(돌린 맵의 네 모서리)까지 까맸다. 이제 맵 그림만 게임 위에 얹는다
    // 제목: 지역 이름 · 레벨 (바탕이 없으니 어두운 외곽선으로 읽히게)
    const def = curr.mode === 'dungeon' && curr.curArea >= 0 ? areaDef(curr.curArea) : null
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '800 22px "Nanum Myeongjo", serif'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 5
    ctx.strokeStyle = 'rgba(8,6,4,0.9)'
    const title = def ? `${def.name}${def.level ? ` · 지역 레벨 ${areaLevel(def.id, curr.tier)}` : ''}` : '지도'
    ctx.strokeText(title, VIEW_W / 2, y - 27)
    ctx.fillStyle = '#f1d58a'
    ctx.fillText(title, VIEW_W / 2, y - 27)
    ctx.font = '600 13px "IBM Plex Sans KR", sans-serif'
    ctx.lineWidth = 4
    ctx.strokeText('M · Esc 로 닫기', VIEW_W / 2, y - 3)
    ctx.fillStyle = '#e8dcc0'
    ctx.fillText('M · Esc 로 닫기', VIEW_W / 2, y - 3)
    ctx.beginPath()
    roundRect(ctx, x, y, w, h, 8)
    ctx.clip()
    // 회전한 맵이 창에 꽉 차도록: 돌린 뒤의 폭·높이로 배율을 잡는다
    const d = worldDirToScreen(1, 0)
    const rot = Math.atan2(d.y, d.x)
    const ca = Math.abs(Math.cos(rot))
    const sa = Math.abs(Math.sin(rot))
    const rw = map.w * ca + map.h * sa
    const rh = map.w * sa + map.h * ca
    const sc = Math.min(w / rw, h / rh) * 0.96
    ctx.translate(x + w / 2, y + h / 2)
    ctx.rotate(rot)
    ctx.scale(sc, sc)
    ctx.translate(-map.w / 2, -map.h / 2)
    ctx.imageSmoothingEnabled = false
    const rp = 1 / sc
    ctx.globalAlpha = 0.92
    ctx.drawImage(this.miniCanvas, 0, 0, map.w, map.h)
    ctx.globalAlpha = 1
    // 맵 가장자리 선 — 바탕이 없어도 지도 모양이 게임 화면과 갈린다
    ctx.strokeStyle = 'rgba(8,6,4,0.85)'
    ctx.lineWidth = 3 * rp
    ctx.strokeRect(0, 0, map.w, map.h)
    this.drawRoute(ctx, rp)
    const dot = (px: number, py: number, color: string, r: number) => {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(px / TILE, py / TILE, r * rp, 0, Math.PI * 2)
      ctx.fill()
    }
    // 이름표는 회전을 풀고 그린다 (글자가 기울면 못 읽는다)
    const labels: { x: number; y: number; t: string; c: string }[] = []
    const place = (wx: number, wy: number, t: string, c: string) => {
      const tx = wx / TILE - map.w / 2
      const ty = wy / TILE - map.h / 2
      labels.push({ x: x + w / 2 + (tx * Math.cos(rot) - ty * Math.sin(rot)) * sc, y: y + h / 2 + (tx * Math.sin(rot) + ty * Math.cos(rot)) * sc, t, c })
    }
    if (curr.mode === 'dungeon' && curr.curArea >= 0) {
      const l = areaLayout(curr.curArea, this.map)
      for (const e of l.exits) {
        ctx.strokeStyle = isTown(e.to) ? '#ffd88a' : '#ff9a5a'
        ctx.lineWidth = 2.5 * rp
        ctx.strokeRect(e.x / TILE - 4 * rp, e.y / TILE - 4 * rp, 8 * rp, 8 * rp)
        place(e.x, e.y, `→ ${AREAS[e.gate && me ? gateTarget(curr.curArea, me.wps) : e.to].name}`, isTown(e.to) ? '#ffd88a' : '#ffb07a')
      }
      if (l.wp) {
        dot(l.wp.x, l.wp.y, '#7ab8ff', 4)
        place(l.wp.x, l.wp.y, '웨이포인트', '#9ac8ff')
      }
      const gdef = areaDef(curr.curArea)
      if (gdef.gate !== undefined && l.special && me && gateOpen(gdef, me)) {
        dot(l.special.x, l.special.y, '#c86aff', 5)
        place(l.special.x, l.special.y, `→ ${AREAS[gdef.gate].name}`, '#e0a8ff')
      }
      for (const q of curr.portals) {
        const at = isTown(curr.curArea) ? townPortalSpot(l, q.owner) : q.area === curr.curArea ? q : null
        if (at) dot(at.x, at.y, '#5a8cff', 4)
      }
      for (const n of townNpcs(curr.curArea)) {
        const c = NPC_DOT[n.id] ?? '#e8d6a8'
        dot(n.x, n.y, c, 4)
        place(n.x, n.y, NPC_NAMES[n.id], c)
      }
    }
    for (const o of curr.objects) if (objShown(o, me)) drawObjMark(ctx, o.kind, o.x / TILE, o.y / TILE, 9 * rp, rot)
    // 사람들 (나는 노랑 · 동료는 파랑). 내 것은 테두리와 바라보는 방향까지 — 넓은 지도에서 점 하나는 잘 안 보인다
    for (let i = 0; i < curr.players.length; i++) {
      const p = curr.players[i]
      if (!p.alive || p.left || p.away) continue
      const mine = i === (opts.localPlayer ?? -1)
      if (mine) {
        ctx.strokeStyle = '#0a0806'
        ctx.lineWidth = 2.5 * rp
        ctx.beginPath()
        ctx.arc(p.x / TILE, p.y / TILE, 6 * rp, 0, Math.PI * 2)
        ctx.stroke()
      }
      dot(p.x, p.y, p.downed ? '#ff8a7a' : mine ? '#ffd84a' : '#5aa9ff', mine ? 6 : 4.5)
      if (mine) {
        const r = angleToRad(p.aim)
        ctx.strokeStyle = '#ffd84a'
        ctx.lineWidth = 2.5 * rp
        ctx.beginPath()
        ctx.moveTo(p.x / TILE, p.y / TILE)
        ctx.lineTo(p.x / TILE + Math.cos(r) * 16 * rp, p.y / TILE + Math.sin(r) * 16 * rp)
        ctx.stroke()
      }
    }
    ctx.restore()
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '700 12px "Nanum Myeongjo", serif'
    // 이름표는 점 바로 위(화면 px) — 돌린 지도에서 맵 y 를 빼서 올리면 오른쪽 위로 비껴 나 점을 덮었다
    // 붙어 있는 것들(마을 NPC)은 겹치지 않게 위로 비킨다
    this.labelRects.length = 0
    for (const t of labels) {
      if (t.x < x || t.x > x + w || t.y < y || t.y > y + h) continue
      const tw = ctx.measureText(t.t).width + 10
      const ly = this.placeLabel(t.x, t.y - 16, tw, 18)
      if (ly === null) continue
      ctx.fillStyle = 'rgba(8,7,6,0.78)'
      ctx.fillRect(t.x - tw / 2, ly - 9, tw, 18)
      ctx.fillStyle = t.c
      ctx.fillText(t.t, t.x, ly)
    }
    ctx.restore()
  }

  /** 총성 표시: 화면 안이면 그 자리에 퍼지는 링, 밖이면 화면 가장자리 화살표 */
  private drawPings(): void {
    if (this.pings.length === 0) return
    const ctx = this.hud.ctx
    for (const p of this.pings) {
      const k = 1 - p.life / p.max
      const s = this.worldToScreen(p.x, 0.5, p.z)
      const inside = s.x > 20 && s.x < VIEW_W - 20 && s.y > 20 && s.y < VIEW_H - 20
      ctx.globalAlpha = Math.min(1, p.life * 2)
      if (inside) {
        ctx.strokeStyle = '#ffd84a'
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.arc(s.x, s.y, 10 + k * 26, 0, Math.PI * 2)
        ctx.stroke()
        ctx.fillStyle = '#ffd84a'
        ctx.beginPath()
        ctx.arc(s.x, s.y, 4, 0, Math.PI * 2)
        ctx.fill()
      } else this.edgeArrow(s, '#ffd84a')
      ctx.font = '600 11px "IBM Plex Sans KR", sans-serif'
      ctx.textAlign = 'center'
      ctx.fillStyle = '#ffd84a'
      if (inside) ctx.fillText('총성', s.x, s.y - 16 - k * 26)
    }
    ctx.globalAlpha = 1
  }

  /**
   * 3인칭 위험 범위 경고 (2026-10-25 검토): 땅의 예고 원은 눈높이에서 납작하고 등 뒤 것은 보이지 않는다 — 지금 적의 범위(산성 · 폭발 예고 ·
   * 보스 패턴 · 즉사기) 안이면 화면 가장자리가 붉게 맥박치고, 빠져나갈 쪽을 화살표로. 판정은 봇과 같은 core/bosszone(inZone · zoneEscape)
   */
  private drawZoneWarn(curr: GameState, lp: number): void {
    if (!this.fpsCam || lp < 0 || curr.mode !== 'dungeon') return
    const me = curr.players[lp]
    if (!me || !me.alive || me.downed) return
    let hit: Zone | null = null
    for (const z of curr.zones) {
      if (z.owner !== -1 || (z.kind !== ZONE_ACID && z.kind !== ZONE_FUSE && z.kind !== ZONE_WARN) || z.wait) continue
      if (!inZone(z, me.x, me.y, 12)) continue
      // 즉사기 · 곧 터지는 것을 먼저
      if (!hit || z.kill || z.t < hit.t) hit = z
      if (z.kill) break
    }
    if (!hit) return
    const ctx = this.hud.ctx
    const urgent = hit.kill || (hit.kind !== ZONE_ACID && hit.t < 30)
    const pulse = 0.5 + 0.5 * Math.sin(this.t * (urgent ? 14 : 8))
    ctx.save()
    // 가장자리 붉은 맥박 (가운데는 비운다)
    const g = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.35, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.85)
    g.addColorStop(0, 'rgba(255,40,30,0)')
    g.addColorStop(1, `rgba(255,40,30,${(urgent ? 0.34 : 0.2) + 0.14 * pulse})`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    // 빠져나갈 쪽: 조준점 둘레에 큰 화살표
    const e = zoneEscape(hit, me.x, me.y)
    const a = this.hitDirAngle(e.x, e.y)
    if (a !== null) {
      const cx = VIEW_W / 2 + Math.cos(a) * 92
      const cy = VIEW_H / 2 + Math.sin(a) * 92
      ctx.translate(cx, cy)
      ctx.rotate(a)
      ctx.globalAlpha = 0.75 + 0.25 * pulse
      ctx.fillStyle = '#ff5a3a'
      ctx.strokeStyle = 'rgba(40,0,0,0.85)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(26, 0)
      ctx.lineTo(-12, -18)
      ctx.lineTo(-4, 0)
      ctx.lineTo(-12, 18)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }
    ctx.restore()
  }

  /** 화면 밖의 것을 가리키는 가장자리 화살표 (총성·팀 신호 공용) */
  private edgeArrow(s: { x: number; y: number }, color: string, label?: string): void {
    const ctx = this.hud.ctx
    const cx = VIEW_W / 2
    const cy = VIEW_H / 2
    const a = Math.atan2(s.y - cy, s.x - cx)
    const ex = cx + Math.cos(a) * (VIEW_W / 2 - 40)
    const ey = Math.min(VIEW_H - 200, cy + Math.sin(a) * (VIEW_H / 2 - 40)) // 스킬 바 · 구슬에 가리지 않게
    ctx.save()
    ctx.translate(ex, ey)
    ctx.rotate(a)
    ctx.lineJoin = 'round'
    ctx.lineWidth = 4
    ctx.strokeStyle = 'rgba(0,0,0,0.8)'
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(14, 0)
    ctx.lineTo(-8, -9)
    ctx.lineTo(-8, 9)
    ctx.closePath()
    ctx.stroke()
    ctx.fill()
    ctx.restore()
    if (label) {
      ctx.font = '700 14px "IBM Plex Sans KR", sans-serif'
      ctx.textAlign = 'center'
      ctx.lineJoin = 'round'
      ctx.lineWidth = 4
      ctx.strokeStyle = 'rgba(0,0,0,0.8)'
      const tx = ex - Math.cos(a) * 30
      const ty = ey - Math.sin(a) * 26 + 5
      ctx.strokeText(label, tx, ty)
      ctx.fillStyle = color
      ctx.fillText(label, tx, ty)
    }
  }

  /** 팀 신호가 화면 밖이면 가장자리 화살표 + "신호" */
  private drawMarkArrows(): void {
    const ctx = this.hud.ctx
    for (const m of this.marks) {
      const s = this.worldToScreen(m.x, 0.06, m.z)
      const inside = s.x > 20 && s.x < VIEW_W - 20 && s.y > 20 && s.y < VIEW_H - 20
      if (inside) continue
      ctx.globalAlpha = Math.min(1, m.life * 2)
      this.edgeArrow(s, '#7ee0a0', '신호')
    }
    ctx.globalAlpha = 1
  }

  private drawNameTags(curr: GameState, pos: { x: number; z: number }[], opts: RenderOptions): void {
    const ctx = this.hud.ctx
    const lp = opts.localPlayer
    const spectator = lp === -1
    const teams = isTeamMatch(curr)
    // 이름이 겹치면(붙어 선 동료 — 마을 · 포털 앞) 뒤의 것을 위로 비킨다. 내 이름이 먼저 자리를 잡는다 (2026-10-08)
    const order = curr.players.map((_, i) => i).sort((a, b) => Number(b === lp) - Number(a === lp) || a - b)
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = []
    for (const i of order) {
      const p = curr.players[i]
      if (!p.alive || !this.rigs[i]?.root.visible) continue
      // 3인칭: 내 이름표 · 체력 띠는 숨긴다 — 조준점 바로 아래에 늘 떠 있었다(체력은 왼쪽 아래 구슬) (2026-10-25 검토)
      if (i === lp && this.fpsCam) continue
      const c = CHARACTERS[p.char]
      const s = this.worldToScreen(pos[i].x, this.rigs[i].height + 0.2, pos[i].z)
      const name = opts.names[i] ?? c.name
      const mine = i === lp
      const ally = !spectator && !mine && (curr.mode === 'dungeon' || (teams && p.team === curr.players[lp].team))
      // 상대 정보는 숨긴다. 체력 바는 나·아군·관전, 그리고 상대는 맞은 직후 몇 초만
      const showHp = spectator || mine || ally || this.hitShow[i] > 0
      ctx.font = `600 ${mine ? 13 : 12}px "IBM Plex Sans KR", "Malgun Gothic", sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'alphabetic'
      const nw = ctx.measureText(name).width + 4
      // 쓰러진 사람의 이름은 남은 시간 원(drawDowned) 위로 — 원에 가려졌다 (2026-12-24)
      let ny = p.downed ? Math.min(s.y, this.worldToScreen(pos[i].x, 1.2, pos[i].z).y - 46) : s.y
      for (let tries = 0; tries < 4; tries++) {
        const hit = placed.find((r) => s.x - nw / 2 < r.x1 && s.x + nw / 2 > r.x0 && ny - 13 < r.y1 && ny + 3 > r.y0)
        if (!hit) break
        ny = hit.y0 - 4
      }
      placed.push({ x0: s.x - nw / 2, y0: ny - 13, x1: s.x + nw / 2, y1: ny + 3 })
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'
      ctx.strokeText(name, s.x, ny)
      ctx.fillStyle = mine ? '#ffe680' : ally ? '#9fd6ff' : '#ffffff'
      ctx.fillText(name, s.x, ny)
      // 감정 표현 말풍선 (이름 위). 보이는 사람 것만 — 이 루프가 이미 숨은 사람을 건너뛴다
      const em = this.emotes.get(i)
      if (em) {
        const left = em.until - performance.now()
        if (left <= 0) this.emotes.delete(i)
        else {
          ctx.save()
          ctx.globalAlpha = Math.min(1, left / 350)
          ctx.font = '700 15px "IBM Plex Sans KR", "Malgun Gothic", sans-serif'
          const tw = ctx.measureText(em.text).width + 20
          const by = ny - 40
          // 우리 편을 부르는 스킬 외침은 초록 (초록 = 우리 편 좋은 효과 — 범위 고리와 같은 색)
          ctx.fillStyle = em.ally ? '#e2ffe9' : '#ffffff'
          roundRect(ctx, s.x - tw / 2, by - 13, tw, 26, 13)
          ctx.fill()
          if (em.ally) {
            ctx.strokeStyle = '#34c26a'
            ctx.lineWidth = 2
            ctx.stroke()
          }
          ctx.beginPath()
          ctx.moveTo(s.x - 5, by + 12)
          ctx.lineTo(s.x + 5, by + 12)
          ctx.lineTo(s.x, by + 19)
          ctx.closePath()
          ctx.fill()
          ctx.fillStyle = em.ally ? '#0e5a2c' : '#1a1f26'
          ctx.textBaseline = 'middle'
          ctx.fillText(em.text, s.x, by + 1)
          ctx.textBaseline = 'alphabetic'
          ctx.restore()
        }
      }
      if (!showHp) continue
      const w = mine ? 48 : 36
      const hpK = Math.max(0, p.hp / p.maxHp)
      const fade = mine || ally || spectator ? 1 : Math.min(1, this.hitShow[i] * 2)
      ctx.globalAlpha = fade
      // 체력: 머리 위 가로 막대
      ctx.fillStyle = 'rgba(0,0,0,0.55)'
      ctx.fillRect(s.x - w / 2, ny + 4, w, mine ? 6 : 5)
      const gh = hpGhost(`head${i}`, hpK)
      drawGhostBar(ctx, s.x - w / 2 + 1, ny + 5, w - 2, mine ? 4 : 3, hpK, gh.ghost)
      ctx.fillStyle = hpK > 0.5 ? '#6fd66a' : hpK > 0.25 ? '#f2c94c' : '#f25c4c'
      ctx.fillRect(s.x - w / 2 + 1, ny + 5, (w - 2) * hpK, mine ? 4 : 3)
      drawFlashBar(ctx, s.x - w / 2 + 1, ny + 5, w - 2, mine ? 4 : 3, hpK, gh.flash)
      // 기력: 캐릭터 오른쪽 세로 막대 (나·아군만)
      if (mine || ally) {
        const bh = 34
        const bx = s.x + w / 2 + 6
        const by = s.y + 30
        const sk = Math.max(0, Math.min(1, p.stamina / p.staminaMax))
        ctx.fillStyle = 'rgba(0,0,0,0.55)'
        ctx.fillRect(bx, by - bh, 6, bh)
        ctx.fillStyle = sk > 0.34 ? '#9fe0ff' : '#e08a5a'
        ctx.fillRect(bx + 1, by - 1 - (bh - 2) * sk, 4, (bh - 2) * sk)
      }
      // 재장전 진행: 캐릭터 **왼쪽** 세로 막대, **재장전 중에만** (나·아군). 카드에서 눈을 떼지 않아도 완료 시점을 안다 (2026-09-05 요청)
      const rw = WEAPONS[p.weapon]
      if ((mine || ally) && p.reloadTimer > 0 && rw.reloadTicks > 0) {
        const bh = 34
        const bx = s.x - w / 2 - 12
        const by = s.y + 30
        const rk = 1 - p.reloadTimer / rw.reloadTicks
        ctx.fillStyle = 'rgba(0,0,0,0.55)'
        ctx.fillRect(bx, by - bh, 6, bh)
        ctx.fillStyle = '#f2c94c'
        ctx.fillRect(bx + 1, by - 1 - (bh - 2) * rk, 4, (bh - 2) * rk)
      }
      // 탄 부족(탄창 20% 이하): 재장전 막대 자리에 빨간 점 "!" 이 깜빡인다 — 카드를 안 봐도 재장전할 때임을 안다
      if ((mine || ally) && lowAmmo(p, rw)) {
        const bx = s.x - w / 2 - 13
        const by = s.y + 12
        ctx.globalAlpha = fade * (Math.floor(performance.now() / 260) % 2 === 0 ? 1 : 0.45)
        ctx.fillStyle = '#f25c4c'
        ctx.beginPath()
        ctx.arc(bx, by, 7.5, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#ffffff'
        ctx.font = '700 12px "IBM Plex Sans KR", sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('!', bx, by + 0.5)
        ctx.textBaseline = 'alphabetic'
      }
      ctx.globalAlpha = 1
    }
  }

  private updateRig(i: number, p: PlayerState, pos: { x: number; z: number }, dt: number): void {
    const rig = this.rigs[i]
    // 고기 악기는 낀 아이템의 고기로 (소고기 · 닭고기 · 오리고기)
    const meat = WEAPONS[p.weapon].family === 'violin' ? meatOf(p.equip?.[0]) : 0
    // 낀 장비의 등급이 겉모습에 (2026-11-12): 무기 = 옆줄 · 총구 고리 · 보석(전설부터 빛난다) / 투구 = 머리띠 / 갑옷 = 어깨 보호대
    const rar = p.equip?.[0]?.rarity ?? 0
    if (rig.weapon.id !== p.weapon || rig.meat !== meat || rig.rarity !== rar) rig.setWeapon(WEAPONS[p.weapon], meat, rar)
    rig.setGear(p.equip?.[SLOT_HELM]?.rarity ?? 0, p.equip?.[SLOT_ARMOR]?.rarity ?? 0)
    const v = this.vis[i]
    const root = rig.root
    root.position.set(pos.x, 0, pos.z)

    // 아직 빈 자리면 기다린다 (앉은 뒤의 무기 · 장식으로 컴파일하게) · 앉았으면 셰이더가 준비될 때까지 숨긴다
    if (p.left || this.hidden[i] || this.holdRig(rig)) {
      root.visible = false
      return
    }

    // 조준 방향 부드럽게
    const target = angleToRad(p.aim)
    let d = target - this.aimSmooth[i]
    while (d > Math.PI) d -= Math.PI * 2
    while (d < -Math.PI) d += Math.PI * 2
    this.aimSmooth[i] += d * Math.min(1, dt * 22)
    root.rotation.y = Math.PI / 2 - this.aimSmooth[i]

    // 쓰러짐: 옆으로 누워 있고, 몸이 붉게 숨쉬듯 깜빡인다 (일으켜 달라는 신호)
    if (p.alive && p.downed) {
      root.visible = true
      v.fall = Math.min(1, v.fall + dt * 3.2)
      const ease = 1 - Math.pow(1 - v.fall, 3)
      rig.body.rotation.x = -ease * Math.PI * 0.45
      rig.body.rotation.z = ease * 0.25
      rig.body.position.y = ease * 0.3
      rig.setFlash(0.25 + 0.25 * Math.sin(this.t * 5), 0xff3b30)
      root.scale.set(1, 1, 1)
      if (rig.shield) rig.shield.visible = false
      return
    }
    if (!p.alive) {
      if (v.deadT < 0) {
        root.visible = false
        return
      }
      root.visible = v.deadT < 1.3
      // 넘어지기: 달걀이 뒤로 벌렁 넘어지며 살짝 튄다
      v.fall = Math.min(1, v.fall + dt * 3.2)
      const ease = 1 - Math.pow(1 - v.fall, 3)
      rig.body.rotation.x = -ease * Math.PI * 0.45
      rig.body.rotation.z = ease * 0.25
      rig.body.position.y = ease * 0.3 + Math.sin(Math.min(1, v.fall) * Math.PI) * 0.18
      setRigOpacity(rig, Math.max(0, 1 - Math.max(0, v.deadT - 0.8) * 2))
      return
    }
    if (v.deadT >= 0 || rig.body.position.y > 0.2) {
      v.deadT = -1
      rig.body.rotation.x = 0
      rig.body.rotation.z = 0
      rig.body.position.y = 0
      setRigOpacity(rig, 1)
    }
    // 1인칭(정조준)이면 내 몸은 숨긴다(카메라가 몸 안에 있다) · 3인칭은 벽에 막혀 카메라가 바짝 당겨졌을 때만 · 카메라에 바짝 붙은 동료도(봇의 몸이 화면을 다 가렸다)
    const mine = i === this.fpsPlayer
    root.visible = !(
      this.fpsCam &&
      ((mine && (this.fpsFirst || this.tppDist < 1.1)) || (!mine && Math.hypot(pos.x - this.camera.position.x, pos.z - this.camera.position.z) < 1.0))
    )

    // 말랑 스프링
    const k = 220
    const damp = 14
    v.vsx += (-k * (v.sx - 1) - damp * v.vsx) * dt
    v.vsy += (-k * (v.sy - 1) - damp * v.vsy) * dt
    v.vsx = Math.max(-4, Math.min(4, v.vsx))
    v.vsy = Math.max(-4, Math.min(4, v.vsy))
    v.sx = Math.max(0.62, Math.min(1.5, v.sx + v.vsx * dt))
    v.sy = Math.max(0.62, Math.min(1.5, v.sy + v.vsy * dt))
    v.flash = Math.max(0, v.flash - dt)
    rig.setFlash(v.flash > 0 ? Math.min(1, v.flash * 8) : 0, v.flashColor)
    // 표정: 쓰러짐 > 맞음 > 기쁨(레벨업 · 보스 처치) > 쏘는 중 > 눈 깜빡임(사람마다 다른 박자)
    v.fireT = Math.max(0, v.fireT - dt)
    v.joyT = Math.max(0, v.joyT - dt)
    rig.setFace(p.downed || !p.alive ? 'down' : v.flash > 0 ? 'hurt' : v.joyT > 0 ? 'joy' : v.fireT > 0 ? 'fire' : (this.t + i * 1.7) % (3.1 + i * 0.6) < 0.12 ? 'blink' : 'normal')

    // 걷기: 다리 스윙 + 달걀 몸 뒤뚱(좌우 기울기) + 통통 튀기
    if (p.moving) v.walk += dt * (p.sprinting ? 17 : 13) // 달리면 다리도 빨리 움직인다
    else v.walk *= 0.8
    // 다리가 길수록 크게 젓는다 — 위에서 봐도 걸음이 눈에 띄도록
    const swing = (p.moving ? Math.sin(v.walk) * 0.55 : Math.sin(v.walk) * 0.2) * rig.stride
    rig.legL.rotation.x = swing
    rig.legR.rotation.x = -swing
    const bob = p.moving ? Math.abs(Math.sin(v.walk)) * 0.05 * rig.stride : 0
    rig.body.position.set(0, bob, 0)
    // 움직이는 쪽으로 몸이 기운다 (2026-11-12 — 전에는 어디로 가든 꼿꼿이 선 채 미끄러졌다): 조준 방향 기준 앞 · 옆 속도를 부드럽게 따라간다. 달리면 더 깊게
    {
      const vx = Number.isNaN(v.px) || dt <= 0 ? 0 : (pos.x - v.px) / dt
      const vz = Number.isNaN(v.pz) || dt <= 0 ? 0 : (pos.z - v.pz) / dt
      v.px = pos.x
      v.pz = pos.z
      const a = this.aimSmooth[i]
      const sp = Math.min(1, Math.hypot(vx, vz) / 7)
      const k = p.moving && sp > 0.05 ? (p.sprinting ? 0.2 : 0.12) / Math.max(0.05, Math.hypot(vx, vz)) : 0
      const e = Math.min(1, dt * 9)
      v.leanF += ((vx * Math.cos(a) + vz * Math.sin(a)) * k * sp - v.leanF) * e
      v.leanS += ((-vx * Math.sin(a) + vz * Math.cos(a)) * k * sp - v.leanS) * e
    }
    rig.body.rotation.z = (p.moving ? Math.sin(v.walk) * 0.07 : 0) + v.leanS
    rig.arms.rotation.x = p.moving ? Math.sin(v.walk * 2) * 0.05 : Math.sin(this.t * 2.4 + i * 1.3) * 0.02
    // 재장전: 총을 아래로 내렸다가(탄창을 갈아 끼우듯 까딱이고) 다시 올린다 — 왼쪽 아래 카드를 안 봐도
    // 재장전 중인 줄 알 수 있게 (2026-09-05 요청). 처음 18% 에 내리고, 마지막 18% 에 올린다
    if (p.reloadTimer > 0 && rig.weapon.reloadTicks > 0) {
      const k = 1 - p.reloadTimer / rig.weapon.reloadTicks // 0 → 1
      const s01 = (x: number) => {
        const c = Math.max(0, Math.min(1, x))
        return c * c * (3 - 2 * c)
      }
      const down = s01(k / 0.18) * (1 - s01((k - 0.82) / 0.18))
      const tap = down * Math.max(0, Math.sin(k * Math.PI * 4)) * 0.14
      // 위에서 내려다보는 카메라라 총을 내리는 것만으로는 잘 안 보인다 → 총을 몸 앞으로 끌어당기고(팔 y 회전),
      // 몸을 살짝 웅크리며(달걀 눌림), 고개를 숙여 총을 본다
      rig.arms.rotation.x += down * 1.0 + tap
      v.reloadSwing = down * 0.45
      rig.body.scale.set(1 + down * 0.06, 1 - down * 0.14, 1 + down * 0.06)
      rig.head.rotation.x = down * 0.35
    } else {
      v.reloadSwing = 0
      // 가만히 서 있으면 숨 쉬듯 살짝 부푼다 (2026-10-08 퀄리티 5단계 — 사람마다 박자가 다르게)
      const b = p.moving ? 0 : Math.sin(this.t * 2.4 + i * 1.3) * 0.018
      rig.body.scale.set(1 - b * 0.5, 1 + b, 1 - b * 0.5)
      rig.head.rotation.x = 0
    }
    rig.body.rotation.x = v.leanF
    // 대시 = 구르기: 대시 방향으로 한 바퀴 구르며 살짝 뜬다 (몸통 중심을 축으로)
    if (p.dashTimer > 0) {
      const dashMax = p.char === 'juwoojae' ? Math.round(DASH_TICKS * 1.5) : DASH_TICKS
      const k = 1 - p.dashTimer / dashMax
      const world = Math.atan2(p.dashDy, p.dashDx) // sim 좌표 각도 (x→y=z)
      const local = world - this.aimSmooth[i] // root 가 조준 방향으로 돌아 있으므로
      const dx = Math.sin(local)
      const dz = Math.cos(local)
      const axis = new THREE.Vector3(dz, 0, -dx).normalize()
      const q = new THREE.Quaternion().setFromAxisAngle(axis, k * Math.PI * 2)
      rig.body.quaternion.copy(q)
      const c = new THREE.Vector3(0, rig.centerY, 0).applyQuaternion(q)
      const hop = Math.sin(k * Math.PI) * 0.18
      rig.body.position.set(-c.x, rig.centerY - c.y + hop, -c.z)
    }
    // 정조준: 팔을 조금 더 앞으로 · 쏘면 반동으로 총이 뒤로 밀리고 총구가 들린다 (2026-11-12 — 전에는 카메라만 밀리고 손의 총은 가만히 있었다)
    v.gunKick = Math.max(0, v.gunKick - dt * 9)
    rig.arms.position.z = (p.ads ? 0.18 : 0.1) - v.gunKick * 0.07
    rig.arms.rotation.x -= v.gunKick * 0.2
    // 휘두르기: 옆으로 쓸어 친다. (2026-09-20 철면란만 파리채처럼 내려치게 해 봤지만
    // 게임 안에서 보기 나빠 원래대로 되돌렸다 — 사용자 "그냥 원래처럼 옆으로 휘두르도록 해 줘")
    const wd = WEAPONS[p.weapon]
    if (v.swing > 0 && wd?.family === 'violin') {
      // 철면란 고기 바이올린 · 첼로 (2026-10-08 사용자: "오른쪽 위에서 왼쪽 아래로 사선으로 흔드는 모션 — 흔드는 모션과 실제 공격 범위가 일치하지 않는다"):
      // 예전에는 옆으로 내밀었다 되돌아오는 사인 곡선이라 실제로 맞는 앞쪽 부채꼴(±meleeArc)을 쓸고 지나가지 않았다.
      // 이제 오른쪽(-x)에서 높이 들었다가 왼쪽(+x)으로 낮게 — 정확히 ±meleeArc 만큼 쓸고(앞 55%), 조금 머문 뒤 제자리로
      const k = 1 - v.swing
      const e = k < 0.55 ? 1 - Math.pow(1 - k / 0.55, 3) : 1
      const back = k > 0.72 ? (k - 0.72) / 0.28 : 0
      const A = (((wd.meleeArc ?? 150) / 1024) * Math.PI * 2) * 1.05
      rig.arms.rotation.y = (rig.rest[1] - A + 2 * A * e) * (1 - back)
      rig.arms.rotation.x += (rig.rest[0] - 0.95 + 1.5 * e) * (1 - back)
      rig.arms.rotation.z = (0.45 - 0.9 * e) * (1 - back)
    } else {
      const sw = v.swing > 0 ? Math.sin(v.swing * Math.PI) : 0
      rig.arms.rotation.y = sw > 0 ? sw * (1.5 + rig.rest[1]) : v.reloadSwing
      // 쉴 때 세워 든 날을 휘두르는 동안 눕힌다
      rig.arms.rotation.x += rig.rest[0] * sw
      rig.arms.rotation.z = 0
    }
    rig.arms.position.y = armsBaseY(rig)
    if (p.fx[FX_WHIRL] > 0) root.rotation.y = this.t * 18
    root.scale.set(v.sx, v.sy, v.sx)
    this.showPose(p, v, rig, dt)
    // 무적(스폰 보호 · 우원란이 구른 뒤): **황금 보호막**. 전에는 몸을 반투명하게 깜빡였는데
    // 눈에 띄지 않아 우원란 패시브가 있는지도 몰랐다(2026-09-06 제보). 구르는 동안은 구르기 연출이 이미 말해 준다.
    // 던전 구르기 끝의 짧은 유예(DASH_GRACE · 0.08초)에는 띄우지 않는다 — 구를 때마다 번쩍이면 우원란 보호막과 헷갈린다
    const guarded = p.invuln > DASH_GRACE && p.dashTimer === 0
    if (guarded && !rig.shield) {
      rig.shield = makeShield(rig.centerY * 1.45)
      rig.shield.position.y = rig.centerY
      rig.root.add(rig.shield)
    }
    if (rig.shield) {
      rig.shield.visible = guarded
      if (guarded) {
        const k = 1 + 0.05 * Math.sin(this.t * 9)
        rig.shield.scale.set(k, k, k)
        ;(rig.shield.material as THREE.MeshBasicMaterial).opacity = 0.28 + 0.1 * Math.sin(this.t * 9)
      }
    }
  }

  /**
   * 궁극기 공연의 몸짓 (core/skills.ts SHOW): 뜨고 · 돌고 · 뛰고 · 커진다. 판의 자리는 그대로이고 그림만 움직인다 —
   * 끝나면 lift · grow 가 부드럽게 돌아온다
   */
  private showPose(p: PlayerState, v: DuckVis, rig: CharacterRig, dt: number): void {
    const root = rig.root
    const id = CHAR_SKILLS[p.char][2]
    const f = p.fx[FX_SHOW]
    const show = f > 0 ? SHOW[id] : undefined
    const el = show ? show.t - f : 0
    const u = show ? (el % show.every) / show.every : 0 // 박자 안의 자리 0 → 1
    const whirl = p.fx[FX_WHIRL]
    const ken = p.fx[FX_KENWANG]
    let y = 0
    // 떠 있는 것: 침착 모드 · 초신성 · 천사의 한 발
    const up = show && (id === 'composure' ? 0.75 : id === 'supernova' ? 1.7 : id === 'angelshot' ? 1.5 : 0)
    v.lift += ((up && f > 8 ? up : 0) - v.lift) * Math.min(1, dt * (id === 'supernova' ? 9 : 6))
    if (v.lift > 0.01) y = v.lift + Math.sin(this.t * 3) * 0.06 * v.lift
    if (show) {
      if (id === 'supernova') root.rotation.y += (el * el) / 45
      else if (id === 'redcarpet') root.rotation.y = -((el * 24.25) / 1024) * Math.PI * 2
      else if (id === 'kingrage') {
        // 박자마다 높이 뛰었다가 쿵 — 내려앉는 순간 눌린다
        const h = 0.35 + 0.12 * Math.floor(el / show.every)
        y = Math.sin(Math.min(1, (u + 0.001) * 1.02) * Math.PI) * h
        if (u < 0.15) root.scale.y *= 0.72 + u * 1.8
      } else if (id === 'encore') {
        root.rotation.y += Math.PI * 2 * (1 - (1 - u) ** 3)
        y = Math.sin(u * Math.PI) * 0.35
      } else if (id === 'surgery') root.rotation.y += Math.PI * 2 * u
      else if (id === 'ninelives' && !Number.isNaN(v.sx0)) {
        // 적 곁에 번쩍 나타나 할퀸다
        root.position.x = v.sx0
        root.position.z = v.sz0
        y = Math.sin(u * Math.PI) * 0.5
        root.rotation.y += u * Math.PI * 3
      }
    } else v.sx0 = NaN
    // 돌다가 마지막에 솟구쳐 내리친다 (고기 폭풍 · 주방 대참사)
    if (whirl > 0 && whirl <= 24) y = Math.sin(((24 - whirl) / 24) * Math.PI) * 1.5
    rig.arms.scale.setScalar(whirl > 0 && p.char === 'cheolmyeon' ? 1.55 : 1) // 고기가 커진다
    // 켠왕: 거대해지고, 박자마다 발을 구른다
    v.grow += ((ken > 0 ? 1 : 0) - v.grow) * Math.min(1, dt * 6)
    if (v.grow > 0.01) {
      root.scale.multiplyScalar(1 + 0.55 * v.grow)
      if (ken > 0 && ken % 60 < 18) y = Math.max(y, Math.sin(((ken % 60) / 18) * Math.PI) * 0.5)
    }
    root.position.y = y
  }

  /** 궁극기 공연의 한 박자 (sim 'show' 이벤트): 그림은 skillFx.show, 여기서는 자리와 큰 터짐 */
  private onShow(e: Extract<SimEvent, { type: 'show' }>): void {
    const v = this.vis[e.p]
    const at: FxAt = { x: e.x * U, z: e.y * U, aim: angleToRad(e.aim), tx: e.tx * U, tz: e.ty * U, r: e.r * U, ult: true }
    if (e.id === 'ninelives' && v && e.k >= 0) {
      // 지난 자리에서 이번 자리로 잔상을 잇는다
      if (!Number.isNaN(v.sx0)) {
        at.x = v.sx0
        at.z = v.sz0
      }
      v.sx0 = at.tx
      v.sz0 = at.tz
    }
    this.skillFx.show(e.id, e.k, at)
    const fin = (e.k === 0 && (e.id === 'roar' || e.id === 'kitchen' || e.id === 'spotlight')) || (e.id === 'kenwang' && e.k < 0) || (e.id === 'encore' && e.k === 4) || (e.id === 'kingrage' && e.k === 5)
    if (fin) {
      const color = SKILL_COLOR[e.id] ?? 0xffffff
      this.quarks.burst('blast', at.x, 0.6, at.z, 40, { color, speed: Math.max(1, at.r / 2.5) })
      this.quarks.burst('chunks', at.x, 0.6, at.z, 22)
      this.quarks.burst('smoke', at.x, 0.4, at.z, 6)
    }
    if (e.id === 'kenwang' && e.k < 0) this.showShout(e.p, '클리어!!!', false)
  }

  /**
   * 지역의 붙박이 표시: **출구**(바닥의 어두운 문턱 + 따뜻한 불빛 — 걸어 들어가면 건너간다)와
   * **웨이포인트**(푸르게 빛나는 돌 원판). 맵이 바뀌면 새로 만든다.
   */
  private updateMarkers(curr: GameState, lp = -1): void {
    tickProps(this.t)
    // 다음 막 문은 **보스를 잡는 순간** 켜진다 — 맵이 그대로라 표시를 새로 만들지는 않고 보이기만 켠다
    if (this.gate) {
      const me = lp >= 0 ? curr.players[lp] : undefined
      this.gate.visible = !!me && gateOpen(areaDef(curr.curArea), me)
    }
    if (this.markersFor === this.map && this.markers) {
      const k = 1 + Math.sin(this.t * 2.2) * 0.06
      for (const c of this.markers.children) {
        if (c.userData.pulse) c.scale.setScalar(k)
        else if (c.userData.npc !== undefined) {
          const p = this.t * 2.4 + c.userData.npc
          c.position.y = Math.abs(Math.sin(p)) * 0.035
          c.rotation.z = Math.sin(p * 0.5) * 0.035
        }
      }
      return
    }
    if (this.markers) {
      this.drop(this.markers)
      this.markers = null
    }
    this.markersFor = this.map
    if (curr.mode !== 'dungeon' || curr.curArea < 0) return
    const g = new THREE.Group()
    const l = areaLayout(curr.curArea, this.map)
    for (const e of l.exits) {
      // 마을 쪽 = 금빛 · 사냥터 = 주황. 마을의 출발 문은 광장에서 가장 크게 · 빛기둥까지 (멀리서도 "저기로 나간다"가 보이게)
      const ex = isTown(e.to) ? gate(this.bright, 0xffb84a, 0xfff0c0, 0.8) : gate(this.bright, 0xff6a1e, 0xffd8a0, e.gate ? 1.25 : 0.8)
      if (e.gate) ex.add(beam(0xff8a3a, this.bright, 1.1, 9))
      ex.position.set(e.x * U, 0, e.y * U)
      g.add(ex)
    }
    // 다음 막으로 가는 문 (2026-09-20): 보스가 섰던 자리에 선다. 보스를 잡기 전에는 감춰 둔다 — draw 에서 켠다
    const def = areaDef(curr.curArea)
    this.gate = null
    if (def.gate !== undefined && l.special) {
      const door = gate(this.bright, 0xa03cff, 0xf0d0ff, 1.15)
      door.position.set(l.special.x * U, 0, l.special.y * U)
      door.visible = false
      g.add(door)
      this.gate = door
    }
    // 마을 사람들: 계란 몸에 역할마다 차림 (2026-10-08 — 전에는 원뿔 + 두건 · render3d/npc3d.ts) · 보관함은 궤짝
    let ph = 0
    for (const n of townNpcs(curr.curArea)) {
      const f = buildNpc(n.id, this.bright)
      f.position.set(n.x * U, 0, n.y * U)
      f.rotation.y = Math.PI / 4
      // 숨 쉬듯 통통 (궤짝은 가만히) — 아래 updateMarkers 가 움직인다
      if (n.id !== 'stash' && n.id !== 'trial') f.userData.npc = ph++ * 1.7
      g.add(f)
    }
    if (l.wp) {
      const wp = waypoint(this.bright)
      wp.position.set(l.wp.x * U, 0, l.wp.y * U)
      g.add(wp)
    }
    this.scene.add(g)
    this.markers = g
  }

  /** 타운 포털: 푸른 타원 문. 들판 쪽은 연 자리, 마을 쪽은 마을의 포털 자리 (주인마다 옆으로) */
  private updatePortals(curr: GameState): void {
    const want = new Map<number, { x: number; y: number }>()
    if (curr.mode === 'dungeon' && curr.curArea >= 0) {
      const town = isTown(curr.curArea)
      const l = town ? areaLayout(curr.curArea, this.map) : null
      for (const q of curr.portals) {
        const at = town ? (l ? townPortalSpot(l, q.owner) : null) : q.area === curr.curArea ? q : null
        if (at) want.set(q.owner, at)
      }
    }
    for (const [owner, g] of this.portalMeshes) {
      if (want.has(owner)) continue
      this.drop(g)
      this.portalMeshes.delete(owner)
    }
    for (const [owner, at] of want) {
      let g = this.portalMeshes.get(owner)
      if (!g) {
        // 시련이 끝나고 열리는 "마을로 가는 문"(주인 없음)은 보랏빛 + 하늘로 솟는 빛기둥 — 멀리서도 보이게 (2026-10-08)
        g = rift(this.bright, owner < 0)
        this.scene.add(g)
        this.portalMeshes.set(owner, g)
      }
      g.position.set(at.x * U, 0, at.y * U)
    }
  }

  /**
   * 지역 물건: 상자(나무 + 쇠테, 열리면 뚜껑이 젖혀진다) · 금빛 상자 · 항아리(깨지면 사라진다) · 제단(색 빛 — 쓰면 꺼진다)
   */
  private updateObjects(curr: GameState, lp = -1): void {
    const live = new Set<number>()
    const me = lp >= 0 ? curr.players[lp] : undefined
    for (const o of curr.objects ?? []) {
      if (o.kind === OBJ_URN && o.used) continue
      live.add(o.id)
      let g = this.objMeshes.get(o.id)
      // 함정 상자: 보통 상자가 판 도중에 저주받은 상자로 바뀐다 → 그림을 새로 만든다
      if (g && g.userData.kind !== o.kind) {
        this.drop(g)
        this.objMeshes.delete(o.id)
        g = undefined
      }
      if (!g) {
        g = new THREE.Group()
        g.userData.kind = o.kind
        const bright = this.bright
        const sk = bright ? 'b_' : 'd_'
        const glow = (color: number, k: number, r: number, y: number, orb = false): void => {
          const l = new THREE.PointLight(color, k, r, 1.6)
          l.position.y = y
          l.userData.orb = orb
          g!.add(l)
        }
        const pillar = (night: number, day: number, r: number, h: number): THREE.Mesh => {
          // ☀ 는 바탕이 밝아 같은 세기로는 묻힌다 → 더 높고 진하게
          const m = beam(bright ? day : night, bright, r, bright ? h * 1.5 : h)
          if (bright) (m.material as THREE.ShaderMaterial).uniforms.uA.value = 2.6
          m.userData.orb = true
          return m
        }
        if (o.kind === OBJ_CURSED) {
          // 저주받은 상자 (2026-10-08 D4): 쇠사슬 궤짝 + 둘레를 도는 보랏빛 룬 고리 (물결 중에는 빨라지고 붉어진다)
          const ring = runeRing(0xb47aff, 0xf0e0ff, bright, 1.35)
          ring.userData.curseRing = true
          g.add(chest(`${sk}cursed`), ring, pillar(OBJ_COL[OBJ_CURSED], 0x8a3ae0, 0.4, 3.4))
          glow(0x9a5aff, 4, 3.5, 0.9, true)
        } else if (o.kind === OBJ_SECRET) {
          // 숨은 보물 (2026-10-08 D4): 금화 더미 + 반짝임 — 어느 정도 다가가야 드러난다 (objShown)
          const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.08), new THREE.MeshBasicMaterial({ color: 0xfff3c0 }))
          spark.position.y = 0.6
          spark.userData.orb = spark.userData.spin = true
          g.add(kitMesh(`${sk}hoard`), spark, pillar(OBJ_COL[OBJ_SECRET], 0xd0a020, 0.3, 3))
        } else if (o.kind === OBJ_CHEST || o.kind === OBJ_GOLDCHEST) {
          const gold = o.kind === OBJ_GOLDCHEST
          g.add(chest(gold ? `${sk}goldc` : bright ? 'b_chest' : 'd_chest'))
          if (gold) glow(0xffc84a, 4, 3, 0.8)
          // 안 연 상자는 바닥 고리와 빛기둥 — 어두운 곳 · 풀숲 · 돌무더기 사이에서도 눈에 띈다. 열면 꺼진다
          const ring = runeRing(gold ? 0xffc84a : 0xffa03a, 0xffe0b0, bright, gold ? 1.2 : 1.05)
          ring.userData.orb = true
          g.add(ring, gold ? pillar(0xffc84a, 0xe09a10, 0.5, 4.2) : pillar(OBJ_COL[OBJ_CHEST], 0xe07a10, 0.36, 3))
        } else if (o.kind === OBJ_URN) {
          g.add(kitMesh(`${sk}urn1`))
        } else {
          const col = [0xff5a3a, 0x5aa8ff, 0xd8a8ff, 0x7aff9a][o.v] ?? 0xffffff
          const orb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 20, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(bright ? 1 : 1.8) }))
          orb.position.y = 1.75
          orb.userData.orb = true
          const ring = runeRing(col, 0xffffff, bright, 0.95)
          ring.userData.orb = true
          g.add(kitMesh(`${sk}shrine`), orb, ring)
          glow(col, 6, 5, 1.5, true)
        }
        g.position.set(o.x * U, 0, o.y * U)
        g.rotation.y = ((o.id * 97) % 628) / 100
        this.scene.add(g)
        this.objMeshes.set(o.id, g)
      }
      // 숨은 보물은 다가가야 드러난다 (열린 뒤에는 금화가 흩어지니 치운다)
      if (o.kind === OBJ_SECRET) g.visible = objShown(o, me)
      if (o.used) {
        for (const c of g.children) {
          for (const l of c.children) if (l.userData.lid) l.rotation.x = Math.max(-1.75, l.rotation.x - 0.12)
          if (c.userData.orb || c.userData.curseRing) c.visible = false
        }
      } else if (o.kind === OBJ_CURSED) {
        const busy = o.v > 0
        for (const c of g.children) {
          if (!c.userData.curseRing) continue
          c.rotation.z += busy ? 0.09 : 0.015
          const u = (c as Decal).material.uniforms
          u.uC.value.setHex(busy ? 0xff3a5a : 0xb47aff)
          u.uA.value = busy ? 0.8 + 0.2 * Math.sin(this.t * 9) : 0.8
        }
      } else if (o.kind === OBJ_SECRET) {
        for (const c of g.children) if (c.userData.spin) {
          c.rotation.y = this.t * 3
          c.scale.setScalar(0.7 + 0.5 * Math.abs(Math.sin(this.t * 4 + o.id)))
        }
      } else if (o.kind === OBJ_SHRINE) {
        for (const c of g.children) if (c.userData.orb && c instanceof THREE.Mesh && c.position.y > 1) c.position.y = 1.75 + Math.sin(this.t * 2 + o.id) * 0.06
      }
    }
    for (const [id, g] of this.objMeshes) {
      if (live.has(id)) continue
      this.drop(g)
      this.objMeshes.delete(id)
    }
  }

  /**
   * 바닥 이름표 하나의 자리 (가운데 y — 그리지 않을 것이면 null). 앞서 놓인 이름표와 겹치면 위로 비키고(2026-10-08 —
   * 마을 가운데 포털 · NPC · 웨이포인트, 한자리에 떨어진 아이템), 반투명 DOM(조작 안내 띠 · 단추) 밑이면 그리지 않는다(비쳐 보여 겹쳐 보였다)
   */
  private placeLabel(cx: number, cy: number, w: number, h: number): number | null {
    const hw = w / 2
    const hh = h / 2
    const hits = (rs: UiRect[], y: number) => rs.find((r) => cx - hw < r.x1 && cx + hw > r.x0 && y - hh < r.y1 && y + hh > r.y0)
    let y = cy
    for (let tries = 0; tries < 8; tries++) {
      const hit = hits(this.labelRects, y)
      if (!hit) break
      y = hit.y0 - hh - 2
    }
    if (hits(this.uiRects, y) || hits(this.labelRects, y)) return null
    this.labelRects.push({ x0: cx - hw, y0: y - hh, x1: cx + hw, y1: y + hh })
    return y
  }

  /** 출구·웨이포인트·포털 이름표 (가까운 것만) */
  private drawPlaceLabels(curr: GameState, lp: number): void {
    if (curr.mode !== 'dungeon' || curr.curArea < 0 || lp < 0) return
    const me = curr.players[lp]
    const l = areaLayout(curr.curArea, this.map)
    const ctx = this.hud.ctx
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    // 이름표는 그 물체 머리 바로 위(높이 h)에 — 맵의 y 를 빼서 올리면 쿼터뷰에서는 오른쪽 위로 비껴 났다 (2026-10-17 사용자)
    const goal = this.nav
    const label = (x: number, y: number, text: string, color: string, h = 1.6, size = 13, arrow = true): number | null => {
      if (Math.hypot(x - me.x, y - me.y) > 12 * 32) return null
      const s = this.worldToScreen(x * U, h, y * U)
      // 큰 문은 머리가 화면 위로 나가기 쉽다 — 발치가 보이면 이름표는 화면 안에
      const foot = this.worldToScreen(x * U, 0, y * U).y
      if (s.y < 60 && foot > 60 && foot < VIEW_H) s.y = 60
      ctx.font = `700 ${size}px "Nanum Myeongjo", serif`
      const w = ctx.measureText(text).width + 14
      const lh = size + 7
      const cy = this.placeLabel(s.x, s.y, w, lh)
      if (cy === null) return null
      ctx.fillStyle = 'rgba(8,7,6,0.72)'
      ctx.fillRect(s.x - w / 2, cy - lh / 2, w, lh)
      ctx.fillStyle = color
      ctx.fillText(text, s.x, cy + 0.5)
      // 길 안내의 갈 곳 위에는 통통 튀는 금빛 ▼ (2026-12-24 — "어디로 가야 하는지 한눈에")
      if (arrow && goal && Math.abs(goal.x - x) + Math.abs(goal.y - y) < 4) {
        const b = cy - lh / 2 - 8 + Math.sin(this.t * 5) * 5
        ctx.beginPath()
        ctx.moveTo(s.x, b)
        ctx.lineTo(s.x - 17, b - 22)
        ctx.lineTo(s.x, b - 16)
        ctx.lineTo(s.x + 17, b - 22)
        ctx.closePath()
        ctx.lineJoin = 'round'
        ctx.lineWidth = 5
        ctx.strokeStyle = 'rgba(30,18,0,0.9)'
        ctx.stroke()
        ctx.fillStyle = '#ffd84a'
        ctx.fill()
      }
      return cy
    }
    // 이름표의 키는 설정을 따른다 (2026-09-23 키 재설정 — 기본 F)
    const F = keyLabel('use')
    for (const e of l.exits) {
      if (e.gate) label(e.x, e.y, `출발 → ${AREAS[gateTarget(curr.curArea, me.wps)].name} · ${F}`, '#ffc48a', 3.5, 18)
      else label(e.x, e.y, `→ ${AREAS[e.to].name} · ${F}`, isTown(e.to) ? '#ffd88a' : '#ffb07a')
    }
    // 다음 막 문 (보스를 잡았을 때만 보인다)
    const gdef = areaDef(curr.curArea)
    if (gdef.gate !== undefined && l.special && gateOpen(gdef, me)) {
      label(l.special.x, l.special.y, `→ ${ACTS[gdef.act + 1].name} · ${AREAS[gdef.gate].name} · ${F}`, '#e0a8ff', 2.85)
    }
    const em = elderMarks(me.quests ?? [])
    const elderMark = em.report ? '?' : em.offer ? '!' : ''
    for (const n of townNpcs(curr.curArea)) {
      const h = NPC_LABEL_H[n.id] ?? 1.8
      const ly = label(n.x, n.y, `${NPC_NAMES[n.id]} · ${F}`, n.id === 'elder' && elderMark ? '#ffd84a' : '#e8d6a8', h, 13, !(n.id === 'elder' && elderMark))
      // 촌장 머리 위 **큰** ! · ? (2026-09-27 사용자: "촌장 카인의 ! · ? 표시를 더 알아보기 쉽게 크게" — 전에는 이름표 앞 작은 글자였다):
      // 보고할 것이 있으면 ?, 맡을 것이 있으면 ! — 모든 막 공유 · 금빛으로 빛나며 위아래로 통통 · 멀리서도 보이게 거리 제한 없이
      if (n.id === 'elder' && elderMark) {
        const s = this.worldToScreen(n.x * U, h, n.y * U)
        // 이름표가 비켜 올라갔으면 ! · ? 도 따라 올라간다
        if (ly !== null) s.y = ly
        const bob = Math.sin(this.t * 3.2) * 5
        const k = 1 + 0.06 * Math.sin(this.t * 6.4)
        ctx.save()
        ctx.font = `900 ${Math.round(66 * k)}px ${SAY_FONT}`
        ctx.textBaseline = 'alphabetic'
        ctx.lineJoin = 'round'
        ctx.lineWidth = 10
        ctx.strokeStyle = 'rgba(24,14,0,0.92)'
        ctx.strokeText(elderMark, s.x, s.y - 20 + bob)
        ctx.shadowColor = 'rgba(255,190,40,0.95)'
        ctx.shadowBlur = 28
        ctx.fillStyle = '#ffd84a'
        ctx.fillText(elderMark, s.x, s.y - 20 + bob)
        ctx.restore()
      }
    }
    for (const o of curr.objects ?? []) {
      const far = Math.hypot(o.x - me.x, o.y - me.y) / TILE
      if (!objShown(o, me) || far > (o.kind === OBJ_SHRINE ? 5 : LABEL_SEE)) continue
      if (o.kind === OBJ_CURSED && o.v > 0) continue
      const name = o.kind === OBJ_SHRINE ? SHRINE_NAMES[o.v] : o.kind === OBJ_GOLDCHEST ? '금빛 상자' : o.kind === OBJ_CURSED ? bt('저주받은 상자') : o.kind === OBJ_SECRET ? '숨은 보물' : '상자'
      const col = o.kind === OBJ_GOLDCHEST || o.kind === OBJ_SECRET ? '#ffd86a' : o.kind === OBJ_SHRINE ? '#d8c8ff' : o.kind === OBJ_CURSED ? '#c88aff' : '#d8cfbf'
      label(o.x, o.y, far > 5 ? name : `${name} · ${F}`, col, o.kind === OBJ_SHRINE ? 1.85 : o.kind === OBJ_CURSED ? 1.4 : o.kind === OBJ_SECRET ? 0.8 : 1.3)
    }
    if (l.wp) label(l.wp.x, l.wp.y, `웨이포인트 · ${F}`, '#9ac8ff')
    if (isTown(curr.curArea)) {
      for (const q of curr.portals) {
        const at = townPortalSpot(l, q.owner)
        if (at) label(at.x, at.y, `타운 포털 → ${areaDef(q.area).name}`, '#9ac8ff', 2.35)
      }
    } else {
      for (const q of curr.portals) if (q.area === curr.curArea) label(q.x, q.y, q.owner < 0 ? `마을로 · ${F}` : `타운 포털 · ${F}`, q.owner < 0 ? '#d8b8ff' : '#9ac8ff', 2.35)
    }
    ctx.restore()
  }

  // ---------- 전리품 ----------
  /** 바닥 전리품: 등급 색 빛기둥 + 작은 상자. 내 것·버려진 것만 (디아블로 개인 전리품) */
  /** 바닥 금화 (인스턴스 하나 — updateDrops 가 프레임마다 다시 채운다 · 자석에 끌려 움직인다) */
  private coins: THREE.InstancedMesh | null = null
  private coinN = 0
  private putGold(x: number, z: number, ry: number, k: number): void {
    let m = this.coins!
    if (this.coinN >= m.instanceMatrix.count) {
      // 모자라면 두 배로 (재질 · 도형은 같이 쓰니 셰이더는 그대로)
      const bigger = new THREE.InstancedMesh(m.geometry, m.material, m.instanceMatrix.count * 2)
      bigger.frustumCulled = false
      for (let i = 0; i < this.coinN; i++) {
        m.getMatrixAt(i, this.tmpM4)
        bigger.setMatrixAt(i, this.tmpM4)
      }
      this.scene.remove(m)
      m.dispose()
      this.scene.add(bigger)
      this.coins = m = bigger
    }
    this.tmpQ.setFromEuler(this.tmpE.set(0, ry, 0))
    this.tmpM4.compose(this.tmpV3.set(x, 0, z), this.tmpQ, this.tmpS3.setScalar(k))
    m.setMatrixAt(this.coinN++, this.tmpM4)
  }

  private updateDrops(curr: GameState, lp: number): void {
    if (lp !== this.localForDrops) {
      for (const g of this.dropMeshes.values()) this.scene.remove(g)
      this.dropMeshes.clear()
      this.localForDrops = lp
    }
    if (!this.coins) {
      const kit = kitPart('d_it_gold')
      this.coins = new THREE.InstancedMesh(kit.geo, kit.mat, 256)
      this.coins.frustumCulled = false
      this.scene.add(this.coins)
    }
    this.coinN = 0
    const live = new Set<number>()
    for (const d of curr.drops) {
      if (d.owner !== lp && d.owner !== -1) continue
      live.add(d.id)
      if (!d.item && d.gold > 0) {
        // 금화 더미는 인스턴스 하나에 모은다 — 많을수록 크다
        this.putGold(d.x * U, d.y * U, d.id * 2.4, 0.75 + Math.min(4, d.gold / 15) * 0.12)
        continue
      }
      let g = this.dropMeshes.get(d.id)
      if (!g && !d.item) {
        // 물약(붉은 병)
        g = new THREE.Group().add(kitMesh('d_it_flask'))
        this.scene.add(g)
        this.dropMeshes.set(d.id, g)
      }
      if (!d.item) {
        g!.position.set(d.x * U, 0, d.y * U)
        continue
      }
      if (!g) {
        g = new THREE.Group()
        const r = d.item.rarity
        const R = this.dropRes
        const col = new THREE.Color(itemColor(d.item))
        // 등급마다 하나씩 만들어 같이 쓴다. ☀ 모래 바닥에서는 더하기 빛이 하얗게 묻혀(2026-11-12) 보통 섞기 + 진한 등급색
        const bright = this.bright
        const c = bright ? (r === 0 ? new THREE.Color(0x7f8794) : col.clone().multiplyScalar(0.82)) : col
        R.beams[r] ??= beam(c.getHex(), bright, 0.13 + r * 0.05, 1.1 + r * 0.8)
        R.rings[r] ??= runeRing(c.getHex(), 0xffffff, bright, 0.42 + r * 0.06)
        const box = this.dropShape(d.item)
        g.add(R.beams[r].clone(), box, R.rings[r].clone())
        g.userData.born = this.t
        g.userData.r = r
        this.scene.add(g)
        this.dropMeshes.set(d.id, g)
      }
      g.position.set(d.x * U, 0, d.y * U)
      // 떠서 천천히 돈다 · 막 떨어졌을 때 튀어 오른다(희귀부터 크게 두 번)
      const item = g.children[1]
      const age = this.t - (g.userData.born as number)
      const rr = g.userData.r as number
      const hop = age < 0.7 ? Math.abs(Math.sin((age / 0.7) * Math.PI * (rr >= 2 ? 2 : 1))) * (1 - age / 0.7) * (rr >= 2 ? 0.7 : 0.3) : 0
      item.position.y = 0.34 + Math.sin(this.t * 2.2 + d.id) * 0.04 + hop
      item.rotation.set(0.35, this.t * 1.5 + d.id, 0)
      item.scale.setScalar(1.35)
    }
    const cm = this.coins!
    cm.count = this.coinN
    cm.visible = this.coinN > 0
    if (this.coinN > 0) cm.instanceMatrix.needsUpdate = true
    for (const [id, g] of this.dropMeshes) {
      if (live.has(id)) continue
      this.scene.remove(g)
      this.dropMeshes.delete(id)
    }
  }

  /** 가까운 전리품 이름표 (디아블로 4 처럼 바닥에 이름) */
  /**
   * 바닥 아이템 이름. 보통은 10칸 안 24개까지, **펼치기 키(기본 Alt)를 누르고 있으면 화면의 것 모두** — 겹치지 않게 위로 쌓이고
   * 마우스를 올린 이름이 밝아진다. 누르면 그 아이템까지 걸어가 줍는다(dropAt → CMD_PICK — 2026-10-08 사용자: "디아블로처럼")
   */
  private drawDropLabels(curr: GameState, lp: number, held = false, cursor?: { x: number; y: number }): void {
    this.dropHits.length = 0
    if (lp < 0) return
    const me = curr.players[lp]
    const ctx = this.hud.ctx
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    let n = 0
    for (const d of curr.drops) {
      if ((d.owner !== lp && d.owner !== -1) || n > (held ? 60 : 24) || !d.item) continue
      if (Math.hypot(d.x - me.x, d.y - me.y) > (held ? 22 : 10) * 32) continue
      // 이름표는 모형 위에 (2026-11-13 2차): 모형 한가운데(0.35)에 떠서 가까이서 · 3인칭에서 모형을 가렸다 →
      // 모형 꼭대기(0.8)의 화면 자리에서 이름표 반 높이만큼 더 올린다 (가까울수록 모형이 커지는 만큼 저절로 더 올라간다)
      const s = this.worldToScreen(d.x * U, 0.8, d.y * U)
      if (s.x < -40 || s.y < -20 || s.x > VIEW_W + 40 || s.y > VIEW_H + 20) continue
      const name = `${betterItem(me, d.item) ? '▲ ' : ''}${itemName(d.item)}`
      // 12 → 16px (펼치기 중 17px) · 바탕은 HUD 칸과 같은 결 (dropLabelPanel — 2026-10-17 사용자: "아이템 이름 칸이 퀄리티가 유독 낮다")
      ctx.font = `700 ${held ? 17 : 16}px "IBM Plex Sans KR", sans-serif`
      const w = ctx.measureText(name).width + (held ? 24 : 20)
      const h = held ? 28 : 26
      // 한자리에 여럿 떨어지면 이름이 포개졌다 → 디아블로처럼 위로 쌓는다 (떨어진 차례대로라 쌓인 자리가 바뀌지 않는다)
      const y = this.placeLabel(s.x, s.y - h / 2 - 2, w, h + (held ? 2 : 0))
      if (y === null) continue
      const x0 = s.x - w / 2
      const y0 = y - h / 2
      const hover = held && !!cursor && cursor.x >= x0 && cursor.x <= x0 + w && cursor.y >= y0 && cursor.y <= y0 + h
      const col = itemColor(d.item)
      dropLabelPanel(ctx, x0, y0, w, h, col, hover)
      // 글씨에 얇은 어두운 외곽선 — 바탕이 비쳐도 또렷하게
      ctx.lineJoin = 'round'
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(0,0,0,0.55)'
      ctx.strokeText(name, s.x, y + 0.5)
      ctx.fillStyle = col
      ctx.fillText(name, s.x, y + 0.5)
      if (held) this.dropHits.push({ id: d.id, x0, y0, x1: x0 + w, y1: y0 + h })
      n++
    }
    ctx.restore()
  }

  /** 펼치기 중 이 자리(논리 좌표)에 그린 아이템 이름의 Drop.id (없으면 null) */
  dropAt(x: number, y: number): number | null {
    for (let i = this.dropHits.length - 1; i >= 0; i--) {
      const r = this.dropHits[i]
      if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return r.id
    }
    return null
  }

  // ---------- 스킬 연출 ----------
  /** 스킬을 쓴 순간: 시전 고리 + 스킬마다의 튀는 효과 */
  private onSkill(e: Extract<SimEvent, { type: 'skill' }>, state: GameState, localPlayer: number): void {
    // 스킬명을 외친다 (우리 편 범위 스킬이면 모이라는 말까지 — 초록 말풍선)
    const shout = skillShout((e.rid ?? e.id) as SkillId)
    if (shout) this.showShout(e.p, shout.text, shout.ally)
    const x = e.x * U
    const z = e.y * U
    const ult = e.slot === 2
    const color = SKILL_COLOR[e.id] ?? 0xffffff
    // 스킬마다 고유 연출 (범위 원 대신 — 2026-10-08 사용자). 없는 것만 예전처럼 모이는 고리
    const at: FxAt = { x, z, aim: angleToRad(e.aim), tx: e.tx * U, tz: e.ty * U, r: 0, ult }
    const own = this.skillFx.cast(e.id, at)
    if (!own || ult) this.spawnRing(x, z, ult ? 2.2 : 1.4, 0.3, ult ? 0.5 : 0.35, color)
    // quarks: 시전자 둘레에서 솟는 반짝임 (스킬 색) · 궁극기는 사방 불티까지
    this.quarks.burst('cast', x, 0.2, z, ult ? 24 : 8, { color })
    if (ult) this.quarks.burst('blast', x, 0.9, z, 28, { color, speed: 1.2 })
    if (ult) {
      this.spawnImpact(x, 1.2, z, color, 4)
      const light = this.takeLight(color, 14, 9, 1.5)
      light.position.set(x, 1.5, z)
      this.flashes.push({ light, life: 0.25 })
      if (e.p === localPlayer) this.shake = Math.max(this.shake, 0.1)
      const v = this.vis[e.p]
      if (v) {
        v.vsx -= 0.3
        v.vsy += 0.45
      }
    }
    // 아래 셋은 고유 연출이 없을 때(예전 판)만 — 이제는 skillFx 가 그린다
    if (!own && (e.id === 'pancharge' || e.id === 'catstep' || e.id === 'catwalk')) {
      const col = SKILL_COLOR[e.id] ?? 0xffffff
      this.spawnRing(x, z, 0.4, 3, 0.7, col)
      for (let k = 0; k < 14; k++) {
        const a = Math.random() * Math.PI * 2
        this.spawnGlow(x + Math.cos(a) * 0.35, 0.2, z + Math.sin(a) * 0.35, 0, 0.06 + Math.random() * 0.04, 0, 0.7, col, 0.6)
      }
    }
    void state
  }

  /** 스킬 범위 공격이 터짐: 크기만큼의 고리 + 스킬별 입자 */
  private onAoe(e: Extract<SimEvent, { type: 'aoe' }>): void {
    const x = e.x * U
    const z = e.y * U
    const r = e.r * U
    const color = SKILL_COLOR[e.id] ?? 0xffffff
    // quarks: 범위만큼 퍼지는 불티 (스킬 색) · 큰 터짐은 파편 · 연기까지
    this.quarks.burst('blast', x, 0.6, z, Math.round(Math.min(44, 10 + r * 6)), { color, speed: Math.max(0.6, r / 2.5) })
    if (e.id === 'grenade' || e.id === 'roar' || e.id === 'supernova' || e.id === 'trap') {
      this.quarks.burst('chunks', x, 0.6, z, Math.round(Math.min(24, 6 + r * 3)))
      this.quarks.burst('smoke', x, 0.4, z, Math.round(Math.min(6, 2 + r)))
      this.explode(x, z, r, e.id === 'grenade' || e.id === 'trap' ? undefined : color)
    }
    if (this.skillFx.aoe(e.id, { x, z, aim: 0, tx: x, tz: z, r, ult: false })) return
    this.spawnRing(x, z, 0.3, r, 0.45, color)
    const n = Math.min(40, Math.round(r * 6))
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2
      const d = Math.random() * r
      const sp = 0.03 + Math.random() * 0.06
      const col = e.id === 'flame' ? (k % 2 === 0 ? 0xff8a3a : 0xffd26a) : e.id === 'oil' ? 0xe8d060 : e.id === 'grenade' ? (k % 2 === 0 ? 0xffb050 : 0x3a3530) : color
      if (e.id === 'grenade' && k % 2 === 1) this.spawnPuff(x + Math.cos(a) * d, 0.4, z + Math.sin(a) * d, Math.cos(a) * sp * 0.3, 0.012, Math.sin(a) * sp * 0.3, 1.1, 0x3a3530, 0.5, 0.5)
      else if (e.id === 'oil') this.spawnParticle(x + Math.cos(a) * d, 0.4, z + Math.sin(a) * d, Math.cos(a) * sp, 0.06 + Math.random() * 0.1, Math.sin(a) * sp, 0.5 + Math.random() * 0.3, col, 0.7)
      else this.spawnGlow(x + Math.cos(a) * d, 0.4, z + Math.sin(a) * d, Math.cos(a) * sp, 0.06 + Math.random() * 0.1, Math.sin(a) * sp, 0.5 + Math.random() * 0.3, col, 0.8)
    }
    if (e.id === 'grenade' || e.id === 'roar' || e.id === 'supernova' || e.id === 'trap') {
      this.spawnImpact(x, 0.8, z, color, r * 2.2)
      this.shake = Math.max(this.shake, 0.15)
    }
  }

  /** 스포트라이트 무대: 땅에 밝은 원 + 테두리, 끝나 갈수록 흐려진다 */
  private updateZones(curr: GameState, localPlayer: number): void {
    const live = new Set<number>()
    for (const zn of curr.zones) {
      live.add(zn.id)
      // 보스 패턴 범위 (‰ 피해 · 모양 · 예고만) — 따로 그린다
      if (zn.pm || zn.kill || zn.kind === ZONE_WARN) {
        this.updateBossZone(zn)
        continue
      }
      let g = this.zoneMeshes.get(zn.id)
      const fuse = zn.kind === ZONE_FUSE
      const acid = zn.kind === ZONE_ACID
      const vortex = zn.kind === ZONE_VORTEX
      const trap = zn.kind === ZONE_TRAP
      const burn = zn.kind === ZONE_BURN
      // 여진(스킬 변형)은 터질 때만 보인다 (skillFx.aoe 'echo')
      if (zn.kind === ZONE_ECHO) continue
      if (!g) {
        g = new THREE.Group()
        // 색의 뜻 (2026-09-23 사용자: "적의 범위 공격은 빨강, 우리 편 힐 · 좋은 효과는 초록 — 초록 독을 좋은 범위로 착각하지 않게"):
        // 산성 웅덩이(토사꾼)는 초록이었다 → 빨강. 스포트라이트 무대(동료 연사 +30%)는 초록 — 투기장에서 상대가 깐 무대는 빨강
        const me = localPlayer >= 0 ? curr.players[localPlayer] : undefined
        const owner = curr.players[zn.owner]
        const hostileStage = !!me && !!owner && me !== owner && isEnemy(me, owner)
        const stage = hostileStage ? 0xff4a3a : allyGood()
        const cDisc = burn ? 0xff6a1a : acid ? 0xff3a1a : fuse ? 0xff3a1a : vortex ? 0x60c8ff : trap ? 0xa07040 : hostileStage ? 0xff3a1a : 0x7affa0
        const cRim = burn ? 0xffa040 : acid ? 0xff5a3a : fuse ? 0xff5a2a : vortex ? 0xa0e8ff : trap ? 0xd0a060 : stage
        g.add(decal(burn || acid ? DC_POOL : vortex ? DC_AURA : DC_CIRCLE, cDisc, cRim, this.bright, burn || acid ? 0.42 : fuse ? 0.3 : 0.16))
        // 무대(스포트라이트) 빛 10 → 6: 빛 번짐(후처리)이 들어온 뒤로 무대 바닥이 하얗게 날아갔다 (2026-10-08 영상 확인).
        // 산성 웅덩이 · 덫은 빛 없이 원만 (2026-10-25 검토 — 재의 들판에서 웅덩이 마흔 남짓이 저마다 점광원이라 빛 받는 재질이 늘 16빛 셰이더로 돌았다).
        // 폭발 예고는 붉은 빛이 피할 신호라 그대로
        if (!acid && !trap) {
          const beam = new THREE.PointLight(fuse ? 0xff4a20 : vortex ? 0x80d0ff : 0xfff0c0, 6, zn.r * U * 2.5, 1.4)
          beam.position.y = 3
          g.add(beam)
        }
        this.scene.add(g)
        this.zoneMeshes.set(zn.id, g)
      }
      g.position.set(zn.x * U, 0.04, zn.y * U)
      g.scale.set(zn.r * U, 1, zn.r * U)
      if (vortex) {
        // 태풍: 돌며 안쪽으로 빨려 드는 입자
        g.rotation.y = this.t * 4
        ;(g.children[0] as Decal).material.uniforms.uT.value = this.t
        if (Math.random() < 0.6) {
          const a = Math.random() * Math.PI * 2
          const d = zn.r * U * (0.5 + Math.random() * 0.5)
          const px = zn.x * U + Math.cos(a) * d
          const pz = zn.y * U + Math.sin(a) * d
          this.spawnGlow(px, 0.3 + Math.random() * 0.8, pz, -Math.cos(a) * 0.06 - Math.sin(a) * 0.05, 0.02, -Math.sin(a) * 0.06 + Math.cos(a) * 0.05, 0.5, 0xc0f0ff, 0.6)
        }
        continue
      }
      const u = (g.children[0] as Decal).material.uniforms
      u.uT.value = this.t
      u.uS.value.setScalar(zn.r * U)
      if (trap) continue
      // 끝나 갈수록 사그라든다
      u.uA.value = Math.min(1, zn.t / (burn || acid ? 40 : 60))
      if (fuse) {
        // 폭발 예고: 안쪽이 바깥 테두리까지 차오르면 터진다
        u.uK.value = 1 - zn.t / zn.max
        u.uA.value = 0.8 + 0.2 * Math.sin(this.t * 18)
        continue
      }
      // 불바다 = 솟는 불티 · 산성 웅덩이 = 거품
      if (Math.random() < (burn ? 0.5 : acid ? 0.15 : 0)) {
        const a = Math.random() * Math.PI * 2
        const d = Math.random() * zn.r * U * 0.9
        const px = zn.x * U + Math.cos(a) * d
        const pz = zn.y * U + Math.sin(a) * d
        if (burn) this.spawnGlow(px, 0.1, pz, 0, 0.05 + Math.random() * 0.06, 0, 0.5 + Math.random() * 0.3, Math.random() < 0.5 ? 0xff8a3a : 0xffd26a, 0.8)
        else this.spawnGlow(px, 0.05, pz, 0, 0.03 + Math.random() * 0.03, 0, 0.6, 0xff7a4a, 0.6)
      }
    }
    for (const [id, g] of this.zoneMeshes) {
      if (live.has(id)) continue
      this.scene.remove(g)
      // 재질은 해제하지 않는다 (GPU 자원이 없는 작은 재질이라 버리면 저절로 치워진다). 해제하면 그 셰이더를 쓰는 재질이
      // 하나도 안 남는 순간 셰이더 프로그램까지 지워져, 다음 장판에서 다시 컴파일하느라 화면이 멈췄다 (2026-09-23 과부하 시험)
      this.zoneMeshes.delete(id)
    }
  }

  /**
   * 보스 패턴 범위 (2026-09-23): 원 · 고리 · 줄 · 부채. 빨간 모양 안이 차오르면 터진다(줄은 길이 쪽으로, 원 · 부채는 가운데서 밖으로).
   * 이어지는 둘째 범위(wait)는 기다리는 동안 숨긴다. 빛은 달지 않는다 — 광선 여럿에 점광원을 달면 빛 수가 바뀌어 셰이더를 다시 짠다
   */
  private updateBossZone(zn: Zone): void {
    let g = this.zoneMeshes.get(zn.id)
    const shape = zn.shape ?? ZS_CIRCLE
    const warn = zn.kind === ZONE_WARN
    // 즉사기: 검붉게 덮는다(더하기가 아니라 덮기 — 바닥이 어두워진다) · 테두리는 새빨갛게 · 고리의 안쪽(안전한 곳) 테두리는 금빛
    const kill = !!zn.kill
    // ☀ 밝은 판 (2026-10-08 사용자: "철면수심전용에서 맵 자체가 밝다 보니 보스의 스킬이 잘 보이지 않는다"): 빛 더하기(Additive)로 깐 빨강이
    // 밝은 바닥 위에서 하얗게 묻혔다 → 진한 붉은색을 보통 섞기로 덮고 · 테두리를 진하게 · 바깥에 어두운 외곽선
    const bright = this.bright
    if (!g) {
      g = new THREE.Group()
      const shp = shape === ZS_LINE ? DC_LINE : shape === ZS_RING ? DC_RING : shape === ZS_CONE ? DC_CONE : DC_CIRCLE
      const d = decal(shp, kill ? 0xb00010 : bright ? 0xd8102e : 0xff3a1a, kill ? 0xff3a1a : bright ? 0x7a0018 : 0xffa060, bright || kill, kill ? 0.55 : bright ? 0.38 : 0.3)
      const u = d.material.uniforms
      u.uIn.value = Math.max(0.02, Math.min(0.98, (zn.r2 ?? 0) / zn.r))
      u.uArc.value = ((zn.arc ?? 0) / 1024) * Math.PI * 2
      if (shape === ZS_LINE) u.uS.value.set((zn.len ?? 0) * U, zn.r * 2 * U)
      else u.uS.value.setScalar(zn.r * U)
      g.add(d)
      if (kill && shape === ZS_RING) {
        // 즉사기 고리의 안쪽(안전한 곳)은 금빛 테
        const safe = decal(DC_CIRCLE, 0xffd84a, 0xfff0b0, bright, 0.12)
        safe.scale.setScalar(u.uIn.value)
        safe.material.uniforms.uS.value.setScalar(zn.r * U * u.uIn.value)
        safe.position.y = 0.01
        g.add(safe)
      }
      this.scene.add(g)
      this.zoneMeshes.set(zn.id, g)
    }
    g.visible = !zn.wait
    if (zn.wait) return
    g.position.set(zn.x * U, 0.05, zn.y * U)
    // quarks: 범위 안에서 솟는 불티 — 즉사기는 더 촘촘히 (예고가 더 잘 보이게 · 계획서 E3)
    if (Math.random() < (kill ? 0.9 : 0.4)) {
      const za = -((zn.a ?? 0) / 1024) * Math.PI * 2
      let lx = 0
      let lz = 0
      if (shape === ZS_LINE) {
        lx = Math.random() * (zn.len ?? 0) * U
        lz = (Math.random() - 0.5) * zn.r * 2 * U
      } else {
        const r0 = shape === ZS_RING ? (zn.r2 ?? 0) * U : 0
        const rr = r0 + Math.sqrt(Math.random()) * (zn.r * U - r0)
        const half = shape === ZS_CONE ? ((zn.arc ?? 0) / 1024) * Math.PI * 2 : Math.PI
        const aa = (Math.random() * 2 - 1) * half
        lx = Math.cos(aa) * rr
        lz = -Math.sin(aa) * rr
      }
      // 무리의 회전(g.rotation.y = za)과 같게 돌린다
      const wx = zn.x * U + lx * Math.cos(za) + lz * Math.sin(za)
      const wz = zn.y * U - lx * Math.sin(za) + lz * Math.cos(za)
      this.quarks.burst('ember', wx, 0.1, wz, 1)
    }
    g.rotation.y = -((zn.a ?? 0) / 1024) * Math.PI * 2
    if (shape === ZS_LINE) g.scale.set((zn.len ?? 0) * U, 1, zn.r * 2 * U)
    else g.scale.set(zn.r * U, 1, zn.r * U)
    const k = 1 - zn.t / Math.max(1, zn.max)
    // 차오르기: 줄은 길이 쪽으로, 원 · 부채는 가운데서 밖으로, 고리는 진해지기만 (예고만인 것은 옅게)
    const blink = zn.t < 14 ? 0.7 + 0.3 * Math.sin(this.t * 40) : 0.92 + 0.08 * Math.sin(this.t * 12)
    for (const o of g.children as Decal[]) {
      const u = o.material.uniforms
      u.uT.value = this.t
      u.uK.value = k
      u.uA.value = blink * (warn ? 0.7 : shape === ZS_RING ? 0.65 + 0.35 * k : 1)
    }
  }

  /** 보스 범위가 터졌다: 모양대로 번쩍 + 파편 + 흔들림 */
  private onBossBlast(e: Extract<SimEvent, { type: 'bzone' }>, state: GameState, localPlayer: number): void {
    const x = e.x * U
    const z = e.y * U
    const light = this.takeLight(0xff5a2a, 14, Math.max(4, e.r * U * 2.4), 1.5)
    light.position.set(x, 1, z)
    this.flashes.push({ light, life: 0.16 })
    const burst = (px: number, pz: number, size: number, n: number) => {
      this.spawnImpact(px, 0.7, pz, 0xff7a4a, size)
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2
        const sp = 0.04 + Math.random() * 0.08
        if (k % 2 === 0) this.spawnGlow(px, 0.5, pz, Math.cos(a) * sp, 0.08 + Math.random() * 0.1, Math.sin(a) * sp, 0.5, 0xff8a5a, 1)
        else this.spawnPuff(px, 0.4, pz, Math.cos(a) * sp * 0.3, 0.012, Math.sin(a) * sp * 0.3, 1, 0x3a2420, 0.45, 0.5)
      }
    }
    if (e.shape === ZS_LINE) {
      const a = (e.a / 1024) * Math.PI * 2
      const n = Math.max(2, Math.round(e.len / 70))
      for (let i = 0; i <= n; i++) {
        const d = (e.len * i) / n
        burst(x + Math.cos(a) * d * U, z + Math.sin(a) * d * U, e.r * U * 3, 3)
      }
    } else if (e.shape === ZS_CONE) {
      const a0 = (e.a / 1024) * Math.PI * 2
      const arc = (e.arc / 1024) * Math.PI * 2
      for (let i = 0; i < 7; i++) {
        const a = a0 - arc + (arc * 2 * i) / 6
        burst(x + Math.cos(a) * e.r * U * 0.65, z + Math.sin(a) * e.r * U * 0.65, e.r * U * 0.9, 3)
      }
    } else if (e.shape === ZS_RING) {
      this.spawnRing(x, z, e.r2 * U, e.r * U, 0.45, ENEMY_AOE)
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2
        const d = ((e.r2 + e.r) / 2) * U
        burst(x + Math.cos(a) * d, z + Math.sin(a) * d, (e.r - e.r2) * U * 0.9, 2)
      }
    } else {
      this.spawnRing(x, z, 0.3, e.r * U, 0.45, ENEMY_AOE)
      burst(x, z, e.r * U * 2.2, 14)
    }
    const me = localPlayer >= 0 ? state.players[localPlayer] : null
    if (me && Math.hypot(me.x - e.x, me.y - e.y) < 600) this.shake = Math.max(this.shake, 0.15)
  }

  /** 수류탄: 던진 곳에서 목표로 포물선 */
  private updateThrows(curr: GameState): void {
    const live = new Set<number>()
    for (const t of curr.throws) {
      live.add(t.id)
      let m = this.throwMeshes.get(t.id)
      if (!m) {
        m = kitMesh('d_it_grenade')
        this.scene.add(m)
        this.throwMeshes.set(t.id, m)
      }
      const k = 1 - t.t / t.max
      m.position.set((t.x0 + (t.x - t.x0) * k) * U, 0.5 + Math.sin(k * Math.PI) * 2.2, (t.y0 + (t.y - t.y0) * k) * U)
      m.rotation.set(k * 9, t.id, k * 4) // 구르며 난다
    }
    for (const [id, m] of this.throwMeshes) {
      if (live.has(id)) continue
      this.scene.remove(m)
      this.throwMeshes.delete(id)
    }
  }

  /** 버프 고리: 발밑에 버프 색 고리가 돈다 (철벽 금 · 포효 붉은 금 · 연사 주황 · 치명타 노랑 · 회전 빨강 · 궁극기 공연은 그 스킬의 색) */
  private updateAuras(curr: GameState, pos: { x: number; z: number }[]): void {
    let n = 0
    for (let i = 0; i < curr.players.length; i++) {
      const p = curr.players[i]
      if (!p.alive || p.left || p.downed || this.hidden[i]) continue
      const f = p.fx
      const col = f[FX_WHIRL] > 0 ? 0xff5a3a : f[FX_GUARD] > 0 ? 0xe0a060 : f[FX_SHOW] > 0 ? (SKILL_COLOR[CHAR_SKILLS[p.char][2]] ?? 0xffd86a) : f[FX_CRIT] > 0 ? 0xffd86a : f[FX_PARTYDR] > 0 ? 0xff9a50 : f[FX_RATE] > 0 ? 0xffb04a : -1
      if (col < 0) continue
      let m = this.auras[n]
      if (!m) {
        m = decal(DC_AURA, 0xffffff, 0xffffff, this.bright)
        this.auras[n] = m
        this.scene.add(m)
      }
      m.visible = true
      const u = m.material.uniforms
      ;(u.uC.value as THREE.Color).setHex(col)
      ;(u.uHot.value as THREE.Color).setHex(col).lerp(WHITE, this.bright ? 0.2 : 0.55)
      u.uT.value = this.t * (f[FX_WHIRL] > 0 ? 8 : 2)
      m.position.set(pos[i].x, 0.05, pos[i].z)
      m.scale.setScalar(f[FX_WHIRL] > 0 ? 1.7 : 0.75)
      n++
    }
    for (let i = n; i < this.auras.length; i++) this.auras[i].visible = false
  }

  /**
   * 회복 구슬: **흰 테두리를 두른 초록 십자**가 떠서 맥박치듯 흔들린다 — 늘 화면 쪽을 본다 (2026-10-08 사용자: "체력 구슬은 알아보기 쉽게
   * 병원 표시나 초록 십자가 표시로" — 붉은 구슬은 괴물의 붉은 투사체 · 피와 헷갈렸다). 도형 · 재질은 모두 같이 쓴다
   */
  private updateGlobes(curr: GameState): void {
    const live = new Set<number>()
    for (const g0 of curr.globes) {
      live.add(g0.id)
      let g = this.globeMeshes.get(g0.id)
      if (!g) {
        g = new THREE.Group()
        if (g0.share) {
          const cross = new THREE.Group()
          cross.name = 'cross'
          const m = kitMesh('d_it_cross')
          m.position.y = -0.26 // 바닥이 원점인 모형 → 가운데로
          cross.add(m)
          const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0x4aff8a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.7 }))
          halo.scale.setScalar(0.95)
          g.add(halo, cross)
        } else {
          const m = kitMesh('d_it_medkit')
          m.position.y = -0.15
          g.add(m)
        }
        this.scene.add(g)
        this.globeMeshes.set(g0.id, g)
      }
      // 사라지기 3초 전부터 깜빡인다
      g.visible = !(g0.ttl < 180 && Math.floor(g0.ttl / 8) % 2 === 0)
      const k = 1 + Math.sin(this.t * 6 + g0.id) * 0.08
      g.scale.setScalar(k)
      g.position.set(g0.x * U, 0.35 + Math.sin(this.t * 3 + g0.id) * 0.06, g0.y * U)
      // 초록 십자는 늘 화면을 본다
      if (g0.share) g.getObjectByName('cross')?.quaternion.copy(this.camera.quaternion)
    }
    for (const [id, g] of this.globeMeshes) {
      if (live.has(id)) continue
      this.scene.remove(g)
      this.globeMeshes.delete(id)
    }
  }

  /** 몬스터 투사체: 붉은 빛 구슬 (느리다 — 보고 피하라고) */
  private updateShots(prev: GameState, curr: GameState, alpha: number): void {
    const prevById = new Map<number, { x: number; y: number }>()
    for (const s0 of prev.mshots) prevById.set(s0.id, s0)
    const trail = this.t - this.shotTrailT >= 1 / 60
    if (trail) this.shotTrailT = this.t
    const pts = this.shotPts
    if (!pts.parent) {
      ;(pts.material as THREE.ShaderMaterial).uniforms.uMap.value = this.glowTex
      this.scene.add(pts)
    }
    const col = this.tmpCol
    let n = 0
    for (const s0 of curr.mshots) {
      if (n >= this.shotCap) break
      const p = prevById.get(s0.id) ?? s0
      const sd = MONSTER_LIST[s0.kind]
      // 총잡이 탄은 작고 밝게 (☀ 물방울 하늘색)
      const color = sd?.gun && this.bright ? 0x3fc8ff : (sd?.shotColor ?? 0xff5a2a)
      col.setHex(color)
      const x = (p.x + (s0.x - p.x) * alpha) * U
      const z = (p.y + (s0.y - p.y) * alpha) * U
      this.shotPos[n * 3] = x
      this.shotPos[n * 3 + 1] = 0.9
      this.shotPos[n * 3 + 2] = z
      this.shotCol[n * 3] = col.r
      this.shotCol[n * 3 + 1] = col.g
      this.shotCol[n * 3 + 2] = col.b
      this.shotSize[n] = (sd?.gun ? 0.36 : 0.55) + Math.sin(this.t * 20 + s0.id) * 0.06
      // 궤적: 탄이 지나간 자리에 빛점 하나 (60분의 1초마다 — 화면 주사율이 높아도 같은 길이 · 탄 종류는 가리지 않는다)
      if (trail) this.quarks.burst('trail', x, 0.9, z, 1, { color })
      n++
    }
    // 🌙 괴물 눈빛 무리도 같은 빛점 묶음에 (monsters3d eyes — 그리기 호출이 늘지 않는다)
    const mv = this.monsterView
    for (let i = 0; i < mv.eyeN && n < this.shotCap; i++, n++) {
      const o = i * 7
      this.shotPos[n * 3] = mv.eyes[o]
      this.shotPos[n * 3 + 1] = mv.eyes[o + 1]
      this.shotPos[n * 3 + 2] = mv.eyes[o + 2]
      this.shotCol[n * 3] = mv.eyes[o + 3]
      this.shotCol[n * 3 + 1] = mv.eyes[o + 4]
      this.shotCol[n * 3 + 2] = mv.eyes[o + 5]
      this.shotSize[n] = mv.eyes[o + 6]
    }
    const g = pts.geometry
    g.setDrawRange(0, n)
    pts.visible = n > 0
    if (n > 0) {
      for (const k of ['position', 'aColor', 'aSize']) {
        const a = g.getAttribute(k) as THREE.BufferAttribute
        a.clearUpdateRanges()
        a.addUpdateRange(0, n * a.itemSize)
        a.needsUpdate = true
      }
      // 크기 = 월드 칸 → 화면 px: 그리기 버퍼 높이 / (2 tan(fov/2))
      ;(pts.material as THREE.ShaderMaterial).uniforms.uScale.value = this.gl.getDrawingBufferSize(this.tmpV2).y / (2 * Math.tan((this.camera.fov * Math.PI) / 360))
    }
  }

  /** 거대한 막 보스 빛: 보이는 가장 가까운 거대한 보스의 앞(카메라 쪽) 위에서 비춘다 */
  private updateGiantLight(curr: GameState): void {
    const dark = this.map.theme.dark
    let best: { x: number; z: number; top: number } | null = null
    let bd = 30 * 30
    for (const m of curr.monsters) {
      if (m.hp <= 0 || !isGiant(m) || this.hiddenM.has(m.id)) continue
      const at = this.monsterView.shown.get(m.id)
      if (!at) continue
      const d = (at.x - this.camTarget.x) ** 2 + (at.z - this.camTarget.z) ** 2
      if (d < bd) {
        bd = d
        best = { x: at.x, z: at.z, top: monsterTop(m) }
      }
    }
    const l = this.giantLight
    if (!best) {
      l.visible = false
      return
    }
    l.visible = true
    // 등장 장면 동안은 두 배 넘게 밝힌다 — 🌙 보스 방은 어두워 카메라가 가도 보스가 어둠에 묻혔다 (2026-10-22 "보스가 제대로 보이게")
    const cut = this.bossCut ? 2.4 : 1
    l.intensity = dark.lantern * 9 * cut * (1 + Math.sin(this.t * 2.1) * 0.05)
    l.distance = (12 + best.top * 1.6) * (this.bossCut ? 1.4 : 1)
    // 보스에서 카메라 쪽 — 쿼터뷰는 예전 그대로(카메라가 YAW 쪽), 3인칭으로 옆 · 뒤에서 보면 역광이던 것
    const cdx = this.camera.position.x - best.x
    const cdz = this.camera.position.z - best.z
    const cl = Math.hypot(cdx, cdz) || 1
    l.position.set(best.x + (cdx / cl) * best.top * 0.45, best.top * 0.6, best.z + (cdz / cl) * best.top * 0.45)
  }

  /** 등불: 살아 있는 플레이어마다 따뜻한 빛. 쓰러지면 꺼져 간다 */
  private updateLanterns(curr: GameState, pos: { x: number; z: number }[]): void {
    const dark = this.map.theme.dark
    for (let i = 0; i < this.lanterns.length; i++) {
      const l = this.lanterns[i]
      const p = curr.players[i]
      if (p?.alive && !p.left && pos[i]) PUSH.value[i].set(pos[i].x, pos[i].z)
      else PUSH.value[i].set(-999, -999)
      if (!p || !p.alive || p.left) {
        l.visible = false
        continue
      }
      l.visible = true
      const flicker = 1 + Math.sin(this.t * 13 + i * 2) * 0.04 + Math.sin(this.t * 7.3 + i) * 0.03
      // 2026-10-08 영상 확인: 등불이 머리 바로 위(1.7)라 계란 몸이 하얗게 날아갔고(툰 명암 + 빛 번짐), 파티가 모이면 넷이 겹쳐 더 했다 →
      // 더 높이(3.2) 달고 세기를 조금 올려 바닥 밝기는 비슷하게 · 곁(2.5 안)에 다른 등불이 있으면 그만큼 줄인다
      let near = 0
      for (let j = 0; j < this.lanterns.length; j++) {
        const q = curr.players[j]
        if (j === i || !q || !q.alive || q.left || !pos[j]) continue
        if ((pos[j].x - pos[i].x) ** 2 + (pos[j].z - pos[i].z) ** 2 < 2.5 * 2.5) near++
      }
      l.intensity = (dark.lantern * 8 * flicker * (p.downed ? 0.45 : 1)) / (1 + 0.6 * near)
      l.position.set(pos[i].x, 3.2, pos[i].z)
    }
  }

  /** 땅 위 원 (예고): 월드 중심 (x, z) · 반지름 r (타일 단위) 을 화면에 점선으로 */
  private groundCircle(ctx: CanvasRenderingContext2D, x: number, z: number, r: number, color: string, alpha: number): void {
    ctx.save()
    ctx.strokeStyle = color
    ctx.globalAlpha = Math.min(1, alpha)
    ctx.lineWidth = 2
    ctx.setLineDash([7, 5])
    ctx.beginPath()
    // 조각마다 카메라 앞면에서 자른다 (1 · 3인칭에서 원의 뒤쪽 점이 화면을 가로지르지 않게)
    let pen = false
    for (let k = 0; k < 36; k++) {
      const a0 = (k / 36) * Math.PI * 2
      const a1 = ((k + 1) / 36) * Math.PI * 2
      const q = this.segToScreen(x + Math.cos(a0) * r, 0.05, z + Math.sin(a0) * r, x + Math.cos(a1) * r, 0.05, z + Math.sin(a1) * r)
      if (!q) {
        pen = false
        continue
      }
      if (!pen || q.cut) ctx.moveTo(q.x1, q.y1)
      ctx.lineTo(q.x2, q.y2)
      pen = true
    }
    ctx.stroke()
    ctx.restore()
  }

  /**
   * 몬스터 머리 위 체력 바 (최근 3초 안에 맞은 것만) + 궁수 조준선(예고 동안 붉은 선 — 피할 때라는 신호)
   */
  /** 1인칭 손에 든 무기 (뷰모델 — 2026-10-24): 내 몸은 숨기니 무기만 카메라 오른쪽 아래에. 근접 무기는 세워 들고 휘두른다 */
  private viewGun: { id: string; group: THREE.Group; tip: THREE.Object3D } | null = null
  private flipY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)
  private dropViewGun(): void {
    if (!this.viewGun) return
    this.scene.remove(this.viewGun.group)
    const old = this.viewGun.group
    // 도는 컴파일(3인칭 준비 · 지역 이동)이 끝난 뒤에 지운다 — 그 전에 지우면 컴파일 확인이 죽는다
    this.afterCompiles(() =>
      old.traverse((o) => {
        ;((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose?.()
      }),
    )
    this.viewGun = null
  }
  private updateViewGun(p: PlayerState | undefined, k: number): void {
    const w = p ? WEAPONS[p.weapon] : undefined
    if (!this.fpsCam || !this.fpsFirst || !p || !p.alive || !w) {
      if (this.viewGun) this.viewGun.group.visible = false
      return
    }
    const meat = w.family === 'violin' ? meatOf(p.equip?.[0]) : 0
    const vid = `${p.weapon}:${meat}:${p.equip?.[0]?.rarity ?? 0}`
    if (this.viewGun?.id !== vid) {
      this.dropViewGun()
      const { group, tip } = buildGun(w, 0.42, meat, p.equip?.[0]?.rarity ?? 0)
      group.traverse((o) => (o.castShadow = o.receiveShadow = false))
      // 몸에 들린 크기 그대로면 눈앞에서 화면 아래를 다 가렸다. 0.6 → 0.3 · 자리도 절반(화면에 보이는 크기 · 자리는 같다):
      // 앞 0.46 + 총 길이가 몸 반지름(0.44칸)을 넘어 벽에 붙으면 총구가 벽 속에 박혔다 (2026-10-25 검토)
      group.scale.setScalar(w.melee ? 0.21 : 0.3)
      this.scene.add(group)
      this.viewGun = { id: vid, group, tip }
    }
    const g = this.viewGun!.group
    g.visible = true
    // 카메라 기준 오른쪽 0.1 · 아래 0.085 · 앞 0.23 — 쏘면 반동만큼 뒤로 · 총의 앞(+z)을 카메라 앞(-z)으로 돌린다
    const kick = Math.min(0.03, p.recoil * 0.0015)
    g.position.copy((w.melee ? this.tmpV3.set(0.125, -0.115, -0.25) : this.tmpV3.set(0.1, -0.085, -0.23 + kick)).applyQuaternion(this.camera.quaternion).add(this.camera.position))
    g.quaternion.copy(this.camera.quaternion).multiply(this.flipY)
    if (w.melee) {
      // 비스듬히 세워 들었다가 오른쪽 위 → 왼쪽 아래로 (몸이 휘두르는 때와 같다)
      const s = k > 0 ? Math.sin((1 - k) * Math.PI) : 0
      g.rotateY(0.1 + s * 0.85).rotateX(-0.95 + s * 0.8)
    }
  }

  /** 맞은 쪽 (화면 기준 각도 — HUD 가장자리 호). 1인칭은 시선이 화면 위 — 쿼터뷰의 고정 각도(worldDirToScreen)로는 엉뚱한 쪽을 가리켰다 */
  private hitDirAngle(wx: number, wy: number): number | null {
    return wx === 0 && wy === 0 ? null : this.screenAngle(wx, wy)
  }

  /** 월드 방향 → 화면 각도 (맞은 쪽 · 나침반). 3인칭은 시선이 화면 위 */
  private screenAngle(wx: number, wy: number): number {
    if (this.fpsCam) return Math.atan2(wy, wx) - this.fpsYaw - Math.PI / 2
    const sd = worldDirToScreen(wx, wy)
    return Math.atan2(sd.y, sd.x)
  }

  /** 내가 쓰러뜨린 자리의 붉은 X (2026-10-24 — 덕코프 영상: 처치하면 그 자리에 X 와 작은 고리가 잠깐 남는다) */
  private killXs: { x: number; z: number; t: number }[] = []
  private drawKillXs(dt: number): void {
    if (this.killXs.length === 0) return
    const ctx = this.hud.ctx
    ctx.save()
    ctx.lineCap = 'round'
    ctx.shadowColor = 'rgba(255,30,30,0.9)'
    ctx.shadowBlur = 10
    for (const m of this.killXs) {
      m.t -= dt
      const k = Math.max(0, m.t / KILLX_LIFE)
      const p = this.worldToScreen(m.x, 0.9, m.z)
      // 처음엔 크게 찍혔다가 제 크기로 · 끝 40% 동안 흐려진다
      const d = 14 * (1 + Math.max(0, (k - 0.8) / 0.2) * 0.6)
      ctx.globalAlpha = Math.min(1, k * 2.5)
      ctx.strokeStyle = '#ff4a40'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.moveTo(p.x - d, p.y - d)
      ctx.lineTo(p.x + d, p.y + d)
      ctx.moveTo(p.x + d, p.y - d)
      ctx.lineTo(p.x - d, p.y + d)
      ctx.stroke()
      ctx.strokeStyle = '#ffe8e0'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
    this.killXs = this.killXs.filter((m) => m.t > 0)
  }

  private drawMonsterBars(curr: GameState): void {
    const ctx = this.hud.ctx
    this.sumLead.clear()
    for (const m of curr.monsters) {
      if (m.hp <= 0 || this.hiddenM.has(m.id)) continue
      const at = this.monsterView.shown.get(m.id)
      if (!at) continue
      const def = MONSTER_LIST[m.kind]
      // 정예 "보호막": 막이 서 있는 동안 하늘빛 원 (이때는 쏴도 안 다친다 — 기다렸다 쏘라는 신호)
      if (m.elite & EA_SHIELD && shieldUp(curr.tick, m)) this.groundCircle(ctx, at.x, at.z, bodyR(m) * U * 1.7, '#7ad8ff', 0.75 + 0.2 * Math.sin(this.t * 10))
      if (m.st === MS_WINDUP && def.attack === 'lob' && m.mode === 0) {
        // 산성·불덩이 예고: 떨어질 자리
        this.groundCircle(ctx, m.ax * U, m.ay * U, (def.blast ?? ACID.r) * U, ENEMY_AOE_CSS, 0.3 + 0.5 * (1 - m.t / def.windup))
      }
      if (m.st === MS_WINDUP && def.special === 'blink' && m.mode === 2) {
        // 그림자 순간이동 예고: 나타날 자리
        this.groundCircle(ctx, m.ax * U, m.ay * U, 0.6, '#d89aff', 0.4 + 0.5 * (1 - m.t / 22))
      }
      if (m.st === MS_WINDUP && m.pat === PAT.nova) {
        // 불꽃 고리 예고: 사방으로 짧은 선
        const n = m.stage >= 2 ? LORD.novaRage : LORD.nova
        const a0 = (m.aim / 1024) * Math.PI * 2
        const k = 1 - m.t / (m.wmax || 40)
        ctx.save()
        ctx.strokeStyle = ENEMY_AOE_CSS
        ctx.globalAlpha = 0.3 + 0.5 * k
        ctx.setLineDash([5, 5])
        for (let i = 0; i < n; i++) {
          const a = a0 + (i / n) * Math.PI * 2
          const f = this.worldToScreen(at.x + Math.cos(a) * 1.2, 0.9, at.z + Math.sin(a) * 1.2)
          const t = this.worldToScreen(at.x + Math.cos(a) * (3 + k * 3), 0.9, at.z + Math.sin(a) * (3 + k * 3))
          ctx.beginPath()
          ctx.moveTo(f.x, f.y)
          ctx.lineTo(t.x, t.y)
          ctx.stroke()
        }
        ctx.restore()
      }
      if (m.st === MS_WINDUP && m.pat === PAT.fan) {
        // 거미줄 부채 예고: 일곱 갈래 (분노하면 아홉)
        const a0 = Math.atan2(m.ay - m.y, m.ax - m.x)
        const n = m.stage >= 1 ? QUEEN.fanRage : QUEEN.fan
        const h = (n - 1) / 2
        ctx.save()
        ctx.strokeStyle = '#e8f0d8'
        ctx.globalAlpha = 0.5
        ctx.setLineDash([6, 6])
        for (let k = 0; k < n; k++) {
          const a = a0 + ((k - h) / h) * ((QUEEN.spread * Math.PI) / 180)
          const q = this.segToScreen(at.x, 0.9, at.z, at.x + Math.cos(a) * 9, 0.9, at.z + Math.sin(a) * 9)
          if (!q) continue
          ctx.beginPath()
          ctx.moveTo(q.x1, q.y1)
          ctx.lineTo(q.x2, q.y2)
          ctx.stroke()
        }
        ctx.restore()
      }
      if (m.st === MS_WINDUP && ((def.attack === 'ranged' && m.mode === 0) || m.mode === 1)) {
        const k = 1 - m.t / def.windup
        // 겨눈 곳 너머까지 1.4배 (월드에서 늘린 뒤 카메라 앞면에서 자른다)
        const q = this.segToScreen(at.x, 0.9, at.z, at.x + (m.ax * U - at.x) * 1.4, 0.9, at.z + (m.ay * U - at.z) * 1.4)
        if (q) {
          ctx.save()
          ctx.globalAlpha = 0.25 + k * 0.6
          ctx.strokeStyle = '#ff4a3a'
          ctx.lineWidth = 1 + k * 2
          ctx.setLineDash([8, 6])
          ctx.beginPath()
          ctx.moveTo(q.x1, q.y1)
          ctx.lineTo(q.x2, q.y2)
          ctx.stroke()
          ctx.restore()
        }
      }
      this.drawSay(ctx, m, at, def)
      // 정예는 늘, 나머지는 맞은 뒤 3초만. 보스 · 우두머리는 화면 위 큰 막대와 따로 머리 위에 큰 이름표
      // 1인칭: 먼 괴물의 이름 · 체력 띠는 그리지 않는다 — 지평선까지 겹쳐 보였다 (보스 이름표 · 공격 예고는 그대로)
      const camD = this.fpsCam ? Math.hypot(at.x - this.camera.position.x, at.z - this.camera.position.z) : 0
      if (this.fpsCam && !isBossLike(m) && camD > 14) continue
      const goblin = def.attack === 'flee'
      if (isBossLike(m)) {
        // 등장 배너가 떠 있는 동안은 숨긴다 (배너가 이름을 말한다 — 같은 이름이 둘 겹쳤다)
        if (this.t - this.bossIntroAt > 3.5) this.drawBossPlate(ctx, curr, m, at, def)
        continue
      }
      if (!m.elite && !goblin && curr.tick - m.hitTick > 180) continue
      // 3인칭: 벽 · 생울타리 뒤 괴물의 띠는 그리지 않는다(2D 라 벽을 뚫고 보였다) · 멀수록 작게 0.7 ~ 1.1배 (2026-10-25 검토)
      if (this.fpsCam && rayBlocked(this.map, this.camera.position.x / U, this.camera.position.z / U, at.x / U, at.z / U)) continue
      const bk = this.fpsCam ? Math.max(0.7, Math.min(1.1, 1.25 - camD * 0.04)) : 1
      const s0 = this.worldToScreen(at.x, monsterTop(m) + 0.15, at.z)
      // 막대를 굵게 (2026-10-08 사용자: "모든 몬스터의 체력바가 너무 얇아서 잘 안 보인다" — 30 × 4px(안쪽 2px) → 44 · 정예 54 × 8px)
      const w = (m.elite ? 54 : 44) * bk
      const bh = Math.round(8 * bk)
      const k = Math.max(0, m.hp / m.maxHp)
      ctx.globalAlpha = m.elite ? 1 : Math.min(1, (180 - (curr.tick - m.hitTick)) / 30)
      ctx.fillStyle = 'rgba(12,8,16,0.82)'
      ctx.fillRect(s0.x - w / 2 - 1, s0.y - 1, w + 2, bh + 2)
      ctx.fillStyle = 'rgba(70,40,40,0.9)'
      ctx.fillRect(s0.x - w / 2 + 1, s0.y + 1, w - 2, bh - 2)
      // 깎인 몫은 흰 띠로 잠깐 남았다 줄어든다 · 맞은 순간 번쩍 (2026-10-24 — 덕코프)
      const gh = hpGhost(`m${m.id}`, k)
      drawGhostBar(ctx, s0.x - w / 2 + 1, s0.y + 1, w - 2, bh - 2, k, gh.ghost)
      ctx.fillStyle = m.elite || goblin ? '#ffb84a' : '#ef4a3a'
      ctx.fillRect(s0.x - w / 2 + 1, s0.y + 1, (w - 2) * k, bh - 2)
      // 위쪽 빛 한 줄 (막대가 납작한 판처럼 보이지 않게)
      ctx.fillStyle = 'rgba(255,255,255,0.28)'
      ctx.fillRect(s0.x - w / 2 + 1, s0.y + 1, (w - 2) * k, 2)
      drawFlashBar(ctx, s0.x - w / 2 + 1, s0.y + 1, w - 2, bh - 2, k, gh.flash)
      if (goblin) {
        // 크게 · 테두리 · 깜빡이는 금빛 — 멀리서도 눈에 띄게 (2026-09-25 사용자: "보이지도 않았는데 이미 도망갔대")
        const pulse = 0.75 + 0.25 * Math.sin(this.t * 6)
        ctx.font = '800 17px "Nanum Myeongjo", serif'
        ctx.textAlign = 'center'
        ctx.lineWidth = 4
        ctx.strokeStyle = 'rgba(40,24,0,0.9)'
        ctx.strokeText(bt('★ 보물 고블린 ★'), s0.x, s0.y - 6)
        ctx.globalAlpha = pulse
        ctx.fillStyle = '#ffd84a'
        ctx.fillText(bt('★ 보물 고블린 ★'), s0.x, s0.y - 6)
        ctx.globalAlpha = 1
      }
      if (m.elite) {
        // 이름 · 능력을 크게 · 어두운 테두리 (2026-10-08 사용자: "정예 몬스터의 능력과 이름은 전투 중에 거의 보이지 않는다" — 10 · 9px 테두리 없음)
        ctx.textAlign = 'center'
        ctx.lineJoin = 'round'
        ctx.font = '800 15px "Nanum Myeongjo", serif'
        ctx.lineWidth = 4
        ctx.strokeStyle = 'rgba(20,10,4,0.92)'
        ctx.strokeText(`정예 ${def.name}`, s0.x, s0.y - 5)
        ctx.fillStyle = '#ffd86a'
        ctx.fillText(`정예 ${def.name}`, s0.x, s0.y - 5)
        const af = affixNames(m.elite)
        if (af) {
          ctx.font = '700 13px "IBM Plex Sans KR", "Malgun Gothic", system-ui, sans-serif'
          ctx.lineWidth = 3.5
          ctx.strokeStyle = 'rgba(24,8,32,0.92)'
          ctx.strokeText(af, s0.x, s0.y - 22)
          ctx.fillStyle = '#f0c4ff'
          ctx.fillText(af, s0.x, s0.y - 22)
        }
      }
      ctx.globalAlpha = 1
    }
  }

  /**
   * 보스 · 우두머리 머리 위 큰 이름표 (2026-09-23 사용자: "중간보스 · 막 보스는 화면 위 가운데에만 이름과 체력이 떠서
   * 누가 보스인지 안 보인다 — 보스 위에 이름표를 크게"). 표 · 이름 · 체력 막대 — 높이 BOSS_PLATE_H 만큼(말풍선은 그 위로).
   */
  private drawBossPlate(ctx: CanvasRenderingContext2D, curr: GameState, m: Monster, at: { x: number; z: number }, def: MonsterDef): void {
    const unique = !def.boss
    const p = this.bossPlateAt(m, at, def)
    // 후원으로 부른 우두머리(중간보스)는 그 지역 우두머리 이름이 아니라 제 이름 — 위쪽 막대("○○님의 구울 · 중간보스")와 같게
    const summoned = m.sum !== undefined
    const name = (unique && !summoned && curr.curArea >= 0 ? areaDef(curr.curArea).unique?.name : undefined) ?? def.name
    const col = unique ? '#ffb46a' : '#ff6a4a'
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.font = '800 22px "Nanum Myeongjo", serif'
    const w = Math.max(104, ctx.measureText(name).width + 30)
    const by = p.y - 10
    // 체력 막대 (금 테)
    const k = Math.max(0, Math.min(1, m.hp / m.maxHp))
    ctx.fillStyle = 'rgba(0,0,0,0.72)'
    ctx.fillRect(p.x - w / 2, by, w, 7)
    const gh = hpGhost(`m${m.id}`, k)
    drawGhostBar(ctx, p.x - w / 2 + 1, by + 1, w - 2, 5, k, gh.ghost)
    const g = ctx.createLinearGradient(p.x - w / 2, 0, p.x + w / 2, 0)
    g.addColorStop(0, '#6a0a0a')
    g.addColorStop(1, '#e0402a')
    ctx.fillStyle = g
    ctx.fillRect(p.x - w / 2 + 1, by + 1, (w - 2) * k, 5)
    drawFlashBar(ctx, p.x - w / 2 + 1, by + 1, w - 2, 5, k, gh.flash)
    ctx.strokeStyle = 'rgba(201,162,74,0.85)'
    ctx.lineWidth = 1
    ctx.strokeRect(p.x - w / 2 - 0.5, by - 0.5, w + 1, 8)
    // 이름
    ctx.lineJoin = 'round'
    ctx.lineWidth = 5
    ctx.strokeStyle = 'rgba(0,0,0,0.85)'
    ctx.strokeText(name, p.x, by - 6)
    ctx.shadowColor = unique ? 'rgba(255,160,80,0.55)' : 'rgba(255,70,40,0.6)'
    ctx.shadowBlur = 10
    ctx.fillStyle = col
    ctx.fillText(name, p.x, by - 6)
    ctx.shadowBlur = 0
    // 표: ── 보스 ── / ── 우두머리 ──
    const tag = unique ? (summoned ? '중간보스' : '우두머리') : '보스'
    const ty = by - 32
    ctx.font = '800 11px "IBM Plex Sans KR", sans-serif'
    const tw = ctx.measureText(tag).width
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(0,0,0,0.8)'
    ctx.strokeText(tag, p.x, ty)
    ctx.fillStyle = '#f1d58a'
    ctx.fillText(tag, p.x, ty)
    ctx.strokeStyle = 'rgba(241,213,138,0.7)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(p.x - tw / 2 - 30, ty - 4)
    ctx.lineTo(p.x - tw / 2 - 6, ty - 4)
    ctx.moveTo(p.x + tw / 2 + 6, ty - 4)
    ctx.lineTo(p.x + tw / 2 + 30, ty - 4)
    ctx.stroke()
    // 보스 패턴 이름 (예고 동안 — 몇 번 보면 이름과 모양을 외운다)
    const pat = (m.pat ?? -1) >= 0 ? BOSS_PATS[m.pat!] : undefined
    if (pat && m.st === MS_WINDUP) {
      ctx.font = '800 15px "IBM Plex Sans KR", sans-serif'
      ctx.lineWidth = 4
      ctx.strokeStyle = 'rgba(0,0,0,0.85)'
      ctx.strokeText(`${pat.name}!`, p.x, by + 24)
      ctx.globalAlpha = 0.75 + 0.25 * Math.sin(this.t * 14)
      ctx.fillStyle = '#ff6a4a'
      ctx.fillText(`${pat.name}!`, p.x, by + 24)
      ctx.globalAlpha = 1
    }
    // 우두머리의 정예 능력 (막대 아래 작게)
    const af = affixNames(m.elite)
    if (af) {
      ctx.font = '600 10px system-ui, sans-serif'
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(0,0,0,0.8)'
      ctx.strokeText(af, p.x, by + 19)
      ctx.fillStyle = '#e8b0ff'
      ctx.fillText(af, p.x, by + 19)
    }
    ctx.restore()
  }

  /**
   * 보스 이름표 자리: 모델 키 바로 위 (실사 모델은 키 = MONSTER_TOP × 크기 — 예전 1.4 배는 머리 위로 한참 떴다).
   * 거대한 보스는 머리가 화면 위로 나가기도 한다 → 화면 안에 붙잡아 둔다 — 위쪽 가운데 보스 막대 판(y 14 ~ 56)과 겹치지 않게 118px (표 꼭대기가 p.y - 55)
   */
  private bossPlateAt(m: Monster, at: { x: number; z: number }, _def: MonsterDef): { x: number; y: number } {
    const p = this.worldToScreen(at.x, monsterTop(m) + 0.3, at.z)
    if (isGiant(m)) p.y = Math.max(p.y, 118)
    return p
  }

  /**
   * 조준점 (sim px): 보통은 커서 아래 바닥. 커서가 **괴물의 보이는 몸** 위면 그 괴물을 겨눈다 — 머리 쪽(위 HEAD_ZONE)이면 가운데(약점 · 치명타),
   * 아니면 몸 앞쪽(치명타 아님). 처음에는 거대한 보스만 그랬고(2026-09-24) 나머지는 커서를 총 높이(0.95칸) 바닥 자리로만 바꿔,
   * 키가 0.9칸인 ☀ 슬라임은 머리 위 허공을 · 키 큰 해골은 가슴을 겨눠야 치명타였다 (2026-11-13 사용자: "몬스터에 에임을 두고 쏴도 안 되고 조금 더 위에 쏴야")
   */
  aimPoint(sx: number, sy: number, state?: GameState, me?: { x: number; y: number }): { x: number; y: number } {
    const w = this.screenToWorld(sx, sy)
    state ??= this.lastCurr ?? undefined
    if (!state) return w
    let best: { x: number; y: number } | null = null
    let bestY = -Infinity
    // 커서 아래 바닥 자리 둘레의 것만 화면에 비춰 본다 (괴물 수백 마리를 프레임 · 틱마다 두 번씩 비추지 않게) — 거대한 보스는 몸이 커 늘 본다
    const near = 5 * TILE
    for (const m of state.monsters) {
      if (m.hp <= 0 || this.hiddenM.has(m.id)) continue
      const giant = isGiant(m)
      if (!giant && (Math.abs(m.x - w.x) > near || Math.abs(m.y - w.y) > near)) continue
      const at = this.monsterView.shown.get(m.id)
      if (!at) continue
      const foot = this.worldToScreen(at.x, 0, at.z)
      const top = this.worldToScreen(at.x, giant ? monsterTop(m) : this.monsterView.bodyTop(m), at.z)
      const h = foot.y - top.y
      if (h <= 0) continue
      const half = h * (isQuadruped(m.kind) ? 0.62 : giant ? 0.3 : 0.36)
      if (sy < top.y - (giant ? 0 : h * 0.06) || sy > foot.y + h * 0.08 || Math.abs(sx - foot.x) > half) continue
      // 겹쳐 보이면 화면에서 앞에 선 것(발이 더 아래)
      if (foot.y <= bestY) continue
      bestY = foot.y
      const head = sy < top.y + h * (giant ? 0.3 : HEAD_ZONE)
      if (head || !me) best = { x: m.x, y: m.y }
      else {
        // 몸 앞쪽: 가운데에서 나를 향해 몸 반지름의 0.7 (약점 반경 0.5 밖)
        const dx = me.x - m.x
        const dy = me.y - m.y
        const dd = Math.hypot(dx, dy) || 1
        const k = Math.min(bodyR(m) * 0.7, dd * 0.5)
        best = { x: m.x + (dx / dd) * k, y: m.y + (dy / dd) * k }
      }
    }
    return best ?? w
  }

  /** 괴물 머리 위: 후원 소환 이름표("○○님의 도살자") · 말풍선(방송 채팅 · 후원 글). 말풍선 자리를 기억해 둔다 */
  private drawSay(ctx: CanvasRenderingContext2D, m: Monster, at: { x: number; z: number }, def: MonsterDef): void {
    const top = monsterTop(m)
    let head = this.worldToScreen(at.x, top + 0.35, at.z)
    let under: number | undefined
    // 보스 · 우두머리는 큰 이름표(drawBossPlate) 위로 · 위에 자리가 없으면 표 아래로
    if (isBossLike(m)) {
      const p = this.bossPlateAt(m, at, def)
      head = { x: p.x, y: p.y - BOSS_PLATE_H }
      under = p.y + 8
    } else if (m.elite) {
      // 정예: 이름 · 능력 글씨를 크게 한 만큼(2026-10-08) 말풍선을 위로 — 겹치지 않게
      head = { x: head.x, y: head.y - 26 }
    }
    if (m.sum !== undefined) {
      const who = this.summonLabel?.(m.sumBy ?? -1, m.sum - 1)
      if (who) {
        // 한 번에 부른 무리의 첫 괴물만 닉네임을 크게 (2026-10-23 사용자: "후원한 사람 닉네임 잘 보이게 크게") — 나머지는 작게(열이 다 크면 화면을 덮는다)
        const key = `${m.sumBy}:${m.sum}`
        const lead = !this.sumLead.has(key)
        this.sumLead.add(key)
        const px = Math.round((lead ? 22 : 12) * this.sayScale)
        ctx.save()
        ctx.font = `${lead ? 900 : 800} ${px}px ${SAY_FONT}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'alphabetic'
        ctx.lineJoin = 'round'
        ctx.lineWidth = lead ? 6 : 3
        ctx.strokeStyle = 'rgba(0,0,0,0.85)'
        const label = `${who} ${def.name}`
        ctx.strokeText(label, head.x, head.y - 14)
        ctx.fillStyle = '#7dffc4'
        ctx.fillText(label, head.x, head.y - 14)
        ctx.restore()
        head = { x: head.x, y: head.y - (px + 4) }
      }
    }
    // 시청자 이름 괴물: 머리 위에 하늘빛 닉네임 (말풍선은 그 위)
    const viewer = m.sum === undefined ? this.viewerLabel?.(m.id) : undefined
    if (viewer) {
      ctx.save()
      ctx.font = `800 ${Math.round(14 * this.sayScale)}px ${SAY_FONT}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'alphabetic'
      ctx.lineWidth = 3.5
      ctx.strokeStyle = 'rgba(0,0,0,0.8)'
      ctx.strokeText(viewer, head.x, head.y - 14)
      ctx.fillStyle = VIEWER_TAG
      ctx.fillText(viewer, head.x, head.y - 14)
      ctx.restore()
      head = { x: head.x, y: head.y - 18 * this.sayScale }
    }
    const say = this.says.get(m.id)
    if (!say) return
    say.x = at.x
    say.z = at.z
    say.top = top
    this.drawBubble(ctx, head, say, under)
  }

  /** 괴물이 쓰러졌거나 사라진 말풍선: 마지막으로 그린 자리(시체 위, 조금 낮게)에 제 시간까지 */
  private drawOrphanSays(curr: GameState): void {
    if (this.says.size === 0) return
    const alive = new Set<number>()
    for (const m of curr.monsters) if (m.hp > 0) alive.add(m.id)
    const ctx = this.hud.ctx
    for (const [id, say] of this.says) {
      if (alive.has(id)) continue
      if (say.x === undefined || say.z === undefined || say.until <= performance.now()) {
        if (say.until <= performance.now()) this.says.delete(id)
        continue
      }
      this.drawBubble(ctx, this.worldToScreen(say.x, (say.top ?? 1) * 0.5 + 0.35, say.z), say)
    }
  }

  /** under: 머리 위에 자리가 없을 때(화면 위 보스 막대 판까지 62px 안) 풍선 윗변을 둘 y — 꼬리는 위를 가리킨다 */
  private drawBubble(ctx: CanvasRenderingContext2D, head: { x: number; y: number }, say: { nick: string; text: string; until: number; gold: boolean; warn?: boolean }, under?: number): void {
    const left = say.until - performance.now()
    if (left <= 0) return
    ctx.save()
    ctx.globalAlpha = Math.min(1, left / 350)
    // 보스 즉사기 대사(warn): 크고 검붉게 — 무엇이 오는지 한눈에. 방송 글(시청자 · 후원)은 방송 글자 크기(sayScale)를 곱한다
    const warn = !!say.warn
    // 방송 글은 1.4 배부터 (2026-10-22 사용자: "시청자 채팅도 말풍선이 더 크고 잘 보이게") — 글 20px · 이름 15px
    const k = warn ? 1 : this.sayScale * 1.4
    const textFont = warn ? `800 19px ${SAY_FONT}` : `700 ${Math.round(14 * k)}px ${SAY_FONT}`
    const nickFont = `800 ${warn ? 13 : Math.round(11 * k)}px ${SAY_FONT}`
    ctx.font = textFont
    const tw = ctx.measureText(say.text).width
    ctx.font = nickFont
    const nw = ctx.measureText(say.nick).width
    const w = Math.max(tw, nw) + (warn ? 30 : 22 * k)
    const h = warn ? 52 : 40 * k
    const bx = head.x - w / 2
    const flip = under !== undefined && head.y - 26 - h < 62
    const by = flip ? under + 8 : head.y - 26 - h
    ctx.fillStyle = warn ? '#2a0406' : say.gold ? '#fff4d0' : '#ffffff'
    roundRect(ctx, bx, by, w, h, 10 * k)
    ctx.fill()
    // 테두리: 즉사기 빨강 · 후원 금빛 · 채팅은 어두운 테 — 밝은 바닥(☀)에서 흰 풍선이 묻히지 않게
    ctx.strokeStyle = warn ? `rgba(255,60,40,${0.6 + 0.4 * Math.sin(performance.now() / 70)})` : say.gold ? '#d8a83a' : 'rgba(20,24,30,0.55)'
    ctx.lineWidth = warn ? 3 : 2
    ctx.stroke()
    ctx.beginPath()
    if (flip) {
      ctx.moveTo(head.x - 6, by + 1)
      ctx.lineTo(head.x + 6, by + 1)
      ctx.lineTo(head.x, by - 8)
    } else {
      ctx.moveTo(head.x - 6, by + h - 1)
      ctx.lineTo(head.x + 6, by + h - 1)
      ctx.lineTo(head.x, by + h + 8)
    }
    ctx.closePath()
    ctx.fill()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = nickFont
    ctx.fillStyle = warn ? '#ff8a6a' : say.gold ? '#9a6a10' : '#12a86a'
    ctx.fillText(say.nick, head.x, by + (warn ? 15 : 12 * k))
    ctx.font = textFont
    ctx.fillStyle = warn ? '#ffffff' : '#1a1f26'
    ctx.fillText(say.text, head.x, by + (warn ? 36 : 28 * k))
    ctx.restore()
  }

  /**
   * 막 보스 즉사기 경고 (2026-09-24 사용자: "화면에서도 주의하라는 게 잘 보이도록"): 예고 동안 화면 가장자리가 붉게 맥박치고,
   * 가운데 위에 "⚠ 즉사기 — 이름" 과 피하는 법 한 줄 · 남은 시간 막대. 끝나 갈수록 빨리 깜빡인다
   */
  private drawUltWarn(): void {
    const w = this.ultWarn
    if (!w) return
    const now = performance.now()
    if (now > w.until + 400) {
      this.ultWarn = null
      return
    }
    const left = Math.max(0, (w.until - now) / Math.max(1, w.until - w.t0))
    const fade = Math.min(1, (now - w.t0) / 200) * Math.min(1, (w.until + 400 - now) / 400)
    const pulse = 0.5 + 0.5 * Math.sin((now - w.t0) / (left < 0.3 ? 45 : 110))
    const ctx = this.hud.ctx
    ctx.save()
    const g = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.32, VIEW_W / 2, VIEW_H / 2, VIEW_W * 0.62)
    g.addColorStop(0, 'rgba(160,0,0,0)')
    g.addColorStop(1, `rgba(170,0,0,${(0.3 + 0.35 * pulse) * fade})`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    ctx.globalAlpha = fade
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    const y = VIEW_H * 0.3
    ctx.font = `900 ${Math.round(38 * VIEW_K)}px ${SAY_FONT}`
    ctx.lineWidth = 6
    ctx.strokeStyle = 'rgba(0,0,0,0.85)'
    const title = `⚠ 즉사기 — ${w.name}`
    ctx.strokeText(title, VIEW_W / 2, y)
    ctx.fillStyle = `rgb(255,${Math.round(70 + 90 * pulse)},${Math.round(50 + 40 * pulse)})`
    ctx.fillText(title, VIEW_W / 2, y)
    ctx.font = `800 ${Math.round(20 * VIEW_K)}px ${SAY_FONT}`
    ctx.lineWidth = 4
    ctx.strokeText(w.hint, VIEW_W / 2, y + 34 * VIEW_K)
    ctx.fillStyle = '#ffffff'
    ctx.fillText(w.hint, VIEW_W / 2, y + 34 * VIEW_K)
    // 남은 시간 막대
    const bw = 360 * VIEW_K
    ctx.fillStyle = 'rgba(0,0,0,0.6)'
    ctx.fillRect(VIEW_W / 2 - bw / 2, y + 48 * VIEW_K, bw, 6 * VIEW_K)
    ctx.fillStyle = '#ff3a2a'
    ctx.fillRect(VIEW_W / 2 - bw / 2, y + 48 * VIEW_K, bw * left, 6 * VIEW_K)
    ctx.restore()
  }

  /**
   * 시청자 비석: 바닥에 선 작은 돌(☀ 는 파스텔 팻말) + 이름 한 줄 + 마지막 말 · 사연 한 줄. 재질 · 도형 없이 HUD 캔버스에 그린다(그리기 호출이 늘지 않는다).
   * shortcut: 캔버스라 캐릭터 · 벽에 가려지지 않고 위에 겹친다 — 거슬리면 InstancedMesh 돌 + 캔버스 이름으로 바꾼다
   */
  private drawTombs(): void {
    const list = this.tombSource?.()
    if (!list || list.length === 0) return
    const ctx = this.hud.ctx
    const bright = this.bright
    for (const t of list) {
      if (this.fogR > 0 && this.lastViewer && !canSee(this.map, [this.lastViewer], t.x, t.y, this.fogR)) continue
      const foot = this.worldToScreen(t.x * U, 0, t.y * U)
      if (foot.x < -60 || foot.x > VIEW_W + 60 || foot.y < 0 || foot.y > VIEW_H + 40) continue
      const h = foot.y - this.worldToScreen(t.x * U, 1, t.y * U).y
      // 3인칭에서 아주 멀면(몇 픽셀) 글씨만 떠다닌다 · 코앞이면 화면을 덮는다(캔버스라 내 캐릭터 위에 그려진다) — 가까울수록 옅게, 아주 가까우면 그리지 않는다
      if (h < 9 || h >= 120) continue
      const w = h * 0.7
      const won = t.kind !== 'rip'
      ctx.save()
      ctx.globalAlpha = Math.min(1, (120 - h) / 50)
      // 돌: 둥근 머리의 판 (이긴 자리 · 달아난 자리는 금빛)
      ctx.beginPath()
      ctx.moveTo(foot.x - w / 2, foot.y)
      ctx.lineTo(foot.x - w / 2, foot.y - h + w / 2)
      ctx.arc(foot.x, foot.y - h + w / 2, w / 2, Math.PI, 0)
      ctx.lineTo(foot.x + w / 2, foot.y)
      ctx.closePath()
      ctx.fillStyle = won ? (bright ? '#ffe28a' : '#b9973a') : bright ? '#ffd3ea' : '#7d828c'
      ctx.fill()
      ctx.lineWidth = Math.max(1.5, h * 0.07)
      ctx.strokeStyle = won ? (bright ? '#c9952a' : '#4a3a10') : bright ? '#c77aa8' : '#2c2f36'
      ctx.stroke()
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = `${Math.round(h * 0.42)}px ${SAY_FONT}`
      ctx.fillStyle = ctx.strokeStyle
      ctx.fillText(t.kind === 'win' ? '👑' : t.kind === 'ran' ? '💰' : bright ? '★' : '✝', foot.x, foot.y - h * 0.5)
      // 이름 · 사연
      const k = this.sayScale
      const line1 = t.kind === 'win' ? `${t.nick} 승리` : t.kind === 'ran' ? `${t.nick} 승리` : bright ? `${t.nick} 여기서 퐁!` : `${t.nick} 여기 잠들다`
      const line2 = t.kind === 'win' ? `${t.who ?? ''} 쓰러진 자리` : t.kind === 'ran' ? '보물을 들고 달아난 자리' : t.say ? `“${t.say.length > 18 ? `${t.say.slice(0, 17)}…` : t.say}”` : ''
      ctx.textBaseline = 'alphabetic'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = 'rgba(0,0,0,0.8)'
      const y1 = foot.y - h - (line2 ? 21 : 6) * k
      ctx.font = `800 ${Math.round(14 * k)}px ${SAY_FONT}`
      ctx.lineWidth = 3.5
      ctx.strokeText(line1, foot.x, y1)
      ctx.fillStyle = won ? '#ffd84a' : VIEWER_TAG
      ctx.fillText(line1, foot.x, y1)
      if (line2) {
        ctx.font = `700 ${Math.round(12 * k)}px ${SAY_FONT}`
        ctx.lineWidth = 3
        ctx.strokeText(line2, foot.x, y1 + 15 * k)
        ctx.fillStyle = '#e8ecf2'
        ctx.fillText(line2, foot.x, y1 + 15 * k)
      }
      ctx.restore()
    }
  }

  /** 채팅 합창의 탄막: 줄마다 3초 동안 화면을 건넌다 · 높이는 여덟 줄(CHORUS_VOICES)을 돌려 쓴다. 즉사기 경고가 떠 있으면 그리지 않는다(피하는 법을 가린다) */
  private drawChorus(): void {
    if (this.chorusFx.length === 0) return
    const FLY = 3000
    const now = performance.now()
    if (now - this.chorusFx[this.chorusFx.length - 1].t0 > FLY) {
      this.chorusFx.length = 0
      return
    }
    if (this.ultWarn) return
    const ctx = this.hud.ctx
    const px = Math.round(30 * VIEW_K * this.sayScale)
    const nickFont = `800 ${Math.round(px * 0.62)}px ${SAY_FONT}`
    const textFont = `900 ${px}px ${SAY_FONT}`
    ctx.save()
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 6
    ctx.strokeStyle = 'rgba(0,0,0,0.8)'
    ctx.globalAlpha = 0.92
    this.chorusFx.forEach((c, i) => {
      const t = (now - c.t0) / FLY
      if (t <= 0 || t >= 1) return
      // 줄 높이: 위 14% ~ 62% 를 여덟으로 나누고 세 칸씩 건너뛰어 이웃 줄이 붙지 않게 (3 과 8 은 서로소 — 여덟 줄이 다 다른 높이)
      const y = VIEW_H * (0.14 + (0.48 * (((i * 3) % 8) + 0.5)) / 8)
      ctx.font = nickFont
      const nw = ctx.measureText(c.nick).width + px * 0.3
      ctx.font = textFont
      const x = VIEW_W + 20 - t * (VIEW_W + 40 + nw + ctx.measureText(c.text).width)
      ctx.strokeText(c.text, x + nw, y)
      ctx.fillStyle = '#ffffff'
      ctx.fillText(c.text, x + nw, y)
      ctx.font = nickFont
      ctx.strokeText(c.nick, x, y)
      ctx.fillStyle = VIEWER_TAG
      ctx.fillText(c.nick, x, y)
    })
    ctx.restore()
  }

  /** 큰 후원 예고: 가운데 큰 숫자(3 · 2 · 1 — 초마다 커졌다 줄어든다) + 그 아래 "○○님의 막 보스!" · 가장자리가 금빛으로 맥박 */
  private drawDonWarn(): void {
    const w = this.donWarn
    if (!w) return
    const now = performance.now()
    if (now > w.until + 250) {
      this.donWarn = null
      return
    }
    const leftMs = Math.max(0, w.until - now)
    const sec = Math.max(1, Math.ceil(leftMs / 1000))
    const inSec = 1 - (leftMs % 1000) / 1000
    const fade = Math.min(1, (now - w.t0) / 150) * Math.min(1, (w.until + 250 - now) / 250)
    const ctx = this.hud.ctx
    ctx.save()
    const g = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.35, VIEW_W / 2, VIEW_H / 2, VIEW_W * 0.62)
    g.addColorStop(0, 'rgba(255,170,40,0)')
    g.addColorStop(1, `rgba(255,150,30,${(0.12 + 0.18 * (1 - inSec)) * fade})`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    ctx.globalAlpha = fade
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    const y = VIEW_H * 0.36
    const k = 1.35 - 0.35 * Math.min(1, inSec * 3)
    ctx.strokeStyle = 'rgba(0,0,0,0.85)'
    // 다 셌으면(일어난 뒤 옅어지는 동안) 숫자는 지운다 — "1" 이 이벤트 배너와 함께 남아 있었다
    if (leftMs > 0) {
      ctx.font = `900 ${Math.round(84 * k * VIEW_K)}px ${SAY_FONT}`
      ctx.lineWidth = 8
      ctx.strokeText(String(sec), VIEW_W / 2, y)
      ctx.fillStyle = '#ffd24a'
      ctx.fillText(String(sec), VIEW_W / 2, y)
    }
    ctx.font = `900 ${Math.round(28 * VIEW_K)}px ${SAY_FONT}`
    ctx.lineWidth = 5
    ctx.strokeText(w.title, VIEW_W / 2, y + 44 * VIEW_K)
    ctx.fillStyle = '#ffae4a'
    ctx.fillText(w.title, VIEW_W / 2, y + 44 * VIEW_K)
    ctx.restore()
  }

  /** 쓰러진 동료: 머리 위에 남은 시간 · 일으키는 진행 고리, 가까이 가면 "F 길게" 안내 */
  private drawDowned(curr: GameState, pos: { x: number; z: number }[], opts: RenderOptions): void {
    const ctx = this.hud.ctx
    const me = opts.localPlayer >= 0 ? curr.players[opts.localPlayer] : null
    for (let i = 0; i < curr.players.length; i++) {
      const p = curr.players[i]
      if (!p.alive || !p.downed || p.left) continue
      const s0 = this.worldToScreen(pos[i].x, 1.2, pos[i].z)
      const r = 17
      ctx.save()
      ctx.fillStyle = 'rgba(13,17,23,0.75)'
      ctx.beginPath()
      ctx.arc(s0.x, s0.y, r + 4, 0, Math.PI * 2)
      ctx.fill()
      // 남은 시간 (빨강) · 일으키는 진행 (파랑)
      ctx.lineWidth = 4
      ctx.strokeStyle = '#ff5a4a'
      ctx.beginPath()
      ctx.arc(s0.x, s0.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p.downTimer / (60 * 12)))
      ctx.stroke()
      if (p.revive > 0) {
        ctx.strokeStyle = '#9fe0ff'
        ctx.lineWidth = 6
        ctx.beginPath()
        ctx.arc(s0.x, s0.y, r - 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (p.revive / REVIVE_TICKS))
        ctx.stroke()
      }
      ctx.font = '700 13px "IBM Plex Sans KR", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#ffffff'
      ctx.fillText(`${Math.ceil(p.downTimer / 60)}`, s0.x, s0.y + 1)
      if (me && me.id !== i && me.alive && !me.downed && Math.hypot(me.x - p.x, me.y - p.y) < 90) {
        ctx.font = '600 13px "IBM Plex Sans KR", sans-serif'
        ctx.lineWidth = 3
        ctx.strokeStyle = 'rgba(0,0,0,0.7)'
        ctx.strokeText(`${keyLabel('use')} 누르고 있기: 일으키기`, s0.x, s0.y - 32)
        ctx.fillStyle = '#9fe0ff'
        ctx.fillText(`${keyLabel('use')} 누르고 있기: 일으키기`, s0.x, s0.y - 32)
      }
      ctx.restore()
    }
  }

  /** 이 사람의 총구 (정조준하는 나는 눈앞에 든 총의 총구) */
  private muzzleOf(i: number, out: THREE.Vector3): THREE.Vector3 {
    const v = this.fpsFirst && i === this.fpsPlayer ? this.viewGun : null
    return (v?.group.visible ? v.tip : this.rigs[i].gunTip).getWorldPosition(out)
  }
  /** 탄마다 처음 본 때의 총구: 판정이 가는 길(몸 가운데에서 곧게)에서 총구가 벗어난 만큼 · 총구가 길의 몇 칸째인가 · rise = 정조준한 시선의 [눈높이, 기울기] */
  private bulletFrom = new Map<number, { x: number; y: number; z: number; s0: number; rise: [number, number] | null }>()
  private bulletMuzzle(b: Bullet, dx: number, dz: number): { x: number; y: number; z: number; s0: number; rise: [number, number] | null } {
    let f = this.bulletFrom.get(b.id)
    if (f) return f
    f = { x: 0, y: 0, z: 0, s0: 0, rise: null }
    if (this.rigs[b.owner]) {
      const m = this.muzzleOf(b.owner, this.tmpV3)
      const mx = m.x - b.ox * U
      const mz = m.z - b.oy * U
      const s0 = mx * dx + mz * dz
      const off = Math.abs(mx * dz - mz * dx)
      // 둘레로 뿌리는 기술처럼 총구 쪽으로 나가지 않는 탄은 몸 가운데에서
      if (s0 > 0 && off < Math.max(0.6, s0) && off < 1.2) f = { x: mx - dx * s0, y: m.y - GUN_H, z: mz - dz * s0, s0, rise: null }
      if (this.fpsFirst && b.owner === this.fpsPlayer) {
        const d = this.camera.getWorldDirection(this.tmpV3)
        f.rise = [this.camera.position.y, d.y / Math.max(0.2, Math.hypot(d.x, d.z))]
      }
    }
    this.bulletFrom.set(b.id, f)
    return f
  }

  /**
   * 탄 줄기 (2026-12-25 사용자: "총에서 총알이 나가는 게 아니라 배에서 나가는 걸로 보여"): 판정은 몸 가운데에서 곧게 나가지만
   * 그림은 총구에서 나와 MUZZLE_JOIN 칸에 걸쳐 그 길로 모인다. 정조준하면 시선(화면 가운데)을 따라 오르내린다
   */
  private updateBullets(prev: GameState, curr: GameState, alpha: number): void {
    // 지난 틱 자리는 탄 객체를 그대로 가리킨다 (프레임마다 탄 수만큼 새 객체를 만들지 않는다)
    const prevById = this.bulletPrev
    prevById.clear()
    for (const b of prev.bullets) prevById.set(b.id, b)
    const inst = this.shotInst
    const o = this.shotObj
    const C = this.streakCols
    const head = this.shotHead
    const tail = this.shotTail
    let n = 0
    for (const b of curr.bullets) {
      if (n + 3 > SHOT_INST) break
      const pb = prevById.get(b.id)
      const x = ((pb ? pb.x : b.px) + (b.x - (pb ? pb.x : b.px)) * alpha) * U
      const z = ((pb ? pb.y : b.py) + (b.y - (pb ? pb.y : b.py)) * alpha) * U
      const speed = Math.hypot(b.vx, b.vy)
      const dx = speed > 0 ? b.vx / speed : 1
      const dz = speed > 0 ? b.vy / speed : 0
      // 무기마다 줄기 길이·색이 다르다: 저격은 길고 하얗게, 산탄은 짧고 주황 · 레일건 푸른 빛줄 · 석궁 짧은 나무 화살 · 유탄 굵은 덩이 · 화염 붉은 불길
      const w = WEAPONS[b.weapon]
      const sn = w.family === 'sniper'
      const rail = w.id === 'railgun'
      const bolt = w.id === 'crossbow'
      const col = rail ? C.rail : bolt ? C.bolt : w.boom ? C.boom : w.id === 'flamer' ? C.flame : sn ? C.sniper : w.pellets > 1 ? C.shotgun : C.default
      const flown = Math.hypot(x - b.ox * U, z - b.oy * U)
      const from = this.bulletMuzzle(b, dx, dz)
      if (flown <= from.s0 + 0.02) continue // 아직 총열 안
      // 정조준하는 내 탄은 눈앞에서 나간다 — 멀어지는 만큼만 굵게
      const thin = from.rise ? Math.min(1, 0.12 + flown * 0.16) : 1
      const len = bolt ? 0.95 : w.boom ? 0.45 : speed * U * (rail ? 4.6 : sn ? 3.4 : w.pellets > 1 ? 1.3 : 2.1)
      const wid = (rail ? 0.2 : bolt ? 0.07 : sn ? 0.14 : w.boom ? 0.34 : w.id === 'flamer' ? 0.3 : 0.1) * thin
      const at = (s: number, out: THREE.Vector3): THREE.Vector3 => {
        const k = Math.max(0, 1 - (s - from.s0) / MUZZLE_JOIN)
        const y = from.rise ? Math.max(0.5, Math.min(1.7, from.rise[0] + from.rise[1] * s)) - GUN_H : 0
        return out.set(x - dx * (flown - s) + from.x * k, GUN_H + from.y * k + y * (1 - k), z - dz * (flown - s) + from.z * k)
      }
      at(flown, head)
      const lay = (back: number, wide: number, both: boolean, c: THREE.Color): void => {
        at(Math.max(from.s0, flown - back), tail)
        const L = head.distanceTo(tail)
        o.position.addVectors(head, tail).multiplyScalar(0.5)
        const ry = -Math.atan2(head.z - tail.z, head.x - tail.x)
        const rz = Math.atan2(head.y - tail.y, Math.hypot(head.x - tail.x, head.z - tail.z))
        // 바닥과 나란한 판 + 세로 판을 겹쳐 어느 각도에서도 보인다
        o.scale.set(L, wide, wide)
        for (const rx of both ? [-Math.PI / 2, 0] : [-Math.PI / 2]) {
          o.rotation.set(rx, ry, rz)
          o.updateMatrix()
          inst.setMatrixAt(n, o.matrix)
          inst.setColorAt(n++, c)
        }
      }
      // 꼬리: 총구에서 날아온 만큼(저격 9칸 · 산탄 1.2칸 · 나머지 4.5칸까지) 가늘고 옅은 빛줄 — 머리 쪽이 진하다.
      // ☀ 는 보통 섞기라 나중에 적은 것이 위에 온다 — 꼬리를 먼저, 머리를 나중에. 다른 탄의 꼬리가 머리를 덮어도 티가 안 나게 ☀ 꼬리는 그 탄의 색
      const tl = Math.min(flown - from.s0, sn ? 9 : w.pellets > 1 ? 1.2 : 4.5)
      if (tl > len && !bolt) lay(tl, (sn ? 0.055 : 0.04) * thin, false, C.tracer ?? col)
      lay(len, wid, true, col)
    }
    // 사라진 탄의 총구 기록은 가끔 한꺼번에 비운다
    if (this.bulletFrom.size > curr.bullets.length + 200) {
      const live = new Set(curr.bullets.map((b) => b.id))
      for (const id of this.bulletFrom.keys()) if (!live.has(id)) this.bulletFrom.delete(id)
    }
    inst.count = n
    inst.visible = n > 0
    if (n > 0) {
      const m = inst.instanceMatrix
      m.clearUpdateRanges()
      m.addUpdateRange(0, n * 16)
      m.needsUpdate = true
      const c = inst.instanceColor!
      c.clearUpdateRanges()
      c.addUpdateRange(0, n * 3)
      c.needsUpdate = true
    }
  }

  /** 창이 가려져 그리지 않는 동안 (session.tick) */
  age(dt: number): void {
    this.updateEffects(dt)
  }

  private updateEffects(dt: number): void {
    this.skillFx.update(dt)
    // 자동 화질이 후처리를 끈 단계(2 ~)부터는 터짐마다 입자 절반
    this.quarks.quality = this.post.enabled ? 1 : 0.5
    this.quarks.update(dt)
    this.glow.update(dt)
    this.puff.update(dt)
    // 파편: 산 것만 앞으로 모으며(순서 유지 — 넘칠 때 앞의 오래된 것을 버린다) 인스턴스 하나에 적는다
    let live = 0
    const pm = this.partMesh
    const pc = pm.instanceColor!
    const d = this.partDummy
    const k = dt * 60
    for (let i = 0; i < this.particles.length; i++) {
      const q = this.particles[i]
      q.life -= dt
      if (q.life <= 0) continue
      q.x += q.vx * k
      q.y += q.vy * k
      q.z += q.vz * k
      q.vy -= q.gravity * dt
      if (q.y < 0.05) {
        q.y = 0.05
        q.vy = -q.vy * 0.3
        q.vx *= 0.7
        q.vz *= 0.7
      }
      q.rx += q.spin * dt
      q.rz += q.spin * dt
      d.position.set(q.x, q.y, q.z)
      d.rotation.set(q.rx, 0, q.rz)
      // 끝날 때 툭 사라지지 않고 작아지며 사라진다 (마지막 0.25초)
      const ps = q.size * Math.min(1, q.life / Math.min(0.25, q.max * 0.5))
      if (q.len) d.scale.set(ps * 0.6, ps * q.len, ps * 0.6)
      else d.scale.setScalar(ps)
      d.updateMatrix()
      pm.setMatrixAt(live, d.matrix)
      pc.setXYZ(live, q.r, q.g, q.b)
      this.particles[live++] = q
    }
    this.particles.length = live
    pm.count = live
    // 쓴 칸만 올린다 (1,200 칸 통째로 매 프레임 올리던 것 — 끊김 줄이기 2026-10-17)
    if (live > 0) {
      pm.instanceMatrix.clearUpdateRanges()
      pm.instanceMatrix.addUpdateRange(0, live * 16)
      pm.instanceMatrix.needsUpdate = true
      pc.clearUpdateRanges()
      pc.addUpdateRange(0, live * 3)
      pc.needsUpdate = true
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      this.texts[i].life -= dt
      if (this.texts[i].life <= 0) this.texts.splice(i, 1)
    }
    for (let i = this.impacts.length - 1; i >= 0; i--) {
      const im = this.impacts[i]
      im.life -= dt
      if (im.life <= 0) {
        this.endImpact(i)
        continue
      }
      const k = 1 - im.life / im.max
      im.sprite.scale.setScalar(im.size * (0.5 + k * 1.1))
      ;(im.sprite.material as THREE.SpriteMaterial).opacity = 1 - k
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]
      f.life -= dt
      if (f.life <= 0) this.endFlash(i)
    }
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const tr = this.trails[i]
      tr.t += dt
      if (tr.t >= tr.sweep + tr.fade) {
        this.scene.remove(tr.mesh)
        this.trailPool.push(tr.mesh)
        this.trails.splice(i, 1)
        continue
      }
      this.shapeTrail(tr)
    }
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const sl = this.slashes[i]
      if ((sl.delay ?? 0) > 0) {
        sl.delay! -= dt
        sl.mesh.visible = sl.delay! <= 0
        if (sl.delay! > 0) continue
      }
      sl.life -= dt
      if (sl.life <= 0) {
        this.scene.remove(sl.mesh)
        this.slashPool.push(sl.mesh)
        this.slashes.splice(i, 1)
        continue
      }
      const k = 1 - sl.life / sl.max
      // 조각 궤적(바이올린)은 크기를 키우지 않는다 — 실제 범위 그대로
      if (sl.peak === undefined) sl.mesh.scale.setScalar(0.85 + 0.25 * k)
      ;(sl.mesh.material as THREE.MeshBasicMaterial).opacity = (sl.peak ?? (this.bright ? 0.8 : 0.9)) * (1 - k)
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]
      r.life -= dt
      if (r.life <= 0) {
        this.endRing(i)
        continue
      }
      const k = 1 - r.life / r.max
      const rad = r.r0 + (r.r1 - r.r0) * k
      r.mesh.scale.setScalar(rad)
      const u = r.mesh.material.uniforms
      u.uS.value.setScalar(rad)
      u.uT.value = this.t
      u.uA.value = (1 - k) * r.peak
    }
    for (let i = this.pings.length - 1; i >= 0; i--) {
      this.pings[i].life -= dt
      if (this.pings[i].life <= 0) this.pings.splice(i, 1)
    }
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i]
      m.life -= dt
      if (m.life <= 0) {
        this.scene.remove(m.mesh)
        this.marks.splice(i, 1)
        continue
      }
      // 콩콩 뛰듯 크기를 흔들어 눈에 띄게
      const k = 1 + Math.sin(this.t * 6) * 0.12
      m.mesh.scale.setScalar(k)
      ;(m.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, m.life / 1.2) * 0.95
    }
    for (const v of this.vis) if (v.deadT >= 0) v.deadT += dt
    for (let i = 0; i < this.hitShow.length; i++) this.hitShow[i] = Math.max(0, this.hitShow[i] - dt)
    for (const v of this.vis) {
      if (v.hitCd > 0) v.hitCd -= dt
      if (v.swing > 0) v.swing = Math.max(0, v.swing - dt * 4)
    }
    this.shake = Math.max(0, this.shake - dt * 2.2)
    this.kick = Math.max(0, this.kick - dt * 5)
    this.punch = Math.max(0, this.punch - dt * 4.5)
    this.blood?.update(dt)
    this.scopeFlash = Math.max(0, this.scopeFlash - dt * 3.2)
  }

  /**
   * 쿼터뷰 ↔ 3인칭을 바꾸면 카메라를 0.6초 동안 이어 준다 — 바꾸기 직전의 자리 · 방향 · 화각에서 새 자리로 (2026-10-25 사용자: "게임 중에
   * 자연스럽게 3인칭으로 바뀌는 것 · 반대로도"). 전에는 그 자리에서 뚝 바뀌었다. 지역을 옮기는 동안(3인칭 준비)에는 잇지 않는다 — 고른 시점이 바뀔 때만
   */
  private camBlend: { p: THREE.Vector3; q: THREE.Quaternion; fov: number; fovT: number; t: number } | null = null
  private camWant: boolean | null = null
  private camArm = false
  private readonly camP0 = new THREE.Vector3()
  private readonly camQ0 = new THREE.Quaternion()
  private readonly camQ1 = new THREE.Quaternion()
  private updateCamera(curr: GameState, pos: { x: number; z: number }[], dt: number, opts: RenderOptions): void {
    const lp = opts.viewer ?? opts.localPlayer
    const want = this.fpsPlayer >= 0 && this.fpsPlayer === lp && !!curr.players[lp]?.alive && opts.cameraMode === 'follow'
    if (this.camWant !== null && want !== this.camWant) this.camArm = true
    this.camWant = want
    const was = this.fpsCam
    this.camP0.copy(this.camera.position)
    this.camQ0.copy(this.camera.quaternion)
    const f0 = this.camera.fov
    this.placeCamera(curr, pos, dt, opts)
    if (this.fpsCam !== was && this.camArm) {
      this.camArm = false
      this.camBlend = { p: this.camP0.clone(), q: this.camQ0.clone(), fov: f0, fovT: this.camera.fov, t: 0 }
    }
    const b = this.camBlend
    if (!b) return
    b.t += dt
    const k = Math.min(1, b.t / 0.6)
    const e = k * k * (3 - 2 * k)
    this.camera.position.lerpVectors(b.p, this.camera.position, e)
    this.camQ1.copy(this.camera.quaternion)
    this.camera.quaternion.slerpQuaternions(b.q, this.camQ1, e)
    this.camera.fov = b.fov + (b.fovT - b.fov) * e
    this.camera.updateProjectionMatrix()
    if (k >= 1) this.camBlend = null
  }

  private placeCamera(curr: GameState, pos: { x: number; z: number }[], dt: number, opts: RenderOptions): void {
    const lp = opts.viewer ?? opts.localPlayer
    const wantFps = this.fpsPlayer >= 0 && this.fpsPlayer === lp && curr.players[lp]?.alive && opts.cameraMode === 'follow'
    // 덮개 뒤(지역 옮기기 · 시작)에서는 장면 전체를 어차피 올리고 컴파일한다 — 따로 하면 같은 일을 두 번 했다
    if (wantFps && this.fpsPrep === 'none' && (this.covering || !this.ready)) this.fpsPrep = 'done'
    if (wantFps && this.fpsPrep === 'none') {
      this.fpsPrep = 'busy'
      for (const t of this.sceneTextures(detail.lite)) this.gl.initTexture(t)
      const job = this.areaJob
      this.afterPad.push(() => {
        void this.compileAsync(this.scene, this.scene).then(() => {
          if (this.areaJob === job) this.fpsPrep = 'done'
          else this.fpsPrep = 'none'
        })
      })
    }
    if (wantFps && this.fpsPrep === 'done') {
      // 배틀그라운드처럼 (2026-10-24 사용자: "1인칭은 시점이 너무 낮고 시야가 좁다 — 이동 · 전투는 3인칭, 오른쪽 버튼 조준만 1인칭"):
      // 평소는 어깨 너머 3인칭(머리 뒤 · 위 · 오른쪽 어깨), 정조준하는 동안만 눈높이 1인칭
      const p = pos[lp]
      const h = this.rigs[lp]?.height ?? 1.6
      const cp = Math.cos(this.fpsPitch)
      const fx = Math.cos(this.fpsYaw) * cp
      const fy = Math.sin(this.fpsPitch)
      const fz = Math.sin(this.fpsYaw) * cp
      const ads = curr.players[lp].ads
      this.fpsFirst = ads
      if (ads) {
        const eye = h * 0.82
        this.camera.position.set(p.x, eye, p.z)
      } else {
        // 머리 위를 중심으로 시선 반대쪽 3.2 · 오른쪽 어깨 0.6 · 0.45 위 — 캐릭터는 화면 아래 가운데, 앞이 넓게 보인다.
        // 벽에 막히면 그 앞까지 당긴다 — ☀ 생울타리처럼 칸보다 크게 그려지는 벽이 있어 둘레 0.4칸까지 본다
        const rx = -Math.sin(this.fpsYaw)
        const rz = Math.cos(this.fpsYaw)
        const wallAt = (x: number, z: number) => {
          for (const [ox, oz] of [[0, 0], [0.4, 0.4], [-0.4, 0.4], [0.4, -0.4], [-0.4, -0.4]])
            if (this.map.tiles[Math.floor(z + oz) * this.map.w + Math.floor(x + ox)] === TILE_WALL) return true
          return false
        }
        let d = TPP_DIST
        for (let k = 0.6; k <= TPP_DIST; k += 0.15) {
          if (wallAt(p.x - fx * k + rx * TPP_SIDE * (k / TPP_DIST), p.z - fz * k + rz * TPP_SIDE * (k / TPP_DIST))) {
            d = Math.max(0.6, k - 0.3)
            break
          }
        }
        // 위를 볼수록 카메라가 내려온다 — 1.2 아래로는 안 간다(풀 · 바닥 입자가 렌즈 앞에 손바닥만 하게 찍혔다 · 2026-10-25 검토)
        this.camera.position.set(p.x - fx * d + rx * TPP_SIDE * (d / TPP_DIST), Math.max(1.2, h * 1.1 - fy * d + 0.45), p.z - fz * d + rz * TPP_SIDE * (d / TPP_DIST))
        this.tppDist = d
      }
      const c = this.camera.position
      this.camera.lookAt(c.x + fx, c.y + fy, c.z + fz)
      if (this.sky) {
        this.sky.mesh.visible = true
        this.sky.mesh.position.copy(c)
      }
      // 3인칭은 넓게 · 정조준(1인칭)은 좁게 (조준경은 더). 벽에 붙어도 벽이 잘리지 않게 가까운 면을 당긴다
      const fov = ads ? (this.scoped ? 28 : 50) : 74
      if (!this.fpsCam || Math.abs(this.camera.fov - fov) > 0.05) {
        this.camera.fov = this.fpsCam ? this.camera.fov + (fov - this.camera.fov) * Math.min(1, dt * 12) : fov
        this.camera.near = 0.08
        // 안개(34 ~ 70)가 다 덮는 너머는 그리지 않는다 — 지평선까지 보여 쿼터뷰보다 그릴 것이 많다.
        // 🌙 는 시야(15칸) 밖이 거의 까매 안개를 30 ~ 46 으로 당기고 48 너머는 그리지 않는다 (2026-10-25 검토 — 까만 너머의 구역 · 소품 · 횃불까지 그렸다)
        this.camera.far = this.bright ? 72 : 48
        this.camera.updateProjectionMatrix()
      }
      // 지역을 옮기면 안개를 새로 만든다(34 ~ 70) — 3인칭 동안은 프레임마다 맞춘다
      if (!this.bright) {
        const fg = this.scene.fog as THREE.Fog
        fg.near = 22
        fg.far = 46
      }
      this.fpsCam = true
      // 쿼터뷰로 돌아가면 그 자리에서 바로 (따라오는 흐름 없이)
      this.camTarget.set(p.x, 0, p.z)
      this.camInit = false
      // 빛 고르기 · 그림자 상자는 시선 앞으로 (2026-10-25 검토 — 몸 가운데면 그림자 상자 절반 · 빛 몫이 등 뒤에 쓰였다)
      const hl = Math.hypot(fx, fz) || 1
      this.lightRef.set(p.x + (fx / hl) * 7, 0, p.z + (fz / hl) * 7)
      this.placeSun(p.x + (fx / hl) * 11, p.z + (fz / hl) * 11)
      // 3인칭 · 정조준: 등장 장면의 카메라 움직임은 없지만 시간은 흐른다 — 전에는 여기서 끝나지 않아 등장 상태(안개 걷힘 · 보스 빛)가 쿼터뷰로 돌아갈 때까지 남았다
      this.endBossCut(dt)
      return
    }
    if (this.fpsCam) {
      this.fpsCam = false
      if (this.sky) this.sky.mesh.visible = false
      this.camera.near = 0.5
      this.camera.far = 140
      const fg = this.scene.fog as THREE.Fog
      fg.near = 34
      fg.far = 70
      this.resize()
    }
    let tx: number
    let tz: number
    let dist = FOLLOW_DIST
    if (opts.cameraMode === 'both' || lp === -1) {
      // 살아있는 모두가 보이도록
      let minX = Infinity
      let maxX = -Infinity
      let minZ = Infinity
      let maxZ = -Infinity
      let count = 0
      for (let i = 0; i < curr.players.length; i++) {
        const p = curr.players[i]
        if (!p.alive || p.left) continue
        minX = Math.min(minX, pos[i].x)
        maxX = Math.max(maxX, pos[i].x)
        minZ = Math.min(minZ, pos[i].z)
        maxZ = Math.max(maxZ, pos[i].z)
        count++
      }
      if (count === 0) {
        tx = this.camTarget.x
        tz = this.camTarget.z
      } else {
        tx = (minX + maxX) / 2
        tz = (minZ + maxZ) / 2
        const ext = Math.max(maxX - minX, (maxZ - minZ) * 1.5)
        dist = Math.max(11, Math.min(26, 8 + ext * 0.95))
        if (count === 1) dist = 12
        if (curr.players.length === 2 && count === 2 && ext > 20) {
          // 둘이 아주 멀면 P1 추적
          const k = Math.min(1, (ext - 20) / 12)
          tx = tx * (1 - k) + pos[0].x * k
          tz = tz * (1 - k) + pos[0].z * k
          dist = 14
        }
      }
    } else {
      const me = curr.players[lp]
      tx = pos[lp].x
      tz = pos[lp].z
      // 정조준이면 조준 쪽을 더 보여 준다. 단 후원 "화면 흔들림" 중에는 하지 않는다 — 조준점이 화면을 따라 움직이는데
      // 카메라가 그 조준을 또 따라가면 제멋대로 떨렸다 (2026-09-23 사용자: "화면 흔들림은 없도록" — 이제 흔들림은 정해진 출렁임 하나)
      if (me.alive && me.ads && !((me.don?.[DON_SHAKE] ?? 0) > 0)) {
        const r = angleToRad(me.aim)
        // 조준경은 앞을 더 보여 주되, 너무 멀리 밀면 조준선이 화면에서 빨리 움직여 맞히기 어렵다
        const reach = this.scoped ? 5 : 3
        tx += Math.cos(r) * reach
        tz += Math.sin(r) * reach
      }
      dist = FOLLOW_DIST * (this.scoped ? 1.45 : 1)
      // 마우스 휠 줌 (던전만 — 투기장은 모두 같은 시야)
      if (curr.mode === 'dungeon') dist *= ZOOMS[this.zoomStep]
    }
    // 보스 등장 장면: 0.4초 다가가 1초 머물고 0.6초 돌아온다 — 나도 화면에 남게 보스 쪽으로 65%만
    if (this.bossCut) {
      const c = this.bossCut
      c.t += dt
      const w = c.t < 0.4 ? c.t / 0.4 : c.t < 1.4 ? 1 : c.t < 2 ? 1 - (c.t - 1.4) / 0.6 : 0
      const e = w * w * (3 - 2 * w)
      tx += (c.x - tx) * e * 0.65
      tz += (c.z - tz) * e * 0.65
      dist *= 1 + e * 0.12
      this.endBossCut(0)
    }
    // 저격 반동: 조준 반대쪽으로 밀렸다가 돌아온다
    if (this.kick > 0) {
      tx -= Math.cos(this.kickDir) * this.kick
      tz -= Math.sin(this.kickDir) * this.kick
    }
    // 맵 밖이 덜 보이도록 클램프 (요 45° 라 두 축 같은 여유)
    const margin = dist * 0.3
    tx = Math.max(margin - 2, Math.min(this.map.w - margin + 2, tx))
    tz = Math.max(margin - 2, Math.min(this.map.h - margin + 2, tz))
    if (!this.camInit) {
      this.camTarget.set(tx, 0, tz)
      this.camDist = dist
      this.camInit = true
    } else {
      // 조준경일 때는 더 천천히 따라가서 손떨림이 화면을 흔들지 않게 한다
      const s = 1 - Math.pow(this.scoped ? 0.06 : 0.002, Math.max(0, dt))
      this.camTarget.x += (tx - this.camTarget.x) * s
      this.camTarget.z += (tz - this.camTarget.z) * s
      this.camDist += (dist - this.camDist) * s * 0.7
    }
    // 화면 흔들림 세기 (설정 — 끔 · 약하게 · 보통). 후원 "화면 흔들림" 은 아래에서 그대로
    const sk = shakeScale()
    // 장마다 무작위로 튀던 떨림이 멀미를 불렀다 (2026-10-08 사용자: "맵 흔들림이 멀미 날 정도") → 부드러운 떨림(사인 둘) · 폭 0.6 배
    const st = this.t
    let shx = (Math.sin(st * 29.3) + 0.6 * Math.sin(st * 47.9 + 1.7)) * 0.19 * this.shake * sk
    let shz = (Math.cos(st * 26.1 + 0.4) + 0.6 * Math.sin(st * 43.7 + 2.9)) * 0.19 * this.shake * sk
    // 후원 "화면 흔들림" (2026-09-26 — core/donate.ts): 화면이 잘게 떨린다 · 0.3초쯤에 걸쳐 들어오고 빠진다. 마우스 조준점도 화면을 따라 움직인다.
    // 처음(v0.68.1)에는 크게 느리게 출렁이고(1초에 한 번 · 0.6칸) 기울기까지 해 멀미가 났다(2026-09-26 사용자) → 기울기를 빼고,
    // 느린 출렁임 대신 **작고 빠른 떨림**(초당 2~4번 · 폭 0.16칸 — 전의 약 ¼)
    const donSh = opts.localPlayer >= 0 ? (curr.players[opts.localPlayer]?.don?.[DON_SHAKE] ?? 0) : 0
    this.donShake += ((donSh > 0 ? 1 : 0) - this.donShake) * Math.min(1, dt * 3.5)
    if (this.donShake > 0.01) {
      const t = this.t
      const a = DON_SHAKE_AMP * this.donShake
      shx += a * (Math.sin(t * 13.1) + 0.5 * Math.sin(t * 23.7 + 1.3))
      shz += a * (Math.cos(t * 12.3 + 0.7) + 0.5 * Math.sin(t * 21.9 + 2.1))
    }
    const cx = this.camTarget.x + shx
    const cz = this.camTarget.z + shz
    // 카메라 펀치: 잠깐 당겨졌다 돌아온다 (최대 7%)
    const cd = this.camDist * this.debugZoom * (1 - Math.min(1, this.punch) * 0.07 * sk)
    const flat = Math.cos(PITCH) * cd
    this.camera.position.set(cx + Math.sin(YAW) * flat, Math.sin(PITCH) * cd, cz + Math.cos(YAW) * flat)
    this.camera.lookAt(cx, 0.6, cz)
    // 그림자 카메라가 시점을 따라오도록
    this.lightRef.copy(this.camTarget)
    this.placeSun(this.camTarget.x, this.camTarget.z)
  }

  /** 빛을 고르는 기준점 (쿼터뷰 = 카메라가 보는 곳 · 3인칭 = 시선 앞 7칸) */
  private lightRef = new THREE.Vector3()
  private sunR: THREE.Vector3 | null = null
  private sunU = new THREE.Vector3()
  /**
   * 해(그림자 상자 가운데)를 땅 위 (cx, cz) 근처에 — 빛에서 본 좌표를 그림자 지도 한 칸에 맞춰 붙인다.
   * 칸 사이를 미끄러지면 움직일 때마다 그림자 가장자리가 반 칸씩 떨렸다 (2026-10-25 검토)
   */
  private placeSun(cx: number, cz: number): void {
    const sun = this.world.sun
    if (!this.sunR) {
      // 해는 늘 (8, 18, 10) 쪽 — 빛 방향 d 에 수직인 두 축 r(가로) · u
      const d = new THREE.Vector3(8, 18, 10).normalize()
      this.sunR = new THREE.Vector3(0, 1, 0).cross(d).normalize()
      this.sunU.crossVectors(d, this.sunR).normalize()
    }
    const r = this.sunR
    const u = this.sunU
    const cam = sun.shadow.camera as THREE.OrthographicCamera
    const texel = (cam.right - cam.left) / (sun.shadow.mapSize.x || 2048)
    const a = Math.round((cx * r.x + cz * r.z) / texel) * texel
    const b = Math.round((cx * u.x + cz * u.z) / texel) * texel
    // 땅(y 0) 위의 점 P: P·r = a · P·u = b 를 푼다
    const det = r.x * u.z - r.z * u.x
    const x = (a * u.z - b * r.z) / det
    const z = (b * r.x - a * u.x) / det
    sun.position.set(x + 8, 18, z + 10)
    sun.target.position.set(x, 0, z)
  }

  /** 쏜 방향 (쏜 사람 → 맞은 자리, 그림 좌표의 단위 벡터). 쏜 사람을 모르면 (0, 0) */
  private shotDir(state: GameState, by: number, x: number, y: number): { x: number; z: number } {
    const sh = by >= 0 ? state.players[by] : undefined
    if (!sh) return { x: 0, z: 0 }
    const dx = x - sh.x
    const dy = y - sh.y
    const d = Math.hypot(dx, dy)
    return d < 1 ? { x: 0, z: 0 } : { x: dx / d, z: dy / d }
  }

  /** 바닥 핏자국 하나 (묶음은 setMap 에서 만든다). dir = 튄 방향(월드 x · z) — 튄 자국 모양을 그쪽으로 눕힌다 */
  private addBlood(x: number, z: number, size: number, kinds: number[], dir?: { x: number; z: number }): void {
    this.blood?.add(x, z, size, kinds, dir && (dir.x !== 0 || dir.z !== 0) ? Math.atan2(dir.z, dir.x) : undefined)
  }

  /** 관전 시트용: 캐릭터를 특정 위치·회전으로 직접 배치하고 렌더 */
  renderRaw(): void {
    this.gl.render(this.scene, this.camera)
  }

  setSun(x: number, y: number, z: number): void {
    this.world.sun.position.set(x, y, z)
    this.world.sun.target.position.set(this.camera.position.x, 0, this.camera.position.z + 6)
  }

  get threeScene(): THREE.Scene {
    return this.scene
  }
  get threeCamera(): THREE.PerspectiveCamera {
    return this.camera
  }

  /** keepGl: GL 맥락 · 캔버스는 다음 렌더러가 쓴다 (constructor prev) */
  dispose(keepGl = false): void {
    setRigDisposer()
    this.retired?.dispose(true)
    this.dropViewGun()
    this.skillFx.dispose()
    this.quarks.dispose()
    this.ambient.dispose()
    this.sky?.dispose()
    this.coins?.dispose()
    this.post.dispose()
    this.glow.dispose()
    this.puff.dispose()
    void this.lastKiller
    for (const p of this.prebuilt.values()) this.dropPrebuilt(p)
    this.prebuilt.clear()
    this.prebuilding.clear()
    this.prepJobs = []
    this.afterCompiles(() => {
      this.vision.dispose()
      this.world.dispose()
      // 괴물 모형은 다음 렌더러가 들고 있는다 (release)
      if (keepGl) return
      this.monsterView.dispose()
      this.spare?.dispose()
      for (const t of this.texUsed.keys()) t.dispose()
      freeFaces()
      for (const s of this.kit ? [this.scene, this.warmScene, this.kit] : [this.scene, this.warmScene]) freeScene(s)
      this.gl.dispose()
      // 판을 나갈 때마다 렌더러를 새로 만든다 — 맥락을 바로 돌려줘야 브라우저 한도(16 안팎)에 걸리지 않는다
      this.gl.forceContextLoss()
    })
    if (!keepGl) this.canvas.remove()
    this.hud.canvas.remove()
  }
}

function newVis(): DuckVis {
  return { sx: 1, sy: 1, vsx: 0, vsy: 0, walk: 0, flash: 0, flashColor: 0xffffff, deadT: -1, fall: 0, hitCd: 0, swing: 0, reloadSwing: 0, gunKick: 0, fireT: 0, joyT: 0, leanF: 0, leanS: 0, px: NaN, pz: NaN, lift: 0, grow: 0, sx0: NaN, sz0: NaN }
}

export { hex, PLAYER_RADIUS }

/**
 * 범위의 색이 뜻을 가진다 (2026-09-23 사용자: "적의 범위 공격은 빨강, 우리 편 힐 · 좋은 효과는 초록").
 * 빨강 = 적의 범위 공격(장판 · 예고 원 · 폭발) · 초록 = 동료를 고치거나 지켜 주는 범위 · 보라 = 적이 세지는 것(괴물 치유 등).
 * 초록을 다른 뜻에 쓰지 말 것 — 예전 산성 웅덩이가 초록이라 좋은 범위로 착각했다.
 */
/** 후원 "화면 흔들림": 카메라가 떨리는 폭(월드 칸 — 화면 높이의 약 1%). 기울기는 없다 (멀미 — 2026-09-26) */
const DON_SHAKE_AMP = 0.11
/** 시청자 이름 괴물의 닉네임 (하늘빛 — 후원 소환의 초록 · 응원 아군의 연두와 다르게) */
export const VIEWER_TAG = '#8fd8ff'

/** 보스 이름표 높이 (말풍선 · 소환 이름표를 그 위로 올린다) */
const BOSS_PLATE_H = 50
/** 마우스 휠 줌 단계 (카메라 거리 배율) — 시야 반경(15칸)은 그대로라 멀리 봐도 어둠 너머 괴물이 더 보이지는 않는다 */
const ZOOMS = [0.8, 1, 1.2]
const ENEMY_AOE = 0xff4a3a
const ENEMY_AOE_CSS = '#ff4a3a'
const ENEMY_BUFF = 0xc070ff

/** 스킬 색 (고리·입자). skillIcons 의 색과 맞춘다 */
const SKILL_COLOR: Record<string, number> = {
  ironwall: 0xe0a060, barrage: 0xffb04a, roar: 0xff7a40,
  pierce: 0x7fd6d0, grenade: 0xffa040, composure: 0xffd86a,
  broadcast: 0xb99cff, fanfire: 0xb99cff, spotlight: 0xfff0b0,
  firstaid: 0x7ee0a0, flame: 0xff8a3a, surgery: 0xb0ffcc,
  pancharge: 0xffb070, oil: 0xe8d060, kitchen: 0xff5a3a,
  catstep: 0x9cc8ff, railshot: 0x9cc8ff, ninelives: 0xffd86a,
  flash: 0xfff4a0, mirror: 0xc8f0ff, supernova: 0xffe070,
  stunt: 0xe8c070, curtain: 0xd0506a, redcarpet: 0xff4a5a,
  overdrive: 0xff9a3a, shout: 0xffb050, kingrage: 0xffd040,
  advice: 0xffd06a, cluck: 0xffb84a, kenwang: 0xff9a3a, bladewind: 0xa0f0e0,
  snack: 0xffc070, trap: 0xc09060, angelshot: 0xfff0c0,
  catwalk: 0xf0a0d0, flashbulb: 0xffffff, encore: 0xffd0f0,
}

/** 지역 그림 (public/hd/ui/place) */
const placeArt = (map: string): string => `place/${isBright() ? 'b' : 'd'}_${map === 'archive' ? 'ruins' : map}` // 문서고(3막 시련)는 그림이 없어 폐허 그림으로

/** 빛줄기 텍스처: 머리(u=1)는 밝고 꼬리(u=0)로 갈수록 사라진다. 위아래 가장자리도 부드럽게 */
/**
 * 근접 궤적 그림 (2026-11-13 2차): 칼끝이 지나간 바깥 호(v = 1)가 밝고 안쪽으로 스러진다 — 한 색 판이라 3인칭에서 종이 부채처럼 보였다.
 * sym = 양 끝이 스러지는 부채꼴 조각 · 아니면 머리(u = 1)가 밝고 꼬리로 사라지는 궤적 띠. 색은 재질이 곱한다(흰 그림 + 알파)
 */
function makeSlashTexture(sym: boolean): THREE.CanvasTexture {
  const W = 64
  const H = 32
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  const img = g.createImageData(W, H)
  const sm = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
  for (let y = 0; y < H; y++) {
    const v = 1 - y / (H - 1)
    const rim = (0.16 * v + 0.84 * v * v * v) * sm((1 - v) / 0.07)
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1)
      const ends = sym ? sm(u / 0.2) * sm((1 - u) / 0.2) : Math.pow(u, 1.25) * sm((1 - u) / 0.05)
      const i = (y * W + x) * 4
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255
      img.data[i + 3] = Math.round(255 * Math.min(1, rim * 1.15) * ends)
    }
  }
  g.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.minFilter = THREE.LinearFilter
  t.magFilter = THREE.LinearFilter
  t.generateMipmaps = false
  return t
}

/** 고리 조각의 그림 좌표를 (호를 따라 u · 안 → 밖 v)로 — RingGeometry 는 평면 좌표라 궤적 그림을 못 쓴다 */
function arcUv(g: THREE.RingGeometry, seg: number): THREE.RingGeometry {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute
  for (let j = 0; j <= 1; j++) for (let i = 0; i <= seg; i++) uv.setXY(j * (seg + 1) + i, i / seg, j)
  return g
}

function makeStreakTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 16
  const g = c.getContext('2d')!
  const h = g.createLinearGradient(0, 0, 128, 0)
  h.addColorStop(0, 'rgba(255,255,255,0)')
  h.addColorStop(0.5, 'rgba(255,255,255,0.3)')
  h.addColorStop(0.88, 'rgba(255,255,255,1)')
  h.addColorStop(1, 'rgba(255,255,255,0.85)')
  g.fillStyle = h
  g.fillRect(0, 0, 128, 16)
  const v = g.createLinearGradient(0, 0, 0, 16)
  v.addColorStop(0, 'rgba(0,0,0,1)')
  v.addColorStop(0.45, 'rgba(0,0,0,0)')
  v.addColorStop(0.55, 'rgba(0,0,0,0)')
  v.addColorStop(1, 'rgba(0,0,0,1)')
  g.globalCompositeOperation = 'destination-out'
  g.fillStyle = v
  g.fillRect(0, 0, 128, 16)
  const t = new THREE.CanvasTexture(c)
  t.minFilter = THREE.LinearFilter
  t.magFilter = THREE.LinearFilter
  return t
}

