// Generates src/content/facts.ts from the published artifacts, so every page shows the same numbers.
// Run: node scripts/generate-facts.mjs          (writes the file)
//      node scripts/generate-facts.mjs --check  (exits 1 if the committed file is out of date)
// Inputs are the same public artifacts the site already serves. No sealed raw outcomes are read:
// the sealed 2020–2021 figures come from the frozen citation inside risk_coverage_results.json.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const art = join(root, 'public', 'artifacts')
const read = (p) => readFileSync(join(art, p))
const json = (p) => JSON.parse(read(p).toString('utf8'))
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')

const benchBuf = read('ieee_benchmark/sensor_switch_benchmark.json')
const bench = JSON.parse(benchBuf.toString('utf8'))
const manifest = json('ieee_benchmark/manifest.json')
const rc = json('ieee_benchmark/risk_coverage_results.json')
const eq = json('ieee_benchmark/equal_budget_repair_results.json')
const cities = json('global_cities/global_cities_summary.json')
const topEnd = json('ieee_benchmark/regional_transfer_top_end.json')
const protocolPath = join(root, '..', 'benchmark', 'regional_transfer_protocol.json')
const sealedManifestPath = join(root, '..', 'eval', 'sealed_2020_2021', 'sealed_manifest.json')
const target = join(root, 'src', 'content', 'facts.ts')
if (process.argv.includes('--check') && (!existsSync(protocolPath) || !existsSync(sealedManifestPath))) {
  if (!existsSync(target)) {
    console.error('src/content/facts.ts is missing in standalone build')
    process.exit(1)
  }
  console.log('facts.ts present (standalone frontend build; parent repo manifests absent)')
  process.exit(0)
}
const protocol = JSON.parse(readFileSync(protocolPath, 'utf8'))
// Manifest only (case-list hashes and counts); no sealed outcomes are read from it.
const sealedManifest = JSON.parse(readFileSync(sealedManifestPath, 'utf8'))

const benchSha = sha256(benchBuf)
const manifestSha = JSON.stringify(manifest).match(/[0-9a-f]{64}/g) ?? []
if (!manifestSha.includes(benchSha)) {
  console.error(`sensor_switch_benchmark.json sha256 ${benchSha} is not listed in ieee_benchmark/manifest.json`)
  process.exit(1)
}

const p = bench.scores_eligible_paired_2022_2025
const m = p.methods
const ai = m.baseline_e_residual_ai
const raw = m.baseline_a_raw_handover
const ah = m.baseline_b_point_a_h
const seas = m.baseline_seasonal_ratio
const ahGated = m.baseline_e_residual_ablation
const cm = p.coverage_matched.baseline_e_residual_ai.methods_on_anchor_subset
const rcm = bench.regional_competitor_comparison.by_method
const sealed = rc.frozen_sealed_2020_2021_citation
const countBy = (arr, f) => arr.reduce((acc, x) => ((acc[f(x)] = (acc[f(x)] ?? 0) + 1), acc), {})
const cityCounts = countBy(cities.cities, (c) => `${c.country}|${c.status}`)
const caseCounts = countBy(bench.cases, (c) => c.region_id)
const jul24 = bench.matched_date_experiment?.featured_diagnostic
const jul24Case = bench.cases.find((c) => c.case_id === 'GAUL-3218:2024-07')
const pooled = eq.pooled_2022_2025.selectors

