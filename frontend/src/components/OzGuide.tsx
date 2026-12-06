import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { prefersReducedMotion } from '../lib/random'
import type { ProfessorMood } from '../story/Professor'
import './oz-guide.css'

const Professor = lazy(() => import('../story/Professor'))

export type ExperienceMode = 'guided' | 'expert'

const MODE_STORAGE_KEY = 'the-third-eye-experience-mode'
const STORY_SESSION_KEY = 'the-third-eye-from-story'

export function markStoryVisited(): void {
  try {
    sessionStorage.setItem(STORY_SESSION_KEY, '1')
  } catch {
    // ignore storage restrictions
  }
}

export function arrivedFromStory(search: string): boolean {
  const params = new URLSearchParams(search)
  if (params.get('from') === 'story') {
    markStoryVisited()
    return true
  }
  try {
    return sessionStorage.getItem(STORY_SESSION_KEY) === '1'
  } catch {
    return false
  }
}

export function useExperienceMode(search: string): [ExperienceMode, (next: ExperienceMode) => void] {
  const [mode, setModeState] = useState<ExperienceMode>(() => {
    const params = new URLSearchParams(search)
    const urlMode = params.get('mode')
    if (urlMode === 'guided' || urlMode === 'expert') return urlMode
    try {
      const saved = localStorage.getItem(MODE_STORAGE_KEY)
      if (saved === 'guided' || saved === 'expert') return saved
    } catch {
      // ignore storage errors
    }
    return 'guided'
  })

  useEffect(() => {
    const params = new URLSearchParams(search)
    const urlMode = params.get('mode')
    if (urlMode === 'guided' || urlMode === 'expert') {
      setModeState(urlMode)
    }
  }, [search])

  const setMode = (next: ExperienceMode) => {
    setModeState(next)
    try {
      localStorage.setItem(MODE_STORAGE_KEY, next)
    } catch {
      // ignore storage errors
    }
  }

  return [mode, setMode]
}

export function ModeSwitch({
  mode,
  onChange,
  label = 'Interface view',
}: {
  mode: ExperienceMode
  onChange: (next: ExperienceMode) => void
  label?: string
}) {
  return (
    <div className="oz-modeswitch" role="group" aria-label={label}>
      <button
        type="button"
        className={`oz-modeswitch__btn ${mode === 'guided' ? 'is-active' : ''}`}
        aria-pressed={mode === 'guided'}
        onClick={() => onChange('guided')}
      >
        Guided
      </button>
      <button
        type="button"
        className={`oz-modeswitch__btn ${mode === 'expert' ? 'is-active' : ''}`}
        aria-pressed={mode === 'expert'}
        onClick={() => onChange('expert')}
      >
        Expert
      </button>
    </div>
  )
}

export interface WhyDetailItem {
  label: string
  value: string
}

