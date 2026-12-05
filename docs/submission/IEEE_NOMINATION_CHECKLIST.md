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
- [x] **Risk–Coverage Frontier (`science/methods/risk_coverage.py`, `benchmark/run_risk_coverage.py`)**: plots claims issued vs. incorrect/unsupported claims across thresholds and explicitly shows the strongest simple competitors alongside Residual AI (`42` seasonal competitor, `42` margin-gated raw handover, `41` Residual AI, `40` `a_H` ablation at zero errors; AURC `0.00426` vs `0.00496` against `a_H` ablation), rendered live in `/mission?view=results` alongside the frozen sealed `2020–2021` one-shot citation (`-10.3%` MAE `0.01910` vs `0.02128`, `25/31` vs `26/31` ablation, `0` unsupported).
- [x] **Equal-Budget "One Extra Look" Experiment (`science/methods/masked_repair_benchmark.py`, `benchmark/run_equal_budget_repair.py`)**: 216 equal-budget 1-block reveal trials across 72 complete months × 3 outage masks on previously examined `2022–2025` open years (96 trials in `2024–2025`; NOT an independent holdout), explicitly counting both recovered and lost correct claims before vs. after using one shared full-precision scorer; `uncertainty_aware_spread` is the best method in our archive benchmark (`2024–2025`: `47->50` correct, `+3/-0`, net `+3.0`, `-21.21%` MAE; pooled `2022–2025`: `105->111` correct, `+8/-2`, errors `3->1`, net `+8.0`, `-15.32%` MAE). Precisely separates September 2025 (all 3 recovered trials; any block recovers `decrease`) from **California, June 2025** (lead interactive replay in `/mission?view=results#replay-3day-gap`: June 16–18 preserves `decrease`, whereas June 10–12 withdraws it), clearly distinguished from the separate 2019 calibration-week drawer.
- [x] **Extended Blind Pilot (`/pilot`)**: preserves the 8-case counterbalanced trial (`aggregate_pilot_results.py` strictly validates every participant's `case_id`s, `set_id`, `order_group`, and counterbalanced condition assignments against `benchmark/pilot_sets.json`, deduplicates identical exports, and outputs Markdown table + per-participant paired breakdown) and adds a separate unfamiliar 2-sentence briefing exercise exporting a clean send-ready `briefing_blind_packet_<id>.md` (zero participant ID/tool/answer) separately from `briefing_researcher_key_<id>.json`.
- [x] **Long 2002–2025 California Historical Calendar (`/lab`)**: interactive 282-month California record (`July 2002 – December 2025`) separating `2002–2011 MODIS-only` (`114` months), `2012–2019 Overlap/Calibration`, `2020–2021 Sealed` (`24` months, values withheld), and `2022–2025 Calibrated Live`, with 1-click per-month Evidence Export (`.md` / `.json`) (British Columbia is covered in the dual-sensor `2016–2025` benchmark and workbench).
- [x] **Sealed 2020–2021 one-shot holdout** (`eval/sealed_2020_2021/`): frozen and never re-tuned (`0` reversals, `0` unsupported, MAE `0.01910`).
- [x] **10-minute independent reproduction guide** (`docs/submission/REPRODUCTION_AUDIT_GUIDE.md`).
