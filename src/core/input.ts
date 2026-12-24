// 플레이어 입력. 한 틱에 한 개. 네트워크 패킷과 봇 출력이 모두 이 형태.

export const BTN_FIRE = 1 << 0
export const BTN_ADS = 1 << 1
export const BTN_RELOAD = 1 << 2
export const BTN_DASH = 1 << 3
/** 캐릭터 교체 요청 (죽어서 대기 중이거나 리스폰 3초 안일 때만 유효) */
export const BTN_SWAP = 1 << 4
/** 달리기 (Shift). 누르고 있는 동안 기력을 쓰며 빨라진다 */
export const BTN_SPRINT = 1 << 5
/** 상호작용 (F): 쓰러진 동료 일으키기 · 타운 포털 들어가기 · 웨이포인트(창은 세션이 연다) */
export const BTN_USE = 1 << 6
/** 스킬 Q · E · 궁극기 X (2026-09-18 — 버튼이 8비트를 넘어 16비트로 늘렸다) */
export const BTN_SKILL1 = 1 << 7
export const BTN_SKILL2 = 1 << 8
export const BTN_ULT = 1 << 9
/** 스킬 칸 1 · 2 (D4 — 스킬 트리에서 배운 스킬) */
export const BTN_SKILL3 = 1 << 12
export const BTN_SKILL4 = 1 << 13
/**
 * 지역을 옮긴 직후 내 화면이 아직 덮여 있다 ("길을 여는 중…" — renderer3d.covering). 판은 모두가 같이 돌아 덮개 동안에도 흐르므로
 * 이 입력으로 알린다 — 그동안 움직이지 않고(세션이 이동 · 버튼을 비운다) 잠든 괴물이 알아채지 못하며, 무적은 걷힌 뒤 1.5초 더 ·
 * 따라다니는 봇 · 용병도 가만히 (sim LOADING_MAX)
 */
export const BTN_LOADING = 1 << 14
/** 스킬 칸(0 Q · 1 E · 2 R 궁극기 · 3 [1] · 4 [2]) → 버튼. 칸 번호는 PlayerState.cd 번호와 같다 */
export const SKILL_BTNS = [BTN_SKILL1, BTN_SKILL2, BTN_ULT, BTN_SKILL3, BTN_SKILL4]
/** 타운 포털 (T): 1.5초 시전 — 움직이거나 쏘거나 맞으면 끊긴다 */
export const BTN_PORTAL = 1 << 10
/** 물약 (3): 최대 체력 35% 를 3초에 걸쳐 채운다. 충전식 (디아블로 4) */
export const BTN_POTION = 1 << 11
/**
 * 마을(안전지대)에서 막는 버튼: 포털만 (마을에서 마을로 가는 포털은 쓸 데가 없다).
 * 2026-10-09 사용자: "대기실에서도 스킬 및 좌클릭 할 수 있게" — 예전에는 사격 · 정조준 · 스킬 · 궁극기도 막았다. 마을에는 괴물이 없어 맞을 것은 없고, 체력은 그대로 가득 찬다
 */
export const TOWN_BLOCKED = BTN_PORTAL

export interface Input {
  /** -1, 0, 1 — 1인칭(2026-10-24)은 시선 기준 자유 방향을 ×100 정수(-100 ~ 100)로 싣는다: |값| > 1 이면 판이 길이 1로 나눈다 */
  mx: number
  /** -1, 0, 1 (mx 와 같은 약속) */
  my: number
  /** 조준 각도 0..1023 */
  aim: number
  /**
   * 조준점(커서)까지의 거리, 4px 단위 0..255 (최대 1020px). 생략하면 0 = 조준점 없음.
   * 헤드샷은 **커서가 상대 위에 있을 때**만 나므로 각도만으로는 모자라다 (2026-09-05).
   */
  aimDist?: number
  /** BTN_* 비트 */
  buttons: number
  /** 캐릭터 선택 확정: 0 = 없음, n = CHARACTER_LIST[n-1] */
  char: number
  /** 가방·장비 명령 (CMD_*, 0 = 없음) — UI 는 상태를 직접 바꾸지 않고 이것만 보낸다 (DESIGN 2장 3) */
  cmd?: number
  /** 명령 대상 (가방 칸 · 장비 칸) */
  arg?: number
}

