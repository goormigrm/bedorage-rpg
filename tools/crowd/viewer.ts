// 새 판(중계기 대기실) 시청자 — mode=lobby 목록만 본다 · mode=room 그 방에 들어가려고 한다 (bad=1 은 이어지지 않는 사람)
import { openLobby, openRoom } from '../../src/net/room'
const q = new URLSearchParams(location.search), v = ((parent as any).__v ??= { join: 0, rooms: 0, leave: 0, msgs: 0, made: 0 }), R = window.RTCPeerConnection, N = window.WebSocket
const map = new Map<string, number>()
window.WebSocket = class extends N { constructor(u: string | URL, p?: string) { const s = String(u); if (!map.has(s)) map.set(s, map.size); super(`ws://localhost:${q.get('relay') ?? 7777}/r${map.get(s)}`, p as never); this.addEventListener('message', () => v.msgs++) } } as never
window.RTCPeerConnection = class extends R { constructor(c?: RTCConfiguration) { super(q.get('bad') === '1' ? { ...c, iceTransportPolicy: 'relay' } : {}); v.made++ } } as never
await new Promise((r) => setTimeout(r, Math.random() * 5000))
if (q.get('mode') === 'room') { const l = openRoom(q.get('code')!, 'guest'); l.onPeerJoin(() => v.join++); l.onPeerLeave(() => v.leave++) }
else { let got = false; const l = openLobby(); l.onRooms((r) => { if (r.length && !got) { got = true; v.rooms++ } v.online = Math.max(v.online ?? 0, l.onlineCount()) }) }
