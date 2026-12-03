"""
science/methods/evidence_repair.py — One-observation Evidence Repair experiment
(Plan Section 9D + IEEE submission extension).

Research question:
  "If a land manager can check ONE additional archived overlap week before
   publishing a doubtful seasonal fire-trend claim, which week should they
   check—and can an observation-aware AI selector outperform naive baselines
   under the exact same observation budget and update rule?"

Design guarantees (Section 9D):
  - Pre-reveal allowlist: selectors see ONLY region, ISO week / season phase,
    VIIRS fire rate R_V, and VIIRS usable coverage fraction u_V. Aqua values
    (D_aqua, O_aqua, R_aqua) are strictly withheld until a candidate is chosen.
  - Algebraic novelty / futility audit: explicitly computes top-1 agreement and
    Spearman rank correlation between the AI selector and highest-activity,
    least-covered, and raw uncertainty selectors.
  - Fair competition: identical budget (1 week) and identical frozen Gaussian-
    likelihood update rule + model-inadequacy test for every selector.
  - Model inadequacy: if the revealed Aqua rate contradicts ALL represented
    scenarios beyond z_inadequacy * sigma_hat, returns status="inconsistent"
    and withholds direction instead of forcing a winner.
  - Strictly excludes sealed 2020-2021 observations.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from typing import Any, Mapping, Sequence

import numpy as np

from science.methods.residual_ai import PairedObservation, predict_from_spec
from science.methods.stage_a_real import SEALED_YEARS


@dataclass(frozen=True)
class CandidateWeekPublic:
    """Pre-reveal allowlisted metadata visible to every selector."""

    candidate_id: str
    region_id: str
    year: int
    period_label: str
    season_phase: float
    viirs_r: float
    viirs_usable_fraction: float
    viirs_d: int
    viirs_o: int


@dataclass(frozen=True)
class CandidateWeekHidden:
    """Withheld Aqua outcome revealed ONLY after selection."""

    candidate_id: str
    aqua_r: float
    aqua_d: int
    aqua_o: int


@dataclass(frozen=True)
class TargetComparisonCase:
    """One target sensor-switch case evaluated before and after evidence reveal."""

    case_id: str
    region_id: str
    region_name: str
    year: int
    month: int
    period_label: str
    season_phase: float
    aqua_r_baseline: float
    viirs_r_target: float
    viirs_usable_fraction: float
    aqua_r_target: float | None         # scoring-only; never read by selectors
    practical_margin_tau: float
    viirs_d: int
    viirs_o: int
    aqua_d_baseline: int
    aqua_o_baseline: int
    aqua_d_target: int | None
    aqua_o_target: int | None
    baseline_label: str = "2016-2018 Aqua same-month"


def split_candidate_pool(
    observations: Sequence[PairedObservation],
) -> tuple[list[CandidateWeekPublic], dict[str, CandidateWeekHidden]]:
    """Separate pre-reveal metadata from withheld Aqua ground truth."""
    public: list[CandidateWeekPublic] = []
    hidden: dict[str, CandidateWeekHidden] = {}
    for o in observations:
        if o.year in SEALED_YEARS:
            raise RuntimeError(f"Sealed year {o.year} cannot enter Evidence Repair candidate pool.")
        cid = f"{o.region_id}:{o.period_label}"
        public.append(
            CandidateWeekPublic(
                candidate_id=cid,
                region_id=o.region_id,
                year=o.year,
                period_label=o.period_label,
                season_phase=o.season_phase,
                viirs_r=o.viirs_r,
                viirs_usable_fraction=o.viirs_usable_fraction,
                viirs_d=o.viirs_d,
                viirs_o=o.viirs_o,
            )
        )
        hidden[cid] = CandidateWeekHidden(
            candidate_id=cid,
            aqua_r=o.aqua_r,
            aqua_d=o.aqua_d,
            aqua_o=o.aqua_o,
        )
    return public, hidden


def scenario_predictions(
    viirs_r: float,
    viirs_usable_fraction: float,
    season_phase: float,
    stage_a_variants: Mapping[str, float],
    residual_model_spec: Mapping[str, Any],
) -> tuple[dict[str, float], float]:
    """
    Evaluate the represented competing scenarios on a single observation using
    strictly pre-reveal predictors.

    Returns (predictions_by_scenario, sigma_hat).
    Scenarios:
      - stage_a_full : full-training regional scalar a_H
      - stage_a_min  : lowest leave-one-year-out regional scalar
      - stage_a_max  : highest leave-one-year-out regional scalar
      - residual_ai  : season- and coverage-aware Ridge residual model
    """
    loyo_vals = [float(v) for k, v in stage_a_variants.items() if k != "full_training"]
    full_a = float(stage_a_variants["full_training"])
    min_a = min(loyo_vals) if loyo_vals else full_a
    max_a = max(loyo_vals) if loyo_vals else full_a

    ai_rate, _delta, sigma_hat = predict_from_spec(
        residual_model_spec,
        viirs_r=viirs_r,
        viirs_usable_fraction=viirs_usable_fraction,
        season_phase=season_phase,
        ablate_residual=False,
    )
    preds = {
        "stage_a_full": full_a * float(viirs_r),
        "stage_a_min": min_a * float(viirs_r),
        "stage_a_max": max_a * float(viirs_r),
        "residual_ai": ai_rate,
    }
    return preds, sigma_hat


def seasonal_kernel(phase_a: float, phase_b: float) -> float:
    """Smooth circular seasonal relevance in [0.25, 1.0]."""
    diff = 2.0 * math.pi * (float(phase_a) - float(phase_b))
    return 0.25 + 0.75 * 0.5 * (1.0 + math.cos(diff))


def score_candidates_for_case(
    target_case: TargetComparisonCase,
    pool_public: Sequence[CandidateWeekPublic],
    stage_a_variants: Mapping[str, float],
    residual_model_spec: Mapping[str, Any],
) -> list[dict[str, Any]]:
    """
    Score every eligible candidate week under all deterministic selectors using
    ONLY pre-reveal allowlisted fields.
    """
    scored: list[dict[str, Any]] = []
    for cand in pool_public:
        preds, sigma_hat = scenario_predictions(
            viirs_r=cand.viirs_r,
            viirs_usable_fraction=cand.viirs_usable_fraction,
            season_phase=cand.season_phase,
            stage_a_variants=stage_a_variants,
            residual_model_spec=residual_model_spec,
        )
        vals = list(preds.values())
        spread = max(vals) - min(vals)
        ai_vs_scalar = abs(preds["residual_ai"] - preds["stage_a_full"])
        k_season = seasonal_kernel(cand.season_phase, target_case.season_phase)
        # Observation-aware separation-to-noise score weighted by seasonal alignment
        ai_score = k_season * (max(spread, ai_vs_scalar) / (sigma_hat + 1e-6))

        scored.append({
            "candidate_id": cand.candidate_id,
            "period_label": cand.period_label,
            "season_phase": round(cand.season_phase, 4),
            "viirs_r": round(cand.viirs_r, 6),
            "viirs_usable_fraction": round(cand.viirs_usable_fraction, 4),
            "viirs_d": cand.viirs_d,
            "viirs_o": cand.viirs_o,
            "scenario_predictions": {k: round(v, 6) for k, v in preds.items()},
            "sigma_hat": round(sigma_hat, 6),
            "seasonal_relevance": round(k_season, 4),
            "scores": {
                "ai_evidence_repair": round(ai_score, 6),
                "highest_activity": round(cand.viirs_r, 6),
                "least_covered": round(1.0 - cand.viirs_usable_fraction, 6),
                "uncertainty_aware": round(spread, 6),
            },
        })
    return scored


def _direction_from_effect(effect: float, tau: float) -> int:
    if effect > tau:
        return 1
    if effect < -tau:
        return -1
    return 0


def apply_frozen_update_rule(
    target_case: TargetComparisonCase,
    selected_candidate: CandidateWeekPublic | None,
    revealed_hidden: CandidateWeekHidden | None,
    stage_a_variants: Mapping[str, float],
    residual_model_spec: Mapping[str, Any],
    *,
    z_inadequacy: float = 2.5,
    abstention_z: float = 0.75,
) -> dict[str, Any]:
    """
    Apply the IDENTICAL frozen evidence-update rule to any selector's chosen
    observation (or no observation when selected_candidate is None).

    Returns updated Aqua-scale target estimate, posterior scenario weights,
    after-reveal status (resolved_within_tested_set / still_ambiguous /
    inconsistent), and predicted direction (+1, -1, or None for abstention).
    """
    target_preds, target_sigma = scenario_predictions(
        viirs_r=target_case.viirs_r_target,
        viirs_usable_fraction=target_case.viirs_usable_fraction,
        season_phase=target_case.season_phase,
        stage_a_variants=stage_a_variants,
        residual_model_spec=residual_model_spec,
    )
    scenario_names = sorted(target_preds.keys())

    # Before-reveal uniform scenario weights
    if selected_candidate is None or revealed_hidden is None:
        weights = {k: 1.0 / len(scenario_names) for k in scenario_names}
        min_z = None
        inconsistent = False
        cand_discrepancies: dict[str, float] = {}
        revealed_rate = None
        cand_sigma = None
    else:
        cand_preds, cand_sigma = scenario_predictions(
            viirs_r=selected_candidate.viirs_r,
            viirs_usable_fraction=selected_candidate.viirs_usable_fraction,
            season_phase=selected_candidate.season_phase,
            stage_a_variants=stage_a_variants,
            residual_model_spec=residual_model_spec,
        )
        revealed_rate = float(revealed_hidden.aqua_r)
        z_scores = {
            k: abs(revealed_rate - cand_preds[k]) / max(cand_sigma, 1e-6)
            for k in scenario_names
        }
        cand_discrepancies = {k: round(v, 4) for k, v in z_scores.items()}
        min_z = min(z_scores.values())
        inconsistent = min_z > z_inadequacy

        # Numerically stable Gaussian likelihood update
        shifted = {k: -0.5 * (z_scores[k] ** 2 - min_z ** 2) for k in scenario_names}
        raw_w = {k: math.exp(max(-50.0, shifted[k])) for k in scenario_names}
        total_w = sum(raw_w.values())
        weights = {k: raw_w[k] / total_w for k in scenario_names}

    # Combine target predictions with updated scenario weights.
    # No automatic sigma shrinkage: uncertainty decreases ONLY if the revealed
    # observation genuinely narrows between-scenario variance (scenario_var).
    updated_rate = sum(weights[k] * target_preds[k] for k in scenario_names)
    scenario_var = sum(weights[k] * ((target_preds[k] - updated_rate) ** 2) for k in scenario_names)
    eff_sigma = math.sqrt(scenario_var + target_sigma ** 2)
    predicted_effect = updated_rate - target_case.aqua_r_baseline
    gate = target_case.practical_margin_tau + abstention_z * eff_sigma

    if inconsistent:
        status = "inconsistent"
        pred_dir: int | None = None
        is_abstention = True
    elif predicted_effect > gate:
        status = "resolved_within_tested_set"
        pred_dir = 1
        is_abstention = False
    elif predicted_effect < -gate:
        status = "resolved_within_tested_set"
        pred_dir = -1
        is_abstention = False
    else:
        status = "still_ambiguous"
        pred_dir = None
        is_abstention = True

    return {
        "selected_candidate_id": selected_candidate.candidate_id if selected_candidate else None,
        "selected_period_label": selected_candidate.period_label if selected_candidate else None,
        "revealed_aqua_r": round(revealed_rate, 6) if revealed_rate is not None else None,
        "candidate_sigma_hat": round(cand_sigma, 6) if cand_sigma is not None else None,
        "candidate_z_discrepancies": cand_discrepancies,
        "min_discrepancy_z": round(min_z, 4) if min_z is not None else None,
        "posterior_weights": {k: round(v, 4) for k, v in weights.items()},
        "updated_target_rate": round(updated_rate, 6),
        "updated_effect": round(predicted_effect, 6),
        "effective_sigma": round(eff_sigma, 6),
        "decision_gate": round(gate, 6),
        "after_reveal_status": status,
        "predicted_direction": pred_dir,
        "is_abstention": is_abstention,
    }


def _spearman_corr(xs: Sequence[float], ys: Sequence[float]) -> float:
    if len(xs) < 2:
        return 0.0
    rx = _ranks(xs)
    ry = _ranks(ys)
    rx_c = rx - rx.mean()
    ry_c = ry - ry.mean()
    denom = float(np.linalg.norm(rx_c) * np.linalg.norm(ry_c))
    if denom <= 1e-12:
        return 0.0
    return float(np.dot(rx_c, ry_c) / denom)


def _ranks(vals: Sequence[float]) -> np.ndarray:
    arr = np.asarray(vals, dtype=np.float64)
    order = np.argsort(arr, kind="mergesort")
    ranks = np.empty_like(arr)
    ranks[order] = np.arange(len(arr), dtype=np.float64)
    return ranks


def run_evidence_repair_experiment(
    target_cases: Sequence[TargetComparisonCase],
    pools_by_region: Mapping[str, Sequence[PairedObservation]],
    stage_a_variants_by_region: Mapping[str, Mapping[str, float]],
    residual_models_by_region: Mapping[str, Mapping[str, Any]],
    *,
    z_inadequacy: float = 2.5,
    abstention_z: float = 0.75,
    n_random_seeds: int = 25,
) -> dict[str, Any]:
    """
    Run the full one-observation Evidence Repair competition across all
    registered target cases and report:
      - Per-selector aggregate metrics (wrong-direction count, accuracy,
        answer coverage, MAE, model-inconsistency flags, fixes vs regressions)
      - Algebraic novelty/futility check (top-1 agreement & Spearman overlap
        with highest-activity, least-covered, and uncertainty-aware)
      - Per-case interactive records (including top candidates & reveal outcomes)
    """
    selector_names = (
        "no_extra_check",
        "ai_evidence_repair",
        "highest_activity",
        "least_covered",
        "uncertainty_aware",
    )
    split_pools: dict[str, tuple[list[CandidateWeekPublic], dict[str, CandidateWeekHidden]]] = {
        rid: split_candidate_pool(obs) for rid, obs in pools_by_region.items()
    }

    agg: dict[str, dict[str, Any]] = {
        name: {
            "n_cases": 0,
            "n_decisive_ref": 0,
            "n_answered_on_decisive_ref": 0,
            "n_correct": 0,
            "n_wrong": 0,
            "n_abstentions": 0,
            "n_inconsistent": 0,
            "n_changed_nothing": 0,
            "n_fixed_error_or_resolved": 0,
            "n_introduced_error": 0,
            "abs_errors": [],
        }
        for name in selector_names
    }
    random_wrong_counts: list[int] = []
    random_answered_counts: list[int] = []
    random_maes: list[float] = []

    top1_agree = {"highest_activity": 0, "least_covered": 0, "uncertainty_aware": 0}
    spearman_lists: dict[str, list[float]] = {
        "highest_activity": [],
        "least_covered": [],
        "uncertainty_aware": [],
    }
    n_novelty_cases = 0

    case_records: list[dict[str, Any]] = []

    for tc in target_cases:
        rid = tc.region_id
        if rid not in split_pools or rid not in stage_a_variants_by_region or rid not in residual_models_by_region:
            continue
        pool_pub, pool_hid = split_pools[rid]
        if not pool_pub:
            continue
        variants = stage_a_variants_by_region[rid]
        rmodel = residual_models_by_region[rid]
        scored = score_candidates_for_case(tc, pool_pub, variants, rmodel)
        pub_by_id = {c.candidate_id: c for c in pool_pub}

        # Pick top-1 for each deterministic selector (deterministic tie-break by candidate_id)
        chosen_id: dict[str, str | None] = {"no_extra_check": None}
        for sname in ("ai_evidence_repair", "highest_activity", "least_covered", "uncertainty_aware"):
            best = max(scored, key=lambda item: (item["scores"][sname], item["candidate_id"]))
            chosen_id[sname] = best["candidate_id"]

        # Algebraic novelty / futility statistics
        n_novelty_cases += 1
        ai_scores = [item["scores"]["ai_evidence_repair"] for item in scored]
        for cmp_name in ("highest_activity", "least_covered", "uncertainty_aware"):
            if chosen_id["ai_evidence_repair"] == chosen_id[cmp_name]:
                top1_agree[cmp_name] += 1
            cmp_scores = [item["scores"][cmp_name] for item in scored]
            spearman_lists[cmp_name].append(_spearman_corr(ai_scores, cmp_scores))

        # Reference direction (scoring-only)
        ref_effect = (tc.aqua_r_target - tc.aqua_r_baseline) if tc.aqua_r_target is not None else None
        ref_dir = _direction_from_effect(ref_effect, tc.practical_margin_tau) if ref_effect is not None else None

        # Evaluate each deterministic selector using the identical frozen update rule
        outcomes: dict[str, dict[str, Any]] = {}
        for sname in selector_names:
            cid = chosen_id[sname]
            pub_c = pub_by_id[cid] if cid is not None else None
            hid_c = pool_hid[cid] if cid is not None else None
            out = apply_frozen_update_rule(
                tc, pub_c, hid_c, variants, rmodel,
                z_inadequacy=z_inadequacy, abstention_z=abstention_z,
            )
            outcomes[sname] = out

        base_out = outcomes["no_extra_check"]
        for sname in selector_names:
            out = outcomes[sname]
            st = agg[sname]
            st["n_cases"] += 1
            if out["is_abstention"]:
                st["n_abstentions"] += 1
            if out["after_reveal_status"] == "inconsistent":
                st["n_inconsistent"] += 1
            if tc.aqua_r_target is not None:
                st["abs_errors"].append(abs(out["updated_target_rate"] - tc.aqua_r_target))
            if ref_dir is not None and ref_dir != 0:
                st["n_decisive_ref"] += 1
                if not out["is_abstention"] and out["predicted_direction"] is not None:
                    st["n_answered_on_decisive_ref"] += 1
                    if out["predicted_direction"] == ref_dir:
                        st["n_correct"] += 1
                    else:
                        st["n_wrong"] += 1
                if sname != "no_extra_check":
                    if out["predicted_direction"] == base_out["predicted_direction"]:
                        st["n_changed_nothing"] += 1
                    elif out["predicted_direction"] == ref_dir and base_out["predicted_direction"] != ref_dir:
                        st["n_fixed_error_or_resolved"] += 1
                    elif out["predicted_direction"] is not None and out["predicted_direction"] != ref_dir and base_out["predicted_direction"] != out["predicted_direction"]:
                        st["n_introduced_error"] += 1

        # Build compact interactive candidate menu (top 6 diverse candidates for UI reveal)
        ranked_ai = sorted(scored, key=lambda x: x["scores"]["ai_evidence_repair"], reverse=True)
        featured_ids: list[str] = []
        for sname in ("ai_evidence_repair", "highest_activity", "least_covered", "uncertainty_aware"):
            cid = chosen_id[sname]
            if cid and cid not in featured_ids:
                featured_ids.append(cid)
        for item in ranked_ai:
            if len(featured_ids) >= 6:
                break
            if item["candidate_id"] not in featured_ids:
                featured_ids.append(item["candidate_id"])

        interactive_pool = []
        scored_by_id = {x["candidate_id"]: x for x in scored}
        for cid in featured_ids:
            pub_c = pub_by_id[cid]
            hid_c = pool_hid[cid]
            sc_item = scored_by_id[cid]
            reveal_out = apply_frozen_update_rule(
                tc, pub_c, hid_c, variants, rmodel,
                z_inadequacy=z_inadequacy, abstention_z=abstention_z,
            )
            tags = [
                sname for sname in ("ai_evidence_repair", "highest_activity", "least_covered", "uncertainty_aware")
                if chosen_id[sname] == cid
            ]
            interactive_pool.append({
                "candidate_id": cid,
                "period_label": pub_c.period_label,
                "viirs_r": round(pub_c.viirs_r, 6),
                "viirs_usable_fraction": round(pub_c.viirs_usable_fraction, 4),
                "seasonal_relevance": sc_item["seasonal_relevance"],
                "ai_score": sc_item["scores"]["ai_evidence_repair"],
                "selected_by": tags,
                "reveal": reveal_out,
            })

        case_records.append({
            "case_id": tc.case_id,
            "region_id": tc.region_id,
            "region_name": tc.region_name,
            "period_label": tc.period_label,
            "reference_direction": ref_dir,
            "outcomes_by_selector": outcomes,
            "interactive_candidates": interactive_pool,
        })

    # Random baseline over fixed repeated seeds (same budget = 1 week, same update rule)
    for seed in range(n_random_seeds):
        rng = random.Random(1000 + seed)
        wrong = 0
        answered = 0
        aes: list[float] = []
        for tc in target_cases:
            rid = tc.region_id
            if rid not in split_pools or rid not in stage_a_variants_by_region or rid not in residual_models_by_region:
                continue
            pool_pub, pool_hid = split_pools[rid]
            if not pool_pub:
                continue
            pub_c = rng.choice(pool_pub)
            hid_c = pool_hid[pub_c.candidate_id]
            out = apply_frozen_update_rule(
                tc, pub_c, hid_c,
                stage_a_variants_by_region[rid],
                residual_models_by_region[rid],
                z_inadequacy=z_inadequacy,
                abstention_z=abstention_z,
            )
            if tc.aqua_r_target is not None:
                aes.append(abs(out["updated_target_rate"] - tc.aqua_r_target))
                ref_dir = _direction_from_effect(tc.aqua_r_target - tc.aqua_r_baseline, tc.practical_margin_tau)
                if ref_dir != 0 and not out["is_abstention"] and out["predicted_direction"] is not None:
                    answered += 1
                    if out["predicted_direction"] != ref_dir:
                        wrong += 1
        random_wrong_counts.append(wrong)
        random_answered_counts.append(answered)
        if aes:
            random_maes.append(sum(aes) / len(aes))

    summary_by_selector: dict[str, Any] = {}
    for sname, st in agg.items():
        n_ans = st["n_answered_on_decisive_ref"]
        n_dec = st["n_decisive_ref"]
        summary_by_selector[sname] = {
            "n_cases": st["n_cases"],
            "n_decisive_ref": n_dec,
            "n_answered_on_decisive_ref": n_ans,
            "answer_coverage_percent": round(100.0 * n_ans / max(n_dec, 1), 2),
            "correct_direction_count": st["n_correct"],
            "wrong_direction_count": st["n_wrong"],
            "directional_accuracy": round(st["n_correct"] / n_ans, 4) if n_ans > 0 else None,
            "abstention_count": st["n_abstentions"],
            "model_inconsistent_count": st["n_inconsistent"],
            "changed_nothing_count": st["n_changed_nothing"],
            "fixed_or_resolved_count": st["n_fixed_error_or_resolved"],
            "introduced_error_count": st["n_introduced_error"],
            "mean_abs_rate_error": round(sum(st["abs_errors"]) / len(st["abs_errors"]), 6) if st["abs_errors"] else None,
        }

    summary_by_selector["random_mean_25_seeds"] = {
        "n_seeds": n_random_seeds,
        "mean_answered_on_decisive_ref": round(float(np.mean(random_answered_counts)), 2) if random_answered_counts else 0.0,
        "mean_wrong_direction_count": round(float(np.mean(random_wrong_counts)), 2) if random_wrong_counts else 0.0,
        "mean_abs_rate_error": round(float(np.mean(random_maes)), 6) if random_maes else None,
    }

    novelty_audit = {
        "n_cases_checked": n_novelty_cases,
        "top1_agreement_with_ai": {
            k: round(v / max(n_novelty_cases, 1), 4) for k, v in top1_agree.items()
        },
        "mean_spearman_rank_corr_with_ai": {
            k: round(float(np.mean(vals)), 4) if vals else 0.0
            for k, vals in spearman_lists.items()
        },
        "algebraic_non_equivalence_verified": (
            top1_agree["highest_activity"] < n_novelty_cases
            if n_novelty_cases > 0
            else False
        ),
    }

    # Identify strongest comparator by MAE transparently (never hide if another selector wins)
    mae_ranking = sorted(
        [
            (k, float(v["mean_abs_rate_error"]))
            for k, v in summary_by_selector.items()
            if v.get("mean_abs_rate_error") is not None
        ],
        key=lambda item: item[1],
    )
    strongest_mae_selector = mae_ranking[0][0] if mae_ranking else None
    strongest_mae_value = mae_ranking[0][1] if mae_ranking else None

    return {
        "experiment_id": "one-observation-evidence-repair-v2",
        "experiment_status": "open_development_experiment",
        "calibration_pool_disjoint": True,
        "calibration_note": (
            "Residual AI weights and error scale sigma_hat are calibrated strictly on "
            "2016–2018 (leave-one-year-out out-of-fold residuals with sensor factor a_H "
            "recomputed inside each fold). Current fitting does not use 2019 outcomes; "
            "however, 2019 is previously inspected development data (used in a prior release) "
            "and is retained here as the Evidence Repair candidate pool evaluated on 2022–2025 target months."
        ),
        "automatic_sigma_shrinkage": False,
        "budget_weeks_per_case": 1,
        "z_inadequacy_threshold": z_inadequacy,
        "abstention_z_threshold": abstention_z,
        "pre_reveal_allowlist": ["region_id", "period_label", "season_phase", "viirs_r", "viirs_usable_fraction"],
        "withheld_until_reveal": ["aqua_d", "aqua_o", "aqua_r"],
        "strongest_mae_selector": strongest_mae_selector,
        "strongest_mae_value": strongest_mae_value,
        "summary_by_selector": summary_by_selector,
        "algebraic_novelty_audit": novelty_audit,
        "cases": case_records,
    }
