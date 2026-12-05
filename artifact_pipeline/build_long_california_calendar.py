"""
artifact_pipeline/build_long_california_calendar.py — Build the substantiated
2002–2025 Long Historical California Calendar directly from NASA LP DAAC daily
granule counts (focus_daily_CA_BC.parquet, GAUL-3218 / ADM1 3218).

Governance:
  - Starts from July 2002 (first full Aqua MODIS operational month) through Dec 2025.
  - Strictly excludes 2020–2021 raw values (emits explicit `era='sealed_holdout'`
    placeholder rows with null rates so the sealed window stays completely protected).
  - Explicitly tags every month with its historical era:
      * modis_only_2002_2011      (Aqua MODIS only; before VIIRS launched)
      * early_overlap_2012_2015   (Both MODIS & VIIRS; pre-calibration)
      * calibration_fit_2016_2018 (Trains California a_H & Residual AI)
      * dev_overlap_2019          (Previously inspected development year)
      * sealed_holdout_2020_2021  (Sealed — values withheld)
      * calibrated_live_2022_2025 (Calibrated comparisons + missing-day gate)
  - Syncs output JSON byte-for-byte to:
      * benchmark/california_long_calendar_2002_2025.json
      * artifact_pipeline/build/bundle/ieee_benchmark/california_long_calendar_2002_2025.json
      * frontend/public/artifacts/ieee_benchmark/california_long_calendar_2002_2025.json
"""

from __future__ import annotations

import calendar
import hashlib
import json
from pathlib import Path
from typing import Any

import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_PARQUET = Path.home() / "the-third-eye-data" / "weekly" / "focus_daily_CA_BC.parquet"
SEALED_YEARS = {2020, 2021}
MONTH_NAMES = [
    "", "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
]


def _era_for_year(yr: int) -> tuple[str, str]:
    if yr <= 2011:
        return "modis_only_2002_2011", "MODIS-only era (2002–2011)"
    if yr <= 2015:
        return "early_overlap_2012_2015", "Early dual-sensor overlap (2012–2015)"
    if yr <= 2018:
        return "calibration_fit_2016_2018", "Calibration training overlap (2016–2018)"
    if yr == 2019:
        return "dev_overlap_2019", "Development overlap (2019)"
    if yr in SEALED_YEARS:
        return "sealed_holdout_2020_2021", "Sealed holdout (2020–2021)"
    return "calibrated_live_2022_2025", "Calibrated comparison era (2022–2025)"


