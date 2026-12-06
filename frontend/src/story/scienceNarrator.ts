import narration from './scienceNarration.json'
import music from './music.json'

export const SCIENCE_LINE_SECONDS: Record<string, number> = narration.lines
const KEY = 'the-third-eye-sound'
const MUSIC_LEVEL = 0.28
const MUSIC_DUCKED = 0.13

type Listener = (s: { muted: boolean; blocked: boolean }) => void
type Ctx = typeof AudioContext

class ScienceNarrator {
  private audio = new Map<string, HTMLAudioElement>()
  private current: HTMLAudioElement | null = null
  private listeners = new Set<Listener>()
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private musicGain: GainNode | null = null
  private musicBuffer: AudioBuffer | null = null
  private musicSource: AudioBufferSourceNode | null = null
  private wantMusic = false
  muted = typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'off'
  blocked = false

  preload() {
    if (this.audio.size || typeof Audio === 'undefined') return
    this.graph()
    for (const k of Object.keys(SCIENCE_LINE_SECONDS)) {
      const a = new Audio(`/audio/science/${k}.mp3`)
      a.preload = 'auto'
      a.addEventListener('ended', () => {
        if (a === this.current) this.duck(false)
      })
      if (this.ctx && this.master) this.ctx.createMediaElementSource(a).connect(this.master)
      this.audio.set(k, a)
    }
    if (this.ctx) {
      fetch(music.file)
        .then((r) => r.arrayBuffer())
        .then((b) => this.ctx!.decodeAudioData(b))
        .then((buf) => {
          this.musicBuffer = buf
          if (this.wantMusic) this.startMusic()
        })
        .catch(() => {})
    }
  }

  private graph() {
    const AC: Ctx | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctx }).webkitAudioContext
    if (!AC || this.ctx) return
    const ctx = new AC()
    this.ctx = ctx
    this.master = ctx.createGain()
    this.master.gain.value = this.muted ? 0 : 1
    this.master.connect(ctx.destination)
    this.musicGain = ctx.createGain()
    this.musicGain.gain.value = 0
    this.musicGain.connect(this.master)
  }

  private glide(p: AudioParam | undefined, to: number, seconds: number) {
    if (!p || !this.ctx) return
    const now = this.ctx.currentTime
    p.cancelScheduledValues(now)
    p.setValueAtTime(p.value, now)
    p.linearRampToValueAtTime(to, now + seconds)
  }

  private duck(on: boolean) {
    if (!this.musicSource) return
    this.glide(this.musicGain?.gain, on ? MUSIC_DUCKED : MUSIC_LEVEL, on ? 0.32 : 1.2)
  }

  private unlock(a: HTMLAudioElement | null) {
    const ctx = this.ctx
    const resumed =
      ctx && ctx.state !== 'running'
        ? Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 600))])
        : Promise.resolve()
    const played = a
      ? a.play().then(
          () => true,
          (e: DOMException) => e?.name !== 'NotAllowedError',
        )
      : Promise.resolve(true)
    return Promise.all([played, resumed])
      .then(([ok]) => ok && (!ctx || ctx.state === 'running'))
      .then((ok) => {
        this.set({ blocked: !ok })
        return ok
      })
  }

  say(k: string) {
    this.stop()
    const a = this.audio.get(k)
    if (!a) return
    this.current = a
    if (this.muted) return
    a.currentTime = 0
    this.duck(true)
    void this.unlock(a)
  }

  startMusic() {
    this.wantMusic = true
    const ctx = this.ctx
    if (!ctx || !this.musicBuffer || !this.musicGain || this.musicSource) return
    const src = ctx.createBufferSource()
    src.buffer = this.musicBuffer
    src.loop = true
    const data = this.musicBuffer.getChannelData(0)
    let lead = 0
    while (lead < data.length && Math.abs(data[lead]) < 1e-4) lead++
    const start = lead / this.musicBuffer.sampleRate
    src.loopStart = start
    src.loopEnd = Math.min(this.musicBuffer.duration, start + music.loopSeconds)
    src.connect(this.musicGain)
    src.start(0, start)
    this.musicSource = src
    this.glide(this.musicGain.gain, this.current && !this.current.paused ? MUSIC_DUCKED : MUSIC_LEVEL, 2.0)
    if (!this.muted) void this.unlock(null)
  }

  stopMusic() {
    this.wantMusic = false
    if (!this.musicSource) return
    try {
      this.musicSource.stop()
    } catch {
      // already stopped
    }
    this.musicSource.disconnect()
    this.musicSource = null
    if (this.musicGain && this.ctx) this.musicGain.gain.setValueAtTime(0, this.ctx.currentTime)
  }

  pause() {
    this.current?.pause()
    this.glide(this.musicGain?.gain, 0, 0.3)
  }

  resume() {
    if (this.muted) return
    if (this.current && this.current.currentTime > 0 && !this.current.ended) {
      this.duck(true)
      void this.unlock(this.current)
    } else if (this.musicSource) {
      this.glide(this.musicGain?.gain, MUSIC_LEVEL, 0.4)
      void this.unlock(null)
    }
  }

  replay() {
    if (this.muted) return
    if (this.current) {
      this.current.currentTime = 0
      this.duck(true)
      void this.unlock(this.current)
    } else if (this.musicSource) {
      this.glide(this.musicGain?.gain, MUSIC_LEVEL, 0.4)
      void this.unlock(null)
    }
  }

  stop() {
    if (!this.current) return
    this.current.pause()
    this.current.currentTime = 0
    this.current = null
    this.duck(false)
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
      this.set({ blocked: false })
    } else {
      if (this.wantMusic && !this.musicSource) this.startMusic()
      this.set({ muted: false })
    }
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn)
    fn({ muted: this.muted, blocked: this.blocked })
    return () => {
      this.listeners.delete(fn)
    }
  }

  private set(patch: Partial<{ muted: boolean; blocked: boolean }>) {
    if (patch.muted !== undefined) this.muted = patch.muted
    if (patch.blocked !== undefined) this.blocked = patch.blocked
    const snap = { muted: this.muted, blocked: this.blocked }
    this.listeners.forEach((fn) => fn(snap))
  }
}

export const scienceNarrator = new ScienceNarrator()
