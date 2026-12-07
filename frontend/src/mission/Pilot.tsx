import { useEffect, useMemo, useRef, useState } from 'react'
import Hud from '../components/Hud'
import SiteNav from '../components/SiteNav'
import {
  loadBenchmark,
  type BenchmarkCase,
  type DirectionLabel,
  type PilotCaseEntry,
  type SensorSwitchBenchmark,
} from './benchmarkLoader'
import './mission.css'
import { FACTS } from '../content/facts'
import { setPageTitle } from '../content/pageTitles'

type OrderGroup = 'group_a' | 'group_b'
type PilotChoice = 'increase' | 'decrease' | 'insufficient_evidence'
type ConditionId = 'calibrated_calendar' | 'the_third_eye'

interface TrialRecord {
  trial_index: number
  set_id: 'set_1' | 'set_2'
  case_id: string
  slot_type: string
  condition: ConditionId
  chosen_direction: PilotChoice
  approved_publish: boolean
  confidence: number
  seconds_elapsed: number
  paired_comparison_eligible: boolean
  viirs_days_with_file: number
  aqua_days_with_file: number
  days_in_period: number
  aqua_reference_direction: DirectionLabel
  is_unsupported_claim: boolean
  is_reversal: boolean
  is_supported_withheld: boolean
}

const DEFAULT_PROTOCOL_SEED = 20261203
const SESSION_KEY = 'the-third-eye-pilot-session-v2'
const FAST_RESPONSE_SECONDS = 5
const UNIT = 'fire cell-days per 1,000 clear land cell-days'

/** Short anonymous participant code, e.g. P-7K2QXM. */
function newParticipantId(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = new Uint8Array(6)
  crypto.getRandomValues(bytes)
  return 'P-' + Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}

/** Group comes from ?group=a|b when a researcher counterbalances by hand; otherwise a fair coin. */
function initialGroup(): { group: OrderGroup; method: 'random' | 'researcher_assigned' } {
  const g = new URLSearchParams(window.location.search).get('group')
  if (g === 'a') return { group: 'group_a', method: 'researcher_assigned' }
  if (g === 'b') return { group: 'group_b', method: 'researcher_assigned' }
  const b = new Uint8Array(1)
  crypto.getRandomValues(b)
  return { group: b[0] % 2 === 0 ? 'group_a' : 'group_b', method: 'random' }
}

interface SavedSession {
  participantId: string; role: string; yearsExp: string; orderGroup: OrderGroup; assignment: 'random' | 'researcher_assigned'
  phase: 'trial' | 'briefing' | 'done'; stepIdx: number; records: TrialRecord[]
  briefingText: string; briefingEvidence: string; allowAnonQuote: boolean
  submissionId?: string; sendStatus?: SendStatus
}

type SendStatus = 'idle' | 'sending' | 'sent' | 'failed' | 'not_configured'

function newSubmissionId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = new Uint8Array(16)
  crypto.getRandomValues(b)
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

function readSaved(): SavedSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    return raw ? (JSON.parse(raw) as SavedSession) : null
  } catch {
    return null
  }
}

const ROLES = [
  'GIS / remote sensing analyst',
  'Fire or land-management practitioner',
  'Environmental or earth-science researcher',
  'Graduate student (remote sensing / environment)',
  'Undergraduate student',
  'Other',
]

function fnv1a32(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffleWithinSet<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const LABEL_PLAIN: Record<DirectionLabel, string> = {
  increase: 'Increase',
  decrease: 'Decrease',
  within_margin: 'Within margin',
  insufficient_evidence: 'Insufficient evidence',
  unavailable: 'Unavailable',
}

function fmtRate(v: number | null | undefined, digits = 4): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  return v.toFixed(digits)
}

