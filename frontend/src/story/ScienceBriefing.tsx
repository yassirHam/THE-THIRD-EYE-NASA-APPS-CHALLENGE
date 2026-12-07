import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'

import ScienceBriefingScene, { BrandThirdEye } from '../three/ScienceBriefingScene'
import Loader from '../components/Loader'
import Cursor from '../components/Cursor'
import { scienceFilm } from '../three/state'
import { prefersReducedMotion } from '../lib/random'
import { markScienceBriefingSeen } from '../lib/firstVisit'
import { playSfx } from '../lib/sfx'
import { SCIENCE_LINE_SECONDS, scienceNarrator } from './scienceNarrator'
import { Animated } from '../components/Keep'
import './scienceBriefing.css'
import { setPageTitle } from '../content/pageTitles'

function SoundIcon({ on }: { on: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M1.5 5h2.5l3-2.5v9L4 9H1.5z" fill="currentColor" stroke="none" />
      {on ? <path d="M9.5 4.5a3.5 3.5 0 0 1 0 5M11 2.5a6 6 0 0 1 0 9" /> : <path d="M9.5 5l3.5 4M13 5l-3.5 4" />}
    </svg>
  )
}

const CHAPTERS = [
  { id: 'c1', label: '1. Problem' },
  { id: 'c2', label: '2. Clear-Sky Metric' },
  { id: 'c3', label: '3. Residual AI + Gate' },
  { id: 'c4', label: '4. Sealed Proof' },
  { id: 'c5', label: '5. Global Honesty' },
  { id: 'c6', label: '6. Enter' },
] as const

const INITIAL = {
  chapter: 0,
  globeX: 2.15,
  globeScale: 1.0,
  modisW: 1,
  viirsW: 1,
  ringsW: 0,
  eyeOpen: 0,
  rise: 0,
  fireModis: 1,
  fireViirs: 1,
}

function Line({ k, text, className }: { k: string; text: string; className?: string }) {
  return (
    <p className={`sfilm__line ${className ?? ''}`} data-k={k}>
      <Animated text={text}>
        {text.split(' ').map((word, w) => (
          <span key={w}>
            {w > 0 && ' '}
            <span className="word">
              {Array.from(word).map((ch, i) => (
                <span key={i} className="ch">
                  {ch}
                </span>
              ))}
            </span>
          </span>
        ))}
      </Animated>
    </p>
  )
}

