// 키보드·마우스 → Input. 화면 좌표는 1280x720 논리 프레임.

import { ANGLE_MASK, angleDiff, radToAngle } from '../core/fixedmath'
import { BTN_ADS, BTN_DASH, BTN_FIRE, BTN_PORTAL, BTN_POTION, BTN_SKILL1, BTN_SKILL2, BTN_SKILL3, BTN_SKILL4, BTN_SPRINT, BTN_ULT, BTN_USE, Input } from '../core/input'
import { GameMap } from '../core/map'
import { GameState } from '../core/state'
import { WEAPONS } from '../core/weapons'
import { VIEW_H, VIEW_W } from '../render/hud'
import { cameraForward, cameraRight, moveDirFromScreen } from '../render3d/camera'
import { VIEW_RADIUS_PX, canSee } from '../render3d/vision'
import { Action, codeOf, keyOf } from './keymap'

/** 판에 들어가는 키 (누르고 있는 동안 켜진다). 창 키(I · K …)는 세션이 따로 본다 */
const PLAY_ACTIONS: Action[] = ['up', 'down', 'left', 'right', 'dash', 'sprint', 'use', 'portal', 'skill1', 'skill2', 'ult', 'skill3', 'skill4']
import { TouchControls } from './touch'

interface AimSource {
  screenToWorld(sx: number, sy: number): { x: number; y: number }
  /** 1인칭: 화면 가운데가 겨눈 자리 (괴물이 걸리면 그 괴물 — renderer3d fpsAim) */
  fpsAim?(me: { x: number; y: number }): { x: number; y: number }
  /** 거대한 보스 몸 위를 누르면 그 보스를 겨눈다 (renderer3d aimPoint) */
  aimPoint?(sx: number, sy: number, state?: GameState, me?: { x: number; y: number }): { x: number; y: number }
}

/** 자동 조준에 필요한 것 (터치 조작일 때만 넘어온다) */
export interface AutoAimCtx {
  state: GameState
  map: GameMap
  me: number
}

/** 자동 조준이 한 틱에 돌 수 있는 최대 각도 (1024 단계 기준 ≒ 초당 340°) */
const TURN_STEP = 16
/** 조준이 목표에 다가갈수록 부드럽게 — 남은 각도의 이 비율만큼 돈다 */
const TURN_EASE = 0.25
/**
 * 자동 조준의 **일부러 넣은 오차** (1024 단계). 사람은 이만큼 못 맞힌다 — 정확히 정중앙을 잡아 주면
 * 폰에서 저격이 헤드샷 기계가 됐다(2026-09-05 제보). 어려움 봇(8° + 손떨림 4.5°)보다 조금 더 크게.
 *  - 치우침: 0.4~0.8초마다 ±AUTO_AIM_BIAS 안에서 새로 뽑는다 (봇의 wobbleBias 와 같은 구조)
 *  - 흔들림: ±AUTO_AIM_SWAY 사인파로 계속 흔들린다
 */
export const AUTO_AIM_BIAS = Math.round((9 / 360) * 1024)
export const AUTO_AIM_SWAY = Math.round((3 / 360) * 1024)

/** 이 누름이 게임이 아니라 UI(게임 위 창 · 단추 · 입력 칸)에 간 것인가 */
export function isUiTarget(t: EventTarget | null): boolean {
  const el = t as Element | null
  return !!el && typeof el.closest === 'function' && el.closest('.game-ui, input, select, textarea, button, label, a') !== null
}

