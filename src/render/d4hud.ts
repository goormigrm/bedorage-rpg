// 디아블로 4 풍 HUD (2026-09-18 사용자 요청: "UI 도 디아블로4 와 비슷하게, 대신 RPG 와 슈팅이 섞인 장르").
//
//  - 아래 가운데: 왼쪽 **체력 오브**(붉은 물) · 가운데 **스킬 바**(Q·E·R·구르기·무기) · 오른쪽 **탄약 오브**(놋쇠빛 물)
//    디아블로의 오른쪽 오브는 직업 자원이다. 슈터에서 그 자리는 탄창이 맞다 — 재장전하면 오브가 차오른다.
//    기력(구르기·달리기)은 스킬 바 위 가는 막대, 경험치는 스킬 바 아래 가는 막대(레벨은 M3).
//  - 오른쪽 위: 미니맵(렌더러) 아래 **목표 추적**(던전: 층·남은 괴물 · 투기장: 점수판)
//  - 왼쪽 위: **파티**(초상 · 체력 · 상태)
//  - 체력이 낮으면 화면 가장자리가 붉게 맥박친다.
// 모양은 어두운 쇠 바탕 + 바랜 금테 + 명조체 제목. 수치는 읽기 쉬운 고딕.

import { bt, isBright } from '../game/skin'
import { CHARACTERS, CharacterDef, ROLE_INFO } from '../core/characters'
import { focusCost, nodeCd, variantKind, nodeSkill, slotNode } from '../core/skills'
import { FX_CRIT, FX_FREEAMMO, FX_GUARD, FX_PARTYDR, FX_SNIPE, FX_SWIFT, FX_WHIRL, SKILLS, SkillId } from '../core/skills'
import { keyLabel, skillKeyLabel } from '../game/keymap'
import { CURSE_WAVES, DEATH_RULE_LABEL, GameState, OBJ_CURSED, PlayerState, isTeamMatch, teamKills } from '../core/state'
import { EA_UNIQUE, MONSTER_LIST, TIER_LABEL, isBossLike, tierOf } from '../core/monsters'
import { AREAS, QUESTS, RIFT_TICKS, areaDef, isTown } from '../core/world'
import { WEAPONS } from '../core/weapons'
import { LEVEL_CAP, MASTERY_XP, masteryFree, myGoldText, xpNeed, ST_CDR } from '../core/items'
import { DON_SEAL } from '../core/donate'
import { drawPortrait } from './character'
import { drawDashIcon, drawSkillIcon } from './skillIcons'
import type { RenderOptions } from './hud'
import { koLines } from '../ui/koBreak'
import { drawFlashBar, drawGhostBar, hpGhost } from './hpGhost'

const SERIF = '"Nanum Myeongjo", "Batang", serif'
const SANS = '"IBM Plex Sans KR", "Malgun Gothic", sans-serif'
const GOLD = '#c9a24a'
const GOLD_HI = '#f1d58a'

/**
 * HUD 뼈대 색 (2026-10-08 퀄리티 4단계): 공포스러움 = 쇠 · 금 / 철면수심전용 = "캔디 나이트" — 짙은 자주 바탕 · 분홍 테 · 민트 점.
 * 글자는 둘 다 밝은 색이라 바탕은 어둡게 둔다(대비 그대로). 패널 · 오브 고리 · 스킬 칸 틀만 바꾼다.
 */
const IRON = { top: 'rgba(28,24,21,0.94)', bottom: 'rgba(10,9,8,0.94)', edge: 'rgba(201,162,74,0.55)', inner: 'rgba(201,162,74,0.18)', gem: GOLD,
  ring: ['#1a1614', '#4a3f33', '#0c0a09'], ringEdge: 'rgba(201,162,74,0.8)', ringInner: 'rgba(241,213,138,0.35)', glass: '#070606',
  slot: ['#191512', '#0d0b09', '#141110'], slotEdge: 'rgba(201,162,74,0.8)', slotIdle: 'rgba(120,100,70,0.5)' }
const CANDY = { top: 'rgba(58,34,72,0.95)', bottom: 'rgba(30,18,40,0.95)', edge: 'rgba(255,158,196,0.75)', inner: 'rgba(127,220,192,0.28)', gem: '#7fdcc0',
  ring: ['#2a1834', '#7a4a8a', '#1a0e22'], ringEdge: 'rgba(255,158,196,0.9)', ringInner: 'rgba(127,220,192,0.45)', glass: '#120a18',
  slot: ['#3a2448', '#22142c', '#2c1a38'], slotEdge: 'rgba(255,158,196,0.85)', slotIdle: 'rgba(170,120,180,0.5)' }
const hudSkin = () => (isBright() ? CANDY : IRON)

/** 미니맵 한 변 (renderer3d 와 같아야 한다 — 추적 패널이 그 아래에 붙는다) */
export const MINIMAP_SIZE = 190
/** 추적 칸의 퀘스트 목록: 머리 줄 + 마지막 줄 아래 여백 (전에는 22 — 마지막 줄 글자가 칸 테두리에 닿았다) */
const QL_PAD = 28
/** 추적 칸 퀘스트 한 줄 높이 (글씨를 키운 만큼 — 2026-10-23) */
const QL_ROW = 20

export interface HudCtx {
  ctx: CanvasRenderingContext2D
  W: number
  H: number
  t: number
}

function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.min(r, w / 2, h / 2)
  c.beginPath()
  c.moveTo(x + k, y)
  c.lineTo(x + w - k, y)
  c.quadraticCurveTo(x + w, y, x + w, y + k)
  c.lineTo(x + w, y + h - k)
  c.quadraticCurveTo(x + w, y + h, x + w - k, y + h)
  c.lineTo(x + k, y + h)
  c.quadraticCurveTo(x, y + h, x, y + h - k)
  c.lineTo(x, y + k)
  c.quadraticCurveTo(x, y, x + k, y)
  c.closePath()
}

/**
 * 가는 막대 (기력 · 경험치). 홈을 파고 그 안에 그라데이션 물을 채운 느낌 —
 * 납작한 단색 사각형은 싸구려로 보인다 (2026-09-20 "퀄리티가 낮아 보인다").
 */
function thinBar(c: CanvasRenderingContext2D, x: number, y: number, w: number, hgt: number, k: number, col: [string, string]): void {
  c.save()
  // 홈
  c.fillStyle = 'rgba(0,0,0,0.55)'
  rr(c, x, y, w, hgt, hgt / 2)
  c.fill()
  c.strokeStyle = 'rgba(0,0,0,0.6)'
  c.lineWidth = 1
  rr(c, x + 0.5, y + 0.5, w - 1, hgt - 1, hgt / 2)
  c.stroke()
  const fw = Math.max(0, Math.min(1, k)) * (w - 2)
  if (fw > 1) {
    const g = c.createLinearGradient(0, y, 0, y + hgt)
    g.addColorStop(0, col[0])
    g.addColorStop(1, col[1])
    c.fillStyle = g
    rr(c, x + 1, y + 1, fw, hgt - 2, (hgt - 2) / 2)
    c.fill()
    // 윗면 광택
    c.fillStyle = 'rgba(255,255,255,0.22)'
    rr(c, x + 1, y + 1, fw, Math.max(1, (hgt - 2) / 2.6), 1)
    c.fill()
  }
  c.restore()
}

/** 쇠 패널: 어두운 바탕 + 금테 두 줄 + 모서리 마름모 장식 */
/**
 * 바닥 아이템 이름표 바탕 (2026-10-17 사용자: "바닥에 떨어진 아이템 이름 칸이 퀄리티가 유독 낮아 보인다 — 글씨 배경이 검은색에 흐릿하고
 * 작아 따로 있는 느낌"): 예전에는 거의 불투명한 검은 네모에 얇은 테두리였다. 이제 HUD 칸과 같은 결(🌙 쇠빛 · ☀ 캔디 나이트 그라데이션 ·
 * 둥근 모서리)에 등급 색 테두리 — 뒤가 살짝 비친다. hover = 펼치기(Alt) 중 마우스를 올린 이름
 */
