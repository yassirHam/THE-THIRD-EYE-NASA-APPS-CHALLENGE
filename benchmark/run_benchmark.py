"""
benchmark/run_benchmark.py — Standalone reproducible runner for the public
THE THIRD EYE sensor-switch benchmark (open 2019 dev + 2022–2025 applicability
cases for California and British Columbia; sealed 2020–2021 holdout excluded).

Usage:
    python benchmark/run_benchmark.py [--split open_applicability_2022_2025|dev_2019|all]
    python benchmark/run_benchmark.py --check   # reproduce without touching tracked files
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
    ap.add_argument(
        "--check",
        action="store_true",
        help="write to a temporary file and compare with the committed summary, ignoring the timestamp (exit 1 on any difference)",
    )
    args = ap.parse_args(argv)
    committed = ROOT / "benchmark" / "reproduced_eval_summary.json"
    check_tmp: tempfile.TemporaryDirectory[str] | None = None
    if args.check:
        check_tmp = tempfile.TemporaryDirectory()
        args.out = Path(check_tmp.name) / "summary.json"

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
    print("  mae_answered = error on the months the method publishes; mae_all = error on every month (what the site reports)")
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
        mae_all = (m.get("all_predictions_rate_error") or {}).get("mae")
        print(
            f"  {key:34s} answered={da['denominator']:2d} wrong={m['wrong_direction_count']:2d} "
            f"abstentions={m['n_abstentions']:2d} mae_answered={m['mae']['value']} mae_all={mae_all}"
        )

    if args.check:
        reference = json.loads(committed.read_text(encoding="utf-8"))
        volatile = {"generated_at_utc", "artifact_version"}  # run timestamp and the run id built from it
        same = {k: v for k, v in summary.items() if k not in volatile} == {
            k: v for k, v in reference.items() if k not in volatile
        }
        assert check_tmp is not None
        check_tmp.cleanup()
        print("\n  check: identical to benchmark/reproduced_eval_summary.json" if same else "\n  check: DIFFERS from the committed summary")
        return 0 if same else 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
