// 아이템 그림: 가방 · 보관함 · 상점 · 장비 칸 · 설명 풍선. 등급은 칸의 테두리 · 빛(style.css)이 맡는다.

import { Item, SLOT_WEAPON, WEAPON_IDS } from '../core/items'
import { artUrl, weaponArt } from '../render/art'

const SLOT_ART = ['', 'helm', 'armor', 'ring', 'neck']
/** 바탕 종류가 없는 옛 아이템의 대표 그림 */
const OLD_BT = [0, 1, 2, 0, 1]

export function itemIconUrl(it: Item): string {
  if (it.slot === SLOT_WEAPON) return artUrl(weaponArt(WEAPON_IDS[it.wt] ?? 'rifle', it))
  return artUrl(`item/${SLOT_ART[it.slot]}${it.bt !== undefined && it.bt >= 0 ? it.bt : OLD_BT[it.slot]}`)
}
