import { useCallback, useEffect, useRef, useState } from 'react'
import { useProgress } from '@react-three/drei'
import ArrivalScene from '../three/ArrivalScene'
import { arrival, DARK, END, HOLD } from '../three/arrival'
import { markArrived } from '../lib/firstVisit'
import { arrivalAudio } from '../lib/arrivalAudio'
import { playSfx } from '../lib/sfx'
import './arrival.css'

/** Captions and synced neural voiceover cues by film time, in seconds. */
const CAPTIONS: { from: number; to: number; cue: 'a1' | 'a2'; text: string }[] = [
  { from: 1.8, to: 3.9, cue: 'a1', text: 'Look closer.' },
  { from: 6.5, to: END + 0.4, cue: 'a2', text: 'For more than twenty years, satellites have watched the Earth burn.' },
]

interface Props {
  /** the film is near black: a good moment for the page underneath to compile its shaders */
  onWarm?: () => void
  /** the film is handing over; the page underneath should start its own entrance */
  onDone?: () => void
}

/**
 * First-visit opening film. Plays over the landing page while its Earth maps download,
 * waits on the Earth if they are still loading, then fades into the page.
 */
export default function Arrival({ onWarm, onDone }: Props) {
  const { progress, active } = useProgress()
  const [caption, setCaption] = useState(-1)
  const [leaving, setLeaving] = useState(false)
  const [gone, setGone] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [armed, setArmed] = useState(false)
  const [sound, setSound] = useState({ muted: arrivalAudio.muted, blocked: false })
  const warmed = useRef(false)
  const left = useRef(false)
  const spoken = useRef(new Set<string>())
  const lastCaption = useRef(-1)
  const lastWaiting = useRef(false)
  const cb = useRef({ onWarm, onDone })
  useEffect(() => { cb.current = { onWarm, onDone } }, [onWarm, onDone])

  // nothing may report progress when the files come from cache, so trust "idle" after a beat
  const loaded = !active && (progress >= 100 || armed)

  useEffect(() => {
    arrival.t = 0
    arrival.dist = 0
    arrival.loaded = false
    spoken.current.clear()
    arrivalAudio.start()
    const off = arrivalAudio.subscribe(setSound)
    const unlock = () => arrivalAudio.tryUnlock()
    window.addEventListener('pointerdown', unlock, { passive: true })
    window.addEventListener('keydown', unlock, { passive: true })
    const id = window.setTimeout(() => setArmed(true), 1200)
    return () => {
      off()
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
      window.clearTimeout(id)
      arrivalAudio.stop()
    }
  }, [])

  useEffect(() => { arrival.loaded = loaded }, [loaded])

  const leave = useCallback(() => {
    if (left.current) return
    left.current = true
    markArrived()
    arrivalAudio.fadeOut(1.0)
    if (!warmed.current) { warmed.current = true; cb.current.onWarm?.() }
    setLeaving(true)
    cb.current.onDone?.()
    window.setTimeout(() => setGone(true), 1300)
  }, [])

  const skip = useCallback(() => {
    playSfx('skip')
    if (arrival.loaded) leave()
    else arrival.t = Math.max(arrival.t, HOLD - 0.6)
  }, [leave])

  useEffect(() => {
    let raf = 0
    const tick = () => {
      const t = arrival.t
      const idx = CAPTIONS.findIndex((c) => t >= c.from && t < c.to)
      if (idx !== lastCaption.current) {
        lastCaption.current = idx
        setCaption(idx)
        if (idx >= 0) {
          const cue = CAPTIONS[idx].cue
          if (!spoken.current.has(cue)) {
            spoken.current.add(cue)
            arrivalAudio.say(cue)
          }
        }
      }
      const isWaiting = t >= HOLD && !arrival.loaded
      if (isWaiting !== lastWaiting.current) {
        lastWaiting.current = isWaiting
        setWaiting(isWaiting)
      }
      if (!warmed.current && arrival.loaded && t >= DARK) { warmed.current = true; cb.current.onWarm?.() }
      if (t >= END && arrival.loaded) leave()
      if (!left.current) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [leave])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') skip() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [skip])

  if (gone) return null
  const pct = loaded ? 100 : Math.round(progress)
  return (
    <div className={`arrival ${leaving ? 'is-leaving' : ''}`} aria-label="Opening film" role="region">
      <ArrivalScene />

      <div className="arrival__hud">
        <span className="arrival__corner arrival__corner--tl" aria-hidden="true" />
        <span className="arrival__corner arrival__corner--tr" aria-hidden="true" />
        <span className="arrival__corner arrival__corner--bl" aria-hidden="true" />
        <span className="arrival__corner arrival__corner--br" aria-hidden="true" />
        <p className="arrival__kicker"><span translate="no" className="notranslate">The Third Eye</span>. NASA Space Apps 2026.</p>
        <div className="arrival__actions">
          <button
            type="button"
            className={`arrival__sound ${sound.blocked && !sound.muted ? 'is-pulse' : ''}`}
            onClick={() => {
              if (sound.blocked && !sound.muted) arrivalAudio.tryUnlock()
              else arrivalAudio.setMuted(!sound.muted)
            }}
          >
            {sound.muted ? 'Sound off' : sound.blocked ? 'Tap for sound' : 'Sound on'}
          </button>
          <button type="button" className="arrival__skip" onClick={skip} data-cursor="Skip">
            {waiting ? 'Loading' : 'Skip'} <span aria-hidden="true">→</span>
          </button>
        </div>

        <div className="arrival__captions" aria-live="polite">
          {CAPTIONS.map((c, i) => (
            <p key={c.text} className={`arrival__caption ${i === caption ? 'is-on' : ''}`} aria-hidden={i !== caption}>{c.text}</p>
          ))}
        </div>

        <div className="arrival__load" role="status" aria-label={`Loading, ${pct} percent`}>
          <div className="arrival__meter"><span style={{ transform: `scaleX(${pct / 100})` }} /></div>
          <p><span className="arrival__num">{String(pct).padStart(3, '0')}</span>% {loaded ? 'Ready' : 'Loading Earth maps'}</p>
        </div>
        <p className="arrival__credit">Illustration. Earth maps: NASA Blue Marble and Black Marble.</p>
      </div>
    </div>
  )
}