const FACTS = {
  guideName: 'Professor Orez',
  repoUrl: 'https://github.com/yassirHam/THE-THIRD-EYE-NASA-APPS-CHALLENGE',
  siteUrl: 'https://the-third-eye-redemption.vercel.app',
  benchmark: {
    file: 'artifacts/ieee_benchmark/sensor_switch_benchmark.json',
    sha256: benchSha,
    generatedAt: bench.generated_at_utc ?? manifest.generated_at_utc ?? null,
  },
  unit: 'fire cell-days per 1,000 clear land cell-days',
  practicalMargin: bench.cases[0].practical_margin_tau,
  cases: { total: bench.cases.length, california: caseCounts['GAUL-3218'] ?? 0, britishColumbia: caseCounts['GAUL-826'] ?? 0 },
  open: {
    period: '2022–2025',
    eligible: p.n_cases,
    realTrends: ai.n_decisive_reference_cases,
    withinMargin: ai.n_within_margin_reference_cases,
    issued: ai.n_answered_directional,
    correct: ai.correct_direction_count,
    wrong: ai.wrong_direction_count,
    reversals: ai.opposite_direction_reversals,
    unsupported: ai.unsupported_directional_claims,
    withheld: ai.abstention_count,
    withheldRealTrends: ai.confusion_breakdown.abstentions_on_decisive_ref,
  },
  methods: {
    raw: { correct: raw.correct_direction_count, of: raw.n_decisive_reference_cases, missed: raw.missed_changes, reversals: raw.opposite_direction_reversals, unsupported: raw.unsupported_directional_claims, withheld: raw.abstention_count, mae: raw.all_predictions_rate_error.mae },
    aH: { correct: ah.correct_direction_count, of: ah.n_decisive_reference_cases, missed: ah.missed_changes, reversals: ah.opposite_direction_reversals, unsupported: ah.unsupported_directional_claims, withheld: ah.abstention_count, mae: ah.all_predictions_rate_error.mae },
    seasonal: { correct: seas.correct_direction_count, of: seas.n_decisive_reference_cases, missed: seas.missed_changes, reversals: seas.opposite_direction_reversals, unsupported: seas.unsupported_directional_claims, withheld: seas.abstention_count, mae: seas.all_predictions_rate_error.mae },
    aHGated: { correct: ahGated.correct_direction_count, of: ahGated.n_decisive_reference_cases, missed: ahGated.missed_changes, reversals: ahGated.opposite_direction_reversals, unsupported: ahGated.unsupported_directional_claims, withheld: ahGated.abstention_count, mae: ahGated.all_predictions_rate_error.mae },
    residualAI: { correct: ai.correct_direction_count, of: ai.n_decisive_reference_cases, missed: ai.missed_changes, reversals: ai.opposite_direction_reversals, unsupported: ai.unsupported_directional_claims, withheld: ai.abstention_count, mae: ai.all_predictions_rate_error.mae },
  },
  maeByRegion: {
    raw: rcm.raw_handover, aH: rcm.stage_a_point, seasonal: rcm.seasonal_ratio, residualAI: rcm.residual_ai,
  },
  coverageMatchedOnAiIssued: { n: p.coverage_matched.baseline_e_residual_ai.anchor_decisive_case_count, residualAI: cm.baseline_e_residual_ai.mae, aH: cm.baseline_b_point_a_h.mae, seasonal: cm.baseline_seasonal_ratio.mae, raw: cm.baseline_a_raw_handover.mae },
  zeroErrorMaxClaims: { residualAI: rc.zero_error_max_claims.residual_ai, aHGated: rc.zero_error_max_claims.ablation_a_h_gated, seasonal: rc.zero_error_max_claims.seasonal_competitor_gated, raw: rc.zero_error_max_claims.raw_handover_gated },
  aurc: { residualAI: rc.aurc_10_to_48_claims.residual_ai, aHGated: rc.aurc_10_to_48_claims.ablation_a_h_gated, seasonal: rc.aurc_10_to_48_claims.seasonal_competitor_gated, raw: rc.aurc_10_to_48_claims.raw_handover_gated },
  sealed: {
    period: '2020–2021',
    // The one-shot sealed run was recorded in eval/sealed_2020_2021/sealed_manifest.json (commit 6e08205,
    // 2026-12-04). sensor_switch_benchmark.json was generated on 2026-12-02, before that run, so its
    // split_governance.sealed_holdout_status still reads "pending"; it is kept here only for traceability.
    status: 'completed',
    recordedOn: '2026-12-04',
    recordCommit: '6e08205',
    casesSha256: sealedManifest.cases_sha256,
    benchmarkStatusField: bench.split_governance.sealed_holdout_status,
    months: sealed.n_eligible_months,
    realTrends: sealed.n_decisive_months,
    residualAI: { correct: sealed.residual_ai.correct_directional, unsupported: sealed.residual_ai.unsupported_claims, reversals: sealed.residual_ai.opposite_reversals, mae: sealed.residual_ai.all_46_mae },
    aHGated: { correct: sealed.ablation_no_residual.correct_directional, unsupported: sealed.ablation_no_residual.unsupported_claims, reversals: sealed.ablation_no_residual.opposite_reversals, mae: sealed.ablation_no_residual.all_46_mae },
    stageAAudit: { correct: sealed.stage_a_audit.correct_directional, unsupported: sealed.stage_a_audit.unsupported_claims, mae: sealed.stage_a_audit.all_46_mae },
    maeImprovementVsAHPct: sealed.mae_improvement_vs_ablation_pct,
  },
  cities: {
    total: cities.progress.n_cities_completed,
    calibrated: cities.progress.n_cities_calibrated,
    rawOnly: cities.progress.n_cities_raw_only,
    us: { total: (cityCounts['USA|calibrated_local'] ?? 0) + (cityCounts['USA|raw_only'] ?? 0), calibrated: cityCounts['USA|calibrated_local'] ?? 0, rawOnly: cityCounts['USA|raw_only'] ?? 0 },
    morocco: { total: (cityCounts['Morocco|calibrated_local'] ?? 0) + (cityCounts['Morocco|raw_only'] ?? 0), calibrated: cityCounts['Morocco|calibrated_local'] ?? 0, rawOnly: cityCounts['Morocco|raw_only'] ?? 0 },
    lowestMaeWinners: {
      raw: cities.method_comparison_summary.lowest_mae_winner_counts.raw_handover,
      aH: cities.method_comparison_summary.lowest_mae_winner_counts.stage_a_point,
      seasonal: cities.method_comparison_summary.lowest_mae_winner_counts.seasonal_ratio,
      residualAI: cities.method_comparison_summary.lowest_mae_winner_counts.residual_ai,
    },
    residualAIBeatsRaw: cities.method_comparison_summary.residual_ai_beats_raw_count,
  },
  australia: { eligible: topEnd.eligible_evaluation_months, total: topEnd.evaluation_years.length * 12, required: protocol.min_eligible_evaluation_months, status: topEnd.status },
  julyCalifornia2024: {
    viirsDays: jul24Case.coverage_check.viirs_days_with_file,
    days: jul24Case.coverage_check.days_in_period,
    missingDays: jul24Case.coverage_check.days_in_period - jul24Case.coverage_check.viirs_days_with_file,
    gapShareFromMissingDatesPct: jul24.view_2_matched_dates_fixed_aqua.share_of_total_gap_percent,
    rawLabel: jul24Case.predictions.raw_handover.label,
    aquaLabel: jul24Case.reference_aqua_to_aqua.label,
  },
  // Cases that have the 3-day missing-days replay, so the guided flow knows its step count before loading it.
  replayCaseIds: [...new Set(eq.replay_examples_2024_2025.map((r) => r.case_id))].sort(),
  repairSelectors: {
    trials: eq.pooled_2022_2025.n_trials,
    best: eq.pooled_2022_2025.best_by_net_decision_gain,
    uncertaintySpreadNetGain: pooled.uncertainty_aware_spread.net_decision_gain,
    aiSelectorNetGain: pooled.ai_evidence_selector.net_decision_gain,
    randomNetGain: pooled.random_block.net_decision_gain,
  },
}

const out = `// AUTO-GENERATED by scripts/generate-facts.mjs from public/artifacts. Do not edit by hand.
// Regenerate with: node scripts/generate-facts.mjs
export const FACTS = ${JSON.stringify(FACTS, null, 2)} as const

export type Facts = typeof FACTS
`
if (process.argv.includes('--check')) {
  const current = existsSync(target) ? readFileSync(target, 'utf8') : ''
  if (current.replace(/\r\n/g, '\n') !== out) {
    console.error('src/content/facts.ts is out of date. Run: node scripts/generate-facts.mjs')
    process.exit(1)
  }
  console.log('facts.ts is up to date')
} else {
  writeFileSync(target, out)
  console.log(`wrote ${target}`)
}
