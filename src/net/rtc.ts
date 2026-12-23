// 안 이어진 연결을 스스로 닫는 RTCPeerConnection (2026-12-23 방송 중 끊김).
//
// Trystero 0.21.8 은 상대의 제안마다(중계기 여덟 × 5초) 답하는 연결을 새로 만들고, **이어지지 않으면 닫지 않는다**.
// 공유기 때문에 서로 못 붙는 두 사람이 같은 방에 있으면 1초에 한두 개씩 쌓여 5분 남짓이면 브라우저 한도(500개)를 넘기고,
// 그 뒤로는 아무도 새로 못 붙는다. 열린 연결은 저마다 STUN 을 계속 두드려 공유기도 힘들게 한다.

/** 답이 정해진 뒤 이만큼 지나도 안 이어지면 닫는다 (ms). Trystero 가 후보를 모으는 데 5초까지 기다린다 */
const CONNECT_MAX = 20_000

/** RTC 가 없는 곳(시험)이면 undefined — Trystero 가 원래대로 한다. 방에 내놓으려고 미리 만들어 둔 연결은 상대가 없으므로 건드리지 않는다 */
export function selfClosingRtc(): typeof RTCPeerConnection | undefined {
  if (typeof RTCPeerConnection === 'undefined') return undefined
  return class extends RTCPeerConnection {
    private giveUp: ReturnType<typeof setTimeout> | undefined
    constructor(config?: RTCConfiguration) {
      super(config)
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
      super.close()
    }
  }
}
