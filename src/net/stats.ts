// 운영 기록 (2026-12-24 사용자: "일일 누적 접속자나 플레이 횟수, 타임을 운영자인 나만 확인할 수 있는 페이지") — 받는 쪽은 저장소 stats/worker.js.
// 접속 · 판 시작 · 논 1분, 셋만 이름 없는 번호로 보낸다. 닉네임 · 채팅 · 후원은 보내지 않는다. 받는 쪽이 죽어 있어도 게임은 모른다.

const TO = 'https://bedorage-stats.1117tkdrms.workers.dev/hit'
/** 배포한 게임에서만 센다 — 개발 서버 · 시험 도구(?shot=1)는 빼고 */
const LIVE = location.hostname === 'goormigrm.github.io' && !location.search.includes('shot=1')

let id = ''
function visitor(): string {
  if (id) return id
  id = crypto.randomUUID()
  try {
    id = localStorage.getItem('brpg.vid') ?? id
    localStorage.setItem('brpg.vid', id)
  } catch {
    // 저장소가 막힌 브라우저 — 이번 접속만의 번호로
  }
  return id
}

export function hit(kind: 'visit' | 'play' | 'min'): void {
  if (LIVE) void fetch(TO, { method: 'POST', mode: 'no-cors', credentials: 'omit', keepalive: true, body: `${kind} ${visitor()}` }).catch(() => undefined)
}
