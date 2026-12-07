import { useMemo, useState } from 'react'
import OrezGuide, { WhyThisResult, type WhyDetailItem } from '../components/OrezGuide'
import type { ProfessorMood } from '../story/Professor'
import { SENSOR_LABEL, type AreaView, type CalendarEntry, type Sensor } from './model'
import { cellState, formatValue, highest, tally } from './view'

export type LabExperimentId = 'sensor-eye' | 'time-step' | 'region-shift'

const EXPERIMENT_ORDER: LabExperimentId[] = ['sensor-eye', 'time-step', 'region-shift']

function meanObserved(entries: CalendarEntry[]): number | null {
  const vals = entries
    .filter((e) => cellState(e) === 'value' && typeof e.value === 'number')
    .map((e) => e.value as number)
  if (!vals.length) return null
  return vals.reduce((a, b) => a + b, 0) / vals.length
}

function SameScaleMiniChart({
  title,
  tag,
  entries,
  sharedMax,
  sensorTone,
  highlighted = false,
}: {
  title: string
  tag: string
  entries: CalendarEntry[]
  sharedMax: number
  sensorTone: Sensor
  highlighted?: boolean
}) {
  const counts = tally(entries)
  const top = highest(entries)
  const mean = meanObserved(entries)
  const firstLabel = entries[0]?.period ?? ''
  const lastLabel = entries[entries.length - 1]?.period ?? ''
  const [hovered, setHovered] = useState<CalendarEntry | null>(null)
  const activeEntry = hovered ?? top ?? null

  return (
    <section className={`orez-labpanel ${highlighted ? 'orez-labpanel--updated' : ''}`} aria-label={`${tag}: ${title}`}>
      <div className="orez-labpanel__head">
        <h3>{title}</h3>
        <span className="orez-labpanel__tag">{tag}</span>
      </div>

      <div className="orez-samechart">
        <div className="orez-samechart__scale">
          <span>Shared scale max: {formatValue(sharedMax)}</span>
          <span className="orez-samechart__readout" aria-live="polite">
            {activeEntry
              ? `${hovered ? 'Inspecting' : 'Peak'} · ${activeEntry.label}: ${
                  cellState(activeEntry) === 'value' && typeof activeEntry.value === 'number'
                    ? formatValue(activeEntry.value)
                    : cellState(activeEntry)
                }`
              : 'Hover or focus a bar to inspect'}
          </span>
        </div>
        <div
          className="orez-samechart__bars"
          role="img"
          aria-label={`${title} bar chart on shared 0 to ${formatValue(sharedMax)} scale`}
          onMouseLeave={() => setHovered(null)}
        >
          {entries.map((entry) => {
            const st = cellState(entry)
            const isPeak = top?.period === entry.period && st === 'value'
            const hPct =
              st === 'value' && typeof entry.value === 'number'
                ? Math.max(3, Math.min(100, (entry.value / Math.max(sharedMax, 0.01)) * 100))
                : 0
            return (
              <span
                key={entry.period}
                className="orez-samechart__slot"
                tabIndex={0}
                title={`${entry.label}: ${st === 'value' && typeof entry.value === 'number' ? formatValue(entry.value) : st}`}
                onMouseEnter={() => setHovered(entry)}
                onFocus={() => setHovered(entry)}
                onBlur={() => setHovered(null)}
              >
                {st === 'sealed' ? (
                  <span className="orez-samechart__bar orez-samechart__bar--sealed" />
                ) : st === 'value' ? (
                  <span
                    className={`orez-samechart__bar ${sensorTone === 'VIIRS' ? 'orez-samechart__bar--viirs' : ''} ${isPeak ? 'orez-samechart__bar--peak' : ''}`}
                    style={{ height: `${hPct.toFixed(1)}%` }}
                  />
                ) : (
                  <span className="orez-samechart__bar orez-samechart__bar--missing" />
                )}
              </span>
            )
          })}
        </div>
        <div className="orez-samechart__scale">
          <span>{firstLabel}</span>
          <span>Hatched = 2020–2021 sealed · Dashed = partial/missing</span>
          <span>{lastLabel}</span>
        </div>
      </div>

      <dl className="ms__kv">
        <div>
          <dt>Peak observed</dt>
          <dd>{top ? <><strong>{formatValue(top.value as number)}</strong> ({top.label})</> : 'None'}</dd>
        </div>
        <div>
          <dt>Mean observed</dt>
          <dd>{mean !== null ? formatValue(mean) : '—'}</dd>
        </div>
        <div>
          <dt>Observed / partial</dt>
          <dd>{counts.observed} complete · {counts.partial} partial</dd>
        </div>
      </dl>
    </section>
  )
}