export function dropLabelPanel(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, edge: string, hover: boolean): void {
  const P = hudSkin()
  c.save()
  const g = c.createLinearGradient(0, y, 0, y + h)
  g.addColorStop(0, P.top)
  g.addColorStop(1, P.bottom)
  c.globalAlpha = hover ? 1 : 0.74
  c.fillStyle = g
  rr(c, x, y, w, h, 5)
  c.fill()
  c.globalAlpha = hover ? 1 : 0.85
  c.strokeStyle = hover ? '#ffffff' : edge
  c.lineWidth = hover ? 2 : 1.5
  rr(c, x + 0.75, y + 0.75, w - 1.5, h - 1.5, 5)
  c.stroke()
  c.restore()
}

export function ironPanel(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ornate = true): void {
  c.save()
  const P = hudSkin()
  const g = c.createLinearGradient(0, y, 0, y + h)
  g.addColorStop(0, P.top)
  g.addColorStop(1, P.bottom)
  c.fillStyle = g
  rr(c, x, y, w, h, 4)
  c.fill()
  c.strokeStyle = P.edge
  c.lineWidth = 1.5
  rr(c, x + 0.75, y + 0.75, w - 1.5, h - 1.5, 4)
  c.stroke()
  c.strokeStyle = P.inner
  c.lineWidth = 1
  rr(c, x + 4, y + 4, w - 8, h - 8, 2)
  c.stroke()
  if (ornate) {
    c.fillStyle = P.gem
    for (const [px, py] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {
      c.beginPath()
      c.moveTo(px, py - 5)
      c.lineTo(px + 5, py)
      c.lineTo(px, py + 5)
      c.lineTo(px - 5, py)
      c.closePath()
      c.fill()
    }
  }
  c.restore()
}

/**
 * 오브: 둥근 유리 안에 물이 차 있다. k = 0..1 채움. 수면은 천천히 출렁이고, 위쪽엔 유리 반사.
 * 둘레는 쇠 고리 + 금테.
 */
function orb(h: HudCtx, cx: number, cy: number, r: number, k: number, liquid: [string, string], label: string, sub: string, pulse = 0, ghost = k, flash = 0): void {
  const c = h.ctx
  c.save()
  // 바깥 쇠 고리
  const P = hudSkin()
  const ring = c.createRadialGradient(cx, cy, r * 0.9, cx, cy, r * 1.22)
  ring.addColorStop(0, P.ring[0])
  ring.addColorStop(0.55, P.ring[1])
  ring.addColorStop(1, P.ring[2])
  c.fillStyle = ring
  c.beginPath()
  c.arc(cx, cy, r * 1.2, 0, Math.PI * 2)
  c.fill()
  c.strokeStyle = P.ringEdge
  c.lineWidth = 2
  c.beginPath()
  c.arc(cx, cy, r * 1.2, 0, Math.PI * 2)
  c.stroke()
  // 고리 안쪽에 얇은 금선 하나 더 (두 겹이라야 쇠테처럼 보인다)
  c.strokeStyle = P.ringInner
  c.lineWidth = 1
  c.beginPath()
  c.arc(cx, cy, r * 1.07, 0, Math.PI * 2)
  c.stroke()
  // 안쪽 어두운 유리
  c.fillStyle = P.glass
  c.beginPath()
  c.arc(cx, cy, r, 0, Math.PI * 2)
  c.fill()
  // 물
  c.beginPath()
  c.arc(cx, cy, r - 1, 0, Math.PI * 2)
  c.clip()
  const top = cy + r - 2 * r * Math.max(0, Math.min(1, k))
  // 깎인 몫 잔상 (2026-10-24 — 체력 띠와 같은 hpGhost): 물 위에 옅은 물이 잠깐 남았다 내려간다.
  // 흰색이면 연달아 맞을 때 구슬이 가득 찬 것처럼 보여 옅은 분홍 반투명으로
  if (ghost > k + 1e-3) {
    const gt = cy + r - 2 * r * Math.min(1, ghost)
    c.fillStyle = 'rgba(255,170,150,0.45)'
    c.fillRect(cx - r, gt, r * 2, top - gt + 4)
  }
  const lg = c.createLinearGradient(0, cy - r, 0, cy + r)
  lg.addColorStop(0, liquid[0])
  lg.addColorStop(1, liquid[1])
  c.fillStyle = lg
  c.beginPath()
  c.moveTo(cx - r, cy + r)
  for (let x = -r; x <= r; x += 4) {
    const y = top + Math.sin(h.t * 2.4 + x * 0.09) * 2.2 + Math.sin(h.t * 1.3 + x * 0.05) * 1.4
    c.lineTo(cx + x, y)
  }
  c.lineTo(cx + r, cy + r)
  c.closePath()
  c.fill()
  // 수면 밝은 선
  c.strokeStyle = 'rgba(255,255,255,0.25)'
  c.lineWidth = 1.5
  c.beginPath()
  for (let x = -r; x <= r; x += 4) {
    const y = top + Math.sin(h.t * 2.4 + x * 0.09) * 2.2 + Math.sin(h.t * 1.3 + x * 0.05) * 1.4
    if (x === -r) c.moveTo(cx + x, y)
    else c.lineTo(cx + x, y)
  }
  c.stroke()
  if (pulse > 0) {
    c.fillStyle = `rgba(255,60,40,${(0.18 * pulse).toFixed(3)})`
    c.fillRect(cx - r, cy - r, r * 2, r * 2)
  }
  if (flash > 0) {
    c.fillStyle = `rgba(255,255,255,${(0.4 * flash).toFixed(3)})`
    c.fillRect(cx - r, cy - r, r * 2, r * 2)
  }
  c.restore()
  // 유리 반사
  c.save()
  const gl = c.createRadialGradient(cx - r * 0.35, cy - r * 0.45, 1, cx - r * 0.35, cy - r * 0.45, r * 0.7)
  gl.addColorStop(0, 'rgba(255,255,255,0.28)')
  gl.addColorStop(1, 'rgba(255,255,255,0)')
  c.fillStyle = gl
  c.beginPath()
  c.arc(cx, cy, r, 0, Math.PI * 2)
  c.fill()
  // 안쪽 그림자 (유리 두께)
  const sh = c.createRadialGradient(cx, cy, r * 0.72, cx, cy, r)
  sh.addColorStop(0, 'rgba(0,0,0,0)')
  sh.addColorStop(1, 'rgba(0,0,0,0.55)')
  c.fillStyle = sh
  c.beginPath()
  c.arc(cx, cy, r, 0, Math.PI * 2)
  c.fill()
  // 글자: 수치는 가운데, **딸린 말(/ 최대 · 집중)은 고리 밖 아래**로 — 물 위에 겹쳐 쓰면 읽기 어렵다 (2026-09-20)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = `800 ${Math.round(r * 0.46)}px ${SANS}`
  c.lineWidth = 5
  c.strokeStyle = 'rgba(0,0,0,0.8)'
  c.strokeText(label, cx, cy - 1)
  c.fillStyle = '#f7f1e6'
  c.fillText(label, cx, cy - 1)
  if (sub) {
    c.font = `700 ${Math.round(r * 0.21)}px ${SANS}`
    const w = c.measureText(sub).width + 12
    const by2 = cy + r * 1.2 - 8
    c.fillStyle = 'rgba(10,9,8,0.9)'
    rr(c, cx - w / 2, by2, w, 15, 4)
    c.fill()
    c.strokeStyle = 'rgba(201,162,74,0.4)'
    c.lineWidth = 1
    rr(c, cx - w / 2 + 0.5, by2 + 0.5, w - 1, 14, 4)
    c.stroke()
    c.fillStyle = '#d8c79a'
    c.fillText(sub, cx, by2 + 8)
  }
  c.restore()
}

/** 스킬 칸 하나. cdK = 남은 대기 비율(0 이면 준비), secs = 남은 초 */
function slot(h: HudCtx, x: number, y: number, s: number, key: string, cdK: number, secs: number, draw: (dim: boolean) => void, gold = false, active = 0): void {
  const c = h.ctx
  c.save()
  // 칸 바탕: 위가 조금 밝은 돌 — 평평한 검정보다 깊이가 산다
  const P = hudSkin()
  const bg = c.createLinearGradient(0, y, 0, y + s)
  bg.addColorStop(0, P.slot[0])
  bg.addColorStop(0.5, P.slot[1])
  bg.addColorStop(1, P.slot[2])
  c.fillStyle = bg
  rr(c, x, y, s, s, 5)
  c.fill()
  const ready = cdK <= 0
  // 준비된 궁극기는 금빛으로 숨쉰다
  c.strokeStyle = gold ? (ready ? `rgba(241,213,138,${(0.75 + 0.25 * Math.sin(h.t * 4)).toFixed(3)})` : 'rgba(201,162,74,0.5)') : ready ? P.slotEdge : P.slotIdle
  c.lineWidth = gold ? 2.5 : 1.5
  rr(c, x + 0.5, y + 0.5, s - 1, s - 1, 5)
  c.stroke()
  if (gold && ready) {
    c.shadowColor = GOLD_HI
    c.shadowBlur = 14
    rr(c, x + 0.5, y + 0.5, s - 1, s - 1, 5)
    c.stroke()
    c.shadowBlur = 0
  }
  c.restore()
  draw(!ready)
  // 대기: 시계 방향으로 걷히는 어둠 + 남은 초
  if (!ready) {
    c.save()
    rr(c, x + 1, y + 1, s - 2, s - 2, 4)
    c.clip()
    c.fillStyle = 'rgba(0,0,0,0.72)'
    c.beginPath()
    c.moveTo(x + s / 2, y + s / 2)
    c.arc(x + s / 2, y + s / 2, s, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * cdK)
    c.closePath()
    c.fill()
    c.restore()
    c.save()
    c.font = `800 ${Math.round(s * 0.36)}px ${SANS}`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    const txt = secs >= 10 ? `${Math.ceil(secs)}` : secs.toFixed(1)
    // 숫자가 그림에 묻히지 않게: 어두운 알약 위에 흰 글씨
    const tw = c.measureText(txt).width + 12
    c.fillStyle = 'rgba(6,5,4,0.72)'
    rr(c, x + s / 2 - tw / 2, y + s / 2 - 11, tw, 22, 11)
    c.fill()
    c.lineWidth = 3
    c.strokeStyle = 'rgba(0,0,0,0.85)'
    c.strokeText(txt, x + s / 2, y + s / 2)
    c.fillStyle = '#f4ece0'
    c.fillText(txt, x + s / 2, y + s / 2)
    c.restore()
  }
  // 버프 지속 중: 아래쪽 금색 막대
  if (active > 0) {
    c.fillStyle = GOLD_HI
    c.fillRect(x + 4, y + s - 5, (s - 8) * Math.min(1, active), 2.5)
  }
  // 키 표시: **칸 밖 아래**에 명패로 (2026-09-20 사용자 "글씨가 아이콘과 겹친다" — 전에는 칸 안쪽이라 그림을 가렸다)
  c.save()
  c.font = `700 10.5px ${SANS}`
  const kw = Math.min(s + 10, Math.max(18, c.measureText(key).width + 12))
  const kx = x + s / 2 - kw / 2
  const ky = y + s + 3
  const kg = c.createLinearGradient(0, ky, 0, ky + 14)
  kg.addColorStop(0, 'rgba(38,31,22,0.96)')
  kg.addColorStop(1, 'rgba(14,12,9,0.96)')
  c.fillStyle = kg
  rr(c, kx, ky, kw, 14, 3)
  c.fill()
  c.strokeStyle = ready ? 'rgba(201,162,74,0.55)' : 'rgba(120,100,70,0.35)'
  c.lineWidth = 1
  rr(c, kx + 0.5, ky + 0.5, kw - 1, 13, 3)
  c.stroke()
  c.fillStyle = ready ? GOLD_HI : '#8d8170'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(key, x + s / 2, ky + 7.5)
  c.restore()
}

/** 봉인된 스킬 칸: 붉게 덮고 가운데에 "봉인" · 쇠사슬 두 줄 (2026-09-26 — 봉인 중에 스킬이 안 나가는 까닭을 칸에서 보이게) */
function sealMark(c: CanvasRenderingContext2D, x: number, y: number, s: number, t: number): void {
  c.save()
  c.fillStyle = `rgba(120,14,10,${0.55 + 0.1 * Math.sin(t * 5)})`
  rr(c, x + 2, y + 2, s - 4, s - 4, 3)
  c.fill()
  // 쇠사슬(대각선 두 줄)
  c.strokeStyle = 'rgba(255,170,150,0.55)'
  c.lineWidth = 2
  c.beginPath()
  c.moveTo(x + 6, y + 6)
  c.lineTo(x + s - 6, y + s - 6)
  c.moveTo(x + s - 6, y + 6)
  c.lineTo(x + 6, y + s - 6)
  c.stroke()
  c.font = `900 13px ${SANS}`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineWidth = 3
  c.strokeStyle = 'rgba(0,0,0,0.85)'
  c.strokeText('봉인', x + s / 2, y + s / 2)
  c.fillStyle = '#ffb4a8'
  c.fillText('봉인', x + s / 2, y + s / 2)
  c.restore()
}

export class D4Hud {
  /** 오른쪽 위 추적 칸(퀘스트)의 아래 끝 (논리 좌표 — 세션이 시점 · 모드 스위치를 그 아래에 둔다) */
  trackerBottom = 0
  private portraits = new Map<string, HTMLCanvasElement>()
  /** 마우스를 올린 스킬 칸 (툴팁) 과 올려 둔 시간 */
  private hoverSlot = -1
  private hoverT = 0
  /** 스킬 칸에 커서가 올라가 있나 — 그동안 아래 바는 굽지 않고 프레임마다 그린다 (hud.ts baked) */
  get hovering(): boolean {
    return this.hoverSlot >= 0
  }

  /** 파티 초상 (한 번 그려 둔다 — drawPortrait 는 무겁다) */
  private portrait(def: CharacterDef): HTMLCanvasElement {
    let cv = this.portraits.get(def.id)
    if (!cv) {
      cv = document.createElement('canvas')
      cv.width = 64
      cv.height = 64
      cv.style.width = '64px'
      cv.style.height = '64px'
      try {
        drawPortrait(cv, def)
      } catch {
        /* 그림이 실패해도 판은 돈다 */
      }
      this.portraits.set(def.id, cv)
    }
    return cv
  }

  /** 아래 가운데 묶음: 체력 오브 · 스킬 바 · 탄약 오브 · 기력 · 경험치 */
  drawBottom(h: HudCtx, me: PlayerState, cursor?: { x: number; y: number }, dt = 0.016): void {
    const c = h.ctx
    const cx = h.W / 2
    const R = 54
    const baseY = h.H - 70
    const w = WEAPONS[me.weapon]
    // ---- 스킬 바
    const S = 52
    const GAP = 10
    const n = 7
    const barW = n * S + (n - 1) * GAP + 40
    const bx = cx - barW / 2
    const by = baseY - S / 2 - 16
    // 위: 기력 바 · 무기 이름 / 아래: 키 명패 · 경험치 줄 · 레벨 · 골드 · 가방 (2026-10-24 — 글자가 아래 테두리에 걸쳐 10px 늘렸다)
    ironPanel(c, bx, by - 30, barW, S + 86)
    // 물약(3)은 없앴다 — 회복은 체력 구슬 하나로 (2026-09-19)
    // 기력 (위 가는 막대): 형광 하늘색이 화면에서 튀어 **놋쇠빛**으로 (2026-09-20)
    const stK = Math.max(0, Math.min(1, me.stamina / me.staminaMax))
    thinBar(c, bx + 20, by - 22, barW - 40, 5, stK, stK > 0.34 ? ['#e8c46a', '#8a6a28'] : ['#ff9a5a', '#7a3a18'])
    // 칸들: Q · E · R · 구르기 · 무기(좌클릭)
    const x0 = bx + 20
    const slotX = (i: number) => x0 + i * (S + GAP)
    const rects: { x: number; y: number; id?: SkillId; i: number; cd: number }[] = []
    // 칸 순서: Q · E · 1 · 2 · R (스킬 칸 번호 0 · 1 · 3 · 4 · 2) — 궁극기는 오른쪽 끝
    const order = [0, 1, 3, 4, 2]
    // 후원 "스킬 봉인" 남은 틱 (궁극기 · 구르기는 된다 — 스킬 칸만 막는다)
    const seal = me.don?.[DON_SEAL] ?? 0
    order.forEach((k, pos) => {
      const node = slotNode(me, k)
      if (node < 0) {
        // 빈 칸: 점선 네모 + 옅은 '+' (전에는 'K' 글자만 덩그러니 놓여 뜻이 통하지 않았다 — 2026-09-20)
        slot(h, slotX(pos), by, S, skillKeyLabel(k), 0, 0, () => {
          const mx = slotX(pos) + S / 2
          const my = by + S / 2
          c.save()
          c.strokeStyle = 'rgba(201,162,74,0.22)'
          c.setLineDash([3, 3])
          c.lineWidth = 1
          rr(c, slotX(pos) + 9, by + 9, S - 18, S - 18, 3)
          c.stroke()
          c.setLineDash([])
          c.strokeStyle = 'rgba(201,162,74,0.3)'
          c.lineWidth = 1.5
          c.beginPath()
          c.moveTo(mx - 5, my)
          c.lineTo(mx + 5, my)
          c.moveTo(mx, my - 5)
          c.lineTo(mx, my + 5)
          c.stroke()
          c.restore()
        })
        return
      }
      const id = nodeSkill(me, node)
      const def = SKILLS[id]
      const cdTotal = def.cd * nodeCd(me.build, node, variantKind(id))
      const cdK = (me.cd[k] ?? 0) / cdTotal
      const cost = focusCost(def, me.build, node)
      const poor = !def.ult && me.focus < cost
      const active = this.activeFor(id, me)
      slot(h, slotX(pos), by, S, skillKeyLabel(k), poor && cdK <= 0 ? 1 : cdK, (me.cd[k] ?? 0) / 60, (dim) => drawSkillIcon(c, id, slotX(pos) + S / 2, by + S / 2, S * 0.62, dim || poor), def.ult === true, active)
      if (seal > 0 && !def.ult) sealMark(c, slotX(pos), by, S, h.t)
      rects.push({ x: slotX(pos), y: by, id, i: k, cd: (cdTotal * (1 - (me.st[ST_CDR] ?? 0) / 100)) / 60 })
    })
    // 봉인 중: 바 위에 붉은 띠 "스킬 봉인 12초 · 궁극기 · 구르기는 됩니다" (2026-09-26 사용자: "눌렀는데 안 나가니까 버그 같아 보인다")
    if (seal > 0) {
      const text = `⛓ 스킬 봉인 ${Math.ceil(seal / 60)}초 · 궁극기 · 구르기는 됩니다`
      c.save()
      c.font = `800 12.5px ${SANS}`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      const tw = c.measureText(text).width + 24
      const ty = by - 46
      const pulse = 0.75 + 0.25 * Math.sin(h.t * 5)
      c.fillStyle = `rgba(90,12,10,${0.82 * pulse + 0.1})`
      rr(c, cx - tw / 2, ty - 11, tw, 22, 4)
      c.fill()
      c.strokeStyle = '#d8554a'
      c.lineWidth = 1.2
      rr(c, cx - tw / 2, ty - 11, tw, 22, 4)
      c.stroke()
      c.fillStyle = '#ffd0c8'
      c.fillText(text, cx, ty + 0.5)
      c.restore()
    }
    // 구르기: 던전은 충전 2 (작은 점), 투기장은 기력
    const dashCd = me.dashCooldown / Math.max(1, CHARACTERS[me.char].dashCooldown * 1.6)
    const dungeon = me.dashCharges !== undefined && this.dungeon
    slot(h, slotX(5), by, S, keyLabel('dash'), dungeon ? (me.dashCharges > 0 ? 0 : dashCd) : me.stamina < 34 ? 1 : dashCd, me.dashCooldown / 60, (dim) => drawDashIcon(c, slotX(5) + S / 2, by + S / 2, S * 0.62, dim))
    if (dungeon) {
      for (let q = 0; q < 2; q++) {
        c.fillStyle = q < me.dashCharges ? '#7fd0f0' : 'rgba(255,255,255,0.15)'
        c.beginPath()
        c.arc(slotX(5) + S / 2 - 6 + q * 12, by + S - 6, 3, 0, Math.PI * 2)
        c.fill()
      }
    }
    // 무기 (재장전이 없다 — 2026-09-19): 그림과 이름만
    // 무기 이름은 칸 안에 겹쳐 쓰지 않고 **칸 위**에 적는다 (2026-09-20 — 전에는 그림 위에 글자가 얹혔다)
    slot(h, slotX(6), by, S, '좌클릭', 0, 0, (dim) => {
      c.save()
      c.globalAlpha = dim ? 0.4 : 1
      drawWeaponGlyph(c, slotX(6) + S / 2, by + S / 2, me.weapon)
      c.restore()
    })
    c.save()
    c.font = `700 9.5px ${SANS}`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    const nw = c.measureText(w.name).width + 10
    c.fillStyle = 'rgba(10,9,8,0.9)'
    rr(c, slotX(6) + S / 2 - nw / 2, by - 13, nw, 13, 3)
    c.fill()
    c.fillStyle = '#d8c79a'
    c.fillText(w.name, slotX(6) + S / 2, by - 6)
    c.restore()
    // 경험치 — 키 명패 아래. 4 → 8px · 밝은 금빛 · 테두리 (2026-10-24 사용자: "경험치 바도 눈에 잘 띄게 두껍게")
    const xpY = by + S + 21
    // 만렙 뒤에는 숙련 막대 (보랏빛 — 2026-10-08 퀄리티 2차 7단계 D3)
    const capped = me.level >= LEVEL_CAP
    const xpK = capped ? Math.min(1, me.mxp / MASTERY_XP) : Math.min(1, me.xp / xpNeed(me.level))
    thinBar(c, bx + 20, xpY, barW - 40, 8, xpK, capped ? ['#ecc4ff', '#7a3ab0'] : ['#ffe89a', '#c8902a'])
    c.save()
    c.strokeStyle = capped ? 'rgba(216,168,255,0.55)' : 'rgba(241,213,138,0.55)'
    c.lineWidth = 1
    rr(c, bx + 19.5, xpY - 0.5, barW - 39, 9, 4.5)
    c.stroke()
    c.restore()
    // 레벨 · 골드 · 가방: 방송 화면에서도 읽히게 굵은 고딕 · 밝은 색 · 검은 테두리 (2026-10-23 사용자: "글씨가 너무 작아 눈에 안 들어온다" — 칸은 그대로)
    c.save()
    c.textBaseline = 'middle'
    c.lineJoin = 'round'
    c.lineWidth = 3
    c.strokeStyle = 'rgba(0,0,0,0.85)'
    const mFree = capped ? masteryFree(me.mlv, me.mst) : 0
    const lvT = capped ? `Lv ${me.level} · 숙련 ${me.mlv}${mFree > 0 ? ` (+${mFree})` : ''}` : `Lv ${me.level}`
    // 글자는 경험치 띠 아래 판 안에 · 두 쪽이 겹치거나 칸을 넘으면 오른쪽(골드 · 가방)부터 줄이고, 그래도 넘치면 줄여 쓴다 (2026-10-24 사용자: "칸을 넘어가지 않게")
    const ty = xpY + 22
    const room = barW - 40
    c.font = `900 15px ${SANS}`
    const lvW = c.measureText(lvT).width
    c.textAlign = 'left'
    c.strokeText(lvT, bx + 20, ty)
    c.fillStyle = '#ffe28a'
    c.fillText(lvT, bx + 20, ty)
    c.textAlign = 'right'
    const bag0 = `${myGoldText(me.gold)}  ·  가방 ${me.bag.length}/${me.bagMax} (${keyLabel('bag')})`
    let fs = 14
    c.font = `800 ${fs}px ${SANS}`
    while (fs > 11 && lvW + 16 + c.measureText(bag0).width > room) c.font = `800 ${--fs}px ${SANS}`
    const bagT = fitText(c, bag0, room - lvW - 16)
    c.strokeText(bagT, bx + barW - 20, ty)
    c.fillStyle = me.bag.length >= me.bagMax ? '#ff8a7a' : '#f3e8d0'
    c.fillText(bagT, bx + barW - 20, ty)
    c.restore()

    // ---- 체력 오브 (왼쪽)
    const hpK = me.maxHp > 0 ? me.hp / me.maxHp : 0
    const lowPulse = me.alive && !me.downed && hpK < 0.3 ? 0.5 + 0.5 * Math.sin(h.t * 6) : 0
    const hpLabel = me.downed ? '쓰러짐' : !me.alive ? (me.out ? '탈락' : '사망') : `${Math.ceil(me.hp)}`
    const hg = hpGhost(`orb${me.id}`, me.alive ? hpK : 0)
    orb(h, bx - R - 26, baseY - 6, R, me.alive ? hpK : 0, me.downed ? ['#5a5050', '#2a2424'] : ['#d8382a', '#5a0a0a'], hpLabel, me.alive && !me.downed ? `/ ${me.maxHp}` : '', lowPulse, hg.ghost, hg.flash)
    // ---- 집중 오브 (오른쪽, D4): 총이 맞으면 차고 스킬이 쓴다 (던전). 투기장은 예전처럼 탄약
    if (this.dungeon) {
      orb(h, bx + barW + R + 26, baseY - 6, R, me.focus / 100, ['#4a8aff', '#0a1a5a'], `${Math.floor(me.focus)}`, '집중', 0)
    } else {
    // 투기장: 탄약이 없어졌으니 오른쪽 오브는 기력(구르기·달리기)
    orb(h, bx + barW + R + 26, baseY - 6, R, stK, ['#e2b24a', '#5a3a0c'], `${Math.floor(me.stamina)}`, `기력 · ${w.name}`, 0)
    }

    // ---- 툴팁: 스킬 칸에 커서를 잠시 올리면 이름·설명 (디아블로처럼)
    let over = -1
    if (cursor) for (const r of rects) if (cursor.x >= r.x && cursor.x <= r.x + S && cursor.y >= r.y && cursor.y <= r.y + S) over = r.i
    if (over !== this.hoverSlot) {
      this.hoverSlot = over
      this.hoverT = 0
    } else if (over >= 0) this.hoverT += dt
    // over 는 스킬 칸 번호(Q 0 · E 1 · R 2 · 1 3 · 2 4) — rects 는 채워진 칸만 Q · E · 1 · 2 · R 차례라 번호로 찾는다
    // (2026-10-08: rects[over] 로 찾아 "1" 을 배운 뒤 1 · R 설명이 뒤바뀌고, "2" 만 있으면 없는 칸을 읽어 그리기가 멈출 수 있었다)
    const hov = over >= 0 && this.hoverT > 0.35 ? rects.find((r) => r.i === over) : undefined
    if (hov) this.tooltip(h, SKILLS[hov.id!], hov.x + S / 2, hov.y - 22, skillKeyLabel(over), hov.cd)
  }

  /** 스킬에 딸린 버프가 남은 비율 (칸 아래 금색 막대) */
  private activeFor(id: SkillId, me: PlayerState): number {
    const f = me.fx
    switch (id) {
      case 'ironwall': return f[FX_GUARD] / 240
      case 'barrage': return f[FX_FREEAMMO] / 240
      case 'roar': return f[FX_PARTYDR] / 360
      case 'composure': return f[FX_CRIT] / 360
      case 'kitchen': return f[FX_WHIRL] / 300
      case 'ninelives': return f[FX_SNIPE] / 480
      case 'pierce': return me.pierceShots / 6
      case 'catstep': return me.empowerShots / 2
      case 'pancharge': return f[FX_SWIFT] / 480
      case 'catwalk': return f[FX_SWIFT] / 360
      default: return 0
    }
  }

  private tooltip(h: HudCtx, def: (typeof SKILLS)[SkillId], cx: number, bottom: number, key: string, cdSec: number): void {
    const c = h.ctx
    const W = 300
    c.save()
    c.font = `500 13px ${SANS}`
    const lines = wrap(c, def.desc, W - 28)
    const H = 58 + lines.length * 18
    const x = Math.max(8, Math.min(h.W - W - 8, cx - W / 2))
    const y = bottom - H
    ironPanel(c, x, y, W, H)
    c.textAlign = 'left'
    c.textBaseline = 'alphabetic'
    c.font = `800 17px ${SERIF}`
    c.fillStyle = def.ult ? GOLD_HI : '#efe4cf'
    c.fillText(def.name, x + 14, y + 26)
    c.font = `600 11px ${SANS}`
    c.fillStyle = '#9d8f78'
    c.fillText(`${def.ult ? '궁극기' : '스킬'} · ${key} · 재사용 ${Math.round(cdSec * 10) / 10}초`, x + 14, y + 44)
    c.font = `500 13px ${SANS}`
    c.fillStyle = '#d8cfbf'
    lines.forEach((l, i) => c.fillText(l, x + 14, y + 64 + i * 18))
    c.restore()
  }

  /**
   * 추적 칸 아래: 이 막의 퀘스트와 진행 — ○ 아직(촌장) · ▸ 진행 중(여기면 남은 괴물 / 아니면 지역) · ◆ 이룸(촌장에게 보고) · ✓ 끝.
   * 자세한 글은 J(퀘스트 기록).
   */
  private drawQuestList(c: CanvasRenderingContext2D, s: GameState, q: number[], list: { d: (typeof QUESTS)[number]; i: number }[], x: number, y: number, W: number, more = 0): void {
    c.fillStyle = 'rgba(201,162,74,0.25)'
    c.fillRect(x + 12, y + 2, W - 24, 1)
    c.font = `800 12.5px ${SANS}`
    c.fillStyle = '#e3cf9c'
    c.textAlign = 'left'
    c.fillText(`${areaDef(s.curArea).act + 1}막 퀘스트 · ${keyLabel('quest')}`, x + 12, y + 17)
    // 칸이 모자라 접은 퀘스트 수 (자세한 것은 퀘스트 창)
    if (more > 0) {
      c.font = `600 12px ${SANS}`
      c.fillStyle = '#b3a58c'
      c.textAlign = 'right'
      c.fillText(`외 ${more}개`, x + W - 12, y + 17)
      c.textAlign = 'left'
    }
    // 남은 괴물은 한 번만 센다 — 줄마다 괴물 전체를 거르는 배열을 프레임마다 새로 만들었다 (2026-10-25 계측)
    let left = 0
    for (const m of s.monsters) if (MONSTER_LIST[m.kind].attack !== 'flee') left++
    list.forEach(({ d, i }, k) => {
      const st = q[i] ?? 0
      const ly = y + 37 + k * QL_ROW
      const here = d.area === s.curArea
      const [mark, color, right, rc] =
        st >= 3
          ? ['✓', '#7f9a78', '끝', '#6a8a64']
          : st === 2
            ? ['◆', GOLD_HI, bt('촌장에게 보고'), GOLD_HI]
            : st === 1
              ? ['▸', '#f6eedc', here ? (d.goal === 'clear' ? `남은 ${left}` : '여기') : AREAS[d.area].name, here ? '#ffd88a' : '#c8b998']
              : ['○', '#c2b496', bt('촌장'), '#a89a7e']
      // 오른쪽(상태)을 먼저 재고, 이름은 남은 폭에 맞춰 줄인다 — 둘이 겹치거나 칸을 넘지 않게
      c.font = `600 12px ${SANS}`
      const rightT = fitText(c, right, (W - 24) * 0.55)
      const rw = c.measureText(rightT).width
      c.textAlign = 'right'
      c.fillStyle = rc
      c.fillText(rightT, x + W - 12, ly)
      c.textAlign = 'left'
      c.font = `700 13.5px ${SANS}`
      c.fillStyle = color
      const other = d.act !== areaDef(s.curArea).act ? `${d.act + 1}막 ` : ''
      c.fillText(fitText(c, `${mark} ${other}${d.name}`, W - 24 - rw - 8), x + 12, ly)
    })
    c.textAlign = 'left'
  }

  /** 오른쪽 위, 미니맵 아래: 목표 추적 (던전) · 점수판 (투기장) */
  drawTracker(h: HudCtx, s: GameState, opts: RenderOptions): void {
    const c = h.ctx
    const W = MINIMAP_SIZE + 12
    const x = h.W - 16 - MINIMAP_SIZE - 6
    const y = 16 + MINIMAP_SIZE + 14
    c.save()
    c.textAlign = 'left'
    c.textBaseline = 'alphabetic'
    if (s.mode === 'dungeon') {
      // 남은 괴물: 보물 고블린은 세지 않는다 (퀘스트 "비워라" 와 같게)
      let left = 0
      for (const m of s.monsters) if (m.hp > 0 && MONSTER_LIST[m.kind].attack !== 'flee') left++
      const total = Math.max(1, s.monstersTotal)
      const inner = W - 24
      const me = opts.localPlayer >= 0 ? s.players[opts.localPlayer] : null
      const q = me?.quests ?? []
      // 이 막의 퀘스트 넷을 아래에 늘어놓는다 (2026-09-19 요청 "퀘스트 진행 사항을 맵 아래에서 확인").
      // 다른 막에서 **보고할 것**도 끝에 붙인다 — 어느 야영지 촌장에게든 받을 수 있다 (2026-09-25)
      const allQuests = QUESTS.map((d, i) => ({ d, i })).filter((o) => o.d.act === areaDef(s.curArea).act || q[o.i] === 2)
      const a = areaDef(s.curArea)
      const town = isTown(s.curArea)
      const bossHere = s.monsters.some((m) => m.hp > 0 && isBossLike(m))
      // 퀘스트가 먼저 (GUIDE 10장 — "퀘스트가 길을 이끈다")
      const report = QUESTS.findIndex((_, i) => q[i] === 2)
      const here = QUESTS.findIndex((d, i) => (q[i] ?? 0) < 2 && d.area === s.curArea)
      const next = QUESTS.findIndex((_, i) => (q[i] ?? 0) < 2)
      // 다음 할 일이 먼저 — 이룬 것(보고만 남은 것)은 할 일이 없을 때만 (2026-09-25 사용자: "완료 건을 안내하지 마")
      const questLine = here >= 0 ? `◆ ${QUESTS[here].task}` : town && next >= 0 ? `◆ ${QUESTS[next].task}` : report >= 0 ? `◆ ${bt('촌장에게 보고')} — ${QUESTS[report].name}` : ''
      const goal = questLine
        ? questLine
        : town
        ? '◆ 안전지대 · 들판은 웨이포인트 곁 문으로'
        : bossHere
          ? a.boss !== undefined
            ? `◆ ${MONSTER_LIST[a.boss].name}을(를) 쓰러뜨려라`
            : `◆ 우두머리 ${a.unique?.name ?? ''}`
          : `◆ ${s.tier > 0 ? TIER_LABEL[s.tier] + ' · ' : ''}지역 레벨 ${a.level + tierOf(s.tier).lvl} · ${keyLabel('portal')} 타운 포털`
      // 글이 칸을 넘지 않게 (2026-09-24 사용자): 목표는 낱말 단위로 세 줄까지 접고, 나머지는 줄여서 맞춘다
      c.font = `700 13.5px ${SANS}`
      const goalLines = wrapWords(c, goal, inner, 3)
      const ex = (goalLines.length - 1) * 18
      // 퀘스트 줄은 오른쪽 아래 단추 기둥(가방 · 스킬 …) 위까지만 — 낮은 창(1280×720 · 브라우저 안 768)에서 칸이 단추를 덮었다 (2026-10-08).
      // 넘치면 진행 중 · 보고할 것을 먼저 남기고, 나머지는 "외 N개"로 접는다
      const room = Math.floor(((opts.rightColTop ?? h.H) - 8 - (opts.belowTracker ?? 0) - (y + 84 + ex) - QL_PAD) / QL_ROW)
      let actQuests = allQuests
      if (room < allQuests.length) {
        // 먼저 남길 차례: 보고할 것(2) → 진행 중(1) → 아직(0) → 끝(3)
        const rank = (o: { i: number }) => [2, 1, 0, 3][Math.min(3, q[o.i] ?? 0)]
        const keep = new Set([...allQuests].sort((a, b) => rank(a) - rank(b) || a.i - b.i).slice(0, Math.max(0, room)).map((o) => o.i))
        actQuests = room > 0 ? allQuests.filter((o) => keep.has(o.i)) : []
      }
      const more = allQuests.length - actQuests.length
      const showList = actQuests.length > 0 || (more > 0 && room >= 0)
      const panelH = 84 + ex + (showList ? QL_PAD + actQuests.length * QL_ROW : 0)
      ironPanel(c, x, y, W, panelH, false)
      this.trackerBottom = y + panelH
      c.font = `800 16px ${SERIF}`
      c.fillStyle = GOLD_HI
      c.fillText(fitText(c, opts.floorName ?? '던전', inner), x + 12, y + 24)
      c.font = `700 13.5px ${SANS}`
      c.fillStyle = '#f6eedc'
      goalLines.forEach((l, i) => c.fillText(l, x + 12, y + 46 + i * 18))
      c.fillStyle = 'rgba(255,255,255,0.08)'
      c.fillRect(x + 12, y + 53 + ex, inner, 4)
      c.fillStyle = GOLD
      c.fillRect(x + 12, y + 53 + ex, inner * Math.max(0, 1 - left / total), 4)
      // 남은 괴물은 늘 (2026-09-24 사용자: "적을 때만 보여 주는 게 아니라 항상") — 마을은 빼고
      let used = 0
      if (!town) {
        c.font = `800 13px ${SANS}`
        c.fillStyle = left === 0 ? '#9fd08a' : '#f3e8d0'
        const t = `남은 괴물 ${left}`
        c.fillText(t, x + 12, y + 74 + ex)
        used = c.measureText(t).width + 10
      }
      // 죽음 규칙은 방 만들기에서 뺐다 (2026-10-25 — 늘 "없음") · 규칙이 걸린 판만 적는다
      if (s.deathRule) {
        c.font = `600 12px ${SANS}`
        c.fillStyle = s.deathRule === 2 ? '#ff7a6a' : '#b3a58c'
        c.textAlign = town ? 'left' : 'right'
        c.fillText(fitText(c, `죽음 규칙 · ${DEATH_RULE_LABEL[s.deathRule]}`, inner - used), town ? x + 12 : x + W - 12, y + 74 + ex)
        c.textAlign = 'left'
      }
      if (showList) this.drawQuestList(c, s, q, actQuests, x, y + 84 + ex, W, more)
    } else {
      const teams = isTeamMatch(s)
      const rows = teams
        ? [0, 1].map((t) => ({ name: t === 0 ? 'A팀' : 'B팀', kills: teamKills(s, t), me: opts.localPlayer >= 0 && s.players[opts.localPlayer].team === t, color: t === 0 ? '#5aa9ff' : '#ff6a5a' }))
        : s.players
            .map((p, i) => ({ name: opts.names[i] ?? CHARACTERS[p.char].name, kills: p.kills, me: i === opts.localPlayer, color: '#' + CHARACTERS[p.char].bodyColor.toString(16).padStart(6, '0'), gone: p.left }))
            .filter((r) => !('gone' in r) || !r.gone)
            .sort((a, b) => b.kills - a.kills)
      const H = 44 + rows.length * 20
      ironPanel(c, x, y, W, H, false)
      this.trackerBottom = y + H
      c.font = `800 16px ${SERIF}`
      c.fillStyle = GOLD_HI
      c.fillText(opts.floorName ?? '투기장', x + 12, y + 24)
      c.font = `600 11px ${SANS}`
      c.fillStyle = '#8d8170'
      c.textAlign = 'right'
      c.fillText(`목표 ${s.targetKills}킬`, x + W - 12, y + 24)
      rows.forEach((r, i) => {
        const ry = y + 44 + i * 20
        c.textAlign = 'left'
        c.fillStyle = r.color
        c.fillRect(x + 12, ry - 9, 4, 12)
        c.font = `${r.me ? 700 : 500} 12px ${SANS}`
        c.fillStyle = r.me ? '#ffe680' : '#d8cfbf'
        c.fillText(r.name + (r.me ? ' (나)' : ''), x + 22, ry + 1)
        c.textAlign = 'right'
        c.font = `700 13px ${SANS}`
        c.fillText(`${r.kills}`, x + W - 12, ry + 1)
      })
    }
    c.restore()
  }

  /** 후원 소환 이름표 (renderer3d 가 넣어 준다) */
  summonLabel: ((by: number, seq: number) => string | undefined) | null = null

  /** 위 가운데: 보스 체력 (깨어 있을 때만) — 디아블로식 긴 막대 */
  drawBoss(h: HudCtx, s: GameState): void {
    const boss = s.monsters.find((m) => m.hp > 0 && isBossLike(m) && m.st !== 0)
    const rift = s.rift && s.rift.area === s.curArea ? s.rift : null
    if (rift) this.drawRift(h, rift, !!boss)
    // 저주받은 상자 물결 (2026-10-08 D4): 보스 · 시련 막대가 없을 때 위 가운데 한 줄
    else if (!boss) {
      const cur = s.objects?.find((o) => o.kind === OBJ_CURSED && o.v >= 1 && o.v <= CURSE_WAVES)
      if (cur) {
        const pack = 7000 + cur.id
        const left = s.monsters.filter((m) => m.pack === pack && m.hp > 0).length
        const c = h.ctx
        c.save()
        c.font = `800 14px ${SERIF}`
        c.textAlign = 'center'
        c.textBaseline = 'alphabetic'
        const msg = cur.trap ? `함정 상자 · 남은 괴물 ${left}` : `${bt('저주받은 상자')} · 물결 ${cur.v} / ${CURSE_WAVES} · 남은 괴물 ${left}`
        const tw = c.measureText(msg).width + 28
        c.fillStyle = 'rgba(14,6,20,0.75)'
        rr(c, h.W / 2 - tw / 2, 16, tw, 24, 7)
        c.fill()
        c.fillStyle = '#e0b8ff'
        c.fillText(msg, h.W / 2, 33)
        c.restore()
      }
    }
    if (!boss) return
    const unique = (boss.elite & EA_UNIQUE) !== 0
    const c = h.ctx
    const W = Math.min(560, h.W - 480)
    const x = h.W / 2 - W / 2
    const y = 22
    ironPanel(c, x - 10, y - 8, W + 20, 42)
    c.fillStyle = 'rgba(255,255,255,0.06)'
    c.fillRect(x, y + 14, W, 10)
    const k = Math.max(0, boss.hp / boss.maxHp)
    const gh = hpGhost(`top${boss.id}`, k)
    drawGhostBar(c, x, y + 14, W, 10, k, gh.ghost)
    const g = c.createLinearGradient(x, 0, x + W, 0)
    g.addColorStop(0, '#6a0a0a')
    g.addColorStop(1, '#d8382a')
    c.fillStyle = g
    c.fillRect(x, y + 14, W * k, 10)
    drawFlashBar(c, x, y + 14, W, 10, k, gh.flash)
    // 경직 막대 (막 보스 · 2026-10-08 — 디아블로 4): 체력 아래 가는 금빛 막대. 차면 3초 경직 — 막대가 번쩍이며 "경직"
    if (MONSTER_LIST[boss.kind].boss && s.mode === 'dungeon') {
      const st = boss.stagT ?? 0
      const sk = st > 0 ? 1 : Math.min(1, (boss.stag ?? 0) / 1000)
      c.fillStyle = 'rgba(255,255,255,0.07)'
      c.fillRect(x, y + 27, W, 4)
      c.fillStyle = st > 0 ? (Math.floor(h.t * 8) % 2 ? '#fff4c0' : '#ffc84a') : '#e8b84a'
      c.fillRect(x, y + 27, W * (st > 0 ? st / 180 : sk), 4)
      if (st > 0) {
        c.font = `800 12px ${SERIF}`
        c.textAlign = 'right'
        c.fillStyle = '#ffe680'
        c.fillText(`경직 ${Math.ceil(st / 60)}초 · 받는 피해 +25%`, x + W, y + 8)
      }
    }
    c.font = `800 15px ${SERIF}`
    c.textAlign = 'center'
    c.textBaseline = 'alphabetic'
    c.fillStyle = unique ? '#ffb46a' : '#f1d58a'
    const who = boss.sum !== undefined ? this.summonLabel?.(boss.sumBy ?? -1, boss.sum - 1) : undefined
    const name = boss.rg ? `${bt('시련의 수호자')} · ${MONSTER_LIST[boss.kind].name}` : who ? `${who} ${MONSTER_LIST[boss.kind].name}${unique ? ' · 중간보스' : ''}` : unique ? `${areaDef(s.curArea).unique?.name ?? ''} · 우두머리` : MONSTER_LIST[boss.kind].name
    c.fillText(name, h.W / 2, y + 8)
  }

  /**
   * 시련 막대 (2026-10-08 퀄리티 2차 7단계 D3): 위 가운데 — 단계 · 진행 막대(보라) · 남은 시간. 수호자가 나오면 보스 막대 아래로
   * 내려가 시간만 작게. 시간이 넘으면 붉게 "시간 초과 — 단계는 그대로"
   */
  private drawRift(h: HudCtx, r: NonNullable<GameState['rift']>, boss: boolean): void {
    const c = h.ctx
    const W = Math.min(420, h.W - 520)
    const x = h.W / 2 - W / 2
    const left = Math.max(0, RIFT_TICKS - r.t)
    const over = r.t > RIFT_TICKS
    const mm = Math.floor(left / 3600)
    const ss = Math.floor((left % 3600) / 60)
    const time = over ? '시간 초과 — 단계는 그대로' : `${mm}:${String(ss).padStart(2, '0')}`
    c.save()
    c.textBaseline = 'alphabetic'
    if (boss || r.boss === 2) {
      // 수호자와 싸우는 중 · 끝: 보스 막대 아래 한 줄
      const y = boss ? 78 : 30
      c.font = `800 13px ${SERIF}`
      c.textAlign = 'center'
      c.fillStyle = 'rgba(8,6,12,0.7)'
      const msg = bt(r.boss === 2 ? (r.ok ? `시련 ${r.stage}단계 성공 — 다음 단계가 열렸다` : `시련 ${r.stage}단계 끝 — 시간 초과`) : `시련 ${r.stage}단계 · 남은 시간 ${time}`)
      const tw = c.measureText(msg).width + 24
      rr(c, h.W / 2 - tw / 2, y - 15, tw, 21, 6)
      c.fill()
      c.fillStyle = r.boss === 2 ? (r.ok ? '#d8b8ff' : '#ff9a8a') : over ? '#ff8a7a' : '#e8d8ff'
      c.fillText(msg, h.W / 2, y)
      c.restore()
      return
    }
    const y = 22
    ironPanel(c, x - 10, y - 8, W + 20, 42)
    c.fillStyle = 'rgba(255,255,255,0.06)'
    c.fillRect(x, y + 14, W, 10)
    const k = Math.min(1, r.kills / Math.max(1, r.need))
    const g = c.createLinearGradient(x, 0, x + W, 0)
    g.addColorStop(0, '#3a1a7a')
    g.addColorStop(1, '#b47aff')
    c.fillStyle = g
    c.fillRect(x, y + 14, W * k, 10)
    c.font = `800 14px ${SERIF}`
    c.textAlign = 'left'
    c.fillStyle = '#e8d8ff'
    c.fillText(bt(`시련 ${r.stage}단계 · 진행 ${Math.floor(k * 100)}%`), x, y + 8)
    c.textAlign = 'right'
    c.font = `700 13px ${SANS}`
    c.fillStyle = over ? '#ff8a7a' : left < 60 * 60 ? '#ffd27a' : '#cfc2e8'
    c.fillText(time, x + W, y + 8)
    c.restore()
  }

  /** 지금 판이 던전인가 (집중 구슬 · 구르기 충전) — hud 가 매 프레임 넣는다 */
  dungeon = true

  /** 배너 (hud.banner 가 넣는다) */
  banner: { title: string; sub: string; color: string; t0: number } | null = null

  /** 지역 이름 배너 (디아블로 — 들어설 때 화면 위에 크게, 천천히 사라진다) */
  drawBanner(h: HudCtx): void {
    const b = this.banner
    if (!b) return
    const t = (performance.now() - b.t0) / 1000
    if (t > 4.5) {
      this.banner = null
      return
    }
    const k = t < 0.4 ? t / 0.4 : t > 3.2 ? Math.max(0, (4.5 - t) / 1.3) : 1
    const c = h.ctx
    c.save()
    c.globalAlpha = k
    const cy = h.H * 0.2
    const g = c.createLinearGradient(0, cy - 50, 0, cy + 50)
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(0.35, 'rgba(0,0,0,0.55)')
    g.addColorStop(0.65, 'rgba(0,0,0,0.55)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = g
    c.fillRect(0, cy - 50, h.W, 100)
    c.textAlign = 'center'
    c.textBaseline = 'alphabetic'
    c.font = `800 32px ${SERIF}`
    c.fillStyle = b.color
    c.fillText(b.title, h.W / 2, cy + 6)
    c.font = `500 13px ${SERIF}`
    c.fillStyle = '#d8cfbf'
    c.fillText(b.sub, h.W / 2, cy + 30)
    c.restore()
  }

  /** 왼쪽 위: 파티 (던전은 모두, 투기장은 같은 팀만 — 상대 정보는 숨긴다) */
  drawParty(h: HudCtx, s: GameState, opts: RenderOptions): void {
    const lp = opts.localPlayer
    const me = lp >= 0 ? s.players[lp] : null
    const mates = s.players.filter((p) => p.id !== lp && !p.vacant && !p.cameo && (s.mode === 'dungeon' || (me && p.team === me.team && isTeamMatch(s))))
    if (mates.length === 0) return
    const c = h.ctx
    const x = 16
    // 왼쪽 위 단추 줄(치지직 · 소리 · 로비로 — 위 16 · 높이 약 32) 아래로 띄운다 (2026-09-23 겹침)
    let y = 70
    for (const p of mates) {
      const def = CHARACTERS[p.char]
      const W = 210
      // 다른 지역에 있는 동료: 화면용 사본(areaView)에서는 left + away 다 — 나간 사람이 아니다 (전에는 "나감" · 붉은 초상 · 빈 체력으로 보였다)
      const gone = p.left && !p.away
      ironPanel(c, x, y, W, 50, false)
      // 초상 (둥근 창)
      c.save()
      c.beginPath()
      c.arc(x + 26, y + 25, 19, 0, Math.PI * 2)
      c.clip()
      c.fillStyle = '#1a1614'
      c.fillRect(x + 7, y + 6, 38, 38)
      c.drawImage(this.portrait(def), x + 5, y + 4, 42, 42)
      if (!p.alive || p.downed || gone) {
        c.fillStyle = 'rgba(120,0,0,0.45)'
        c.fillRect(x + 7, y + 6, 38, 38)
      } else if (p.away) {
        c.fillStyle = 'rgba(10,12,20,0.4)'
        c.fillRect(x + 7, y + 6, 38, 38)
      }
      c.restore()
      // 초상 테두리: 던전에서는 역할 색 (탱커 파랑 · 딜러 주황 · 힐러 초록 — 2026-09-19)
      const role = s.mode === 'dungeon' ? ROLE_INFO[def.role] : null
      c.strokeStyle = role ? role.color : 'rgba(201,162,74,0.7)'
      c.lineWidth = role ? 2.2 : 1.5
      c.beginPath()
      c.arc(x + 26, y + 25, 19, 0, Math.PI * 2)
      c.stroke()
      let roleW = 0
      if (role) {
        c.font = `700 10px ${SANS}`
        c.textAlign = 'right'
        c.textBaseline = 'alphabetic'
        c.fillStyle = role.color
        c.fillText(role.name, x + W - 10, y + 20)
        roleW = c.measureText(role.name).width + 8
      }
      // 이름 · 체력 — 긴 별명은 역할 글자 · 말하는 표시 앞에서 줄인다(겹치지 않게)
      c.font = `700 12px ${SANS}`
      c.textAlign = 'left'
      c.textBaseline = 'alphabetic'
      c.fillStyle = '#efe4cf'
      // 파티를 이끄는 사람은 👑 (방장이 이끈다 — 2026-10-26 멀티 점검: 누가 이끄는지 보이지 않았다)
      const nameT = fitText(c, (p.id === opts.leader ? '👑 ' : '') + (opts.names[p.id] ?? def.name), W - 62 - roleW)
      c.fillText(nameT, x + 52, y + 20)
      const hpK = p.alive && !p.downed && !gone ? Math.max(0, p.hp / p.maxHp) : 0
      c.fillStyle = 'rgba(255,255,255,0.08)'
      c.fillRect(x + 52, y + 27, W - 64, 7)
      const gh = hpGhost(`party${p.id}`, hpK)
      drawGhostBar(c, x + 52, y + 27, W - 64, 7, hpK, gh.ghost)
      c.fillStyle = hpK > 0.5 ? '#b83a2a' : hpK > 0.25 ? '#d8782a' : '#ff3a2a'
      c.fillRect(x + 52, y + 27, (W - 64) * hpK, 7)
      drawFlashBar(c, x + 52, y + 27, W - 64, 7, hpK, gh.flash)
      // 아래 줄: 상태. 다른 지역에 있으면 그 지역 이름 — 전에는 이름 위(y + 8)에 그려 칸 테두리에 걸쳤다
      c.font = `600 10px ${SANS}`
      c.fillStyle = p.downed ? '#ff8a7a' : p.away && p.alive ? '#9ac8ff' : '#8d8170'
      const st = gone ? '나감' : p.downed ? `쓰러짐 ${Math.ceil(p.downTimer / 60)}초 — ${keyLabel('use')} 로 일으키기` : p.out ? '탈락' : !p.alive ? `사망 · ${Math.ceil(p.respawnTimer / 60)}초` : p.away ? `◇ ${areaDef(p.area).name}` : `${def.name} · ${WEAPONS[p.weapon].name}`
      c.fillText(fitText(c, st, W - 62), x + 52, y + 45)
      y += 58
    }
  }

  /** 체력이 낮으면 화면 가장자리가 붉게 맥박친다 */
  drawLowHealth(h: HudCtx, me: PlayerState): void {
    if (!me.alive || me.downed) return
    const k = me.hp / me.maxHp
    if (k >= 0.35) return
    const c = h.ctx
    const a = (0.35 - k) / 0.35
    const pulse = 0.55 + 0.45 * Math.sin(h.t * 5)
    const g = c.createRadialGradient(h.W / 2, h.H / 2, h.H * 0.35, h.W / 2, h.H / 2, h.W * 0.7)
    g.addColorStop(0, 'rgba(120,0,0,0)')
    g.addColorStop(1, `rgba(150,0,0,${(0.55 * a * pulse).toFixed(3)})`)
    c.fillStyle = g
    c.fillRect(0, 0, h.W, h.H)
  }
}

/** 폭에 맞춰 줄인다 (넘으면 끝을 …) — 지금 글꼴로 잰다 */
function fitText(c: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (c.measureText(text).width <= maxW) return text
  let t = text
  while (t.length > 1 && c.measureText(t + '…').width > maxW) t = t.slice(0, -1)
  return t.trimEnd() + '…'
}

/** 낱말(띄어쓰기) 단위로 접는다 — 한 낱말이 폭보다 길면 글자로. max 줄을 넘으면 마지막 줄을 줄인다 */
function wrapWords(c: CanvasRenderingContext2D, text: string, maxW: number, max: number): string[] {
  // 문장 단위 먼저 (2026-10-08 사용자: "칸이 충분하면 문장 자체를 줄바꿈") · 가운뎃점 · 줄표는 앞 낱말에 — ui/koBreak.ts koLines
  const fits = (t: string) => c.measureText(t).width <= maxW
  const out: string[] = []
  for (const line of koLines(text, fits)) {
    if (fits(line)) out.push(line)
    else out.push(...wrap(c, line, maxW)) // 한 낱말이 폭보다 길면 글자로
  }
  if (out.length > max) {
    const keep = out.slice(0, max)
    keep[max - 1] = fitText(c, `${keep[max - 1]} ${out.slice(max).join(' ')}`, maxW)
    return keep
  }
  return out
}

function wrap(c: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = []
  let cur = ''
  for (const ch of text) {
    const next = cur + ch
    if (c.measureText(next).width > maxW && cur) {
      out.push(cur)
      cur = ch === ' ' ? '' : ch
    } else cur = next
  }
  if (cur) out.push(cur)
  return out
}

/** 무기 칸 그림: 덕의 무기 실루엣을 칸 크기에 맞춰 */
function drawWeaponGlyph(c: CanvasRenderingContext2D, cx: number, cy: number, w: PlayerState['weapon']): void {
  c.save()
  c.translate(cx, cy)
  c.scale(0.62, 0.62)
  drawWeaponIconRef?.(c, 0, 0, w)
  c.restore()
}

/** hud.ts 의 drawWeaponIcon (순환 import 를 피하려고 주입받는다) */
let drawWeaponIconRef: ((c: CanvasRenderingContext2D, x: number, y: number, w: PlayerState['weapon']) => void) | null = null
export function setWeaponIconPainter(f: (c: CanvasRenderingContext2D, x: number, y: number, w: PlayerState['weapon']) => void): void {
  drawWeaponIconRef = f
}
