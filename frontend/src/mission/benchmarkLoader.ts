/** Typed loader and deterministic briefing-claim parser for the IEEE
 * Sensor-Switch & Evidence Repair benchmark bundle.
 *
 * Zero external API or LLM dependency: every parsed claim maps strictly to a
 * registered region, month, and year in the SHA-256 verified artifact. Sealed
 * years (2020–2021) and out-of-scope geographies are explicitly refused.
 */

export type DirectionLabel = 'increase' | 'decrease' | 'within_margin' | 'insufficient_evidence' | 'unavailable'

export interface MethodPrediction {
  target_rate?: number
  a_h?: number
  learned_residual?: number
  sigma_hat?: number
  effect: number | null
  direction: number | null
  label: DirectionLabel
  is_abstention: boolean
  withhold_reason?: string | null
}

export interface ReversalVariant {
  variant_id: string
  factor: number
}

export interface ReversalAnalysis {
  available: boolean
  reason?: string
  aqua_r_baseline?: number
  viirs_r_target?: number
  practical_margin_tau?: number
  unit?: string
  scalar_reversal?: {
    reversal_possible: boolean
    reason?: string
    equality_factor: number | null
    decrease_boundary_factor: number | null
    increase_boundary_factor: number | null
    decrease_possible: boolean
    increase_possible: boolean
    stage_a_variants: ReversalVariant[]
    stage_a_envelope: [number, number] | null
    envelope_label: string
    envelope_crosses_boundary: boolean
    nearest_boundary_factor?: number | null
    nearest_boundary_description?: string | null
    percent_factor_shift_to_reverse?: number | null
    plain_explanation?: string
  }
  ai_reversal?: {
    ai_verdict: DirectionLabel
    effective_factor: number | null
    predicted_effect: number
    decision_gate_margin: number
    rate_error_to_withhold: number
    rate_error_to_flip_sign: number
    dev_sigma_hat: number | null
    error_to_withhold_in_sigma: number | null
    error_to_flip_in_sigma: number | null
    assumption_note: string
  } | null
}

export interface EvidenceRepairOutcome {
  selected_candidate_id: string | null
  selected_period_label: string | null
  revealed_aqua_r: number | null
  candidate_sigma_hat: number | null
  candidate_z_discrepancies: Record<string, number>
  min_discrepancy_z: number | null
  posterior_weights: Record<string, number>
  updated_target_rate: number
  updated_effect: number
  effective_sigma: number
  decision_gate: number
  after_reveal_status: 'resolved_within_tested_set' | 'still_ambiguous' | 'inconsistent'
  predicted_direction: number | null
  is_abstention: boolean
}

export interface InteractiveCandidate {
  candidate_id: string
  period_label: string
  viirs_r: number
  viirs_usable_fraction: number
  seasonal_relevance: number
  ai_score: number
  selected_by: string[]
  reveal: EvidenceRepairOutcome
}

export interface BenchmarkCase {
  case_id: string
  split: 'dev_2019' | 'open_applicability_2022_2025'
  region_id: string
  region_name: string
  year: number
  month: number
  period_label: string
  baseline_label: string
  practical_margin_tau: number
  unit: string
  observations: {
    aqua_baseline_rate: number
    aqua_baseline_d: number
    aqua_baseline_o: number
    viirs_target_rate: number
    viirs_target_d: number
    viirs_target_o: number
    viirs_usable_fraction: number
    aqua_target_rate: number | null
    aqua_target_d: number | null
    aqua_target_o: number | null
  }
  reference_aqua_to_aqua: {
    effect: number | null
    direction: number | null
    label: DirectionLabel
  }
  predictions: {
    raw_handover: MethodPrediction
    stage_a_point: MethodPrediction
    stage_a_audit: MethodPrediction
    residual_ai: MethodPrediction
    residual_ai_ablation: MethodPrediction
  }
  flags: {
    raw_wrong_direction: boolean
    stage_a_wrong_direction: boolean
    ai_wrong_direction: boolean
    ai_correct_direction: boolean
    simple_correction_beat_ai: boolean
  }
  reversal_analysis: ReversalAnalysis
  evidence_repair: {
    case_id: string
    outcomes_by_selector: Record<string, EvidenceRepairOutcome>
    interactive_candidates: InteractiveCandidate[]
  } | null
}

export interface MethodSummary {
  n_total_cases: number
  n_decisive_reference_cases: number
  n_answered_directional: number
  directional_coverage_percent: number
  correct_direction_count: number | null
  wrong_direction_count: number
  directional_accuracy: number | null
  abstention_count: number
  unavailable_reference_count: number
  mae: number | null
  bias: number | null
  overlap: number | null
  by_region: Record<string, Record<string, number | null>>
  by_year: Record<string, Record<string, number | null>>
}

