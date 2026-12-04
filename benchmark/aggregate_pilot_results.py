"""
benchmark/aggregate_pilot_results.py — Aggregate exported /pilot CSV files
(`pilot_results_*.csv`) into exact IEEE submission counts and summary JSON.

Usage:
    python benchmark/aggregate_pilot_results.py --dir PATH_TO_PILOT_CSVS [--out benchmark/pilot_summary.json]
"""

from __future__ import annotations

import argparse
import csv
import json
import statistics
from pathlib import Path
from typing import Any


def _to_bool(val: str) -> bool:
    return str(val).strip().lower() in ("true", "1", "yes")


def aggregate_pilot_csvs(csv_dir: Path) -> dict[str, Any]:
    files = sorted(csv_dir.glob("pilot_results_*.csv"))
    if not files:
        raise FileNotFoundError(f"No pilot_results_*.csv files found in {csv_dir}")

    rows: list[dict[str, str]] = []
    for f in files:
        with f.open("r", encoding="utf-8", newline="") as fh:
            rows.extend(csv.DictReader(fh))

    participants = sorted({r["participant_id"] for r in rows})
    roles = sorted({r.get("role", "unspecified") for r in rows})

    by_cond: dict[str, list[dict[str, str]]] = {
        "calibrated_calendar": [],
        "the_third_eye": [],
    }
    for r in rows:
        cond = r["condition"]
        if cond in by_cond:
            by_cond[cond].append(r)

    def _summarize(subset: list[dict[str, str]]) -> dict[str, Any]:
        times = [float(r["seconds_elapsed"]) for r in subset if r.get("seconds_elapsed")]
        confs = [float(r["confidence_1_5"]) for r in subset if r.get("confidence_1_5")]
        return {
            "n_decisions": len(subset),
            "unsupported_claims_approved": sum(1 for r in subset if _to_bool(r["is_unsupported_claim"])),
            "supported_trends_withheld": sum(1 for r in subset if _to_bool(r["is_supported_withheld"])),
            "median_seconds": round(statistics.median(times), 1) if times else None,
            "mean_confidence": round(statistics.mean(confs), 2) if confs else None,
        }

    cal = _summarize(by_cond["calibrated_calendar"])
    tte = _summarize(by_cond["the_third_eye"])

    statement = (
        f"Across {len(rows)} seasonal briefing decisions by {len(participants)} participants "
        f"({', '.join(roles)}), analysts approved {cal['unsupported_claims_approved']} unsupported "
        f"directional claims with a conventional calibrated calendar (a_H) compared to "
        f"{tte['unsupported_claims_approved']} with THE THIRD EYE, while withholding "
        f"{cal['supported_trends_withheld']} vs {tte['supported_trends_withheld']} genuinely "
        f"supported trends (median decision time {cal['median_seconds']}s vs {tte['median_seconds']}s)."
    )

    return {
        "n_csv_files": len(files),
        "n_participants": len(participants),
        "participant_ids": participants,
        "roles": roles,
        "n_total_decisions": len(rows),
        "calibrated_calendar": cal,
        "the_third_eye": tte,
        "ieee_reporting_statement": statement,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dir", type=Path, required=True, help="Directory containing pilot_results_*.csv files")
    ap.add_argument("--out", type=Path, default=None, help="Optional JSON output path")
    args = ap.parse_args(argv)

    summary = aggregate_pilot_csvs(args.dir)
    if args.out:
        args.out.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
