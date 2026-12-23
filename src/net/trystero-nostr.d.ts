// Trystero 가 형을 적어 두지 않은 것 (node_modules/trystero/src/nostr.js — 판은 package-lock 으로 붙박여 있다)
declare module 'trystero/nostr' {
  /** 서명한 ["EVENT", …] 글 — 열쇠는 페이지가 사는 동안 하나 */
  export function createEvent(topic: string, content: string): Promise<string>
  /** ["REQ", subId, …] 글 */
  export function subscribe(subId: string, topic: string): string
}