export function WhyThisResult({
  summary,
  details,
  note,
  buttonLabel = 'Why this result?',
}: {
  summary: string
  details: WhyDetailItem[]
  note?: string
  buttonLabel?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="oz-why">
      <button
        type="button"
        className="oz-why__trigger"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden="true">{open ? '▾' : '▸'}</span> {buttonLabel}
      </button>
      {open && (
        <div className="oz-why__body" role="region" aria-label="Underlying scientific details">
          <p className="oz-why__summary">{summary}</p>
          <dl className="oz-why__grid">
            {details.map((item) => (
              <div key={item.label}>
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
          {note && <p className="oz-why__note">{note}</p>}
        </div>
      )}
    </div>
  )
}

export interface OzGuideProps {
  step: number
  totalSteps: number
  stepTitle: string
  question: string
  lines: string[]
  mood?: ProfessorMood
  layout?: 'rail' | 'banner'
  paused: boolean
  onTogglePause: () => void
  canGoBack: boolean
  onBack: () => void
  primaryAction?: { label: string; onClick: () => void; disabled?: boolean }
  secondaryActions?: Array<{ label: string; onClick: () => void }>
  fromStoryNote?: string | null
  extra?: ReactNode
}

export default function OzGuide({
  step,
  totalSteps,
  stepTitle,
  question,
  lines,
  mood = 'explaining',
  layout = 'rail',
  paused,
  onTogglePause,
  canGoBack,
  onBack,
  primaryAction,
  secondaryActions = [],
  fromStoryNote,
  extra,
}: OzGuideProps) {
  const [reduced] = useState(prefersReducedMotion)

  if (paused) {
    return (
      <aside className="oz-bar" aria-label="Professor Oz guide paused">
        <div className="oz-bar__copy">
          <span className="oz-bar__badge">Professor Oz · Paused</span>
          <span>
            Step {step} of {totalSteps}: <strong>{stepTitle}</strong>
          </span>
        </div>
        <div className="oz-bar__actions">
          <button type="button" className="chip" onClick={onTogglePause}>
            Resume guide (Step {step})
          </button>
        </div>
      </aside>
    )
  }

  const avatarEl = (
    <div className="oz-card__avatar">
      <Suspense fallback={<div className="oz-avatar-fallback" aria-hidden="true"><span>OZ</span></div>}>
        <Professor mood={mood} paused={reduced} />
      </Suspense>
    </div>
  )

  const progressPips = (
    <div className="oz-card__progress" aria-label={`Step ${step} of ${totalSteps}`}>
      {Array.from({ length: totalSteps }, (_, i) => (
        <span
          key={i}
          className={`oz-card__pip ${i + 1 < step ? 'is-done' : i + 1 === step ? 'is-now' : ''}`}
        />
      ))}
    </div>
  )

  if (layout === 'rail') {
    return (
      <aside className="oz-card oz-card--rail" aria-label="Professor Oz guided walkthrough">
        <div className="oz-card__header">
          {avatarEl}
          <div className="oz-card__header-meta">
            <span className="oz-card__speaker">Professor Oz</span>
            <span className="oz-card__step">
              Step {step} of {totalSteps} · {stepTitle}
            </span>
            {progressPips}
          </div>
        </div>

        <div className="oz-card__content">
          {fromStoryNote && <p className="oz-card__storynote">{fromStoryNote}</p>}

          <p className="oz-card__question">
            <span className="oz-card__qlabel">Question:</span> {question}
          </p>

          <div className="oz-card__speech" aria-live="polite">
            {lines.slice(0, 2).map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>

          {extra}

          <div className="oz-card__actions">
            {primaryAction && (
              <button
                type="button"
                className="oz-btn oz-btn--primary"
                disabled={primaryAction.disabled}
                onClick={primaryAction.onClick}
              >
                {primaryAction.label}
              </button>
            )}
            <div className="oz-card__subactions">
              {canGoBack && (
                <button type="button" className="oz-btn oz-btn--ghost" onClick={onBack}>
                  ← Back
                </button>
              )}
              {secondaryActions.map((act) => (
                <button key={act.label} type="button" className="oz-btn oz-btn--ghost" onClick={act.onClick}>
                  {act.label}
                </button>
              ))}
              <button
                type="button"
                className="oz-btn oz-btn--quiet oz-btn--pause"
                onClick={onTogglePause}
              >
                Pause guide
              </button>
            </div>
          </div>
        </div>
      </aside>
    )
  }

  return (
    <aside className="oz-card" aria-label="Professor Oz guided walkthrough">
      {avatarEl}

      <div className="oz-card__content">
        <div className="oz-card__top">
          <div className="oz-card__meta">
            <span className="oz-card__speaker">Professor Oz</span>
            <span className="oz-card__step">
              Step {step} of {totalSteps} · {stepTitle}
            </span>
          </div>
          {progressPips}
        </div>

        {fromStoryNote && <p className="oz-card__storynote">{fromStoryNote}</p>}

        <p className="oz-card__question">
          <span className="oz-card__qlabel">Question:</span> {question}
        </p>

        <div className="oz-card__speech" aria-live="polite">
          {lines.slice(0, 2).map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </div>

        {extra}

        <div className="oz-card__actions">
          {primaryAction && (
            <button
              type="button"
              className="oz-btn oz-btn--primary"
              disabled={primaryAction.disabled}
              onClick={primaryAction.onClick}
            >
              {primaryAction.label}
            </button>
          )}
          {canGoBack && (
            <button type="button" className="oz-btn oz-btn--ghost" onClick={onBack}>
              ← Back
            </button>
          )}
          {secondaryActions.map((act) => (
            <button key={act.label} type="button" className="oz-btn oz-btn--ghost" onClick={act.onClick}>
              {act.label}
            </button>
          ))}
          <button
            type="button"
            className="oz-btn oz-btn--quiet oz-btn--pause"
            onClick={onTogglePause}
          >
            Pause guide
          </button>
        </div>
      </div>
    </aside>
  )
}
