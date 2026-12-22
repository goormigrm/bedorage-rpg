// 대기실 곡 (public/music/*_title). 브라우저는 첫 누름 전에는 소리를 막는다 — 0.2초마다 틀어 보다가 누른 뒤부터 흐른다.
// 분위기 · 소리 끄기 · 크기도 그때 같이 맞춘다(대기실 설정은 저장소에만 적는다).
import { isBright } from '../game/skin'
import { soundMuted } from '../ui/settings'
import { volumes } from './volume'

export function titleTune(): () => void {
  const el = new Audio()
  el.loop = true
  el.volume = 0
  let on = true
  const timer = window.setInterval(() => {
    const src = `${import.meta.env.BASE_URL}music/${isBright() ? 'b' : 'd'}_title.ogg`
    if (!el.src.endsWith(src)) el.src = src
    const want = on && !soundMuted() ? 0.32 * volumes().all : 0
    el.volume += Math.max(-0.08, Math.min(0.03, want - el.volume))
    if (el.volume < 0.005 && want === 0) {
      el.pause()
      if (!on) clearInterval(timer)
    } else if (el.paused) el.play().catch(() => {})
  }, 200)
  return () => (on = false)
}
