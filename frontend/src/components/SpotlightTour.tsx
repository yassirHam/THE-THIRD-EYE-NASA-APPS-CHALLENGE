import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './spotlight-tour.css'

export interface TourStep {
  id: string
  /** CSS selector for the live DOM element to spotlight (falls back to centered card if omitted/missing). */
  selector?: string
  title: string
  body: string
  actionHint?: string
  /** If true, clicking the highlighted target element itself advances to the next step. */
  advanceOnTargetClick?: boolean
}

export interface SpotlightTourProps {
  tourKey: string
  steps: TourStep[]
  /** Whether the page content is ready to measure (e.g. data loaded). */
  ready?: boolean
  /** External trigger counter — increment to replay the tour on demand. */
  replayNonce: number
  onFinish?: () => void
}

interface BoxRect {
  top: number
  left: number
  width: number
  height: number
}

function storageKeyFor(tourKey: string): string {
  return `the-third-eye-tour-seen-${tourKey}-v1`
}

const seenWithoutStorage = new Set<string>()

export function hasSeenTour(tourKey: string): boolean {
  if (seenWithoutStorage.has(tourKey)) return true
  try {
    return localStorage.getItem(storageKeyFor(tourKey)) === '1'
  } catch {
    return false
  }
}

export function markTourSeen(tourKey: string): void {
  try {
    localStorage.setItem(storageKeyFor(tourKey), '1')
  } catch {
    seenWithoutStorage.add(tourKey)
  }
}

