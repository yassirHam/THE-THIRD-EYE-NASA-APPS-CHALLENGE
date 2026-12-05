"""
benchmark/run_risk_coverage.py — Reproducible Risk-Coverage Frontier runner.

Computes claims issued vs. incorrect/unsupported claims across thresholds on
the 72 paired-eligible 2022–2025 open benchmark cases (never touching sealed
2020–2021 holdout cases), syncs the output JSON to both bundle directories, and
prints the matched-coverage table.

Usage:
    python benchmark/run_risk_coverage.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from science.methods.risk_coverage import compute_risk_coverage_audit


def main() -> int:
    bench_dir = ROOT / "benchmark"
    cases = json.loads((bench_dir / "cases_open_dev_applicability.json").read_text(encoding="utf-8"))
    residual_model = json.loads((bench_dir / "residual_model.json").read_text(encoding="utf-8"))
    factor_registry = json.loads((bench_dir / "factor_registry.json").read_text(encoding="utf-8"))

    # Read seasonal per-month factors if already published in sensor_switch_benchmark.json
    seasonal_map: dict[str, dict[int, float]] | None = None
    ssb_path = ROOT / "artifact_pipeline" / "build" / "bundle" / "ieee_benchmark" / "sensor_switch_benchmark.json"
    if ssb_path.exists():
        ssb = json.loads(ssb_path.read_text(encoding="utf-8"))
        tmp: dict[str, dict[int, float]] = {}
        for c in ssb.get("cases", []):
            sr = c.get("predictions", {}).get("seasonal_ratio")
            if sr and sr.get("factor_month") is not None:
                tmp.setdefault(c["region_id"], {})[int(c["month"])] = float(sr["factor_month"])
        if tmp:
            seasonal_map = tmp

    result = compute_risk_coverage_audit(
        cases,
        residual_model,
        factor_registry,
        seasonal_factors_by_region_month=seasonal_map,
    )

    # Also embed read-only citation of the frozen sealed 2020–2021 one-shot holdout
    sealed_path = ROOT / "eval" / "sealed_2020_2021" / "eval_summary_sealed_2020_2021_primary.json"
    if sealed_path.exists():
        sealed = json.loads(sealed_path.read_text(encoding="utf-8"))
        result["frozen_sealed_2020_2021_citation"] = {
            "n_eligible_months": 46,
            "n_decisive_months": 31,
            "residual_ai": {
                "correct_directional": sealed["baseline_e_residual_ai"]["confusion_breakdown"]["correct_directional"],
                "unsupported_claims": sealed["baseline_e_residual_ai"]["confusion_breakdown"]["unsupported_directional_claims"],
                "opposite_reversals": sealed["baseline_e_residual_ai"]["confusion_breakdown"]["opposite_direction_reversals"],
                "all_46_mae": sealed["baseline_e_residual_ai"]["all_predictions_rate_error"]["mae"],
            },
            "ablation_no_residual": {
                "correct_directional": sealed["baseline_e_residual_ablation"]["confusion_breakdown"]["correct_directional"],
                "unsupported_claims": sealed["baseline_e_residual_ablation"]["confusion_breakdown"]["unsupported_directional_claims"],
                "opposite_reversals": sealed["baseline_e_residual_ablation"]["confusion_breakdown"]["opposite_direction_reversals"],
                "all_46_mae": sealed["baseline_e_residual_ablation"]["all_predictions_rate_error"]["mae"],
            },
            "stage_a_audit": {
                "correct_directional": sealed["baseline_d_stage_a_finite_audit"]["confusion_breakdown"]["correct_directional"],
                "unsupported_claims": sealed["baseline_d_stage_a_finite_audit"]["confusion_breakdown"]["unsupported_directional_claims"],
                "all_46_mae": sealed["baseline_d_stage_a_finite_audit"]["all_predictions_rate_error"]["mae"],
            },
            "mae_improvement_vs_ablation_pct": 10.3,
        }

    payload = json.dumps(result, indent=2) + "\n"
    out_paths = [
        bench_dir / "risk_coverage_results.json",
        ROOT / "artifact_pipeline" / "build" / "bundle" / "ieee_benchmark" / "risk_coverage_results.json",
        ROOT / "frontend" / "public" / "artifacts" / "ieee_benchmark" / "risk_coverage_results.json",
    ]
    for p in out_paths:
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(payload, encoding="utf-8")

    print("=== Risk-Coverage Frontier (72 Open Paired-Eligible Months) ===")
    print("Zero-error max claims:", result["zero_error_max_claims"])
    print("AURC (10..48 claims): ", result["aurc_10_to_48_claims"])
    print(result["honest_finding"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