function median(nums: number[]): number {
  if (!nums.length) return 0
  const s = [...nums].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** Blind Practitioner Briefing Pilot (/pilot).
 *
 * Condition A: Competent Conventional Calibrated Calendar (frozen single-factor a_H + day counts).
 * Condition B: THE THIRD EYE (Residual AI + Reversal Boundary + Matched-Date Coverage Gate).
 * Strictly hides target MODIS Aqua observations until ALL 8 decisions are submitted.
 */
export default function Pilot() {
  const [bench, setBench] = useState<SensorSwitchBenchmark | null>(null)
  const [loading, setLoading] = useState(true)

  // Setup state. A session saved in this tab is restored, so a refresh does not lose decisions.
  const [saved] = useState(readSaved)
  const [assigned] = useState(initialGroup)
  const [participantId, setParticipantId] = useState(() => saved?.participantId ?? newParticipantId())
  const [role, setRole] = useState(saved?.role ?? '')
  const [yearsExp, setYearsExp] = useState(saved?.yearsExp ?? '')
  const [orderGroup, setOrderGroup] = useState<OrderGroup>(saved?.orderGroup ?? assigned.group)
  const [assignment, setAssignment] = useState<'random' | 'researcher_assigned'>(saved?.assignment ?? assigned.method)
  const [consent, setConsent] = useState(Boolean(saved))
  const [phase, setPhase] = useState<'setup' | 'trial' | 'briefing' | 'done'>(saved?.phase ?? 'setup')

  // Active trial state
  const [stepIdx, setStepIdx] = useState(saved?.stepIdx ?? 0)
  const [choice, setChoice] = useState<PilotChoice | null>(null)
  const [approvePublish, setApprovePublish] = useState<boolean | null>(null)
  const [confidence, setConfidence] = useState<number | null>(null)
  const [records, setRecords] = useState<TrialRecord[]>(saved?.records ?? [])
  const caseStartRef = useRef<number>(Date.now())
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
  }, [phase, stepIdx])

  // Separate post-pilot unfamiliar briefing writing exercise (blind-reviewable)
  const [briefingText, setBriefingText] = useState(saved?.briefingText ?? '')
  const [briefingEvidence, setBriefingEvidence] = useState(saved?.briefingEvidence ?? '')
  const [allowAnonQuote, setAllowAnonQuote] = useState(saved?.allowAnonQuote ?? false)
  const [submissionId, setSubmissionId] = useState(() => saved?.submissionId ?? newSubmissionId())
  // A session saved mid-send restarts as idle, so the automatic send runs again (the sheet ignores duplicates).
  const [sendStatus, setSendStatus] = useState<SendStatus>(saved?.sendStatus === 'sent' ? 'sent' : 'idle')

  // Keep the running session in this tab only, and warn before leaving mid-trial.
  useEffect(() => {
    try {
      if (phase === 'setup') sessionStorage.removeItem(SESSION_KEY)
      else {
        const s: SavedSession = { participantId, role, yearsExp, orderGroup, assignment, phase, stepIdx, records, briefingText, briefingEvidence, allowAnonQuote, submissionId, sendStatus }
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(s))
      }
    } catch { /* storage unavailable: the session is simply not restorable */ }
  }, [participantId, role, yearsExp, orderGroup, assignment, phase, stepIdx, records, briefingText, briefingEvidence, allowAnonQuote, submissionId, sendStatus])

  useEffect(() => {
    if (phase !== 'trial' && phase !== 'briefing') return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [phase])

  useEffect(() => {
    setPageTitle('/pilot')
    loadBenchmark(`${import.meta.env.BASE_URL}artifacts/`).then(setBench).finally(() => setLoading(false))
  }, [])

  const protocolShuffleSeed = bench?.pilot_study?.shuffle_seed ?? DEFAULT_PROTOCOL_SEED
  const sessionShuffleSeed = useMemo(
    () => fnv1a32(`${protocolShuffleSeed}:${participantId.trim() || 'P01'}:${orderGroup}`),
    [protocolShuffleSeed, participantId, orderGroup],
  )

  const schedule: Array<{ entry: PilotCaseEntry; set_id: 'set_1' | 'set_2'; condition: ConditionId; full: BenchmarkCase }> = useMemo(() => {
    if (!bench?.pilot_study) return []
    const byId = new Map(bench.cases.map((c) => [c.case_id, c]))
    const rng = mulberry32(sessionShuffleSeed)
    // Deterministic within-set shuffle from canonical case_id ordering using the recorded session seed
    const s1Base = [...bench.pilot_study.set_1].sort((a, b) => a.case_id.localeCompare(b.case_id))
    const s2Base = [...bench.pilot_study.set_2].sort((a, b) => a.case_id.localeCompare(b.case_id))
    const s1 = shuffleWithinSet(s1Base, rng)
    let s2 = shuffleWithinSet(s2Base, rng)
    const s1Pattern = s1.map((e) => e.slot_type).join('|')
    // Ensure Set 2 never repeats Set 1's slot-type sequence under the same recorded seed
    for (let attempt = 0; attempt < 8 && s2.map((e) => e.slot_type).join('|') === s1Pattern; attempt += 1) {
      s2 = shuffleWithinSet(s2Base, rng)
    }
    const cond1: ConditionId = orderGroup === 'group_a' ? 'calibrated_calendar' : 'the_third_eye'
    const cond2: ConditionId = orderGroup === 'group_a' ? 'the_third_eye' : 'calibrated_calendar'
    const out: Array<{ entry: PilotCaseEntry; set_id: 'set_1' | 'set_2'; condition: ConditionId; full: BenchmarkCase }> = []
    for (const e of s1) { const f = byId.get(e.case_id); if (f) out.push({ entry: e, set_id: 'set_1', condition: cond1, full: f }) }
    for (const e of s2) { const f = byId.get(e.case_id); if (f) out.push({ entry: e, set_id: 'set_2', condition: cond2, full: f }) }
    return out
  }, [bench, orderGroup, sessionShuffleSeed])

  const startSession = () => {
    setStepIdx(0)
    setRecords([])
    setChoice(null)
    setApprovePublish(null)
    setConfidence(null)
    setBriefingText('')
    setBriefingEvidence('')
    setAllowAnonQuote(false)
    caseStartRef.current = Date.now()
    setPhase('trial')
  }

  // Separate unfamiliar case strictly outside the 8 scored pilot cases and CA Jul 2024
  const briefingCase: BenchmarkCase | null = useMemo(() => {
    if (!bench) return null
    const usedIds = new Set(schedule.map((s) => s.entry.case_id))
    usedIds.add('GAUL-3218:2024-07')
    return (
      bench.cases.find((c) => c.case_id === 'GAUL-3218:2024-08' && !usedIds.has(c.case_id))
      ?? bench.cases.find((c) => c.split === 'open_applicability_2022_2025' && !usedIds.has(c.case_id) && c.flags.raw_wrong_direction)
      ?? bench.cases.find((c) => c.split === 'open_applicability_2022_2025' && !usedIds.has(c.case_id))
      ?? null
    )
  }, [bench, schedule])
  const briefingCondition: ConditionId = orderGroup === 'group_a' ? 'the_third_eye' : 'calibrated_calendar'

  const submitCurrent = () => {
    const item = schedule[stepIdx]
    if (!item || !choice || approvePublish === null || confidence === null) return
    const elapsed = Math.max(1, Math.round((Date.now() - caseStartRef.current) / 1000))
    const refLabel = item.entry.ground_truth_aqua_label
    const coverageIneligible = !item.entry.paired_comparison_eligible

    // Approving a directional claim is unsupported if:
    //  (a) the month fails the coverage gate (missing days), OR
    //  (b) Aqua stayed within the practical margin, OR
    //  (c) the chosen direction disagrees with Aqua.
    const isUnsupported =
      approvePublish &&
      (choice === 'increase' || choice === 'decrease') &&
      (coverageIneligible || refLabel === 'within_margin' || refLabel !== choice)

    // A reversal: an approved direction opposite to a real Aqua change. Counted on its own and also as unsupported.
    const isReversal =
      approvePublish &&
      (choice === 'increase' || choice === 'decrease') &&
      (refLabel === 'increase' || refLabel === 'decrease') &&
      refLabel !== choice

    // Withholding a genuinely supported directional claim on a complete month
    const isWithheld =
      !coverageIneligible &&
      (refLabel === 'increase' || refLabel === 'decrease') &&
      (choice === 'insufficient_evidence' || !approvePublish)

    const nextRecords: TrialRecord[] = [
      ...records,
      {
        trial_index: stepIdx + 1,
        set_id: item.set_id,
        case_id: item.entry.case_id,
        slot_type: item.entry.slot_type,
        condition: item.condition,
        chosen_direction: choice,
        approved_publish: approvePublish,
        confidence,
        seconds_elapsed: elapsed,
        paired_comparison_eligible: item.entry.paired_comparison_eligible,
        viirs_days_with_file: item.full.coverage_check.viirs_days_with_file,
        aqua_days_with_file: item.full.coverage_check.aqua_days_with_file,
        days_in_period: item.full.coverage_check.days_in_period,
        aqua_reference_direction: refLabel,
        is_unsupported_claim: isUnsupported,
        is_reversal: isReversal,
        is_supported_withheld: isWithheld,
      },
    ]
    setRecords(nextRecords)
    if (stepIdx + 1 >= schedule.length) {
      setPhase(briefingCase ? 'briefing' : 'done')
    } else {
      setStepIdx(stepIdx + 1)
      setChoice(null)
      setApprovePublish(null)
      setConfidence(null)
      caseStartRef.current = Date.now()
    }
  }

  // Automatic collection: send the finished session once. The server validates every field and the
  // sheet ignores repeats of the same submission ID, so a retry can never create a duplicate row.
  const sendSession = async () => {
    if (!records.length) return
    setSendStatus('sending')
    const payload = {
      submission_id: submissionId,
      session: {
        participant_id: participantId,
        role,
        years_exp: yearsExp.trim(),
        order_group: orderGroup,
        assignment_method: assignment,
        consent_given: consent,
        benchmark_sha256: bench?._manifest?.sha256 ?? '',
        protocol_shuffle_seed: protocolShuffleSeed,
        session_shuffle_seed: sessionShuffleSeed,
      },
      records: records.map((r) => ({ ...r, is_reversal: r.is_reversal ?? false })),
      briefing: briefingCase
        ? { case_id: briefingCase.case_id, condition: briefingCondition, text: briefingText, evidence: briefingEvidence, allow_anonymous_quote: allowAnonQuote }
        : {},
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await fetch('/api/pilot-submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        if (res.ok) { setSendStatus('sent'); return }
        if (res.status === 503 || res.status === 404) { setSendStatus('not_configured'); return }
        if (res.status === 400) break
      } catch { /* network error: retry once */ }
      await new Promise((r) => window.setTimeout(r, 1500))
    }
    setSendStatus('failed')
  }

  useEffect(() => {
    if (phase === 'done' && sendStatus === 'idle' && records.length) void sendSession()
  }, [phase]) // eslint-disable-line react-hooks/exhaustive-deps

  const downloadCsv = () => {
    const header = [
      'participant_id', 'role', 'years_exp', 'order_group', 'assignment_method', 'consent_given', 'benchmark_sha256',
      'protocol_shuffle_seed', 'session_shuffle_seed',
      'trial_index', 'set_id', 'case_id', 'slot_type', 'condition', 'paired_comparison_eligible',
      'viirs_days_with_file', 'aqua_days_with_file', 'days_in_period', 'chosen_direction', 'approved_publish',
      'confidence_1_5', 'seconds_elapsed', 'aqua_reference_direction',
      'is_unsupported_claim', 'is_reversal', 'is_supported_withheld', 'fast_response_under_5s',
    ]
    const lines = [header.join(',')]
    for (const r of records) {
      lines.push([
        participantId, role, yearsExp, orderGroup, assignment, consent, bench?._manifest?.sha256 ?? '',
        protocolShuffleSeed, sessionShuffleSeed,
        r.trial_index, r.set_id, r.case_id, r.slot_type, r.condition, r.paired_comparison_eligible,
        r.viirs_days_with_file, r.aqua_days_with_file, r.days_in_period, r.chosen_direction, r.approved_publish,
        r.confidence, r.seconds_elapsed, r.aqua_reference_direction,
        r.is_unsupported_claim, r.is_reversal ?? false, r.is_supported_withheld, r.seconds_elapsed < FAST_RESPONSE_SECONDS,
      ].map((v) => JSON.stringify(String(v))).join(','))
    }
    const blob = new Blob([`${lines.join('\n')}\n`], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `pilot_results_${participantId.replace(/\W+/g, '_')}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const getBriefingAnonCode = () => {
    if (!briefingCase) return 'BRF-0000'
    return `BRF-${(fnv1a32(`${participantId}:${briefingCase.case_id}`) % 9000 + 1000)}`
  }

  const downloadBlindBriefing = () => {
    if (!briefingCase) return
    const anonCode = getBriefingAnonCode()
    // Strictly blind reviewer packet: zero participant_id, zero assigned tool/condition, zero Aqua ground truth.
    const md = [
      `# Blind Practitioner Briefing Review Packet`,
      ``,
      `- **Blind Review ID:** \`${anonCode}\``,
      `- **Case:** ${briefingCase.region_name} — ${briefingCase.period_label} (\`${briefingCase.case_id}\`)`,
      `- **Participant Background:** ${role} (${yearsExp} yrs GIS/remote sensing)`,
      `- **Permission for anonymized quote:** ${allowAnonQuote ? 'Yes' : 'No'}`,
      ``,
      `## Practitioner's Two-Sentence Land-Manager Briefing`,
      briefingText.trim() || '*(skipped)*',
      ``,
      `## Evidence Cited by Practitioner`,
      briefingEvidence.trim() || '*(none entered)*',
      ``,
      `## External Blind Reviewer Rubric`,
      `- [ ] **1. Direction defensible?** (Matches verified coverage & reference check)`,
      `- [ ] **2. Uncertainty explained correctly?** (States sensor switch / margin / missing days accurately)`,
      `- [ ] **3. Traceable to source?** (Reader can verify dates, region, and baseline)`,
      ``,
    ].join('\n')
    const blob = new Blob([md], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `briefing_blind_packet_${anonCode}.md`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const downloadResearcherKey = () => {
    if (!briefingCase) return
    const anonCode = getBriefingAnonCode()
    const keyPayload = {
      schema_version: 'tte-pilot-briefing-key-v1',
      note: 'RESEARCHER-ONLY UNBLINDING KEY — DO NOT SEND TO EXTERNAL BLIND REVIEWER.',
      blind_review_id: anonCode,
      participant_id: participantId,
      order_group: orderGroup,
      assigned_condition: briefingCondition,
      case_id: briefingCase.case_id,
      paired_comparison_eligible: briefingCase.paired_comparison_eligible,
      aqua_reference_label: briefingCase.reference_aqua_to_aqua.label,
    }
    const blob = new Blob([JSON.stringify(keyPayload, null, 2) + '\n'], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `briefing_researcher_key_${anonCode}_${participantId.replace(/\W+/g, '_')}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const current = schedule[stepIdx]
  const calTrials = records.filter((r) => r.condition === 'calibrated_calendar')
  const tteTrials = records.filter((r) => r.condition === 'the_third_eye')

  return (
    <Hud
      className="mission"
      objective={{ title: 'Blind Pilot', hint: 'Judge 8 real fire months before seeing the answer.' }}
      top={<span className="ms__kicker">BLIND CHALLENGE · 8 REAL FIRE MONTHS</span>}
      bottom={<SiteNav active="pilot" />}
    >
      <div className="ms__scroll" ref={scrollRef}>
        <div className="ms__container">
          {loading && <section className="ms__card"><p className="ms__sub">Loading verified pilot cases…</p></section>}

          {/* SETUP: consent first, then background. Nothing is sent anywhere. */}
          {!loading && bench && phase === 'setup' && (
            <section className="ms__card">
              <span className="ms__kicker">Research study · about 15 minutes · answers unlock at the end</span>
              <h2 className="ms__title">Would you publish these fire trends?</h2>
              <p className="ms__sub">
                You will review {schedule.length || 8} real fire months in two sets of 4. One set shows a standard calibrated chart; the other shows
                The Third Eye. For each month, choose the sentence you would put in a seasonal briefing. The reference answer stays hidden until you finish.
              </p>

              <div className="ms__consent" role="region" aria-labelledby="consent-title">
                <h3 id="consent-title" className="ms__drawer-title">Before you start</h3>
                <ul>
                  <li><b>Purpose:</b> test whether The Third Eye helps people avoid publishing fire trends that the data cannot support.</li>
                  <li><b>What is recorded:</b> your 8 choices, confidence, time per case, your role and years of experience, and the optional briefing you write at the end. No name, email or IP address is stored.</li>
                  <li><b>Where it goes:</b> when you finish, these answers are sent automatically to the Parallax Zero team and saved in a private spreadsheet. Nothing is sent before you finish, and you can also download your own copy.</li>
                  <li><b>Your rights:</b> taking part is voluntary. You can stop at any time by closing the tab (nothing is sent), or ask the Parallax Zero team to delete your answers later using your participant code.</li>
                  <li><b>Contact:</b> open an issue on <a href={`${FACTS.repoUrl}/issues`} target="_blank" rel="noreferrer">the project&apos;s GitHub page</a> or reply to the person who sent you this link.</li>
                </ul>
                <label className="ms__check">
                  <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                  <span>I have read this and agree to take part.</span>
                </label>
              </div>

              <div className="ms__formgrid">
                <label className="ms__field" htmlFor="pilot-role">
                  Your background (required)
                  <select id="pilot-role" className="ms__select" value={role} onChange={(e) => setRole(e.target.value)} required>
                    <option value="">Choose one…</option>
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </label>
                <label className="ms__field" htmlFor="pilot-years">
                  Years of GIS / remote-sensing experience (required)
                  <input id="pilot-years" className="ms__input" type="number" min="0" max="60" inputMode="numeric" value={yearsExp} onChange={(e) => setYearsExp(e.target.value)} required />
                </label>
                <div className="ms__field">
                  Your participant code
                  <span className="ms__input" aria-live="polite"><code>{participantId}</code></span>
                  <small className="ms__note">Write it down if you may want your data deleted later.</small>
                </div>
                <div className="ms__field">
                  Order
                  <span className="ms__input">
                    {orderGroup === 'group_a' ? 'Group A — standard chart first' : 'Group B — The Third Eye first'}
                    {' '}({assignment === 'random' ? 'assigned at random' : 'assigned by the researcher'})
                  </span>
                </div>
              </div>

              <div className="ms__btnrow">
                <button
                  type="button"
                  className="chip"
                  disabled={schedule.length === 0 || !consent || !role || yearsExp.trim() === '' || Number(yearsExp) < 0}
                  onClick={startSession}
                >
                  Begin ({schedule.length} cases)
                </button>
                {(!consent || !role || yearsExp.trim() === '') && (
                  <span className="ms__note">Tick the consent box and fill in both fields to begin.</span>
                )}
              </div>
            </section>
          )}

          {/* ACTIVE BLIND TRIAL CASE */}
          {phase === 'trial' && current && (() => {
            const c = current.full
            const isTte = current.condition === 'the_third_eye'
            const baseRate = c.observations.aqua_baseline_rate
            const viirsRate = c.observations.viirs_target_rate
            const stageARate = c.predictions.stage_a_point.target_rate ?? 0
            const aiRate = c.predictions.residual_ai.target_rate ?? 0
            const maxVal = Math.max(baseRate, viirsRate, stageARate, isTte ? aiRate : 0, 0.02) * 1.15
            const pct = (v: number) => `${Math.max(3, (v / maxVal) * 100).toFixed(1)}%`
            const sc = c.reversal_analysis.scalar_reversal

            return (
              <section className="ms__card">
                <div className="ms__headrow">
                  <div className="ms__card-meta">
                    <span className="ms__id">Case {stepIdx + 1} of {schedule.length}</span>
                    <span className={`ms__tag ${isTte ? 'ms__tag--ok' : 'ms__tag--warn'}`}>
                      {isTte ? 'Condition B · THE THIRD EYE' : 'Condition A · Calibrated Calendar (a_H)'}
                    </span>
                  </div>
                  <span className="ms__note">Aqua target locked until end of session</span>
                </div>

                <h2 className="ms__title">{c.region_name} — {c.period_label}</h2>
                <p className="ms__sub">
                  Compared against {c.baseline_label}. Target-month file counts: VIIRS {c.coverage_check.viirs_days_with_file}/{c.coverage_check.days_in_period} days · Aqua {c.coverage_check.aqua_days_with_file}/{c.coverage_check.days_in_period} days (Aqua target fire rate locked). Practical margin: ±{c.practical_margin_tau}. Values are {UNIT}.
                </p>

                <div className="ms__chart">
                  <div className="ms__barlist">
                    <div className="ms__baritem">
                      <span className="ms__barlbl">Earlier · {c.baseline_label} (Aqua)</span>
                      <div className="ms__track"><div className="ms__fill ms__fill--aqua" style={{ width: pct(baseRate) }} /></div>
                      <span className="ms__num">{fmtRate(baseRate)}</span>
                    </div>
                    <div className="ms__baritem">
                      <span className="ms__barlbl">Later · {c.period_label} (VIIRS raw · {(c.observations.viirs_usable_fraction * 100).toFixed(0)}% usable)</span>
                      <div className="ms__track"><div className="ms__fill ms__fill--viirs" style={{ width: pct(viirsRate) }} /></div>
                      <span className="ms__num">{fmtRate(viirsRate)}</span>
                    </div>
                    <div className="ms__baritem">
                      <span className="ms__barlbl">Calibrated VIIRS (single-factor a_H = {c.predictions.stage_a_point.a_h?.toFixed(2)}×)</span>
                      <div className="ms__track"><div className="ms__fill ms__fill--aqua" style={{ width: pct(stageARate), opacity: 0.72 }} /></div>
                      <span className="ms__num">{fmtRate(stageARate)}</span>
                    </div>
                    {isTte && (
                      <div className="ms__baritem">
                        <span className="ms__barlbl">THE THIRD EYE Residual AI (Aqua scale)</span>
                        <div className="ms__track"><div className="ms__fill ms__fill--ai" style={{ width: pct(aiRate) }} /></div>
                        <span className="ms__num">{fmtRate(aiRate)}</span>
                      </div>
                    )}
                  </div>
                </div>

                {!isTte && (
                  <p className="ms__note">
                    Calibrated calendar readout: a_H-scaled change = {c.predictions.stage_a_point.effect !== null ? `${c.predictions.stage_a_point.effect >= 0 ? '+' : ''}${c.predictions.stage_a_point.effect.toFixed(4)}` : '—'} ({LABEL_PLAIN[c.predictions.stage_a_point.label]}).
                  </p>
                )}

                {isTte && (
                  <div className={`ms__banner ${!c.paired_comparison_eligible ? 'ms__banner--warn' : ''}`}>
                    <strong>THE THIRD EYE guidance: {LABEL_PLAIN[c.predictions.residual_ai.label]}.</strong>{' '}
                    {c.predictions.residual_ai.withhold_reason
                      ?? `Residual AI Aqua-scale estimate is ${fmtRate(aiRate)} (change ${c.predictions.residual_ai.effect !== null ? (c.predictions.residual_ai.effect >= 0 ? '+' : '') + c.predictions.residual_ai.effect.toFixed(4) : '—'}, OOF error scale ±${fmtRate(c.predictions.residual_ai.sigma_hat)}).`}
                    {sc?.equality_factor ? ` Reversal equality factor: ${sc.equality_factor.toFixed(2)}× (2016–2018 fitted factor: ${c.predictions.stage_a_point.a_h?.toFixed(2)}×; ${sc.envelope_label}).` : ''}
                  </div>
                )}

                <div className="ms__pilot-q">
                  <span className="ms__call-lbl">1. Which sentence belongs in your seasonal briefing?</span>
                  <div className="ms__radio-row" role="group" aria-label="Briefing sentence">
                    <button type="button" className="chip" aria-pressed={choice === 'increase'} onClick={() => setChoice('increase')}>Fire activity increased</button>
                    <button type="button" className="chip" aria-pressed={choice === 'decrease'} onClick={() => setChoice('decrease')}>Fire activity decreased</button>
                    <button type="button" className="chip" aria-pressed={choice === 'insufficient_evidence'} onClick={() => setChoice('insufficient_evidence')}>Insufficient evidence to report a trend</button>
                  </div>
                </div>

                <div className="ms__pilot-q">
                  <span className="ms__call-lbl">2. Would you approve this sentence for publication?</span>
                  <div className="ms__radio-row" role="group" aria-label="Approve publication">
                    <button type="button" className="chip" aria-pressed={approvePublish === true} onClick={() => setApprovePublish(true)}>Yes — approve</button>
                    <button type="button" className="chip" aria-pressed={approvePublish === false} onClick={() => setApprovePublish(false)}>No — do not publish</button>
                  </div>
                </div>

                <div className="ms__pilot-q">
                  <span className="ms__call-lbl">3. Confidence (1 = low, 5 = high){confidence !== null && <>: <strong>{confidence}</strong></>}</span>
                  <div className="ms__radio-row" role="group" aria-label="Confidence">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" className="chip chip--quiet" aria-pressed={confidence === n} onClick={() => setConfidence(n)}>{n}</button>
                    ))}
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    className="chip"
                    disabled={!choice || approvePublish === null || confidence === null}
                    onClick={submitCurrent}
                  >
                    {stepIdx + 1 >= schedule.length ? 'Finish & score session' : 'Lock decision & next case'}
                  </button>
                </div>
              </section>
            )
          })()}

          {/* SEPARATE UNFAMILIAR BRIEFING WRITING EXERCISE (BEFORE REVEALING AQUA ANSWERS) */}
          {phase === 'briefing' && briefingCase && (() => {
            const c = briefingCase
            const isTte = briefingCondition === 'the_third_eye'
            const baseRate = c.observations.aqua_baseline_rate
            const viirsRate = c.observations.viirs_target_rate
            const stageARate = c.predictions.stage_a_point.target_rate ?? 0
            const aiRate = c.predictions.residual_ai.target_rate ?? 0
            const sc = c.reversal_analysis.scalar_reversal
            return (
              <section className="ms__card">
                <div className="ms__headrow">
                  <span className="ms__kicker">Post-pilot exercise · Unfamiliar case · Aqua still locked</span>
                  <span className={`ms__tag ${isTte ? 'ms__tag--ok' : 'ms__tag--warn'}`}>
                    {isTte ? 'Using THE THIRD EYE' : 'Using Calibrated Calendar (a_H)'}
                  </span>
                </div>
                <h2 className="ms__title">Write a 2-sentence briefing for a land manager</h2>
                <p className="ms__sub">
                  All 8 scored pilot decisions are locked. Before unlocking the answers, review this separate month (<strong>{c.region_name} — {c.period_label}</strong>, VIIRS {c.coverage_check.viirs_days_with_file}/{c.coverage_check.days_in_period} days · Aqua {c.coverage_check.aqua_days_with_file}/{c.coverage_check.days_in_period} days) and draft two sentences you would actually send in a report. An external reviewer will score direction, uncertainty, and traceability blindly.
                </p>

                <dl className="ms__kv">
                  <div><dt>{c.baseline_label} (Aqua)</dt><dd>{fmtRate(baseRate)}</dd></div>
                  <div><dt>{c.period_label} VIIRS raw</dt><dd>{fmtRate(viirsRate)} ({(c.observations.viirs_usable_fraction * 100).toFixed(0)}% clear)</dd></div>
                  <div><dt>Calibrated a_H ({c.predictions.stage_a_point.a_h?.toFixed(2)}×)</dt><dd>{fmtRate(stageARate)} ({LABEL_PLAIN[c.predictions.stage_a_point.label]})</dd></div>
                  {isTte && (
                    <div>
                      <dt>THE THIRD EYE Residual AI</dt>
                      <dd>
                        {fmtRate(aiRate)} · <strong>{LABEL_PLAIN[c.predictions.residual_ai.label]}</strong>{' '}
                        {sc?.equality_factor ? <span style={{ whiteSpace: 'nowrap' }}>(flips at {sc.equality_factor.toFixed(2)}×)</span> : null}
                      </dd>
                    </div>
                  )}
                </dl>

                {isTte && c.predictions.residual_ai.withhold_reason && (
                  <div className="ms__banner ms__banner--warn">
                    <strong>THE THIRD EYE alert:</strong> {c.predictions.residual_ai.withhold_reason}
                  </div>
                )}

                <label className="ms__field">
                  Two sentences you would send to a land manager:
                  <textarea
                    className="ms__textarea"
                    value={briefingText}
                    onChange={(e) => setBriefingText(e.target.value)}
                    placeholder={`e.g. For ${c.region_name} in ${c.period_label}, ...`}
                  />
                </label>

                <label className="ms__field">
                  Which specific evidence (dates, file counts, baseline, or uncertainty) backs those sentences?
                  <textarea
                    className="ms__textarea"
                    value={briefingEvidence}
                    onChange={(e) => setBriefingEvidence(e.target.value)}
                    placeholder="e.g. VIIRS file count, 2016–2018 Aqua baseline, reversal margin..."
                  />
                </label>

                <label className="ms__check">
                  <input type="checkbox" checked={allowAnonQuote} onChange={(e) => setAllowAnonQuote(e.target.checked)} />
                  <span>Allow this anonymized briefing example to be included in the IEEE submission package</span>
                </label>

                <div className="ms__btnrow">
                  <button type="button" className="chip" disabled={!briefingText.trim()} onClick={() => setPhase('done')}>
                    Submit briefing &amp; unlock answers
                  </button>
                  <button type="button" className="chip chip--quiet" onClick={() => setPhase('done')}>
                    Skip exercise &amp; unlock answers
                  </button>
                </div>
              </section>
            )
          })()}

          {/* SESSION COMPLETE & DEBRIEF */}
          {phase === 'done' && (
            <section className="ms__card">
              <span className="ms__kicker">Session complete · Aqua reference unlocked · Order seed {sessionShuffleSeed}</span>
              <h2 className="ms__title">Pilot results for {participantId}</h2>

              <dl className="ms__kv">
                <div>
                  <dt>Calibrated Calendar (a_H): unsupported claims approved</dt>
                  <dd><strong>{calTrials.filter((r) => r.is_unsupported_claim).length}</strong> / {calTrials.length}</dd>
                </div>
                <div>
                  <dt>THE THIRD EYE: unsupported claims approved</dt>
                  <dd><strong>{tteTrials.filter((r) => r.is_unsupported_claim).length}</strong> / {tteTrials.length}</dd>
                </div>
                <div>
                  <dt>Direction reversals approved (Calibrated vs Third Eye)</dt>
                  <dd>{calTrials.filter((r) => r.is_reversal).length} vs {tteTrials.filter((r) => r.is_reversal).length}</dd>
                </div>
                <div>
                  <dt>Supported trends withheld (Calibrated vs Third Eye)</dt>
                  <dd>{calTrials.filter((r) => r.is_supported_withheld).length} vs {tteTrials.filter((r) => r.is_supported_withheld).length}</dd>
                </div>
                <div>
                  <dt>Median decision time (Calibrated vs Third Eye)</dt>
                  <dd>{median(calTrials.map((r) => r.seconds_elapsed))}s vs {median(tteTrials.map((r) => r.seconds_elapsed))}s</dd>
                </div>
              </dl>

              <div className="ms__tablewrap" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
                <table className="ms__table">
                  <thead>
                    <tr>
                      <th>Case</th>
                      <th>Condition</th>
                      <th>Coverage</th>
                      <th>Your call</th>
                      <th>Published?</th>
                      <th>Aqua reference</th>
                      <th>Outcome</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.map((r) => {
                      const full = bench?.cases.find((c) => c.case_id === r.case_id)
                      const outcome: string[] = []
                      if (r.is_reversal) outcome.push('Reversal')
                      if (r.is_unsupported_claim && !r.paired_comparison_eligible) outcome.push('published on missing days')
                      else if (r.is_unsupported_claim && !r.is_reversal) outcome.push('Unsupported claim')
                      const label = outcome.length
                        ? outcome.join(' + ').replace(/^./, (ch) => ch.toUpperCase())
                        : r.is_supported_withheld ? 'Conservative withhold' : 'Defensible decision'
                      return (
                        <tr key={r.case_id}>
                          <td><strong title={r.case_id}>{full ? `${full.region_name} · ${full.period_label}` : r.case_id}</strong></td>
                          <td>{r.condition === 'the_third_eye' ? 'The Third Eye' : 'Calibrated (a_H)'}</td>
                          <td>{r.paired_comparison_eligible ? 'Complete' : 'Incomplete (withhold)'}</td>
                          <td>{LABEL_PLAIN[r.chosen_direction]}</td>
                          <td>{r.approved_publish ? 'Yes' : 'No'}</td>
                          <td>{LABEL_PLAIN[r.aqua_reference_direction]}</td>
                          <td className={r.is_unsupported_claim ? 'is-bad' : 'is-good'}>
                            {label}
                            {r.seconds_elapsed < FAST_RESPONSE_SECONDS && <small className="ms__note"> · answered in {r.seconds_elapsed}s</small>}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <div
                className={`ms__banner ms__sendstatus ms__sendstatus--${sendStatus}`}
                role="status"
                aria-live="polite"
              >
                {sendStatus === 'sending' && <p><strong>Sending your answers…</strong></p>}
                {sendStatus === 'idle' && <p><strong>Preparing to send your answers…</strong></p>}
                {sendStatus === 'sent' && (
                  <p><strong>Submitted automatically. Thank you!</strong> Your answers reached the study team. You don&apos;t need to send anything. Your participant code is <code>{participantId}</code>.</p>
                )}
                {(sendStatus === 'failed' || sendStatus === 'not_configured') && (
                  <>
                    <p>
                      <strong>{sendStatus === 'failed' ? 'We could not send your answers automatically.' : 'Automatic sending is not available right now.'}</strong>{' '}
                      Please download the CSV below and send it to the person who invited you. Your participant code is <code>{participantId}</code>.
                    </p>
                    {sendStatus === 'failed' && (
                      <button type="button" className="chip chip--quiet" onClick={() => void sendSession()}>Try sending again</button>
                    )}
                  </>
                )}
              </div>
              <div className="ms__btnrow">
                <button type="button" className={sendStatus === 'sent' ? 'chip chip--quiet' : 'chip'} onClick={downloadCsv}>
                  {sendStatus === 'sent' ? `Download a copy (${participantId})` : `Download CSV (${participantId})`}
                </button>
                {briefingText.trim() && (
                  <>
                    <button type="button" className="chip chip--quiet" onClick={downloadBlindBriefing}>Download Blind-Review Packet (.md)</button>
                    <button type="button" className="chip chip--quiet" onClick={downloadResearcherKey}>Download Researcher Key (.json)</button>
                  </>
                )}
                <button
                  type="button"
                  className="chip chip--quiet"
                  onClick={() => {
                    const g = initialGroup()
                    setParticipantId(newParticipantId())
                    setOrderGroup(g.group)
                    setAssignment(g.method)
                    setRole('')
                    setYearsExp('')
                    setConsent(false)
                    setRecords([])
                    setStepIdx(0)
                    setSubmissionId(newSubmissionId())
                    setSendStatus('idle')
                    setPhase('setup')
                  }}
                >
                  Start new participant
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </Hud>
  )
}
