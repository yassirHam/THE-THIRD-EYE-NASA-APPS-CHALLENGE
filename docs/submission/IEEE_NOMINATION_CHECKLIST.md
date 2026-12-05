# IEEE AI Rising Stars Nomination Package Checklist

**Official Deadline**: December 15, 2026 at 11:59 p.m. EST (December 16, 2026 at 5:59 a.m. Casablanca / UTC+1).
**Rubric Weighting**: **40% Originality · 30% Impact · 20% Technical Rigor · 10% Presentation**.
**Eligibility**: Undergraduates or equivalent and graduates within 6 months; up to **4 student nominees** and **2 mentors**.

> **CRITICAL NON-SELF-NOMINATION RULE (DO FIRST):** Self-nominations are **ineligible**. Someone else must submit the official nomination, plus **two endorsements** (including at least **one from outside your institution**).

## Draft 25-Word Award Citation (23 words)
> "For developing interpretable AI that helps analysts assess historical fire trends across satellite changes and identify comparisons with insufficient observational evidence."

## Priority 1 — Human & External Deliverables (Protect First)
- [ ] **External nominator secured** (non-self-nomination submitted via IEEE CS portal).
- [ ] **External endorsement letter** (outside students' current institution — remote-sensing scientist, wildfire analyst, or land-management practitioner).
- [ ] **Second endorsement letter** (faculty / supervisor attesting original student contributions and evaluation rigor).
- [ ] **Practitioner briefing pilot run** (aim for **8 practitioners**, 4 minimum floor, using `/pilot` + `docs/submission/PILOT_STUDY_PROTOCOL.md` + post-pilot 2-sentence blind-reviewable briefing exercise; aggregate with `python benchmark/aggregate_pilot_results.py`).
- [ ] **External 10-minute independent reproduction check** (follow `docs/submission/REPRODUCTION_AUDIT_GUIDE.md` and record verifier log).
- [ ] **4-minute video recording** (California July 2024 1-minute opening -> BC Sep 2022 supported counterexample -> Risk-Coverage & Equal-Budget proof -> Blind Pilot; script in `docs/submission/DEMO_SCRIPT.md`).
- [ ] **Final nominee roster & role attribution** (max 4 student nominees + 2 mentors).

## Priority 2 — Technical & Product Deliverables (Completed)
- [x] **1-Minute California July 2024 Sentence Challenge opening** in `/mission?view=case` (proposed sentence vs. defensible report sentence, 3-click matched-date replay proving `59.3%` date shift, 1-click Evidence Brief `.md` export, plus BC Sep 2022 supported counterexample and BC Nov 2022 honest failure).
- [x] **Risk–Coverage Frontier (`science/methods/risk_coverage.py`, `benchmark/run_risk_coverage.py`)**: plots claims issued vs. incorrect/unsupported claims across thresholds (`41` vs `40` max zero-error claims; AURC `0.00426` vs `0.00496` for `a_H` ablation), rendered live in `/mission?view=results` alongside the frozen sealed `2020–2021` one-shot citation (`-10.3%` MAE, `25/31` vs `26/31` ablation, `0` unsupported).
- [x] **Equal-Budget "One Extra Look" Experiment (`science/methods/masked_repair_benchmark.py`, `benchmark/run_equal_budget_repair.py`)**: 216 equal-budget 1-block reveal trials across 72 complete months × 3 outage masks (96 untouched 2024–2025 trials); honestly reports that `uncertainty_aware_spread` won (`-21.21%` untouched MAE, `-15.32%` pooled MAE, `0` new errors) and ships that rule for archive selection.
- [x] **Extended Blind Pilot (`/pilot`)**: preserves the 8-case counterbalanced trial (`aggregate_pilot_results.py` deduplicates exports, outputs Markdown table + per-participant paired breakdown) and adds a separate unfamiliar 2-sentence briefing exercise with blind-reviewer `.md` rubric export.
- [x] **Long 2002–2025 California & BC Calendar (`/lab`)**: interactive 4-era continuity ribbon (`2002–2011 MODIS-only`, `2012–2019 Overlap`, `2020–2021 Sealed`, `2022–2025 Calibrated Live`) + 1-click per-month Evidence Export (`.md` / `.json`).
- [x] **Sealed 2020–2021 one-shot holdout** (`eval/sealed_2020_2021/`): frozen and never re-tuned (`0` reversals, `0` unsupported, MAE `0.01910`).
- [x] **10-minute independent reproduction guide** (`docs/submission/REPRODUCTION_AUDIT_GUIDE.md`).