export class LocalInput {
  private keys = new Set<string>()
  mouse = { x: VIEW_W / 2, y: VIEW_H / 2 }
  private mouseDown = new Set<number>()
  /** 왼쪽 버튼을 누르고 있나 (처음 10분 안내 — ui/tutor.ts) */
  get firing(): boolean {
    return this.mouseDown.has(0)
  }
  private lastAim = 0
  /** 조준점까지의 거리 px (마우스면 커서, 터치면 자동 조준 표적) */
  private lastDist = 0
  /** 자동 조준 오차 상태 (치우침 · 남은 틱 · 흔들림 위상) */
  private aimBias = 0
  private aimBiasLeft = 0
  private swayT = 0
  private detach: (() => void) | null = null
  /** 캐릭터 선택 확정 (다음 샘플 한 번만 전송). 0 = 없음 */
  pendingChar = 0
  /** 캐릭터 선택 창이 열려 있을 때 1~5 키 → pendingChar */
  pickerOpen = false
  /** 모바일 터치 조작 (없으면 null) */
  touch: TouchControls | null = null
  /** 가방 창 같은 UI 가 열려 있다 — 클릭이 사격·스킬이 되지 않게 막는다 */
  uiOpen = false
  /** 아이템 이름 펼치기 키(기본 Alt)를 누르고 있다 */
  itemsHeld = false
  /** 누른 자리(논리 좌표)가 아이템 이름이면 그것을 줍게 하고 true — 그 누름은 사격이 아니다 (세션이 단다) */
  labelClick: ((x: number, y: number) => boolean) | null = null
  /** 마우스 휠 (세션이 카메라 줌에 단다 — +1 멀리 · -1 가까이) */
  onWheel: ((dir: number) => void) | null = null
  /**
   * 1인칭 (2026-10-24 사용자: "쿼터뷰 ↔ 1인칭 시점 전환 — 모드 전환처럼"): 마우스를 화면에 가두고(포인터 잠금) 움직인 만큼 시선을 돌린다.
   * WASD 는 시선 기준 · 조준은 화면 가운데 · 이동은 자유 방향(×100 — Input.mx)
   */
  fps = false
  /** 시선 (sim 각도 — 라디안, x 오른쪽 · y 아래) · 위아래 (라디안, 위 +) */
  yaw = 0
  pitch = -0.12
  private stage: HTMLElement | null = null
  /** 3인칭 · 1인칭이면 마우스를 가둔다 (사용자 동작 안에서만 된다 — 클릭 · 단추 · 키. 아니면 조용히 넘어간다) */
  lockPointer(retry = false): void {
    this.lockSoon = retry
    if (!this.fps || !this.stage || document.pointerLockElement === this.stage) return
    const r = this.stage.requestPointerLock?.() as Promise<void> | undefined
    r?.catch?.(() => {})
  }
  /** 맵이 바뀌며 저절로 3인칭이 됐다 — 브라우저가 누름 없이는 안 가둬 주면 다음 키에서 다시 */
  private lockSoon = false
  get pointerLocked(): boolean {
    return !!this.stage && document.pointerLockElement === this.stage
  }
  /**
   * 게임패드 (2026-10-08 퀄리티 2차 5단계 U4 — Steam 표준): 왼스틱 이동 · 오른스틱 조준 · RT 사격 · LT 정조준 · A 구르기 ·
   * B 쓰기(F) · X · Y 스킬 · RB 궁극기 · LB · ↑ 배운 스킬 · ↓ 타운 포털 · L3 달리기. Start · Back 은 세션이 본다(takePadPress).
   * padActive = 최근에 패드를 썼다 (조준선을 패드 조준 자리에 그린다 · 마우스를 움직이면 꺼진다)
   */
  padActive = false
  private padPrev = 0
  private padEdges = 0
  /** 이번에 막 누른 패드 단추인가 (한 번만 참 — 메뉴 · 가방) */
  takePadPress(i: number): boolean {
    const b = 1 << i
    if ((this.padEdges & b) === 0) return false
    this.padEdges &= ~b
    return true
  }
  /** 가방·장비 명령 대기열 (한 틱에 하나씩 Input.cmd 로 나간다) */
  private cmds: { cmd: number; arg: number }[] = []

  /** 대기열이 차서(8) 못 실었으면 false */
  queueCmd(cmd: number, arg: number): boolean {
    if (this.cmds.length >= 8) return false
    this.cmds.push({ cmd, arg })
    return true
  }

  /** 아직 판에 실리지 않은 명령 수 (틱마다 하나씩 나간다) */
  get pendingCmds(): number {
    return this.cmds.length
  }

  /** 판에 실리지 못한 명령을 대기열 앞에 되돌린다 (상대 입력을 기다리며 같은 틱을 다시 돌 때 — session.tick) */
  requeueCmd(cmd: number, arg: number): void {
    this.cmds.unshift({ cmd, arg })
  }