def build_long_california_calendar(parquet_path: Path = DEFAULT_PARQUET) -> dict[str, Any]:
    df = pq.read_table(parquet_path).to_pandas()
    ca = df[df["ADM1_CODE"] == 3218].copy()
    ca["year"] = ca["date"].dt.year
    ca["month"] = ca["date"].dt.month

    grouped = {(int(y), int(m)): g for (y, m), g in ca.groupby(["year", "month"])}

    months: list[dict[str, Any]] = []
    era_counts: dict[str, int] = {}

    for yr in range(2002, 2026):
        m_start = 7 if yr == 2002 else 1
        for mo in range(m_start, 13):
            period = f"{yr:04d}-{mo:02d}"
            label = f"{MONTH_NAMES[mo]} {yr}"
            days_in_m = calendar.monthrange(yr, mo)[1]
            era_id, era_label = _era_for_year(yr)
            era_counts[era_id] = era_counts.get(era_id, 0) + 1

            if yr in SEALED_YEARS:
                months.append({
                    "period": period,
                    "year": yr,
                    "month": mo,
                    "label": label,
                    "era_id": era_id,
                    "era_label": era_label,
                    "days_in_month": days_in_m,
                    "sealed": True,
                    "aqua_days": None,
                    "aqua_d": None,
                    "aqua_o": None,
                    "aqua_rate": None,
                    "viirs_days": None,
                    "viirs_d": None,
                    "viirs_o": None,
                    "viirs_rate": None,
                    "aqua_status": "sealed",
                    "viirs_status": "sealed",
                    "calibrated_comparisons_available": False,
                })
                continue

            g = grouped.get((yr, mo))
            if g is None or len(g) == 0:
                months.append({
                    "period": period,
                    "year": yr,
                    "month": mo,
                    "label": label,
                    "era_id": era_id,
                    "era_label": era_label,
                    "days_in_month": days_in_m,
                    "sealed": False,
                    "aqua_days": 0,
                    "aqua_d": 0,
                    "aqua_o": 0,
                    "aqua_rate": None,
                    "viirs_days": 0,
                    "viirs_d": 0,
                    "viirs_o": 0,
                    "viirs_rate": None,
                    "aqua_status": "missing",
                    "viirs_status": "pre_launch" if yr < 2012 else "missing",
                    "calibrated_comparisons_available": False,
                })
                continue

            ga = g[g["aqua_file_present"] > 0].dropna(subset=["D_aqua", "O_aqua"])
            a_days = int(len(ga))
            a_d = int(ga["D_aqua"].sum()) if a_days > 0 else 0
            a_o = int(ga["O_aqua"].sum()) if a_days > 0 else 0
            a_rate = round(1000.0 * a_d / a_o, 5) if a_o > 0 else None
            a_status = "complete" if a_days == days_in_m and a_o > 0 else ("partial" if a_days > 0 else "missing")

            gv = g[g["viirs_file_present"] > 0].dropna(subset=["D_viirs", "O_viirs"])
            v_days = int(len(gv))
            v_d = int(gv["D_viirs"].sum()) if v_days > 0 else 0
            v_o = int(gv["O_viirs"].sum()) if v_days > 0 else 0
            v_rate = round(1000.0 * v_d / v_o, 5) if v_o > 0 else None
            if yr < 2012 or (yr == 2012 and mo == 1 and v_days == 0):
                v_status = "pre_launch"
            elif v_days == days_in_m and v_o > 0:
                v_status = "complete"
            elif v_days > 0:
                v_status = "partial"
            else:
                v_status = "missing"

            months.append({
                "period": period,
                "year": yr,
                "month": mo,
                "label": label,
                "era_id": era_id,
                "era_label": era_label,
                "days_in_month": days_in_m,
                "sealed": False,
                "aqua_days": a_days,
                "aqua_d": a_d,
                "aqua_o": a_o,
                "aqua_rate": a_rate,
                "viirs_days": v_days,
                "viirs_d": v_d,
                "viirs_o": v_o,
                "viirs_rate": v_rate,
                "aqua_status": a_status,
                "viirs_status": v_status,
                "calibrated_comparisons_available": bool(yr >= 2022 and a_status == "complete" and v_status == "complete"),
            })

    source_sha = hashlib.sha256(parquet_path.read_bytes()).hexdigest()
    return {
        "schema_version": "tte-long-calendar-v1",
        "region_id": "GAUL-3218",
        "region_name": "California",
        "n_fp_cells": 473731,
        "unit": "detected fire cell-days per 1,000 usable land cell-days",
        "span": "2002-07 to 2025-12 (2020–2021 sealed)",
        "source_products": ["NASA MODIS/061/MYD14A1 (Aqua, 2002–2025)", "NASA VIIRS/002/VNP14A1 (Suomi NPP, 2012–2025)"],
        "source_parquet_sha256": source_sha,
        "n_total_months": len(months),
        "n_modis_observed_months": sum(1 for m in months if m["aqua_rate"] is not None),
        "n_viirs_observed_months": sum(1 for m in months if m["viirs_rate"] is not None),
        "n_sealed_months": sum(1 for m in months if m["sealed"]),
        "era_counts": era_counts,
        "months": months,
    }


def main() -> int:
    art = build_long_california_calendar()
    payload = json.dumps(art, indent=2) + "\n"
    out_paths = [
        ROOT / "benchmark" / "california_long_calendar_2002_2025.json",
        ROOT / "artifact_pipeline" / "build" / "bundle" / "ieee_benchmark" / "california_long_calendar_2002_2025.json",
        ROOT / "frontend" / "public" / "artifacts" / "ieee_benchmark" / "california_long_calendar_2002_2025.json",
    ]
    for p in out_paths:
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(payload, encoding="utf-8")
    print(
        f"Built Long California Calendar: {art['n_total_months']} months "
        f"(MODIS observed={art['n_modis_observed_months']}, VIIRS observed={art['n_viirs_observed_months']}, "
        f"sealed={art['n_sealed_months']})"
    )
    print("Era counts:", art["era_counts"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
