import music from '../story/music.json'

const KEY = 'the-third-eye-sound'
const MUSIC_LEVEL = 0.30
const MUSIC_DUCKED = 0.13
const SLOW_RATE = 0.84

type State = { muted: boolean; blocked: boolean }
type Listener = (s: State) => void
type Ctx = typeof AudioContext

/** Voice narrator + slow ambient background music for the first-visit Arrival opening film. */
class ArrivalAudio {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private musicGain: GainNode | null = null
  private musicBuffer: AudioBuffer | null = null
  private musicSource: AudioBufferSourceNode | null = null
  private lines = new Map<string, HTMLAudioElement>()
  private current: HTMLAudioElement | null = null
  private listeners = new Set<Listener>()
  private active = false
  private loaded = false
  private pending: 'a1' | 'a2' | null = null
  muted = typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'off'
  blocked = false

  private ensureGraph() {
    if (this.ctx || typeof window === 'undefined') return
    const AC: Ctx | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctx }).webkitAudioContext
    if (!AC) return
    const ctx = new AC()
    this.ctx = ctx
    this.master = ctx.createGain()
    this.master.gain.value = this.muted ? 0 : 1
    this.master.connect(ctx.destination)
    this.musicGain = ctx.createGain()
    this.musicGain.gain.value = 0
    this.musicGain.connect(this.master)
  }

  private glide(param: AudioParam | undefined, to: number, seconds: number) {
    if (!param || !this.ctx) return
    const now = this.ctx.currentTime
    param.cancelScheduledValues(now)
    param.setValueAtTime(param.value, now)
    param.linearRampToValueAtTime(to, now + seconds)
  }

  private duck(on: boolean) {
    if (!this.musicSource) return
    this.glide(this.musicGain?.gain, on ? MUSIC_DUCKED : MUSIC_LEVEL, on ? 0.3 : 1.1)
  }

  private emit() {
    const snap: State = { muted: this.muted, blocked: this.blocked }
    this.listeners.forEach((fn) => fn(snap))
  }

  /** Nothing is downloaded and no AudioContext is created until the visitor has interacted with the
   *  page (browsers block sound before that anyway). Until then the film shows "Tap for sound". */
  private static canPlayNow(): boolean {
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
    return ua ? ua.hasBeenActive : false
  }

  start() {
    if (this.active || typeof Audio === 'undefined') return
    this.active = true
    if (this.muted || !ArrivalAudio.canPlayNow()) {
      this.blocked = !this.muted
      this.emit()
      return
    }
    this.load()
  }

  private load() {
    if (this.loaded) return
    this.loaded = true
    this.ensureGraph()

    if (!this.lines.size) {
      for (const k of ['a1', 'a2']) {
        const a = new Audio(`/audio/arrival/${k}.mp3`)
        a.preload = 'auto'
        a.addEventListener('ended', () => {
          if (a === this.current) this.duck(false)
        })
        if (this.ctx && this.master) this.ctx.createMediaElementSource(a).connect(this.master)
        this.lines.set(k, a)
      }
    }

    if (this.ctx) {
      if (this.musicBuffer) {
        this.startMusic()
      } else {
        fetch(music.file)
          .then((r) => r.arrayBuffer())
          .then((b) => this.ctx!.decodeAudioData(b))
          .then((buf) => {
            this.musicBuffer = buf
            if (this.active) this.startMusic()
          })
          .catch(() => {})
      }
    }
  }

  private startMusic() {
    const ctx = this.ctx
    if (!ctx || !this.musicBuffer || !this.musicGain || this.musicSource) return
    const src = ctx.createBufferSource()
    src.buffer = this.musicBuffer
    src.loop = true
    src.playbackRate.value = SLOW_RATE
    const data = this.musicBuffer.getChannelData(0)
    let lead = 0
    while (lead < data.length && Math.abs(data[lead]) < 1e-4) lead++
    const start = lead / this.musicBuffer.sampleRate
    src.loopStart = start
    src.loopEnd = Math.min(this.musicBuffer.duration, start + music.loopSeconds)
    src.connect(this.musicGain)
    src.start(0, start)
    this.musicSource = src
    this.glide(this.musicGain.gain, this.current && !this.current.paused ? MUSIC_DUCKED : MUSIC_LEVEL, 2.2)
    if (!this.muted) void this.unlock(null)
  }

  private unlock(a: HTMLAudioElement | null) {
    const ctx = this.ctx
    const resumed =
      ctx && ctx.state !== 'running'
        ? Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 500))])
        : Promise.resolve()
    const played = a
      ? a.play().then(
          () => true,
          (e: DOMException) => e?.name !== 'NotAllowedError',
        )
      : Promise.resolve(true)
    return Promise.all([played, resumed]).then(([ok]) => {
      const running = ok && (!ctx || ctx.state === 'running')
      this.blocked = !running
      this.emit()
      return running
    })
  }

  say(k: 'a1' | 'a2') {
    if (!this.active) return
    if (!this.loaded) { this.pending = k; return }
    if (this.current) {
      this.current.pause()
      this.current.currentTime = 0
    }
    const a = this.lines.get(k)
    if (!a) return
    this.current = a
    if (this.muted) return
    a.currentTime = 0
    this.duck(true)
    void this.unlock(a)
  }

  tryUnlock() {
    if (!this.active || this.muted) return
    if (!this.loaded) {
      // First gesture: load now, then speak the line the film is on.
      this.load()
      const k = this.pending
      this.pending = null
      if (k) { this.say(k); return }
      void this.unlock(null)
      return
    }
    if (this.current && this.current.paused && !this.current.ended) {
      this.duck(true)
      void this.unlock(this.current)
    } else {
      void this.unlock(null)
    }
  }

  setMuted(m: boolean) {
    this.muted = m
    try {
      localStorage.setItem(KEY, m ? 'off' : 'on')
    } catch {
      // ignore
    }
    if (this.master && this.ctx) this.master.gain.setValueAtTime(m ? 0 : 1, this.ctx.currentTime)
    if (m) {
      this.current?.pause()
      this.blocked = false
      this.emit()
    } else {
      this.tryUnlock()
      this.emit()
    }
  }

  fadeOut(seconds = 1.0) {
    if (!this.active) return
    this.glide(this.musicGain?.gain, 0, seconds)
    window.setTimeout(() => this.stop(), Math.round(seconds * 1000))
  }

  stop() {
    this.active = false
    if (this.current) {
      this.current.pause()
      this.current.currentTime = 0
      this.current = null
    }
    if (this.musicSource) {
      try {
        this.musicSource.stop()
      } catch {
        // already stopped
      }
      this.musicSource.disconnect()
      this.musicSource = null
    }
    if (this.musicGain && this.ctx) this.musicGain.gain.setValueAtTime(0, this.ctx.currentTime)
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn)
    fn({ muted: this.muted, blocked: this.blocked })
    return () => {
      this.listeners.delete(fn)
    }
  }
}

export const arrivalAudio = new ArrivalAudio()
