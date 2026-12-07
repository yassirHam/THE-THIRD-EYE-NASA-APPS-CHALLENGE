import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { prefersReducedMotion } from '../lib/random'
import type { ProfessorMood } from '../story/Professor'
import './orez-guide.css'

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
    <div className="orez-modeswitch" role="group" aria-label={label}>
      <button
        type="button"
        className={`orez-modeswitch__btn ${mode === 'guided' ? 'is-active' : ''}`}
        aria-pressed={mode === 'guided'}
        onClick={() => onChange('guided')}
      >
        Guided
      </button>
      <button
        type="button"
        className={`orez-modeswitch__btn ${mode === 'expert' ? 'is-active' : ''}`}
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
    <div className="orez-why">
      <button
        type="button"
        className="orez-why__trigger"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden="true">{open ? '▾' : '▸'}</span> {buttonLabel}
      </button>
      {open && (
        <div className="orez-why__body" role="region" aria-label="Underlying scientific details">
          <p className="orez-why__summary">{summary}</p>
          <dl className="orez-why__grid">
            {details.map((item) => (
              <div key={item.label}>
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
          {note && <p className="orez-why__note">{note}</p>}
        </div>
      )}
    </div>
  )
}

export interface OrezGuideProps {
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
  /** data-tour id for the primary button, so the spotlight tour and tests can find the single Next. */
  primaryTour?: string
}

export default function OrezGuide({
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
  primaryTour,
}: OrezGuideProps) {
  const [reduced] = useState(prefersReducedMotion)

  if (paused) {
    return (
      <aside className="orez-bar" aria-label="Professor Orez guide paused">
        <div className="orez-bar__copy">
          <span className="orez-bar__badge">Professor Orez · Hidden</span>
          <span>
            Step {step} of {totalSteps}: <strong>{stepTitle}</strong>
          </span>
        </div>
        <div className="orez-bar__actions">
          {primaryAction && (
            <button type="button" className="chip" onClick={primaryAction.onClick} data-tour={primaryTour}>
              {primaryAction.label}
            </button>
          )}
          <button type="button" className="chip chip--quiet" onClick={onTogglePause}>
            Show guide
          </button>
        </div>
      </aside>
    )
  }

  const avatarEl = (
    <div className="orez-card__avatar">
      <Suspense fallback={<div className="orez-avatar-fallback" aria-hidden="true"><span>OR</span></div>}>
        <Professor mood={mood} paused={reduced} />
      </Suspense>
    </div>
  )

  const progressPips = (
    <div className="orez-card__progress" role="img" aria-label={`Step ${step} of ${totalSteps}`}>
      {Array.from({ length: totalSteps }, (_, i) => (
        <span
          key={i}
          className={`orez-card__pip ${i + 1 < step ? 'is-done' : i + 1 === step ? 'is-now' : ''}`}
        />
      ))}
    </div>
  )

  if (layout === 'rail') {
    return (
      <aside className="orez-card orez-card--rail" aria-label="Professor Orez guided walkthrough">
        <div className="orez-card__header">
          {avatarEl}
          <div className="orez-card__header-meta">
            <span className="orez-card__speaker">Professor Orez</span>
            <span className="orez-card__step">
              Step {step} of {totalSteps} · {stepTitle}
            </span>
            {progressPips}
          </div>
        </div>

        <div className="orez-card__content">
          {fromStoryNote && <p className="orez-card__storynote">{fromStoryNote}</p>}

          <p className="orez-card__question">
            <span className="orez-card__qlabel">Question:</span> {question}
          </p>

          <div className="orez-card__speech" aria-live="polite">
            {lines.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>

          {extra}

          {/* One clear next action. Everything else is a quiet text link so the eye never has to choose. */}
          <div className="orez-card__actions">
            {primaryAction && (
              <button
                type="button"
                className="orez-btn orez-btn--primary"
                disabled={primaryAction.disabled}
                onClick={primaryAction.onClick}
                data-tour={primaryTour}
              >
                {primaryAction.label}
              </button>
            )}
            <div className="orez-card__links">
              {canGoBack && (
                <button type="button" className="orez-link" onClick={onBack}>
                  ← Back
                </button>
              )}
              {secondaryActions.map((act) => (
                <button key={act.label} type="button" className="orez-link" onClick={act.onClick}>
                  {act.label}
                </button>
              ))}
              <button type="button" className="orez-link orez-link--quiet" onClick={onTogglePause}>
                Hide guide
              </button>
            </div>
          </div>
        </div>
      </aside>
    )
  }

  return (
    <aside className="orez-card" aria-label="Professor Orez guided walkthrough">
      {avatarEl}

      <div className="orez-card__content">
        <div className="orez-card__top">
          <div className="orez-card__meta">
            <span className="orez-card__speaker">Professor Orez</span>
            <span className="orez-card__step">
              Step {step} of {totalSteps} · {stepTitle}
            </span>
          </div>
          {progressPips}
        </div>

        {fromStoryNote && <p className="orez-card__storynote">{fromStoryNote}</p>}

        <p className="orez-card__question">
          <span className="orez-card__qlabel">Question:</span> {question}
        </p>

        <div className="orez-card__speech" aria-live="polite">
          {lines.slice(0, 2).map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </div>

        {extra}

        <div className="orez-card__actions">
          {primaryAction && (
            <button
              type="button"
              className="orez-btn orez-btn--primary"
              disabled={primaryAction.disabled}
              onClick={primaryAction.onClick}
            >
              {primaryAction.label}
            </button>
          )}
          {canGoBack && (
            <button type="button" className="orez-btn orez-btn--ghost" onClick={onBack}>
              ← Back
            </button>
          )}
          {secondaryActions.map((act) => (
            <button key={act.label} type="button" className="orez-btn orez-btn--ghost" onClick={act.onClick}>
              {act.label}
            </button>
          ))}
          <button
            type="button"
            className="orez-btn orez-btn--quiet orez-btn--pause"
            onClick={onTogglePause}
          >
            Pause guide
          </button>
        </div>
      </div>
    </aside>
  )
}
