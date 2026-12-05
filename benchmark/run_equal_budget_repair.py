"""
benchmark/run_equal_budget_repair.py — Reproducible Equal-Budget 1-Block Archive
Reveal Benchmark ("Every method gets one extra look at the archive. Which one uses it best?").

Reads daily NASA counts from focus_daily_CA_BC.parquet (strictly 2022–2025 complete
months; sealed 2020–2021 excluded), runs all 5 selectors under the exact same 1-block
budget, writes benchmark/equal_budget_repair_results.json, and syncs byte-for-byte
into artifact_pipeline/build/bundle/ieee_benchmark/ and frontend/public/artifacts/ieee_benchmark/.

Usage:
    python benchmark/run_equal_budget_repair.py [--daily-parquet PATH]
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path

import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from science.methods.masked_repair_benchmark import DailyRow, run_equal_budget_repair_experiment


DEFAULT_PARQUET_CANDIDATES = (
    Path.home() / "the-third-eye-data" / "weekly" / "focus_daily_CA_BC.parquet",
    ROOT / "data" / "focus_daily_CA_BC.parquet",
)


def _find_parquet(override: Path | None) -> Path:
    if override and override.exists():
        return override
    for cand in DEFAULT_PARQUET_CANDIDATES:
        if cand.exists():
            return cand
    raise FileNotFoundError(
        "focus_daily_CA_BC.parquet not found. Pass --daily-parquet PATH or inspect pre-generated "
        "benchmark/equal_budget_repair_results.json."
    )


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--daily-parquet", type=Path, default=None)
    args = ap.parse_args(argv)

    parquet_path = _find_parquet(args.daily_parquet)
    bench_dir = ROOT / "benchmark"
    cases = json.loads((bench_dir / "cases_open_dev_applicability.json").read_text(encoding="utf-8"))
    residual_model = json.loads((bench_dir / "residual_model.json").read_text(encoding="utf-8"))
    factor_registry = json.loads((bench_dir / "factor_registry.json").read_text(encoding="utf-8"))

    df = pq.read_table(parquet_path).to_pandas()
    df["year"] = df["date"].dt.year
    df["month"] = df["date"].dt.month
    df["day"] = df["date"].dt.day

    rows_by_case: dict[str, list[DailyRow]] = defaultdict(list)
    sub = df[df["year"].isin([2022, 2023, 2024, 2025])].dropna(subset=["D_viirs", "O_viirs", "D_aqua", "O_aqua"])
    for row in sub.itertuples(index=False):
        cid = f"GAUL-{int(row.ADM1_CODE)}:{int(row.year):04d}-{int(row.month):02d}"
        rows_by_case[cid].append(
            DailyRow(
                day=int(row.day),
                d_viirs=int(row.D_viirs),
                o_viirs=int(row.O_viirs),
                d_aqua=int(row.D_aqua),
                o_aqua=int(row.O_aqua),
            )
        )

    result = run_equal_budget_repair_experiment(
        rows_by_case,
        cases,
        residual_model,
        factor_registry,
    )

    payload = json.dumps(result, indent=2) + "\n"
    out_paths = [
        bench_dir / "equal_budget_repair_results.json",
        ROOT / "artifact_pipeline" / "build" / "bundle" / "ieee_benchmark" / "equal_budget_repair_results.json",
        ROOT / "frontend" / "public" / "artifacts" / "ieee_benchmark" / "equal_budget_repair_results.json",
    ]
    for p in out_paths:
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(payload, encoding="utf-8")

    print("=== Equal-Budget 1-Block Archive Reveal Benchmark ===")
    print(result["honest_verdict"])
    print("\nPooled 2022–2025 (216 trials):")
    for sel, stats in result["pooled_2022_2025"]["selectors"].items():
        print(
            f"  {sel:28s} correct={stats['correct_decisive_before']:5.1f}->{stats['correct_decisive_after']:5.1f} "
            f"(+{stats['supported_trends_recovered']:4.1f}/-{stats['correct_claims_lost']:4.1f}) "
            f"err={stats['unsupported_or_wrong_before']:4.1f}->{stats['unsupported_or_wrong_after']:4.1f} "
            f"gain={stats['net_decision_gain']:+6.2f} "
            f"mae={stats['mae_before']:.5f}->{stats['mae_after']:.5f} (-{stats['mae_reduction_pct']}%)"
        )
    print("\nLate split 2024–2025 (96 trials, previously examined open years):")
    for sel, stats in result["late_split_2024_2025"]["selectors"].items():
        print(
            f"  {sel:28s} correct={stats['correct_decisive_before']:5.1f}->{stats['correct_decisive_after']:5.1f} "
            f"(+{stats['supported_trends_recovered']:4.1f}/-{stats['correct_claims_lost']:4.1f}) "
            f"err={stats['unsupported_or_wrong_before']:4.1f}->{stats['unsupported_or_wrong_after']:4.1f} "
            f"gain={stats['net_decision_gain']:+6.2f} "
            f"mae={stats['mae_before']:.5f}->{stats['mae_after']:.5f} (-{stats['mae_reduction_pct']}%)"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
