// 도입과 엔딩 (GUIDE 10장): 새 캐릭터로 처음 마을에 서면 **왜 여기 있는지**를 짧게 보여 주고(2026-09-20 사용자
// "스토리적으로는 전혀 없는 것 같다 — 배도라지가 갑자기 어느 마을에 떨어져서 벗어나기 위해 벌어지는 에피소드"),
// 2026-09-24 사용자: "'덕' 과 '오리' 를 모두 빼고 '란' 으로 — 모두 계란이 된 걸로 스토리 · 이름을" (캐릭터가 계란형이다)
// 심연의 군주가 쓰러지면 끝 장면을 보여 준다. 게임은 뒤에서 계속 돈다(마을로 돌아가 정리할 수 있다).
// 캐릭터·전리품은 그대로 남는다. 악몽 난이도는 D7.

// 2026-09-24 사용자: "배도라지 멤버들은 MT 를 떠났는데 다 같이 공포체험을 하다가 길을 잃었고, 다 같이 정신을 잃었다가
// 눈을 떠 보니 야영지였고, 이곳을 벗어나기 위해 모험을 떠난다" — 계란이 된 것 · 종을 되찾는 흐름에 이어 붙였다
// 밝은 분위기(2026-10-06 — 계획서 6장): 초대장 → 놀이 섬 대기실 → 도장 넷 → 하원 버스. 끝맺음 "…우리 꿈꾼 거 맞지?" 는 그대로.
import { isBright } from '../game/skin'
import { artUrl } from '../render/art'
import { keyLabel } from '../game/keymap'
import { NPC_NAMES, RIFT_TEXT } from '../core/world'
import { LEVEL_CAP } from '../core/items'
import { CHARACTERS, PLAYABLE } from '../core/characters'

/**
 * 엔딩 크레딧 (2026-10-08 퀄리티 2차 7단계 U6): 이야기 줄이 다 뜬 뒤 아래에서 위로 흐른다 — 출연(계란이 된 크루) · 괴물 모델을 만든
 * 작가들(CC BY 4.0 — CREDITS.md 와 같은 표) · 무료 자료 · 소리. 건너뛰기 단추가 늘 있다(여럿이 하는 판은 뒤에서 게임이 돈다)
 */
const MODEL_CREDITS: [string, string, string][] = [
  ['구울 · 부푼 시체', 'Zombie (Rigged & Animated)', 'Aiden Studios'],
  ['해골 궁수', 'Skeleton animated', 'danielmclogan'],
  ['굶주린 늑대', 'Grey Wolf (Rigged and Animated)', 'rhcreations'],
  ['독거미', 'Wolf Spider (Rigged)', 'Dreaming In Alternation 27'],
  ['거미 여왕', 'Amethystine Blight Queen', 'HighPolyDensity'],
  ['도살자', 'Pig Demon', 'Lexington Dath'],
  ['관리인 · 보물 고블린', 'Overlord · Minion', 'DJMaesen'],
  ['심연의 군주 · 포격 악마', 'balrog demon rig', 'KrazyKaijus'],
  ['방패병', 'Cursed Undead Soldier Rig', 'DM-913'],
  ['버섯 주술사', 'Witch', 'LxNazarov'],
  ['산성 토사꾼', 'Crawling mutated human', 'Elisey'],
  ['그림자', 'Terrifying Hooded Horror Woman', 'PurplePoint'],
  ['강령술사', 'PBR Shadowkin Mage (Rigged)', 'Ferocious Industries'],
]

/** 크레딧에 올리는 시청자 이름의 끝 — 30초에 흐르는 길이라 너무 길면 못 읽게 빨라진다 */
const CAST_MAX = 60
/** 시청자 닉네임은 남이 지은 글이다 — 태그가 되지 않게 */
const esc = (s: string): string => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch] ?? ch)