export default function ScienceBriefing() {
  const root = useRef<HTMLDivElement>(null)
  const tl = useRef<gsap.core.Timeline | null>(null)
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const reduced = useMemo(prefersReducedMotion, [])
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(true)
  const [done, setDone] = useState(false)
  const [activeChap, setActiveChap] = useState(0)
  const [sound, setSound] = useState({ muted: scienceNarrator.muted, blocked: false })

  const rawNext = params.get('next')
  const nextTarget =
    rawNext === 'lab'
      ? '/lab'
      : rawNext === 'mission'
        ? '/mission?view=case'
        : rawNext && rawNext.startsWith('/')
          ? rawNext
          : '/mission?view=case'
  const skipToNext = () => {
    markScienceBriefingSeen()
    playSfx('skip')
    navigate(nextTarget)
  }

  useEffect(() => {
    markScienceBriefingSeen()
    scienceNarrator.preload()
    const off = scienceNarrator.subscribe(setSound)
    return () => {
      off()
      scienceNarrator.stop()
      scienceNarrator.stopMusic()
    }
  }, [])

  useEffect(() => {
    setPageTitle('/briefing')
    Object.assign(scienceFilm, INITIAL)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') skipToNext()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useGSAP(
    (_, contextSafe) => {
      if (!ready) return
      const setChap = contextSafe!((idx: number) => setActiveChap(idx))
      const t = gsap.timeline({
        defaults: { ease: 'power3.inOut' },
        onComplete: contextSafe!(() => {
          setDone(true)
          root.current?.querySelector<HTMLButtonElement>('.sfilm__cta--primary')?.focus()
        }),
      })
      tl.current = t

      const type = (k: string, pos?: gsap.Position) => {
        const dur = SCIENCE_LINE_SECONDS[k] ?? 3.4
        const chEls = root.current?.querySelectorAll(`.sfilm__line[data-k="${k}"] .ch`)
        const chCount = Math.max(1, chEls?.length ?? 48)
        // Lock subtitle typing cadence directly to the spoken MP3 duration
        const stagger = Math.max(0.014, (dur * 0.84) / chCount)
        t.to(`.sfilm__line[data-k="${k}"] .ch`, { opacity: 1, duration: 0.01, stagger, ease: 'none' }, pos)
        t.fromTo(`.sfilm__line[data-k="${k}"] .tx-whole`, { opacity: 0 }, { opacity: 1, duration: 0.4, ease: 'none' }, '<')
        t.call(() => scienceNarrator.say(k), undefined, '<')
        t.to({}, { duration: dur }, '<')
      }
      const show = (sel: string, pos?: gsap.Position) => t.to(sel, { autoAlpha: 1, duration: 0.55 }, pos)
      const hide = (sel: string, pos?: gsap.Position) => t.to(sel, { autoAlpha: 0, duration: 0.45 }, pos)

      t.set('.ch', { opacity: 0 })
      t.set('.sfilm__panel, .sfilm__title .ch, .sfilm__ctas', { autoAlpha: 0 })
      t.set('.sfilm__draw', { strokeDashoffset: 700 })
      t.set(scienceFilm, INITIAL)

      // Start ambient observatory score
      t.call(() => scienceNarrator.startMusic(), undefined, 0.05)

      // ---- BEAT 1: THE SCIENTIFIC PROBLEM ----
      t.addLabel('c1', 0.15)
      t.call(() => setChap(0), undefined, 'c1')
      show('.sfilm__panel--1', 'c1')
      type('s1a', '<0.25')
      t.to('.sfilm__draw--1', { strokeDashoffset: 0, duration: 1.8, ease: 'power2.inOut' }, '<0.2')
      type('s1b', '+=0.25')
      type('s1c', '+=0.25')

      // ---- BEAT 2: CLEAR-SKY UNIT & COVERAGE RULE ----
      hide('.sfilm__panel--1', '+=0.5')
      t.addLabel('c2')
      t.call(() => setChap(1), undefined, 'c2')
      t.to(scienceFilm, { chapter: 1, globeX: 2.35, globeScale: 1.08, ringsW: 0.55, duration: 1.2 }, 'c2')
      show('.sfilm__panel--2', 'c2+=0.15')
      type('s2a', '<0.2')
      type('s2b', '+=0.2')
      type('s2c', '+=0.2')

      // ---- BEAT 3: METHOD & ORIGINALITY (RESIDUAL AI + UNCERTAINTY GATE) ----
      hide('.sfilm__panel--2', '+=0.5')
      t.addLabel('c3')
      t.call(() => setChap(2), undefined, 'c3')
      t.to(scienceFilm, { chapter: 2, globeX: 2.1, globeScale: 1.02, ringsW: 1.0, duration: 1.2 }, 'c3')
      show('.sfilm__panel--3', 'c3+=0.15')
      type('s3a', '<0.2')
      t.to('.sfilm__draw--3', { strokeDashoffset: 0, duration: 1.6, ease: 'power2.inOut' }, '<0.2')
      type('s3b', '+=0.2')
      type('s3c', '+=0.2')

      // ---- BEAT 4: HOW WE TESTED IT (72 PUBLIC + 46 SEALED 2020-2021) ----
      hide('.sfilm__panel--3', '+=0.5')
      t.addLabel('c4')
      t.call(() => setChap(3), undefined, 'c4')
      t.to(scienceFilm, { chapter: 3, globeX: 2.25, globeScale: 0.96, ringsW: 0.85, duration: 1.1 }, 'c4')
      show('.sfilm__panel--4', 'c4+=0.15')
      type('s4a', '<0.2')
      type('s4b', '+=0.2')
      type('s4c', '+=0.2')

      // ---- BEAT 5: GLOBAL SCOPE & HONEST LIMITS (62 CITIES + AUSTRALIA TOP END) ----
      hide('.sfilm__panel--4', '+=0.5')
      t.addLabel('c5')
      t.call(() => setChap(4), undefined, 'c5')
      t.to(scienceFilm, { chapter: 4, globeX: 2.05, globeScale: 1.06, ringsW: 0.45, duration: 1.2 }, 'c5')
      show('.sfilm__panel--5', 'c5+=0.15')
      type('s5a', '<0.2')
      type('s5b', '+=0.2')
      type('s5c', '+=0.2')

      // ---- BEAT 6: FINALE — ENTER FIRE CASES OR RESEARCH LAB ----
      hide('.sfilm__panel--5', '+=0.5')
      t.addLabel('c6')
      t.call(() => setChap(5), undefined, 'c6')
      t.to(scienceFilm, { chapter: 5, globeX: 0, globeScale: 1.0, ringsW: 0, rise: 1, eyeOpen: 1, modisW: 0, viirsW: 0, duration: 1.8, ease: 'expo.inOut' }, 'c6')
      show('.sfilm__panel--6', 'c6+=0.5')
      type('s6a', '<0.2')
      type('s6b', '+=0.2')
      t.to('.sfilm__title .ch', { autoAlpha: 1, duration: 0.7, stagger: 0.045, ease: 'power2.out' }, '+=0.15')
      t.fromTo('.sfilm__title .ch', { filter: 'blur(10px)', yPercent: 30 }, { filter: 'blur(0px)', yPercent: 0, duration: 0.9, stagger: 0.045, ease: 'expo.out' }, '<')
      t.to('.sfilm__ctas', { autoAlpha: 1, duration: 0.55 }, '-=0.35')

      if (reduced) t.progress(1, true)
    },
    { scope: root, dependencies: [ready] },
  )

  const jumpToChapter = (idx: number) => {
    const t = tl.current
    if (!t) return
    const label = CHAPTERS[idx]?.id
    if (!label || t.labels[label] === undefined) return
    scienceNarrator.stop()
    setDone(false)
    setActiveChap(idx)
    t.seek(t.labels[label])
    if (t.paused()) {
      t.play()
      setPlaying(true)
    }
  }

  const togglePlay = () => {
    const t = tl.current
    if (!t) return
    if (t.paused()) {
      t.play()
      scienceNarrator.resume()
      setPlaying(true)
    } else {
      t.pause()
      scienceNarrator.pause()
      setPlaying(false)
    }
  }

  const next = () => {
    const t = tl.current
    if (!t) return
    const now = t.time()
    const target = CHAPTERS.map((c) => t.labels[c.id]).find((time) => time > now + 0.08)
    scienceNarrator.stop()
    if (target === undefined) return skipToNext()
    t.seek(target)
  }

  const previous = () => {
    const t = tl.current
    if (!t) return
    const now = t.time()
    const starts = CHAPTERS.map((c) => t.labels[c.id]).filter((x) => x !== undefined)
    const here = starts.filter((time) => time <= now + 0.08)
    const current = here[here.length - 1] ?? 0
    const target = now - current > 1.5 ? current : (here[here.length - 2] ?? 0)
    scienceNarrator.stop()
    t.seek(target)
    if (done) {
      setDone(false)
      if (!t.paused()) t.play()
    }
  }

  const toggleSound = () => {
    const turnOn = sound.muted || sound.blocked
    scienceNarrator.setMuted(!turnOn)
    if (turnOn && playing) scienceNarrator.replay()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      const el = e.target as HTMLElement | null
      if (el?.closest('input, textarea, select')) return
      if (e.code === 'Space' || e.key === ' ') {
        if (done) return
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'm' || e.key === 'M') {
        toggleSound()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="sfilm" ref={root}>
      <ScienceBriefingScene />
      <Loader onDone={() => setReady(true)} />
      <Cursor />

      {/* Persistent interactive 3D Third Eye observatory crest in top-left corner */}
      <div className="sfilm__brand">
        <div className="sfilm__brand-eye" title="Click to blink">
          <BrandThirdEye />
        </div>
        <Link to="/" className="sfilm__brand-link" aria-label="Back to The Third Eye home">
          <strong>THE THIRD EYE</strong>
          <small>Science Briefing</small>
        </Link>
      </div>

      {/* Top 6-chapter clickable progress scrubber */}
      <nav className="sfilm__chapters" aria-label="Science Briefing chapters">
        {CHAPTERS.map((c, idx) => (
          <button
            key={c.id}
            type="button"
            className={`sfilm__chap ${idx === activeChap ? 'is-active' : idx < activeChap ? 'is-done' : ''}`}
            aria-current={idx === activeChap ? 'step' : undefined}
            onClick={() => jumpToChapter(idx)}
          >
            {c.label}
          </button>
        ))}
      </nav>

      {/* BEAT 1: THE SCIENTIFIC PROBLEM */}
      <section className="sfilm__panel sfilm__panel--1" aria-label="The scientific problem">
        <span className="sfilm__kicker">01 · The Scientific Problem</span>
        <Line k="s1a" text="Before you inspect real fire cases, here is the science behind The Third Eye." className="sfilm__line--big" />
        <div className="sfilm__viz" aria-hidden="true">
          <svg viewBox="0 0 640 128">
            <line x1="20" y1="30" x2="620" y2="30" stroke="rgba(229,217,188,0.1)" />
            <line x1="20" y1="64" x2="620" y2="64" stroke="rgba(229,217,188,0.1)" />
            <line x1="20" y1="98" x2="620" y2="98" stroke="rgba(229,217,188,0.22)" />
            <line x1="316" y1="12" x2="316" y2="108" stroke="#e5d9bc" strokeDasharray="3 5" opacity="0.65" />
            <text x="24" y="20" fill="#e5a43b" fontSize="12" fontWeight="600" fontFamily="Chakra Petch">MODIS AQUA (1 km · 2002–present)</text>
            <text x="328" y="20" fill="#8cc9cc" fontSize="12" fontWeight="600" fontFamily="Chakra Petch">VIIRS SNPP (375 m · raw handover)</text>
            <path
              className="sfilm__draw sfilm__draw--1"
              d="M24 54 L96 46 L176 58 L248 44 L316 50 L316 82 L392 78 L472 86 L550 74 L616 80"
              fill="none"
              stroke="#e5a43b"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="700"
            />
            <circle cx="316" cy="50" r="4" fill="#e5a43b" />
            <circle cx="316" cy="82" r="4" fill="#8cc9cc" />
            <text x="320" y="118" textAnchor="middle" fill="#f2a28d" fontSize="12" fontWeight="600" fontFamily="Chakra Petch">The switch alone can push the chart down (or up) — no change on the ground</text>
          </svg>
        </div>
        <Line k="s1b" text="When NASA wildfire records switch from MODIS Aqua to VIIRS, raw fire rates can drop or flip even when nothing changed on the ground." />
        <Line k="s1c" text="If an analyst publishes that raw handover, a sensor change becomes a false climate headline." />
      </section>

      {/* BEAT 2: CLEAR-SKY UNIT & COVERAGE RULE */}
      <section className="sfilm__panel sfilm__panel--2" aria-label="Clear-sky metric and missing-day governance">
        <span className="sfilm__kicker">02 · What We Built · Clear-Sky Unit &amp; Coverage Rule</span>
        <Line k="s2a" text="First, we measure fire per 1,000 clear, cloud-free land cell-days — never raw hotspot counts." className="sfilm__line--big" />
        <div className="sfilm__stats">
          <div className="sfilm__stat">
            <strong>R = 1000 · ΣD / ΣO</strong>
            <span>Fire cell-days per 1,000 clear land cell-days</span>
          </div>
          <div className="sfilm__stat sfilm__stat--teal">
            <strong>20 / 31 days</strong>
            <span>CA Jul 2024: 59.3% of the VIIRS–Aqua gap came from missing dates</span>
          </div>
          <div className="sfilm__stat sfilm__stat--ok">
            <strong>Zero-fill = Never</strong>
            <span>Incomplete months are withheld, never guessed</span>
          </div>
        </div>
        <Line k="s2b" text="Counting only clear sky keeps cloudy weeks from looking like zero fire." />
        <Line k="s2c" text="And when a satellite misses days — like 11 missing VIIRS days in California in July 2024 — we withhold the trend instead of guessing." />
      </section>

      {/* BEAT 3: METHOD & ORIGINALITY */}
      <section className="sfilm__panel sfilm__panel--3" aria-label="Method and originality">
        <span className="sfilm__kicker">03 · Method &amp; Originality · Residual AI + Abstention Gate</span>
        <Line k="s3a" text="Second, our originality is knowing both how to adjust — and when to stay silent." className="sfilm__line--big" />
        <div className="sfilm__viz" aria-hidden="true">
          <svg viewBox="0 0 640 152">
            <rect x="20" y="54" width="600" height="44" fill="rgba(229,164,59,0.14)" stroke="#e5a43b" strokeDasharray="4 4" />
            <text x="24" y="44" textAnchor="start" fill="#e5a43b" fontSize="11.5" fontWeight="600" fontFamily="Chakra Petch">
              UNCERTAINTY GATE ±(τ + σ) · WITHHOLD IF INSIDE BAND
            </text>
            <path
              className="sfilm__draw sfilm__draw--3"
              d="M36 116 L170 108 L285 78 L430 34 L604 30"
              fill="none"
              stroke="#8ee3b4"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray="700"
            />
            <line x1="285" y1="84" x2="285" y2="122" stroke="#e5a43b" strokeDasharray="2 3" opacity="0.7" />
            <circle cx="285" cy="78" r="5.5" fill="#e5a43b" />
            <text x="285" y="138" textAnchor="middle" fill="#f4c678" fontSize="11.5" fontWeight="600" fontFamily="Chakra Petch">
              Inside band → withheld (0 false claims)
            </text>
            <circle cx="430" cy="34" r="5.5" fill="#8ee3b4" />
            <text x="442" y="20" textAnchor="start" fill="#8ee3b4" fontSize="12" fontWeight="600" fontFamily="Chakra Petch">
              Clears gate → publishable
            </text>
          </svg>
        </div>
        <Line k="s3b" text="A local Ridge Residual AI maps VIIRS onto the MODIS Aqua scale using only historical 2016–2018 overlap." />
        <Line k="s3c" text="Then an out-of-fold uncertainty gate refuses any directional claim that could still flip inside calibration error." />
      </section>

      {/* BEAT 4: HOW WE TESTED IT (PUBLIC + SEALED HOLDOUT) */}
      <section className="sfilm__panel sfilm__panel--4" aria-label="Evaluation and sealed holdout proof">
        <span className="sfilm__kicker">04 · Strict Evaluation · Public Benchmark &amp; Sealed 2020–2021 Holdout</span>
        <Line k="s4a" text="Third, we separated training, open testing, and a sealed 2020–2021 holdout opened only once." className="sfilm__line--big" />
        <div className="sfilm__stats">
          <div className="sfilm__stat sfilm__stat--ok">
            <strong>38 claims · 0 wrong</strong>
            <span>72 open months · 34 withheld (10 were real trends)</span>
          </div>
          <div className="sfilm__stat sfilm__stat--ok">
            <strong>25 claims · 0 wrong</strong>
            <span>Sealed 2020–2021 (46 months) · 0 unsupported</span>
          </div>
          <div className="sfilm__stat sfilm__stat--teal">
            <strong>−10.3% MAE</strong>
            <span>Sealed rate error vs. single-factor a_H</span>
          </div>
        </div>
        <Line k="s4b" text="Across 72 public months in California and British Columbia, Residual AI issued 38 directional claims with zero wrong directions and withheld 34." />
        <Line k="s4c" text="On the sealed 46-month holdout, it issued 25 claims — all 25 correct, zero unsupported, and 10.3% lower rate error." />
      </section>

      {/* BEAT 5: GLOBAL SCOPE & HONEST LIMITS */}
      <section className="sfilm__panel sfilm__panel--5" aria-label="Global scope and honest limits">
        <span className="sfilm__kicker">05 · Beyond Two Regions · 62 Live Cities &amp; Honest Limits</span>
        <Line k="s5a" text="Fourth, we never copy one region’s calibration factor onto another place." className="sfilm__line--big" />
        <div className="sfilm__stats">
          <div className="sfilm__stat sfilm__stat--teal">
            <strong>41 calibrated cities</strong>
            <span>34 US + 7 Morocco · each on its own 2016–2018 overlap</span>
          </div>
          <div className="sfilm__stat">
            <strong>21 raw-only cities</strong>
            <span>7 US + 14 Morocco · too few overlap fires, no transfer</span>
          </div>
          <div className="sfilm__stat">
            <strong>Australia: 22 of 48</strong>
            <span>Months eligible · below the preregistered minimum of 24</span>
          </div>
        </div>
        <Line k="s5b" text="We extracted 62 cities from NASA archives in the United States and Morocco — 41 had enough overlap to calibrate locally, and 21 stay raw-only." />
        <Line k="s5c" text="And in our Northern Australia savanna pilot, only 22 of 48 months passed coverage — below our preregistered 24-month gate — so its scores remain honestly closed." />
      </section>

      {/* BEAT 6: FINALE */}
      <section className="sfilm__panel sfilm__panel--6 sfilm__panel--finale" aria-label="Enter the workbench">
        <span className="sfilm__kicker">06 · Ready to Explore</span>
        <Line k="s6a" text="Now you are ready to test the evidence yourself." className="sfilm__line--big" />
        <Line k="s6b" text="Step into Fire Cases to audit real months with Professor Orez, or open the Research Lab to explore live maps and calendars." />
        <h1 className="sfilm__title notranslate" aria-label="THE THIRD EYE" translate="no">
          {Array.from('THE THIRD EYE').map((c, i) => (
            <span key={i} className="ch" aria-hidden="true">
              {c === ' ' ? '\u00A0' : c}
            </span>
          ))}
        </h1>
        <div className="sfilm__ctas">
          <button type="button" className="sfilm__cta sfilm__cta--primary" onClick={() => navigate('/mission?view=case')}>
            Enter Fire Cases →
          </button>
          <button type="button" className="sfilm__cta" onClick={() => navigate('/lab')}>
            Open Research Lab &amp; Maps →
          </button>
          <button type="button" className="sfilm__cta" onClick={() => jumpToChapter(0)}>
            Replay Film
          </button>
        </div>
      </section>

      {/* Cinema playback controls */}
      <div className="sfilm__controls">
        <button type="button" onClick={previous} title="Previous chapter">Previous</button>
        <button type="button" onClick={togglePlay} aria-pressed={!playing} aria-keyshortcuts="Space" title="Space">
          {playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" onClick={next}>Next</button>
        <button
          type="button"
          onClick={toggleSound}
          aria-pressed={!sound.muted && !sound.blocked}
          aria-keyshortcuts="M"
          title="Press M to toggle voice and music"
        >
          <SoundIcon on={!sound.muted && !sound.blocked} />
          <span>{sound.blocked ? 'Turn sound on' : sound.muted ? 'Sound off' : 'Sound on'}</span>
        </button>
        {!done && (
          <button type="button" className="is-strong" onClick={skipToNext} aria-keyshortcuts="Escape">
            Skip <kbd>Esc</kbd>
          </button>
        )}
        <span className="sfilm__voice">Neural narration &amp; ambient score</span>
      </div>
    </div>
  )
}