/** 가방 arg 칸을 낀다 (그 칸 종류의 장비와 자리를 바꾼다) */
export const CMD_EQUIP = 1
/** 장비 arg 칸을 벗어 가방에 */
export const CMD_UNEQUIP = 2
/** 가방 arg 칸(100 이상 = 100 + 장비 칸)을 바닥에 버린다 (모두에게 보인다 — 선물) */
export const CMD_DROP = 3
/** 웨이포인트로 이동: arg = 가려는 지역 번호 (웨이포인트 곁에 서 있고, 그곳이 열려 있어야 한다) · WP_TO_LEADER 면 방장 곁으로 */
export const CMD_WAYPOINT = 4
/** CMD_WAYPOINT 의 arg — 방장(파티를 이끄는 사람) 곁으로 (2026-10-26 "방장이 이끈다"). 지역 번호는 255 에 닿지 않는다(시련 지역도 웨이포인트가 아니다) */
export const WP_TO_LEADER = 255
/** 마을 NPC (그 NPC 곁에서만 — GUIDE 9장): 상인 팔기(가방 칸) · 사기(진열 칸) · 물약 칸 늘리기 · 대장장이 다시 굴리기(가방 칸) ·
 *  도박(장비 칸 종류) · 보관함 넣기(가방 칸) · 꺼내기(보관함 칸).
 *  사기의 arg 는 칸 번호가 아니라 **물건 uid 의 아래 8비트** — 진열은 파티가 같이 써서 칸이 남의 구매로 당겨진다 (2026-11-13) */
export const CMD_SELL = 5
export const CMD_BUY = 6
export const CMD_POTUP = 7
export const CMD_REROLL = 8
/** 도박: arg 아래 4비트 = 장비 칸, 16비트(0x10) 를 세우면 **10연** (2026-09-25 요청) */
export const CMD_GAMBLE = 9
/** 보관함 넣기(가방 칸) · 꺼내기(보관함 칸). arg 200 = **한꺼번에**(잠근 것 빼고 자리가 차는 데까지 — 2026-09-25 요청) */
export const CMD_STASH_PUT = 10
export const CMD_STASH_TAKE = 11
/** 스킬 트리 (D4): 랭크 올리기(칸) · 변형 고르기(칸×4 + 단계×2 + (고른 것−1)) · 칸에 걸기(칸자리×16 + 칸) · 재분배(마을) · 용병(캐릭터 번호, 255 = 내보내기) */
export const CMD_SKILL_UP = 12
export const CMD_SKILL_MOD = 13
export const CMD_SKILL_SLOT = 14
export const CMD_RESPEC = 15
export const CMD_HIRE = 16
/** 촌장: 퀘스트 받기(arg = 퀘스트 번호, 목표 전) · 보상 받기(목표를 이뤘으면) */
export const CMD_QUEST = 17
/** 자동 줍기 등급: arg = 비트(1 << 등급 — 일반 1 · 마법 2 · 희귀 4 · 전설 8). 각자의 옵션이라 명령으로 모두에게 알린다(락스텝) */
export const CMD_AUTOPICK = 18
/** 대장장이 강화: arg = 가방 칸, 또는 100 + 장비 칸. 같은 부위 · 같은 등급을 (단계 + 1)개 녹인다 (CMD_REROLL 은 없앴다) */
export const CMD_UPGRADE = 19
// 20 은 비었다 (능력치를 손으로 찍던 명령 — 2026-12-24 저절로 오르게 바꾸며 없앴다)
/** 대장장이 **전설 벼리기**: arg = 만들 부위(장비 칸). 가방 · 보관함의 희귀 다섯을 녹인다 (2026-09-20 요청) */
export const CMD_FORGE = 21 // 64 이상 = 세트 바꾸기 (items.ts FORGE_SET)
/** 정렬: arg 0 = 가방 · 1 = 보관함 (등급 높은 것부터) */
export const CMD_SORT = 22
/** 상인에게 **한꺼번에 팔기**: arg 0 = 잡템(일반 · 마법)만 · 1 = 잠그지 않은 것 전부 */
export const CMD_SELL_ALL = 23
/** 잠금 토글: arg = 가방 칸, 또는 100 + 장비 칸 (잠그면 팔기 · 버리기 · 재료에서 빠지고, 끼고 있는 것이면 저절로 바뀌지 않는다) */
export const CMD_LOCK = 24
/**
 * 후원 이벤트 (2026-09-23 — 치지직 후원 · core/donate.ts): arg 아래 네 비트 = 이벤트 번호, 위 네 비트 = 후원 번호.
 * 후원 번호는 후원자 이름표를 찾는 열쇠다 — 이름(문자열)은 입력에 못 실어 방 통로(donate 메시지)로 따로 보낸다
 */
