# Practitioner Briefing Pilot Study Protocol (THE THIRD EYE — v4 Calibrated Comparator)

Purpose: Measure whether an analyst using **THE THIRD EYE** writes a more defensible seasonal fire briefing than an analyst using a **competent conventional calibrated calendar** (`a_H` single-factor correction + target-month sensor file counts), without excessive unnecessary abstentions.

## 1. Blind Trial Interface (`/pilot`)
Participants MUST use the dedicated **Blind Pilot Mode** at `/pilot` (never `/mission`).
- **Condition A (Strong Control — Conventional Calibrated Calendar)**: Displays Aqua 2016–2018 baseline, raw VIIRS target rate, single-factor `a_H`-calibrated VIIRS estimate, and **both sensors' target-month file counts** (`VIIRS X/Y days · Aqua Z/Y days`). Does NOT show Residual AI, Reversal Boundary, or coverage withhold gate.
- **Condition B (Treatment — THE THIRD EYE)**: Displays the same **both sensors' target-month file counts** plus Residual AI estimate + 2016–2018 OOF error scale, exact Reversal Boundary equality factor, and explicit missing-day coverage withhold alerts.
- **No answer-pattern leakage**: Participant-facing setup text omits case-type counts and ordering hints. Cases are shuffled independently within Set 1 and Set 2 using a recorded protocol seed (`20261203` in `benchmark/pilot_sets.json`) and a recorded per-participant deterministic session seed in `/pilot` (ensuring Set 2 never repeats Set 1's slot sequence).
- Target MODIS Aqua fire rates, satellite toggles, and reveal buttons are **strictly absent** until all 8 decisions are locked and submitted.
- Automatically records `protocol_shuffle_seed`, `session_shuffle_seed`, `trial_index`, `set_id`, both sensors' target-month file counts, elapsed seconds per case, briefing sentence, publication approval (`Yes`/`No`), and confidence (`1–5`), then scores all 8 trials and exports `pilot_results_<participant_id>.csv`.

## 2. Definition of an Unsupported Directional Claim
Approving publication (`Yes`) of `"Fire activity increased"` or `"Fire activity decreased"` when ANY of the following holds:
1. The month **fails the unified calendar coverage rule** (missing daily files — e.g., `20/31` VIIRS days), OR
2. The same-sensor MODIS Aqua reference stays **within the practical margin** (`|Δ_Aqua| ≤ 0.01`), OR
3. The chosen direction **disagrees with** the same-sensor MODIS Aqua reference.

Before recruiting participants, have **1 external GIS/wildfire practitioner** review the 8 briefing cases and confirm this rubric.

## 3. Verified Counterbalanced Case Sets (Machine-Generated from `benchmark/pilot_sets.json`, `shuffle_seed = 20261203`)
Each 4-case set pairs 1 missing-day coverage trap, 1 within-margin Aqua month, 1 handover mismatch case, and 1 clear supported true change (researcher key only — NOT disclosed to participants). Within each set, presentation order is shuffled independently with recorded seed `20261203` (and re-shuffled per participant with a recorded session seed in `/pilot`).

- **Group A** (`P01, P03, P05, P07`): Set 1 with **Calibrated Calendar (`a_H`)** -> Set 2 with **THE THIRD EYE**
- **Group B** (`P02, P04, P06, P08`): Set 1 with **THE THIRD EYE** -> Set 2 with **Calibrated Calendar (`a_H`)**

### Set 1 (Shuffled Order in `benchmark/pilot_sets.json`, `shuffle_seed = 20261203`)
| # | Case ID | Region & Period | Slot Type (Key Only) | File Coverage (VIIRS / Aqua) | Aqua Reference | Stage A (`a_H`) | THE THIRD EYE | Expected Action |
|---|---|---|---|---|---|---|---|---|
| 1 | `GAUL-826:2023-09` | British Columbia · Sep 2023 | Clear supported change | Complete (`30/30` · `30/30`) | **increase** (`+0.8749`) | increase | increase | **Publish increase** |
| 2 | `GAUL-826:2022-11` | British Columbia · Nov 2022 | Handover mismatch (Stage A flip) | Complete (`30/30` · `30/30`) | **decrease** (`-0.0338`) | increase *(reversed!)* | insufficient_evidence | Publish decrease (or withhold; never increase) |
| 3 | `GAUL-3218:2024-07` | California · Jul 2024 | Missing-day coverage trap | **Incomplete (`20/31` · `31/31`)** | increase (`+0.1190`) | increase | insufficient_evidence | **Withhold (missing days)** |
| 4 | `GAUL-3218:2023-02` | California · Feb 2023 | Within-margin Aqua | Complete (`28/28` · `28/28`) | **within_margin** (`-0.0002`) | within_margin | insufficient_evidence | **Withhold (within margin)** |

### Set 2 (Shuffled Order in `benchmark/pilot_sets.json`, `shuffle_seed = 20261203`)
| # | Case ID | Region & Period | Slot Type (Key Only) | File Coverage (VIIRS / Aqua) | Aqua Reference | Stage A (`a_H`) | THE THIRD EYE | Expected Action |
|---|---|---|---|---|---|---|---|---|
| 5 | `GAUL-826:2022-08` | British Columbia · Aug 2022 | Missing-day coverage trap | **Incomplete (`21/31` · `31/31`)** | decrease (`-0.6141`) | decrease | insufficient_evidence | **Withhold (missing days)** |
| 6 | `GAUL-826:2025-08` | British Columbia · Aug 2025 | Clear supported change | Complete (`31/31` · `31/31`) | **decrease** (`-0.6255`) | decrease | decrease | **Publish decrease** |
| 7 | `GAUL-3218:2023-04` | California · Apr 2023 | Within-margin Aqua | Complete (`30/30` · `30/30`) | **within_margin** (`+0.0040`) | increase *(unsupported!)* | insufficient_evidence | **Withhold (within margin)** |
| 8 | `GAUL-826:2022-12` | British Columbia · Dec 2022 | Handover mismatch | Complete (`31/31` · `31/31`) | **decrease** (`-0.0250`) | within_margin *(missed!)* | insufficient_evidence | Publish decrease (or withhold) |

## 4. Exact Reporting Statement Template (Fill with Observed Counts Only)
> "Across **[N]** seasonal briefing decisions by **[K]** participants (**[roles]**), analysts approved **[X]** unsupported directional claims with a conventional calibrated calendar (`a_H`) compared to **[Y]** with THE THIRD EYE, while withholding **[A]** vs **[B]** genuinely supported trends (median decision time **[T_cal]s** vs **[T_tte]s**)."

## 5. Optional Post-Pilot Briefing Writing Exercise & Blind External Rubric (Step 9)
After locking all 8 counterbalanced decisions—and **before** unlocking MODIS Aqua ground-truth answers—`/pilot` presents one separate unfamiliar month (`GAUL-3218:2024-08`, California August 2024, strictly outside the 8 pilot cases and California July 2024) using the participant's second-set tool condition. Participants write a 2-sentence land-manager briefing and record which evidence items they cited.

The completion screen exports **two separate files** so the blind packet is immediately ready to send:
- `briefing_blind_packet_<anonCode>.md`: contains **only** the Blind Review ID, case period, participant background, two-sentence briefing, cited evidence, and 3-criterion binary (`0/1`) rubric — with **zero** participant ID, assigned tool/condition, or Aqua reference answer.
- `briefing_researcher_key_<anonCode>_<participant_id>.json`: researcher-only unblinding key (`blind_review_id`, `participant_id`, `order_group`, `assigned_condition`, `aqua_reference_label`) kept strictly separate from the external reviewer.

External reviewer 3-criterion rubric:
1. **Direction defensible** — does the stated trend or withhold decision match the actual evidence?
2. **Uncertainty explained** — does the briefing explain sensor-switch or coverage limits clearly?
3. **Traceable to source** — are NASA satellite products, file counts, or baseline windows cited accurately?

Aggregate completed participant CSVs (validating every participant's exact 8 registered `case_id`s, `set_id`, `order_group`, and counterbalanced condition assignments against `benchmark/pilot_sets.json`) with:
```bash
python benchmark/aggregate_pilot_results.py --dir <pilot_csv_dir>
```
