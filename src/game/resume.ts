// 난입: 방장이 보내 준 판(resume)으로 세션 설정을 만든다 — 로비에서 난입할 때(ui/lobby.ts)와 끊긴 게임 창에서 다시 들어갈 때(session comeBack)가 같이 쓴다
import { CharacterId } from '../core/characters'
import { DEFAULT_MAP, isMapId } from '../core/maps'
import type { Difficulty } from '../core/bot'
import type { DeathRule } from '../core/state'
import type { CtlMessage, RoomLink } from '../net/room'
import type { SessionConfig } from './session'
import { asSkin } from './skin'

export function resumeConfig(m: Extract<CtlMessage, { t: 'resume' }>, link: RoomLink): Omit<SessionConfig, 'onExit' | 'onRestart'> {
  const c = m.cfg as {
    chars: CharacterId[]
    teams?: number[]
    names: string[]
    targetKills: number
    deathRule?: number
    tier?: number
    kind?: string
    even?: boolean
    skin?: string
    seed: number
    map: string
    scale: number
    delay: number
    peerIds: string[]
    bots?: boolean[]
    difficulty?: Difficulty
  }
  return {
    mode: 'p2p',
    chars: c.chars,
    teams: c.teams,
    names: c.names,
    targetKills: c.targetKills,
    seed: c.seed,
    localPlayer: m.p,
    mapId: isMapId(c.map) ? c.map : DEFAULT_MAP,
    mapScale: c.scale as SessionConfig['mapScale'],
    link,
    delay: c.delay,
    peerIds: c.peerIds,
    bots: c.bots,
    difficulty: c.difficulty,
    deathRule: (c.deathRule === 1 || c.deathRule === 2 ? c.deathRule : 0) as DeathRule,
    tier: Math.max(0, Math.min(2, Number(c.tier) || 0)),
    kind: c.kind === 'arena' ? 'arena' : 'dungeon',
    even: c.even === true,
    skin: asSkin(c.skin),
    resumeState: m.state,
    resumeTick: m.tick,
  }
}
