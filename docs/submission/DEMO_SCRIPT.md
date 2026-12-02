# THE THIRD EYE — 4-Minute IEEE AI Rising Stars Demo Script

Target duration: **3:45 – 4:15** (IEEE allows 3–5 minutes).
Primary screen: Live app running on verified real NASA MODIS/VIIRS California & British Columbia bundle (`/mission` and `/lab`).

---

## [0:00 – 0:30] Hook: Make the Judge Switch Satellites
- **On screen**: Open `/mission?view=case` showing the predeclared demo case **California · July 2024** (`GAUL-3218:2024-07`) on **VIIRS / Suomi NPP (Raw handover)**.
- **Narration**:
  > "Imagine you are a wildfire analyst writing California's July 2024 seasonal briefing. You compare July 2024 against the 2016–2018 Aqua baseline. The chart drops. Would you report a decrease, an increase, or insufficient evidence?"
- **Action**: Click **"MODIS / Aqua (Same-sensor check)"** on the live satellite toggle. The Period 2 bar jumps upward, flipping the apparent direction.
- **Narration**:
  > "Same state. Same dates. We only changed the satellite supplying the second period. What looked like a decrease in fire activity was actually an artifact of switching from MODIS Aqua to Suomi NPP VIIRS."

## [0:30 – 1:30] What the AI Learned & "What Would Reverse This Conclusion?"
- **On screen**: Highlight Panel 2 (**Residual AI model**), click **"Show what the AI learned beyond a_H"**, then scroll to **"What would reverse this conclusion?"**.
- **Narration**:
  > "In 2019 development data, a single regional multiplier closed most of California's gap—from 29.6% below Aqua to 3.7% above—but overshot British Columbia by 14.5%. So we gave AI one explicit, interpretable job: a Ridge regression model trained strictly on 2016–2018 overlap weeks to learn the residual error left by the scalar correction, using only inputs available at briefing time—VIIRS rate, clear-sky usable coverage, and seasonal harmonics. No target Aqua reading ever touches a prediction."
  > "Then we calibrate an error allowance on 2019 development data so the tool explicitly says *insufficient evidence* whenever expected error could reverse the conclusion. And on every case, an analyst can open *What would reverse this conclusion?* to see the exact factor boundaries and how many standard deviations of residual error it would take to flip the sentence they want to publish."

## [1:30 – 2:45] Benchmark, Ablation, One-Observation Evidence Repair & Honest Failures
- **On screen**: Click **"See all results"** (`/mission?view=results`), then **"Inspect a failure"** (`/mission?view=failures`).
- **Narration**:
  > "First, we fixed a direction-arithmetic and target-leakage bug in our evaluation harness and added regression tests. On 96 disjoint 2022–2025 California and British Columbia cases—keeping 2020–2021 strictly sealed—raw handover pointed the wrong way 7 times out of 69 decisive cases. Single-factor correction also missed 7 directions. Residual AI dropped wrong-direction claims to zero at 81.2% answer coverage. Removing the learned residual in an exact ablation drops coverage to 76.8%, increases rate MAE, and breaks bias calibration—proving what the AI itself contributed."
  > "We also tested our signature extension—One-Observation Evidence Repair: if an analyst can inspect one archived 2019 overlap week before publishing, can an observation-aware AI selector beat naive heuristics? We proved our selector is algebraically distinct from picking the highest-activity week—0% top-1 agreement—and it reduced rate error. Honestly, though, simple activity and coverage rules resolved one extra borderline case. And on our *Inspect a failure* tab, judges can open every case where our AI conservatively withheld a real trend that the simpler correction got right."

## [2:45 – 4:00] Practitioner Briefing Pilot, Research Lab & One-Command Replay
- **On screen**: Briefly show the **Briefing Sentence Checker** (typing a sealed 2020 claim to show fail-closed refusal), open `/lab` (interactive CA/BC Blue Marble map & full calendar with sealed 2020–2021 gap), and end on **"Reproduce a result"** (`/mission?view=reproduce`).
- **Narration**:
  > "To measure real-world impact, we designed a matched-case seasonal briefing pilot with GIS and environmental analysts—[insert actual pilot counts once run, or state expert walkthrough scope]—measuring unsupported claims approved versus supported claims withheld."
  > "Every chart carries a case ID, SHA-256 verification in the browser, and a one-command public benchmark script so any judge or student team can challenge our numbers, inspect our failures, and run the sealed 2020–2021 evaluation directly."
