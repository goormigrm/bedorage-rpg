// 상자 · 제단의 표시 (2026-12-25 사용자: "모든 상자류가 가까이 가지 않으면 보이지 않아서 눈에 띄지 않아 — 강조 표시나 미니맵 표시"):
// 땅에서는 빛기둥 · 바닥 고리(renderer3d updateObjects), 미니맵 · 전체 지도(M)에서는 상자 그림. 연 것은 모두 사라진다.

import { MapObj, OBJ_CHEST, OBJ_CURSED, OBJ_GOLDCHEST, OBJ_SECRET, OBJ_SHRINE, OBJ_URN } from '../core/state'
import { TILE } from '../core/map'

/** 숨은 보물이 보이기 시작하는 거리 · 상자 이름표가 뜨는 거리 (칸) */
export const SECRET_SEE = 12
export const LABEL_SEE = 12

/** 표시 색 (빛기둥 · 고리 · 지도) */
export const OBJ_COL: Record<number, number> = { [OBJ_CHEST]: 0xffa640, [OBJ_GOLDCHEST]: 0xffd84a, [OBJ_CURSED]: 0xb47aff, [OBJ_SECRET]: 0xfff0a8, [OBJ_SHRINE]: 0xe8d8ff }

/** 지금 표시할 물건인가 — 숨은 보물은 어느 정도 다가가야 드러난다(찾는 재미) */
export function objShown(o: Pick<MapObj, 'kind' | 'used' | 'x' | 'y'>, me: { x: number; y: number } | null | undefined): boolean {
  if (o.used || o.kind === OBJ_URN) return false
  return o.kind !== OBJ_SECRET || (!!me && Math.hypot(o.x - me.x, o.y - me.y) < SECRET_SEE * TILE)
}

/** 지도 위의 그림 (가운데 x, y · 반폭 r — 화면에서 똑바로 선다): 제단 = 마름모 · 나머지 = 뚜껑 달린 상자 */
export function drawObjMark(ctx: CanvasRenderingContext2D, kind: number, x: number, y: number, r: number, rot: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(-rot)
  ctx.scale(r, r)
  ctx.fillStyle = `#${(OBJ_COL[kind] ?? 0xffffff).toString(16).padStart(6, '0')}`
  ctx.strokeStyle = '#1a1208'
  ctx.lineWidth = 0.3
  ctx.lineJoin = 'round'
  ctx.beginPath()
  if (kind === OBJ_SHRINE) {
    ctx.moveTo(0, -1.05)
    ctx.lineTo(0.85, 0)
    ctx.lineTo(0, 1.05)
    ctx.lineTo(-0.85, 0)
    ctx.closePath()
  } else {
    ctx.moveTo(-1, 0.8)
    ctx.lineTo(-1, -0.2)
    ctx.quadraticCurveTo(-1, -0.85, -0.4, -0.85)
    ctx.lineTo(0.4, -0.85)
    ctx.quadraticCurveTo(1, -0.85, 1, -0.2)
    ctx.lineTo(1, 0.8)
    ctx.closePath()
  }
  ctx.fill()
  ctx.stroke()
  if (kind !== OBJ_SHRINE) {
    // 뚜껑 금과 자물쇠
    ctx.lineWidth = 0.22
    ctx.beginPath()
    ctx.moveTo(-1, -0.1)
    ctx.lineTo(1, -0.1)
    ctx.stroke()
    ctx.fillStyle = '#1a1208'
    ctx.fillRect(-0.2, -0.25, 0.4, 0.5)
  }
  ctx.restore()
}
