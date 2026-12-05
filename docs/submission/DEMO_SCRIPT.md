# THE THIRD EYE — 4-Minute IEEE AI Rising Stars Video Script

Target duration: **3:45 – 4:15**.
Structure: **1-Minute California July 2024 Sentence Challenge · Supported BC Counterexample · Risk–Coverage & Equal-Budget Proof · Blind Pilot & Long 2002–2025 Calendar**.

---

## [0:00 – 1:00] Unforgettable First Minute: California, July 2024 (`GAUL-3218:2024-07`)
- **On screen**: Open `/mission?view=case` (opens directly on **California, July 2024** with draft sentence `"California fire activity decreased in July 2024."`).
- **Narration**:
  > "You're preparing California's seasonal fire briefing. The new NASA satellite record suggests fire activity fell in July 2024. Would you publish that sentence?"
- **Action**: Click **`Not enough proof`** (or choose a call), then step through the 3 inline clicks:
  1. **Different days observed**: Aqua had `31/31` days; VIIRS had only `20/31` days.
  2. **Replay on the exact same 20 days (same satellite!)**: Aqua drops from `0.3022` to `0.2093` — **59.3% of the entire apparent drop came from missing dates alone before even switching satellites.**
  3. **Defensible briefing sentence + Export**: Copy/export *"The July 2024 California records cover different days, so this comparison does not support reporting a decrease in fire activity"* with dates and sources attached.

## [1:00 – 1:45] Counterexample Where Publishing IS Justified (`BC · Sep 2022`) + Real Failure (`BC · Nov 2022`)
- **On screen**: Click **`Case 2 · Supported`** (`GAUL-826:2022-09`), click **`MODIS Aqua · Same-sensor check`**.
- **Narration**:
  > "Now compare a case where publishing IS justified. In British Columbia in September 2022, both satellites captured all 30 days. Raw VIIRS looks lower than the earlier baseline, yet flipping to Aqua reveals fire actually rose. Our Residual AI recovers that increase from VIIRS alone and produces a report-ready sentence."
- **Action**: Click **`Case 3 · Honest limit`** (`GAUL-826:2022-11`), show the single-factor reversal caught by the OOF error gate.

## [1:45 – 2:55] Skeptical Judge Proof: Risk–Coverage, Sealed 2020–2021 Holdout & Equal-Budget Repair
- **On screen**: Switch to **`Overall score`** (`/mission?view=results`), scroll to **Section 4 (Risk–Coverage Frontier + Sealed Holdout)** and **Section 5 (Equal-Budget 1 Extra Look)**.
- **Narration**:
  > "A skeptical judge should ask: could a simple rule do this just as well? On the open threshold sweep, Residual AI reaches 41 zero-error claims vs. 40 with the learned correction removed, while thresholded seasonal and raw baselines each reach 42—at the cost of much worse continuous rate error. On our frozen one-shot 2020–2021 sealed holdout, removing the learned correction still got 26/31 right vs. 25/31 for full AI, both with zero unsupported claims—while the learned correction cut rate MAE by 10.3% (0.01910 vs. 0.02128). Together, that shows exactly where the complexity earned its place."
  > "We also ran an equal-budget archive-check comparison on previously examined 2022–2025 years: hide 9 days, give every method one 3-day block to inspect, and count both recovered and lost correct claims. Simple uncertainty spread was the best method in our archive benchmark (47 to 50 correct on 2024–2025, 105 to 111 pooled). To be completely transparent: the three recovered 2024–2025 trials all come from California September 2025—showing the value of retrieving more days—while California June 2025 shows why choosing which days matters: revealing June 16–18 preserves the correct decrease verdict, whereas June 10–12 chosen by the AI and highest-activity rules causes withdrawal. Judges can click both options live below the table, while we credit Residual AI strictly for its sealed rate-estimation gain."

## [2:55 – 4:00] Blind Practitioner Pilot, 2002–2025 California Continuity & 10-Minute Replay
- **On screen**: Show `/pilot` (8-case counterbalanced blind trial + post-pilot 2-sentence land-manager briefing exercise), then `/lab` (click `2002–2011 · MODIS-only` era ribbon + `Export month evidence (.md)`), then **`Reproduce`** (`/mission?view=reproduce`).
- **Narration**:
  > "Our blind pilot at `/pilot` tests whether real practitioners approve fewer unsupported claims and write better briefings with THE THIRD EYE than with a conventional calibrated calendar, with Aqua strictly locked until submission. In `/lab`, California's 23-year record from July 2002 through 2025 separates MODIS-only history, overlap years, sealed holdout, and calibrated comparisons—with one-click per-month evidence exports. Any reviewer can reproduce our public benchmarks and verify California July 2024 in ten minutes."
