# THE THIRD EYE — 4-Minute IEEE AI Rising Stars Video Script

Target duration: **3:45 – 4:15**.
Structure: **One supported trend · One 3-view matched-date missing-day proof · One real model failure**, followed by competitor comparison, calibrated-control blind pilot, global city map + Colab pipeline, and one-command replay.

---

## [0:00 – 0:45] Case 1: One Supported Trend (`BC · September 2022`, Paired-Eligible 30/30 Days)
- **On screen**: Open `/mission?view=case` (starts cleanly on `GAUL-826:2022-09`, British Columbia · September 2022).
- **Narration**:
  > "A land manager is writing British Columbia's September 2022 fire briefing. Comparing VIIRS September 2022 against the 2016–2018 MODIS Aqua baseline, the bar actually looks lower. Would you report a decrease, no change, or an increase?"
- **Action**: Click **MODIS / Aqua (Same-sensor check)**. The Period 2 bar jumps cleanly above baseline.
- **Narration**:
  > "Same province. Same 30 complete days. We only switched the satellite. On Aqua, fire activity actually increased—raw VIIRS missed a real trend because switching satellites shifts the scale. Our interpretable Residual AI, trained strictly on 2016–2018 overlap weeks, recovers the increase from VIIRS alone."

## [0:45 – 1:45] Case 2: Flagship 3-View Matched-Date Proof (`CA · July 2024`, 20/31 VIIRS Days)
- **On screen**: Click **`2 · Missing days`** (`GAUL-3218:2024-07`), click **`Hold back`**, and open **`3-View Matched-Date Proof`**.
- **Narration**:
  > "Sometimes the right scientific answer is to refuse a headline—and here we prove why. In California in July 2024, raw VIIRS looks like a drop while Aqua shows a spike. Aqua has all 31 days; VIIRS only has 20. When we restrict Aqua to VIIRS's exact 20 dates—before switching sensors at all—Aqua drops from 0.302 to 0.209. Missing dates alone cause **59.3%** of the apparent drop; sensor difference is **40.7%** (and on common pixels the ratio is 1.43×). Across all 72 complete months, applying that exact 11-day gap flips even same-sensor Aqua 10 times and single-factor Stage A 15 times. THE THIRD EYE's unified coverage gate withholds all 72—zero false verdicts."

## [1:45 – 2:45] Case 3: Real Model Failure (`BC · November 2022`) + Competitor Results
- **On screen**: Click **`3 · Model failure`** (`GAUL-826:2022-11`), open **`What would flip this answer?`**, then switch to **`Results`** (`/mission?view=results`).
- **Narration**:
  > "We also publish where correction fails. In British Columbia in November 2022—a complete 30-day month—Aqua declined, yet single-factor Stage A reversed to increase, and even our Residual AI's point estimate leaned positive by +0.039. Only our 2016–2018 out-of-fold error gate caught the uncertainty and withheld the call."
  > "We also benchmarked a peer-inspired per-month seasonal calibration baseline on the 72 paired-eligible months—keeping 2020–2021 strictly sealed. Seasonal calibration edges our AI slightly in California (0.00672 vs 0.00686), but overfits sparse months in British Columbia (0.02084 vs 0.01145). Pooled across both regions, Residual AI achieves the lowest MAE (0.00909) with 0 reversals and 0 unsupported claims—at an honest coverage cost of 10 withheld decisive trends."

## [2:45 – 4:00] Calibrated-Control Blind Pilot, Zoomable Global Map & Colab Replay
- **On screen**: Show `/pilot` (Condition A: **Calibrated Calendar `a_H`** vs Condition B: **THE THIRD EYE** with Aqua locked), then `/lab` (zoom into **Los Angeles** and jump to **Athens / Tangier** showing the uncalibrated Colab pipeline notice), then **`Reproduce`** (`/mission?view=reproduce`).
- **Narration**:
  > "Our blind pilot at `/pilot` tests whether analysts write more defensible briefings with THE THIRD EYE than with a competent calibrated calendar (`a_H`), including missing-day traps and within-margin months with Aqua strictly locked until submission. In `/lab`, users can zoom from a global view down to individual cities on our interactive Leaflet map—showing California and British Columbia as NASA-verified while any global city links directly to our Google Colab NASA Earthdata notebook so factors are never transferred across regions. Every artifact is SHA-256 verified and reproducible in one command."