export const CMD_DONATE = 25
/** 후원 이벤트 번호 16 ~ 31 (번호 15 를 다 써서 — 2026-10-22): arg 아래 네 비트 = 번호 - 16, 위 네 비트 = 후원 번호 */
export const CMD_DONATE_HI = 32
/** 돈 쓸 곳 (2026-09-25 사용자: "돈 쓸 곳을 더 만들어 줘") — 상인: 가방 칸 늘리기 · 진열 새로 받기 · 보관함: 칸 늘리기 */
export const CMD_BAGUP = 26
export const CMD_STASHUP = 27
export const CMD_SHOPNEW = 28
/** 같은 방해 효과가 이어 붙는 한도: arg = 초 / 10 (3 · 6 · 9 · 12 — core/donate.ts DON_CAP_CHOICES). 각자의 방송 설정이라 명령으로 모두에게 알린다 */
export const CMD_DONCAP = 29
/**
 * 줍기 표시(기본 Alt — 누르고 있으면 바닥 아이템 이름이 모두 펼쳐진다)에서 누른 아이템: arg = Drop.id.
 * 그 자리까지 걸어가 줍는다(디아블로처럼 — 2026-10-08 사용자: "같은 곳에 떨어지면 겹쳐서 따로 줍는 게 안 된다")
 */
export const CMD_PICK = 30
/** 시련의 문 (마을): arg = 단계(1 ~) 열고 들어가기 · 0 열린 시련에 들어가기 */
export const CMD_TRIAL = 31
/** 가방에서 부위마다 가장 좋은 것(itemScore)을 낀다 — 끼고 있는 것보다 높을 때만 (2026-10-23 사용자: "자동으로 가장 좋은 템으로 장착 버튼") */
export const CMD_EQUIP_BEST = 33
/** 🌙 ↔ ☀ 분위기를 바꿨다 (화면만 — 판은 분위기를 모른다): 렌더러를 새로 만드는 덮개 동안 지역에 막 들어선 것처럼 덮임 보호(BTN_LOADING)를 받는다 */
export const CMD_SKIN = 34
/** 대장장이 **아이템 레벨 올리기**: arg = 가방 칸, 또는 100 + 장비 칸. 지금 난이도에서 내 레벨까지(items.ts relevelTo) — 골드만 든다 (2026-10-24) */
export const CMD_RELEVEL = 35