  /** 대기열의 명령 하나 (자동 조종 — 봇이 움직여도 후원 · 가방 명령은 판에 들어가야 한다) */
  takeCmd(): { cmd: number; arg: number } | undefined {
    return this.cmds.shift()
  }

  attach(stage: HTMLElement, touch: TouchControls | null = null): void {
    this.touch = touch
    this.stage = stage
    const onKey = (e: KeyboardEvent, down: boolean) => {
      const k = e.key.toLowerCase()
      // 키는 e.code 로 본다 (keymap.ts — 한글 입력 상태에서도 W 는 KeyW 다). 게임 키로 걸린 것과 화살표만 잡는다
      const code = codeOf(e)
      if (down && this.lockSoon && !this.uiOpen && k !== 'escape') this.lockPointer()
      if (code === keyOf('items')) {
        this.itemsHeld = down
        // Alt 를 떼면 브라우저가 메뉴로 초점을 옮긴다 — 막는다
        e.preventDefault()
        return
      }
      if (PLAY_ACTIONS.some((a) => keyOf(a) === code) || code.startsWith('Arrow') || code === 'Digit3') {
        if (down) this.keys.add(code)
        else this.keys.delete(code)
        e.preventDefault()
      } else if (k === 'tab') {
        // 탭은 브라우저 포커스를 옮기므로 막는다 (RPG 에서는 원정 중 캐릭터 교체가 없다 — 캐릭터 = 세이브 칸)
        e.preventDefault()
      } else if (down && this.pickerOpen && k >= '1' && k <= '9') {
        this.pendingChar = Number(k)
        e.preventDefault()
      }
    }
    const kd = (e: KeyboardEvent) => onKey(e, true)
    const ku = (e: KeyboardEvent) => onKey(e, false)
    const mm = (e: MouseEvent) => {
      this.padActive = false
      if (this.pointerLocked) {
        // 1인칭 시선: 한 칸(px)에 0.0024 라디안 · 위아래는 -0.7 ~ 0.5
        this.yaw += e.movementX * 0.0024
        this.pitch = Math.max(-0.7, Math.min(0.5, this.pitch - e.movementY * 0.0024))
        return
      }
      const r = stage.getBoundingClientRect()
      this.mouse.x = ((e.clientX - r.left) / r.width) * VIEW_W
      this.mouse.y = ((e.clientY - r.top) / r.height) * VIEW_H
    }
    const md = (e: MouseEvent) => {
      // 게임 위 UI(메뉴의 소리 막대 · 단추 · 창)를 누른 것은 사격이 아니다 — 기본 동작(막대 끌기 · 입력 칸)도 막지 않는다
      // (2026-09-26 사용자: "소리 조절이 안 되고 그냥 캐릭터 평타 공격이 나간다" — 창 전체의 누름을 받아 막대를 못 끌었다).
      // .game-ui 는 빈 곳이 마우스를 통과시키므로(pointer-events: none) 그 안에서 눌린 것은 모두 UI 다
      if (isUiTarget(e.target)) return
      // 1인칭인데 마우스가 풀려 있으면 이 누름은 다시 가두기만 한다 (쏘지 않는다)
      if (this.fps && !this.pointerLocked && !this.uiOpen) {
        this.lockPointer()
        e.preventDefault()
        return
      }
      // 아이템 이름 펼치기 중 이름을 누르면 그것을 줍는다 (사격 아님)
      if (e.button === 0 && this.itemsHeld && this.labelClick) {
        const r = stage.getBoundingClientRect()
        if (this.labelClick(((e.clientX - r.left) / r.width) * VIEW_W, ((e.clientY - r.top) / r.height) * VIEW_H)) {
          e.preventDefault()
          return
        }
      }
      this.mouseDown.add(e.button)
      e.preventDefault()
    }
    const mu = (e: MouseEvent) => {
      // 마우스 옆 단추(뒤로 · 앞으로)는 브라우저가 앞 페이지로 가 버린다 — 하던 판이 그대로 꺼졌다 (2026-12-23)
      if (e.button > 2) e.preventDefault()
      this.mouseDown.delete(e.button)
    }
    const cm = (e: Event) => e.preventDefault()
    const blur = () => {
      this.keys.clear()
      this.mouseDown.clear()
      this.itemsHeld = false
    }
    // 마우스 휠: 카메라 줌 (창 · 단추 위에서는 그 창이 굴러가게 둔다)
    const wh = (e: WheelEvent) => {
      if (isUiTarget(e.target) || e.deltaY === 0) return
      e.preventDefault()
      this.onWheel?.(e.deltaY > 0 ? 1 : -1)
    }
    stage.addEventListener('wheel', wh, { passive: false })
    window.addEventListener('keydown', kd)
    window.addEventListener('keyup', ku)
    window.addEventListener('mousemove', mm)
    window.addEventListener('mousedown', md)
    window.addEventListener('mouseup', mu)
    window.addEventListener('blur', blur)
    stage.addEventListener('contextmenu', cm)
    this.detach = () => {
      stage.removeEventListener('wheel', wh)
      window.removeEventListener('keydown', kd)
      window.removeEventListener('keyup', ku)
      window.removeEventListener('mousemove', mm)
      window.removeEventListener('mousedown', md)
      window.removeEventListener('mouseup', mu)
      window.removeEventListener('blur', blur)
      stage.removeEventListener('contextmenu', cm)
    }
  }

