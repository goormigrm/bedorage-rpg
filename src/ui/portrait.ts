// 마을 사람 초상: 대사 상자 왼쪽의 둥근 그림 (바탕 빛은 style.css .tp-face).

import type { NpcId } from '../core/world'
import { artUrl } from '../render/art'

export const npcPortrait = (id: NpcId, bright: boolean): string => artUrl(`face/npc_${bright && id === 'elder' ? 'momo' : id}${id === 'trial' && bright ? '_b' : ''}`)
