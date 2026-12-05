"""Unit tests for Risk-Coverage Frontier and Equal-Budget 1-Block Repair benchmarks."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from science.methods.masked_repair_benchmark import DailyRow, run_equal_budget_repair_experiment
from science.methods.risk_coverage import compute_risk_coverage_audit

ROOT = Path(__file__).resolve().parents[1]


def test_risk_coverage_refuses_sealed_years() -> None:
    bench_dir = ROOT / "benchmark"
    cases = json.loads((bench_dir / "cases_open_dev_applicability.json").read_text(encoding="utf-8"))
    model = json.loads((bench_dir / "residual_model.json").read_text(encoding="utf-8"))
    factors = json.loads((bench_dir / "factor_registry.json").read_text(encoding="utf-8"))

    bad = dict(cases[0])
    bad["year"] = 2020
    with pytest.raises(ValueError, match="sealed year"):
        compute_risk_coverage_audit([bad], model, factors)


def test_risk_coverage_on_open_72_cases_and_synced_artifact() -> None:
    bench_dir = ROOT / "benchmark"
    cases = json.loads((bench_dir / "cases_open_dev_applicability.json").read_text(encoding="utf-8"))
    model = json.loads((bench_dir / "residual_model.json").read_text(encoding="utf-8"))
    factors = json.loads((bench_dir / "factor_registry.json").read_text(encoding="utf-8"))

    res = compute_risk_coverage_audit(cases, model, factors)
    assert res["n_cases"] == 72
    assert res["sealed_2020_2021_touched"] is False
    assert res["aurc_10_to_48_claims"]["residual_ai"] < res["aurc_10_to_48_claims"]["ablation_a_h_gated"]
    assert res["zero_error_max_claims"]["residual_ai"] >= res["zero_error_max_claims"]["ablation_a_h_gated"]

    # Sync check: artifact_pipeline bundle and frontend/public/artifacts match byte-for-byte
    b_path = ROOT / "artifact_pipeline" / "build" / "bundle" / "ieee_benchmark" / "risk_coverage_results.json"
    f_path = ROOT / "frontend" / "public" / "artifacts" / "ieee_benchmark" / "risk_coverage_results.json"
    assert b_path.exists() and f_path.exists()
    assert b_path.read_bytes() == f_path.read_bytes()


def test_equal_budget_repair_refuses_sealed_and_runs_synthetic() -> None:
    bench_dir = ROOT / "benchmark"
    cases = json.loads((bench_dir / "cases_open_dev_applicability.json").read_text(encoding="utf-8"))
    model = json.loads((bench_dir / "residual_model.json").read_text(encoding="utf-8"))
    factors = json.loads((bench_dir / "factor_registry.json").read_text(encoding="utf-8"))

    bad = dict(cases[0])
    bad["year"] = 2021
    with pytest.raises(ValueError, match="Sealed year"):
        run_equal_budget_repair_experiment({}, [bad], model, factors)

    # Synthetic 1-month test confirming all 5 selectors execute cleanly
    sample = next(c for c in cases if c["split"] == "open_applicability_2022_2025" and c["paired_comparison_eligible"])
    rows = [
        DailyRow(day=d, d_viirs=5 + (d % 4), o_viirs=300000, d_aqua=8 + (d % 3), o_aqua=300000)
        for d in range(1, 31)
    ]
    out = run_equal_budget_repair_experiment({sample["case_id"]: rows}, [sample], model, factors, n_random_seeds=3)
    assert out["sealed_2020_2021_touched"] is False
    assert out["pooled_2022_2025"]["n_trials"] == 3
    for sel in ("no_extra_check", "random_block", "highest_activity_neighbor", "uncertainty_aware_spread", "ai_evidence_selector"):
        assert sel in out["pooled_2022_2025"]["selectors"]

    # Sync check for published artifact
    b_path = ROOT / "artifact_pipeline" / "build" / "bundle" / "ieee_benchmark" / "equal_budget_repair_results.json"
    f_path = ROOT / "frontend" / "public" / "artifacts" / "ieee_benchmark" / "equal_budget_repair_results.json"
    assert b_path.exists() and f_path.exists()
    assert b_path.read_bytes() == f_path.read_bytes()


def test_long_california_calendar_2002_2025_sealed_and_synced() -> None:
    b_path = ROOT / "artifact_pipeline" / "build" / "bundle" / "ieee_benchmark" / "california_long_calendar_2002_2025.json"
    f_path = ROOT / "frontend" / "public" / "artifacts" / "ieee_benchmark" / "california_long_calendar_2002_2025.json"
    assert b_path.exists() and f_path.exists()
    assert b_path.read_bytes() == f_path.read_bytes()

    data = json.loads(f_path.read_text(encoding="utf-8"))
    assert data["n_total_months"] == 282
    assert len(data["months"]) == 282
    assert data["n_sealed_months"] == 24
    assert data["era_counts"]["modis_only_2002_2011"] == 114

    sealed_months = [m for m in data["months"] if m["year"] in (2020, 2021)]
    assert len(sealed_months) == 24
    for m in sealed_months:
        assert m["sealed"] is True
        assert m["aqua_rate"] is None
        assert m["viirs_rate"] is None
        assert m["aqua_d"] is None
        assert m["viirs_d"] is None
