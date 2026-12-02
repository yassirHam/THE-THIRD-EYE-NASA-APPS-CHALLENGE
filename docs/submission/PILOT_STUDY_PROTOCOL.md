# Practitioner Briefing Pilot Study Protocol (THE THIRD EYE)

Purpose: Measure whether THE THIRD EYE reduces unsupported directional fire-trend claims in seasonal briefings without causing excessive unnecessary abstentions (`plan.txt` §4 & Part 2 §3).

## 1. Participants (Target N = 4–8)
Recruit 4–8 participants from:
- GIS analysts / remote sensing specialists
- Wildfire ecologists / forestry or land-management practitioners
- Advanced environmental / geospatial students who prepare technical summaries

Record for each participant (anonymized ID `P01..P08`): role, years of GIS/remote-sensing experience, and whether they have authored seasonal environmental briefings.

## 2. Pre-Pilot Practitioner Review (Before Running Pilot)
Ask **1 external practitioner** (ideally also your external IEEE endorsement letter writer) to:
1. Provide one anonymized example sentence of a seasonal trend claim they have had to evaluate.
2. Confirm what counts as an **unsupported directional claim** (e.g., publishing "fire activity increased/decreased" when Aqua-to-Aqua reference points the opposite way or lies within practical margin $\tau = 0.01$).

## 3. Matched-Case Counterbalanced Design (8 Cases per Participant, 2 Sets of 4)
Each participant evaluates **8 real non-sealed 2022–2025 cases** (never seeing the same case twice):
- **4 cases in Condition A (Raw Calendar Only)**: Participant sees pre-switch Aqua baseline and target VIIRS rate + usable coverage (standard raw handover view).
- **4 cases in Condition B (THE THIRD EYE)**: Participant sees the full Sensor-Switch Mission screen (Residual AI estimate, `Insufficient evidence` flag when triggered, Reversal Boundary scale, and optional 1-observation Evidence Repair reveal).

Counterbalance across participants (`P01, P03, P05, P07` do Set 1 Raw -> Set 2 Third Eye; `P02, P04, P06, P08` do Set 1 Third Eye -> Set 2 Raw):

### Case Set 1 (Matched difficulty: 2 raw-wrong cases, 1 clear true trend, 1 AI-withheld coverage trade-off)
1. `GAUL-3218:2024-07` — California, July 2024 *(Raw wrong)*
2. `GAUL-826:2022-09` — British Columbia, September 2022 *(Raw wrong)*
3. `GAUL-826:2023-08` — British Columbia, August 2023 *(Clear true increase)*
4. `GAUL-3218:2023-10` — California, October 2023 *(Simple a_H right, AI conservatively withheld)*

### Case Set 2 (Matched difficulty: 2 raw-wrong cases, 1 clear true trend, 1 AI-withheld coverage trade-off)
5. `GAUL-3218:2024-06` — California, June 2024 *(Raw wrong)*
6. `GAUL-826:2024-01` — British Columbia, January 2024 *(Raw wrong)*
7. `GAUL-3218:2025-07` — California, July 2025 *(Clear true trend)*
8. `GAUL-3218:2023-11` — California, November 2023 *(Simple a_H right, AI conservatively withheld)*

*(All 8 case IDs verified against `benchmark/cases_open_dev_applicability.json`.)*

## 4. Per-Case Participant Prompt
For each case, present the seasonal briefing draft sentence and ask the participant to record:
1. **Selected briefing sentence**:
   - `[ ]` "Fire activity **increased** compared to the 2016–2018 baseline."
   - `[ ]` "Fire activity **decreased** compared to the 2016–2018 baseline."
   - `[ ]` "**Insufficient evidence** to report a directional change across the satellite switch."
2. **Publish decision**: Would you approve this sentence for a public seasonal briefing? (`Yes` / `No`)
3. **Confidence**: `1 (Low)` to `5 (High)`
4. **Elapsed time**: Seconds from opening the case to final decision (include time inspecting reversal / Evidence Repair).

## 5. Exact Scoring Metrics & Reporting Template
Score every participant decision against the withheld Aqua-to-Aqua same-sensor reference (`reference_aqua_to_aqua.label`):
1. **Unsupported directional claims approved for publication**: Participant chose `increase` or `decrease` AND approved publication when Aqua-to-Aqua reference was the opposite direction or `within_margin`.
2. **Supported claims unnecessarily withheld**: Participant chose `insufficient_evidence` (or refused publication) when Aqua-to-Aqua reference was a clear `increase` or `decrease`.
3. **Median time to decision (seconds)** in Condition A vs Condition B.

### Impact Statement Template (Fill with Exact Observed Counts Only)
> "Across **[N]** seasonal briefing decisions by **[K]** participants (**[roles]**), analysts approved **[X]** unsupported directional claims with the raw handover calendar compared to **[Y]** with THE THIRD EYE, while withholding **[A]** vs **[B]** supported claims (median decision time **[T_raw]s** vs **[T_tte]s**). This small pilot measures decision quality on matched California and British Columbia historical cases and does not generalize without broader field evaluation."

## 6. CSV Log Header (`pilot_results.csv`)
```csv
participant_id,role,years_exp,order_group,case_id,condition,chosen_direction,approved_publish,confidence_1_5,seconds_elapsed,aqua_reference_direction,is_unsupported_claim,is_supported_withheld,notes
```
