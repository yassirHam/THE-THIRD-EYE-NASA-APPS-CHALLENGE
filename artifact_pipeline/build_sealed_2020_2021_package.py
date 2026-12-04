"""
artifact_pipeline/build_sealed_2020_2021_package.py — Assemble a contract-valid
$SEALED_EVAL_DIR for the held-out 2020–2021 California & British Columbia
evaluation from freshly extracted NASA LP DAAC daily counts, then run
`eval/run_eval.py` one-shot.

Inputs:
  --daily-parquet PATH  Daily 2020-2021 parquet extracted from NASA MYD14A1.061
                        and VNP14A1.002 with columns:
                          ADM1_CODE (3218 or 826), date (YYYY-MM-DD), N_fp,
                          aqua_file_present, viirs_file_present,
                          D_aqua, O_aqua, D_viirs, O_viirs
  --sealed-dir PATH     Output directory for $SEALED_EVAL_DIR (kept OUTSIDE git!)
  --out-summary PATH    Output path for eval_summary_sealed_2020_2021.json
  --split               'eligible_paired' (primary unified rule) or 'all'

Scientific guardrails:
  - Accepts strictly 2020 and 2021 rows (refuses any other year).
  - Enforces 0 <= D <= O <= N_fp on every daily row.
  - Uses the EXACT frozen 2016–2018 Aqua monthly baselines, Stage A factors,
    Residual AI weights, and bootstrap config from `benchmark/` (zero refitting!).
  - Applies the EXACT unified paired-comparison eligibility rule: both Aqua and
    VIIRS must have complete daily files for every day of the month.
  - Flags months with Aqua missing days (e.g., Aug–Sep 2020 MODIS Aqua FMU outage)
    with `outage_flag = True` and `paired_comparison_eligible = False`.
"""

from __future__ import annotations

import argparse
import calendar
import hashlib
import json
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path
from typing import Any

import pyarrow.parquet as pq

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from eval.baselines import _direction_from_effect
from eval.run_eval import main as run_eval_main

BENCHMARK_DIR = REPO_ROOT / "benchmark"
SEALED_YEARS = {2020, 2021}
PRACTICAL_MARGIN_TAU = 0.01

REGION_INFO = {
    3218: {"region_id": "GAUL-3218", "region_name": "California", "expected_n_fp": 473731},
    826: {"region_id": "GAUL-826", "region_name": "British Columbia", "expected_n_fp": 1101703},
}
MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
]


def load_frozen_2016_2018_baselines(benchmark_dir: Path = BENCHMARK_DIR) -> dict[tuple[str, int], tuple[int, int]]:
    """Extract the exact frozen 2016–2018 Aqua monthly (D, O) baselines from
    benchmark/cases_open_dev_applicability.json so sealed evaluation uses the
    identical pre-switch baseline."""
    cases = json.loads((benchmark_dir / "cases_open_dev_applicability.json").read_text(encoding="utf-8"))
    baselines: dict[tuple[str, int], tuple[int, int]] = {}
    for c in cases:
        key = (str(c["region_id"]), int(c["month"]))
        if key not in baselines and c.get("aqua_d_baseline") is not None and c.get("aqua_o_baseline"):
            baselines[key] = (int(c["aqua_d_baseline"]), int(c["aqua_o_baseline"]))
    if len(baselines) != 24:
        raise RuntimeError(f"Expected 24 frozen (region, month) baselines, found {len(baselines)}.")
    return baselines