export interface RegionResidualModel {
  region_id: string
  region_name: string
  a_h: number
  ridge_lambda: number
  top_learned_effects: Array<{ feature: string; standardized_weight: number; description: string }>
  seasonal_effective_factor_profile: Array<{ month: number; effective_factor: number; residual_shift: number }>
  train_diagnostics: Record<string, number | null>
  dev_diagnostics: Record<string, number | null>
  error_model: Record<string, number>
}

export interface SensorSwitchBenchmark {
  benchmark_format: string
  artifact_version: string
  generated_at_utc: string
  geographic_scope: {
    regions: Array<{ region_id: string; region_name: string; role: string; n_fp: number }>
    scope_note: string
  }
  split_governance: Record<string, string>
  unit: string
  practical_margin_tau: number
  predeclared_demo_rule: string
  featured_demo_case_id: string
  featured_failure_case_id: string
  featured_failure_reason: string
  stage_a_factors_by_region: Record<string, Record<string, number>>
  residual_ai_models: {
    by_region: Record<string, RegionResidualModel>
  }
  scores_dev_2019: {
    methods: Record<string, MethodSummary>
    coverage_matched: Record<string, { anchor_decisive_case_count: number; methods_on_anchor_subset: Record<string, Record<string, number | null>> }>
  }
  scores_open_applicability_2022_2025: {
    methods: Record<string, MethodSummary>
    coverage_matched: Record<string, { anchor_decisive_case_count: number; methods_on_anchor_subset: Record<string, Record<string, number | null>> }>
  }
  evidence_repair_experiment: {
    experiment_id: string
    budget_weeks_per_case: number
    pre_reveal_allowlist: string[]
    withheld_until_reveal: string[]
    summary_by_selector: Record<string, Record<string, number | null>>
    algebraic_novelty_audit: {
      n_cases_checked: number
      top1_agreement_with_ai: Record<string, number>
      mean_spearman_rank_corr_with_ai: Record<string, number>
      algebraic_non_equivalence_verified: boolean
    }
  }
  failure_case_ids: {
    ai_wrong_direction: string[]
    simple_correction_beat_ai: string[]
    raw_wrong_direction: string[]
  }
  cases: BenchmarkCase[]
  _manifest?: { sha256: string; bytes: number; replay_status: string; verified: boolean }
}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')

let cachedPromise: Promise<SensorSwitchBenchmark | null> | null = null

export function loadBenchmark(base: string): Promise<SensorSwitchBenchmark | null> {
  if (cachedPromise) return cachedPromise
  cachedPromise = (async () => {
    try {
      const mRes = await fetch(`${base}ieee_benchmark/manifest.json`)
      const manifest = mRes.ok ? await mRes.json() as { sha256: string; bytes: number; replay_status: string } : null
      const bRes = await fetch(`${base}ieee_benchmark/sensor_switch_benchmark.json`)
      if (!bRes.ok) return null
      const bytes = await bRes.arrayBuffer()
      let verified = false
      if (manifest?.sha256 && globalThis.crypto?.subtle) {
        const digest = hex(await crypto.subtle.digest('SHA-256', bytes))
        if (digest !== manifest.sha256.toLowerCase()) return null
        verified = true
      }
      const doc = JSON.parse(new TextDecoder().decode(bytes)) as SensorSwitchBenchmark
      doc._manifest = manifest ? { ...manifest, verified } : undefined
      return doc
    } catch {
      return null
    }
  })()
  return cachedPromise
}

export interface ClaimParseResult {
  status: 'matched' | 'sealed_refused' | 'out_of_scope' | 'needs_period'
  message: string
  matchedCase?: BenchmarkCase
  claimedDirection?: 'increase' | 'decrease' | 'no_change' | null
  verdictOnClaim?: 'supported' | 'contradicted' | 'insufficient_evidence'
}

const MONTH_PATTERNS: Array<[RegExp, number]> = [
  [/\bjan(?:uary)?\b/i, 1],
  [/\bfeb(?:ruary)?\b/i, 2],
  [/\bmar(?:ch)?\b/i, 3],
  [/\bapr(?:il)?\b/i, 4],
  [/\bmay\b/i, 5],
  [/\bjun(?:e)?\b/i, 6],
  [/\bjul(?:y)?\b/i, 7],
  [/\baug(?:ust)?\b/i, 8],
  [/\bsep(?:t(?:ember)?)?\b/i, 9],
  [/\boct(?:ober)?\b/i, 10],
  [/\bnov(?:ember)?\b/i, 11],
  [/\bdec(?:ember)?\b/i, 12],
]

