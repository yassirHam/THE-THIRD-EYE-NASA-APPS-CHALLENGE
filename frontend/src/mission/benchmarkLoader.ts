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

export interface ConfusionBreakdown {
  n_total: number
  n_usable_ref_and_pred: number
  correct_directional: number
  correct_within_margin: number
  opposite_direction_reversals: number
  missed_changes: number
  unsupported_directional_claims: number
  abstentions_on_decisive_ref: number
  abstentions_on_within_margin_ref: number
  unavailable_cases: number
}

export interface MatchedDateDiagnostic {
  case_id: string
  aqua_baseline_rate: number
  days_in_month: number
  aqua_days_present: number
  viirs_days_present: number
  shared_dates_count: number
  missing_viirs_dates: string[]
  missing_aqua_dates: string[]
  total_raw_gap_viirs_minus_aqua: number | null
  view_1_available_days: {
    aqua_rate: number | null
    aqua_effect_vs_baseline: number | null
    aqua_direction: DirectionLabel
    viirs_rate: number | null
    viirs_effect_vs_baseline: number | null
    viirs_direction: DirectionLabel
    stage_a_scaled_viirs_rate: number | null
  }
  view_2_matched_dates_fixed_aqua: {
    aqua_matched_rate: number | null
    aqua_matched_effect_vs_baseline: number | null
    aqua_matched_direction: DirectionLabel
    date_selection_shift: number | null
    share_of_total_gap_percent: number | null
  }
  view_3_same_date_sensor_and_common_pixel: {
    viirs_matched_rate: number | null
    sensor_shift_on_shared_dates: number | null
    share_of_total_gap_percent: number | null
    common_pixel_aqua_rate: number | null
    common_pixel_viirs_rate: number | null
    common_pixel_ratio_aqua_over_viirs: number | null
    common_pixel_o_total: number
    common_pixel_note: string
  }
}

export interface StressPatternResult {
  label: string
  n_dropped_days: number
  n_complete_months_tested: number
  aqua_same_sensor_direction_changed_by_dates_alone: number
  raw_handover_direction_changed: number
  stage_a_direction_changed: number
  ai_unguarded_direction_changed: number
  raw_opposite_reversals_under_mask: number
  stage_a_opposite_reversals_under_mask: number
  stage_a_total_mismatches_under_mask: number
  stage_a_mae_complete: number
  stage_a_mae_under_mask: number
  third_eye_coverage_gate_withheld: number
  third_eye_false_verdicts_issued: number
}

export interface BenchmarkCase {
  case_id: string
  split: 'dev_2019' | 'open_applicability_2022_2025'
  paired_comparison_eligible: boolean
  coverage_check: {
    days_in_period: number
    viirs_days_with_file: number
    aqua_days_with_file: number
    viirs_processed_coverage: number | null
    aqua_processed_coverage: number | null
    ineligible_reasons: string[]
  }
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
    seasonal_ratio?: MethodPrediction & { factor_month?: number }
    stage_a_audit: MethodPrediction
    residual_ai: MethodPrediction & { unfiltered_model_label?: DirectionLabel }
    residual_ai_ablation: MethodPrediction
  }
  flags: {
    raw_wrong_direction: boolean
    raw_opposite_reversal?: boolean
    raw_missed_change?: boolean
    raw_unsupported_claim?: boolean
    stage_a_wrong_direction: boolean
    ai_wrong_direction: boolean
    ai_unsupported_claim?: boolean
    ai_correct_direction: boolean
    simple_correction_beat_ai: boolean
  }
  reversal_analysis: ReversalAnalysis
  matched_date_diagnostic?: MatchedDateDiagnostic | null
  evidence_repair: {
    case_id: string
    outcomes_by_selector: Record<string, EvidenceRepairOutcome>
    interactive_candidates: InteractiveCandidate[]
  } | null
}

export interface MethodSummary {
  status?: string
  reason?: string
  n_total_cases: number
  n_decisive_reference_cases: number
  n_within_margin_reference_cases?: number
  n_answered_directional: number
  directional_coverage_percent: number
  correct_direction_count: number | null
  wrong_direction_count: number
  opposite_direction_reversals?: number
  missed_changes?: number
  unsupported_directional_claims?: number
  confusion_breakdown?: ConfusionBreakdown
  directional_accuracy: number | null
  abstention_count: number
  unavailable_reference_count: number
  mae: number | null
  bias: number | null
  all_predictions_rate_error?: { n: number; mae: number | null; bias: number | null }
  overlap: number | null
  by_region: Record<string, Record<string, number | null>>
  by_year: Record<string, Record<string, number | null>>
}

