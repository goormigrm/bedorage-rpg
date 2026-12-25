// 그려 둔 화면 그림 (public/hd/ui — tools/art/ui.py 가 만든다): 스킬 · 아이템 · 무기 아이콘, 얼굴, 오브 · 칸 · 창의 테두리.
// 한 번만 받아 둔다. 아직 못 받았으면 그리지 않고 넘어간다(HUD 는 계속 다시 그리므로 곧 나온다).

import { Item, MEATS, meatOf } from '../core/items'
import { WEAPONS, WeaponId } from '../core/weapons'

/** 무기 그림 이름. 고기 악기(바이올린 · 첼로)는 그 아이템의 고기대로 — 손에 든 모형(weapon3d.ts MEAT)과 같은 셋 */
const MEAT_ART: Record<(typeof MEATS)[number], string> = { 소고기: 'violin', 닭고기: 'violin_c', 오리고기: 'violin_d' }
export const weaponArt = (id: WeaponId, it?: Item | null): string => `weapon/${WEAPONS[id].family === 'violin' ? MEAT_ART[MEATS[meatOf(it)]] : id}`

export const artUrl = (name: string): string => `${import.meta.env.BASE_URL}hd/ui/${name}.webp`

const imgs = new Map<string, HTMLImageElement>()

function get(name: string): HTMLImageElement | null {
  let im = imgs.get(name)
  if (!im) {
    im = new Image()
    im.src = artUrl(name)
    imgs.set(name, im)
  }
  return im.complete && im.naturalWidth ? im : null
}

export const preloadArt = (name: string): void => void get(name)

/** 화면을 꽉 채운다 (비율 그대로 · 넘치는 쪽은 자른다 · zoom = 가운데로 천천히 다가가는 배율). 못 받았으면 false */
export function drawCover(c: CanvasRenderingContext2D, name: string, w: number, h: number, zoom = 1): boolean {
  const im = get(name)
  if (!im) return false
  const k = Math.max(w / im.naturalWidth, h / im.naturalHeight) * zoom
  const iw = im.naturalWidth * k
  const ih = im.naturalHeight * k
  c.imageSmoothingQuality = 'high'
  c.drawImage(im, (w - iw) / 2, (h - ih) / 2, iw, ih)
  return true
}

/** 가운데 (cx, cy) · 한 변 s 로 */
export function drawArt(c: CanvasRenderingContext2D, name: string, cx: number, cy: number, s: number, alpha = 1): void {
  const im = get(name)
  if (!im) return
  c.save()
  c.globalAlpha *= alpha
  c.imageSmoothingQuality = 'high'
  c.drawImage(im, cx - s / 2, cy - s / 2, s, s)
  c.restore()
}

/** 창 테두리: 모서리(원본 cut px → 화면 k px)는 그대로, 변만 늘인다 */
export function drawFrame(c: CanvasRenderingContext2D, name: string, x: number, y: number, w: number, h: number, k: number, cut = 100): void {
  const im = get(name)
  if (!im) return
  const n = im.naturalWidth
  const s = [0, cut, n - cut, n]
  const dx = [x, x + k, x + w - k, x + w]
  const dy = [y, y + k, y + h - k, y + h]
  c.save()
  c.imageSmoothingQuality = 'high'
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) if (i !== 1 || j !== 1) c.drawImage(im, s[i], s[j], s[i + 1] - s[i], s[j + 1] - s[j], dx[i], dy[j], dx[i + 1] - dx[i], dy[j + 1] - dy[j])
  c.restore()
}
