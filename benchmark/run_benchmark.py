"""
benchmark/run_benchmark.py — Standalone reproducible runner for the public
THE THIRD EYE sensor-switch benchmark (open 2019 dev + 2022–2025 applicability
cases for California and British Columbia; sealed 2020–2021 holdout excluded).

Usage:
    python benchmark/run_benchmark.py [--split open_applicability_2022_2025|dev_2019|all]
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eval.run_eval import main as run_eval_main


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--split",
        default="eligible_paired_2022_2025",
        choices=["eligible_paired_2022_2025", "open_applicability_2022_2025", "dev_2019", "all"],
    )
    ap.add_argument("--out", type=Path, default=ROOT / "benchmark" / "reproduced_eval_summary.json")
    args = ap.parse_args(argv)

    bench_dir = ROOT / "benchmark"
    all_cases = json.loads((bench_dir / "cases_open_dev_applicability.json").read_text(encoding="utf-8"))
    if args.split == "all":
        selected = all_cases
    elif args.split == "eligible_paired_2022_2025":
        selected = [c for c in all_cases if c["split"] == "open_applicability_2022_2025" and c.get("paired_comparison_eligible")]
    else:
        selected = [c for c in all_cases if c["split"] == args.split]

    with tempfile.TemporaryDirectory() as tmp:
        tdir = Path(tmp)
        (tdir / "cases.json").write_text(json.dumps(selected, indent=2), encoding="utf-8")
        for fname in ("factor_registry.json", "residual_model.json", "bootstrap_config.json"):
            (tdir / fname).write_text((bench_dir / fname).read_text(encoding="utf-8"), encoding="utf-8")
        rc = run_eval_main(["--sealed-dir", str(tdir), "--out", str(args.out)])
        if rc != 0:
            return rc

    summary = json.loads(args.out.read_text(encoding="utf-8"))
    print(f"\n=== Reproduced Public Benchmark ({args.split}, N={len(selected)}) ===")
    for key in (
        "baseline_a_raw_handover",
        "baseline_b_point_a_h",
        "baseline_d_stage_a_finite_audit",
        "baseline_e_residual_ai",
        "baseline_e_residual_ablation",
    ):
        if key not in summary:
            continue
        m = summary[key]
        da = m["directional_accuracy"]
        print(
            f"  {key:34s} answered={da['denominator']:2d} wrong={m['wrong_direction_count']:2d} "
            f"abstentions={m['n_abstentions']:2d} mae={m['mae']['value']}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
