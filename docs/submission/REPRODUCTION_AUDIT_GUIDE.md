# 10-Minute Independent Reproduction Audit Guide (THE THIRD EYE)

Designed for an external reviewer outside the development team starting from a clean checkout. No NASA Earthdata credentials or raw downloads are required to reproduce the public benchmark, Risk–Coverage Frontier, California July 2024 `59.3%` matched-date proof, or sealed `2020–2021` summary hashes.

---

## Step 1 — Clean Checkout & Environment (2 min)
```bash
git clone https://github.com/yassirHam/THE-THIRD-EYE-NASA-APPS-CHALLENGE.git
cd THE-THIRD-EYE-NASA-APPS-CHALLENGE
git checkout ieee/submission
git rev-parse --short HEAD
python -m pip install numpy pytest  # optional: pyarrow pandas only for local daily-parquet scripts
```

## Step 2 — Reproduce the 72-Month Public Open Benchmark (2 min)
```bash
python benchmark/run_benchmark.py --split eligible_paired_2022_2025
```
Expected verified metrics on `benchmark/reproduced_eval_summary.json`:
- `baseline_a_raw_handover`: MAE `0.02450`, `5` missed changes, `3` unsupported claims
- `baseline_b_point_a_h`: MAE `0.00952`, `1` opposite reversal, `5` missed, `2` unsupported
- `baseline_e_residual_ai`: MAE `0.00909`, `0` reversals, `0` missed, `0` unsupported (`38/48` decisive answered, `10` decisive withheld)

## Step 3 — Reproduce the Risk–Coverage Frontier (1 min)
```bash
python benchmark/run_risk_coverage.py
```
Expected verified metrics on `benchmark/risk_coverage_results.json`:
- Zero-error maximum directional claims (72 open paired-eligible months): Seasonal competitor `42`, Margin-gated raw handover `42`, Residual AI `41`, `a_H` ablation `40` (under the identical OOF error gate)
- AURC (10–48 claims): Seasonal competitor `0.001352`, Raw handover `0.003418`, Residual AI `0.004260`, `a_H` ablation `0.004957` (Residual AI earns its complexity via `-10.3%` lower continuous rate MAE on the sealed `2020–2021` holdout, `0.01910` vs `0.02128`)

## Step 4 — Locate the California July 2024 `59.3%` Matched-Date Calculation (2 min)
```bash
python -c "import json; d=json.load(open('frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json', encoding='utf-8')); c=next(x for x in d['cases'] if x['case_id']=='GAUL-3218:2024-07'); print(json.dumps(c['matched_date_diagnostic'], indent=2))"
```
Confirm:
- `aqua_days_present`: `31`, `viirs_days_present`: `20`, `shared_dates_count`: `20`
- `view_1_available_days.aqua_rate`: `0.3022`, `view_2_matched_dates_fixed_aqua.aqua_matched_rate`: `0.2093`
- `view_2_matched_dates_fixed_aqua.share_of_total_gap_percent`: `59.3`

## Step 5 — Verify Sealed `2020–2021` One-Shot Holdout Integrity & Unit Tests (3 min)
```bash
python -m pytest eval/test_eval_harness.py tests/test_risk_coverage_and_equal_budget.py tests/test_aggregate_pilot_results.py -v
```
Verify frozen sealed summary files without touching or re-tuning on `2020–2021`:
- `eval/sealed_2020_2021/sealed_manifest.json` (`n_cases_scored: 46`, `cases_sha256: 775d4f32682ece33...`, `daily_parquet_sha256: e1847dedac7af3ef...`)
- `eval/sealed_2020_2021/eval_summary_sealed_2020_2021_primary.json` (`baseline_e_residual_ai` all-46 MAE `0.01910` vs. `0.02128` for `a_H` and ablation = `-10.3%`; `25/31` vs `26/31` decisive correct, `0` unsupported for both)

*(Optional — if local NASA daily parquet is present, run `python benchmark/run_equal_budget_repair.py --daily-parquet <PATH>` to recompute the 216-trial equal-budget 1-block reveal benchmark; precomputed results live in `benchmark/equal_budget_repair_results.json`.)*

---

## Independent Verifier Log (Record & Attach to IEEE Nomination)

| Field | Recorded Value |
|---|---|
| External verifier name & affiliation | _[Fill]_ |
| Date & OS / Python version | _[Fill]_ |
| Git commit checked out | _[Fill]_ |
| Step 2 (`run_benchmark.py`) matched? | _[Yes / No + notes]_ |
| Step 3 (`run_risk_coverage.py`) matched? | _[Yes / No + notes]_ |
| Step 4 (CA Jul 2024 `59.3%`) located? | _[Yes / No + notes]_ |
| Step 5 (Pytest + Sealed manifest) passed? | _[Yes / No + notes]_ |
| Anything that could not be reproduced | _[State honestly]_ |