function creditsHtml(viewers: string[] = []): string {
  const sec = (title: string, rows: string) => `<div class="cr-sec"><h4>${title}</h4>${rows}</div>`
  // 방송 (2026-11-12): 이번 판에 채팅 !참여 로 괴물이 된 시청자들 (👑 = 사람을 쓰러뜨렸거나 보물을 들고 달아났다)
  const guests = viewers.length > 0 ? sec('출연 — 괴물이 된 시청자', `<p class="cr-cast">${viewers.slice(-CAST_MAX).map(esc).join(' · ')}</p>`) : ''
  const cast = PLAYABLE.map((id) => `<div class="cr-row"><span>${CHARACTERS[id].name}</span><em>${CHARACTERS[id].basedOn ?? ''}</em></div>`).join('')
  const models = MODEL_CREDITS.map(([who, model, by]) => `<div class="cr-row"><span>${who}</span><em>"${model}" — ${by}</em></div>`).join('')
  return `<div class="cr-title">배도라지 <span class="egg">알</span>PG</div>
    <p class="cr-note">비공식 · 비상업 팬 게임</p>
    <div class="cr-maker"><h4>제작 · 기획 · 개발 · 유지보수</h4><div class="cr-who">구름이구름</div><p>혼자 만든 1인 개발 게임</p></div>
    ${sec('출연 — 계란이 된 크루', cast)}
    ${guests}
    ${sec('괴물 뼈대 · 동작 (Sketchfab · CC BY 4.0)', models)}
    ${sec('무료 자료 (CC0)', '<div class="cr-row"><span>귀여운 괴물 뼈대 · 동작</span><em>Quaternius "Ultimate Monsters"</em></div><div class="cr-row"><span>옮겨 붙인 동작</span><em>Quaternius "Universal Animation Library"</em></div><div class="cr-row"><span>땅 · 벽 · 하늘</span><em>Poly Haven</em></div>')}
    ${sec('목소리 · 소리', '<div class="cr-row"><span>보스 대사</span><em>Qwen3-TTS · VoxCPM2 (Apache-2.0)</em></div><div class="cr-row"><span>음악</span><em>ACE-Step 1.5 (MIT) 로 새로 만든 곡 — 방송에 마음껏</em></div><div class="cr-row"><span>효과음</span><em>Stable Audio 3 — Powered by Stability AI</em></div><div class="cr-row"><span>효과음 일부</span><em>Kenney (CC0)</em></div>')}
    ${sec('도구 · 글꼴', '<div class="cr-row"><span>그림</span><em>FLUX.2 klein (Apache-2.0)</em></div><div class="cr-row"><span>입체 모형</span><em>TRELLIS.2 (MIT) · Blender</em></div><div class="cr-row"><span>3D</span><em>three.js (MIT)</em></div><div class="cr-row"><span>글꼴</span><em>나눔명조 · IBM Plex Sans KR (SIL OFL)</em></div>')}
    <div class="cr-end">그리고 — 끝까지 함께해 준 당신</div>`
}

const LINES_BRIGHT = [
  '무궁화 운동장, 달고나 숲, 구슬 골목, 불꽃 축제 — 네 번의 놀이를 모두 이겼다.',
  '마지막 도장이 쾅 찍히자, 빵빵! 노란 하원 버스가 대기실 앞에 섰다.',
  '모두 버스에 올라 창밖으로 손을 흔들었다. 놀이 섬이 점점 작아졌다.',
  '눈을 떠 보니 MT 숙소 앞마당. 손에는 구겨진 초대장, 주머니에는 도장 하나 — "…우리 꿈꾼 거 맞지?"',
]
const NEXT_BRIGHT = ['악몽 난이도가 열렸다 — 같은 섬, 더 어려운 놀이', '지옥 난이도가 열렸다 — 마지막 놀이', '지옥까지 모두 끝냈다 — 전설의 참가자가 되었다']

const LINES = [
  '공포체험의 밤, 종소리를 따라 길을 잃은 크루는 계란이 되어 이 땅에서 눈을 떴다.',
  '몸통은 거미 여왕의 실에, 혀는 관리인의 열쇠 꾸러미에, 소리는 심연의 목구멍에 있었다.',
  '셋을 모두 되찾아 성당에 걸자, 오래 멈췄던 종이 울렸다.',
  '눈을 떠 보니 MT 숙소 앞마당. 손에는 꺼진 손전등, 주머니에는 금 간 껍데기 한 조각 — "…우리 꿈꾼 거 맞지?"',
]