/** arg 가 **가방 · 보관함 칸 번호**인 명령 — 앞 명령으로 칸이 당겨지면 다른 물건에 닿는다 (세션 sendUi 가 앞 명령이 닿을 때까지 버린다) */
export const SLOT_CMDS: ReadonlySet<number> = new Set([CMD_EQUIP, CMD_DROP, CMD_SELL, CMD_STASH_PUT, CMD_STASH_TAKE, CMD_LOCK, CMD_UPGRADE, CMD_RELEVEL])
/** 칸 번호를 싣지는 않지만 가방 · 보관함 칸을 옮기는 명령 (정렬 · 한꺼번에 팔기 · 좋은 장비 끼기 · 벼리기) */
export const SHIFT_CMDS: ReadonlySet<number> = new Set([CMD_SORT, CMD_SELL_ALL, CMD_EQUIP_BEST, CMD_FORGE])

/**
 * 칸 번호 명령 문지기 (세션 sendUi — 2026-11-13): 칸을 옮기는 앞 명령이 판에 닿는 틱 전에는 칸 번호 명령을 받지 않는다.
 * 내 명령은 대기열에서 틱마다 하나씩 나가고 입력 지연(혼자 0 · 멀티 2 ~ 12틱) 뒤에 판에 닿는다 — 그사이 창은 옛 칸을 보이고 있다
 */
export class SlotGate {
  private until = 0
  /** 지금(tick = 판의 틱) 보내도 되나 */
  ok(cmd: number, tick: number): boolean {
    return !SLOT_CMDS.has(cmd) || tick >= this.until
  }
  /** 대기열에 실었다: ahead = 이 명령까지 대기열에 든 수 · delay = 입력 지연 틱 → 판의 틱이 tick + ahead + delay 가 되면 닿아 있다 */
  sent(cmd: number, tick: number, ahead: number, delay: number): void {
    if (SLOT_CMDS.has(cmd) || SHIFT_CMDS.has(cmd)) this.until = Math.max(this.until, tick + ahead + delay)
  }
}

export const EMPTY_INPUT: Input = { mx: 0, my: 0, aim: 0, buttons: 0, char: 0, aimDist: 0, cmd: 0, arg: 0 }

export function cloneInput(i: Input): Input {
  return { mx: i.mx, my: i.my, aim: i.aim, buttons: i.buttons, char: i.char, aimDist: i.aimDist ?? 0, cmd: i.cmd ?? 0, arg: i.arg ?? 0 }
}

export function inputEquals(a: Input, b: Input): boolean {
  return a.mx === b.mx && a.my === b.my && a.aim === b.aim && a.buttons === b.buttons && a.char === b.char && (a.aimDist ?? 0) === (b.aimDist ?? 0) && (a.cmd ?? 0) === (b.cmd ?? 0) && (a.arg ?? 0) === (b.arg ?? 0)
}

/** 10바이트 직렬화 (2026-09-18: 버튼 16비트 — 스킬 셋, + 명령 2바이트 — 장비 · APP_ID bedorage-rpg-v1) */
export const INPUT_BYTES = 10

export function writeInput(view: DataView, offset: number, i: Input): void {
  view.setInt8(offset, i.mx)
  view.setInt8(offset + 1, i.my)
  view.setUint16(offset + 2, i.aim & 1023)
  view.setUint16(offset + 4, i.buttons & 0xffff)
  view.setUint8(offset + 6, i.char & 255)
  view.setUint8(offset + 7, (i.aimDist ?? 0) & 255)
  view.setUint8(offset + 8, (i.cmd ?? 0) & 255)
  view.setUint8(offset + 9, (i.arg ?? 0) & 255)
}

export function readInput(view: DataView, offset: number): Input {
  return {
    mx: view.getInt8(offset),
    my: view.getInt8(offset + 1),
    aim: view.getUint16(offset + 2) & 1023,
    buttons: view.getUint16(offset + 4),
    char: view.getUint8(offset + 6),
    aimDist: view.getUint8(offset + 7),
    cmd: view.getUint8(offset + 8),
    arg: view.getUint8(offset + 9),
  }
}
