# THE THIRD EYE

**Is that wildfire trend real, or just a satellite switch?**

[**▶ Live demo**](https://the-third-eye-redemption.vercel.app) · [Methods](https://the-third-eye-redemption.vercel.app/methods) · [Judges: 3-minute tour](https://the-third-eye-redemption.vercel.app/methods#judges) · [![CI](https://github.com/yassirHam/THE-THIRD-EYE-NASA-APPS-CHALLENGE/actions/workflows/ci.yml/badge.svg?branch=ieee/submission)](https://github.com/yassirHam/THE-THIRD-EYE-NASA-APPS-CHALLENGE/actions/workflows/ci.yml)

![The Third Eye home page](frontend/public/og/home.png)

**Team Parallax Zero** · NASA Space Apps Challenge 2026 (MODIS and VIIRS hot spots) · IEEE CS AI Rising Stars submission

When NASA's fire record moves from MODIS Aqua to VIIRS, charts can jump up or down even when the fires did not change.
The Third Eye tells you which trends survive the switch, and stays silent when the data cannot prove it.

## Quick start (3 commands)

```bash
pip install -r requirements.txt                 # Python 3.11
python -m pytest -q                             # 1,340 tests
python benchmark/run_benchmark.py --check       # reproduces every open-benchmark number; changes no file
```

Frontend: `cd frontend && npm ci && npm run build && npx vite preview`.

## Repository layout

| Folder | What it holds |
|---|---|
| `science/` | Rate definition (R = 1000·ΣD/ΣO), calendars, single-factor calibration a_H |
| `eval/` | Frozen metrics and the evaluation runner; `eval/sealed_2020_2021/` holds the one-shot sealed results |
| `benchmark/` | Public 120-case benchmark inputs, frozen models, reproduction scripts |
| `pipeline/`, `artifact_pipeline/` | NASA extraction and artifact building |
| `notebooks/` | Colab notebooks for NASA Earthdata extraction (`archive/` keeps early prototypes) |
| `frontend/` | The website (Vite + React); `frontend/api/` is the Blind Pilot collector |
| `tests/` | Python tests |
| `docs/` | Data card, pilot collection setup; `docs/internal/` keeps the team's working plans |

Licenses: code MIT ([LICENSE](LICENSE)) · benchmark and derived data CC BY 4.0 ([LICENSE-DATA](LICENSE-DATA)) · NASA source data follows NASA's open data policy. How to cite: [CITATION.cff](CITATION.cff). History and the pre-registration trail: [CHANGELOG.md](CHANGELOG.md).
---

## Start Here (IEEE Judges)

| Action | Route (local app) | What you will see |
|---|---|---|
| **Try a case** | `/mission?view=case` | Three curated real cases: (1) supported trend (`BC · Sep 2022`), (2) 3-view matched-date missing-day proof (`CA · Jul 2024`, 20/31 VIIRS days — **59.3%** of the gap is missing dates alone!), (3) real model failure (`BC · Nov 2022`). Switch satellites in one click. |
| **Inspect a failure** | `/mission?view=failures` | Paired-eligible Stage A reversal (`BC · Nov 2022`) where Residual AI's point estimate also leaned the wrong way, plus the 10 supported trends Residual AI conservatively withheld. |
| **See all results** | `/mission?view=results` | Continuous all-predictions MAE (including peer-inspired per-month seasonal competitor by CA vs BC), frozen missing-day stress test across all 72 complete months, and full confusion breakdown. |
| **Run the blind pilot** | `/pilot` | Counterbalanced 8-case practitioner trial comparing a **Conventional Calibrated Calendar (`a_H`)** vs **THE THIRD EYE**, with within-set recorded-seed shuffling, both sensors' target-month file counts in both conditions, target Aqua rates strictly locked until submission, and automatic `pilot_results.csv` export. |
| **Explore global map & Lab** | `/lab` | Leaflet global-to-city map (`Dark Atlas`, `Satellite`, `Streets`) + 3-tab fire calendar, Stage A replay, and Colab expansion workflow. |
| **Reproduce the benchmark** | `/mission?view=reproduce` | SHA-256 checksums, `stage_a_real_CA_BC` replay status (`reproduced`), and one-command CLI reproduction. |

---

## Verified Open-Data Results (`2022–2025`, California & British Columbia)

**Headline finding (accuracy vs. coverage — knowing when to withhold a fire-trend claim)**:
- Across the `72` paired-eligible `2022–2025` region-months (`48` decisive Aqua-to-Aqua trends + `24` within-margin months), **Residual AI answered `38` decisive cases with `0` wrong directions and `0` unsupported claims** (withholding `34` cases: `10` decisive + `24` within-margin). By contrast, Stage A finite-factor audit without residual AI answered `43` decisive cases with `1` opposite reversal (`GAUL-826:2022-11`, British Columbia · Nov 2022, where Residual AI's OOF error gate prevented a wrong publication decision) and `2` unsupported claims.
- Across the `41` locally calibrated city boxes (`34` US + `7` Morocco, `global_cities_summary.json`), raw VIIRS has the lowest error in `24`, single-factor `a_H` in `11`, the seasonal ratio in `3` and Residual AI in `3`. City boxes have few fires, so calibration often adds noise: The Third Eye's strongest contribution is **calibrated abstention and missing-day gating**, not winning raw MAE on sparse boxes.

**Unified eligibility rule** (identical across Lab calendars, benchmark, pilot, and video): a month is paired-comparison-eligible only when both Aqua and VIIRS have complete daily files and 100% processed footprint coverage (**72 of 96** months in 2022–2025; **46 of 48** months in the sealed `2020–2021` holdout, where `2021-09` had missing Aqua days in both CA and BC). Residual AI weights and error scale $\hat{\sigma}$ were frozen strictly on `2016–2018` LOYO out-of-fold residuals with `a_H` recomputed inside every fold (`2019` is previously inspected development data excluded from current fitting).

### Sealed `2020–2021` One-Shot Holdout Results (`N = 46` Paired-Eligible Months: 31 Decisive + 15 Within-Margin)
Executed one-shot with frozen `2016–2018` models via `eval/run_eval.py` (official summaries in `eval/sealed_2020_2021/`; raw `2020–2021` daily parquet remains offline; boundaries extracted from geoBoundaries ADM1 polygons for CA/BC because the original P5 file was not retained; `cases_sha256`: `775d4f32682ece33...`):

| Method (Frozen `2016–2018` Models) | Correct dir. | Reversals | Missed changes | Unsupported claims | Withheld (decisive / margin) | All-46 Rate MAE |
|---|---:|---:|---:|---:|---:|---:|
| Raw handover (A) | 27 / 31 | 0 | 4 | 1 | 0 / 0 | `0.04177` |
| Single-factor `a_H` (B) | 30 / 31 | 0 | 1 | **4** | 0 / 0 | `0.02128` |
| Stage A finite audit (D) | 30 / 31 | 0 | 0 | **4** | 1 / 11 | `0.02128` |
| **Residual AI (E, frozen 2016–2018)** | **25 / 31** | **0** | **0** | **0** | **6 / 15** | **`0.01910`** (`-10.3%` vs `a_H`) |
| Residual AI ablation (residual removed) | 26 / 31 | 0 | 0 | 0 | 5 / 15 | `0.02128` |

*Sensitivity (`All 48` sealed months incl. incomplete `2021-09`)*: Residual AI answered `27/33` decisive cases with `0` reversals, `0` missed, `0` unsupported claims, and all-48 MAE **`0.01985`** vs `0.02209` (`a_H` / Stage A audit, `4` unsupported claims) and `0.04357` (raw handover).

### Table 1 · Issued Decisions & Confusion Breakdown (`72` Paired-Eligible Months — Lead Result)
| Method | Correct dir. | Opposite reversals | Missed changes | Unsupported claims | Withheld (decisive / margin) |
|---|---:|---:|---:|---:|---:|
| Raw handover (A) | 43 / 48 | 0 | 5 | 3 | 0 / 0 |
| Single-factor `a_H` (B) | 42 / 48 | 1 | 5 | 2 | 0 / 0 |
| Seasonal-factor competitor | 42 / 48 | 0 | 6 | 2 | 0 / 0 |
| Stage A finite audit (D) | 42 / 48 | 1 | 0 | 2 | 5 / 22 |
| **Residual AI (E, 2016–2018 OOF-calibrated)** | **38 / 48** | **0** | **0** | **0** | **10 / 24** |
| Residual AI ablation (residual removed) | 36 / 48 | 0 | 0 | 0 | 12 / 24 |

*Block-bootstrap baseline (C) is unavailable at whole-region monthly granularity (1 block/region-month < minimum 2 blocks) and runs automatically whenever multi-block sub-regions are supplied.*

### Table 2 · Flagship Matched-Date Missing-Day Stress Test (`n = 72` Complete Months)
In California July 2024 (`Aqua 31/31d`, `VIIRS 20/31d`), restricting Aqua strictly to VIIRS's 20 dates shifts Aqua from `0.3022` to `0.2093` (`-0.0929`, **59.3%** of the total `-0.1566` gap) before switching sensors; sensor shift accounts for the remaining **40.7%** (`O_common` ratio `1.4314` across `9,177,265` cell-days). Applying three frozen missing-day gaps to all 72 complete months:

| Frozen missing-day mask (`n = 72`) | Aqua flips (dates alone) | Stage A flips | Stage A MAE (complete → masked) | Unguarded AI flips | THE THIRD EYE false verdicts |
|---|---:|---:|---:|---:|---:|
| CA Jul 2024 real pattern (11 days missing) | 10 / 72 | 15 / 72 | `0.00952` → `0.01572` | 10 / 72 | **0** (all 72 withheld) |
| 7-day mid-month outage (days 12–18) | 4 / 72 | 5 / 72 | `0.00952` → `0.01208` | 3 / 72 | **0** (all 72 withheld) |
| 10-day late-month gap (days 20–29) | 8 / 72 | 9 / 72 | `0.00952` → `0.02168` | 10 / 72 | **0** (all 72 withheld) |

### Table 3 · Continuous Rate MAE (All Numeric Predictions, Including Peer Seasonal Competitor)
| Open-data scope (2022–2025) | Raw handover | Single-factor `a_H` | Seasonal competitor (LMA-style) | Residual AI (seasonal + coverage) |
|---|---:|---:|---:|---:|
| **72 paired-eligible months (Primary pooled)** | 0.02450 | 0.00952 | 0.01359 | **0.00909** (bias `-0.00036`) |
| ↳ California only (37 eligible months) | 0.01285 | 0.00727 | **0.00672** | 0.00686 |
| ↳ British Columbia only (35 eligible months) | 0.03682 | 0.01189 | 0.02084 | **0.01145** |
| All 96 months including 24 partial (Sensitivity) | 0.02670 | 0.01177 | 0.01520 | **0.01092** (bias `-0.00041`) |

*Honest competitor finding*: per-month seasonal calibration fitted on `2016–2018` edges out Residual AI slightly in California (`0.00672` vs `0.00686`), but degrades sharply in British Columbia (`0.02084` vs `0.01145`) because sparse winter/shoulder months overfit small `2016–2018` counts. Pooled across both regions, Residual AI achieves the lowest MAE.

---

## Run Locally, Reproduce & Expand Globally

```bash
# 1. Reproduce the primary 72 paired-eligible open benchmark
python benchmark/run_benchmark.py --split eligible_paired_2022_2025

# 2. Run all evaluation, residual AI, matched-date, and Evidence Repair tests
pytest eval/test_eval_harness.py tests/science/test_residual_ai.py tests/science/test_matched_date_experiment.py tests/science/test_evidence_repair.py -v

# 3. Recreate and run the sealed 2020–2021 evaluation (using NASA LP DAAC Colab notebook or local parquet)
python -m artifact_pipeline.build_sealed_2020_2021_package \
    --daily-parquet "$SEALED_PARQUET" \
    --sealed-dir "$SEALED_EVAL_DIR" \
    --out-summary eval/eval_summary_sealed_2020_2021.json

# 4. Start the interactive frontend
cd frontend && npm install && npm run dev
```

- **Sealed `2020–2021` Holdout Notebook (~15 min in Colab)**: Open [THE_THIRD_EYE_Sealed_2020_2021_Holdout_Colab.ipynb](notebooks/THE_THIRD_EYE_Sealed_2020_2021_Holdout_Colab.ipynb) to extract NASA `MYD14A1.061` + `VNP14A1.002` strictly for `2020–2021` across the 7 CA/BC tiles, save `sealed_daily_CA_BC_2020_2021.parquet` to Google Drive, and execute `eval/run_eval.py` one-shot.
- **Global Expansion (Google Colab)**: Open [THE_THIRD_EYE_Global_NASA_Colab.ipynb](notebooks/THE_THIRD_EYE_Global_NASA_Colab.ipynb) in Colab to extract NASA `MYD14A1.061` + `VNP14A1.002` for any city or country, enforce `D <= O` and `2020–2021` sealed quarantine, calibrate local Stage A / Seasonal / Residual AI models, and export a SHA-256 verified bundle for the Global Map.
- **Registered Top End savanna transfer pilot**: Follow the [regional transfer protocol](docs/submission/REGIONAL_TRANSFER_PROTOCOL.md) to export with NASA Earthdata or Earth Engine and score the first new region.
- Full documentation: [ONE_PAGE_RESULTS.md](docs/submission/ONE_PAGE_RESULTS.md) · [PILOT_STUDY_PROTOCOL.md](docs/submission/PILOT_STUDY_PROTOCOL.md) · [DEMO_SCRIPT.md](docs/submission/DEMO_SCRIPT.md) · [IEEE_NOMINATION_CHECKLIST.md](docs/submission/IEEE_NOMINATION_CHECKLIST.md).