const NEXT = ['악몽 난이도가 열렸다 — 같은 세계, 더 깊은 어둠', '지옥 난이도가 열렸다 — 마지막 어둠', '지옥까지 모두 끝냈다 — 전설이 되었다']

/**
 * 그림 이야기 (2026-12-23): 한 장에 한 줄 — 그림이 천천히 다가오며 글이 뜬다. 누르면 바로 다음 장, 가만두면 읽을 틈 뒤에 넘어간다.
 * onLast = 마지막 장이 떴을 때 · onEnd = 마지막 장까지 읽을 틈이 지났을 때(또는 눌렀을 때). 돌려주는 함수 = 멈춤
 */
function slides(el: HTMLElement, key: 'in' | 'end', title: string, lines: string[], onLast?: () => void, onEnd?: () => void): () => void {
  const skin = isBright() ? 'b' : 'd'
  const box = document.createElement('div')
  box.className = 'tale'
  box.innerHTML = lines.map((t, i) => `<figure><i style="background-image:url(${artUrl(`story/${skin}_${key}${i + 1}`)})"></i><figcaption>${i === 0 ? `<h2>${title}</h2>` : ''}<p>${t}</p></figcaption></figure>`).join('') + `<div class="tale-dots">${'<b></b>'.repeat(lines.length)}</div>`
  el.prepend(box)
  const figs = [...box.querySelectorAll('figure')]
  const dots = [...box.querySelectorAll('.tale-dots b')]
  let at = -1
  let timer = 0
  const next = () => {
    clearTimeout(timer)
    if (at >= lines.length - 1) return onEnd?.()
    at++
    figs.forEach((f, i) => f.classList.toggle('on', i === at))
    dots.forEach((d, i) => d.classList.toggle('on', i <= at))
    if (at === lines.length - 1) onLast?.()
    timer = window.setTimeout(next, 3000 + lines[at].length * 65)
  }
  box.onclick = next
  next()
  return () => clearTimeout(timer)
}

/**
 * 엔딩: 이야기 줄 → 크레딧이 아래에서 위로(약 30초) → 끝맺음 · 다음 난이도 · 시련 안내 · 계속하기.
 * music = 엔딩 곡을 켜고 끄기 (audio/sfx.ts endingMusic — 창이 닫히면 원래 곡으로)
 */
export function showEnding(parent: HTMLElement, tier: number, onClose: () => void, music?: (on: boolean) => void, viewers?: string[]): void {
  if (parent.querySelector('.ending')) return
  const el = document.createElement('div')
  el.className = 'ending'
  const b = isBright()
  const lines = b ? LINES_BRIGHT : LINES
  el.innerHTML = `<div class="credits" hidden><div class="cr-roll">${creditsHtml(viewers)}</div></div>
  <div class="ending-box final" hidden>
    <p class="ending-sub" style="animation-delay:0.2s">배도라지 <span class="egg">알</span>PG · 끝 — 끝까지 함께해 줘서 고마워요.</p>
    <p class="ending-hint" style="animation-delay:0.8s">${(b ? NEXT_BRIGHT : NEXT)[Math.max(0, Math.min(2, tier))]} · 캐릭터와 전리품은 그대로 남는다<br>마을의 <b>${NPC_NAMES.trial}</b>이 열렸다 — 끝없이 깊어지는 ${RIFT_TEXT.name} · 레벨 ${LEVEL_CAP} 뒤에는 숙련 점수</p>
    <button class="btn ending-go" style="animation-delay:1.4s">계속하기</button>
  </div>
  <button class="btn secondary ending-skip">건너뛰기</button>`
  parent.appendChild(el)
  music?.(true)
  const credits = el.querySelector<HTMLElement>('.credits')!
  const roll = el.querySelector<HTMLElement>('.cr-roll')!
  const final = el.querySelector<HTMLElement>('.final')!
  const skip = el.querySelector<HTMLButtonElement>('.ending-skip')!
  let stage = 0
  const toFinal = () => {
    if (stage >= 2) return
    stage = 2
    credits.hidden = true
    skip.hidden = true
    final.hidden = false
  }
  const toCredits = () => {
    if (stage >= 1) return
    stage = 1
    stop()
    el.classList.add('dim') // 마지막 그림은 크레딧 뒤에 어둡게 남는다
    credits.hidden = false
  }
  roll.addEventListener('animationend', toFinal)
  const stop = slides(el, 'end', b ? '도장판을 다 채웠다' : '종이 울렸다', lines, undefined, toCredits)
  skip.onclick = () => (stage === 0 ? toCredits() : toFinal())
  el.querySelector<HTMLButtonElement>('.ending-go')!.onclick = () => {
    stage = 3
    el.remove()
    music?.(false)
    onClose()
  }
}

