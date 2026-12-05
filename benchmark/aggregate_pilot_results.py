"""
benchmark/aggregate_pilot_results.py — Aggregate exported /pilot CSV files
(`pilot_results_*.csv`) into exact IEEE submission counts and summary JSON.

Guarantees:
  - Deduplicates identical re-exported copies of the same `(participant_id, case_id)`
    trial so each participant's decision is counted strictly once.
  - Fails closed (`ValueError`) on any conflicting duplicate `(participant_id, case_id)`
    across files or rows.
  - Verifies that every included participant contributed the exact 8 registered
    cases in `benchmark/pilot_sets.json` (`set_1` and `set_2`), with valid
    counterbalanced tool assignments (4 in `calibrated_calendar`, 4 in
    `the_third_eye`, consistent with `set_1`/`set_2` and `order_group`).

Usage:
    python benchmark/aggregate_pilot_results.py --dir PATH_TO_PILOT_CSVS [--out benchmark/pilot_summary.json]
"""

from __future__ import annotations

import argparse
import csv
import json
import statistics
from collections import defaultdict
from pathlib import Path
from typing import Any

REQUIRED_CONDITIONS = ("calibrated_calendar", "the_third_eye")
EXPECTED_PER_CONDITION = 4
DEFAULT_PILOT_SETS_PATH = Path(__file__).resolve().parent / "pilot_sets.json"
ORDER_GROUP_SET_CONDITIONS = {
    "group_a": {"set_1": "calibrated_calendar", "set_2": "the_third_eye"},
    "group_b": {"set_1": "the_third_eye", "set_2": "calibrated_calendar"},
}
CONFLICT_CHECK_FIELDS = (
    "condition",
    "chosen_direction",
    "approved_publish",
    "confidence_1_5",
    "seconds_elapsed",
    "aqua_reference_direction",
    "is_unsupported_claim",
    "is_supported_withheld",
)


def _to_bool(val: str) -> bool:
    return str(val).strip().lower() in ("true", "1", "yes")


def _normalized_signature(row: dict[str, str]) -> tuple[str, ...]:
    return tuple(str(row.get(k, "")).strip() for k in CONFLICT_CHECK_FIELDS)


def _load_registered_sets(pilot_sets_path: Path | None = None) -> tuple[set[str], set[str]]:
    path = pilot_sets_path or DEFAULT_PILOT_SETS_PATH
    data = json.loads(path.read_text(encoding="utf-8"))
    s1 = {str(item["case_id"]).strip() for item in data["set_1"]}
    s2 = {str(item["case_id"]).strip() for item in data["set_2"]}
    if len(s1) != EXPECTED_PER_CONDITION or len(s2) != EXPECTED_PER_CONDITION or (s1 & s2):
        raise ValueError(f"Invalid registered pilot_sets.json at {path}")
    return s1, s2