export default function SpotlightTour({
  tourKey,
  steps,
  ready = true,
  replayNonce,
  onFinish,
  autoOpen = true,
}: SpotlightTourProps & { autoOpen?: boolean }) {
  const [open, setOpen] = useState(false)
  const [stepIdx, setStepIdx] = useState(0)
  const [rect, setRect] = useState<BoxRect | null>(null)
  const lastReplay = useRef(0)

  // A deep link may start on a tab without a tour. Wait for the first eligible view.
  useEffect(() => {
    if (!ready || steps.length === 0) return
    const replay = replayNonce !== lastReplay.current
    if (!replay && (!autoOpen || hasSeenTour(tourKey))) return
    lastReplay.current = replayNonce
    setStepIdx(0)
    setOpen(true)
  }, [autoOpen, ready, replayNonce, steps.length, tourKey])

  // Remember the visit even if the visitor leaves before finishing or skipping.
  useEffect(() => {
    if (open && steps.length > 0) markTourSeen(tourKey)
  }, [open, steps.length, tourKey])

  // Close automatically if the user navigates to a tab/view that has no tour steps
  useEffect(() => {
    if (open && steps.length === 0) {
      setOpen(false)
    }
  }, [open, steps.length])

  const closeTour = useCallback(() => {
    setOpen(false)
    onFinish?.()
  }, [onFinish])

  const nextStep = useCallback(() => {
    if (stepIdx + 1 >= steps.length) {
      closeTour()
    } else {
      setStepIdx((i) => i + 1)
    }
  }, [closeTour, stepIdx, steps.length])

  const prevStep = useCallback(() => {
    setStepIdx((i) => Math.max(0, i - 1))
  }, [])

  const currentStep = steps[Math.min(stepIdx, Math.max(0, steps.length - 1))]

  // Measure target element & keep spotlight synced on scroll / resize
  const measure = useCallback(() => {
    if (!open || !currentStep?.selector) {
      setRect(null)
      return
    }
    const el = document.querySelector<HTMLElement>(currentStep.selector)
    if (!el) {
      setRect(null)
      return
    }
    const r = el.getBoundingClientRect()
    if (r.width === 0 && r.height === 0) {
      setRect(null)
      return
    }
    setRect({
      top: r.top,
      left: r.left,
      width: r.width,
      height: r.height,
    })
  }, [currentStep?.selector, open])

  // Scroll highlighted element smoothly into view when step changes
  useLayoutEffect(() => {
    if (!open) return
    if (currentStep?.selector) {
      const el = document.querySelector<HTMLElement>(currentStep.selector)
      if (el) {
        const r = el.getBoundingClientRect()
        const isTall = r.height > window.innerHeight * 0.65
        const outOfView = r.top < 76 || (!isTall && r.bottom > window.innerHeight - 80)
        if (outOfView) {
          el.scrollIntoView({ behavior: 'smooth', block: isTall ? 'start' : 'center', inline: 'nearest' })
        }
      }
    }
    measure()
    const raf = window.requestAnimationFrame(measure)
    const timer = window.setTimeout(measure, 280)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(timer)
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [currentStep?.selector, measure, open, stepIdx])

  // Optional: clicking the real highlighted target advances the tutorial
  useEffect(() => {
    if (!open || !currentStep?.selector || !currentStep.advanceOnTargetClick) return
    const el = document.querySelector<HTMLElement>(currentStep.selector)
    if (!el) return
    const onClick = () => {
      window.setTimeout(() => nextStep(), 180)
    }
    el.addEventListener('click', onClick, { capture: true })
    return () => el.removeEventListener('click', onClick, { capture: true })
  }, [currentStep?.advanceOnTargetClick, currentStep?.selector, nextStep, open])

  // Keyboard shortcuts: Escape to skip all, Left/Right arrows to navigate
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeTour()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        nextStep()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        prevStep()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeTour, nextStep, open, prevStep])

  if (!open || !currentStep) return null

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  const pad = 8
  const cardW = Math.min(468, vw - 24)
  const estCardH = 350

  // Compute smart non-overlapping placement for the coachmark card
  let cardTop = Math.max(16, (vh - estCardH) / 2)
  let cardLeft = Math.max(12, (vw - cardW) / 2)
  let placement: 'bottom' | 'top' | 'right' | 'left' | 'center' = 'center'

  if (rect) {
    const spaceBelow = vh - (rect.top + rect.height + pad)
    const spaceAbove = rect.top - pad
    const spaceRight = vw - (rect.left + rect.width + pad)
    const spaceLeft = rect.left - pad

    if (spaceBelow >= estCardH + 18) {
      placement = 'bottom'
      cardTop = rect.top + rect.height + pad + 14
      cardLeft = Math.max(12, Math.min(vw - cardW - 12, rect.left + rect.width / 2 - cardW / 2))
    } else if (spaceAbove >= estCardH + 18) {
      placement = 'top'
      cardTop = Math.max(12, rect.top - pad - estCardH - 14)
      cardLeft = Math.max(12, Math.min(vw - cardW - 12, rect.left + rect.width / 2 - cardW / 2))
    } else if (spaceRight >= cardW + 22) {
      placement = 'right'
      cardLeft = rect.left + rect.width + pad + 14
      cardTop = Math.max(12, Math.min(vh - estCardH - 12, rect.top + rect.height / 2 - estCardH / 2))
    } else if (spaceLeft >= cardW + 22) {
      placement = 'left'
      cardLeft = Math.max(12, rect.left - pad - cardW - 14)
      cardTop = Math.max(12, Math.min(vh - estCardH - 12, rect.top + rect.height / 2 - estCardH / 2))
    } else {
      placement = 'bottom'
      cardTop = Math.max(12, Math.min(vh - estCardH - 12, rect.top + rect.height + 12))
      cardLeft = Math.max(12, Math.min(vw - cardW - 12, rect.left))
    }
  }

  const isLast = stepIdx + 1 >= steps.length

  return createPortal(
    <div className="stour" role="dialog" aria-modal="false" aria-label={`Interactive walkthrough: ${currentStep.title}`}>
      {/* Non-blocking dimming cutout around the live target so users can click right through */}
      {rect ? (() => {
        const clampedTop = Math.max(4, rect.top - pad)
        const clampedLeft = Math.max(4, rect.left - pad)
        const clampedBottom = Math.min(vh - 4, rect.top + rect.height + pad)
        const clampedRight = Math.min(vw - 4, rect.left + rect.width + pad)
        return (
          <div
            className="stour__spotlight"
            style={{
              top: clampedTop,
              left: clampedLeft,
              width: Math.max(24, clampedRight - clampedLeft),
              height: Math.max(24, clampedBottom - clampedTop),
            }}
            aria-hidden="true"
          >
            <span className="stour__pulse" />
          </div>
        )
      })() : (
        <div className="stour__backdrop" aria-hidden="true" />
      )}

      {/* Coachmark card positioned beside/above/below the spotlight */}
      <div
        className={`stour__card stour__card--${placement}`}
        style={{
          top: cardTop,
          left: cardLeft,
          width: cardW,
        }}
      >
        <div className="stour__head">
          <div className="stour__meta">
            <span className="stour__badge">Quick Tour · {stepIdx + 1} / {steps.length}</span>
            <div className="stour__pips" aria-hidden="true">
              {steps.map((s, i) => (
                <span
                  key={s.id}
                  className={`stour__pip ${i < stepIdx ? 'is-done' : i === stepIdx ? 'is-now' : ''}`}
                />
              ))}
            </div>
          </div>
          <button
            type="button"
            className="stour__close"
            onClick={closeTour}
            title="Skip entire tour (Esc)"
          >
            Skip tour ×
          </button>
        </div>

        <h3 className="stour__title">{currentStep.title}</h3>
        <p className="stour__body">{currentStep.body}</p>
        {currentStep.actionHint && (
          <p className="stour__hint">{currentStep.actionHint}</p>
        )}

        <div className="stour__actions">
          <div className="stour__left">
            {stepIdx > 0 && (
              <button type="button" className="stour__btn stour__btn--ghost" onClick={prevStep}>
                ← Back
              </button>
            )}
            {!isLast && (
              <button type="button" className="stour__btn stour__btn--quiet" onClick={nextStep}>
                Skip step
              </button>
            )}
          </div>
          <button type="button" className="stour__btn stour__btn--primary" onClick={nextStep}>
            {isLast ? 'Start exploring ✓' : 'Next →'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
