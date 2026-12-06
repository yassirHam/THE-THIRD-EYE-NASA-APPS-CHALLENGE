import { useMemo, useState } from 'react'
import OzGuide, { WhyThisResult, type WhyDetailItem } from '../components/OzGuide'
import type { ProfessorMood } from '../story/Professor'
import type {
  BenchmarkCase,
  EqualBudgetRepairArtifact,
  EqualBudgetReplayExample,
  SensorSwitchBenchmark,
} from './benchmarkLoader'

const LABEL_PLAIN: Record<string, string> = {
  increase: 'Fire rose (increase)',
  decrease: 'Fire fell (decrease)',
  within_margin: 'Flat (within ±0.01 margin)',
  insufficient_evidence: 'Not enough proof (withheld)',
}

const SELECTOR_SHORT: Record<string, string> = {
  uncertainty_aware_spread: 'Uncertainty spread (best in benchmark)',
  ai_evidence_selector: 'AI selector',
  highest_activity_neighbor: 'Highest-activity neighbor',
}

const OUTCOME_BADGE: Record<string, { text: string; cls: string }> = {
  recovered_correct: { text: 'Recovered correct conclusion', cls: 'ms__tag--ok' },
  kept_correct: { text: 'Preserved correct conclusion', cls: 'ms__tag--ok' },
  lost_correct: { text: 'Withdrew correct conclusion', cls: 'ms__tag--warn' },
  new_error: { text: 'Introduced wrong conclusion', cls: 'ms__tag--warn' },
  unchanged_withheld: { text: 'Still withheld', cls: '' },
}

function fmtRate(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : v.toFixed(4)
}

function monthNameOf(periodLabel: string): string {
  return periodLabel.split(' ')[0] || periodLabel
}

function blockDateLabel(periodLabel: string, days: number[]): string {
  const m = monthNameOf(periodLabel)
  if (!days.length) return m
  return `${m} ${days[0]}–${days[days.length - 1]}`
}

function buildConclusionSentence(c: BenchmarkCase): { sentence: string; detail: string; mood: ProfessorMood } {
  const ai = c.predictions.residual_ai
  const ref = c.reference_aqua_to_aqua
  const cov = c.coverage_check
  if (!c.paired_comparison_eligible) {
    const md = c.matched_date_diagnostic
    const pct = md ? ` (${md.view_2_matched_dates_fixed_aqua.share_of_total_gap_percent}% of the apparent drop comes from date differences alone)` : ''
    return {
      sentence: `Evidence is insufficient: VIIRS captured only ${cov.viirs_days_with_file} of ${cov.days_in_period} days in ${c.period_label}${pct}.`,
      detail: `Because Aqua observed ${cov.aqua_days_with_file}/${cov.days_in_period} days while VIIRS observed ${cov.viirs_days_with_file}/${cov.days_in_period} days, The Third Eye withholds a headline trend instead of guessing.`,
      mood: 'thinking',
    }
  }
  if (ai.label === 'insufficient_evidence') {
    const gate = (c.practical_margin_tau + (ai.sigma_hat ?? 0)).toFixed(4)
    return {
      sentence: `Evidence is insufficient for ${c.region_name} in ${c.period_label}: the adjusted shift stays inside the ±${gate} sensor-switch uncertainty band.`,
      detail: ai.withhold_reason ?? `Cross-sensor calibration error could still flip the direction, so the verdict is withheld.`,
      mood: 'thinking',
    }
  }
  const verb = ai.label === 'increase' ? 'rose' : 'fell'
  const agrees = ref.label === ai.label
  return {
    sentence: agrees
      ? `Fire activity in ${c.region_name} ${verb} in ${c.period_label}, and same-sensor MODIS Aqua agrees.`
      : `Adjusted VIIRS estimates fire ${verb} in ${c.region_name} (${c.period_label}), though same-sensor MODIS Aqua reads ${LABEL_PLAIN[ref.label] ?? ref.label}.`,
    detail: `Residual AI estimates ${fmtRate(ai.target_rate)} vs. the ${c.baseline_label} of ${fmtRate(c.observations.aqua_baseline_rate)} (clear of the ±${(c.practical_margin_tau + (ai.sigma_hat ?? 0)).toFixed(4)} gate).`,
    mood: agrees ? 'correct' : 'thinking',
  }
}

