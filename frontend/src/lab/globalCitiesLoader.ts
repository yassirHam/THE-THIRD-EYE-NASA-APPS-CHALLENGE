/** Typed SHA-256 verified loader for the Colab-extracted Global Cities NASA LP DAAC layer. */

export interface GlobalCityMonth {
  ym: string
  elig: boolean
  a_days: number
  v_days: number
  days: number
  a_miss_tile_days?: number
  v_miss_tile_days?: number
  r_aqua: number | null
  r_viirs: number | null
  r_stage_a: number | null
  r_ai: number | null
}

export interface GlobalCityCalibration {
  training_years: number[]
  n_training_months: number
  stage_a_variants: Record<string, number>
  stage_a_envelope: [number, number]
  ridge_lambda: number
  loyo_fold_a_h: Record<string, number>
  fold_a_h_recomputed: boolean
  oof_mae_2016_2018: number
  oof_base_sigma: number
  oof_rate_slope: number
}

export type CityMethodKey = 'raw_handover' | 'stage_a_point' | 'seasonal_ratio' | 'residual_ai'

export interface GlobalCityEval {
  n_months_total: number
  n_paired_eligible: number
  n_partial_withheld: number
  n_missing_tile_days_aqua?: number
  n_missing_tile_days_viirs?: number
  aqua_fire_cell_days: number
  viirs_fire_cell_days: number
  aqua_mean_rate_eligible: number | null
  viirs_mean_rate_eligible: number | null
  raw_mae: number | null
  stage_a_mae: number | null
  seasonal_mae: number | null
  residual_ai_mae: number | null
  best_mae_method?: CityMethodKey | null
  ai_beats_stage_a?: boolean | null
  stage_a_beats_raw?: boolean | null
  ai_beats_raw?: boolean | null
}

export interface GlobalCityRecord {
  city_id: string
  name: string
  country: string
  bbox: [number, number, number, number]
  lat: number
  lon: number
  n_fp: number
  tiles: string[]
  n_tiles_expected?: number
  checkpoint_schema_version?: number
  january_rebuild_required?: boolean
  status: 'calibrated_local' | 'raw_only'
  raw_only_reason: string | null
  sealed_window_excluded: number[]
  calibration: GlobalCityCalibration | null
  eval_2022_2025: GlobalCityEval
  monthly_2022_2025: GlobalCityMonth[]
}

export interface PendingCityRecord {
  city_id: string
  name: string
  country: string
  bbox: [number, number, number, number]
  lat: number
  lon: number
  n_fp: number
  tiles: string[]
  missing_tiles: string[]
  status: 'pending_colab'
}

export interface GlobalCitiesArtifact {
  schema_version: string
  generated_at_utc: string
  source: string
  governance: {
    cross_region_inheritance: boolean
    training_years: number[]
    fold_a_h_recomputed_in_loyo: boolean
    sealed_years_excluded: number[]
    eligibility_rule: string
    note: string
  }
  progress: {
    completed_tiles: string[]
    pending_tiles: string[]
    n_tiles_completed: number
    n_tiles_total: number
    n_cities_completed: number
    n_cities_calibrated: number
    n_cities_raw_only: number
    n_cities_pending: number
    n_cities_total: number
  }
  method_comparison_summary?: {
    n_calibrated_cities_scored: number
    lowest_mae_winner_counts: Record<CityMethodKey, number>
    residual_ai_beats_stage_a_count: number
    stage_a_beats_raw_count: number
    residual_ai_beats_raw_count: number
    honest_finding: string
  }
  cities: GlobalCityRecord[]
  pending_cities: PendingCityRecord[]
  _verified?: boolean
  _sha256?: string
}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')

let cachedGlobalCities: Promise<GlobalCitiesArtifact | null> | null = null

export interface RegionalTransferReport {
  protocol_version: string
  protocol_sha256: string
  acquisition_route: string
  status: 'evaluated' | 'insufficient_overlap' | 'eligible_for_evaluation'
  region: {
    id: string
    name: string
    bbox_wsen: [number, number, number, number]
    description: string
  }
  products: {
    aqua: string
    viirs: string
  }
  training_years: number[]
  evaluation_years: number[]
  footprint_cells: number
  eligible_evaluation_months: number
  eligible_evaluation_years: number[]
  complete_training_weeks_by_year: Record<string, number>
  excluded_months: Record<string, string[]>
  feasibility_reasons: string[]
  evidence_card: {
    region_name: string
    years: number[]
    sensors: string[]
    method: string
    evaluated_months: number
    correct: number
    wrong: number
    withheld: number
    limitation: string
    case_month: string
  } | null
}

let cachedTransferReport: Promise<RegionalTransferReport | null> | null = null

export function loadRegionalTransferReport(base: string): Promise<RegionalTransferReport | null> {
  if (cachedTransferReport) return cachedTransferReport
  cachedTransferReport = (async () => {
    try {
      const res = await fetch(`${base}ieee_benchmark/regional_transfer_top_end.json`)
      if (!res.ok) return null
      return (await res.json()) as RegionalTransferReport
    } catch {
      return null
    }
  })()
  return cachedTransferReport
}

export function loadGlobalCities(base: string): Promise<GlobalCitiesArtifact | null> {
  if (cachedGlobalCities) return cachedGlobalCities
  cachedGlobalCities = (async () => {
    try {
      const mRes = await fetch(`${base}global_cities/manifest.json`)
      const manifest = mRes.ok ? (await mRes.json() as { sha256?: string }) : null
      const dRes = await fetch(`${base}global_cities/global_cities_summary.json`)
      if (!dRes.ok) return null
      const bytes = await dRes.arrayBuffer()
      let verified = false
      if (manifest?.sha256 && globalThis.crypto?.subtle) {
        const digest = hex(await crypto.subtle.digest('SHA-256', bytes))
        if (digest !== manifest.sha256.toLowerCase()) return null
        verified = true
      }
      const doc = JSON.parse(new TextDecoder().decode(bytes)) as GlobalCitiesArtifact
      doc._verified = verified
      doc._sha256 = manifest?.sha256
      return doc
    } catch {
      return null
    }
  })()
  return cachedGlobalCities
}