  dispose(): void {
    this.detach?.()
    this.detach = null
  }

  /**
   * 터치 자동 조준. 보이는 몬스터 중 하나를 골라 조준각을 **천천히** 돌린다.
   * - 폰에서 스틱 두 개를 정확히 미는 것은 무리라 조준은 대신 해 준다.
   * - 대신 즉시 겨누지 않는다(TURN_STEP). 뒤에 있는 적을 잡으려면 반 바퀴 도는 시간이 걸린다.
   * - 눈에 보이는 적만 고른다. 벽 뒤나 시야 밖은 고르지 않는다.
   * 조준각은 Input 에 실려 나가므로 다른 사람과의 동기화에는 영향이 없다.
   */
  private autoAim(ctx: AutoAimCtx, mx: number, my: number): void {
    const me = ctx.state.players[ctx.me]
    if (!me || !me.alive) return
    const w = WEAPONS[me.weapon]
    const range = VIEW_RADIUS_PX * (me.ads && w.scope ? 1.8 : 1)
    const eye = [{ x: me.x, y: me.y }]
    let want: number | null = null
    let best = Infinity
    let bestDist = 0
    for (const p of ctx.state.monsters) {
      if (p.hp <= 0) continue
      const dx = p.x - me.x
      const dy = p.y - me.y
      const d = Math.hypot(dx, dy)
      if (d > range) continue
      if (!canSee(ctx.map, eye, p.x, p.y, range)) continue
      const a = radToAngle(Math.atan2(dy, dx))
      // 가까울수록, 이미 겨눈 쪽에 가까울수록 우선 (표적이 계속 바뀌지 않도록)
      const score = d + Math.abs(angleDiff(a, this.lastAim)) * 2.2
      if (score < best) {
        best = score
        want = a
        bestDist = d
      }
    }
    // 적이 없으면 가는 쪽을 본다 (조준점 없음 → 헤드샷 없음)
    this.lastDist = want === null ? 0 : bestDist
    if (want !== null) {
      // 표적이 있을 때만 오차를 얹는다. 정확히 겨눠 주면 사람보다 잘 맞는다
      if (this.aimBiasLeft <= 0) {
        this.aimBias = Math.round((Math.random() * 2 - 1) * AUTO_AIM_BIAS)
        this.aimBiasLeft = 24 + Math.floor(Math.random() * 24)
      }
      this.aimBiasLeft--
      this.swayT += 0.11
      want = (want + this.aimBias + Math.round(Math.sin(this.swayT) * AUTO_AIM_SWAY)) & ANGLE_MASK
    }
    if (want === null && (mx !== 0 || my !== 0)) want = radToAngle(Math.atan2(my, mx))
    if (want === null) return
    const diff = angleDiff(want, this.lastAim)
    const step = Math.max(-TURN_STEP, Math.min(TURN_STEP, diff * TURN_EASE))
    this.lastAim = (this.lastAim + Math.round(step)) & ANGLE_MASK
  }