/** Deterministic parser for seasonal briefing sentences (no LLM decides scientific admissibility). */
export function evaluateBriefingClaim(text: string, benchmark: SensorSwitchBenchmark): ClaimParseResult {
  const clean = text.trim()
  if (!clean) {
    return { status: 'needs_period', message: 'Enter a briefing sentence naming California or British Columbia, a month, and a year (2019 or 2022–2025).' }
  }

  // Detect region
  let regionId: string | null = null
  if (/\bcalifornia\b|\bca\b|3218/i.test(clean)) regionId = 'GAUL-3218'
  else if (/\bbritish\s+columbia\b|\bbc\b|826/i.test(clean)) regionId = 'GAUL-826'

  if (!regionId) {
    return {
      status: 'out_of_scope',
      message: 'Outside evaluated calibration scope. Only California (GAUL-3218) and British Columbia (GAUL-826) have cell-level evaluated comparisons; factors are never inherited by other regions.',
    }
  }

  // Detect year
  const years = Array.from(clean.matchAll(/\b(20\d{2})\b/g)).map((m) => Number(m[1]))
  if (years.some((y) => y === 2020 || y === 2021)) {
    return {
      status: 'sealed_refused',
      message: 'Sealed evaluation window (2020–2021). Observations inside 2020–2021 are withheld for the independent holdout runner and are never shown or scored in the public app.',
    }
  }
  const targetYear = years.find((y) => [2019, 2022, 2023, 2024, 2025].includes(y))
  if (!targetYear) {
    return {
      status: 'needs_period',
      message: 'No evaluated target year detected. Name a month and year in 2019 (development) or 2022–2025 (open applicability).',
    }
  }

  // Detect month
  let month: number | null = null
  for (const [re, m] of MONTH_PATTERNS) {
    if (re.test(clean)) { month = m; break }
  }
  if (!month) {
    const isoMatch = clean.match(/\b20\d{2}-(0[1-9]|1[0-2])\b/)
    if (isoMatch) month = Number(isoMatch[1])
  }
  if (!month) {
    return {
      status: 'needs_period',
      message: `Detected ${regionId === 'GAUL-3218' ? 'California' : 'British Columbia'} (${targetYear}), but no calendar month was named. Include a month such as July or October.`,
    }
  }

  const caseId = `${regionId}:${targetYear}-${String(month).padStart(2, '0')}`
  const found = benchmark.cases.find((c) => c.case_id === caseId)
  if (!found) {
    return { status: 'out_of_scope', message: `No complete paired observation record exists for ${caseId}.` }
  }

  // Detect claimed direction
  let claimed: 'increase' | 'decrease' | 'no_change' | null = null
  if (/\b(increas\w*|higher|rose|risen|up|surged|spiked|above|more\s+fire|grew)\b/i.test(clean)) claimed = 'increase'
  else if (/\b(decreas\w*|lower|fell|fallen|down|drop\w*|declin\w*|below|less\s+fire|reduced)\b/i.test(clean)) claimed = 'decrease'
  else if (/\b(unchanged|no\s+change|flat|similar|same)\b/i.test(clean)) claimed = 'no_change'

  const ai = found.predictions.residual_ai
  let verdictOnClaim: 'supported' | 'contradicted' | 'insufficient_evidence' = 'insufficient_evidence'
  let message = ''
  if (ai.is_abstention || ai.label === 'insufficient_evidence') {
    verdictOnClaim = 'insufficient_evidence'
    message = `Loaded ${found.region_name} — ${found.period_label} (${found.case_id}). Residual AI withholds a directional verdict (${ai.withhold_reason ?? 'within error allowance'}). Do not publish an unqualified trend claim.`
  } else if (claimed && claimed === ai.label) {
    verdictOnClaim = 'supported'
    message = `Loaded ${found.region_name} — ${found.period_label} (${found.case_id}). Your claimed ${claimed} aligns with Residual AI (${ai.label}). Inspect the satellite switch and reversal margin below.`
  } else if (claimed && claimed !== ai.label) {
    verdictOnClaim = 'contradicted'
    message = `Loaded ${found.region_name} — ${found.period_label} (${found.case_id}). Caution: your sentence claims "${claimed}", but Residual AI estimates "${ai.label}" (and Raw VIIRS says "${found.predictions.raw_handover.label}").`
  } else {
    verdictOnClaim = ai.label === 'increase' || ai.label === 'decrease' ? 'supported' : 'insufficient_evidence'
    message = `Loaded ${found.region_name} — ${found.period_label} (${found.case_id}). Residual AI status: ${ai.label.replace(/_/g, ' ')}.`
  }

  return { status: 'matched', message, matchedCase: found, claimedDirection: claimed, verdictOnClaim }
}
