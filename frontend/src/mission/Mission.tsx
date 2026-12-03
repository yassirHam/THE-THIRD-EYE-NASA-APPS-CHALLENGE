import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Hud from '../components/Hud'
import AreaMap from '../lab/AreaMap'
import type { AreaView } from '../lab/model'
import {
  evaluateBriefingClaim,
  loadBenchmark,
  type BenchmarkCase,
  type ClaimParseResult,
  type DirectionLabel,
  type SensorSwitchBenchmark,
} from './benchmarkLoader'
import './mission.css'

type TabView = 'case' | 'results' | 'failures' | 'reproduce'
type JudgeCall = 'increase' | 'decrease' | 'insufficient_evidence' | null
type DeepTab = 'none' | 'matched' | 'reversal' | 'repair' | 'numbers'

const LABEL_PLAIN: Record<DirectionLabel, string> = {
  increase: 'Increase',
  decrease: 'Decrease',
  within_margin: 'Within margin',
  insufficient_evidence: 'Insufficient evidence',
  unavailable: 'Unavailable',
}

const METHOD_NAMES: Record<string, string> = {
  baseline_a_raw_handover: 'Raw handover (VIIRS − Aqua)',
  baseline_b_point_a_h: 'Single-factor Stage A (a_H)',
  baseline_seasonal_ratio: 'Seasonal-factor competitor (per-month)',
  baseline_d_stage_a_finite_audit: 'Stage A finite-factor audit',
  baseline_e_residual_ai: 'Residual AI (seasonal + coverage)',
  baseline_e_residual_ablation: 'Residual AI ablation (no residual)',
}

const SELECTOR_NAMES: Record<string, string> = {
  no_extra_check: 'No extra check',
  uncertainty_aware: 'Raw scenario spread (strongest MAE)',
  highest_activity: 'Highest pre-reveal VIIRS activity',
  ai_evidence_repair: 'AI Evidence Repair (obs-aware)',
  least_covered: 'Least usable coverage',
  random_mean_25_seeds: 'Random week (25-seed mean)',
}

const EXAMPLE_CLAIMS = [
  'British Columbia fire activity rose in September 2022.',
  'California fire activity decreased in July 2024.',
  'California fire activity increased in August 2020.',
]

function fmtRate(v: number | null | undefined, digits = 4): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  return v.toFixed(digits)
}

function fmtSigned(v: number | null | undefined, digits = 4): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function ReversalScale({ c }: { c: BenchmarkCase }) {
  const sc = c.reversal_analysis.scalar_reversal
  const ai = c.reversal_analysis.ai_reversal
  if (!c.reversal_analysis.available || !sc || !sc.reversal_possible || sc.equality_factor === null || sc.increase_boundary_factor === null) {
    return <p className="ms__sub">{sc?.reason ?? c.reversal_analysis.reason ?? 'Reversal analysis unavailable.'}</p>
  }

  const allVals = [
    sc.equality_factor,
    sc.increase_boundary_factor,
    ...(sc.decrease_boundary_factor !== null ? [sc.decrease_boundary_factor] : []),
    ...sc.stage_a_variants.map((v) => v.factor),
    ...(ai?.effective_factor ? [ai.effective_factor] : []),
  ]
  const rawMin = Math.min(...allVals)
  const rawMax = Math.max(...allVals)
  const span = Math.max(0.25, rawMax - rawMin)
  const lo = Math.max(0, rawMin - span * 0.22)
  const hi = rawMax + span * 0.22
  const pos = (val: number) => `${Math.max(2, Math.min(98, ((val - lo) / (hi - lo)) * 100)).toFixed(2)}%`
  const dnPos = sc.decrease_boundary_factor !== null ? ((sc.decrease_boundary_factor - lo) / (hi - lo)) * 100 : 0
  const upPos = ((sc.increase_boundary_factor - lo) / (hi - lo)) * 100

  return (
    <div className="ms__rev">
      <p className="ms__sub">{sc.plain_explanation}</p>
      <div className="ms__scale" aria-label="Correction factor reversal scale">
        <div className="ms__scale-zones">
          {sc.decrease_possible && (
            <div className="ms__zone ms__zone--dec" style={{ left: '0%', width: `${Math.max(0, Math.min(100, dnPos))}%` }}>Decrease</div>
          )}
          <div
            className="ms__zone ms__zone--margin"
            style={{
              left: `${Math.max(0, Math.min(100, dnPos))}%`,
              width: `${Math.max(2, Math.min(100, upPos) - Math.max(0, Math.min(100, dnPos)))}%`,
            }}
          >
            Margin
          </div>
          <div className="ms__zone ms__zone--inc" style={{ left: `${Math.max(0, Math.min(100, upPos))}%`, right: '0%' }}>Increase</div>
        </div>
        <div className="ms__tick" style={{ left: pos(sc.equality_factor) }}><span>equal at {sc.equality_factor.toFixed(2)}×</span></div>
        {sc.stage_a_variants.map((v) => (
          <div
            key={v.variant_id}
            className={`ms__dot ${v.variant_id === 'full_training' ? 'ms__dot--full' : 'ms__dot--loyo'}`}
            style={{ left: pos(v.factor) }}
            title={`${v.variant_id}: ${v.factor.toFixed(3)}×`}
          />
        ))}
        {ai?.effective_factor && (
          <div className="ms__dot ms__dot--ai" style={{ left: pos(ai.effective_factor) }} title={`AI effective factor: ${ai.effective_factor.toFixed(3)}×`} />
        )}
      </div>
      <div className="ms__rev-foot">
        <span><i className="ms__sw ms__sw--full" /> Fitted 2016–2018 factor ({sc.stage_a_variants.find((v) => v.variant_id === 'full_training')?.factor.toFixed(2)}×)</span>
        <span><i className="ms__sw ms__sw--loyo" /> Leave-one-year-out sensitivity ({sc.stage_a_envelope ? `${sc.stage_a_envelope[0].toFixed(2)}–${sc.stage_a_envelope[1].toFixed(2)}×` : '—'})</span>
        {ai?.effective_factor && <span><i className="ms__sw ms__sw--ai" /> Residual AI ({ai.effective_factor.toFixed(2)}×)</span>}
      </div>
      <p className="ms__note">
        {sc.envelope_label}.{ai ? ` AI error needed to flip sign: ${fmtRate(ai.rate_error_to_flip_sign)} (${ai.error_to_flip_in_sigma ?? '—'}σ).` : ''}
      </p>
    </div>
  )
}

