# THE THIRD EYE: One-Page Scientific & Benchmark Results (IEEE AI Rising Stars Edition)

## 1. Project Identity, Unified Eligibility & Scope Reconciliation

- **Core Question**: *"Can I put this apparent change in fire activity in my seasonal report, or could switching satellites explain it?"*
- **Evaluated Geography**: **California** (`GAUL-3218`, 473,731 native 1 km sinusoidal land cells) and **British Columbia** (`GAUL-826`, 1,101,703 cells), extracted directly from NASA LP DAAC granules (`MODIS/061/MYD14A1`, `NASA/VIIRS/002/VNP14A1`). Earlier Space Apps drafts referenced an Angola bounding rectangle prior to the cell-level US/Canada data pivot; Angola is excluded. Additional global cities/regions in the Leaflet map are explicitly labeled **Pending Colab NASA Extraction (Uncalibrated)** and never inherit CA/BC calibration factors; local calibration is provided via `notebooks/THE_THIRD_EYE_Global_NASA_Colab.ipynb`.
- **Unified Eligibility Rule (Lab, Benchmark, Pilot, and Video)**: A region-month is **paired-comparison-eligible** only when both Aqua and VIIRS have complete daily files and 100% processed footprint coverage (**72 of 96** months in 2022–2025). The 24 partially observed months—such as California July 2024 (Aqua 31/31 days, VIIRS 20/31 days)—are withheld from public directional verdicts and reported separately as a sensitivity analysis.
- **Measurement Unit**: Detected fire cell-days per 1,000 usable land cell-days ($R = 1000 \cdot \sum D / \sum O$, summed before division). Practical margin: $\tau = 0.01$.
- **Strict Split Governance**:
  - **2016–2018 (Training & Error-Scale Calibration)**: Fits Stage A $a_H$ variants, per-month Seasonal-Factor competitor, Residual AI Ridge weights (LOYO CV $\lambda$), and heteroscedastic error scale $\hat{\sigma}(x)$ strictly from 2016–2018 LOYO out-of-fold residuals, **recomputing $a_H$ and feature centering inside every fold** so the held-out training year never influences its own prediction.
  - **2019 (Previously Inspected Development Data & Evidence Repair Pool)**: Excluded from current 2016–2018 fitting and error-scale calibration, but documented as **previously inspected development data** because an earlier release calibrated $\hat{\sigma}$ on 2019 outcomes (retained for development diagnostics and Evidence Repair candidate weeks; not an unseen holdout).
  - **2022–2025 (Descriptive Open Applicability)**: Primary = 72 calendar-eligible months; Sensitivity = all 96 months.
  - **2020–2021 (SEALED HOLDOUT — COMPLETED ONE-SHOT)**: Executed once with frozen `2016–2018` models via `eval/run_eval.py` (`eval/sealed_2020_2021/eval_summary_sealed_2020_2021_primary.json`, `eval_summary_sealed_2020_2021_all48.json`, `sealed_manifest.json`; raw daily parquet kept offline). Because P5 did not retain the original 2020–2021 FAO GAUL parquet, `2020–2021` NASA LP DAAC daily counts were freshly extracted using geoBoundaries ADM1 CA/BC polygons (`daily_parquet_sha256: e1847dedac7af3ef...`).

---

## 2. Table 1 — Underlying Continuous Rate Error & Competitor Comparison (All Numeric Predictions)

Counts every numeric prediction, including months where the system withheld a public directional verdict. Benchmarks THE THIRD EYE against both single-factor `a_H` and a peer-inspired per-region, per-calendar-month seasonal calibration baseline (Team LMA adaptation fitted on `2016–2018`):

