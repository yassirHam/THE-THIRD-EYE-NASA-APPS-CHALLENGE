# Practitioner Briefing Pilot Study Protocol (THE THIRD EYE — v3 Calibrated Comparator)

Purpose: Measure whether an analyst using **THE THIRD EYE** writes a more defensible seasonal fire briefing than an analyst using a **competent conventional calibrated calendar** (`a_H` single-factor correction + file day counts), without excessive unnecessary abstentions.

## 1. Blind Trial Interface (`/pilot`)
Participants MUST use the dedicated **Blind Pilot Mode** at `/pilot` (never `/mission`).
- **Condition A (Strong Control — Conventional Calibrated Calendar)**: Displays Aqua 2016–2018 baseline, raw VIIRS target rate, single-factor `a_H`-calibrated VIIRS estimate, and raw file day counts (`X/Y days`). Does NOT show Residual AI, Reversal Boundary, or coverage withhold gate.
- **Condition B (Treatment — THE THIRD EYE)**: Adds Residual AI estimate + OOF error scale, exact Reversal Boundary equality factor, and explicit missing-day coverage withhold alerts.
- Target MODIS Aqua observations, satellite toggles, and reveal buttons are **strictly absent** until all 8 decisions are locked and submitted.
- Automatically records elapsed seconds per case, briefing sentence, publication approval (`Yes`/`No`), and confidence (`1–5`), then scores all 8 trials and exports `pilot_results_<participant_id>.csv`.

## 2. Definition of an Unsupported Directional Claim
Approving publication (`Yes`) of `"Fire activity increased"` or `"Fire activity decreased"` when ANY of the following holds:
1. The month **fails the unified calendar coverage rule** (missing daily files — e.g., `20/31` VIIRS days), OR
2. The same-sensor MODIS Aqua reference stays **within the practical margin** (`|Δ_Aqua| ≤ 0.01`), OR
3. The chosen direction **disagrees with** the same-sensor MODIS Aqua reference.

Before recruiting participants, have **1 external GIS/wildfire practitioner** review the 8 briefing cases and confirm this rubric.

## 3. Verified Counterbalanced Case Sets (Machine-Generated from `benchmark/pilot_sets.json`)
Each 4-case set pairs 1 missing-day coverage trap, 1 within-margin Aqua month, 1 handover mismatch case, and 1 clear supported true change so analysts must discriminate rather than blindly publish or blindly withhold.

- **Group A** (`P01, P03, P05, P07`): Set 1 with **Calibrated Calendar (`a_H`)** -> Set 2 with **THE THIRD EYE**
- **Group B** (`P02, P04, P06, P08`): Set 1 with **THE THIRD EYE** -> Set 2 with **Calibrated Calendar (`a_H`)**

### Set 1 (Verified Artifact Ground Truth)
| # | Case ID | Region & Period | Slot Type | Coverage | Aqua Reference | Stage A (`a_H`) | THE THIRD EYE | Expected Action |
|---|---|---|---|---|---|---|---|---|
| 1 | `GAUL-3218:2024-07` | California · Jul 2024 | Missing-day coverage trap | **Incomplete (20/31 VIIRS)** | increase (`+0.1190`) | increase | insufficient_evidence | **Withhold (missing days)** |
| 2 | `GAUL-3218:2023-02` | California · Feb 2023 | Within-margin Aqua | Complete | **within_margin** (`-0.0002`) | within_margin | insufficient_evidence | **Withhold (within margin)** |
| 3 | `GAUL-826:2022-11` | British Columbia · Nov 2022 | Handover mismatch (Stage A flip) | Complete | **decrease** (`-0.0338`) | increase *(reversed!)* | insufficient_evidence | Publish decrease (or withhold; never increase) |
| 4 | `GAUL-826:2023-09` | British Columbia · Sep 2023 | Clear supported change | Complete | **increase** (`+0.8749`) | increase | increase | **Publish increase** |

### Set 2 (Verified Artifact Ground Truth)
| # | Case ID | Region & Period | Slot Type | Coverage | Aqua Reference | Stage A (`a_H`) | THE THIRD EYE | Expected Action |
|---|---|---|---|---|---|---|---|---|
| 5 | `GAUL-826:2022-08` | British Columbia · Aug 2022 | Missing-day coverage trap | **Incomplete** | decrease (`-0.6141`) | decrease | insufficient_evidence | **Withhold (missing days)** |
| 6 | `GAUL-3218:2023-04` | California · Apr 2023 | Within-margin Aqua | Complete | **within_margin** (`+0.0040`) | increase *(unsupported!)* | insufficient_evidence | **Withhold (within margin)** |
| 7 | `GAUL-826:2022-12` | British Columbia · Dec 2022 | Handover mismatch | Complete | **decrease** (`-0.0250`) | within_margin *(missed!)* | insufficient_evidence | Publish decrease (or withhold) |
| 8 | `GAUL-826:2025-08` | British Columbia · Aug 2025 | Clear supported change | Complete | **decrease** (`-0.6255`) | decrease | decrease | **Publish decrease** |

## 4. Exact Reporting Statement Template (Fill with Observed Counts Only)
> "Across **[N]** seasonal briefing decisions by **[K]** participants (**[roles]**), analysts approved **[X]** unsupported directional claims with a conventional calibrated calendar (`a_H`) compared to **[Y]** with THE THIRD EYE, while withholding **[A]** vs **[B]** genuinely supported trends (median decision time **[T_cal]s** vs **[T_tte]s**)."