export interface GuidedFireCasesProps {
  bench: SensorSwitchBenchmark
  activeCase: BenchmarkCase
  eqRepair: EqualBudgetRepairArtifact | null
  fromStory: boolean
  step: number
  onStepChange: (next: number) => void
  paused: boolean
  onTogglePause: () => void
  selectedReplayId: string
  onSelectReplayId: (id: string) => void
  revealedBlockIdx: number | null
  onRevealBlockIdx: (idx: number | null) => void
  onSelectCase: (caseId: string) => void
  onOpenExpert: (targetTab?: 'case' | 'results') => void
}

export default function GuidedFireCases({
  bench,
  activeCase,
  eqRepair,
  fromStory,
  step,
  onStepChange,
  paused,
  onTogglePause,
  selectedReplayId,
  onSelectReplayId,
  revealedBlockIdx,
  onRevealBlockIdx,
  onSelectCase,
  onOpenExpert,
}: GuidedFireCasesProps) {
  const [showCaseSwitcher, setShowCaseSwitcher] = useState(false)
  const [showSameSensorAqua, setShowSameSensorAqua] = useState(false)

  // Only offer the 3-day simulated-gap replay for cases that actually have real replay data
  const replayCases = useMemo(() => {
    const all = eqRepair?.replay_examples_2024_2025 ?? []
    const seen = new Map<string, { caseId: string; label: string; tag: string }>()
    for (const r of all) {
      if (!seen.has(r.case_id)) {
        seen.set(r.case_id, {
          caseId: r.case_id,
          label: `${r.region_name} · ${r.period_label}`,
          tag: r.case_id === 'GAUL-3218:2025-06' ? 'choice matters' : 'all 3 recover',
        })
      }
    }
    return Array.from(seen.values())
  }, [eqRepair])

  const caseReplays: EqualBudgetReplayExample[] = useMemo(() => {
    const all = eqRepair?.replay_examples_2024_2025 ?? []
    return all.filter((r) => r.case_id === activeCase.case_id)
  }, [eqRepair, activeCase.case_id])

  const hasReplay = caseReplays.length > 0
  const totalSteps = hasReplay ? 5 : 3
  const clampedStep = Math.min(step, totalSteps)

  const activeReplay: EqualBudgetReplayExample | null = useMemo(() => {
    if (!caseReplays.length) return null
    return caseReplays.find((r) => r.replay_id === selectedReplayId) ?? caseReplays[0]
  }, [caseReplays, selectedReplayId])

  const revealedBlock = useMemo(() => {
    if (!activeReplay || revealedBlockIdx === null) return null
    return activeReplay.candidate_blocks.find((b) => b.block_index === revealedBlockIdx) ?? null
  }, [activeReplay, revealedBlockIdx])

  const quickCases = useMemo(() => {
    const wanted = [
      { id: 'GAUL-3218:2025-06', tag: 'Suggested · 3-day replay' },
      { id: 'GAUL-3218:2025-09', tag: '3-day replay' },
      { id: 'GAUL-3218:2024-07', tag: '11 missing days' },
      { id: 'GAUL-826:2022-09', tag: 'Real rise' },
      { id: 'GAUL-826:2022-11', tag: 'Model limit' },
    ]
    return wanted
      .map((w) => {
        const found = bench.cases.find((c) => c.case_id === w.id)
        return found ? { item: found, tag: w.tag } : null
      })
      .filter((x): x is { item: BenchmarkCase; tag: string } => x !== null)
  }, [bench.cases])

  const conclusion = useMemo(() => buildConclusionSentence(activeCase), [activeCase])

  // Scientific provenance derived strictly from the activeCase driving the verdict
  const verdictWhyDetails: WhyDetailItem[] = useMemo(() => {
    const ai = activeCase.predictions.residual_ai
    const cov = activeCase.coverage_check
    const sc = activeCase.reversal_analysis?.scalar_reversal
    const gate = activeCase.practical_margin_tau + (ai.sigma_hat ?? 0)
    return [
      { label: 'Sensors', value: 'MODIS Aqua (MYD14A1 · 1 km) & VIIRS SNPP (VNP14A1 · 375 m)' },
      { label: 'Target & baseline', value: `${activeCase.period_label} vs. ${activeCase.baseline_label}` },
      { label: 'Daily file coverage', value: `VIIRS ${cov.viirs_days_with_file}/${cov.days_in_period} days · Aqua ${cov.aqua_days_with_file}/${cov.days_in_period} days` },
      { label: 'Unit', value: 'Detected fire cell-days per 1,000 usable clear land cell-days' },
      { label: 'Thresholds & gate', value: `Practical margin ±${activeCase.practical_margin_tau} · OOF error gate ±${gate.toFixed(4)} (σ=${fmtRate(ai.sigma_hat)})` },
      { label: 'Method & reversal check', value: `Residual AI (2016–2018 LOYO fit) · ${sc?.equality_factor ? `flips sign at ${sc.equality_factor.toFixed(2)}×` : 'withheld on missing days'}` },
    ]
  }, [activeCase])

  const replayWhyDetails: WhyDetailItem[] = useMemo(() => {
    if (!activeReplay || !revealedBlock) return []
    const ar = revealedBlock.after_reveal
    return [
      { label: 'Simulated gap', value: `${activeReplay.mask_label} (${activeReplay.before_masked.visible_days_count}/${activeReplay.days_in_month} visible days before reveal)` },
      { label: 'Revealed 3-day block', value: `${blockDateLabel(activeReplay.period_label, revealedBlock.days)} · ${revealedBlock.revealed_viirs_d.toLocaleString()} fire / ${revealedBlock.revealed_viirs_o.toLocaleString()} clear cell-days (VIIRS ${revealedBlock.revealed_viirs_rate.toFixed(4)})` },
      { label: 'Updated 24-day estimate', value: `VIIRS ${ar.combined_viirs_rate.toFixed(4)} → Residual AI ${ar.ai_pred_rate.toFixed(4)} (Δ ${ar.ai_effect_vs_baseline >= 0 ? '+' : ''}${ar.ai_effect_vs_baseline.toFixed(4)})` },
      { label: 'Decision gate', value: `Practical margin ±${activeReplay.practical_margin_tau} + OOF σ (${ar.ai_sigma.toFixed(4)}) = ±${ar.ai_gate_threshold.toFixed(4)}` },
      { label: 'True full-month Aqua reference', value: `${LABEL_PLAIN[activeReplay.aqua_reference_direction]} (${activeReplay.aqua_full_target_rate.toFixed(4)} vs. baseline ${activeReplay.aqua_baseline_rate.toFixed(4)})` },
      { label: 'Pre-reveal selector score', value: `Uncertainty spread ${revealedBlock.spread_score.toFixed(4)} · Selected by: ${revealedBlock.selected_by.length ? revealedBlock.selected_by.map((s) => SELECTOR_SHORT[s] ?? s).join(', ') : 'none'}` },
    ]
  }, [activeReplay, revealedBlock])

  // Build Oz's step copy and real primary action
  const ozConfig = useMemo(() => {
    const directIntro = fromStory
      ? 'Continuing from Story Mode — now let’s test a real NASA fire month together.'
      : 'Fire Cases checks whether an apparent fire trend still holds across a satellite switch and missing days.'

    if (clampedStep === 1) {
      return {
        stepTitle: 'Open the case',
        question: `Did fire activity change in ${activeCase.region_name} in ${activeCase.period_label}?`,
        lines: [
          `Let’s look at ${activeCase.region_name} in ${activeCase.period_label}.`,
          'Can we tell whether fire activity changed, or could switching satellites explain it?',
        ],
        mood: 'thinking' as ProfessorMood,
        fromStoryNote: directIntro,
        primaryAction: {
          label: `Open ${activeCase.region_name}, ${activeCase.period_label}`,
          onClick: () => onStepChange(2),
        },
        secondaryActions: [
          { label: 'Open in Expert', onClick: () => onOpenExpert('case') },
        ],
      }
    }

    if (clampedStep === 2) {
      return {
        stepTitle: 'Read the evidence',
        question: 'What are the two satellites and the historical baseline showing?',
        lines: [
          'These satellites observe fires differently. Here’s what we’re comparing.',
          'Notice the 2016–2018 Aqua baseline, raw VIIRS, and the sensor-switch adjustment labeled directly on the chart.',
        ],
        mood: 'explaining' as ProfessorMood,
        fromStoryNote: null,
        primaryAction: {
          label: 'Read the conclusion',
          onClick: () => onStepChange(3),
        },
        secondaryActions: [
          { label: showSameSensorAqua ? 'Hide MODIS Aqua check' : 'Show same-sensor Aqua check', onClick: () => setShowSameSensorAqua((v) => !v) },
        ],
      }
    }

    if (clampedStep === 3) {
      return {
        stepTitle: 'Read the conclusion',
        question: 'What can we actually conclude for this month?',
        lines: [conclusion.sentence, conclusion.detail],
        mood: conclusion.mood,
        fromStoryNote: null,
        primaryAction: hasReplay
          ? {
              label: 'See how missing days affect this case',
              onClick: () => {
                onRevealBlockIdx(null)
                onStepChange(4)
              },
            }
          : {
              label: 'Try California, June 2025 (with 3-day replay)',
              onClick: () => {
                onSelectCase('GAUL-3218:2025-06')
                onStepChange(1)
              },
            },
        secondaryActions: [
          { label: 'Choose another case', onClick: () => setShowCaseSwitcher((v) => !v) },
          { label: 'Open in Expert', onClick: () => onOpenExpert('case') },
        ],
      }
    }

    if (clampedStep === 4 && activeReplay) {
      const winnerBlk = activeReplay.candidate_blocks[activeReplay.winner_block_index]
      const winnerLabel = blockDateLabel(activeReplay.period_label, winnerBlk.days)
      return {
        stepTitle: 'Try the archive replay',
        question: `Imagine nine days were missing from ${activeReplay.period_label}. Which three days would you recover?`,
        lines: [
          'Imagine nine days were missing. If you could recover just three, which would you choose?',
          'Pick any 3-day block below to reveal those NASA observations and watch the verdict update.',
        ],
        mood: 'thinking' as ProfessorMood,
        fromStoryNote: 'Simulated 9-day gap in historical data (separate from the 2019 calibration-week tool in Expert).',
        primaryAction: {
          label: `Reveal ${winnerLabel}`,
          onClick: () => {
            onRevealBlockIdx(winnerBlk.block_index)
            onStepChange(5)
          },
        },
        secondaryActions: [
          { label: 'Open in Expert', onClick: () => onOpenExpert('results') },
        ],
      }
    }

    // Step 5: Compare choices
    if (activeReplay && revealedBlock) {
      const ar = revealedBlock.after_reveal
      const pickedLabel = blockDateLabel(activeReplay.period_label, revealedBlock.days)
      const altBlock =
        activeReplay.candidate_blocks.find(
          (b) => b.block_index !== revealedBlock.block_index && b.after_reveal.outcome_vs_before !== ar.outcome_vs_before,
        ) ??
        activeReplay.candidate_blocks.find((b) => b.block_index !== revealedBlock.block_index)
      const altLabel = altBlock ? blockDateLabel(activeReplay.period_label, altBlock.days) : null

      let line1 = ''
      let line2 = ''
      let mood: ProfessorMood = 'explaining'
      if (ar.outcome_vs_before === 'kept_correct') {
        line1 = `Revealing ${pickedLabel} preserved the correct ${activeReplay.aqua_reference_direction} conclusion (rate error ${ar.abs_error_vs_aqua.toFixed(4)}).`
        line2 = altLabel
          ? `Now compare ${altLabel} to see why choosing different days changes the verdict.`
          : 'Try another case or open Expert to inspect the full benchmark.'
        mood = 'correct'
      } else if (ar.outcome_vs_before === 'lost_correct') {
        line1 = `Revealing ${pickedLabel} pulled the estimate inside the uncertainty gate, withdrawing the correct ${activeReplay.aqua_reference_direction} conclusion.`
        line2 = altLabel
          ? `Compare ${altLabel} next to see how a different 3-day choice preserves the conclusion.`
          : 'Try another block to compare how the choice affects the conclusion.'
        mood = 'wrong'
      } else if (ar.outcome_vs_before === 'recovered_correct') {
        line1 = `Revealing ${pickedLabel} pushed the shift past the uncertainty gate, recovering the correct ${activeReplay.aqua_reference_direction} conclusion.`
        line2 = activeReplay.case_id === 'GAUL-3218:2025-09'
          ? 'In September 2025 any of the 3 blocks recovers the verdict; try California, June 2025 to see where choosing which block matters.'
          : 'Compare another block or explore another case.'
        mood = 'correct'
      } else {
        line1 = `Revealing ${pickedLabel} left the verdict as ${LABEL_PLAIN[ar.ai_verdict] ?? ar.ai_verdict}.`
        line2 = altLabel ? `Compare ${altLabel} to see whether another 3-day window changes the result.` : 'Explore another case or open Expert.'
      }

      return {
        stepTitle: 'Compare choices',
        question: 'What did revealing those three days change?',
        lines: [line1, line2],
        mood,
        fromStoryNote: null,
        primaryAction: altBlock && altLabel
          ? {
              label: `Compare ${altLabel}`,
              onClick: () => onRevealBlockIdx(altBlock.block_index),
            }
          : {
              label: 'Explore another case',
              onClick: () => setShowCaseSwitcher(true),
            },
        secondaryActions: [
          { label: 'Explore another case', onClick: () => setShowCaseSwitcher((v) => !v) },
          { label: 'Open in Expert', onClick: () => onOpenExpert('results') },
        ],
      }
    }

    return {
      stepTitle: 'Compare choices',
      question: 'Choose a 3-day block to inspect.',
      lines: ['Pick any 3-day block below to see how it updates the verdict.'],
      mood: 'explaining' as ProfessorMood,
      fromStoryNote: null,
      primaryAction: undefined,
      secondaryActions: [{ label: 'Open in Expert', onClick: () => onOpenExpert('case') }],
    }
  }, [
    activeCase,
    activeReplay,
    clampedStep,
    conclusion,
    fromStory,
    hasReplay,
    onOpenExpert,
    onRevealBlockIdx,
    onSelectCase,
    onStepChange,
    revealedBlock,
    showCaseSwitcher,
    showSameSensorAqua,
  ])

  const baseRate = activeCase.observations.aqua_baseline_rate
  const viirsRate = activeCase.observations.viirs_target_rate
  const aiRate = activeCase.predictions.residual_ai.target_rate ?? 0
  const aquaTargetRate = activeCase.observations.aqua_target_rate
  const maxBar = Math.max(baseRate, viirsRate, aiRate, showSameSensorAqua && aquaTargetRate !== null ? aquaTargetRate : 0, 0.02) * 1.16
  const barPct = (v: number) => `${Math.max(4, (v / maxBar) * 100).toFixed(1)}%`

  const handleBack = () => {
    if (clampedStep <= 1) return
    if (clampedStep === 5) onRevealBlockIdx(null)
    onStepChange(clampedStep - 1)
  }

  const pickCase = (id: string) => {
    onSelectCase(id)
    setShowCaseSwitcher(false)
    setShowSameSensorAqua(false)
    onRevealBlockIdx(null)
    onStepChange(1)
  }

  return (
    <div className={`oz-stage ${paused ? 'oz-stage--paused' : ''}`}>
      <div className="oz-stage__rail">
        <OzGuide
          step={clampedStep}
          totalSteps={totalSteps}
          stepTitle={ozConfig.stepTitle}
          question={ozConfig.question}
          lines={ozConfig.lines}
          mood={ozConfig.mood}
          layout="rail"
          paused={paused}
          onTogglePause={onTogglePause}
          canGoBack={clampedStep > 1}
          onBack={handleBack}
          primaryAction={ozConfig.primaryAction}
          secondaryActions={ozConfig.secondaryActions}
          fromStoryNote={ozConfig.fromStoryNote}
        />
      </div>

      <div className="oz-stage__main">
      {/* IMMEDIATE CASE SWITCHER (visible on Step 1 or whenever user opens it) */}
      {(clampedStep === 1 || showCaseSwitcher) && (
        <section className="ms__card" aria-label="Choose a fire case">
          <div className="ms__headrow">
            <div>
              <span className="ms__kicker">Pick a real NASA fire month</span>
              <h2 className="ms__title" style={{ marginTop: 4 }}>
                {activeCase.region_name} · {activeCase.period_label}
              </h2>
            </div>
            <label className="ms__selectlabel">
              <span>All cases ({bench.cases.length})</span>
              <select
                className="ms__select"
                aria-label="Choose any benchmark fire case"
                value={activeCase.case_id}
                onChange={(e) => pickCase(e.target.value)}
              >
                {bench.cases.map((c) => (
                  <option key={c.case_id} value={c.case_id}>
                    {c.region_name} · {c.period_label} ({c.paired_comparison_eligible ? 'complete' : 'missing days'})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="ms__btnrow">
            {quickCases.map(({ item, tag }) => (
              <button
                key={item.case_id}
                type="button"
                className={`chip ${item.case_id === activeCase.case_id ? '' : 'chip--quiet'}`}
                aria-pressed={item.case_id === activeCase.case_id}
                onClick={() => pickCase(item.case_id)}
              >
                {item.region_name} · {item.period_label} ({tag})
              </button>
            ))}
          </div>
          <dl className="ms__kv" style={{ marginTop: 4 }}>
            <div>
              <dt>Historical baseline</dt>
              <dd>{activeCase.baseline_label}</dd>
            </div>
            <div>
              <dt>Satellite file coverage</dt>
              <dd>
                VIIRS {activeCase.coverage_check.viirs_days_with_file}/{activeCase.coverage_check.days_in_period}d · Aqua {activeCase.coverage_check.aqua_days_with_file}/{activeCase.coverage_check.days_in_period}d
              </dd>
            </div>
            <div>
              <dt>3-day simulated gap replay</dt>
              <dd>{hasReplay ? `Available (${caseReplays.length} simulated outages)` : 'Not available for this month'}</dd>
            </div>
          </dl>

          {clampedStep === 1 && (
            <div className="ms__barlist" style={{ marginTop: 12 }} role="img" aria-label="Starting comparison of historical MODIS Aqua baseline and raw VIIRS for the selected month">
              <div className="ms__baritem">
                <div className="ms__barlbl">
                  <strong>Historical baseline · MODIS Aqua</strong>
                  <span>{activeCase.baseline_label} (1 km eye)</span>
                </div>
                <div className="ms__track">
                  <div className="ms__fill ms__fill--base" style={{ width: barPct(baseRate) }} />
                  <span className="ms__refline" style={{ left: barPct(baseRate) }} aria-hidden="true" />
                </div>
                <span className="ms__num">{fmtRate(baseRate)}</span>
              </div>
              <div className="ms__baritem">
                <div className="ms__barlbl">
                  <strong>New satellite · VIIRS raw</strong>
                  <span>{activeCase.period_label} (375 m eye · unadjusted)</span>
                </div>
                <div className="ms__track">
                  <div className="ms__fill ms__fill--viirs" style={{ width: barPct(viirsRate) }} />
                  <span className="ms__refline" style={{ left: barPct(baseRate) }} aria-hidden="true" />
                </div>
                <span className="ms__num">{fmtRate(viirsRate)}</span>
              </div>
            </div>
          )}
        </section>
      )}

      {/* STEPS 2 & 3: LIVE LABELED COMPARISON CHART + VERDICT */}
      {(clampedStep === 2 || clampedStep === 3) && (
        <section className="ms__card ms__card--main" aria-label="Satellite comparison evidence">
          <div className="ms__card-meta">
            <span className="ms__id">{activeCase.case_id}</span>
            <span>{activeCase.region_name} · {activeCase.period_label}</span>
            <span className={`ms__tag ${activeCase.paired_comparison_eligible ? 'ms__tag--ok' : 'ms__tag--warn'}`}>
              {activeCase.paired_comparison_eligible
                ? `Complete (${activeCase.coverage_check.viirs_days_with_file}/${activeCase.coverage_check.days_in_period} days)`
                : `Missing days (${activeCase.coverage_check.viirs_days_with_file}/${activeCase.coverage_check.days_in_period} days)`}
            </span>
          </div>

          <h2 className="ms__title">
            Comparing {activeCase.period_label} against the {activeCase.baseline_label}
          </h2>
          <p className="ms__sub">
            Unit: detected fire cell-days per 1,000 usable clear land cell-days. Dashed line marks the 2016–2018 Aqua baseline ({fmtRate(baseRate)}).
          </p>

          <div className="ms__barlist" role="img" aria-label="Labeled comparison of historical MODIS Aqua baseline, raw VIIRS, and sensor-switch adjusted Residual AI">
            <div className="ms__baritem">
              <div className="ms__barlbl">
                <strong>Historical baseline · MODIS Aqua</strong>
                <span>{activeCase.baseline_label} (1 km eye)</span>
              </div>
              <div className="ms__track">
                <div className="ms__fill ms__fill--base" style={{ width: barPct(baseRate) }} />
                <span className="ms__refline" style={{ left: barPct(baseRate) }} aria-hidden="true" />
              </div>
              <span className="ms__num">{fmtRate(baseRate)}</span>
            </div>

            <div className="ms__baritem">
              <div className="ms__barlbl">
                <strong>New satellite · VIIRS raw</strong>
                <span>{activeCase.period_label} (375 m eye · {(activeCase.observations.viirs_usable_fraction * 100).toFixed(0)}% clear sky)</span>
              </div>
              <div className="ms__track">
                <div className="ms__fill ms__fill--viirs" style={{ width: barPct(viirsRate) }} />
                <span className="ms__refline" style={{ left: barPct(baseRate) }} aria-hidden="true" />
              </div>
              <span className="ms__num">{fmtRate(viirsRate)}</span>
            </div>

            <div className="ms__baritem">
              <div className="ms__barlbl">
                <strong>Adjusted for sensor switch · Residual AI</strong>
                <span>Mapped onto Aqua scale (±{fmtRate(activeCase.predictions.residual_ai.sigma_hat)} OOF error scale)</span>
              </div>
              <div className="ms__track">
                <div className="ms__fill ms__fill--ai" style={{ width: barPct(aiRate) }} />
                <span className="ms__refline" style={{ left: barPct(baseRate) }} aria-hidden="true" />
              </div>
              <span className="ms__num">{fmtRate(aiRate)}</span>
            </div>

            {(showSameSensorAqua || clampedStep === 3) && aquaTargetRate !== null && (
              <div className="ms__baritem">
                <div className="ms__barlbl">
                  <strong>Same-sensor reference · MODIS Aqua</strong>
                  <span>{activeCase.period_label} (same 1 km satellite as baseline)</span>
                </div>
                <div className="ms__track">
                  <div className="ms__fill ms__fill--aqua" style={{ width: barPct(aquaTargetRate) }} />
                  <span className="ms__refline" style={{ left: barPct(baseRate) }} aria-hidden="true" />
                </div>
                <span className="ms__num">{fmtRate(aquaTargetRate)}</span>
              </div>
            )}
          </div>

          {clampedStep === 3 && (
            <div className="ms__reveal">
              <div className={`ms__banner ${activeCase.predictions.residual_ai.label === 'insufficient_evidence' ? 'ms__banner--warn' : ''}`} role="status">
                <div>
                  <strong>Verdict: {LABEL_PLAIN[activeCase.predictions.residual_ai.label] ?? activeCase.predictions.residual_ai.label}</strong>
                  <p style={{ margin: '4px 0 0' }}>{conclusion.sentence}</p>
                </div>
              </div>

              <WhyThisResult
                summary={conclusion.detail}
                details={verdictWhyDetails}
                note={`Benchmark artifact SHA-256: ${bench._manifest?.sha256 ?? 'verified locally'}. Aqua MODIS is a same-sensor satellite reference, not ground-truth fire count; NASA FIRMS point hotspots are excluded.`}
              />
            </div>
          )}
        </section>
      )}

      {/* STEPS 4 & 5: SIMULATED 9-DAY GAP ARCHIVE REPLAY (ONLY FOR CASES WITH REAL REPLAY DATA) */}
      {(clampedStep === 4 || clampedStep === 5) && activeReplay && (
        <section className="ms__card ms__card--main" aria-label="Simulated 9-day gap archive replay">
          <div className="ms__headrow">
            <div>
              <span className="ms__kicker">Simulated 9-day gap in historical data · 1-block (3-day) recovery</span>
              <h2 className="ms__title" style={{ marginTop: 4 }}>
                {activeReplay.region_name} · {activeReplay.period_label} — {activeReplay.mask_label}
              </h2>
            </div>
            {caseReplays.length > 1 && (
              <div className="ms__btnrow" role="group" aria-label="Choose simulated outage pattern">
                {caseReplays.map((rp) => (
                  <button
                    key={rp.replay_id}
                    type="button"
                    className={`chip ${rp.replay_id === activeReplay.replay_id ? '' : 'chip--quiet'}`}
                    aria-pressed={rp.replay_id === activeReplay.replay_id}
                    onClick={() => {
                      onSelectReplayId(rp.replay_id)
                      onRevealBlockIdx(null)
                      onStepChange(4)
                    }}
                  >
                    {rp.mask_id === 'mid_month_9d' ? 'Mid-month gap' : rp.mask_id === 'split_jul2024_9d' ? 'Split gap' : 'Late-month gap'}
                  </button>
                ))}
              </div>
            )}
          </div>

          {replayCases.length > 1 && (
            <div className="ms__btnrow" role="group" aria-label="Compare replay months">
              <span className="ms__note" style={{ alignSelf: 'center', marginRight: 4 }}>Compare replay months:</span>
              {replayCases.map((rc) => (
                <button
                  key={rc.caseId}
                  type="button"
                  className={`chip ${rc.caseId === activeCase.case_id ? '' : 'chip--quiet'}`}
                  aria-pressed={rc.caseId === activeCase.case_id}
                  onClick={() => {
                    onSelectCase(rc.caseId)
                    onRevealBlockIdx(null)
                    onStepChange(4)
                  }}
                >
                  {rc.label} ({rc.tag})
                </button>
              ))}
            </div>
          )}

          <div className="ms__replay-before">
            <span className="ms__vlabel">Before reveal ({activeReplay.before_masked.visible_days_count}/{activeReplay.days_in_month} visible days · 9 days hidden)</span>
            <dl className="ms__kv" style={{ marginTop: 8 }}>
              <div>
                <dt>Masked VIIRS → Residual AI</dt>
                <dd>{activeReplay.before_masked.viirs_rate.toFixed(4)} → <strong>{activeReplay.before_masked.ai_pred_rate.toFixed(4)}</strong></dd>
              </div>
              <div>
                <dt>Shift vs. Aqua baseline ({activeReplay.aqua_baseline_rate.toFixed(4)})</dt>
                <dd>
                  {activeReplay.before_masked.ai_effect_vs_baseline >= 0 ? '+' : ''}{activeReplay.before_masked.ai_effect_vs_baseline.toFixed(4)} (gate ±{activeReplay.before_masked.ai_gate_threshold.toFixed(4)})
                </dd>
              </div>
              <div>
                <dt>Initial masked verdict</dt>
                <dd><strong>{LABEL_PLAIN[activeReplay.before_masked.ai_verdict] ?? activeReplay.before_masked.ai_verdict}</strong></dd>
              </div>
            </dl>
          </div>

          <div className="ms__replay-blocks" role="group" aria-label="Choose one 3-day block to reveal">
            {activeReplay.candidate_blocks.map((blk) => {
              const isWin = blk.block_index === activeReplay.winner_block_index
              const isPicked = revealedBlockIdx === blk.block_index
              const dateRange = blockDateLabel(activeReplay.period_label, blk.days)
              return (
                <button
                  key={blk.block_index}
                  type="button"
                  className={`ms__rblock ${isWin ? 'is-winner' : ''} ${isPicked ? 'is-picked' : ''}`}
                  aria-pressed={isPicked}
                  onClick={() => {
                    onRevealBlockIdx(blk.block_index)
                    onStepChange(5)
                  }}
                >
                  <div className="ms__rblock-head">
                    <strong>{dateRange}</strong>
                    {isWin && <span className="ms__tag ms__tag--ok">Best in benchmark</span>}
                  </div>
                  <span className="ms__rblock-meta">
                    Pre-reveal spread score: <strong>{blk.spread_score.toFixed(4)}</strong>
                  </span>
                  <span className="ms__rblock-meta">
                    Chosen by: {blk.selected_by.length ? blk.selected_by.map((s) => SELECTOR_SHORT[s] ?? s).join(', ') : 'none'}
                  </span>
                  <span className="ms__rblock-cta">
                    {isPicked ? `Showing ${dateRange} ↓` : `Reveal ${dateRange} →`}
                  </span>
                </button>
              )
            })}
          </div>

          {clampedStep === 5 && revealedBlock && (() => {
            const ar = revealedBlock.after_reveal
            const out = OUTCOME_BADGE[ar.outcome_vs_before] ?? { text: ar.outcome_vs_before, cls: '' }
            const dateRange = blockDateLabel(activeReplay.period_label, revealedBlock.days)
            return (
              <div className="ms__replay-after" role="region" aria-label="Before and after reveal comparison">
                <div className="ms__headrow">
                  <strong>After revealing {dateRange} (+3 days → {ar.combined_days_count}/{activeReplay.days_in_month} days)</strong>
                  <span className={`ms__tag ${out.cls}`}>{out.text}</span>
                </div>
                <div className="ms__briefcard" style={{ marginTop: 10 }}>
                  <div className="ms__briefcol">
                    <span className="ms__vlabel">Before (21 visible days)</span>
                    <p style={{ margin: 0, color: 'var(--ivory)' }}>
                      <strong>{LABEL_PLAIN[activeReplay.before_masked.ai_verdict]}</strong>
                    </p>
                    <span className="ms__note">
                      AI {activeReplay.before_masked.ai_pred_rate.toFixed(4)} · |err| vs. Aqua {activeReplay.before_masked.abs_error_vs_aqua.toFixed(4)}
                    </span>
                  </div>
                  <div className="ms__briefcol ms__briefcol--def">
                    <span className="ms__vlabel">After revealing {dateRange} (24 days)</span>
                    <p style={{ margin: 0, color: 'var(--ivory)' }}>
                      <strong>{LABEL_PLAIN[ar.ai_verdict]}</strong>
                    </p>
                    <span className="ms__note">
                      AI {ar.ai_pred_rate.toFixed(4)} · |err| vs. Aqua <strong>{ar.abs_error_vs_aqua.toFixed(4)}</strong> (True full-month Aqua: {LABEL_PLAIN[activeReplay.aqua_reference_direction]})
                    </span>
                  </div>
                </div>

                <WhyThisResult
                  summary={`Revealing ${dateRange} added ${revealedBlock.revealed_viirs_d.toLocaleString()} fire cell-days across ${revealedBlock.revealed_viirs_o.toLocaleString()} clear cell-days, moving the Residual AI shift from ${activeReplay.before_masked.ai_effect_vs_baseline.toFixed(4)} to ${ar.ai_effect_vs_baseline.toFixed(4)} against the ±${ar.ai_gate_threshold.toFixed(4)} gate.`}
                  details={replayWhyDetails}
                  note="This simulated 9-day outage replay is separate from the 2019 historical calibration-week diagnostic in Expert mode."
                />
              </div>
            )
          })()}
        </section>
      )}
      </div>
    </div>
  )
}