def aggregate_pilot_csvs(csv_dir: Path, *, pilot_sets_path: Path | None = None) -> dict[str, Any]:
    set_1_ids, set_2_ids = _load_registered_sets(pilot_sets_path)
    registered_ids = set_1_ids | set_2_ids

    files = sorted(csv_dir.glob("pilot_results_*.csv"))
    if not files:
        raise FileNotFoundError(f"No pilot_results_*.csv files found in {csv_dir}")

    unique_trials: dict[tuple[str, str], tuple[dict[str, str], str]] = {}
    duplicate_rows_deduplicated = 0
    conflicts: list[str] = []

    for f in files:
        with f.open("r", encoding="utf-8", newline="") as fh:
            for row in csv.DictReader(fh):
                pid = str(row.get("participant_id", "")).strip()
                cid = str(row.get("case_id", "")).strip()
                if not pid or not cid:
                    raise ValueError(f"Missing participant_id or case_id in {f.name}")
                if cid not in registered_ids:
                    raise ValueError(
                        f"Unregistered case_id {cid!r} for participant {pid} in {f.name}; "
                        f"must be one of registered pilot_sets.json cases {sorted(registered_ids)}"
                    )
                expected_set = "set_1" if cid in set_1_ids else "set_2"
                row_set = str(row.get("set_id", "")).strip()
                if row_set and row_set != expected_set:
                    raise ValueError(
                        f"Mismatched set_id {row_set!r} for ({pid}, {cid}) in {f.name}; "
                        f"registered under {expected_set!r}"
                    )
                cond = str(row.get("condition", "")).strip()
                if cond not in REQUIRED_CONDITIONS:
                    raise ValueError(
                        f"Unexpected condition {cond!r} for ({pid}, {cid}) in {f.name}; "
                        f"expected one of {REQUIRED_CONDITIONS}"
                    )
                key = (pid, cid)
                if key in unique_trials:
                    prev_row, prev_file = unique_trials[key]
                    if _normalized_signature(prev_row) == _normalized_signature(row):
                        duplicate_rows_deduplicated += 1
                    else:
                        conflicts.append(
                            f"({pid}, {cid}): {prev_file} vs {f.name}"
                        )
                else:
                    unique_trials[key] = (row, f.name)

    if conflicts:
        raise ValueError(
            f"Conflicting duplicate pilot records detected ({len(conflicts)}): "
            + "; ".join(conflicts)
        )

    rows = [pair[0] for pair in unique_trials.values()]

    # Verify every participant contributed exactly 4 decisions per condition (8 unique cases)
    per_participant: dict[str, dict[str, int]] = defaultdict(
        lambda: {c: 0 for c in REQUIRED_CONDITIONS}
    )
    for r in rows:
        per_participant[r["participant_id"].strip()][r["condition"].strip()] += 1

    incomplete = [
        f"{pid} (calibrated_calendar={counts['calibrated_calendar']}, the_third_eye={counts['the_third_eye']})"
        for pid, counts in sorted(per_participant.items())
        if any(counts[c] != EXPECTED_PER_CONDITION for c in REQUIRED_CONDITIONS)
    ]
    if incomplete:
        raise ValueError(
            f"Incomplete or unbalanced participant trial(s) — expected {EXPECTED_PER_CONDITION} "
            f"decisions per condition: " + "; ".join(incomplete)
        )

    # Validate each participant's registered case set, counterbalanced set-to-condition mapping, and order_group
    for pid in sorted(per_participant.keys()):
        p_rows = [r for r in rows if r["participant_id"].strip() == pid]
        p_cids = {r["case_id"].strip() for r in p_rows}
        if p_cids != registered_ids:
            missing = sorted(registered_ids - p_cids)
            extra = sorted(p_cids - registered_ids)
            raise ValueError(
                f"Participant {pid} case_id mismatch vs registered pilot_sets.json "
                f"(missing={missing}, extra={extra})"
            )
        s1_conds = {r["condition"].strip() for r in p_rows if r["case_id"].strip() in set_1_ids}
        s2_conds = {r["condition"].strip() for r in p_rows if r["case_id"].strip() in set_2_ids}
        if len(s1_conds) != 1 or len(s2_conds) != 1 or s1_conds == s2_conds:
            raise ValueError(
                f"Invalid set-to-condition assignment for participant {pid}: "
                f"set_1={sorted(s1_conds)}, set_2={sorted(s2_conds)}; "
                f"each registered set must use a single opposite condition."
            )
        groups = {str(r.get("order_group", "")).strip() for r in p_rows if str(r.get("order_group", "")).strip()}
        if len(groups) > 1:
            raise ValueError(f"Inconsistent order_group values for participant {pid}: {sorted(groups)}")
        if len(groups) == 1:
            og = next(iter(groups))
            if og not in ORDER_GROUP_SET_CONDITIONS:
                raise ValueError(
                    f"Unknown order_group {og!r} for participant {pid}; "
                    f"expected one of {sorted(ORDER_GROUP_SET_CONDITIONS)}"
                )
            exp = ORDER_GROUP_SET_CONDITIONS[og]
            if next(iter(s1_conds)) != exp["set_1"] or next(iter(s2_conds)) != exp["set_2"]:
                raise ValueError(
                    f"Participant {pid} order_group={og!r} expects set_1={exp['set_1']!r}, "
                    f"set_2={exp['set_2']!r}, got set_1={next(iter(s1_conds))!r}, set_2={next(iter(s2_conds))!r}"
                )

    participants = sorted(per_participant.keys())
    roles = sorted({str(r.get("role", "unspecified")).strip() or "unspecified" for r in rows})

    by_cond: dict[str, list[dict[str, str]]] = {c: [] for c in REQUIRED_CONDITIONS}
    for r in rows:
        by_cond[r["condition"].strip()].append(r)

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

    per_participant_paired: list[dict[str, Any]] = []
    for pid in participants:
        p_rows = [r for r in rows if r["participant_id"].strip() == pid]
        p_cal = _summarize([r for r in p_rows if r["condition"].strip() == "calibrated_calendar"])
        p_tte = _summarize([r for r in p_rows if r["condition"].strip() == "the_third_eye"])
        per_participant_paired.append({
            "participant_id": pid,
            "role": str(p_rows[0].get("role", "unspecified")).strip() or "unspecified",
            "order_group": str(p_rows[0].get("order_group", "")).strip(),
            "calibrated_calendar": p_cal,
            "the_third_eye": p_tte,
        })

    markdown_table = "\n".join([
        "| What happened? | Conventional calendar | THE THIRD EYE |",
        "|---|---:|---:|",
        f"| Unsupported directional claims approved | {cal['unsupported_claims_approved']} | {tte['unsupported_claims_approved']} |",
        f"| Supported trends withheld | {cal['supported_trends_withheld']} | {tte['supported_trends_withheld']} |",
        f"| Median time to make a decision | {cal['median_seconds']}s | {tte['median_seconds']}s |",
    ])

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
        "n_duplicate_rows_deduplicated": duplicate_rows_deduplicated,
        "n_participants": len(participants),
        "participant_ids": participants,
        "roles": roles,
        "n_total_decisions": len(rows),
        "per_participant_counts": {pid: dict(counts) for pid, counts in sorted(per_participant.items())},
        "per_participant_paired": per_participant_paired,
        "calibrated_calendar": cal,
        "the_third_eye": tte,
        "markdown_table": markdown_table,
        "ieee_reporting_statement": statement,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dir", type=Path, required=True, help="Directory containing pilot_results_*.csv files")
    ap.add_argument("--pilot-sets", type=Path, default=None, help="Optional path to pilot_sets.json")
    ap.add_argument("--out", type=Path, default=None, help="Optional JSON output path")
    args = ap.parse_args(argv)

    summary = aggregate_pilot_csvs(args.dir, pilot_sets_path=args.pilot_sets)
    if args.out:
        args.out.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
