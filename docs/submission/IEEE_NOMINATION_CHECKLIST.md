# IEEE AI Rising Stars Nomination Package Checklist

**Official Deadline**: December 15, 2026 at 11:59 p.m. EST (December 16, 2026 at 5:59 a.m. Casablanca / UTC+1).
**Eligibility**: Undergraduates or equivalent and graduates within 6 months; up to **4 student nominees** and **2 mentors**.

## Draft 25-Word Award Citation (23 words)
> "For developing interpretable AI that helps analysts assess historical fire trends across satellite changes and identify comparisons with insufficient observational evidence."

## Technical Deliverables Status
- [x] Evaluation arithmetic bug fixed (`eval/baselines.py`, `eval/run_eval.py`) with numerical (`10 -> 8` vs `9`), target-isolation, missing-baseline, and multi-block Baseline C regression tests.
- [x] Interpretable Ridge residual AI model trained and LOYO OOF-calibrated strictly on `2016–2018` (with sensor factor `a_H` recomputed inside each fold; `2019` previously inspected development data excluded from current fit), with exact residual-removed ablation (`science/methods/residual_ai.py`).
- [x] Counterfactual reversal boundary engine (`science/methods/reversal.py`, "What would reverse this conclusion?").
- [x] One-Observation Evidence Repair experiment + algebraic non-equivalence audit (`science/methods/evidence_repair.py`).
- [x] Populated Contract 1.6.0 California & British Columbia production bundle (`entries=5`, `replay_manifests=5`, `stage_a_replay=reproduced`, 82 KB gzipped).
- [x] Interactive Judge Mission UI (`/mission`) with 1-click satellite switch, Reversal Scale, Evidence Repair, Deterministic Briefing Claim Checker, All Results, Failures, and Reproduce views + enhanced Blue Marble interactive map (`/lab` & `/mission`).
- [x] Standalone reproducible public benchmark (`benchmark/run_benchmark.py`).
- [x] **Sealed 2020–2021 holdout run** (completed one-shot via `notebooks/THE_THIRD_EYE_Sealed_2020_2021_Holdout_Colab.ipynb` + `eval/run_eval.py`; summaries in `eval/sealed_2020_2021/`: Residual AI `25/31` decisive correct, `0` reversals, `0` missed, `0` unsupported vs `4` unsupported for Stage A audit; all-46 MAE `0.01910` vs `0.02128` `a_H`).
- [ ] **Practitioner briefing pilot** (4–8 participants using `docs/submission/PILOT_STUDY_PROTOCOL.md`).
- [ ] **External endorsement letter** (outside students' current institution — remote-sensing scientist, environmental analyst, or land-management practitioner).
- [ ] **Faculty / supervisor endorsement letter** (attesting original student contributions and evaluation rigor).
- [ ] **4-minute video recording** (following `docs/submission/DEMO_SCRIPT.md`).
- [ ] **Final nominee roster & role attribution** (max 4 student nominees + 2 mentors; map the repo's 5 role labels accurately).
