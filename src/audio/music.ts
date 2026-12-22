// 녹음된 곡 · 환경음을 이어 돌리고 엇바꾼다 (public/music · public/sfx/amb_* — tools/art/audio.py 가 만든다. 파일 끝이 앞과 이어지게 구워져 있다).

/** 풀어 둔 곡을 몇 개까지 쥐고 있나 (한 곡이 40MB 쯤 — 평소 곡 · 싸움 곡 · 보스 곡) */
const KEEP = 3

export class Music {
  private name: string | null = null
  private cur: { name: string; src: AudioBufferSourceNode; gain: GainNode; at: number; from: number } | null = null
  private bufs = new Map<string, AudioBuffer>()
  private loading = new Set<string>()
  /** 곡마다 멈춘 자리(초) — 싸움이 끝나면 듣던 데서 잇는다 */
  private pos = new Map<string, number>()

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
    private readonly url: (name: string) => string,
  ) {}

  /** 이 곡으로 (같은 곡이면 그대로 · null = 조용히). fade = 엇바꾸는 초 */
  play(name: string | null, fade = 2.5): void {
    if (name === this.name && (this.cur?.name === name || !name)) return
    this.name = name
    if (!name) return this.stop(fade)
    const b = this.bufs.get(name)
    if (!b) return this.load(name, () => this.name === name && this.play(name, fade))
    // 가장 최근 것이 뒤로 가게 다시 넣고 넘치면 오래된 것부터 버린다
    this.bufs.delete(name)
    this.bufs.set(name, b)
    for (const k of this.bufs.keys()) if (this.bufs.size > KEEP && k !== name) this.bufs.delete(k)
    this.stop(fade)
    const t = this.ctx.currentTime
    const src = this.ctx.createBufferSource()
    src.buffer = b
    src.loop = true
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(1, t + fade)
    src.connect(gain).connect(this.out)
    const from = (this.pos.get(name) ?? 0) % b.duration
    src.start(t, from)
    this.cur = { name, src, gain, at: t, from }
  }

  private stop(fade: number): void {
    const c = this.cur
    if (!c) return
    this.cur = null
    const t = this.ctx.currentTime
    this.pos.set(c.name, c.from + t - c.at)
    c.gain.gain.cancelScheduledValues(t)
    c.gain.gain.setTargetAtTime(0, t, fade / 3)
    c.src.stop(t + fade * 1.6)
    c.src.onended = () => c.gain.disconnect()
  }

  private load(name: string, then: () => void): void {
    if (this.loading.has(name)) return
    this.loading.add(name)
    fetch(this.url(name))
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((a) => this.ctx.decodeAudioData(a))
      .then((b) => {
        this.bufs.set(name, b)
        this.loading.delete(name)
        then()
      })
      // 받지 못했으면 loading 에 남겨 다시 조르지 않는다 (그 곡만 조용하다)
      .catch(() => {})
  }
}
