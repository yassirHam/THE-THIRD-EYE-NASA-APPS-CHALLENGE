# THE THIRD EYE: One-Page Scientific & Benchmark Results (IEEE AI Rising Stars Edition)

## 1. Project Identity & Scope Reconciliation

- **Core Question**: *"Can I put this apparent change in fire activity in my seasonal report, or could switching satellites explain it?"*
- **Evaluated Geography (IEEE Scope)**: **California** (`GAUL-3218`, primary, 473,731 native 1 km sinusoidal land cells) and **British Columbia** (`GAUL-826`, backup, 1,101,703 cells), backed by direct cell-level NASA LP DAAC granule extraction (`MODIS/061/MYD14A1` and `NASA/VIIRS/002/VNP14A1`).
  - *Geography Reconciliation Note*: Earlier NASA Space Apps draft files referenced an Angola bounding rectangle before the team pivoted to cell-level US/Canada GAUL Level 1 extractions. Angola is excluded from all IEEE claims; factors fitted on California and British Columbia are never inherited by any other region.
- **Measurement Unit**: **Detected fire cell-days per 1,000 usable land cell-days** ($R = 1000 \cdot \sum D / \sum O$, summed before division). This is not a count of individual fires or FIRMS hotspot points.
- **Team & Nominees**: [PENDING: insert final nominee names, institutional affiliations, and per-person contributions — max 4 student nominees, 2 mentors].
- **Data Partition & Split Governance**:
  - **Training (`2016–2018`, seen)**: Stage A own-support $a_H$ variants (`full_training`, `ex_2016`, `ex_2017`, `ex_2018`) and Residual AI Ridge weights (regularization $\lambda$ chosen via leave-one-year-out CV inside `2016–2018`).
  - **Development (`2019`, seen)**: Residual AI heteroscedastic error scale $\hat{\sigma}(x)$ calibration and One-Observation Evidence Repair candidate week pool (51 eligible weeks/region).
  - **Open Post-Freeze Applicability (`2022–2025`, seen after freeze)**: Disjoint 96 monthly sensor-switch cases (48 CA, 48 BC; 69 decisive Aqua-to-Aqua reference directions at registered practical margin $\tau = 0.01$). Includes Aqua orbit drift years.
  - **Sealed Holdout (`2020–2021`, UNSEEN / PENDING EXTERNAL RUN)**: Strictly excluded from all training, calibration, bundles, and reported figures. Ready for `python eval/run_eval.py --sealed-dir "$SEALED_EVAL_DIR"` once P5 supplies the quarantined 2020–2021 holdout directory (including the Aug–Sep 2020 Aqua FMU/SSR outage).

---

## 2. Headline Stage A & Residual AI Findings (Non-Sealed Open Data)

### 2.1 2019 Development Agreement (Weekly Pooled Rates)
- **California (`GAUL-3218`, $a_H = 1.4733$)**: Raw VIIRS was **29.6% below** pooled Aqua; Stage A $a_H$ brought it to **+3.7% above**. Weekly MAE dropped from `0.01345` (raw) -> `0.00921` (Stage A) -> **`0.00871`** (Residual AI).
- **British Columbia (`GAUL-826`, $a_H = 1.5549$)**: Raw VIIRS was **26.4% below** pooled Aqua; Stage A $a_H$ overshot to **+14.5% above**. Weekly MAE dropped from `0.00780` (raw) -> `0.00549` (Stage A) -> **`0.00387`** (Residual AI, −29.5% MAE vs Stage A) by learning fire-intensity and seasonal ratio modulation.

### 2.2 Open Post-Freeze Sensor-Switch Benchmark (`2022–2025`, N = 96 region-months, 69 decisive Aqua-to-Aqua references)
Reproducible via `python benchmark/run_benchmark.py --split open_applicability_2022_2025` (SHA-256 verified in `frontend/public/artifacts/ieee_benchmark/manifest.json`).

