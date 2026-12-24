/**
 * 미니맵 목표 글을 칸 안에 (2026-12-22 검토 D1): "퀘스트 · 안내원에게 퀘스트 받기 → 1번 대기실" 이 칸보다 넓어 화면 밖으로 잘렸다.
 * 한 줄로 들어가면 한 줄 · 아니면 "→ 어디" 를 아랫줄로 · 넓은 줄은 가운뎃점에서 한 번 더("→ 웨이포인트 · 무궁화 운…" — 2026-12-24) · 그래도 넓으면 끝을 … 로
 */
export function fitMiniLabel(label: string, maxW: number, width: (s: string) => number): string[] {
  const one = `퀘스트 · ${label}`
  if (width(one) <= maxW) return [one]
  const i = label.indexOf(' → ')
  const lines = i > 0 ? [label.slice(0, i), label.slice(i + 1)] : [label]
  return lines.flatMap((s) => (width(s) <= maxW ? [s] : s.split(' · '))).map((s) => {
    if (width(s) <= maxW) return s
    let n = s.length
    while (n > 1 && width(s.slice(0, n) + '…') > maxW) n--
    return s.slice(0, n) + '…'
  })
}
