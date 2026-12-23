// 안 이어진 연결을 스스로 닫는 RTCPeerConnection (2026-12-23 방송 중 끊김).
//
// Trystero 0.21.8 은 상대의 제안마다(중계기 여덟 × 5초) 답하는 연결을 새로 만들고, **이어지지 않으면 닫지 않는다**.
// 공유기 때문에 서로 못 붙는 두 사람이 같은 방에 있으면 1초에 한두 개씩 쌓여 5분 남짓이면 브라우저 한도(500개)를 넘기고,
// 그 뒤로는 아무도 새로 못 붙는다. 열린 연결은 저마다 STUN 을 계속 두드려 공유기도 힘들게 한다.

/** 답이 정해진 뒤 이만큼 지나도 안 이어지면 닫는다 (ms). Trystero 가 후보를 모으는 데 5초까지 기다린다 */
const CONNECT_MAX = 20_000
/**
 * 한꺼번에 열어 두는 연결 (2026-12-23): 방송 중에 시청자가 방 목록에서 우르르 "참가" 를 누르면 한 사람에 열 개 넘게 생겨, 75명이 드나들자 6분 만에
 * 브라우저 한도(500개)를 넘기고 방장 PC 가 회선을 1,400 갈래로 두드렸다. 친구 셋이 붙는 데는 많아야 120개다
 */
const OPEN_MAX = 150
const open = new Set<RTCPeerConnection>()
/** 자리가 없을 때 주는 빈 연결 — Trystero 는 닫힌 연결(isDead)로 보고 그 사람을 그냥 넘긴다. 상대가 5초마다 다시 두드리므로 자리가 나면 붙는다 */
const none = () => ({
  connectionState: 'closed',
  signalingState: 'closed',
  iceGatheringState: 'complete',
  canTrickleIceCandidates: true,
  localDescription: null,
  createDataChannel: () => ({ close() {} }),
  addEventListener() {},
  removeEventListener() {},
  getSenders: () => [],
  close() {},
})

/** RTC 가 없는 곳(시험)이면 undefined — Trystero 가 원래대로 한다. 방에 내놓으려고 미리 만들어 둔 연결은 상대가 없으므로 건드리지 않는다 */
export function selfClosingRtc(): typeof RTCPeerConnection | undefined {
  if (typeof RTCPeerConnection === 'undefined') return undefined
  const Rtc = class extends RTCPeerConnection {
    private giveUp: ReturnType<typeof setTimeout> | undefined
    constructor(config?: RTCConfiguration) {
      super(config)
      open.add(this)
      this.addEventListener('connectionstatechange', () => {
        if (this.connectionState === 'connected') clearTimeout(this.giveUp)
        else if (this.connectionState === 'failed') this.close()
      })
    }
    override setRemoteDescription(d: RTCSessionDescriptionInit): Promise<void> {
      if (this.connectionState !== 'connected') {
        clearTimeout(this.giveUp)
        this.giveUp = setTimeout(() => this.close(), CONNECT_MAX)
      }
      return super.setRemoteDescription(d)
    }
    override close(): void {
      clearTimeout(this.giveUp)
      open.delete(this)
      super.close()
    }
  }
  return function (config?: RTCConfiguration) {
    try {
      if (open.size < OPEN_MAX) return new Rtc(config)
    } catch {
      /* 브라우저 한도 — 닫은 연결이 치워질 때까지 */
    }
    return none()
  } as unknown as typeof RTCPeerConnection
}
