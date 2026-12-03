"""
eval/run_eval.py — Headless evaluation runner for the held-out sensor-switch
experiment (P5-A Lane + IEEE benchmark fix).

USAGE
-----
    python -m eval.run_eval [--out PATH] [--sealed-dir DIR]
    (also supports `python eval/run_eval.py` in a clean checkout)

Reads strictly from $SEALED_EVAL_DIR (never from science/ or pipeline/).
Writes eval_summary.json to --out (default: eval/eval_summary.json).

KEY GUARANTEES:
- Every predictor receives the SAME pre-switch baseline (aqua_r_baseline).
- Target Aqua observations (aqua_d_target, aqua_o_target, ref_value,
  reference_direction) stay exclusively on the scoring side and are NEVER
  passed into prediction arithmetic.
- Missing pre-switch baselines (aqua_o_baseline == 0 or aqua_d_baseline is None)
  produce unavailable predictions and unavailable references (never zero-filled
  or subtracted against target changes).
- Baseline C receives all registered blocks for a region-period together
  (either from explicit per-case block_* arrays or grouped by (region_id, period)).
- Optional frozen residual_model.json in SEALED_EVAL_DIR evaluates Baseline E
  (interpretable residual AI) and its residual-removed ablation alongside A-D.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Support direct script invocation (`python eval/run_eval.py`) in a clean checkout
if __package__ in (None, ""):
    _repo_root = str(Path(__file__).resolve().parents[1])
    if _repo_root not in sys.path:
        sys.path.insert(0, _repo_root)

# Eval-only imports — never science/ or pipeline/
from eval.baselines import (
    _direction_from_effect,
    predict_baseline_a,
    predict_baseline_b,
    predict_baseline_c,
    predict_baseline_d,
    predict_baseline_e_residual_ai,
)
from eval.metrics import (
    CaseResult,
    EvalMetrics,
    MetricResult,
    compute_all_metrics,
    compute_all_predictions_rate_error,
    compute_confusion_breakdown,
    compute_coverage_matched_comparison,
    compute_stratified_metrics,
)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

EVAL_PROTOCOL_VERSION = "P0-held-out-sensor-switch-v1"
DEFAULT_OUT_FILENAME = "eval_summary.json"


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Headless evaluation runner for the held-out sensor-switch experiment."
    )
    parser.add_argument(
        "--out",
        default=None,
        help="Output path for eval_summary.json (default: eval/eval_summary.json).",
    )
    parser.add_argument(
        "--sealed-dir",
        default=None,
        help="Override SEALED_EVAL_DIR environment variable.",
    )
    args = parser.parse_args(argv)

    # --- Resolve sealed data directory ---
    sealed_dir_str = args.sealed_dir or os.environ.get("SEALED_EVAL_DIR")
    if not sealed_dir_str:
        print(
            "ERROR: SEALED_EVAL_DIR is not set.  "
            "Set it to the local path of the sealed holdout directory before running.",
            file=sys.stderr,
        )
        return 2
    sealed_dir = Path(sealed_dir_str)
    if not sealed_dir.is_dir():
        print(
            f"ERROR: SEALED_EVAL_DIR={sealed_dir!r} does not exist or is not a directory.",
            file=sys.stderr,
        )
        return 2

    # --- Resolve output path ---
    out_dir_str = os.environ.get("EVAL_OUT_DIR", "eval")
    out_path = Path(args.out) if args.out else Path(out_dir_str) / DEFAULT_OUT_FILENAME

    artifact_version = os.environ.get(
        "EVAL_ARTIFACT_VERSION",
        f"eval-v2-run-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}",
    )

    # --- Load sealed inputs ---
    print(f"[run_eval] Loading sealed inputs from: {sealed_dir}")
    try:
        raw_cases = _load_json(sealed_dir / "cases.json")
        factor_registry = _load_json(sealed_dir / "factor_registry.json")
        bootstrap_cfg = _load_json(sealed_dir / "bootstrap_config.json")
    except FileNotFoundError as exc:
        print(f"ERROR: Missing sealed input file: {exc}", file=sys.stderr)
        return 2
    except json.JSONDecodeError as exc:
        print(f"ERROR: Malformed JSON in sealed inputs: {exc}", file=sys.stderr)
        return 2

    residual_models: dict[str, Any] | None = None
    residual_path = sealed_dir / "residual_model.json"
    if residual_path.is_file():
        try:
            residual_models = _load_json(residual_path)
        except json.JSONDecodeError as exc:
            print(f"ERROR: Malformed JSON in residual_model.json: {exc}", file=sys.stderr)
            return 2

    _validate_factor_registry(factor_registry)

    # --- Pre-group registered blocks per (region_id, period_key) for Baseline C ---
    block_groups = _group_registered_blocks(raw_cases)

    # --- Build CaseResult lists for each baseline ---
    print(f"[run_eval] Processing {len(raw_cases)} registered cases ...")

    cases_a: list[CaseResult] = []
    cases_b: list[CaseResult] = []
    cases_c: list[CaseResult] = []
    cases_d: list[CaseResult] = []
    cases_e: list[CaseResult] = []
    cases_e_ablation: list[CaseResult] = []
    n_missing_baseline = 0

    for rc in raw_cases:
        cid = rc["case_id"]
        year = int(rc["year"])
        block_id = rc["block_id"]
        region_id = rc["region_id"]
        outage = bool(rc["outage_flag"])
        tau = float(rc["practical_margin_tau"])

        viirs_d = rc.get("viirs_d")
        viirs_o = int(rc["viirs_o"])
        aqua_d_target = rc.get("aqua_d_target")
        aqua_o_target = int(rc["aqua_o_target"])
        aqua_d_baseline = rc.get("aqua_d_baseline")
        aqua_o_baseline = int(rc["aqua_o_baseline"])

        # Compute R values (sums before division; O=0 -> unavailable)
        viirs_r = _safe_r(viirs_d, viirs_o)
        aqua_r_target = _safe_r(aqua_d_target, aqua_o_target)
        aqua_r_baseline = _safe_r(aqua_d_baseline, aqua_o_baseline)

        has_usable_viirs = viirs_o > 0 and viirs_d is not None
        has_usable_baseline = aqua_o_baseline > 0 and aqua_d_baseline is not None
        has_usable_target_ref = aqua_o_target > 0 and aqua_d_target is not None
        if not has_usable_baseline:
            n_missing_baseline += 1

        # Scoring-only Aqua-to-Aqua reference (NEVER used by predictors!)
        has_usable_ref = has_usable_target_ref and has_usable_baseline
        ref_value: float | None = None
        ref_dir: int | None = None
        if has_usable_ref and aqua_r_target is not None and aqua_r_baseline is not None:
            ref_value = aqua_r_target - aqua_r_baseline
            supplied_dir = rc.get("reference_direction")
            ref_dir = (
                int(supplied_dir)
                if supplied_dir is not None
                else _direction_from_effect(ref_value, tau)
            )

        # Resolve region-specific factor variants if factor_registry is nested by region
        region_factors = _resolve_factors_for_region(factor_registry, region_id)
        a_h_full = float(region_factors["full_training"])

        # --- Baseline A (raw handover) ---
        cases_a.append(
            predict_baseline_a(
                viirs_r=viirs_r,
                aqua_r_baseline=aqua_r_baseline,
                has_usable_obs=has_usable_viirs,
                case_id=cid,
                year=year,
                block_id=block_id,
                region_id=region_id,
                reference_value=ref_value,
                reference_direction=ref_dir,
                has_usable_reference=has_usable_ref,
                outage_flag=outage,
                practical_margin_tau=tau,
            )
        )

        # --- Baseline B (point a_H) ---
        cases_b.append(
            predict_baseline_b(
                viirs_r=viirs_r,
                a_h=a_h_full,
                aqua_r_baseline=aqua_r_baseline,
                has_usable_obs=has_usable_viirs,
                case_id=cid,
                year=year,
                block_id=block_id,
                region_id=region_id,
                reference_value=ref_value,
                reference_direction=ref_dir,
                has_usable_reference=has_usable_ref,
                outage_flag=outage,
                practical_margin_tau=tau,
            )
        )

        # --- Baseline C (block-bootstrap over registered blocks together) ---
        bvd, bvo, bad, bao = _resolve_blocks_for_case(rc, block_groups)
        cases_c.append(
            predict_baseline_c(
                block_viirs_d=bvd,
                block_viirs_o=bvo,
                block_aqua_d_baseline=bad,
                block_aqua_o_baseline=bao,
                a_h=a_h_full,
                n_replicates=int(bootstrap_cfg["n_replicates"]),
                confidence_level=float(bootstrap_cfg["confidence_level"]),
                min_independent_blocks=int(bootstrap_cfg["min_independent_blocks"]),
                practical_margin_tau=tau,
                rng_seed=int(bootstrap_cfg["rng_seed"]),
                case_id=cid,
                year=year,
                block_id=block_id,
                region_id=region_id,
                reference_value=ref_value,
                reference_direction=ref_dir,
                has_usable_reference=has_usable_ref,
                outage_flag=outage,
            )
        )

        # --- Baseline D (Stage A finite registered-factor audit) ---
        cases_d.append(
            predict_baseline_d(
                viirs_r=viirs_r,
                factor_variants=region_factors,
                aqua_r_baseline=aqua_r_baseline,
                has_usable_obs=has_usable_viirs,
                practical_margin_tau=tau,
                case_id=cid,
                year=year,
                block_id=block_id,
                region_id=region_id,
                reference_value=ref_value,
                reference_direction=ref_dir,
                has_usable_reference=has_usable_ref,
                outage_flag=outage,
            )
        )

        # --- Optional Baseline E (Interpretable Residual AI + Ablation) ---
        if residual_models is not None:
            model_spec = _resolve_residual_model(residual_models, region_id)
            if model_spec is not None:
                usable_frac = rc.get("viirs_usable_fraction")
                season_phase = rc.get("season_phase")
                cases_e.append(
                    predict_baseline_e_residual_ai(
                        viirs_r=viirs_r,
                        viirs_usable_fraction=usable_frac,
                        season_phase=season_phase,
                        model_spec=model_spec,
                        has_usable_obs=has_usable_viirs,
                        practical_margin_tau=tau,
                        case_id=cid,
                        year=year,
                        block_id=block_id,
                        region_id=region_id,
                        reference_value=ref_value,
                        reference_direction=ref_dir,
                        has_usable_reference=has_usable_ref,
                        outage_flag=outage,
                        aqua_r_baseline=aqua_r_baseline,
                        ablate_residual=False,
                    )
                )
                cases_e_ablation.append(
                    predict_baseline_e_residual_ai(
                        viirs_r=viirs_r,
                        viirs_usable_fraction=usable_frac,
                        season_phase=season_phase,
                        model_spec=model_spec,
                        has_usable_obs=has_usable_viirs,
                        practical_margin_tau=tau,
                        case_id=cid,
                        year=year,
                        block_id=block_id,
                        region_id=region_id,
                        reference_value=ref_value,
                        reference_direction=ref_dir,
                        has_usable_reference=has_usable_ref,
                        outage_flag=outage,
                        aqua_r_baseline=aqua_r_baseline,
                        ablate_residual=True,
                    )
                )

    # --- Compute metrics ---
    metrics_a = compute_all_metrics(cases_a, "baseline_a_raw_handover")
    metrics_b = compute_all_metrics(cases_b, "baseline_b_point_a_h")
    metrics_c = compute_all_metrics(cases_c, "baseline_c_uncertainty_aware")
    metrics_d = compute_all_metrics(cases_d, "baseline_d_stage_a_finite_audit")

    method_cases_map: dict[str, list[CaseResult]] = {
        "baseline_a_raw_handover": cases_a,
        "baseline_b_point_a_h": cases_b,
        "baseline_c_uncertainty_aware": cases_c,
        "baseline_d_stage_a_finite_audit": cases_d,
    }
    extra_metrics: dict[str, tuple[EvalMetrics, list[CaseResult]]] = {}
    if cases_e:
        metrics_e = compute_all_metrics(cases_e, "baseline_e_residual_ai")
        metrics_e_ab = compute_all_metrics(cases_e_ablation, "baseline_e_residual_ablation")
        method_cases_map["baseline_e_residual_ai"] = cases_e
        method_cases_map["baseline_e_residual_ablation"] = cases_e_ablation
        extra_metrics["baseline_e_residual_ai"] = (metrics_e, cases_e)
        extra_metrics["baseline_e_residual_ablation"] = (metrics_e_ab, cases_e_ablation)

    coverage_matched = compute_coverage_matched_comparison(method_cases_map)

    headline = _compute_headline(metrics_a, metrics_b, metrics_c, metrics_d)

    summary = _build_summary(
        artifact_version=artifact_version,
        metrics_a=metrics_a,
        metrics_b=metrics_b,
        metrics_c=metrics_c,
        metrics_d=metrics_d,
        cases_a=cases_a,
        cases_b=cases_b,
        cases_c=cases_c,
        cases_d=cases_d,
        extra_metrics=extra_metrics,
        coverage_matched=coverage_matched,
        headline=headline,
        n_total=len(raw_cases),
        n_missing_baseline=n_missing_baseline,
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(summary, fh, indent=2)
    print(f"[run_eval] eval_summary.json written to: {out_path}")
    _print_headline(headline, metrics_a, metrics_b, metrics_c, metrics_d)
    return 0


# ---------------------------------------------------------------------------
# Block grouping & registry resolution helpers
# ---------------------------------------------------------------------------

def _period_key(rc: dict[str, Any]) -> str:
    if rc.get("period_id") is not None:
        return str(rc["period_id"])
    cid = str(rc["case_id"])
    if ":" in cid:
        return cid.split(":", 1)[1]
    return str(rc["year"])


def _group_registered_blocks(
    raw_cases: list[dict[str, Any]],
) -> dict[tuple[str, str], tuple[list[int | None], list[int], list[int | None], list[int]]]:
    """Group per-block D/O counts by (region_id, period_key) for Baseline C."""
    seen_blocks: dict[tuple[str, str], dict[str, dict[str, Any]]] = {}
    for rc in raw_cases:
        key = (str(rc["region_id"]), _period_key(rc))
        seen_blocks.setdefault(key, {})[str(rc["block_id"])] = rc

    grouped: dict[
        tuple[str, str],
        tuple[list[int | None], list[int], list[int | None], list[int]],
    ] = {}
    for key, block_map in seen_blocks.items():
        bvd: list[int | None] = []
        bvo: list[int] = []
        bad: list[int | None] = []
        bao: list[int] = []
        for bid in sorted(block_map):
            row = block_map[bid]
            bvd.append(row.get("viirs_d"))
            bvo.append(int(row["viirs_o"]))
            bad.append(row.get("aqua_d_baseline"))
            bao.append(int(row["aqua_o_baseline"]))
        grouped[key] = (bvd, bvo, bad, bao)
    return grouped


def _resolve_blocks_for_case(
    rc: dict[str, Any],
    block_groups: dict[
        tuple[str, str],
        tuple[list[int | None], list[int], list[int | None], list[int]],
    ],
) -> tuple[list[int | None], list[int], list[int | None], list[int]]:
    if "block_viirs_d" in rc and "block_viirs_o" in rc:
        return (
            list(rc["block_viirs_d"]),
            [int(x) for x in rc["block_viirs_o"]],
            list(rc["block_aqua_d_baseline"]),
            [int(x) for x in rc["block_aqua_o_baseline"]],
        )
    key = (str(rc["region_id"]), _period_key(rc))
    if key in block_groups:
        return block_groups[key]
    return (
        [rc.get("viirs_d")],
        [int(rc["viirs_o"])],
        [rc.get("aqua_d_baseline")],
        [int(rc["aqua_o_baseline"])],
    )


def _resolve_factors_for_region(
    registry: dict[str, Any], region_id: str
) -> dict[str, float]:
    if "by_region" in registry and isinstance(registry["by_region"], dict):
        if region_id not in registry["by_region"]:
            raise ValueError(
                f"factor_registry.json has no registered factors for region {region_id!r}."
            )
        return {k: float(v) for k, v in registry["by_region"][region_id].items()}
    return {k: float(v) for k, v in registry.items()}


def _resolve_residual_model(
    models: dict[str, Any], region_id: str
) -> dict[str, Any] | None:
    if "by_region" in models and isinstance(models["by_region"], dict):
        return models["by_region"].get(region_id)
    if "a_h" in models:
        return models
    return None


# ---------------------------------------------------------------------------
# Headline metric
# ---------------------------------------------------------------------------

def _compute_headline(
    ma: EvalMetrics, mb: EvalMetrics, mc: EvalMetrics, md: EvalMetrics
) -> dict[str, Any]:
    da = ma.directional_accuracy
    db = mb.directional_accuracy

    n_total = ma.n_total_registered
    test_years = ma.test_years
    regions = ma.region_ids
    blocks = ma.block_ids
    n_blocks = len(blocks)
    n_regions = len(regions)
    n_years = len(test_years)

    def _n_errors(m: MetricResult) -> int | str:
        if m.value is None or m.denominator == 0:
            return "unavailable"
        return m.denominator - (m.numerator or 0)

    def _n_decisive(m: MetricResult) -> int | str:
        return m.denominator if m.denominator > 0 else "unavailable"

    x_a = _n_errors(da)
    n_a = _n_decisive(da)
    y_b = _n_errors(db)
    n_b = _n_decisive(db)
    abstentions_d = md.n_abstentions
    n_total_d = md.n_total_registered

    if isinstance(x_a, int) and isinstance(n_a, int) and n_a > 0:
        raw_error_rate = round(x_a / n_a, 4)
    else:
        raw_error_rate = None

    headline_value = raw_error_rate if raw_error_rate is not None else -1.0
    headline_desc = (
        "Directional error rate for raw sensor handover (Baseline A) in decisive "
        "Aqua-to-Aqua reference cases. "
        f"Raw: {x_a}/{n_a} wrong; "
        f"After a_H correction (B): {y_b}/{n_b} wrong; "
        f"Stage A abstained on {abstentions_d}/{n_total_d} cases. "
        f"N={n_total} registered cases across "
        f"{n_regions} region(s), {n_years} test year(s); "
        f"{n_blocks} block(s), not independent within a region."
    )
    denom_str = (
        f"{n_a} decisive directional cases "
        f"({n_total} total registered; {ma.n_abstentions} abstentions, "
        f"{ma.n_unavailable_reference} unavailable references excluded); "
        f"test years: {', '.join(str(y) for y in test_years)}; "
        f"regions: {', '.join(regions)}; "
        f"{n_blocks} blocks (not independent within a region)"
    )
    return {
        "headline_metric_description": headline_desc,
        "headline_metric_value": headline_value,
        "headline_denominator": denom_str,
        "independent_units": {
            "blocks": n_blocks,
            "regions": n_regions,
            "test_years": n_years,
        },
    }


# ---------------------------------------------------------------------------
# Output builder
# ---------------------------------------------------------------------------

def _build_summary(
    artifact_version: str,
    metrics_a: EvalMetrics,
    metrics_b: EvalMetrics,
    metrics_c: EvalMetrics,
    metrics_d: EvalMetrics,
    cases_a: list[CaseResult],
    cases_b: list[CaseResult],
    cases_c: list[CaseResult],
    cases_d: list[CaseResult],
    extra_metrics: dict[str, tuple[EvalMetrics, list[CaseResult]]],
    coverage_matched: dict[str, Any],
    headline: dict[str, Any],
    n_total: int,
    n_missing_baseline: int,
) -> dict[str, Any]:
    def _metrics_dict(m: EvalMetrics, clist: list[CaseResult]) -> dict[str, Any]:
        strat = compute_stratified_metrics(clist, m.baseline_id)
        confusion = compute_confusion_breakdown(clist)
        all_pred_err = compute_all_predictions_rate_error(clist)
        return {
            "mean_reference_relative_error": m.mae.value,
            "all_predictions_rate_error": all_pred_err,
            "confusion_breakdown": confusion,
            "decision_coverage_percent": round(
                100.0 * m.n_decisive_scoreable / max(m.n_total_registered, 1), 4
            ),
            "abstention_rate_percent": round(
                100.0 * m.n_abstentions / max(m.n_total_registered, 1), 4
            ),
            "wrong_direction_count": m.n_wrong_direction,
            "mae": {
                "value": m.mae.value,
                "denominator": m.mae.denominator,
                "denominator_description": m.mae.denominator_description,
                "undefined_reason": m.mae.undefined_reason,
            },
            "bias": {
                "value": m.bias.value,
                "denominator": m.bias.denominator,
                "denominator_description": m.bias.denominator_description,
                "undefined_reason": m.bias.undefined_reason,
            },
            "overlap": {
                "value": m.overlap.value,
                "denominator": m.overlap.denominator,
                "denominator_description": m.overlap.denominator_description,
                "undefined_reason": m.overlap.undefined_reason,
            },
            "directional_accuracy": {
                "value": m.directional_accuracy.value,
                "numerator": m.directional_accuracy.numerator,
                "denominator": m.directional_accuracy.denominator,
                "denominator_description": m.directional_accuracy.denominator_description,
                "undefined_reason": m.directional_accuracy.undefined_reason,
            },
            "n_total_registered": m.n_total_registered,
            "n_abstentions": m.n_abstentions,
            "n_unavailable_reference": m.n_unavailable_reference,
            "n_unavailable_prediction": m.n_unavailable_prediction,
            "n_outage_flagged": m.n_outage_flagged,
            "n_decisive_scoreable": m.n_decisive_scoreable,
            "test_years": m.test_years,
            "region_ids": m.region_ids,
            "block_ids": m.block_ids,
            "by_region": strat["by_region"],
            "by_year": strat["by_year"],
            "failures_and_notes": m.failures_and_notes,
        }

    all_m = [metrics_a, metrics_b, metrics_c, metrics_d] + [m for m, _ in extra_metrics.values()]
    all_failures: list[str] = list({note for m in all_m for note in m.failures_and_notes})
    if n_missing_baseline > 0:
        all_failures.append(
            f"{n_missing_baseline} case(s) had missing pre-switch baseline "
            "(aqua_o_baseline=0 or aqua_d_baseline=None); predictions and references "
            "marked unavailable, never zero-filled."
        )
    all_failures.sort()

    payload: dict[str, Any] = {
        "artifact_version": artifact_version,
        "eval_protocol_version": EVAL_PROTOCOL_VERSION,
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "n_total_registered_cases": n_total,
        "n_missing_baseline_cases": n_missing_baseline,
        "baseline_a_raw_handover": _metrics_dict(metrics_a, cases_a),
        "baseline_b_point_a_h": _metrics_dict(metrics_b, cases_b),
        "baseline_c_uncertainty_aware": _metrics_dict(metrics_c, cases_c),
        "baseline_d_stage_a_finite_audit": _metrics_dict(metrics_d, cases_d),
        "coverage_matched_comparison": coverage_matched,
        "headline_metric_description": headline["headline_metric_description"],
        "headline_metric_value": headline["headline_metric_value"],
        "headline_denominator": headline["headline_denominator"],
        "independent_units": headline["independent_units"],
        "failures_and_limitations": all_failures,
    }
    for key, (m, clist) in extra_metrics.items():
        payload[key] = _metrics_dict(m, clist)
    return payload


# ---------------------------------------------------------------------------
# Validation helpers
# ---------------------------------------------------------------------------

def _validate_factor_registry(registry: dict[str, Any]) -> None:
    if "by_region" in registry and isinstance(registry["by_region"], dict):
        if not registry["by_region"]:
            raise ValueError("factor_registry.json 'by_region' must be non-empty.")
        for rid, sub in registry["by_region"].items():
            _validate_flat_factors(sub, context=f"region {rid!r}")
        return
    _validate_flat_factors(registry, context="root")


def _validate_flat_factors(registry: dict[str, Any], context: str) -> None:
    if "full_training" not in registry:
        raise ValueError(
            f"factor_registry.json ({context}) must contain 'full_training' key."
        )
    for key, val in registry.items():
        if not isinstance(val, (int, float)):
            raise ValueError(
                f"factor_registry ({context}): value for {key!r} must be numeric; got {val!r}."
            )
        if float(val) <= 0:
            raise ValueError(
                f"factor_registry ({context}): factor {key!r} = {val} is non-positive. "
                "Per plan §6, a nonpositive factor is unavailable."
            )


def _safe_r(d: int | None, o: int) -> float | None:
    """R = 1000*D/O; returns None when O=0 or D is None (plan §4)."""
    if o == 0 or d is None:
        return None
    return 1000.0 * d / o


def _load_json(path: Path) -> Any:
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def _print_headline(
    headline: dict[str, Any],
    ma: EvalMetrics,
    mb: EvalMetrics,
    mc: EvalMetrics,
    md: EvalMetrics,
) -> None:
    print("\n--- HEADLINE METRIC ---")
    print(headline["headline_metric_description"])
    print(f"Denominator: {headline['headline_denominator']}")
    iu = headline["independent_units"]
    print(
        f"Independent units: {iu['blocks']} blocks, "
        f"{iu['regions']} region(s), {iu['test_years']} test year(s)"
    )
    print(
        "Note: blocks within one region are dependent; "
        "never present N cases as N independent tests."
    )
    print("-----------------------\n")


if __name__ == "__main__":
    sys.exit(main())