/** 도입 (밝은 분위기): 초대장 → 놀이 섬 대기실 → 도장 넷 */
const INTRO_BRIGHT = [
  '배도라지 크루는 MT 를 떠났다. 숙소 문틈에 쪽지 하나가 끼워져 있었다 — <b>"추억의 놀이에 초대합니다."</b>',
  '다 같이 웃으며 쪽지가 가리키는 대로 따라갔다. 알록달록한 문을 지나자 눈앞이 하얘졌다.',
  '눈을 떠 보니 거대한 놀이 섬의 대기실 — 모두 동그란 <b>계란</b>이 되어 이층 침대에 굴러 있었다.',
  '벽에는 커다란 도장판. 빈칸이 넷.',
  '안내원 모모가 말했다. "놀이 넷을 이기고 <b>도장 넷</b>을 모으면, 집에 가는 버스가 와요!"',
]

/** 도입: 새 캐릭터로 처음 마을에 섰을 때 한 번 (어쩌다 이 땅에 떨어졌는가) */
const INTRO = [
  '배도라지 크루는 MT 를 떠났다. 밤이 깊자 누군가 말했다 — "우리 공포체험 가 볼래?"',
  '손전등 몇 개만 들고 들어선 산속의 버려진 성당. 어디선가 <b>종소리</b>가 한 번 울렸고, 돌아 나갈 길이 사라졌다.',
  '헤매던 끝에 다 같이 정신을 잃었다. 눈을 떠 보니 낯선 모닥불 곁 — 모두 동그란 <b>계란</b>이 되어 굴러 있었다.',
  '순례자 야영지. 성당 종이 멈춘 뒤로 죽은 것들이 걸어 다니는 땅.',
  '촌장 카인이 말했다. "껍데기가 깨지기 전에 돌아가려면, 그 종을 다시 울려야 하오."',
]

export function showIntro(parent: HTMLElement, onClose: () => void): void {
  if (parent.querySelector('.ending')) return
  const el = document.createElement('div')
  el.className = 'ending intro'
  const b = isBright()
  const intro = b ? INTRO_BRIGHT : INTRO
  el.innerHTML = `<div class="tale-foot"><p class="ending-hint" hidden>${b ? `대기실에서 <b>안내원 모모(${keyLabel('use')})</b>` : `마을에서 <b>촌장 카인(${keyLabel('use')})</b>`} 에게 말을 걸면 할 일을 알려 줍니다 · <b>${keyLabel('map')}</b> 으로 지도를 봅니다</p>
    <button class="btn secondary ending-go">건너뛰기</button></div>`
  parent.appendChild(el)
  const go = el.querySelector<HTMLButtonElement>('.ending-go')!
  const stop = slides(el, 'in', b ? '추억의 놀이에 초대합니다' : '종이 멈춘 밤', intro, () => {
    el.querySelector<HTMLElement>('.ending-hint')!.hidden = false
    go.textContent = '시작하기'
    go.className = 'btn main ending-go'
  })
  const close = () => {
    stop()
    el.remove()
    onClose()
  }
  go.onclick = close
}