def build_sealed_cases_from_daily_rows(
    daily_rows: list[dict[str, Any]],
    frozen_baselines: dict[tuple[str, int], tuple[int, int]],
) -> list[dict[str, Any]]:
    """Aggregate strictly 2020–2021 daily rows into contract-valid eval/run_eval.py cases."""
    grouped: dict[tuple[int, int, int], list[dict[str, Any]]] = defaultdict(list)
    seen_keys: set[tuple[int, str]] = set()

    for r in daily_rows:
        adm1 = int(r["ADM1_CODE"])
        if adm1 not in REGION_INFO:
            raise ValueError(f"Unsupported ADM1_CODE={adm1}; expected 3218 (CA) or 826 (BC).")
        d_iso = str(r["date"])[:10]
        d_obj = date.fromisoformat(d_iso)
        if d_obj.year not in SEALED_YEARS:
            raise ValueError(f"Non-sealed year {d_obj.year} found in sealed daily input ({d_iso}); only 2020–2021 allowed.")
        if (adm1, d_iso) in seen_keys:
            raise ValueError(f"Duplicate daily row for ADM1_CODE={adm1}, date={d_iso}.")
        seen_keys.add((adm1, d_iso))

        n_fp = int(r["N_fp"])
        for s_flag, d_col, o_col in (
            ("aqua_file_present", "D_aqua", "O_aqua"),
            ("viirs_file_present", "D_viirs", "O_viirs"),
        ):
            if int(r.get(s_flag) or 0) == 1:
                dv = r.get(d_col)
                ov = r.get(o_col)
                if dv is None or ov is None:
                    raise ValueError(f"Missing {d_col}/{o_col} when {s_flag}=1 on {d_iso}.")
                if not (0 <= int(dv) <= int(ov) <= n_fp):
                    raise ValueError(
                        f"Invariant 0 <= D <= O <= N_fp violated on {d_iso} ({d_col}={dv}, {o_col}={ov}, N_fp={n_fp})."
                    )
        grouped[(adm1, d_obj.year, d_obj.month)].append(r)

    cases: list[dict[str, Any]] = []
    for adm1 in (3218, 826):
        meta = REGION_INFO[adm1]
        rid = meta["region_id"]
        rname = meta["region_name"]
        for yr in (2020, 2021):
            for mo in range(1, 13):
                mrows = grouped.get((adm1, yr, mo), [])
                dip = calendar.monthrange(yr, mo)[1]
                n_fp = int(mrows[0]["N_fp"]) if mrows else meta["expected_n_fp"]

                a_rows = [
                    r for r in mrows
                    if int(r.get("aqua_file_present") or 0) == 1
                    and r.get("O_aqua") is not None
                    and (r.get("tiles_expected") is None or int(r.get("aqua_tiles") or 0) >= int(r["tiles_expected"]))
                ]
                v_rows = [
                    r for r in mrows
                    if int(r.get("viirs_file_present") or 0) == 1
                    and r.get("O_viirs") is not None
                    and (r.get("tiles_expected") is None or int(r.get("viirs_tiles") or 0) >= int(r["tiles_expected"]))
                ]
                a_days = len(a_rows)
                v_days = len(v_rows)

                da = sum(int(r["D_aqua"]) for r in a_rows)
                oa = sum(int(r["O_aqua"]) for r in a_rows)
                dv = sum(int(r["D_viirs"]) for r in v_rows)
                ov = sum(int(r["O_viirs"]) for r in v_rows)

                reasons: list[str] = []
                if a_days < dip:
                    reasons.append("aqua_missing_days")
                if v_days < dip:
                    reasons.append("viirs_missing_days")
                if oa <= 0:
                    reasons.append("aqua_zero_usable_obs")
                if ov <= 0:
                    reasons.append("viirs_zero_usable_obs")

                paired_elig = (a_days == dip) and (v_days == dip) and (oa > 0) and (ov > 0)
                outage_flag = a_days < dip  # flags Aug-Sep 2020 MODIS Aqua FMU outage automatically

                base_d, base_o = frozen_baselines[(rid, mo)]
                base_r = 1000.0 * base_d / base_o
                aqua_r_t = (1000.0 * da / oa) if oa > 0 else None
                ref_eff = (aqua_r_t - base_r) if aqua_r_t is not None else None
                ref_dir = _direction_from_effect(ref_eff, PRACTICAL_MARGIN_TAU) if ref_eff is not None else None
                u_frac = min(1.0, max(0.0, float(ov) / (float(n_fp) * dip))) if ov > 0 else 0.0
                phase = (mo - 0.5) / 12.0

                cases.append({
                    "case_id": f"{rid}:{yr}-{mo:02d}",
                    "split": "sealed_holdout_2020_2021",
                    "paired_comparison_eligible": paired_elig,
                    "ineligible_reasons": reasons,
                    "days_in_period": dip,
                    "viirs_days_with_file": v_days,
                    "aqua_days_with_file": a_days,
                    "year": yr,
                    "month": mo,
                    "period_id": f"{yr}-{mo:02d}",
                    "period_label": f"{MONTH_NAMES[mo - 1]} {yr}",
                    "baseline_label": f"2016–2018 Aqua {MONTH_NAMES[mo - 1]} baseline",
                    "block_id": rid,
                    "region_id": rid,
                    "region_name": rname,
                    "outage_flag": outage_flag,
                    "practical_margin_tau": PRACTICAL_MARGIN_TAU,
                    "viirs_d": dv if v_days > 0 else None,
                    "viirs_o": ov,
                    "viirs_usable_fraction": round(u_frac, 6),
                    "season_phase": round(phase, 6),
                    "aqua_d_target": da if a_days > 0 else None,
                    "aqua_o_target": oa,
                    "aqua_d_baseline": base_d,
                    "aqua_o_baseline": base_o,
                    "reference_direction": ref_dir,
                })
    return cases