  /** 내 캐릭터 월드 위치를 받아 조준각을 계산한다 */
  sample(renderer: AimSource, meX: number, meY: number, auto?: AutoAimCtx): Input {
    const k = this.keys
    const on = (a: Action) => k.has(keyOf(a))
    // 화면 기준 (W = 화면 위) → 카메라 요를 반영한 월드 8방향. 화살표는 늘 두 번째 이동 키
    let sx = 0
    let sy = 0
    if (on('left') || k.has('ArrowLeft')) sx -= 1
    if (on('right') || k.has('ArrowRight')) sx += 1
    if (on('up') || k.has('ArrowUp')) sy -= 1
    if (on('down') || k.has('ArrowDown')) sy += 1
    let { mx, my } = moveDirFromScreen(sx, sy)
    if (this.fps) {
      // 1인칭: W 앞 · S 뒤 · A · D 옆걸음 — 시선 기준 자유 방향을 ×100 정수로 (판이 길이 1로 나눈다)
      const f = -sy
      const st = sx
      const wx = Math.cos(this.yaw) * f - Math.sin(this.yaw) * st
      const wy = Math.sin(this.yaw) * f + Math.cos(this.yaw) * st
      const h = Math.hypot(wx, wy)
      mx = h > 0 ? Math.round((wx / h) * 100) : 0
      my = h > 0 ? Math.round((wy / h) * 100) : 0
    }
    const t = this.touch
    if (t && (t.move.x !== 0 || t.move.y !== 0)) {
      const d = moveDirFromScreen(t.move.x, t.move.y)
      mx = d.mx
      my = d.my
    }
    if (t && auto) {
      this.autoAim(auto, mx, my)
    } else if (this.fps && renderer.fpsAim) {
      // 3인칭 · 1인칭: 화면 가운데에 걸린 자리를 겨눈다 — 3인칭은 카메라가 어깨 뒤라 시선 각과 조금 다르다(헤드샷 · 던지는 스킬의 거리도 그 자리까지)
      const w = renderer.fpsAim({ x: meX, y: meY })
      const dx = w.x - meX
      const dy = w.y - meY
      this.lastAim = dx !== 0 || dy !== 0 ? radToAngle(Math.atan2(dy, dx)) : radToAngle(this.yaw)
      this.lastDist = Math.hypot(dx, dy)
    } else {
      const w = renderer.aimPoint ? renderer.aimPoint(this.mouse.x, this.mouse.y, undefined, { x: meX, y: meY }) : renderer.screenToWorld(this.mouse.x, this.mouse.y)
      const dx = w.x - meX
      const dy = w.y - meY
      if (dx !== 0 || dy !== 0) this.lastAim = radToAngle(Math.atan2(dy, dx))
      this.lastDist = Math.hypot(dx, dy)
    }
    let buttons = 0
    // 게임패드: 표준 배치(standard mapping)의 첫 패드
    const gp = typeof navigator !== 'undefined' && navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.connected && g.mapping === 'standard') : undefined
    if (gp) {
      const dz = (v: number) => (Math.abs(v) < 0.3 ? 0 : v)
      const lx = dz(gp.axes[0] ?? 0)
      const ly = dz(gp.axes[1] ?? 0)
      const rx = dz(gp.axes[2] ?? 0)
      const ry = dz(gp.axes[3] ?? 0)
      const pr = (i: number) => !!gp.buttons[i]?.pressed || (gp.buttons[i]?.value ?? 0) > 0.5
      let mask = 0
      for (let i = 0; i < 17; i++) if (pr(i)) mask |= 1 << i
      this.padEdges |= mask & ~this.padPrev
      this.padPrev = mask
      if (mask !== 0 || lx || ly || rx || ry) this.padActive = true
      if (lx || ly) {
        const d = moveDirFromScreen(Math.abs(lx) > 0.38 ? Math.sign(lx) : 0, Math.abs(ly) > 0.38 ? Math.sign(ly) : 0)
        mx = d.mx
        my = d.my
      }
      // 오른스틱: 화면 기준 방향 → 월드 방향 (카메라 요 45°) · 밀린 만큼 멀리 (4 ~ 8칸)
      const mag = Math.hypot(rx, ry)
      if (mag > 0.35) {
        const f = cameraForward()
        const r = cameraRight()
        const wx = rx * r.x - ry * f.x
        const wy = rx * r.y - ry * f.y
        this.lastAim = radToAngle(Math.atan2(wy, wx))
        this.lastDist = (4 + Math.min(1, mag) * 4) * 32
      } else if ((lx || ly) && this.padActive) {
        // 오른스틱을 놓으면 걷는 쪽을 본다 (트윈 스틱 슈터처럼)
        const f = cameraForward()
        const r = cameraRight()
        this.lastAim = radToAngle(Math.atan2(lx * r.y - ly * f.y, lx * r.x - ly * f.x))
        this.lastDist = 5 * 32
      }
      if (pr(7)) buttons |= BTN_FIRE
      if (pr(6)) buttons |= BTN_ADS
      if (pr(0)) buttons |= BTN_DASH
      if (pr(1)) buttons |= BTN_USE
      if (pr(2)) buttons |= BTN_SKILL1
      if (pr(3)) buttons |= BTN_SKILL2
      if (pr(5)) buttons |= BTN_ULT
      if (pr(4)) buttons |= BTN_SKILL3
      if (pr(12)) buttons |= BTN_SKILL4
      if (pr(13)) buttons |= BTN_PORTAL
      if (pr(10)) buttons |= BTN_SPRINT
    }
    if (this.mouseDown.has(0) || t?.firing) buttons |= BTN_FIRE
    if (this.mouseDown.has(2) || t?.ads) buttons |= BTN_ADS
    // Shift 는 달리기다. 구르기는 Space (전에는 Shift 도 구르기였다)
    // 구르기는 Space 뿐이다. Ctrl 도 잠깐 넣었다가(2026-09-05) 뺐다 — Ctrl 을 누른 채 W 를 누르면 크롬이 탭을 닫는데
    // preventDefault 로 막을 수 없어 사용자가 위험하다고 판단했다
    if (on('dash') || t?.takeDash()) buttons |= BTN_DASH
    // 폰은 달리기 버튼으로 켜고 끈다 (스틱 끝까지 밀기는 늘 켜져 있어 무조건 달리는 꼴이었다)
    if (on('sprint') || t?.sprint) buttons |= BTN_SPRINT
    // F: 쓰러진 동료 일으키기 (누르고 있는 동안)
    if (on('use')) buttons |= BTN_USE
    if (on('portal')) buttons |= BTN_PORTAL
    if (k.has('Digit3')) buttons |= BTN_POTION
    // 스킬 Q · E, 궁극기 R (누르고 있으면 준비되는 대로 쓴다). 궁극기는 X 였다가 2026-09-19 요청으로 R — 재장전이 없어져 빈 키였다
    // 2026-09-23: 모두 설정 창에서 바꿀 수 있다 (keymap.ts)
    if (on('skill1')) buttons |= BTN_SKILL1
    if (on('skill2')) buttons |= BTN_SKILL2
    if (on('ult')) buttons |= BTN_ULT
    if (on('skill3')) buttons |= BTN_SKILL3
    if (on('skill4')) buttons |= BTN_SKILL4
    t?.takeSwap()
    const char = this.pendingChar
    this.pendingChar = 0
    // 창이 열려 있으면 사격·정조준·스킬은 막는다 (움직이고 구르는 것은 그대로 — 판은 멈추지 않는다)
    if (this.uiOpen) buttons &= ~(BTN_FIRE | BTN_ADS | BTN_SKILL1 | BTN_SKILL2 | BTN_ULT | BTN_SKILL3 | BTN_SKILL4)
    const c = this.cmds.shift()
    return { mx, my, aim: this.lastAim, buttons, char, aimDist: Math.min(255, Math.round(this.lastDist / 4)), cmd: c?.cmd ?? 0, arg: c?.arg ?? 0 }
  }
}