export interface GuidedLabProps {
  areas: AreaView[]
  areaId: string
  sensor: Sensor
  view: 'month' | 'week'
  fromStory: boolean
  experimentId: LabExperimentId
  onSelectExperiment: (id: LabExperimentId) => void
  step: number
  onStepChange: (next: number) => void
  paused: boolean
  onTogglePause: () => void
  onPickArea: (id: string) => void
  onSwitchSensor: (next: Sensor) => void
  onSwitchView: (next: 'month' | 'week') => void
  onOpenFullLab: () => void
}

export default function GuidedLab({
  areas,
  areaId,
  sensor,
  view,
  fromStory,
  experimentId,
  onSelectExperiment,
  step,
  onStepChange,
  paused,
  onTogglePause,
  onPickArea,
  onSwitchSensor,
  onSwitchView,
  onOpenFullLab,
}: GuidedLabProps) {
  const caArea = areas.find((a) => /california/i.test(a.name)) ?? areas[0]
  const bcArea = areas.find((a) => /british columbia/i.test(a.name)) ?? areas[1] ?? areas[0]

  const expMeta = useMemo(() => {
    if (!caArea) return null
    if (experimentId === 'sensor-eye') {
      const orig = caArea.entries.filter((e) => e.sensor === 'MODIS' && e.resolution === 'month')
      const upd = caArea.entries.filter((e) => e.sensor === 'VIIRS' && e.resolution === 'month')
      return {
        id: experimentId,
        question: `How does ${caArea.name}’s fire record change when we switch only the satellite sensor?`,
        startLine1: `Right now you’re looking at ${caArea.name} through MODIS Aqua (1 km), where the peak month reaches ${formatValue((highest(orig)?.value as number) ?? 0)}.`,
        startLine2: 'Let’s change only the satellite sensor and hold the land and years constant.',
        controlTitle: 'satellite control',
        controlExplain1: 'Switch the sensor below from MODIS Aqua (1 km) to VIIRS (375 m).',
        controlExplain2: 'Same California land and calendar years — only the satellite eye changes.',
        changeActionLabel: 'Switch to VIIRS · 375 m',
        origTitle: `${caArea.name} · ${SENSOR_LABEL.MODIS}`,
        updTitle: `${caArea.name} · ${SENSOR_LABEL.VIIRS}`,
        origSensor: 'MODIS' as Sensor,
        updSensor: 'VIIRS' as Sensor,
        origEntries: orig,
        updEntries: upd,
        applyStart: () => {
          onPickArea(caArea.id)
          onSwitchSensor('MODIS')
          onSwitchView('month')
        },
        applyChange: () => {
          onPickArea(caArea.id)
          onSwitchSensor('VIIRS')
          onSwitchView('month')
        },
      }
    }

    if (experimentId === 'time-step') {
      const orig = caArea.entries.filter((e) => e.sensor === 'MODIS' && e.resolution === 'month')
      const upd = caArea.entries.filter((e) => e.sensor === 'MODIS' && e.resolution === 'week')
      return {
        id: experimentId,
        question: `How does ${caArea.name}’s fire curve change when we switch from Monthly to Weekly?`,
        startLine1: `Monthly averages smooth ${caArea.name}’s MODIS Aqua peak down to ${formatValue((highest(orig)?.value as number) ?? 0)}.`,
        startLine2: 'Let’s change only the time step to Weekly while keeping the exact same satellite and region.',
        controlTitle: 'time-step control',
        controlExplain1: 'Switch the time step below from Monthly to Weekly.',
        controlExplain2: 'Same California land and same MODIS Aqua eye — only the time window narrows.',
        changeActionLabel: 'Switch to Weekly',
        origTitle: `${caArea.name} · MODIS Aqua (Monthly)`,
        updTitle: `${caArea.name} · MODIS Aqua (Weekly)`,
        origSensor: 'MODIS' as Sensor,
        updSensor: 'MODIS' as Sensor,
        origEntries: orig,
        updEntries: upd,
        applyStart: () => {
          onPickArea(caArea.id)
          onSwitchSensor('MODIS')
          onSwitchView('month')
        },
        applyChange: () => {
          onPickArea(caArea.id)
          onSwitchSensor('MODIS')
          onSwitchView('week')
        },
      }
    }

    // region-shift
    const orig = caArea.entries.filter((e) => e.sensor === 'MODIS' && e.resolution === 'month')
    const upd = bcArea.entries.filter((e) => e.sensor === 'MODIS' && e.resolution === 'month')
    return {
      id: experimentId,
      question: `How does the fire pattern change when we switch only the region (${caArea.name} → ${bcArea.name})?`,
      startLine1: `In ${caArea.name}, MODIS Aqua peaks at ${formatValue((highest(orig)?.value as number) ?? 0)} across monthly fire seasons.`,
      startLine2: `Let’s switch only the region to ${bcArea.name} on the same satellite and vertical scale.`,
      controlTitle: 'region control',
      controlExplain1: `Switch the region below from ${caArea.name} to ${bcArea.name}.`,
      controlExplain2: 'Same MODIS Aqua sensor and monthly calendar — only the landscape changes.',
      changeActionLabel: `Switch region to ${bcArea.name}`,
      origTitle: `${caArea.name} · MODIS Aqua (Monthly)`,
      updTitle: `${bcArea.name} · MODIS Aqua (Monthly)`,
      origSensor: 'MODIS' as Sensor,
      updSensor: 'MODIS' as Sensor,
      origEntries: orig,
      updEntries: upd,
      applyStart: () => {
        onPickArea(caArea.id)
        onSwitchSensor('MODIS')
        onSwitchView('month')
      },
      applyChange: () => {
        onPickArea(bcArea.id)
        onSwitchSensor('MODIS')
        onSwitchView('month')
      },
    }
  }, [bcArea, caArea, experimentId, onPickArea, onSwitchSensor, onSwitchView])

  if (!expMeta) {
    return (
      <section className="ms__card">
        <p className="ms__sub">Loading Lab calendars…</p>
      </section>
    )
  }

  const origTop = highest(expMeta.origEntries)
  const updTop = highest(expMeta.updEntries)
  const origPeak = (origTop?.value as number) ?? 0
  const updPeak = (updTop?.value as number) ?? 0
  const sharedMax = Math.max(origPeak, updPeak, 0.05)
  const origCounts = tally(expMeta.origEntries)
  const updCounts = tally(expMeta.updEntries)
  const origMean = meanObserved(expMeta.origEntries)
  const updMean = meanObserved(expMeta.updEntries)

  const conclusions = useMemo(() => {
    if (experimentId === 'sensor-eye') {
      const ratio = updPeak > 0 ? (origPeak / updPeak).toFixed(2) : '—'
      return {
        oz1: `Switching from MODIS Aqua to VIIRS lowered the peak bar from ${formatValue(origPeak)} to ${formatValue(updPeak)} (${ratio}× ratio) on the exact same vertical scale.`,
        oz2: 'Because raw values shift with the sensor eye, you must calibrate before comparing across a satellite handover.',
        changed: `Peak rate shifted from ${formatValue(origPeak)} (${origTop?.label ?? '—'}) to ${formatValue(updPeak)} (${updTop?.label ?? '—'}); partial/incomplete periods changed from ${origCounts.partial} to ${updCounts.partial}.`,
        same: `Same ${caArea?.name} footprint, same late-summer fire timing, and the same hatched 2020–2021 sealed holdout window.`,
        conclude: 'Never plot or compare raw MODIS and VIIRS fire rates as one unbroken line — sensor-level scaling and coverage checks are required first.',
      }
    }
    if (experimentId === 'time-step') {
      return {
        oz1: `Switching from Monthly to Weekly raised the visible peak from ${formatValue(origPeak)} to ${formatValue(updPeak)} on the exact same scale.`,
        oz2: 'Short intense burn weeks stand out sharply, while monthly averages smooth those spikes across calmer days.',
        changed: `Peak observed intensity rose from ${formatValue(origPeak)} (${origTop?.label ?? '—'}) to ${formatValue(updPeak)} (${updTop?.label ?? '—'}) across ${updCounts.observed} observed weeks.`,
        same: `Same ${caArea?.name} land, same MODIS Aqua (1 km) sensor, and the same multi-year fire seasons and 2020–2021 sealed window.`,
        conclude: 'Monthly calendars reveal broad seasonal trends, while weekly calendars expose short acute wildfire surges.',
      }
    }
    return {
      oz1: `Switching from ${caArea?.name} to ${bcArea?.name} changed the peak from ${formatValue(origPeak)} to ${formatValue(updPeak)} on the shared scale.`,
      oz2: 'Different fire regimes behave differently, which is why cross-sensor calibration is fitted separately per region.',
      changed: `Peak monthly rate shifted from ${formatValue(origPeak)} (${caArea?.name}) to ${formatValue(updPeak)} (${bcArea?.name}), with mean observed rate ${origMean !== null ? formatValue(origMean) : '—'} vs. ${updMean !== null ? formatValue(updMean) : '—'}.`,
      same: 'Same MODIS Aqua (1 km) instrument, same clear-sky denominator unit, and the same 2020–2021 sealed evaluation window.',
      conclude: 'A calibration factor fitted in one region cannot be blindly copied to another region or uncalibrated city.',
    }
  }, [bcArea?.name, caArea?.name, experimentId, origCounts.partial, origMean, origPeak, origTop?.label, updCounts.observed, updCounts.partial, updMean, updPeak, updTop?.label])

  const whyDetails: WhyDetailItem[] = [
    { label: 'Original series', value: `${expMeta.origTitle} (${origCounts.observed} observed · ${origCounts.partial} partial · peak ${formatValue(origPeak)})` },
    { label: 'Updated series', value: `${expMeta.updTitle} (${updCounts.observed} observed · ${updCounts.partial} partial · peak ${formatValue(updPeak)})` },
    { label: 'Shared chart scale', value: `0.0000 to ${formatValue(sharedMax)} (locked identical Y-axis for both panels)` },
    { label: 'Unit', value: 'Detected fire cell-days per 1,000 usable clear land cell-days (R = 1000 · ΣD / ΣO)' },
    { label: 'Sensors & products', value: 'MODIS Aqua (MODIS/061/MYD14A1 · 1 km) & VIIRS SNPP (NASA/VIIRS/002/VNP14A1 · 375 m)' },
    { label: 'Sealed window & limits', value: '2020–2021 hatched as sealed holdout (not zero, not missing); NASA FIRMS points excluded' },
  ]

  const nextExperiment = () => {
    const idx = EXPERIMENT_ORDER.indexOf(experimentId)
    const nextId = EXPERIMENT_ORDER[(idx + 1) % EXPERIMENT_ORDER.length]
    onSelectExperiment(nextId)
    if (caArea) {
      onPickArea(caArea.id)
      onSwitchSensor('MODIS')
      onSwitchView('month')
    }
    onStepChange(1)
  }

  const resetExperiment = () => {
    expMeta.applyStart()
    onStepChange(1)
  }

  const directIntro = fromStory
    ? 'Continuing from Story Mode — Lab lets you change one variable at a time and compare before vs. after.'
    : 'Lab answers “How does the result change when I change one thing?” using real NASA fire calendars.'

  const stepConfig = (() => {
    if (step === 1) {
      return {
        stepTitle: 'Start from one baseline',
        lines: [expMeta.startLine1, expMeta.startLine2],
        mood: 'thinking' as ProfessorMood,
        fromStoryNote: directIntro,
        primaryAction: {
          label: `Focus on the ${expMeta.controlTitle}`,
          onClick: () => {
            expMeta.applyStart()
            onStepChange(2)
          },
        },
        secondaryActions: [
          { label: 'Try another comparison', onClick: nextExperiment },
          { label: 'Open full Lab', onClick: onOpenFullLab },
        ],
      }
    }
    if (step === 2) {
      return {
        stepTitle: 'Change one control',
        lines: [expMeta.controlExplain1, expMeta.controlExplain2],
        mood: 'explaining' as ProfessorMood,
        fromStoryNote: null,
        primaryAction: {
          label: expMeta.changeActionLabel,
          onClick: () => {
            expMeta.applyChange()
            onStepChange(3)
          },
        },
        secondaryActions: [{ label: 'Open full Lab', onClick: onOpenFullLab }],
      }
    }
    if (step === 3) {
      return {
        stepTitle: 'Inspect both on the same scale',
        lines: [
          'Here are your original and updated calendars side by side on the exact same vertical scale and unit.',
          'Compare the peak heights, seasonal timing, and missing/sealed bars before reading the takeaway.',
        ],
        mood: 'reveal' as ProfessorMood,
        fromStoryNote: null,
        primaryAction: {
          label: 'Compare both results',
          onClick: () => onStepChange(4),
        },
        secondaryActions: [
          { label: 'Reset experiment', onClick: resetExperiment },
          { label: 'Open full Lab', onClick: onOpenFullLab },
        ],
      }
    }
    return {
      stepTitle: 'What changed & what stayed the same',
      lines: [conclusions.oz1, conclusions.oz2],
      mood: 'correct' as ProfessorMood,
      fromStoryNote: null,
      primaryAction: {
        label: 'Try another comparison',
        onClick: nextExperiment,
      },
      secondaryActions: [
        { label: 'Reset experiment', onClick: resetExperiment },
        { label: 'Open full Lab', onClick: onOpenFullLab },
      ],
    }
  })()

  return (
    <div className={`orez-stage ${paused ? 'orez-stage--paused' : ''}`}>
      <div className="orez-stage__rail">
        <OrezGuide
          step={step}
          totalSteps={4}
          stepTitle={stepConfig.stepTitle}
          question={expMeta.question}
          lines={stepConfig.lines}
          mood={stepConfig.mood}
          layout="rail"
          paused={paused}
          onTogglePause={onTogglePause}
          canGoBack={step > 1}
          onBack={() => {
            if (step === 3) expMeta.applyStart()
            onStepChange(Math.max(1, step - 1))
          }}
          primaryAction={stepConfig.primaryAction}
          secondaryActions={stepConfig.secondaryActions}
          fromStoryNote={stepConfig.fromStoryNote}
        />
      </div>

      <div className="orez-stage__main">
      {/* EXPERIMENT PICKER STRIP */}
      <div className="wb__quickbar" role="group" aria-label="Choose a controlled Lab experiment" data-tour="lab-experiments">
        <span className="wb__quicklabel">Experiment:</span>
        <div className="wb__quickchips">
          <button
            type="button"
            className={`chip ${experimentId === 'sensor-eye' ? '' : 'chip--quiet'}`}
            aria-pressed={experimentId === 'sensor-eye'}
            onClick={() => {
              onSelectExperiment('sensor-eye')
              if (caArea) { onPickArea(caArea.id); onSwitchSensor('MODIS'); onSwitchView('month') }
              onStepChange(1)
            }}
          >
            1. Switch satellite (MODIS → VIIRS)
          </button>
          <button
            type="button"
            className={`chip ${experimentId === 'time-step' ? '' : 'chip--quiet'}`}
            aria-pressed={experimentId === 'time-step'}
            onClick={() => {
              onSelectExperiment('time-step')
              if (caArea) { onPickArea(caArea.id); onSwitchSensor('MODIS'); onSwitchView('month') }
              onStepChange(1)
            }}
          >
            2. Switch time step (Monthly → Weekly)
          </button>
          <button
            type="button"
            className={`chip ${experimentId === 'region-shift' ? '' : 'chip--quiet'}`}
            aria-pressed={experimentId === 'region-shift'}
            onClick={() => {
              onSelectExperiment('region-shift')
              if (caArea) { onPickArea(caArea.id); onSwitchSensor('MODIS'); onSwitchView('month') }
              onStepChange(1)
            }}
          >
            3. Switch region (CA → BC)
          </button>
        </div>
      </div>

      {/* LIVE HIGHLIGHTED LAB CONTROL (OPERATES THE REAL LAB STATE) */}
      <section className={`wb__toolbar lab__controls ${step === 2 ? 'orez-control-spot' : ''}`} aria-label="Active Lab experiment control" data-tour="lab-control">
        {experimentId === 'sensor-eye' && (
          <div className="wb__ctrlgroup">
            <span className="wb__ctrllabel">Active control · Satellite eye ({caArea?.name}, Monthly)</span>
            <div className="wb__eyetoggle" role="group" aria-label="Choose satellite sensor">
              <button
                type="button"
                className={`wb__eyebtn ${sensor === 'MODIS' ? 'is-modis' : ''}`}
                aria-pressed={sensor === 'MODIS'}
                onClick={() => { onSwitchSensor('MODIS'); if (step >= 3) onStepChange(2) }}
              >
                MODIS Aqua · 1 km (Original)
              </button>
              <button
                type="button"
                className={`wb__eyebtn ${sensor === 'VIIRS' ? 'is-viirs' : ''} ${step === 2 ? 'orez-control-spot' : ''}`}
                aria-pressed={sensor === 'VIIRS'}
                onClick={() => { onSwitchSensor('VIIRS'); onStepChange(3) }}
              >
                VIIRS · 375 m{step === 2 ? ' (Click to switch)' : ''}
              </button>
            </div>
          </div>
        )}

        {experimentId === 'time-step' && (
          <div className="wb__ctrlgroup">
            <span className="wb__ctrllabel">Active control · Time step ({caArea?.name}, MODIS Aqua)</span>
            <div className="lab__switch" role="group" aria-label="Resolution">
              <button
                type="button"
                className="chip"
                aria-pressed={view === 'month'}
                onClick={() => { onSwitchView('month'); if (step >= 3) onStepChange(2) }}
              >
                Monthly (Original)
              </button>
              <button
                type="button"
                className={`chip ${step === 2 ? 'orez-control-spot' : ''}`}
                aria-pressed={view === 'week'}
                onClick={() => { onSwitchView('week'); onStepChange(3) }}
              >
                Weekly{step === 2 ? ' (Click to switch)' : ''}
              </button>
            </div>
          </div>
        )}

        {experimentId === 'region-shift' && (
          <div className="wb__ctrlgroup">
            <span className="wb__ctrllabel">Active control · Region (MODIS Aqua, Monthly)</span>
            <div className="lab__switch" role="group" aria-label="Region comparison">
              <button
                type="button"
                className="chip"
                aria-pressed={areaId === caArea?.id}
                onClick={() => { if (caArea) onPickArea(caArea.id); if (step >= 3) onStepChange(2) }}
              >
                {caArea?.name ?? 'California'} (Original)
              </button>
              <button
                type="button"
                className={`chip ${step === 2 ? 'orez-control-spot' : ''}`}
                aria-pressed={areaId === bcArea?.id}
                onClick={() => { if (bcArea) onPickArea(bcArea.id); onStepChange(3) }}
              >
                {bcArea?.name ?? 'British Columbia'}{step === 2 ? ' (Click to switch)' : ''}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* STEPS 1 & 2: STARTING CHART VISIBLE */}
      {(step === 1 || step === 2) && (
        <div data-tour="lab-graph">
          <SameScaleMiniChart
            title={expMeta.origTitle}
            tag="Starting result"
            entries={expMeta.origEntries}
            sharedMax={origPeak || 0.05}
            sensorTone={expMeta.origSensor}
          />
        </div>
      )}

      {/* STEPS 3 & 4: ORIGINAL AND UPDATED SIDE-BY-SIDE ON IDENTICAL SCALE & UNIT */}
      {(step === 3 || step === 4) && (
        <div data-tour="lab-graph" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="orez-delta-strip" role="status">
            <span>
              Same vertical scale (0 to <strong>{formatValue(sharedMax)}</strong>): Peak changed from{' '}
              <strong>{formatValue(origPeak)}</strong> → <strong>{formatValue(updPeak)}</strong>
              {origPeak > 0 && updPeak > 0 ? ` (${(origPeak / updPeak).toFixed(2)}× ratio)` : ''}
            </span>
            <span>Unit: fire cell-days / 1,000 clear</span>
          </div>
          <div className="orez-labpair">
            <SameScaleMiniChart
              title={expMeta.origTitle}
              tag="Original"
              entries={expMeta.origEntries}
              sharedMax={sharedMax}
              sensorTone={expMeta.origSensor}
            />
            <SameScaleMiniChart
              title={expMeta.updTitle}
              tag="Updated (after 1 change)"
              entries={expMeta.updEntries}
              sharedMax={sharedMax}
              sensorTone={expMeta.updSensor}
              highlighted
            />
          </div>

          {step === 4 && (
            <section className="ms__card" aria-label="Experiment conclusions">
              <div className="orez-takeaways">
                <div className="orez-takeaway">
                  <h4>What changed</h4>
                  <p>{conclusions.changed}</p>
                </div>
                <div className="orez-takeaway">
                  <h4>What stayed the same</h4>
                  <p>{conclusions.same}</p>
                </div>
                <div className="orez-takeaway">
                  <h4>What you can conclude</h4>
                  <p>{conclusions.conclude}</p>
                </div>
              </div>
              <WhyThisResult
                summary={`Both calendars use the identical vertical ceiling (${formatValue(sharedMax)}) and unit so differences reflect only the single changed variable.`}
                details={whyDetails}
              />
            </section>
          )}

          {step === 3 && (
            <section className="ms__card">
              <WhyThisResult
                summary={`Both panels are locked to 0.0000 – ${formatValue(sharedMax)} in the same unit so you can compare bar heights directly.`}
                details={whyDetails}
              />
            </section>
          )}
        </div>
      )}

      {/* UNMISTAKABLE STEP-BY-STEP NEXT FOOTER DIRECTLY BELOW THE ACTIVE LAB CHART */}
      <div className="orez-stepfooter" role="navigation" aria-label="Lab step controls">
        <div className="orez-stepfooter__meta">
          <strong>Step {step} of 4 · {stepConfig.stepTitle}</strong>
          <span>
            {step === 1
              ? `Up next: Highlight and use the ${expMeta.controlTitle}`
              : step === 2
                ? 'Up next: View Original and Updated side by side on one scale'
                : step === 3
                  ? 'Up next: Read what changed, stayed the same, and what you can conclude'
                  : 'Complete: Try the next controlled comparison or open full Lab'}
          </span>
        </div>
        <div className="orez-stepfooter__actions">
          {step > 1 && (
            <button
              type="button"
              className="orez-btn orez-btn--ghost"
              onClick={() => {
                if (step === 3) expMeta.applyStart()
                onStepChange(Math.max(1, step - 1))
              }}
            >
              ← Back
            </button>
          )}
          <button
            type="button"
            className="orez-stepfooter__next"
            data-tour="lab-next"
            onClick={stepConfig.primaryAction.onClick}
          >
            {step < 4 ? `Next: ${stepConfig.primaryAction.label} →` : `${stepConfig.primaryAction.label} →`}
          </button>
        </div>
      </div>
      </div>
    </div>
  )
}