| Open-Data Scope (2022–2025) | Raw Handover MAE | Single-Factor `a_H` MAE | Seasonal Competitor (LMA-style) MAE | Residual AI MAE |
|---|---:|---:|---:|---:|
| **72 Paired-Eligible Months (Primary Pooled)** | 0.02450 | 0.00952 | 0.01359 | **0.00909** (bias −0.00036) |
| ↳ California only (37 eligible months) | 0.01285 | 0.00727 | **0.00672** | 0.00686 |
| ↳ British Columbia only (35 eligible months) | 0.03682 | 0.01189 | 0.02084 | **0.01145** |
| All 96 Months incl. 24 Partial (Sensitivity) | 0.02670 | 0.01177 | 0.01520 | **0.01092** (bias −0.00041) |

- **Honest competitor finding**: Seasonal per-month calibration edges out Residual AI slightly in California (`0.00672` vs `0.00686`), but degrades sharply in British Columbia (`0.02084` vs `0.01145`) because sparse shoulder/winter counts in `2016–2018` overfit noisy monthly ratios. Pooled across both regions, Residual AI achieves the lowest MAE and signed bias.

---

## 3. Flagship Experiment — Matched-Date Missing-Day Decomposition & Stress Test

- **California July 2024 (`GAUL-3218:2024-07`, Aqua 31/31 days, VIIRS 20/31 days)**:
  1. **View 1 (Available days per sensor)**: Aqua (31d) = `0.3022` (`increase`, `+0.1190` vs baseline `0.1831`); VIIRS (20d) = `0.1455` (`decrease`, `-0.0376`). Total raw gap = `-0.1566`.
  2. **View 2 (Matched 20 dates on fixed Aqua)**: Restricting Aqua to VIIRS's exact 20 UTC dates drops Aqua from `0.3022` to `0.2093` (`-0.0929` shift = **59.3%** of the entire apparent gap before switching satellites!).
  3. **View 3 (Same-date sensor & verified `O_common` pixels)**: Remaining sensor shift = `-0.0637` (**40.7%**). On `9,177,265` mutually usable cell-days across shared dates, `Aqua_common = 0.2093`, `VIIRS_common = 0.1462` (`ratio = 1.4314`, closely matching California's `1.473` factor).
- **Frozen Missing-Day Stress Test across all 72 complete paired-eligible 2022–2025 months**:

| Frozen Missing-Day Mask (`n = 72`) | Aqua Flips (Dates Alone) | Stage A Flips | Stage A MAE (Complete → Masked) | Unguarded AI Flips | THE THIRD EYE False Verdicts |
|---|---:|---:|---:|---:|---:|
| CA Jul 2024 real pattern (11 days: 10–15, 24–28) | 10 / 72 | 15 / 72 | `0.00952` → `0.01572` | 10 / 72 | **0** (72 / 72 withheld) |
| 7-day mid-month outage (days 12–18) | 4 / 72 | 5 / 72 | `0.00952` → `0.01208` | 3 / 72 | **0** (72 / 72 withheld) |
| 10-day late-month gap (days 20–29) | 8 / 72 | 9 / 72 | `0.00952` → `0.02168` | 10 / 72 | **0** (72 / 72 withheld) |

---

## 4. Table 2 — Issued Decisions & Full Confusion Breakdown (`72` Paired-Eligible Months)

48 decisive Aqua-to-Aqua reference months (`increase` or `decrease`) + 24 within-margin reference months (`|Δ_Aqua| ≤ 0.01`):

| Method | Correct Dir. | Opposite Reversals | Missed Changes | Unsupported Claims | Withheld (Decisive / Margin) |
|---|---:|---:|---:|---:|---:|
| **Raw handover (A)** | 43 / 48 | 0 | **5** | **3** | 0 / 0 |
| **Single-factor `a_H` (B)** | 42 / 48 | **1** | **5** | **2** | 0 / 0 |
| **Seasonal-factor competitor** | 42 / 48 | 0 | **6** | **2** | 0 / 0 |
| **Stage A finite audit (D)** | 42 / 48 | **1** | 0 | **2** | 5 / 22 |
| **Residual AI (E, 2016–2018 OOF-calibrated)** | 38 / 48 | **0** | **0** | **0** | **10** / 24 |
| **Ablation: Residual AI with residual removed** | 36 / 48 | 0 | 0 | 0 | 12 / 24 |
| **Block-bootstrap baseline (C)** | *Unavailable at whole-region monthly granularity (1 block/period < minimum 2 blocks)* |

---

## 5. Open Development Experiment, Real Failures & Pilot Status

1. **Risk–Coverage Frontier & Matched-Caution Audit (`72` Eligible Months, `benchmark/run_risk_coverage.py`)**: Sweeping abstention thresholds across the 72 open paired-eligible months (`2020–2021` sealed holdout excluded), Residual AI reaches `41` zero-error directional claims (`AURC = 0.004260`) vs `40` (`AURC = 0.004957`) for single-factor `a_H` with the learned residual removed under the identical OOF error gate. Explicitly reporting the strongest simple competitors on the same open sweep: the seasonal-factor competitor (`42` zero-error claims, `AURC = 0.001352`) and margin-gated raw handover (`42` zero-error claims, `AURC = 0.003418`) each reach `42` clean claims at strict thresholds, though with substantially worse continuous rate error (`0.01359` and `0.02450` vs `0.00909`). Together with the sealed `2020–2021` holdout, this shows precisely where Residual AI earns its complexity: **`-10.3%` lower continuous rate-estimation MAE on sealed `2020–2021` (`0.01910` vs `0.02128`)**.
2. **Equal-Budget "One Extra Look at the Archive" Experiment (`216` Trials: `72` Complete Months × `3` 9-Day Masks, `benchmark/run_equal_budget_repair.py`)**: Evaluated on **previously examined `2022–2025` open years** (with `2024–2025` also used to compare selectors — NOT an independent holdout; independent/sealed status belongs strictly to `2020–2021`), giving every selector the exact same 1-block (3-day) reveal budget and explicitly counting **both recovered and lost correct claims** before vs. after:
   - **`2024–2025` split (`96` trials, before = `47` correct, `0` errors, MAE `0.01264`)**: `uncertainty_aware_spread` leads outright (`47->50` correct, `+3/-0`, net `+3.00`, MAE `0.00996`, `-21.21%`), ahead of `ai_evidence_selector` (`47->49`, `+3/-1`, net `+2.00`, MAE `0.01052`, `-16.79%`), `random_block` 25-seed mean (`47->48.96`, `+3.00/-1.04`, net `+1.96`, MAE `0.01085`, `-14.18%`), and `highest_activity_neighbor` (`47->48`, `+3/-2`, net `+1.00`, MAE `0.01021`, `-19.30%`).
   - **Pooled `2022–2025` (`216` trials, before = `105` correct, `3` errors, MAE `0.01405`)**: `uncertainty_aware_spread` leads outright (`105->111` correct, `+8/-2`, errors `3->1`, net `+8.00`, MAE `0.01190`, `-15.32%`), ahead of `highest_activity_neighbor` (`105->109`, `+8/-4`, errors `3->0`, net `+7.00`, MAE `0.01216`, `-13.45%`), `ai_evidence_selector` (`105->108`, `+5/-2`, errors `3->1`, net `+5.00`, MAE `0.01220`, `-13.17%`), and `random_block` (`105->107.3`, `+6.5/-4.2`, errors `3->0.3`, net `+5.00`, MAE `0.01211`, `-13.80%`).
   - **Best method in our 3-day archive-gap benchmark (interactively replayable)**: Simple `uncertainty_aware_spread` leads outright on both splits. **Precise 47 -> 50 decomposition**: all 3 recovered `2024–2025` trials come from **California, September 2025** across the 3 simulated outages, where *any* of the 3 available blocks recovers the `decrease` verdict (demonstrating the value of retrieving more observations). **California, June 2025** demonstrates the value of choosing *which* observations to retrieve: under the mid-month outage, revealing **June 16–18** (`uncertainty_aware_spread`) preserves the correct `decrease` verdict (`|err| = 0.000038`), whereas **June 10–12** (`ai_evidence_selector` and `highest_activity_neighbor`) causes the system to withdraw that correct conclusion. All 5 trials are interactively replayable in `/mission?view=results` (`#replay-3day-gap`, leading with California June 2025) and kept strictly distinct from the 2019 calibration-week drawer. Freezing this rule and testing on previously unexamined months is required for independent confirmation; Residual AI is credited strictly for its demonstrated continuous rate-accuracy gain (`-10.3%` sealed MAE; lowest pooled open MAE `0.00909`).
3. **One-Observation 2019 Dev Pool Experiment (`72` Eligible Months, no automatic shrinkage)**: Algebraic non-equivalence vs `highest_activity` is verified (`31.9%` top-1 agreement, `0.310` Spearman; `0.0%` vs `least_covered`), with raw scenario spread earning the lowest MAE (`0.009215`) vs `ai_evidence_repair` (`0.009257`).
2. **Featured real failure (`GAUL-826:2022-11`, British Columbia · Nov 2022, paired-eligible)**: Aqua declined (`-0.0338`), Stage A `a_H` reversed to `increase`, and Residual AI's point estimate also leaned positive (`+0.0394` error); only the OOF error gate prevented a wrong verdict.
3. **Small-footprint US city expansion (`34` calibrated cities in `global_cities_summary.json`)**: On small city boxes (`~2k–8k` 1 km cells), Residual AI had the lowest MAE outright in `2/34` cities (beating single-factor `a_H` in `13/34`; raw VIIRS was lowest in `21/34` due to sparse counts). This reinforces that THE THIRD EYE's primary contribution is **knowing when to withhold an unreliable fire-trend claim** (`38` decisive answered with `0` wrong directions vs `43` with `1` wrong direction for non-AI audit on the `72`-month regional benchmark).
4. **Blind Practitioner Pilot (`/pilot`, protocol v4)**: Counterbalanced 8-case trial comparing a **Conventional Calibrated Calendar (`a_H`)** vs **THE THIRD EYE**, showing **both sensors' target-month file counts** in both conditions, shuffling within each set with a recorded seed (`20261203` in `benchmark/pilot_sets.json` + recorded per-participant seed in `/pilot`), removing ordered case-type hints from setup instructions, and keeping target Aqua fire rates locked until all 8 decisions are submitted. `[PENDING FIELD RUN — 4–8 participants]`.
5. **Sealed `2020–2021` One-Shot Holdout (`N = 46` paired-eligible months: `31` decisive + `15` within-margin; `2021-09` ineligible in CA & BC due to missing Aqua days)**:
   - **Raw handover (A)**: `27/31` correct, `0` reversals, `4` missed, `1` unsupported, all-46 MAE `0.04177`.
   - **Single-factor `a_H` (B)**: `30/31` correct, `0` reversals, `1` missed, **`4` unsupported**, all-46 MAE `0.02128`.
   - **Stage A finite audit (D)**: `30/31` correct, `0` reversals, `0` missed, **`4` unsupported** (`1` decisive / `11` margin withheld), all-46 MAE `0.02128`.
   - **Residual AI (E, frozen 2016–2018)**: **`25/31` correct, `0` reversals, `0` missed, `0` unsupported** (`6` decisive / `15` margin withheld), all-46 MAE **`0.01910`** (**−10.3%** vs `a_H` and ablation `0.02128`).
   - **All-48 sensitivity**: Residual AI `27/33` correct, `0` reversals, `0` missed, `0` unsupported, MAE **`0.01985`** vs `0.02209` (`a_H` / Stage A, `4` unsupported) and `0.04357` (raw).
6. **Aqua is a satellite reference; Suomi NPP ended 2 Nov 2026; FIRMS points remain strictly separate.**