| Method | Answered / 69 (Coverage) | Wrong Direction | Abstentions (of 96) | Rate MAE | Signed Bias |
|---|---:|---:|---:|---:|---:|
| **Baseline A: Raw handover (VIIRS − Aqua base)** | 69 / 69 (100.0%) | **7** | 0 | 0.02670 | −0.02611 |
| **Baseline B: Single-factor Stage A ($a_H$)** | 69 / 69 (100.0%) | **7** | 0 | **0.01177** | +0.00443 |
| **Baseline D: Stage A finite-factor audit** | 63 / 69 (91.3%) | **1** | 29 | 0.01460 | +0.00476 |
| **Baseline E: Residual AI (seasonal + coverage)** | 56 / 69 (81.2%) | **0** | 38 | 0.01310 | **−0.00029** |
| **Ablation: Residual AI with learned residual removed** | 53 / 69 (76.8%) | **0** | 42 | 0.01439 | +0.00602 |

**What the AI ablation proves**: Removing the learned residual term while keeping the identical $a_H$ and dev-calibrated abstention gate **reduces answer coverage from 81.2% to 76.8% (−3 supported claims)**, **increases MAE from 0.01310 to 0.01439**, and **worsens bias from −0.00029 to +0.00602**.

**Coverage-matched comparison (exact same 56 decisive cases answered by Residual AI)**:
- Raw handover (A): `1 wrong`, MAE `0.03810`
- Single-factor Stage A (B): `1 wrong`, MAE `0.01426`
- Stage A finite-factor audit (D): `0 wrong`, MAE `0.01417`
- **Residual AI (E)**: **`0 wrong`, lowest MAE `0.01328`**
- Residual AI ablation: `0 wrong`, MAE `0.01451`

**Sealed 2020–2021 Holdout**: `[PENDING EXTERNAL $SEALED_EVAL_DIR RUN — eval/run_eval.py fixed and regression-tested]`.

---

## 3. One-Observation Evidence Repair Experiment (Budget = 1 Archived 2019 Week -> Disjoint 2022–2025 Cases)

- **Algebraic Non-Equivalence Verified**: AI Evidence Repair had **0.0% top-1 agreement** and **−0.014 Spearman rank correlation** with choosing the highest-activity pre-reveal week (resolving the scalar algebraic-futility objection in Section 9D).
- **Honest Selector Trade-off (N = 96, 69 decisive references)**:
  - `No extra check`: 57/69 answered, 0 wrong, MAE `0.011281`
  - `AI Evidence Repair (obs-aware)`: 57/69 answered, 0 wrong, MAE **`0.011057`** (lower rate error than no-check, highest-activity, least-covered, and 25-seed random `0.011248`)
  - `Highest pre-reveal VIIRS activity`: **58/69 answered**, 0 wrong, MAE `0.011239` (+1 resolved case)
  - `Least usable coverage`: **58/69 answered**, 0 wrong, MAE `0.011277` (+1 resolved case)
  - `Raw scenario spread`: 57/69 answered, 0 wrong, MAE `0.011017`
- **Interpretation**: The observation-aware AI selector genuinely differs from naive activity ranking and reduces rate error, but simple heuristics resolved 1 additional borderline case at 0 directional errors. We report this mixed outcome transparently rather than hiding it.

---

## 4. Practitioner Briefing Pilot

- **Status**: `[PENDING FIELD RUN — protocol ready in docs/submission/PILOT_STUDY_PROTOCOL.md]`.
- Target reporting statement once completed: *"Across [N] briefing decisions by [K] participants, analysts approved [X] unsupported claims with the raw calendar and [Y] with THE THIRD EYE, while withholding [A/B] supported claims."*

---

## 5. Limitations & Responsible Use

1. **Coverage-vs-safety trade-off**: Residual AI eliminated all 7 raw directional errors on 2022–2025 data, but withheld 13 decisive cases where Stage A $a_H$ answered (10 of which Stage A got right). Every withheld case is inspectable on the **Inspect a failure** screen.
2. **2020–2021 holdout & 2020 Aqua outage remain pending**: Until `$SEALED_EVAL_DIR` is supplied by the evaluation owner, all reported metrics are explicitly labeled as development (`2019`) and open applicability (`2022–2025`) evidence, not blind holdout results.
3. **Reference is a satellite**: Aqua MODIS provides a same-sensor control, not ground-truth fire count.
4. **Suomi NPP ended 2 November 2026**: NOAA-20 and NOAA-21 VIIRS are separate sensors and inherit no calibration factors.
5. **FIRMS separation**: FIRMS hotspot points are strictly isolated from $D$, $O$, baselines, AI features, and verdicts.