def assemble_and_run_sealed_eval(
    daily_parquet: Path,
    sealed_dir: Path,
    out_summary: Path,
    *,
    benchmark_dir: Path = BENCHMARK_DIR,
    only_eligible: bool = True,
) -> dict[str, Any]:
    """Assemble $SEALED_EVAL_DIR and invoke eval/run_eval.py one-shot."""
    table = pq.read_table(daily_parquet)
    rows = table.to_pylist()
    baselines = load_frozen_2016_2018_baselines(benchmark_dir)
    all_cases = build_sealed_cases_from_daily_rows(rows, baselines)
    selected = [c for c in all_cases if c["paired_comparison_eligible"]] if only_eligible else all_cases

    sealed_dir.mkdir(parents=True, exist_ok=True)
    all48_bytes = json.dumps(all_cases, indent=2, sort_keys=True).encode("utf-8")
    sel_bytes = json.dumps(selected, indent=2, sort_keys=True).encode("utf-8")
    (sealed_dir / "cases_all_48.json").write_bytes(all48_bytes)
    (sealed_dir / "cases.json").write_bytes(sel_bytes)
    for fname in ("factor_registry.json", "residual_model.json", "bootstrap_config.json"):
        (sealed_dir / fname).write_text((benchmark_dir / fname).read_text(encoding="utf-8"), encoding="utf-8")

    (sealed_dir / "sealed_manifest.json").write_text(
        json.dumps(
            {
                "split": "sealed_holdout_2020_2021",
                "only_eligible": only_eligible,
                "n_cases_all_48": len(all_cases),
                "n_cases_scored": len(selected),
                "outage_flagged_cases": [c["case_id"] for c in all_cases if c["outage_flag"]],
                "ineligible_cases": [c["case_id"] for c in all_cases if not c["paired_comparison_eligible"]],
                "cases_sha256": hashlib.sha256(sel_bytes).hexdigest(),
                "cases_all_48_sha256": hashlib.sha256(all48_bytes).hexdigest(),
                "daily_parquet_sha256": hashlib.sha256(daily_parquet.read_bytes()).hexdigest(),
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    rc = run_eval_main(["--sealed-dir", str(sealed_dir), "--out", str(out_summary)])
    if rc != 0:
        raise RuntimeError(f"eval.run_eval exited with code {rc}")
    return json.loads(out_summary.read_text(encoding="utf-8"))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--daily-parquet", type=Path, required=True)
    ap.add_argument("--sealed-dir", type=Path, required=True)
    ap.add_argument("--out-summary", type=Path, default=REPO_ROOT / "eval" / "eval_summary_sealed_2020_2021.json")
    ap.add_argument("--include-ineligible", action="store_true", help="Score all 48 months (sensitivity) instead of eligible-only primary split.")
    args = ap.parse_args(argv)

    summary = assemble_and_run_sealed_eval(
        args.daily_parquet,
        args.sealed_dir,
        args.out_summary,
        only_eligible=not args.include_ineligible,
    )
    print(f"Sealed 2020–2021 evaluation written to {args.out_summary}")
    for key in (
        "baseline_a_raw_handover",
        "baseline_b_point_a_h",
        "baseline_d_stage_a_finite_audit",
        "baseline_e_residual_ai",
        "baseline_e_residual_ablation",
    ):
        if key in summary:
            m = summary[key]
            print(
                f"  {key:34s} answered={m['directional_accuracy']['denominator']:2d} "
                f"wrong={m['wrong_direction_count']:2d} abstentions={m['n_abstentions']:2d} "
                f"mae={m['mae']['value']}"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