export interface ScorePartition {
  n_cases?: number
  methods: Record<string, MethodSummary>
  all_predictions_mae_table?: Record<string, { n: number; mae: number | null; bias: number | null }>
  coverage_matched: Record<string, { anchor_decisive_case_count: number; methods_on_anchor_subset: Record<string, Record<string, number | null>> }>
}

export interface PilotCaseEntry {
  case_id: string
  slot_type: string
  region_name: string
  period_label: string
  baseline_label: string
  paired_comparison_eligible: boolean
  days_in_period?: number
  viirs_days_with_file?: number
  aqua_days_with_file?: number
  ground_truth_should_withhold_coverage?: boolean
  ground_truth_aqua_label: DirectionLabel
  ground_truth_aqua_effect: number | null
  expected_publication_action?: string
  raw_handover_label: DirectionLabel
  stage_a_calibrated_label?: DirectionLabel
  residual_ai_label: DirectionLabel
}

export interface RegionResidualModel {
  region_id: string
  region_name: string
  dev_2019_provenance?: string
  a_h: number
  loyo_fold_a_h?: Record<string, number>
  ridge_lambda: number
  top_learned_effects: Array<{ feature: string; standardized_weight: number; description: string }>
  seasonal_effective_factor_profile: Array<{ month: number; effective_factor: number; residual_shift: number }>
  train_diagnostics: Record<string, number | null>
  dev_diagnostics: Record<string, number | null>
  error_model: Record<string, number | string | boolean | Record<string, number>>
}

