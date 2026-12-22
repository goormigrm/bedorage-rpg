// 방 사람과 연결이 끊겼을 때 · 입력이 안 올 때의 판단 (2026-12-22 — session.ts 에서 떼어 냈다: 시험이 없던 곳이라 손님끼리 못 붙는 방에서
// 모두 13초 멈추고 한 명이 갇히는 것을 놓쳤다). 화면 · 통로는 모른다 — 무엇을 할지만 정한다.

/** 누가 안 보이게 됐을 때 */
export interface Gone {
  isHost: boolean
  /** 그 사람의 자리 (모르는 사람이면 undefined) */
  idx: number | undefined
  /** 방장: 이 사람이 난입 준비 중이다 (자리만 잡아 두었다) */
  pendingJoin: boolean
  /** 방장: 앉을 틱(joinLive)까지 정해졌는데 아직 그 틱이 안 됐다 */
  seating: boolean
  /** 이미 나간 것으로 처리한 자리 */
  dropped: boolean
  /** 투기장 팀전이 진행 중이다 (한 명만 빠져도 끝낸다 — 덕 규칙) */
  teamMatch: boolean
}
/**
 * - ignore: 아무것도 안 한다. **손님에게 다른 손님이 안 보이는 것도 여기다** — 나간 것인지 우리 둘만 끊긴 것인지는 방장만 안다. 방장과 아직
 *   붙어 있으면 방장이 그 사람 입력을 넘겨주고(lockstep 되받기), 정말 나갔으면 방장이 drop 을 보낸다. 전에는 손님마다 제 판에서만 그 사람을
 *   멈춰 세워 2초마다 어긋났다
 * - cancelJoin: 난입 배정을 물린다 · abort: 팀전 중단 · hostGone: 방이 닫혔다 · drop: 자리를 비운다(방장만)
 */
export type GoneAction = 'ignore' | 'cancelJoin' | 'abort' | 'hostGone' | 'drop'
export function goneAction(g: Gone): GoneAction {
  if (g.idx === undefined) return 'ignore'
  if (g.isHost && g.pendingJoin) return 'cancelJoin'
  // 앉기로 정해진 사람은 앉는 틱에 가서 비운다 — 모두가 그 틱에 자리를 채우기로 이미 약속했다 (session applyJoins)
  if (g.dropped || g.seating || (!g.isHost && g.idx !== 0)) return 'ignore'
  if (g.teamMatch) return 'abort'
  return g.idx === 0 ? 'hostGone' : 'drop'
}

/** 이만큼 넘게 입력이 안 오면 그 연결을 의심한다 — 방장에게 되받기를 부탁한다 (연결이 조용히 죽으면 끊김 신호는 몇 초 뒤에 온다) */
export const SUSPECT_MS = 150
/** 이만큼 넘게 안 오면 빠진 틱을 다시 달라고 한다 · 되풀이 간격 (겹쳐 싣는 8틱보다 길게 잃으면 저절로는 안 메워진다) */
export const ASK_MS = 400
export const ASK_EVERY = 1000

/** 입력을 기다리는 자리들(missing) 가운데 의심할 자리 · 다시 달라고 할 자리. waited = 이 틱에서 기다린 시간(ms) */
export function stallAction(s: { isHost: boolean; me: number; missing: readonly number[]; waited: number; sinceAsk: number }): { suspect: number[]; ask: number[] } {
  const others = s.missing.filter((i) => i !== s.me)
  return {
    suspect: !s.isHost && s.waited > SUSPECT_MS ? others.filter((i) => i !== 0) : [],
    ask: s.waited > ASK_MS && s.sinceAsk >= ASK_EVERY ? others : [],
  }
}

/**
 * 방장과 떨어졌을 때의 창 (2026-12-22 — 전에는 순간 끊김에도 "호스트가 나갔습니다 · 방이 닫혔습니다" 였다. 방은 그대로 있고 다시 들어갈 수 있는데도):
 * left = 방장이 나갔다(나가기 · 탭 닫기 — 방이 닫힌다) · lost = 방장과의 연결만 끊겼다 · seat = 내 입력이 오래 안 닿아 방장이 자리를 비웠다 ·
 * missed = 다시 들어가려 했는데 안 됐다(why). desc 는 HTML(문장마다 한 줄). 단추: back 다시 들어가기(누를 때만 — 저절로 다시 붙지 않는다) · solo 혼자 이어하기 · lobby
 */
export type Parted = 'left' | 'lost' | 'seat' | 'missed'
export function partedView(kind: Parted, canSolo: boolean, canReturn: boolean, why = ''): { title: string; desc: string; buttons: ('back' | 'solo' | 'lobby')[] } {
  const solo = canSolo ? '<br>지금 판을 그대로 혼자 이어 갈 수도 있습니다(봇 동료는 함께 남습니다).' : ''
  const back = kind !== 'left' && canReturn
  const buttons: ('back' | 'solo' | 'lobby')[] = [...(back ? (['back'] as const) : []), ...(canSolo ? (['solo'] as const) : []), 'lobby']
  if (kind === 'left') return { title: '방장이 나갔습니다', desc: `방이 닫혔습니다.${solo}`, buttons }
  if (kind === 'missed') return { title: '다시 들어가지 못했습니다', desc: `${why || '방장과 다시 연결되지 않았습니다 — 방이 닫혔을 수 있습니다'}.${solo}`, buttons }
  const what = kind === 'lost' ? '방장과의 연결이 끊겼습니다.' : '내 입력이 한동안 방에 닿지 않아 자리가 비워졌습니다.'
  return { title: '연결이 끊겼습니다', desc: `${what}${back ? '<br>방은 아직 열려 있을 수 있습니다 — 다시 들어가면 지금 캐릭터 그대로 이어집니다.' : ''}${solo}`, buttons }
}
/** 다시 들어가기를 누른 뒤 방장을 찾는 시간(ms) — 중계기에 다시 붙고(2초 ~) 서로 알리는(5초마다) 데 걸리는 만큼에 여유 */
export const COME_BACK_MS = 30_000
