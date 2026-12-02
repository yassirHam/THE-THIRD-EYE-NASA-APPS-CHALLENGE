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
  baseline_d_stage_a_finite_audit: 'Stage A finite-factor audit',
  baseline_e_residual_ai: 'Residual AI (seasonal + coverage)',
  baseline_e_residual_ablation: 'Residual AI ablation (residual removed)',
}

const SELECTOR_NAMES: Record<string, string> = {
  no_extra_check: 'No extra check',
  ai_evidence_repair: 'AI Evidence Repair (obs-aware)',
  highest_activity: 'Highest pre-reveal VIIRS activity',
  least_covered: 'Least usable coverage',
  uncertainty_aware: 'Raw scenario spread',
  random_mean_25_seeds: 'Random week (25-seed mean)',
}

const EXAMPLE_CLAIMS = [
  'California fire activity decreased in July 2024 compared to the 2016–2018 baseline.',
  'British Columbia fire activity increased in August 2023.',
  'California fire activity rose in October 2023.',
  'California fire activity increased in August 2020.',
]

function fmtRate(v: number | null | undefined, digits = 4): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'Unavailable'
  return v.toFixed(digits)
}

function fmtSigned(v: number | null | undefined, digits = 4): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'Unavailable'
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`
}

function fmtCount(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'Unavailable'
  return v.toLocaleString()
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
  if (!c.reversal_analysis.available || !sc) {
    return <p className="ms__muted">{c.reversal_analysis.reason ?? 'Reversal analysis unavailable.'}</p>
  }
  if (!sc.reversal_possible || sc.equality_factor === null || sc.increase_boundary_factor === null) {
    return <p className="ms__muted">{sc.reason}</p>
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
      <p className="ms__prose">{sc.plain_explanation}</p>
      <div className="ms__scale" aria-label="Scalar correction reversal factor number line">
        <div className="ms__scale-zones">
          {sc.decrease_possible && (
            <div className="ms__zone ms__zone--dec" style={{ left: '0%', width: `${Math.max(0, Math.min(100, dnPos))}%` }}>
              <span>Decrease</span>
            </div>
          )}
          <div
            className="ms__zone ms__zone--margin"
            style={{
              left: `${Math.max(0, Math.min(100, dnPos))}%`,
              width: `${Math.max(1, Math.min(100, upPos) - Math.max(0, Math.min(100, dnPos)))}%`,
            }}
          >
            <span>Margin</span>
          </div>
          <div className="ms__zone ms__zone--inc" style={{ left: `${Math.max(0, Math.min(100, upPos))}%`, right: '0%' }}>
            <span>Increase</span>
          </div>
        </div>

        <div className="ms__tick ms__tick--eq" style={{ left: pos(sc.equality_factor) }} title={`Equality factor a_eq = ${sc.equality_factor.toFixed(3)}`}>
          <span>a_eq {sc.equality_factor.toFixed(2)}</span>
        </div>

        {sc.stage_a_variants.map((v) => (
          <div
            key={v.variant_id}
            className={`ms__dot ${v.variant_id === 'full_training' ? 'ms__dot--full' : 'ms__dot--loyo'}`}
            style={{ left: pos(v.factor) }}
            title={`${v.variant_id}: a = ${v.factor.toFixed(4)}`}
          />
        ))}
        {ai?.effective_factor && (
          <div
            className="ms__dot ms__dot--ai"
            style={{ left: pos(ai.effective_factor) }}
            title={`Residual AI effective factor = ${ai.effective_factor.toFixed(4)}`}
          />
        )}
      </div>

      <div className="ms__rev-legend">
        <span><i className="ms__sw ms__sw--full" /> Full-training a_H ({sc.stage_a_variants.find((v) => v.variant_id === 'full_training')?.factor.toFixed(3)})</span>
        <span><i className="ms__sw ms__sw--loyo" /> 2016–2018 leave-one-year-out variants ({sc.stage_a_envelope ? `${sc.stage_a_envelope[0].toFixed(3)}–${sc.stage_a_envelope[1].toFixed(3)}` : 'n/a'})</span>
        {ai?.effective_factor && <span><i className="ms__sw ms__sw--ai" /> Residual AI effective factor ({ai.effective_factor.toFixed(3)})</span>}
      </div>

      <dl className="ms__rev-grid">
        <div>
          <dt>Equality factor (a_eq)</dt>
          <dd>{sc.equality_factor.toFixed(3)}</dd>
        </div>
        <div>
          <dt>Margin boundaries (a_↓ / a_↑)</dt>
          <dd>{sc.decrease_boundary_factor !== null ? sc.decrease_boundary_factor.toFixed(3) : 'none'} / {sc.increase_boundary_factor.toFixed(3)}</dd>
        </div>
        <div>
          <dt>Nearest shift from a_H</dt>
          <dd>{sc.percent_factor_shift_to_reverse !== null && sc.percent_factor_shift_to_reverse !== undefined ? `${sc.percent_factor_shift_to_reverse >= 0 ? '+' : ''}${sc.percent_factor_shift_to_reverse}%` : 'n/a'}</dd>
        </div>
        {ai && (
          <div>
            <dt>AI residual error to flip sign</dt>
            <dd>{fmtRate(ai.rate_error_to_flip_sign)} ({ai.error_to_flip_in_sigma !== null ? `${ai.error_to_flip_in_sigma}σ` : 'n/a'})</dd>
          </div>
        )}
      </dl>
      <p className="ms__caveat">{sc.envelope_label}. {ai?.assumption_note}</p>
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
  const [regionFilter, setRegionFilter] = useState<string>('GAUL-3218')

  // Interactive judge experiment state (resets per case)
  const [judgeCall, setJudgeCall] = useState<JudgeCall>(null)
  const [targetSensor, setTargetSensor] = useState<'VIIRS' | 'MODIS'>('VIIRS')
  const [checkedReveal, setCheckedReveal] = useState(false)
  const [showReversal, setShowReversal] = useState(true)
  const [showAiDetails, setShowAiDetails] = useState(false)
  const [pickedCandidateId, setPickedCandidateId] = useState<string | null>(null)

  // Deterministic briefing sentence checker state
  const [claimInput, setClaimInput] = useState('')
  const [claimResult, setClaimResult] = useState<ClaimParseResult | null>(null)

  // Results split toggle
  const [resultsSplit, setResultsSplit] = useState<'open' | 'dev'>('open')
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null)

  useEffect(() => {
    document.title = 'Sensor-Switch Mission - THE THIRD EYE'
    const base = `${import.meta.env.BASE_URL}artifacts/`
    loadBenchmark(base).then((loaded) => {
      setBench(loaded)
      if (loaded) {
        const requested = params.get('case')
        const startId = requested && loaded.cases.some((c) => c.case_id === requested)
          ? requested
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
    if (c && bench?.cases.some((item) => item.case_id === c)) {
      selectCase(c)
    }
  }, [params, bench])

  const selectCase = (id: string) => {
    setCaseId(id)
    setJudgeCall(null)
    setTargetSensor('VIIRS')
    setCheckedReveal(false)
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
      limitation: 'Evaluated via 2016–2018 overlap training; 2020–2021 remains sealed.',
      access: 'evaluated',
    }))
  }, [bench])

  const handleSelectRegionOnMap = (rid: string) => {
    setRegionFilter(rid)
    if (!bench) return
    // Pick the first raw-wrong case in that region, else latest summer month in that region
    const inReg = bench.cases.filter((c) => c.region_id === rid)
    const notable = inReg.find((c) => c.flags.raw_wrong_direction && c.split === 'open_applicability_2022_2025')
      ?? inReg.find((c) => c.month === 7 && c.year === 2024)
      ?? inReg[0]
    if (notable) selectCase(notable.case_id)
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
    }
  }

  const handleDownloadJson = (c: BenchmarkCase) => {
    downloadFile(
      `${c.case_id.replace(':', '_')}_evidence.json`,
      JSON.stringify(c, null, 2),
      'application/json',
    )
  }

  const handleDownloadCsv = (c: BenchmarkCase) => {
    const headers = [
      'case_id', 'split', 'region_id', 'region_name', 'period_label', 'baseline_label',
      'aqua_baseline_rate', 'aqua_baseline_d', 'aqua_baseline_o',
      'viirs_target_rate', 'viirs_target_d', 'viirs_target_o', 'viirs_usable_fraction',
      'aqua_target_rate', 'aqua_target_d', 'aqua_target_o',
      'raw_direction', 'stage_a_direction', 'residual_ai_direction', 'aqua_reference_direction',
    ]
    const row = [
      c.case_id, c.split, c.region_id, c.region_name, c.period_label, c.baseline_label,
      c.observations.aqua_baseline_rate, c.observations.aqua_baseline_d, c.observations.aqua_baseline_o,
      c.observations.viirs_target_rate, c.observations.viirs_target_d, c.observations.viirs_target_o, c.observations.viirs_usable_fraction,
      c.observations.aqua_target_rate ?? '', c.observations.aqua_target_d ?? '', c.observations.aqua_target_o ?? '',
      c.predictions.raw_handover.label, c.predictions.stage_a_point.label, c.predictions.residual_ai.label, c.reference_aqua_to_aqua.label,
    ]
    downloadFile(
      `${c.case_id.replace(':', '_')}_evidence.csv`,
      `${headers.join(',')}\n${row.map((v) => JSON.stringify(String(v))).join(',')}\n`,
      'text/csv',
    )
  }

  const copyCommand = (cmd: string) => {
    navigator.clipboard?.writeText(cmd).catch(() => {})
    setCopiedCmd(cmd)
    window.setTimeout(() => setCopiedCmd(null), 1600)
  }

  const activeRegionModel = activeCase && bench ? bench.residual_ai_models.by_region[activeCase.region_id] : undefined
  const pickedCand = activeCase?.evidence_repair?.interactive_candidates.find((cand) => cand.candidate_id === pickedCandidateId)
  const aiCand = activeCase?.evidence_repair?.interactive_candidates.find((cand) => cand.selected_by.includes('ai_evidence_repair'))

  const scoreBlock = bench
    ? (resultsSplit === 'open' ? bench.scores_open_applicability_2022_2025 : bench.scores_dev_2019)
    : null

  return (
    <Hud
      className="mission"
      objective={{ title: 'Sensor-Switch Mission', hint: 'Switch the satellite. Inspect the evidence.' }}
      top={
        <nav className="ms__tabs" aria-label="Judge navigation">
          <button type="button" className="chip" aria-pressed={tab === 'case'} onClick={() => switchTab('case')}>Try a case</button>
          <button type="button" className="chip" aria-pressed={tab === 'results'} onClick={() => switchTab('results')}>See all results</button>
          <button type="button" className="chip" aria-pressed={tab === 'failures'} onClick={() => switchTab('failures')}>Inspect a failure</button>
          <button type="button" className="chip" aria-pressed={tab === 'reproduce'} onClick={() => switchTab('reproduce')}>Reproduce a result</button>
        </nav>
      }
      bottom={
        <>
          <Link className="chip" to="/">Home</Link>
          <Link className="chip chip--quiet" to="/lab">Research Lab</Link>
          <Link className="chip chip--quiet" to="/story">Story Mode</Link>
        </>
      }
    >
      <div className="ms__scroll">
        {loading && <section className="ms__panel"><p>Loading SHA-256 verified NASA MODIS/VIIRS benchmark bundle…</p></section>}
        {!loading && !bench && (
          <section className="ms__panel">
            <h3>Benchmark bundle unavailable</h3>
            <p>Run <code>python -m artifact_pipeline.build_ieee_production_bundle</code> to generate the verified artifacts.</p>
          </section>
        )}

        {bench && tab === 'case' && activeCase && (
          <div className="ms__grid">
            {/* LEFT RAIL: Region map + deterministic claim checker + case selector */}
            <aside className="ms__rail" aria-label="Region and case selector">
              <section className="ms__panel ms__panel--tight">
                <div className="ms__head">
                  <h3>Select region</h3>
                  <span className="ms__badge ms__badge--ok">Cell-level verified</span>
                </div>
                <AreaMap areas={mapAreas} selected={regionFilter} onSelect={handleSelectRegionOnMap} compact />
              </section>

              <section className="ms__panel ms__panel--tight">
                <div className="ms__head">
                  <h3>Check a briefing sentence</h3>
                  <span className="ms__badge">Deterministic</span>
                </div>
                <p className="ms__hint">Type a seasonal briefing claim to test it directly against frozen MODIS/VIIRS artifacts (no LLM decides admissibility).</p>
                <form
                  className="ms__claimform"
                  onSubmit={(e) => { e.preventDefault(); handleCheckClaim() }}
                >
                  <label className="sr-only" htmlFor="claim-input">Seasonal briefing sentence</label>
                  <input
                    id="claim-input"
                    type="text"
                    value={claimInput}
                    onChange={(e) => setClaimInput(e.target.value)}
                    placeholder="e.g. California fire activity decreased in July 2024"
                  />
                  <button type="submit" className="chip">Check claim</button>
                </form>
                <div className="ms__presets">
                  {EXAMPLE_CLAIMS.map((ex) => (
                    <button key={ex} type="button" className="ms__preset" onClick={() => handleCheckClaim(ex)}>
                      {ex}
                    </button>
                  ))}
                </div>
                {claimResult && (
                  <div className={`ms__claimres ms__claimres--${claimResult.status}`} role="status">
                    <strong>
                      {claimResult.status === 'matched'
                        ? `Claim check: ${claimResult.verdictOnClaim?.replace(/_/g, ' ')}`
                        : claimResult.status === 'sealed_refused'
                          ? 'Sealed window refused'
                          : 'Outside evaluated scope'}
                    </strong>
                    <p>{claimResult.message}</p>
                  </div>
                )}
              </section>

              <section className="ms__panel ms__panel--tight">
                <div className="ms__head">
                  <h3>Scored cases ({bench.cases.length})</h3>
                </div>
                <div className="ms__quickpicks">
                  <button
                    type="button"
                    className="chip"
                    aria-pressed={activeCase.case_id === bench.featured_demo_case_id}
                    onClick={() => selectCase(bench.featured_demo_case_id)}
                  >
                    Predeclared demo
                  </button>
                  <button
                    type="button"
                    className="chip chip--quiet"
                    aria-pressed={activeCase.case_id === bench.featured_failure_case_id}
                    onClick={() => selectCase(bench.featured_failure_case_id)}
                  >
                    Highlighted failure
                  </button>
                </div>
                <label className="ms__selectlabel">
                  Period in {activeCase.region_name}
                  <select
                    value={activeCase.case_id}
                    onChange={(e) => selectCase(e.target.value)}
                    aria-label="Select scored case"
                  >
                    {regionCases.map((c) => (
                      <option key={c.case_id} value={c.case_id}>
                        {c.period_label} ({c.split === 'dev_2019' ? 'Dev 2019' : 'Open 2022–25'})
                        {c.flags.raw_wrong_direction ? ' · Raw wrong' : ''}
                        {c.flags.simple_correction_beat_ai ? ' · AI withheld' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="ms__caveat">
                  Predeclared demo rule: {bench.predeclared_demo_rule}
                </p>
              </section>
            </aside>

            {/* MAIN STAGE: Satellite Switch Centerpiece + 3-Panel Evidence + Reversal + Evidence Repair */}
            <div className="ms__stage">
              <section className="ms__panel ms__hero">
                <div className="ms__hero-meta">
                  <span className="ms__caseid">{activeCase.case_id}</span>
                  <span className="ms__badge">{activeCase.region_name}</span>
                  <span className="ms__badge">{activeCase.split === 'dev_2019' ? '2019 Development' : '2022–2025 Open Applicability'}</span>
                  <span className="ms__badge ms__badge--sealed">2020–2021 Sealed (Excluded)</span>
                </div>

                <h2 className="ms__question">
                  Can you report a change in {activeCase.region_name} fire activity for {activeCase.period_label}, or could switching satellites explain it?
                </h2>
                <p className="ms__unit">
                  Unit: <strong>{activeCase.unit}</strong> · Practical margin ±{activeCase.practical_margin_tau.toFixed(3)} · Compared against {activeCase.baseline_label}
                </p>

                {/* INTERACTIVE SATELLITE SWITCH BAR CHART */}
                {(() => {
                  const baseRate = activeCase.observations.aqua_baseline_rate
                  const shownTargetRate = targetSensor === 'VIIRS'
                    ? activeCase.observations.viirs_target_rate
                    : (activeCase.observations.aqua_target_rate ?? 0)
                  const aiRate = activeCase.predictions.residual_ai.target_rate ?? 0
                  const maxVal = Math.max(baseRate, activeCase.observations.viirs_target_rate, activeCase.observations.aqua_target_rate ?? 0, aiRate, 0.02) * 1.15
                  const pct = (v: number) => `${Math.max(2, (v / maxVal) * 100).toFixed(1)}%`
                  const liveDelta = shownTargetRate - baseRate
                  return (
                    <div className="ms__switchbox">
                      <div className="ms__switchbar">
                        <span>Second-period instrument:</span>
                        <div className="ms__toggle" role="group" aria-label="Switch satellite supplying second period">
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
                            onClick={() => { setTargetSensor('MODIS'); setCheckedReveal(true) }}
                          >
                            MODIS / Aqua (Same-sensor check)
                          </button>
                        </div>
                      </div>

                      <div className="ms__bars">
                        <div className="ms__barrow">
                          <div className="ms__barmeta">
                            <b>Period 1 · {activeCase.baseline_label}</b>
                            <small>MODIS / Aqua · D={fmtCount(activeCase.observations.aqua_baseline_d)}, O={fmtCount(activeCase.observations.aqua_baseline_o)}</small>
                          </div>
                          <div className="ms__bartrack">
                            <div className="ms__bar ms__bar--aqua" style={{ width: pct(baseRate) }} />
                          </div>
                          <span className="ms__barval">{fmtRate(baseRate)}</span>
                        </div>

                        <div className="ms__barrow">
                          <div className="ms__barmeta">
                            <b>Period 2 · {activeCase.period_label} ({targetSensor === 'VIIRS' ? 'VIIRS / Suomi NPP' : 'MODIS / Aqua'})</b>
                            <small>
                              {targetSensor === 'VIIRS'
                                ? `VIIRS usable coverage ${(activeCase.observations.viirs_usable_fraction * 100).toFixed(1)}% · D=${fmtCount(activeCase.observations.viirs_target_d)}, O=${fmtCount(activeCase.observations.viirs_target_o)}`
                                : `Same-sensor Aqua reference · D=${fmtCount(activeCase.observations.aqua_target_d)}, O=${fmtCount(activeCase.observations.aqua_target_o)}`}
                            </small>
                          </div>
                          <div className="ms__bartrack">
                            <div
                              className={`ms__bar ${targetSensor === 'VIIRS' ? 'ms__bar--viirs' : 'ms__bar--aqua'}`}
                              style={{ width: pct(shownTargetRate) }}
                            />
                          </div>
                          <span className="ms__barval">{fmtRate(shownTargetRate)}</span>
                        </div>

                        {(judgeCall !== null || checkedReveal) && (
                          <div className="ms__barrow ms__barrow--ai">
                            <div className="ms__barmeta">
                              <b>Residual AI estimate (Aqua scale, from VIIRS only)</b>
                              <small>
                                Stage A a_H={activeCase.predictions.stage_a_point.a_h?.toFixed(3)} + learned residual {fmtSigned(activeCase.predictions.residual_ai.learned_residual)} · ±σ={fmtRate(activeCase.predictions.residual_ai.sigma_hat)}
                              </small>
                            </div>
                            <div className="ms__bartrack">
                              <div className="ms__bar ms__bar--ai" style={{ width: pct(aiRate) }} />
                            </div>
                            <span className="ms__barval">{fmtRate(aiRate)}</span>
                          </div>
                        )}
                      </div>

                      <div className="ms__live-delta">
                        <span>
                          Observed difference ({targetSensor === 'VIIRS' ? 'Raw VIIRS − Aqua baseline' : 'Aqua − Aqua baseline'}):{' '}
                          <strong>{fmtSigned(liveDelta)}</strong>
                        </span>
                        <span className={`ms__pill ms__pill--${targetSensor === 'VIIRS' ? activeCase.predictions.raw_handover.label : activeCase.reference_aqua_to_aqua.label}`}>
                          {LABEL_PLAIN[targetSensor === 'VIIRS' ? activeCase.predictions.raw_handover.label : activeCase.reference_aqua_to_aqua.label]}
                        </span>
                      </div>
                    </div>
                  )
                })()}

                {/* JUDGE DECISION PROMPT */}
                <div className="ms__decision">
                  <p><strong>Your briefing call:</strong> Would you report an increase, a decrease, or insufficient evidence?</p>
                  <div className="ms__decision-btns" role="group" aria-label="Choose your briefing conclusion">
                    <button type="button" className="chip" aria-pressed={judgeCall === 'increase'} onClick={() => setJudgeCall('increase')}>Report increase</button>
                    <button type="button" className="chip" aria-pressed={judgeCall === 'decrease'} onClick={() => setJudgeCall('decrease')}>Report decrease</button>
                    <button type="button" className="chip" aria-pressed={judgeCall === 'insufficient_evidence'} onClick={() => setJudgeCall('insufficient_evidence')}>Insufficient evidence</button>
                    <button type="button" className="chip chip--quiet" onClick={() => { setCheckedReveal(true); setTargetSensor('MODIS') }}>
                      Reveal Aqua check
                    </button>
                  </div>
                </div>
              </section>

              {/* THREE-COLUMN EVIDENCE REVEAL */}
              <section className="ms__tri" aria-label="Three-part sensor-switch evidence">
                <article className="ms__card">
                  <p className="ms__card-kicker">1. Raw handover</p>
                  <h4>{LABEL_PLAIN[activeCase.predictions.raw_handover.label]}</h4>
                  <p className="ms__card-num">{fmtSigned(activeCase.predictions.raw_handover.effect)} <small>vs baseline</small></p>
                  <p className="ms__prose">
                    Joins {activeCase.baseline_label} (Aqua) directly to {activeCase.period_label} (VIIRS) with no sensor adjustment.
                    VIIRS usable land observation coverage was <strong>{(activeCase.observations.viirs_usable_fraction * 100).toFixed(1)}%</strong>.
                  </p>
                  {activeCase.flags.raw_wrong_direction && checkedReveal && (
                    <p className="ms__alert ms__alert--warn">Raw handover points the WRONG way compared to Aqua-to-Aqua.</p>
                  )}
                </article>

                <article className="ms__card ms__card--ai">
                  <p className="ms__card-kicker">2. Residual AI model</p>
                  <h4>{LABEL_PLAIN[activeCase.predictions.residual_ai.label]}</h4>
                  <p className="ms__card-num">{fmtSigned(activeCase.predictions.residual_ai.effect)} <small>Aqua-scale est.</small></p>
                  <p className="ms__prose">
                    Stage A scalar (a_H = {activeCase.predictions.stage_a_point.a_h?.toFixed(3)}) predicts <strong>{fmtRate(activeCase.predictions.stage_a_point.target_rate)}</strong> ({LABEL_PLAIN[activeCase.predictions.stage_a_point.label]}).
                    The Ridge residual model shifts it by <strong>{fmtSigned(activeCase.predictions.residual_ai.learned_residual)}</strong> to <strong>{fmtRate(activeCase.predictions.residual_ai.target_rate)}</strong>.
                  </p>
                  {activeCase.predictions.residual_ai.withhold_reason && (
                    <p className="ms__alert ms__alert--hold">{activeCase.predictions.residual_ai.withhold_reason}</p>
                  )}
                  <button type="button" className="ms__linkbtn" onClick={() => setShowAiDetails((v) => !v)}>
                    {showAiDetails ? 'Hide' : 'Show'} what the AI learned beyond a_H
                  </button>
                  {showAiDetails && activeRegionModel && (
                    <div className="ms__aidetails">
                      <p>Trained on 2016–2018 overlap weeks (λ={activeRegionModel.ridge_lambda}), dev-calibrated on 2019 (dev MAE {fmtRate(activeRegionModel.dev_diagnostics.residual_ai_mae, 5)} vs Stage A {fmtRate(activeRegionModel.dev_diagnostics.stage_a_mae, 5)}).</p>
                      <ul>
                        {activeRegionModel.top_learned_effects.slice(0, 3).map((eff) => (
                          <li key={eff.feature}><code>{eff.feature}</code> ({eff.standardized_weight >= 0 ? '+' : ''}{eff.standardized_weight.toFixed(4)}): {eff.description}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>

                <article className="ms__card">
                  <p className="ms__card-kicker">3. Same-sensor Aqua check</p>
                  {!checkedReveal && judgeCall === null ? (
                    <>
                      <h4>Hidden until you decide</h4>
                      <p className="ms__prose">Make your briefing call above or click <strong>MODIS / Aqua</strong> to reveal what Aqua observed during both periods.</p>
                      <button type="button" className="chip" onClick={() => { setCheckedReveal(true); setTargetSensor('MODIS') }}>Reveal Aqua reference</button>
                    </>
                  ) : (
                    <>
                      <h4>{LABEL_PLAIN[activeCase.reference_aqua_to_aqua.label]}</h4>
                      <p className="ms__card-num">{fmtSigned(activeCase.reference_aqua_to_aqua.effect)} <small>Aqua − Aqua</small></p>
                      <p className="ms__prose">
                        Aqua observed <strong>{fmtRate(activeCase.observations.aqua_target_rate)}</strong> in {activeCase.period_label} vs <strong>{fmtRate(activeCase.observations.aqua_baseline_rate)}</strong> in baseline.
                        {judgeCall && (
                          <> Your call ({LABEL_PLAIN[judgeCall]}): <strong>
                            {judgeCall === activeCase.reference_aqua_to_aqua.label
                              ? 'agreed with Aqua-to-Aqua'
                              : judgeCall === 'insufficient_evidence'
                                ? 'conservatively withheld judgment'
                                : 'disagreed with Aqua-to-Aqua'}
                          </strong>.</>
                        )}
                      </p>
                      <div className="ms__downloads">
                        <button type="button" className="chip chip--quiet" onClick={() => handleDownloadJson(activeCase)}>Download JSON</button>
                        <button type="button" className="chip chip--quiet" onClick={() => handleDownloadCsv(activeCase)}>Download CSV</button>
                      </div>
                    </>
                  )}
                </article>
              </section>

              {/* WHAT WOULD REVERSE THIS CONCLUSION */}
              <section className="ms__panel">
                <div className="ms__head">
                  <div>
                    <p className="ms__eyebrow">Counterfactual boundary</p>
                    <h3>What would reverse this conclusion?</h3>
                  </div>
                  <button type="button" className="chip chip--quiet" onClick={() => setShowReversal((v) => !v)}>
                    {showReversal ? 'Collapse' : 'Expand'}
                  </button>
                </div>
                {showReversal && <ReversalScale c={activeCase} />}
              </section>

              {/* ONE-OBSERVATION EVIDENCE REPAIR */}
              {activeCase.evidence_repair && (
                <section className="ms__panel">
                  <div className="ms__head">
                    <div>
                      <p className="ms__eyebrow">Signature AI experiment · Budget = 1 archived week</p>
                      <h3>Check one additional archived overlap observation</h3>
                    </div>
                    <span className="ms__badge">2019 pool → disjoint {activeCase.year} case</span>
                  </div>
                  <p className="ms__prose">
                    Before publishing, you can inspect <strong>one</strong> archived 2019 overlap week (pre-reveal VIIRS rate, usable coverage, and seasonal alignment only; Aqua is hidden until selected). Choose one week below and compare with what our observation-aware AI selector picked.
                  </p>

                  <div className="ms__er-grid">
                    {activeCase.evidence_repair.interactive_candidates.map((cand) => {
                      const isPicked = pickedCandidateId === cand.candidate_id
                      const isAi = cand.selected_by.includes('ai_evidence_repair')
                      return (
                        <button
                          key={cand.candidate_id}
                          type="button"
                          className={`ms__cand ${isPicked ? 'is-picked' : ''} ${isAi ? 'is-ai' : ''}`}
                          onClick={() => setPickedCandidateId(cand.candidate_id)}
                        >
                          <div className="ms__cand-top">
                            <strong>{cand.period_label}</strong>
                            <span>AI score {cand.ai_score.toFixed(2)}</span>
                          </div>
                          <div className="ms__cand-meta">
                            <span>VIIRS R: {fmtRate(cand.viirs_r)}</span>
                            <span>Coverage: {(cand.viirs_usable_fraction * 100).toFixed(0)}%</span>
                            <span>Season fit: {(cand.seasonal_relevance * 100).toFixed(0)}%</span>
                          </div>
                          {cand.selected_by.length > 0 && (
                            <div className="ms__cand-tags">
                              {cand.selected_by.map((s) => (
                                <em key={s} className={s === 'ai_evidence_repair' ? 'is-ai' : ''}>
                                  {s === 'ai_evidence_repair' ? 'AI choice' : s.replace(/_/g, ' ')}
                                </em>
                              ))}
                            </div>
                          )}
                        </button>
                      )
                    })}
                  </div>

                  {pickedCand && (
                    <div className="ms__er-reveal">
                      <div>
                        <p className="ms__card-kicker">Your reveal · {pickedCand.period_label}</p>
                        <p>
                          Hidden Aqua rate revealed: <strong>{fmtRate(pickedCand.reveal.revealed_aqua_r)}</strong> (min scenario discrepancy z = {pickedCand.reveal.min_discrepancy_z?.toFixed(2)}).
                        </p>
                        <p>
                          Updated target estimate: <strong>{fmtRate(pickedCand.reveal.updated_target_rate)}</strong> (effect {fmtSigned(pickedCand.reveal.updated_effect)}) → Status:{' '}
                          <strong>{pickedCand.reveal.after_reveal_status.replace(/_/g, ' ')}</strong>
                        </p>
                      </div>
                      {aiCand && (
                        <div>
                          <p className="ms__card-kicker">AI selector choice · {aiCand.period_label}</p>
                          <p>
                            Hidden Aqua rate revealed: <strong>{fmtRate(aiCand.reveal.revealed_aqua_r)}</strong> (min z = {aiCand.reveal.min_discrepancy_z?.toFixed(2)}).
                          </p>
                          <p>
                            Updated target estimate: <strong>{fmtRate(aiCand.reveal.updated_target_rate)}</strong> (effect {fmtSigned(aiCand.reveal.updated_effect)}) → Status:{' '}
                            <strong>{aiCand.reveal.after_reveal_status.replace(/_/g, ' ')}</strong>
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* RESPONSIBLE USE & LIMITATIONS */}
              <section className="ms__panel ms__panel--quiet">
                <p className="ms__caveat">
                  <strong>Responsible-use disclosures:</strong> Unit is detected fire cell-days per 1,000 usable land cell-days (not a count of individual fires).
                  Aqua MODIS serves as a same-sensor satellite reference; true fire activity remains imperfectly observed.
                  Evaluated scope is restricted to California and British Columbia; 2020–2021 remains sealed for independent evaluation (including the Aug–Sep 2020 Aqua outage).
                  Suomi NPP VIIRS ended 2 Nov 2026 (NOAA-20 is a separate platform). NASA FIRMS hotspot points are kept in a separate view and never enter rates or verdicts.
                </p>
              </section>
            </div>
          </div>
        )}

        {/* VIEW 2: SEE ALL RESULTS */}
        {bench && tab === 'results' && scoreBlock && (
          <div className="ms__stack">
            <section className="ms__panel">
              <div className="ms__head">
                <div>
                  <p className="ms__eyebrow">Benchmark comparison · California & British Columbia</p>
                  <h2>Method comparison & AI ablation</h2>
                </div>
                <div className="ms__toggle" role="group" aria-label="Select evaluation split">
                  <button type="button" className={`ms__tbtn ${resultsSplit === 'open' ? 'is-viirs' : ''}`} onClick={() => setResultsSplit('open')}>
                    2022–2025 Open Applicability (N=96)
                  </button>
                  <button type="button" className={`ms__tbtn ${resultsSplit === 'dev' ? 'is-modis' : ''}`} onClick={() => setResultsSplit('dev')}>
                    2019 Development (N=24)
                  </button>
                </div>
              </div>
              <p className="ms__caveat">
                <strong>Split governance:</strong> {bench.split_governance.training}. {bench.split_governance.development}. {bench.split_governance.open_applicability}. <strong>{bench.split_governance.sealed_holdout}</strong>.
              </p>

              <div className="ms__tablewrap">
                <table className="ms__table">
                  <thead>
                    <tr>
                      <th>Method</th>
                      <th>Answered / Decisive</th>
                      <th>Coverage</th>
                      <th>Wrong direction</th>
                      <th>Abstentions</th>
                      <th>Rate MAE</th>
                      <th>Signed bias</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(METHOD_NAMES).map(([key, label]) => {
                      const m = scoreBlock.methods[key]
                      if (!m) return null
                      const highlight = key === 'baseline_e_residual_ai'
                      return (
                        <tr key={key} className={highlight ? 'is-highlight' : ''}>
                          <td><strong>{label}</strong></td>
                          <td>{m.n_answered_directional} / {m.n_decisive_reference_cases}</td>
                          <td>{m.directional_coverage_percent.toFixed(1)}%</td>
                          <td className={m.wrong_direction_count > 0 ? 'is-warn' : 'is-ok'}>{m.wrong_direction_count}</td>
                          <td>{m.abstention_count}</td>
                          <td>{fmtRate(m.mae, 5)}</td>
                          <td>{fmtSigned(m.bias, 5)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {scoreBlock.coverage_matched.baseline_e_residual_ai && (
                <div className="ms__subblock">
                  <h3>Coverage-matched comparison (exact same {scoreBlock.coverage_matched.baseline_e_residual_ai.anchor_decisive_case_count} cases answered by Residual AI)</h3>
                  <div className="ms__tablewrap">
                    <table className="ms__table">
                      <thead>
                        <tr>
                          <th>Method on identical subset</th>
                          <th>Answered</th>
                          <th>Wrong direction</th>
                          <th>Rate MAE</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(METHOD_NAMES).map(([key, label]) => {
                          const row = scoreBlock.coverage_matched.baseline_e_residual_ai.methods_on_anchor_subset[key]
                          if (!row) return null
                          return (
                            <tr key={key} className={key === 'baseline_e_residual_ai' ? 'is-highlight' : ''}>
                              <td>{label}</td>
                              <td>{row.decisive_denominator}</td>
                              <td className={(row.wrong_direction_count ?? 0) > 0 ? 'is-warn' : 'is-ok'}>{row.wrong_direction_count ?? 'n/a'}</td>
                              <td>{fmtRate(row.mae, 5)}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>

            {/* PER-REGION BREAKDOWN */}
            <section className="ms__panel">
              <p className="ms__eyebrow">Regional breakdown</p>
              <h3>California vs British Columbia ({resultsSplit === 'open' ? '2022–2025' : '2019'})</h3>
              <div className="ms__tablewrap">
                <table className="ms__table">
                  <thead>
                    <tr>
                      <th>Region</th>
                      <th>Raw wrong / MAE</th>
                      <th>Stage A a_H wrong / MAE</th>
                      <th>Stage A Audit wrong / abs</th>
                      <th>Residual AI wrong / abs / MAE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bench.geographic_scope.regions.map((r) => {
                      const a = scoreBlock.methods.baseline_a_raw_handover?.by_region[r.region_id]
                      const b = scoreBlock.methods.baseline_b_point_a_h?.by_region[r.region_id]
                      const d = scoreBlock.methods.baseline_d_stage_a_finite_audit?.by_region[r.region_id]
                      const e = scoreBlock.methods.baseline_e_residual_ai?.by_region[r.region_id]
                      return (
                        <tr key={r.region_id}>
                          <td><strong>{r.region_name}</strong> ({r.region_id})</td>
                          <td>{a?.wrong_direction_count} wrong · MAE {fmtRate(a?.mae, 5)}</td>
                          <td>{b?.wrong_direction_count} wrong · MAE {fmtRate(b?.mae, 5)}</td>
                          <td>{d?.wrong_direction_count} wrong · {d?.n_abstentions} abst.</td>
                          <td>{e?.wrong_direction_count} wrong · {e?.n_abstentions} abst. · MAE {fmtRate(e?.mae, 5)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* ONE-OBSERVATION EVIDENCE REPAIR RESULTS */}
            <section className="ms__panel">
              <p className="ms__eyebrow">One-observation Evidence Repair (2019 pool → 2022–2025 cases)</p>
              <h3>Selector competition & algebraic novelty audit</h3>
              <p className="ms__prose">
                Algebraic non-equivalence verified: AI Evidence Repair had{' '}
                <strong>{(bench.evidence_repair_experiment.algebraic_novelty_audit.top1_agreement_with_ai.highest_activity * 100).toFixed(1)}%</strong> top-1 agreement and{' '}
                <strong>{bench.evidence_repair_experiment.algebraic_novelty_audit.mean_spearman_rank_corr_with_ai.highest_activity.toFixed(3)}</strong> Spearman rank correlation with selecting the highest-activity week.
                Honest trade-off: AI Evidence Repair lowered mean absolute rate error compared to no-extra-check, highest-activity, least-covered, and random, while highest-activity and least-covered resolved 1 additional case on directional coverage (84.1% vs 82.6%, all at 0 directional errors).
              </p>
              <div className="ms__tablewrap">
                <table className="ms__table">
                  <thead>
                    <tr>
                      <th>Selector (budget = 1 week)</th>
                      <th>Answered / 69</th>
                      <th>Wrong direction</th>
                      <th>Resolved / Fixed</th>
                      <th>Introduced error</th>
                      <th>Mean abs rate error</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(SELECTOR_NAMES).map(([k, label]) => {
                      const s = bench.evidence_repair_experiment.summary_by_selector[k]
                      if (!s) return null
                      return (
                        <tr key={k} className={k === 'ai_evidence_repair' ? 'is-highlight' : ''}>
                          <td><strong>{label}</strong></td>
                          <td>{s.n_answered_on_decisive_ref ?? s.mean_answered_on_decisive_ref}</td>
                          <td className="is-ok">{s.wrong_direction_count ?? s.mean_wrong_direction_count}</td>
                          <td>{s.fixed_or_resolved_count ?? '—'}</td>
                          <td>{s.introduced_error_count ?? '—'}</td>
                          <td>{fmtRate(s.mean_abs_rate_error, 6)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* VIEW 3: INSPECT A FAILURE */}
        {bench && tab === 'failures' && (
          <div className="ms__stack">
            <section className="ms__panel">
              <p className="ms__eyebrow">Honest error & limitation audit</p>
              <h2>Where models got it wrong or withheld a supported trend</h2>
              <p className="ms__prose">
                Across all 96 open 2022–2025 cases (69 decisive Aqua-to-Aqua references), Residual AI made <strong>0 confident wrong-direction claims</strong>,
                but paid a real <strong>coverage cost</strong>: it withheld judgment on <strong>{bench.failure_case_ids.simple_correction_beat_ai.length} cases</strong> where a simpler Stage A correction answered correctly.
                Stage A Finite Audit kept higher coverage (91.3%) with <strong>1 wrong-direction error</strong>, and Raw Handover failed on <strong>{bench.failure_case_ids.raw_wrong_direction.length} cases</strong>.
              </p>

              <div className="ms__tablewrap">
                <table className="ms__table">
                  <thead>
                    <tr>
                      <th>Case ID</th>
                      <th>Region & Period</th>
                      <th>Aqua reference</th>
                      <th>Raw handover</th>
                      <th>Stage A a_H</th>
                      <th>Residual AI</th>
                      <th>Category</th>
                      <th>Inspect</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bench.cases
                      .filter((c) => c.flags.ai_wrong_direction || c.flags.simple_correction_beat_ai || c.flags.raw_wrong_direction || c.flags.stage_a_wrong_direction)
                      .map((c) => (
                        <tr key={c.case_id} className={c.case_id === bench.featured_failure_case_id ? 'is-highlight' : ''}>
                          <td><code>{c.case_id}</code></td>
                          <td>{c.region_name} · {c.period_label}</td>
                          <td><strong>{LABEL_PLAIN[c.reference_aqua_to_aqua.label]}</strong></td>
                          <td className={c.flags.raw_wrong_direction ? 'is-warn' : ''}>{LABEL_PLAIN[c.predictions.raw_handover.label]}</td>
                          <td className={c.flags.stage_a_wrong_direction ? 'is-warn' : ''}>{LABEL_PLAIN[c.predictions.stage_a_point.label]}</td>
                          <td className={c.flags.ai_wrong_direction ? 'is-warn' : ''}>{LABEL_PLAIN[c.predictions.residual_ai.label]}</td>
                          <td>
                            {c.flags.ai_wrong_direction
                              ? 'AI confident error'
                              : c.flags.simple_correction_beat_ai
                                ? 'Simple a_H beat AI (coverage)'
                                : c.flags.stage_a_wrong_direction
                                  ? 'Stage A error'
                                  : 'Raw handover error'}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="chip chip--quiet"
                              onClick={() => { selectCase(c.case_id); switchTab('case') }}
                            >
                              Open case
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* VIEW 4: REPRODUCE A RESULT */}
        {bench && tab === 'reproduce' && (
          <div className="ms__stack">
            <section className="ms__panel">
              <p className="ms__eyebrow">Independent verification & provenance</p>
              <h2>Reproduce every chart, table, and hash</h2>
              <dl className="ms__hashlist">
                <div>
                  <dt>Artifact version</dt>
                  <dd><code>{bench.artifact_version}</code></dd>
                </div>
                <div>
                  <dt>Benchmark SHA-256</dt>
                  <dd>
                    <code>{bench._manifest?.sha256 ?? 'Unverified'}</code>{' '}
                    {bench._manifest?.verified && <span className="ms__badge ms__badge--ok">Verified in browser</span>}
                  </dd>
                </div>
                <div>
                  <dt>Stage A source replay status</dt>
                  <dd><code>{bench._manifest?.replay_status ?? 'unknown'}</code> (recomputed from <code>focus_weekly_CA_BC.parquet</code>, 2020–2021 excluded)</dd>
                </div>
                <div>
                  <dt>Sealed 2020–2021 holdout</dt>
                  <dd><code>{bench.split_governance.sealed_holdout_status}</code> — quarantined outside Git for <code>eval/run_eval.py</code></dd>
                </div>
              </dl>

              <div className="ms__cmds">
                {[
                  {
                    title: '1. Reproduce open sensor-switch benchmark (2022–2025, N=96)',
                    cmd: 'python benchmark/run_benchmark.py --split open_applicability_2022_2025',
                  },
                  {
                    title: '2. Run evaluation arithmetic & target-isolation regression tests',
                    cmd: 'pytest eval/test_eval_harness.py tests/science/test_residual_ai.py tests/science/test_evidence_repair.py -v',
                  },
                  {
                    title: '3. Run on sealed 2020–2021 holdout once $SEALED_EVAL_DIR is mounted',
                    cmd: 'python eval/run_eval.py --sealed-dir "$SEALED_EVAL_DIR" --out eval/eval_summary.json',
                  },
                ].map((item) => (
                  <div key={item.cmd} className="ms__cmd">
                    <div className="ms__cmd-head">
                      <strong>{item.title}</strong>
                      <button type="button" className="chip chip--quiet" onClick={() => copyCommand(item.cmd)}>
                        {copiedCmd === item.cmd ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <pre><code>{item.cmd}</code></pre>
                  </div>
                ))}
              </div>

              <div className="ms__downloads">
                <a className="chip" href={`${import.meta.env.BASE_URL}artifacts/ieee_benchmark/sensor_switch_benchmark.json`} download>
                  Download full benchmark JSON
                </a>
                <a className="chip chip--quiet" href={`${import.meta.env.BASE_URL}artifacts/bundle_index.json`} download>
                  Download bundle_index.json
                </a>
              </div>
            </section>
          </div>
        )}
      </div>
    </Hud>
  )
}