export interface SensorSwitchBenchmark {
  benchmark_format: string
  artifact_version: string
  generated_at_utc: string
  geographic_scope: {
    regions: Array<{ region_id: string; region_name: string; role: string; n_fp: number }>
    scope_note: string
  }
  eligibility_rule?: string
  split_governance: Record<string, string>
  unit: string
  practical_margin_tau: number
  predeclared_demo_rule: string
  featured_demo_case_id: string
  featured_incomplete_case_id?: string
  featured_failure_case_id: string
  featured_failure_reason: string
  stage_a_factors_by_region: Record<string, Record<string, number>>
  regional_competitor_comparison?: {
    n_eligible_months: number
    n_ca: number
    n_bc: number
    by_method: Record<string, { 'GAUL-3218': number; 'GAUL-826': number; pooled_72: number }>
    honest_finding: string
  }
  matched_date_experiment?: {
    featured_case_id: string
    featured_diagnostic: MatchedDateDiagnostic
    partial_months_count_2022_2025: number
    stress_test: {
      experiment_id: string
      frozen_patterns: string[]
      n_eligible_months_base: number
      by_pattern: Record<string, StressPatternResult>
    }
  }
  residual_ai_models: {
    by_region: Record<string, RegionResidualModel>
  }
  scores_dev_2019_eligible?: ScorePartition
  scores_dev_2019: ScorePartition
  scores_eligible_paired_2022_2025?: ScorePartition
  scores_open_applicability_2022_2025: ScorePartition
  evidence_repair_experiment_eligible?: {
    experiment_id: string
    experiment_status?: string
    calibration_note?: string
    automatic_sigma_shrinkage?: boolean
    strongest_mae_selector?: string | null
    strongest_mae_value?: number | null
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
  evidence_repair_experiment: {
    experiment_id: string
    experiment_status?: string
    calibration_note?: string
    automatic_sigma_shrinkage?: boolean
    strongest_mae_selector?: string | null
    strongest_mae_value?: number | null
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
  pilot_study?: {
    protocol_version: string
    shuffle_seed?: number
    order_randomization?: string
    comparator_description?: string
    eligibility_rule: string
    counterbalancing: { group_a: string; group_b: string }
    set_1: PilotCaseEntry[]
    set_2: PilotCaseEntry[]
  }
  failure_case_ids: {
    ai_wrong_direction: string[]
    ai_unsupported_claim_eligible?: string[]
    simple_correction_beat_ai: string[]
    raw_opposite_reversal?: string[]
    raw_missed_change?: string[]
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
  status: 'matched' | 'sealed_refused' | 'out_of_scope' | 'needs_period' | 'unreadable'
  message: string
  matchedCase?: BenchmarkCase
  claimedDirection?: 'increase' | 'decrease' | 'no_change' | null
  verdictOnClaim?: 'supported' | 'contradicted' | 'insufficient_evidence'
}

/** Example shown whenever a sentence cannot be read. */
export const CLAIM_TEMPLATE = "Try: '[California | British Columbia] fire activity [rose | fell | stayed flat] in [Month YYYY]'."

// English and French month names and abbreviations (French accents are stripped before matching).
const MONTH_PATTERNS: Array<[RegExp, number]> = [
  [/\b(jan(?:uary)?|janv(?:ier)?)\b/i, 1],
  [/\b(feb(?:ruary)?|fevr?(?:ier)?)\b/i, 2],
  [/\b(mar(?:ch)?|mars)\b/i, 3],
  [/\b(apr(?:il)?|avr(?:il)?)\b/i, 4],
  [/\b(may|mai)\b/i, 5],
  [/\b(jun(?:e)?|juin)\b/i, 6],
  [/\b(jul(?:y)?|juil(?:let)?)\b/i, 7],
  [/\b(aug(?:ust)?|aout)\b/i, 8],
  [/\b(sep(?:t(?:ember)?)?|septembre)\b/i, 9],
  [/\b(oct(?:ober|obre)?)\b/i, 10],
  [/\b(nov(?:ember|embre)?)\b/i, 11],
  [/\b(dec(?:ember|embre)?)\b/i, 12],
]

const INCREASE_RE = /\b(increas\w*|higher|rose|risen|rise[sn]?|up|went\s+up|surged?|spiked?|jump\w*|doubl\w*|tripl\w*|grew|grow\w*|climb\w*|more\s+fires?|augment\w*|hausse|monte\w*|plus\s+de\s+feux)\b/i
const DECREASE_RE = /\b(decreas\w*|lower|fell|fallen|falls?|down|went\s+down|drop\w*|declin\w*|shrank|halv\w*|less\s+fires?|fewer\s+fires?|reduc\w*|baiss\w*|diminu\w*|recul\w*|moins\s+de\s+feux)\b/i
const FLAT_RE = /\b(unchanged|no\s+change|flat|stable|steady|similar|same|stayed\s+flat|inchang\w*)\b/i

/** Other places people commonly ask about. Verdicts are only issued for the two evaluated regions. */
const OTHER_PLACES: Array<[RegExp, string]> = [
  [/\b(morocco|maroc|casablanca|tetouan|rabat|marrakech|tangier|tanger|fes|agadir)\b/i,
    'Morocco is not an evaluated trend region. The Research Lab shows 21 Moroccan city boxes (7 calibrated locally, 14 raw-only), but trend verdicts are issued only for California and British Columbia. Open the city in the Lab instead.'],
  [/\b(australia|australie|top\s*end|darwin|queensland|new\s+south\s+wales|nsw)\b/i,
    'Northern Australia was a preregistered transfer pilot: only 22 of 48 months were eligible, below the minimum of 24, so no verdicts are issued there.'],
  [/\b(oregon|washington|arizona|colorado|texas|florida|hawaii|maui|nevada|alberta|canada|usa|united\s+states)\b/i,
    'That place is outside the two evaluated regions. Calibration factors are never copied to other places, so verdicts are issued only for California and British Columbia. US cities can be explored in the Research Lab.'],
]

/** Deterministic parser for seasonal briefing sentences (no LLM decides scientific admissibility). Always returns a message. */
export function evaluateBriefingClaim(text: string, benchmark: SensorSwitchBenchmark): ClaimParseResult {
  const clean = text.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  if (!clean) {
    return { status: 'unreadable', message: `Type a sentence to check. ${CLAIM_TEMPLATE}` }
  }

  // Detect region
  let regionId: string | null = null
  if (/\bcalifornia\b|\bcalifornie\b|\bca\b|3218/i.test(clean)) regionId = 'GAUL-3218'
  else if (/\bbritish\s+columbia\b|\bcolombie[-\s]britannique\b|\bb\.?c\.?\b|826/i.test(clean)) regionId = 'GAUL-826'

  // Detect year and month (accepts "September 2022", "Sept 2022", "2022-09", "09/2022", "9/2022")
  const years = Array.from(clean.matchAll(/\b(20\d{2})\b/g)).map((m) => Number(m[1]))
  let month: number | null = null
  for (const [re, m] of MONTH_PATTERNS) {
    if (re.test(clean)) { month = m; break }
  }
  if (!month) {
    const iso = clean.match(/\b20\d{2}[-/.](0?[1-9]|1[0-2])\b/)
    const slash = clean.match(/\b(0?[1-9]|1[0-2])[-/.]20\d{2}\b/)
    if (iso) month = Number(iso[1])
    else if (slash) month = Number(slash[1])
  }
  const hasDirection = INCREASE_RE.test(clean) || DECREASE_RE.test(clean) || FLAT_RE.test(clean)

  if (!regionId) {
    for (const [re, msg] of OTHER_PLACES) {
      if (re.test(clean)) return { status: 'out_of_scope', message: msg }
    }
    if (!years.length && !month && !hasDirection) {
      return { status: 'unreadable', message: `I couldn't read that claim. ${CLAIM_TEMPLATE}` }
    }
    return {
      status: 'out_of_scope',
      message: `I couldn't find an evaluated region in that sentence. Verdicts are issued only for California and British Columbia. ${CLAIM_TEMPLATE}`,
    }
  }
  const regionName = regionId === 'GAUL-3218' ? 'California' : 'British Columbia'

  if (years.some((y) => y === 2020 || y === 2021)) {
    return {
      status: 'sealed_refused',
      message: '2020–2021 is the sealed holdout. Its monthly verdicts are not shown, so they cannot leak into model choices. Pick a month in 2022–2025 (open) or 2019 (development).',
    }
  }
  const targetYear = years.find((y) => [2019, 2022, 2023, 2024, 2025].includes(y))
  if (!targetYear) {
    return {
      status: 'needs_period',
      message: years.length
        ? `${years[0]} is outside the evaluated period. Evaluated months are 2022–2025 (open) and 2019 (development); 2020–2021 is sealed.`
        : `Found ${regionName}, but no year. Add a month and year in 2022–2025, for example "${regionName} fire activity rose in September 2022".`,
    }
  }
  if (!month) {
    return {
      status: 'needs_period',
      message: `Found ${regionName} (${targetYear}), but no month. Verdicts are monthly: add a month such as July or 07/${targetYear}.`,
    }
  }

  const caseId = `${regionId}:${targetYear}-${String(month).padStart(2, '0')}`
  const found = benchmark.cases.find((c) => c.case_id === caseId)
  if (!found) {
    return { status: 'out_of_scope', message: `No paired satellite record exists for ${regionName}, ${targetYear}-${String(month).padStart(2, '0')}.` }
  }

  // Detect claimed direction
  let claimed: 'increase' | 'decrease' | 'no_change' | null = null
  if (INCREASE_RE.test(clean)) claimed = 'increase'
  else if (DECREASE_RE.test(clean)) claimed = 'decrease'
  else if (FLAT_RE.test(clean)) claimed = 'no_change'

  const ai = found.predictions.residual_ai
  const where = `${found.region_name}, ${found.period_label}`
  const claimWord = claimed === 'increase' ? 'a rise' : claimed === 'decrease' ? 'a drop' : 'no change'
  let verdictOnClaim: 'supported' | 'contradicted' | 'insufficient_evidence' = 'insufficient_evidence'
  let message = ''
  if (!found.paired_comparison_eligible) {
    verdictOnClaim = 'insufficient_evidence'
    message = `${where}: not enough evidence. VIIRS has files for only ${found.coverage_check.viirs_days_with_file} of ${found.coverage_check.days_in_period} days, so no trend is published for this month.`
  } else if (ai.is_abstention || ai.label === 'insufficient_evidence') {
    verdictOnClaim = 'insufficient_evidence'
    message = `${where}: not enough evidence. The adjusted change stays inside the uncertainty gate, so The Third Eye stays silent. Do not publish ${claimed ? claimWord : 'a trend'} for this month.`
  } else if (claimed === 'no_change') {
    verdictOnClaim = 'contradicted'
    message = `${where}: your sentence says no change, but the evidence supports ${ai.label === 'increase' ? 'a rise' : 'a drop'} that survives the satellite switch.`
  } else if (claimed && claimed === ai.label) {
    verdictOnClaim = 'supported'
    message = `${where}: supported. ${claimed === 'increase' ? 'The rise' : 'The drop'} survives the satellite switch and clears the uncertainty gate.${/doubl|tripl|halv/i.test(clean) ? ' The direction is supported; the size ("doubled", "halved") is not checked.' : ''}`
  } else if (claimed && claimed !== ai.label) {
    verdictOnClaim = 'contradicted'
    message = `${where}: contradicted. Your sentence claims ${claimWord}, but the evidence supports ${ai.label === 'increase' ? 'a rise' : 'a drop'} (raw VIIRS alone says ${found.predictions.raw_handover.label.replace(/_/g, ' ')}).`
  } else {
    verdictOnClaim = 'supported'
    message = `${where}: your sentence names no direction. The evidence supports ${ai.label === 'increase' ? 'a rise' : 'a drop'} that survives the satellite switch.`
  }

  return { status: 'matched', message, matchedCase: found, claimedDirection: claimed, verdictOnClaim }
}

export interface RiskCoveragePoint {
  threshold: number
  claims_issued: number
  coverage_of_all: number
  correct_directional: number
  opposite_reversals: number
  unsupported_on_margin: number
  incorrect_or_unsupported: number
  withheld_decisive: number
  withheld_margin: number
  selective_risk: number
  selective_accuracy: number | null
  mae_on_issued: number | null
  mae_all: number | null
}

export interface RiskCoverageArtifact {
  schema_version: string
  split: string
  n_cases: number
  n_decisive_reference: number
  n_within_margin_reference: number
  sealed_2020_2021_touched: boolean
  method_labels: Record<string, string>
  zero_error_max_claims: Record<string, number>
  aurc_10_to_48_claims: Record<string, number | null>
  frontiers: Record<string, RiskCoveragePoint[]>
  honest_finding: string
  frozen_sealed_2020_2021_citation?: {
    n_eligible_months: number
    n_decisive_months: number
    residual_ai: { correct_directional: number; unsupported_claims: number; opposite_reversals: number; all_46_mae: number }
    ablation_no_residual: { correct_directional: number; unsupported_claims: number; opposite_reversals: number; all_46_mae: number }
    stage_a_audit: { correct_directional: number; unsupported_claims: number; all_46_mae: number }
    mae_improvement_vs_ablation_pct: number
  }
}

export interface EqualBudgetSelectorStats {
  n_trials: number
  correct_decisive_before: number
  correct_decisive_after: number
  unsupported_or_wrong_before: number
  unsupported_or_wrong_after: number
  unsupported_claims_prevented: number
  new_errors_introduced: number
  supported_trends_recovered: number
  correct_claims_lost: number
  no_difference: number
  net_correct_delta: number
  net_decision_gain: number
  mae_before: number
  mae_after: number
  mae_reduction_pct: number
}

export interface EqualBudgetReplayBlock {
  block_index: number
  days: number[]
  label: string
  spread_score: number
  ai_score: number
  neighbor_activity_score: number
  selected_by: string[]
  revealed_viirs_d: number
  revealed_viirs_o: number
  revealed_viirs_rate: number
  after_reveal: {
    combined_days_count: number
    combined_viirs_rate: number
    ai_pred_rate: number
    ai_effect_vs_baseline: number
    ai_gate_threshold: number
    ai_sigma: number
    ai_verdict: string
    abs_error_vs_aqua: number
    outcome_vs_before: string
  }
}

export interface EqualBudgetReplayExample {
  replay_id: string
  kind: 'recovered_by_winner' | 'competitor_lost_correct_claim'
  case_id: string
  region_id: string
  region_name: string
  period_label: string
  year: number
  month: number
  days_in_month: number
  mask_id: string
  mask_label: string
  practical_margin_tau: number
  aqua_baseline_rate: number
  aqua_full_target_rate: number
  aqua_reference_direction: string
  before_masked: {
    visible_days_count: number
    hidden_days: number[]
    viirs_d: number
    viirs_o: number
    viirs_rate: number
    ai_pred_rate: number
    ai_effect_vs_baseline: number
    ai_gate_threshold: number
    ai_sigma: number
    ai_verdict: string
    abs_error_vs_aqua: number
  }
  winner_block_index: number
  candidate_blocks: EqualBudgetReplayBlock[]
}

export interface EqualBudgetRepairArtifact {
  schema_version: string
  budget: string
  evaluation_scope_note?: string
  scoring_definition?: string
  recovery_decomposition_note?: string
  sealed_2020_2021_touched: boolean
  recommended_shipped_selector: string
  honest_verdict: string
  pooled_2022_2025: { n_months: number; n_trials: number; selectors: Record<string, EqualBudgetSelectorStats> }
  early_split_2022_2023?: { n_months: number; n_trials: number; selectors: Record<string, EqualBudgetSelectorStats> }
  late_split_2024_2025: { n_months: number; n_trials: number; selectors: Record<string, EqualBudgetSelectorStats> }
  replay_examples_2024_2025?: EqualBudgetReplayExample[]
}

export async function loadRiskCoverage(base = '/artifacts/'): Promise<RiskCoverageArtifact | null> {
  try {
    const res = await fetch(`${base}ieee_benchmark/risk_coverage_results.json`)
    if (!res.ok) return null
    return (await res.json()) as RiskCoverageArtifact
  } catch {
    return null
  }
}

export async function loadEqualBudgetRepair(base = '/artifacts/'): Promise<EqualBudgetRepairArtifact | null> {
  try {
    const res = await fetch(`${base}ieee_benchmark/equal_budget_repair_results.json`)
    if (!res.ok) return null
    return (await res.json()) as EqualBudgetRepairArtifact
  } catch {
    return null
  }
}