export default function Mission() {
  const [params, setParams] = useSearchParams()
  const initialTab = (['case', 'results', 'failures', 'reproduce'].includes(params.get('view') ?? '')
    ? params.get('view')
    : 'case') as TabView

  const [tab, setTab] = useState<TabView>(initialTab)
  const [bench, setBench] = useState<SensorSwitchBenchmark | null>(null)
  const [loading, setLoading] = useState(true)
  const [caseId, setCaseId] = useState<string>(params.get('case') ?? '')
  const [regionFilter, setRegionFilter] = useState<string>('GAUL-826')

  // Calm progressive flow state
  const [judgeCall, setJudgeCall] = useState<JudgeCall>(null)
  const [targetSensor, setTargetSensor] = useState<'VIIRS' | 'MODIS'>('VIIRS')
  const [revealed, setRevealed] = useState(false)
  const [deepTab, setDeepTab] = useState<DeepTab>('none')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickedCandidateId, setPickedCandidateId] = useState<string | null>(null)

  // Claim checker inside picker drawer
  const [claimInput, setClaimInput] = useState('')
  const [claimResult, setClaimResult] = useState<ClaimParseResult | null>(null)

  // Results tab state
  const [resultsScope, setResultsScope] = useState<'eligible72' | 'all96'>('eligible72')
  const [showExtraTables, setShowExtraTables] = useState(false)
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null)

  useEffect(() => {
    document.title = 'Sensor-Switch Mission - THE THIRD EYE'
    loadBenchmark(`${import.meta.env.BASE_URL}artifacts/`).then((loaded) => {
      setBench(loaded)
      if (loaded) {
        const req = params.get('case')
        const startId = req && loaded.cases.some((c) => c.case_id === req)
          ? req
          : loaded.featured_demo_case_id
        setCaseId(startId)
        const found = loaded.cases.find((c) => c.case_id === startId)
        if (found) setRegionFilter(found.region_id)
      }
    }).finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    const v = params.get('view') as TabView | null
    if (v && ['case', 'results', 'failures', 'reproduce'].includes(v)) setTab(v)
    const c = params.get('case')
    if (c && bench?.cases.some((item) => item.case_id === c)) selectCase(c)
  }, [params, bench])

  const selectCase = (id: string) => {
    setCaseId(id)
    setJudgeCall(null)
    setTargetSensor('VIIRS')
    setRevealed(false)
    setDeepTab('none')
    setPickedCandidateId(null)
    const found = bench?.cases.find((c) => c.case_id === id)
    if (found) setRegionFilter(found.region_id)
  }

  const switchTab = (next: TabView) => {
    setTab(next)
    setParams((prev) => {
      const p = new URLSearchParams(prev)
      p.set('view', next)
      return p
    })
  }

  const activeCase = useMemo(
    () => bench?.cases.find((c) => c.case_id === caseId) ?? bench?.cases[0],
    [bench, caseId],
  )
  const regionCases = useMemo(
    () => bench?.cases.filter((c) => c.region_id === regionFilter) ?? [],
    [bench, regionFilter],
  )
  const mapAreas: AreaView[] = useMemo(() => {
    if (!bench) return []
    return bench.geographic_scope.regions.map((r) => ({
      id: r.region_id,
      name: r.region_name,
      rawOnly: false,
      role: r.role as AreaView['role'],
      entries: [],
      limitation: 'Evaluated on 2016–2018 overlap; 2020–2021 sealed.',
      access: 'evaluated',
    }))
  }, [bench])

  const handleSelectRegion = (rid: string) => {
    setRegionFilter(rid)
    if (!bench) return
    const inReg = bench.cases.filter((c) => c.region_id === rid && c.split === 'open_applicability_2022_2025')
    const pick = inReg.find((c) => c.paired_comparison_eligible && c.flags.raw_wrong_direction) ?? inReg[0]
    if (pick) selectCase(pick.case_id)
  }

  const handleCheckClaim = (sentence?: string) => {
    if (!bench) return
    const q = sentence ?? claimInput
    if (sentence !== undefined) setClaimInput(sentence)
    const res = evaluateBriefingClaim(q, bench)
    setClaimResult(res)
    if (res.status === 'matched' && res.matchedCase) {
      selectCase(res.matchedCase.case_id)
      if (res.claimedDirection === 'increase' || res.claimedDirection === 'decrease') {
        setJudgeCall(res.claimedDirection)
      }
      setPickerOpen(false)
    }
  }

  const copyCommand = (cmd: string) => {
    navigator.clipboard?.writeText(cmd).catch(() => {})
    setCopiedCmd(cmd)
    window.setTimeout(() => setCopiedCmd(null), 1500)
  }

  const activeRegionModel = activeCase && bench ? bench.residual_ai_models.by_region[activeCase.region_id] : undefined
  const pickedCand = activeCase?.evidence_repair?.interactive_candidates.find((c) => c.candidate_id === pickedCandidateId)
  const aiCand = activeCase?.evidence_repair?.interactive_candidates.find((c) => c.selected_by.includes('ai_evidence_repair'))

  const scoreBlock = bench
    ? (resultsScope === 'eligible72'
      ? (bench.scores_eligible_paired_2022_2025 ?? bench.scores_open_applicability_2022_2025)
      : bench.scores_open_applicability_2022_2025)
    : null
  const erBlock = bench
    ? (bench.evidence_repair_experiment_eligible ?? bench.evidence_repair_experiment)
    : null

  const storyCases = bench ? [
    { id: bench.featured_demo_case_id, tag: '1 · Supported trend', sub: 'BC · Sep 2022 (30/30 days)' },
    { id: bench.featured_incomplete_case_id ?? 'GAUL-3218:2024-07', tag: '2 · Missing days', sub: 'CA · Jul 2024 (20/31 VIIRS)' },
    { id: bench.featured_failure_case_id, tag: '3 · Model failure', sub: 'BC · Nov 2022 (Stage A flip)' },
  ] : []

  const stepNum = revealed ? (deepTab !== 'none' ? 3 : 2) : (judgeCall ? 2 : 1)

  return (
    <Hud
      className="mission"
      objective={{ title: 'Sensor-Switch Mission', hint: 'One case at a time. Switch the satellite.' }}
      top={
        <nav className="ms__tabs" aria-label="Mission sections">
          <button type="button" className="chip" aria-pressed={tab === 'case'} onClick={() => switchTab('case')}>Guided case</button>
          <button type="button" className="chip" aria-pressed={tab === 'results'} onClick={() => switchTab('results')}>Results</button>
          <button type="button" className="chip" aria-pressed={tab === 'failures'} onClick={() => switchTab('failures')}>Real failure</button>
          <button type="button" className="chip" aria-pressed={tab === 'reproduce'} onClick={() => switchTab('reproduce')}>Reproduce</button>
          <Link className="chip chip--quiet" to="/pilot">Blind Pilot</Link>
        </nav>
      }
      bottom={
        <>
          <Link className="chip" to="/">Home</Link>
          <Link className="chip chip--quiet" to="/lab">Research Lab</Link>
          <Link className="chip chip--quiet" to="/pilot">Blind Pilot</Link>
        </>
      }
    >
      <div className="ms__scroll">
        <div className="ms__container">
          {loading && <section className="ms__card"><p className="ms__sub">Loading verified MODIS/VIIRS benchmark…</p></section>}
          {!loading && !bench && <section className="ms__card"><p className="ms__sub">Benchmark bundle not found.</p></section>}

          {/* ===================== TAB 1: GUIDED CASE ===================== */}
          {bench && tab === 'case' && activeCase && (
            <>
              {/* 3 CURATED STORY PILLS + COLLAPSIBLE MAP/CLAIM PICKER */}
              <div className="ms__storybar">
                <div className="ms__stories" role="group" aria-label="Three guided examples">
                  {storyCases.map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      className={`ms__storybtn ${activeCase.case_id === sc.id ? 'is-active' : ''}`}
                      onClick={() => selectCase(sc.id)}
                    >
                      <strong>{sc.tag}</strong>
                      <span>{sc.sub}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="chip chip--quiet"
                  aria-expanded={pickerOpen}
                  onClick={() => setPickerOpen((v) => !v)}
                >
                  {pickerOpen ? 'Close picker' : 'Map, cases & claim check'}
                </button>
              </div>

              {/* COLLAPSIBLE DRAWER: Interactive Map + Month Selector + Deterministic Claim Checker */}
              {pickerOpen && (
                <section className="ms__drawer" aria-label="Choose a region, month, or test a sentence">
                  <div className="ms__drawer-col">
                    <p className="ms__kicker">Pick a region on the map</p>
                    <AreaMap areas={mapAreas} selected={regionFilter} onSelect={handleSelectRegion} compact />
                  </div>
                  <div className="ms__drawer-col">
                    <p className="ms__kicker">Pick any evaluated month ({bench.cases.length} total)</p>
                    <select
                      className="ms__select"
                      value={activeCase.case_id}
                      onChange={(e) => { selectCase(e.target.value); setPickerOpen(false) }}
                      aria-label="Select scored month"
                    >
                      {regionCases.map((c) => (
                        <option key={c.case_id} value={c.case_id}>
                          {c.period_label} · {c.paired_comparison_eligible ? 'Complete' : `Partial (${c.coverage_check.viirs_days_with_file}/${c.coverage_check.days_in_period}d)`}
                          {c.flags.raw_wrong_direction ? ' · Raw mismatch' : ''}
                        </option>
                      ))}
                    </select>

                    <p className="ms__kicker" style={{ marginTop: 14 }}>Or type a briefing sentence (deterministic check)</p>
                    <form className="ms__claimform" onSubmit={(e) => { e.preventDefault(); handleCheckClaim() }}>
                      <label className="sr-only" htmlFor="claim-input">Seasonal briefing claim</label>
                      <input
                        id="claim-input"
                        type="text"
                        value={claimInput}
                        onChange={(e) => setClaimInput(e.target.value)}
                        placeholder="e.g. British Columbia fire activity rose in September 2022"
                      />
                      <button type="submit" className="chip">Check</button>
                    </form>
                    <div className="ms__presets">
                      {EXAMPLE_CLAIMS.map((ex) => (
                        <button key={ex} type="button" className="ms__preset" onClick={() => handleCheckClaim(ex)}>{ex}</button>
                      ))}
                    </div>
                    {claimResult && (
                      <div className={`ms__notice ms__notice--${claimResult.status}`} role="status">
                        {claimResult.message}
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* STEP INDICATOR */}
              <div className="ms__stepper" aria-label="Progress">
                <span className={stepNum >= 1 ? 'is-on' : ''}>1. Make your call</span>
                <span className={stepNum >= 2 ? 'is-on' : ''}>2. Switch the satellite</span>
                <span className={stepNum >= 3 ? 'is-on' : ''}>3. Inspect evidence</span>
              </div>

              {/* MAIN SINGLE-FOCUS CARD */}
              <section className="ms__card ms__card--main">
                <div className="ms__card-meta">
                  <span className="ms__id">{activeCase.case_id}</span>
                  <span>{activeCase.region_name} · {activeCase.period_label}</span>
                  <span className={`ms__tag ${activeCase.paired_comparison_eligible ? 'ms__tag--ok' : 'ms__tag--warn'}`}>
                    {activeCase.paired_comparison_eligible
                      ? `Complete (${activeCase.coverage_check.viirs_days_with_file}/${activeCase.coverage_check.days_in_period} days)`
                      : `Incomplete VIIRS (${activeCase.coverage_check.viirs_days_with_file}/${activeCase.coverage_check.days_in_period} days)`}
                  </span>
                </div>

                <h2 className="ms__title">
                  Would you report a fire trend for {activeCase.region_name} in {activeCase.period_label}?
                </h2>
                <p className="ms__sub">
                  Compared against {activeCase.baseline_label}. Unit: detected fire cell-days per 1,000 usable land cell-days (margin ±{activeCase.practical_margin_tau}).
                </p>

                {!activeCase.paired_comparison_eligible && (
                  <div className="ms__banner ms__banner--warn">
                    <strong>Calendar coverage check failed:</strong> Aqua has {activeCase.coverage_check.aqua_days_with_file}/{activeCase.coverage_check.days_in_period} days, while VIIRS only has {activeCase.coverage_check.viirs_days_with_file}/{activeCase.coverage_check.days_in_period} days. Under our unified rule, THE THIRD EYE withholds a directional verdict for this month.
                  </div>
                )}

                {/* CLEAN VISUAL COMPARISON BARS + 1-CLICK SATELLITE TOGGLE */}
                {(() => {
                  const baseRate = activeCase.observations.aqua_baseline_rate
                  const shownTarget = targetSensor === 'VIIRS'
                    ? activeCase.observations.viirs_target_rate
                    : (activeCase.observations.aqua_target_rate ?? 0)
                  const aiRate = activeCase.predictions.residual_ai.target_rate ?? 0
                  const maxVal = Math.max(baseRate, activeCase.observations.viirs_target_rate, activeCase.observations.aqua_target_rate ?? 0, aiRate, 0.02) * 1.15
                  const pct = (v: number) => `${Math.max(3, (v / maxVal) * 100).toFixed(1)}%`
                  return (
                    <div className="ms__chart">
                      <div className="ms__switchrow">
                        <span>Satellite for {activeCase.period_label}:</span>
                        <div className="ms__toggle" role="group" aria-label="Switch satellite">
                          <button
                            type="button"
                            className={`ms__tbtn ${targetSensor === 'VIIRS' ? 'is-viirs' : ''}`}
                            aria-pressed={targetSensor === 'VIIRS'}
                            onClick={() => setTargetSensor('VIIRS')}
                          >
                            VIIRS / Suomi NPP (Raw handover)
                          </button>
                          <button
                            type="button"
                            className={`ms__tbtn ${targetSensor === 'MODIS' ? 'is-modis' : ''}`}
                            aria-pressed={targetSensor === 'MODIS'}
                            onClick={() => { setTargetSensor('MODIS'); setRevealed(true) }}
                          >
                            MODIS / Aqua (Same-sensor check)
                          </button>
                        </div>
                      </div>

                      <div className="ms__barlist">
                        <div className="ms__baritem">
                          <span className="ms__barlbl">Earlier · {activeCase.baseline_label} (Aqua)</span>
                          <div className="ms__track"><div className="ms__fill ms__fill--aqua" style={{ width: pct(baseRate) }} /></div>
                          <span className="ms__num">{fmtRate(baseRate)}</span>
                        </div>
                        <div className="ms__baritem">
                          <span className="ms__barlbl">Later · {activeCase.period_label} ({targetSensor === 'VIIRS' ? 'VIIRS raw' : 'Aqua reference'})</span>
                          <div className="ms__track">
                            <div className={`ms__fill ${targetSensor === 'VIIRS' ? 'ms__fill--viirs' : 'ms__fill--aqua'}`} style={{ width: pct(shownTarget) }} />
                          </div>
                          <span className="ms__num">{fmtRate(shownTarget)}</span>
                        </div>
                        {(judgeCall !== null || revealed) && (
                          <div className="ms__baritem ms__baritem--ai">
                            <span className="ms__barlbl">AI estimate (Aqua scale, from VIIRS only)</span>
                            <div className="ms__track"><div className="ms__fill ms__fill--ai" style={{ width: pct(aiRate) }} /></div>
                            <span className="ms__num">{fmtRate(aiRate)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })()}

                {/* STEP 1 ACTION: MAKE YOUR CALL */}
                <div className="ms__call">
                  <span className="ms__call-lbl">Step 1 · Your briefing call:</span>
                  <div className="ms__call-btns" role="group" aria-label="Choose briefing verdict">
                    <button type="button" className="chip" aria-pressed={judgeCall === 'increase'} onClick={() => { setJudgeCall('increase'); setRevealed(true) }}>Report increase</button>
                    <button type="button" className="chip" aria-pressed={judgeCall === 'decrease'} onClick={() => { setJudgeCall('decrease'); setRevealed(true) }}>Report decrease</button>
                    <button type="button" className="chip" aria-pressed={judgeCall === 'insufficient_evidence'} onClick={() => { setJudgeCall('insufficient_evidence'); setRevealed(true) }}>Hold back</button>
                    {!revealed && (
                      <button type="button" className="chip chip--quiet" onClick={() => { setRevealed(true); setTargetSensor('MODIS') }}>
                        Skip to reveal
                      </button>
                    )}
                  </div>
                </div>

                {/* STEP 2: CLEAN 3-VERDICT SUMMARY (SHOWN ONLY AFTER DECISION OR SATELLITE SWITCH) */}
                {revealed && (
                  <div className="ms__verdicts" aria-label="Three-part verdict">
                    <div className="ms__vbox">
                      <span className="ms__kicker">Raw handover</span>
                      <strong>{LABEL_PLAIN[activeCase.predictions.raw_handover.label]}</strong>
                      <p>Apparent change {fmtSigned(activeCase.predictions.raw_handover.effect)} (coverage {(activeCase.observations.viirs_usable_fraction * 100).toFixed(0)}%).</p>
                    </div>

                    <div className="ms__vbox ms__vbox--ai">
                      <span className="ms__kicker">THE THIRD EYE AI</span>
                      <strong>{LABEL_PLAIN[activeCase.predictions.residual_ai.label]}</strong>
                      <p>
                        {activeCase.predictions.residual_ai.withhold_reason
                          ?? `Estimated change ${fmtSigned(activeCase.predictions.residual_ai.effect)} (a_H=${activeCase.predictions.stage_a_point.a_h?.toFixed(2)} + learned residual ${fmtSigned(activeCase.predictions.residual_ai.learned_residual)}).`}
                      </p>
                    </div>

                    <div className="ms__vbox">
                      <span className="ms__kicker">Aqua same-sensor check</span>
                      <strong>{LABEL_PLAIN[activeCase.reference_aqua_to_aqua.label]}</strong>
                      <p>
                        Aqua observed {fmtSigned(activeCase.reference_aqua_to_aqua.effect)}.
                        {judgeCall && (
                          <> Your call ({LABEL_PLAIN[judgeCall]}): <b>{judgeCall === activeCase.reference_aqua_to_aqua.label ? 'matched' : judgeCall === 'insufficient_evidence' ? 'held back' : 'disagreed'}</b>.</>
                        )}
                      </p>
                    </div>
                  </div>
                )}

                {/* STEP 3: OPTIONAL DEEP-DIVE TABS (COLLAPSED BY DEFAULT SO ZERO CLUTTER) */}
                {revealed && (
                  <div className="ms__deep">
                    <div className="ms__deep-tabs" role="group" aria-label="Inspect deeper evidence">
                      {activeCase.matched_date_diagnostic && (
                        <button type="button" className="chip" aria-pressed={deepTab === 'matched'} onClick={() => setDeepTab(deepTab === 'matched' ? 'none' : 'matched')}>
                          3-View Matched-Date Proof ({activeCase.matched_date_diagnostic.view_2_matched_dates_fixed_aqua.share_of_total_gap_percent ?? '—'}% missing dates)
                        </button>
                      )}
                      <button type="button" className="chip chip--quiet" aria-pressed={deepTab === 'reversal'} onClick={() => setDeepTab(deepTab === 'reversal' ? 'none' : 'reversal')}>
                        What would flip this answer?
                      </button>
                      {activeCase.evidence_repair && (
                        <button type="button" className="chip chip--quiet" aria-pressed={deepTab === 'repair'} onClick={() => setDeepTab(deepTab === 'repair' ? 'none' : 'repair')}>
                          Check 1 archived week (Evidence Repair)
                        </button>
                      )}
                      <button type="button" className="chip chip--quiet" aria-pressed={deepTab === 'numbers'} onClick={() => setDeepTab(deepTab === 'numbers' ? 'none' : 'numbers')}>
                        Exact counts, AI weights & download
                      </button>
                    </div>

                    {deepTab === 'matched' && activeCase.matched_date_diagnostic && (() => {
                      const md = activeCase.matched_date_diagnostic
                      return (
                        <div className="ms__deep-body">
                          <span className="ms__kicker">3-View Matched-Date Decomposition · Separates missing dates from sensor change</span>
                          <div className="ms__verdicts" style={{ marginTop: 8 }}>
                            <div className="ms__vbox">
                              <span className="ms__kicker">View 1 · All available days</span>
                              <strong>Gap {fmtSigned(md.total_raw_gap_viirs_minus_aqua)}</strong>
                              <p>
                                Aqua ({md.aqua_days_present}d): <b>{fmtRate(md.view_1_available_days.aqua_rate)}</b> ({LABEL_PLAIN[md.view_1_available_days.aqua_direction]}).<br />
                                VIIRS ({md.viirs_days_present}d): <b>{fmtRate(md.view_1_available_days.viirs_rate)}</b> ({LABEL_PLAIN[md.view_1_available_days.viirs_direction]}).
                              </p>
                            </div>
                            <div className="ms__vbox ms__vbox--ai">
                              <span className="ms__kicker">View 2 · Same {md.shared_dates_count} dates (fixed Aqua)</span>
                              <strong>{md.view_2_matched_dates_fixed_aqua.share_of_total_gap_percent ?? '—'}% is missing dates</strong>
                              <p>
                                Restricting Aqua to VIIRS’s {md.shared_dates_count} dates drops Aqua from {fmtRate(md.view_1_available_days.aqua_rate)} to <b>{fmtRate(md.view_2_matched_dates_fixed_aqua.aqua_matched_rate)}</b> ({fmtSigned(md.view_2_matched_dates_fixed_aqua.date_selection_shift)} shift before switching sensors).
                              </p>
                            </div>
                            <div className="ms__vbox">
                              <span className="ms__kicker">View 3 · Same dates & common pixels</span>
                              <strong>{md.view_3_same_date_sensor_and_common_pixel.share_of_total_gap_percent ?? '—'}% is sensor shift</strong>
                              <p>
                                Remaining sensor shift: {fmtSigned(md.view_3_same_date_sensor_and_common_pixel.sensor_shift_on_shared_dates)}. On {md.view_3_same_date_sensor_and_common_pixel.common_pixel_o_total.toLocaleString()} mutually usable cell-days: Aqua {fmtRate(md.view_3_same_date_sensor_and_common_pixel.common_pixel_aqua_rate)} vs VIIRS {fmtRate(md.view_3_same_date_sensor_and_common_pixel.common_pixel_viirs_rate)} (ratio {md.view_3_same_date_sensor_and_common_pixel.common_pixel_ratio_aqua_over_viirs?.toFixed(2) ?? '—'}×).
                              </p>
                            </div>
                          </div>
                          {md.missing_viirs_dates.length > 0 && (
                            <p className="ms__note" style={{ marginTop: 8 }}>
                              Missing VIIRS UTC dates ({md.missing_viirs_dates.length}): {md.missing_viirs_dates.join(', ')}.
                            </p>
                          )}
                        </div>
                      )
                    })()}

                    {deepTab === 'reversal' && (
                      <div className="ms__deep-body">
                        <ReversalScale c={activeCase} />
                      </div>
                    )}

                    {deepTab === 'repair' && activeCase.evidence_repair && (
                      <div className="ms__deep-body">
                        <p className="ms__sub">
                          <strong>Open development experiment (budget = 1 archived 2019 development week):</strong> pick one week from the previously inspected 2019 development pool (excluded from current 2016–2018 fitting) using only pre-reveal VIIRS rate & coverage to see what revealing its Aqua observation changes (zero automatic uncertainty shrinkage).
                        </p>
                        <div className="ms__candgrid">
                          {activeCase.evidence_repair.interactive_candidates.slice(0, 4).map((cand) => (
                            <button
                              key={cand.candidate_id}
                              type="button"
                              className={`ms__cand ${pickedCandidateId === cand.candidate_id ? 'is-picked' : ''}`}
                              onClick={() => setPickedCandidateId(cand.candidate_id)}
                            >
                              <strong>{cand.period_label}</strong>
                              <span>VIIRS {fmtRate(cand.viirs_r)} · {(cand.viirs_usable_fraction * 100).toFixed(0)}% cov</span>
                              {cand.selected_by.length > 0 && (
                                <em>{cand.selected_by.map((s) => (s === 'ai_evidence_repair' ? 'AI choice' : s.replace(/_/g, ' '))).join(' · ')}</em>
                              )}
                            </button>
                          ))}
                        </div>
                        {pickedCand && (
                          <div className="ms__er-out">
                            <div>
                              <span className="ms__kicker">Your choice ({pickedCand.period_label})</span>
                              <p>Revealed Aqua: <b>{fmtRate(pickedCand.reveal.revealed_aqua_r)}</b> → Updated estimate <b>{fmtRate(pickedCand.reveal.updated_target_rate)}</b> ({pickedCand.reveal.after_reveal_status.replace(/_/g, ' ')}).</p>
                            </div>
                            {aiCand && (
                              <div>
                                <span className="ms__kicker">AI choice ({aiCand.period_label})</span>
                                <p>Revealed Aqua: <b>{fmtRate(aiCand.reveal.revealed_aqua_r)}</b> → Updated estimate <b>{fmtRate(aiCand.reveal.updated_target_rate)}</b> ({aiCand.reveal.after_reveal_status.replace(/_/g, ' ')}).</p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {deepTab === 'numbers' && (
                      <div className="ms__deep-body">
                        <dl className="ms__kv">
                          <div><dt>Aqua baseline (D / O)</dt><dd>{activeCase.observations.aqua_baseline_d.toLocaleString()} / {activeCase.observations.aqua_baseline_o.toLocaleString()}</dd></div>
                          <div><dt>VIIRS target (D / O)</dt><dd>{activeCase.observations.viirs_target_d.toLocaleString()} / {activeCase.observations.viirs_target_o.toLocaleString()}</dd></div>
                          <div><dt>Aqua target (D / O)</dt><dd>{activeCase.observations.aqua_target_d?.toLocaleString() ?? '—'} / {activeCase.observations.aqua_target_o?.toLocaleString() ?? '—'}</dd></div>
                          <div><dt>2016–2018 LOYO OOF σ_hat</dt><dd>{fmtRate(activeCase.predictions.residual_ai.sigma_hat)}</dd></div>
                        </dl>
                        {activeRegionModel && (
                          <p className="ms__note">
                            Top learned Ridge features (trained strictly on 2016–2018):{' '}
                            {activeRegionModel.top_learned_effects.slice(0, 3).map((f) => `${f.feature} (${fmtSigned(f.standardized_weight, 4)})`).join(', ')}.
                          </p>
                        )}
                        <div className="ms__btnrow">
                          <button type="button" className="chip chip--quiet" onClick={() => downloadFile(`${activeCase.case_id.replace(':', '_')}.json`, JSON.stringify(activeCase, null, 2), 'application/json')}>Download JSON</button>
                          <button type="button" className="chip chip--quiet" onClick={() => downloadFile(`${activeCase.case_id.replace(':', '_')}.csv`, `case_id,region,period,eligible,aqua_base,viirs_r,ai_rate,aqua_ref\n${activeCase.case_id},${activeCase.region_name},${activeCase.period_label},${activeCase.paired_comparison_eligible},${activeCase.observations.aqua_baseline_rate},${activeCase.observations.viirs_target_rate},${activeCase.predictions.residual_ai.target_rate},${activeCase.observations.aqua_target_rate ?? ''}\n`, 'text/csv')}>Download CSV</button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>

              <p className="ms__note">
                Aqua MODIS is a same-sensor satellite reference, not ground-truth fire count. 2020–2021 remains sealed and excluded. FIRMS points never enter rates or verdicts.
              </p>
            </>
          )}

          {/* ===================== TAB 2: RESULTS (CLEAN 2-TABLE LAYOUT) ===================== */}
          {bench && tab === 'results' && scoreBlock && (
            <div className="ms__stack">
              <section className="ms__card">
                <span className="ms__kicker">Table 1 · Continuous numeric accuracy (all predictions, including withheld months)</span>
                <h2 className="ms__title">What did the learned residual add?</h2>
                <p className="ms__sub">
                  Descriptive open-data mean absolute error (MAE) across every region-month. Single-factor correction delivers most of the gain; the seasonal + coverage residual adds a consistent secondary improvement on identical observations.
                </p>
                <div className="ms__tablewrap">
                  <table className="ms__table">
                    <thead>
                      <tr>
                        <th>Open-data scope (2022–2025)</th>
                        <th>Raw handover</th>
                        <th>Single-factor a_H</th>
                        <th>Seasonal competitor (LMA-style)</th>
                        <th>Residual AI</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="is-hi">
                        <td><strong>72 months paired-eligible (Primary pooled)</strong></td>
                        <td>{fmtRate(bench.scores_eligible_paired_2022_2025?.all_predictions_mae_table?.baseline_a_raw_handover?.mae, 5)}</td>
                        <td>{fmtRate(bench.scores_eligible_paired_2022_2025?.all_predictions_mae_table?.baseline_b_point_a_h?.mae, 5)}</td>
                        <td>{fmtRate(bench.scores_eligible_paired_2022_2025?.all_predictions_mae_table?.baseline_seasonal_ratio?.mae, 5)}</td>
                        <td><strong>{fmtRate(bench.scores_eligible_paired_2022_2025?.all_predictions_mae_table?.baseline_e_residual_ai?.mae, 5)}</strong></td>
                      </tr>
                      {bench.regional_competitor_comparison && (
                        <>
                          <tr>
                            <td>↳ California only ({bench.regional_competitor_comparison.n_ca} eligible months)</td>
                            <td>{fmtRate(bench.regional_competitor_comparison.by_method.raw_handover['GAUL-3218'], 5)}</td>
                            <td>{fmtRate(bench.regional_competitor_comparison.by_method.stage_a_point['GAUL-3218'], 5)}</td>
                            <td><strong>{fmtRate(bench.regional_competitor_comparison.by_method.seasonal_ratio['GAUL-3218'], 5)}</strong></td>
                            <td>{fmtRate(bench.regional_competitor_comparison.by_method.residual_ai['GAUL-3218'], 5)}</td>
                          </tr>
                          <tr>
                            <td>↳ British Columbia only ({bench.regional_competitor_comparison.n_bc} eligible months)</td>
                            <td>{fmtRate(bench.regional_competitor_comparison.by_method.raw_handover['GAUL-826'], 5)}</td>
                            <td>{fmtRate(bench.regional_competitor_comparison.by_method.stage_a_point['GAUL-826'], 5)}</td>
                            <td className="is-bad">{fmtRate(bench.regional_competitor_comparison.by_method.seasonal_ratio['GAUL-826'], 5)}</td>
                            <td><strong>{fmtRate(bench.regional_competitor_comparison.by_method.residual_ai['GAUL-826'], 5)}</strong></td>
                          </tr>
                        </>
                      )}
                      <tr>
                        <td>All 96 months including 24 partial months (Sensitivity)</td>
                        <td>{fmtRate(bench.scores_open_applicability_2022_2025.all_predictions_mae_table?.baseline_a_raw_handover?.mae, 5)}</td>
                        <td>{fmtRate(bench.scores_open_applicability_2022_2025.all_predictions_mae_table?.baseline_b_point_a_h?.mae, 5)}</td>
                        <td>{fmtRate(bench.scores_open_applicability_2022_2025.all_predictions_mae_table?.baseline_seasonal_ratio?.mae, 5)}</td>
                        <td><strong>{fmtRate(bench.scores_open_applicability_2022_2025.all_predictions_mae_table?.baseline_e_residual_ai?.mae, 5)}</strong></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                {bench.regional_competitor_comparison && (
                  <p className="ms__note">{bench.regional_competitor_comparison.honest_finding}</p>
                )}
              </section>

              {bench.matched_date_experiment && (
                <section className="ms__card">
                  <span className="ms__kicker">Flagship Experiment · Frozen Missing-Day Stress Test across all 72 complete months</span>
                  <h2 className="ms__title">Why missing dates break even calibrated sensors</h2>
                  <p className="ms__sub">
                    In California July 2024 (20/31 VIIRS days), missing dates alone caused <strong>{bench.matched_date_experiment.featured_diagnostic.view_2_matched_dates_fixed_aqua.share_of_total_gap_percent}%</strong> of the apparent drop before any sensor switch. Applying frozen missing-day gaps to all 72 complete 2022–2025 months shows how often directions flip without a coverage gate.
                  </p>
                  <div className="ms__tablewrap">
                    <table className="ms__table">
                      <thead>
                        <tr>
                          <th>Frozen missing-day mask (n = 72)</th>
                          <th>Aqua flips (dates alone)</th>
                          <th>Stage A flips</th>
                          <th>Stage A MAE (complete → masked)</th>
                          <th>Unguarded AI flips</th>
                          <th>THE THIRD EYE false verdicts</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(bench.matched_date_experiment.stress_test.by_pattern).map(([pid, row]) => (
                          <tr key={pid}>
                            <td><strong>{row.label}</strong></td>
                            <td className="is-bad">{row.aqua_same_sensor_direction_changed_by_dates_alone} / {row.n_complete_months_tested}</td>
                            <td className="is-bad">{row.stage_a_direction_changed} / {row.n_complete_months_tested}</td>
                            <td>{fmtRate(row.stage_a_mae_complete, 5)} → <strong className="is-bad">{fmtRate(row.stage_a_mae_under_mask, 5)}</strong></td>
                            <td className="is-bad">{row.ai_unguarded_direction_changed} / {row.n_complete_months_tested}</td>
                            <td className="is-good"><strong>{row.third_eye_false_verdicts_issued}</strong> (all {row.third_eye_coverage_gate_withheld} withheld)</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              <section className="ms__card">
                <div className="ms__headrow">
                  <div>
                    <span className="ms__kicker">Table 2 · Issued decisions & full confusion breakdown</span>
                    <h2 className="ms__title">Exact errors vs. abstentions</h2>
                  </div>
                  <div className="ms__toggle" role="group" aria-label="Select scope">
                    <button type="button" className={`ms__tbtn ${resultsScope === 'eligible72' ? 'is-viirs' : ''}`} onClick={() => setResultsScope('eligible72')}>
                      72 Paired-Eligible (Primary)
                    </button>
                    <button type="button" className={`ms__tbtn ${resultsScope === 'all96' ? 'is-modis' : ''}`} onClick={() => setResultsScope('all96')}>
                      All 96 (Sensitivity)
                    </button>
                  </div>
                </div>
                <p className="ms__sub">
                  Distinguishes opposite-direction reversals, missed changes (predicted within margin when Aqua moved), unsupported claims (claimed change when Aqua stayed within ±0.01), and withheld verdicts.
                </p>

                <div className="ms__tablewrap">
                  <table className="ms__table">
                    <thead>
                      <tr>
                        <th>Method</th>
                        <th>Correct dir.</th>
                        <th>Reversals</th>
                        <th>Missed changes</th>
                        <th>Unsupported claims</th>
                        <th>Withheld (decisive / margin)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(METHOD_NAMES).map(([k, label]) => {
                        const m = scoreBlock.methods[k]
                        const c = m?.confusion_breakdown
                        if (!m || !c) return null
                        return (
                          <tr key={k} className={k === 'baseline_e_residual_ai' ? 'is-hi' : ''}>
                            <td><strong>{label}</strong></td>
                            <td>{c.correct_directional} / {m.n_decisive_reference_cases}</td>
                            <td className={c.opposite_direction_reversals > 0 ? 'is-bad' : 'is-good'}>{c.opposite_direction_reversals}</td>
                            <td className={c.missed_changes > 0 ? 'is-bad' : 'is-good'}>{c.missed_changes}</td>
                            <td className={c.unsupported_directional_claims > 0 ? 'is-bad' : 'is-good'}>{c.unsupported_directional_claims}</td>
                            <td>{c.abstentions_on_decisive_ref} / {c.abstentions_on_within_margin_ref}</td>
                          </tr>
                        )
                      })}
                      <tr>
                        <td>Block-bootstrap baseline (C)</td>
                        <td colSpan={5} className="ms__mutedcell">Unavailable at whole-region granularity (1 block/region-month &lt; minimum 2 blocks).</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <button type="button" className="chip chip--quiet" style={{ alignSelf: 'flex-start' }} onClick={() => setShowExtraTables((v) => !v)}>
                  {showExtraTables ? 'Hide technical tables' : 'Show coverage-matched & Evidence Repair tables'}
                </button>

                {showExtraTables && (
                  <div className="ms__extra">
                    {scoreBlock.coverage_matched.baseline_e_residual_ai && (
                      <>
                        <span className="ms__kicker">Coverage-matched check (actual answered denominator shown per method)</span>
                        <div className="ms__tablewrap">
                          <table className="ms__table">
                            <thead>
                              <tr>
                                <th>Method on Residual AI's {scoreBlock.coverage_matched.baseline_e_residual_ai.anchor_decisive_case_count} answered cases</th>
                                <th>Actual answered</th>
                                <th>Reversals</th>
                                <th>Missed</th>
                                <th>Rate MAE</th>
                              </tr>
                            </thead>
                            <tbody>
                              {Object.entries(METHOD_NAMES).map(([k, label]) => {
                                const row = scoreBlock.coverage_matched.baseline_e_residual_ai.methods_on_anchor_subset[k]
                                if (!row) return null
                                return (
                                  <tr key={k} className={k === 'baseline_e_residual_ai' ? 'is-hi' : ''}>
                                    <td>{label}</td>
                                    <td>{row.answered_denominator} / {row.anchor_subset_size}</td>
                                    <td>{row.opposite_direction_reversals}</td>
                                    <td>{row.missed_changes}</td>
                                    <td>{fmtRate(row.mae, 5)}</td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}

                    {erBlock && (
                      <>
                        <span className="ms__kicker" style={{ marginTop: 14 }}>Open Development Experiment · 1-Week Evidence Repair (Previously inspected 2019 dev pool, no automatic shrinkage)</span>
                        <p className="ms__note">
                          Honest finding: with 2019 excluded from current 2016–2018 calibration (previously inspected development data from an earlier release) and automatic uncertainty shrinkage disabled, <strong>raw scenario spread</strong> earned the lowest MAE ({fmtRate(erBlock.strongest_mae_value, 6)}), ahead of AI Evidence Repair ({fmtRate(erBlock.summary_by_selector.ai_evidence_repair?.mean_abs_rate_error, 6)}). Algebraic non-equivalence vs highest-activity is verified ({(erBlock.algebraic_novelty_audit.top1_agreement_with_ai.highest_activity * 100).toFixed(0)}% top-1 agreement).
                        </p>
                        <div className="ms__tablewrap">
                          <table className="ms__table">
                            <thead>
                              <tr>
                                <th>Selector (budget = 1 week, 72 eligible cases)</th>
                                <th>Answered / 48</th>
                                <th>Wrong</th>
                                <th>Mean abs rate error</th>
                              </tr>
                            </thead>
                            <tbody>
                              {Object.entries(SELECTOR_NAMES).map(([k, label]) => {
                                const s = erBlock.summary_by_selector[k]
                                if (!s) return null
                                return (
                                  <tr key={k} className={k === erBlock.strongest_mae_selector ? 'is-hi' : ''}>
                                    <td>{label}</td>
                                    <td>{s.n_answered_on_decisive_ref ?? s.mean_answered_on_decisive_ref}</td>
                                    <td>{s.wrong_direction_count ?? s.mean_wrong_direction_count}</td>
                                    <td>{fmtRate(s.mean_abs_rate_error, 6)}</td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ===================== TAB 3: REAL FAILURE ===================== */}
          {bench && tab === 'failures' && (
            <div className="ms__stack">
              <section className="ms__card">
                <span className="ms__kicker">Featured real limitation · Paired-eligible case</span>
                <h2 className="ms__title">Where correction still breaks — and the cost of holding back</h2>
                <p className="ms__sub">
                  {bench.featured_failure_reason} In addition, on the 72 paired-eligible 2022–2025 months, Residual AI withheld <strong>10 decisive trends</strong> (including 4 where single-factor a_H answered correctly) to avoid false calls.
                </p>
                <div className="ms__btnrow">
                  <button type="button" className="chip" onClick={() => { selectCase(bench.featured_failure_case_id); switchTab('case') }}>
                    Open {bench.featured_failure_case_id} in Guided Case
                  </button>
                  {bench.featured_incomplete_case_id && (
                    <button type="button" className="chip chip--quiet" onClick={() => { selectCase(bench.featured_incomplete_case_id!); switchTab('case') }}>
                      Open incomplete month ({bench.featured_incomplete_case_id})
                    </button>
                  )}
                </div>
              </section>

              <section className="ms__card">
                <span className="ms__kicker">Paired-eligible 2022–2025 errors & conservative abstentions</span>
                <div className="ms__tablewrap">
                  <table className="ms__table">
                    <thead>
                      <tr>
                        <th>Case</th>
                        <th>Aqua ref</th>
                        <th>Raw</th>
                        <th>Stage A a_H</th>
                        <th>Residual AI</th>
                        <th>What happened</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {bench.cases
                        .filter((c) => c.split === 'open_applicability_2022_2025' && c.paired_comparison_eligible && (c.flags.raw_wrong_direction || c.flags.stage_a_wrong_direction || c.flags.ai_wrong_direction || c.flags.simple_correction_beat_ai))
                        .map((c) => (
                          <tr key={c.case_id} className={c.case_id === bench.featured_failure_case_id ? 'is-hi' : ''}>
                            <td><strong>{c.region_name}</strong> · {c.period_label}</td>
                            <td>{LABEL_PLAIN[c.reference_aqua_to_aqua.label]}</td>
                            <td className={c.flags.raw_wrong_direction ? 'is-bad' : ''}>{LABEL_PLAIN[c.predictions.raw_handover.label]}</td>
                            <td className={c.flags.stage_a_wrong_direction ? 'is-bad' : ''}>{LABEL_PLAIN[c.predictions.stage_a_point.label]}</td>
                            <td className={c.flags.ai_wrong_direction ? 'is-bad' : ''}>{LABEL_PLAIN[c.predictions.residual_ai.label]}</td>
                            <td>
                              {c.case_id === bench.featured_failure_case_id
                                ? 'Stage A reversed; AI point error caught by gate'
                                : c.flags.simple_correction_beat_ai
                                  ? 'AI withheld a real trend (coverage cost)'
                                  : c.flags.stage_a_wrong_direction
                                    ? 'Stage A unsupported/wrong'
                                    : 'Raw handover mismatch'}
                            </td>
                            <td>
                              <button type="button" className="chip chip--quiet" onClick={() => { selectCase(c.case_id); switchTab('case') }}>Inspect</button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* ===================== TAB 4: REPRODUCE ===================== */}
          {bench && tab === 'reproduce' && (
            <section className="ms__card">
              <span className="ms__kicker">Independent verification</span>
              <h2 className="ms__title">Reproduce every table and hash</h2>
              <dl className="ms__kv">
                <div><dt>Benchmark SHA-256</dt><dd><code>{bench._manifest?.sha256 ?? '—'}</code> {bench._manifest?.verified && <span className="ms__tag ms__tag--ok">Verified</span>}</dd></div>
                <div><dt>Stage A source replay</dt><dd><code>{bench._manifest?.replay_status ?? '—'}</code> (from <code>focus_weekly_CA_BC.parquet</code>, 2020–2021 excluded)</dd></div>
                <div><dt>Sealed 2020–2021 holdout</dt><dd>Not opened — run via <code>python -m eval.run_eval --sealed-dir "$SEALED_EVAL_DIR"</code></dd></div>
              </dl>

              <div className="ms__cmds">
                {[
                  { t: '1. Reproduce primary 72 paired-eligible open cases', cmd: 'python benchmark/run_benchmark.py --split eligible_paired_2022_2025' },
                  { t: '2. Run evaluation arithmetic & leakage regression tests', cmd: 'pytest eval/test_eval_harness.py tests/science/test_residual_ai.py tests/science/test_evidence_repair.py -v' },
                  { t: '3. Run on sealed 2020–2021 holdout (evaluation owner)', cmd: 'python -m eval.run_eval --sealed-dir "$SEALED_EVAL_DIR" --out eval/eval_summary.json' },
                ].map((item) => (
                  <div key={item.cmd} className="ms__cmd">
                    <div className="ms__headrow">
                      <strong>{item.t}</strong>
                      <button type="button" className="chip chip--quiet" onClick={() => copyCommand(item.cmd)}>{copiedCmd === item.cmd ? 'Copied' : 'Copy'}</button>
                    </div>
                    <pre><code>{item.cmd}</code></pre>
                  </div>
                ))}
              </div>

              <div className="ms__btnrow">
                <a className="chip" href={`${import.meta.env.BASE_URL}artifacts/ieee_benchmark/sensor_switch_benchmark.json`} download>Download benchmark JSON</a>
                <a className="chip chip--quiet" href={`${import.meta.env.BASE_URL}artifacts/bundle_index.json`} download>Download bundle_index.json</a>
              </div>
            </section>
          )}
        </div>
      </div>
    </Hud>
  )
}
