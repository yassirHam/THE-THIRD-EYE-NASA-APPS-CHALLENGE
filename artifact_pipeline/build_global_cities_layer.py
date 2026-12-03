"""
artifact_pipeline/build_global_cities_layer.py — Build the SHA-256 verified
global-cities NASA LP DAAC expansion artifact from completed Colab tile
checkpoints (`_tile_checkpoints/hXXvYY.json`).

Scientific guardrails (identical to CA/BC production bundle):
  - Strictly excludes sealed 2020-2021 observations before any aggregation,
    fitting, or serialization (never written to public artifacts).
  - Includes a city ONLY when 100% of its overlapping 1 km sinusoidal tiles
    have completed checkpoints. Incomplete/pending cities remain listed as
    `pending_colab`.
  - Per-city, per-sensor, per-date tile completeness (P2 handoff rule Q3):
    a sensor is present on a UTC date ONLY when EVERY expected sinusoidal tile
    overlapping that city reports a valid file on that date. If any expected
    tile is missing for a sensor on a date, that date is unavailable for that
    sensor (partial-tile counts are never pooled and the month is marked
    ineligible).
  - Versioned checkpoints (no value-guessing heuristics):
      * v2 checkpoints (`checkpoint_schema_version == 2`,
        `aqua_dates_deduplicated == True`) are deduplicated at extraction by
        `(tile_tag, date_iso)` and read verbatim with strict `0 <= D <= O <= tile_nfp`.
      * Legacy unversioned v1 checkpoints fail closed by default. Only when
        `legacy_v1_withhold_jan_overlap=True` is explicitly requested are the
        known-ambiguous MYD14A1 8-day year-boundary overlap dates (Jan 1-2,
        and Jan 3 after non-leap years) withheld (making January months
        ineligible until those checkpoints are rebuilt to v2), without ever
        guessing or halving numeric counts.
  - Strictly local 2016-2018 calibration per city via science.methods.residual_ai
    (recomputing a_H and usable_mean inside every LOYO fold). California and
    British Columbia factors are NEVER inherited.
  - Cities lacking positive fire detections across 2016-2018 training years
    remain explicitly `raw_only` (factors are never fabricated).

Usage:
    python -m artifact_pipeline.build_global_cities_layer --ckpt-dir PATH [--legacy-v1-withhold-jan-overlap]
"""

from __future__ import annotations

import argparse
import calendar
import hashlib
import json
import math
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

from science.methods.residual_ai import (
    PairedObservation,
    fit_region_residual_model,
    predict_from_spec,
)

REPO_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_NOTEBOOK = REPO_ROOT / "notebooks" / "THE_THIRD_EYE_Global_NASA_Colab.ipynb"
DEFAULT_BUNDLE_OUT = REPO_ROOT / "artifact_pipeline" / "build" / "bundle" / "global_cities"
DEFAULT_PUBLIC_OUT = REPO_ROOT / "frontend" / "public" / "artifacts" / "global_cities"

CHECKPOINT_SCHEMA_V2 = 2
SEALED_YEARS = {2020, 2021}
TRAINING_YEARS = (2016, 2017, 2018)
DEV_YEAR = 2019
APPLICABILITY_YEARS = (2022, 2023, 2024, 2025)
OPEN_YEARS = TRAINING_YEARS + (DEV_YEAR,) + APPLICABILITY_YEARS

# NASA MODIS/VIIRS 1 km Sinusoidal grid constants (identical to Colab notebook)
SINU_R = 6371007.181
SINU_T = 1111950.5196666666
SINU_X0 = -20015109.354
SINU_Y0 = 10007554.677
TILE_N = 1200
CELL_M = SINU_T / TILE_N


def load_city_registry(notebook_path: Path = DEFAULT_NOTEBOOK) -> dict[str, dict[str, Any]]:
    """Read MOROCCO_CITIES + USA_CITIES registry directly from the Colab notebook."""
    nb = json.loads(notebook_path.read_text(encoding="utf-8"))
    src = next(
        "".join(c["source"])
        for c in nb["cells"]
        if c["cell_type"] == "code" and "MOROCCO_CITIES" in "".join(c["source"])
    )
    ns: dict[str, Any] = {}
    exec(src.split("# --- EDIT HERE ---")[0], ns)
    return dict(ns["ALL_CITIES"])


def city_sinu_tile_counts(bbox_wsen: tuple[float, float, float, float]) -> dict[str, int]:
    """Return {tile_tag: pixel_count} for all 1 km sinusoidal tiles overlapping bbox."""
    w, s, e, n = bbox_wsen
    corners = [(w, s), (e, s), (e, n), (w, n), ((w + e) / 2.0, s), ((w + e) / 2.0, n)]
    hs, vs = [], []
    for lon, lat in corners:
        x = SINU_R * math.radians(lon) * math.cos(math.radians(lat))
        y = SINU_R * math.radians(lat)
        hs.append(int(math.floor((x - SINU_X0) / SINU_T)))
        vs.append(int(math.floor((SINU_Y0 - y) / SINU_T)))

    rows = np.arange(TILE_N, dtype=np.float64) + 0.5
    cols = np.arange(TILE_N, dtype=np.float64) + 0.5
    out: dict[str, int] = {}
    for h in range(min(hs), max(hs) + 1):
        for v in range(min(vs), max(vs) + 1):
            y_vec = SINU_Y0 - v * SINU_T - rows * CELL_M
            lat_vec = np.degrees(y_vec / SINU_R)
            x_vec = SINU_X0 + h * SINU_T + cols * CELL_M
            cos_lat = np.cos(np.radians(lat_vec))[:, None]
            lon_grid = np.degrees(
                x_vec[None, :] / (SINU_R * np.where(np.abs(cos_lat) > 1e-9, cos_lat, 1.0))
            )
            lat_grid = np.broadcast_to(lat_vec[:, None], (TILE_N, TILE_N))
            m = (lon_grid >= w) & (lon_grid <= e) & (lat_grid >= s) & (lat_grid <= n)
            if m.any():
                out[f"h{h:02d}v{v:02d}"] = int(m.sum())
    return out


def is_myd14a1_year_boundary_overlap(year: int, mmdd: str) -> bool:
    """Dates covered by both A{year-1}361 and A{year}001 8-day MYD14A1 composites."""
    return (mmdd in ("01-01", "01-02")) or (mmdd == "01-03" and not calendar.isleap(year - 1))


def parse_checkpoint_file(path: Path) -> tuple[int, bool, dict[str, dict[str, dict[str, Any]]]]:
    """
    Parse a tile checkpoint JSON and return:
        (schema_version, aqua_dates_deduplicated, cities_map)

    v2 format:
        {
          "checkpoint_schema_version": 2,
          "tile_tag": "hXXvYY",
          "aqua_dates_deduplicated": true,
          "viirs_dates_deduplicated": true,
          "cities": { "<cid>": { "<YYYY-MM-DD>": {...} } }
        }
    v1 legacy format:
        { "<cid>": { "<YYYY-MM-DD>": {...} } }
    """
    raw = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(raw, dict) and "checkpoint_schema_version" in raw:
        ver = int(raw["checkpoint_schema_version"])
        dedup = bool(raw.get("aqua_dates_deduplicated", False))
        cities = raw.get("cities", {})
        if not isinstance(cities, dict):
            raise ValueError(f"Malformed v{ver} checkpoint {path.name}: 'cities' must be a dict.")
        return ver, dedup, cities
    if not isinstance(raw, dict):
        raise ValueError(f"Malformed checkpoint {path.name}: expected JSON object.")
    return 1, False, raw


def _pooled_factor(rows: list[dict[str, Any]]) -> float | None:
    d_a = sum(int(r["D_aqua"]) for r in rows)
    o_a = sum(int(r["O_aqua"]) for r in rows)
    d_v = sum(int(r["D_viirs"]) for r in rows)
    o_v = sum(int(r["O_viirs"]) for r in rows)
    if o_a <= 0 or o_v <= 0 or d_a <= 0 or d_v <= 0:
        return None
    ra = 1000.0 * d_a / o_a
    rv = 1000.0 * d_v / o_v
    return float(ra / rv) if rv > 0 else None


def _build_city_record(
    cid: str,
    meta: dict[str, Any],
    req_tiles: dict[str, int],
    daily_by_date: dict[str, dict[str, Any]],
    tile_versions: dict[str, int],
) -> dict[str, Any]:
    """Validate per-tile completeness, aggregate open months (excluding 2020-2021), and calibrate locally."""
    w, s, e, n = meta["bbox"]
    expected_tile_set = set(req_tiles.keys())
    n_fp = sum(req_tiles.values())
    min_ckpt_ver = min(tile_versions[t] for t in expected_tile_set)
    has_legacy_v1 = min_ckpt_ver < CHECKPOINT_SCHEMA_V2

    # Aggregate daily counts into open months ONLY (strictly skipping 2020-2021).
    # Per P2's coverage rule, a sensor is present on a date ONLY when EVERY
    # expected tile for the city delivered that sensor on that date.
    by_ym: dict[tuple[int, int], dict[str, int]] = defaultdict(
        lambda: {
            "aqua_days": 0,
            "viirs_days": 0,
            "aqua_missing_tile_days": 0,
            "viirs_missing_tile_days": 0,
            "aqua_v1_overlap_withheld_days": 0,
            "D_aqua": 0,
            "O_aqua": 0,
            "D_viirs": 0,
            "O_viirs": 0,
            "O_common": 0,
            "D_aqua_common": 0,
            "D_viirs_common": 0,
        }
    )

    for d_iso, rec in daily_by_date.items():
        yr = int(d_iso[:4])
        if yr in SEALED_YEARS:
            continue  # Strictly quarantine 2020-2021; never inspect or serialize
        if yr not in OPEN_YEARS:
            continue
        mo = int(d_iso[5:7])
        b = by_ym[(yr, mo)]

        aqua_tiles_rec: set[str] = rec["aqua_tiles"]
        viirs_tiles_rec: set[str] = rec["viirs_tiles"]
        v1_jan_withheld: bool = bool(rec.get("aqua_v1_overlap_withheld", False))

        # Aqua: require ALL expected tiles for this city on this date
        if v1_jan_withheld:
            b["aqua_v1_overlap_withheld_days"] += 1
        elif aqua_tiles_rec == expected_tile_set:
            da = sum(rec["aqua_by_tile"][t][0] for t in expected_tile_set)
            oa = sum(rec["aqua_by_tile"][t][1] for t in expected_tile_set)
            if not (0 <= da <= oa <= n_fp):
                raise ValueError(
                    f"Aqua pixel invariant failed in {cid} on {d_iso}: D={da}, O={oa}, N_fp={n_fp}"
                )
            b["aqua_days"] += 1
            b["D_aqua"] += da
            b["O_aqua"] += oa
        elif len(aqua_tiles_rec) > 0:
            # Partial-tile day: never count as present and never pool partial-tile D/O
            b["aqua_missing_tile_days"] += 1

        # VIIRS: require ALL expected tiles for this city on this date
        if viirs_tiles_rec == expected_tile_set:
            dv = sum(rec["viirs_by_tile"][t][0] for t in expected_tile_set)
            ov = sum(rec["viirs_by_tile"][t][1] for t in expected_tile_set)
            if not (0 <= dv <= ov <= n_fp):
                raise ValueError(
                    f"VIIRS pixel invariant failed in {cid} on {d_iso}: D={dv}, O={ov}, N_fp={n_fp}"
                )
            b["viirs_days"] += 1
            b["D_viirs"] += dv
            b["O_viirs"] += ov
        elif len(viirs_tiles_rec) > 0:
            # Partial-tile day: never count as present and never pool partial-tile D/O
            b["viirs_missing_tile_days"] += 1

        # Common support requires both sensors complete across ALL expected tiles
        if (not v1_jan_withheld) and aqua_tiles_rec == expected_tile_set and viirs_tiles_rec == expected_tile_set:
            b["O_common"] += sum(rec["common_by_tile"].get(t, (0, 0, 0))[0] for t in expected_tile_set)
            b["D_aqua_common"] += sum(rec["common_by_tile"].get(t, (0, 0, 0))[1] for t in expected_tile_set)
            b["D_viirs_common"] += sum(rec["common_by_tile"].get(t, (0, 0, 0))[2] for t in expected_tile_set)

    monthly_rows: list[dict[str, Any]] = []
    for yr in OPEN_YEARS:
        for mo in range(1, 13):
            dip = calendar.monthrange(yr, mo)[1]
            b = by_ym.get((yr, mo))
            a_days = b["aqua_days"] if b else 0
            v_days = b["viirs_days"] if b else 0
            a_miss_tile = b["aqua_missing_tile_days"] if b else 0
            v_miss_tile = b["viirs_missing_tile_days"] if b else 0
            a_v1_withheld = b["aqua_v1_overlap_withheld_days"] if b else 0
            da = b["D_aqua"] if b else 0
            oa = b["O_aqua"] if b else 0
            dv = b["D_viirs"] if b else 0
            ov = b["O_viirs"] if b else 0
            elig = (
                (a_days == dip)
                and (v_days == dip)
                and (a_miss_tile == 0)
                and (v_miss_tile == 0)
                and (a_v1_withheld == 0)
                and (oa > 0)
                and (ov > 0)
            )
            r_aqua = (1000.0 * da / oa) if oa > 0 else None
            r_viirs = (1000.0 * dv / ov) if ov > 0 else None
            u_frac = min(1.0, max(0.0, ov / (float(n_fp) * dip))) if n_fp > 0 else 0.0
            monthly_rows.append(
                {
                    "year": yr,
                    "month": mo,
                    "ym": f"{yr}-{mo:02d}",
                    "days_in_period": dip,
                    "aqua_days": a_days,
                    "viirs_days": v_days,
                    "aqua_missing_tile_days": a_miss_tile,
                    "viirs_missing_tile_days": v_miss_tile,
                    "aqua_v1_overlap_withheld_days": a_v1_withheld,
                    "paired_eligible": elig,
                    "D_aqua": da,
                    "O_aqua": oa,
                    "D_viirs": dv,
                    "O_viirs": ov,
                    "R_aqua": r_aqua,
                    "R_viirs": r_viirs,
                    "viirs_usable_fraction": u_frac,
                }
            )

    train_elig = [r for r in monthly_rows if r["year"] in TRAINING_YEARS and r["paired_eligible"]]
    dev_elig = [r for r in monthly_rows if r["year"] == DEV_YEAR and r["paired_eligible"]]
    app_rows = [r for r in monthly_rows if r["year"] in APPLICABILITY_YEARS]
    app_elig = [r for r in app_rows if r["paired_eligible"]]

    # Check whether city meets local Stage A calibration support across 2016-2018
    a_h_full = _pooled_factor(train_elig)
    loyo_variants: dict[str, float] = {}
    loyo_ok = a_h_full is not None and len(train_elig) >= 12
    if loyo_ok:
        for hold_yr in TRAINING_YEARS:
            sub = [r for r in train_elig if r["year"] != hold_yr]
            f_sub = _pooled_factor(sub)
            if f_sub is None:
                loyo_ok = False
                break
            loyo_variants[f"ex_{hold_yr}"] = round(f_sub, 6)

    status = "raw_only"
    raw_only_reason: str | None = None
    calibration_block: dict[str, Any] | None = None
    eval_2022_2025: dict[str, Any] = {
        "n_months_total": len(app_rows),
        "n_paired_eligible": len(app_elig),
        "n_partial_withheld": len(app_rows) - len(app_elig),
        "n_missing_tile_days_aqua": sum(r["aqua_missing_tile_days"] for r in app_rows),
        "n_missing_tile_days_viirs": sum(r["viirs_missing_tile_days"] for r in app_rows),
        "aqua_fire_cell_days": sum(r["D_aqua"] for r in app_rows),
        "viirs_fire_cell_days": sum(r["D_viirs"] for r in app_rows),
        "aqua_mean_rate_eligible": (
            round(float(np.mean([r["R_aqua"] for r in app_elig])), 6) if app_elig else None
        ),
        "viirs_mean_rate_eligible": (
            round(float(np.mean([r["R_viirs"] for r in app_elig])), 6) if app_elig else None
        ),
        "raw_mae": (
            round(float(np.mean([abs(r["R_viirs"] - r["R_aqua"]) for r in app_elig])), 6)
            if app_elig
            else None
        ),
        "stage_a_mae": None,
        "seasonal_mae": None,
        "residual_ai_mae": None,
        "best_mae_method": None,
        "ai_beats_stage_a": None,
        "stage_a_beats_raw": None,
        "ai_beats_raw": None,
    }

    residual_spec: dict[str, Any] | None = None
    seasonal_factors: dict[int, float] = {}

    if not loyo_ok or a_h_full is None:
        d_a_tr = sum(r["D_aqua"] for r in train_elig)
        d_v_tr = sum(r["D_viirs"] for r in train_elig)
        raw_only_reason = (
            f"Insufficient 2016–2018 overlap fire detections for local calibration "
            f"(D_aqua={d_a_tr}, D_viirs={d_v_tr} across {len(train_elig)} eligible months). "
            "Kept explicitly raw_only; no external region factor is inherited."
        )
    else:
        status = "calibrated_local"
        stage_a_variants = {"full_training": round(a_h_full, 6), **loyo_variants}

        # Seasonal-factor competitor (per calendar month on 2016-2018; fallback to a_h_full)
        for mo in range(1, 13):
            sub_m = [r for r in train_elig if r["month"] == mo]
            fm = _pooled_factor(sub_m)
            seasonal_factors[mo] = fm if fm is not None else a_h_full

        # Residual AI via science.methods.residual_ai (recomputes a_H inside each LOYO fold)
        def _to_obs(r: dict[str, Any]) -> PairedObservation:
            return PairedObservation(
                region_id=cid,
                region_name=meta["name"],
                year=int(r["year"]),
                season_phase=(int(r["month"]) - 0.5) / 12.0,
                viirs_r=float(r["R_viirs"]),
                viirs_usable_fraction=float(r["viirs_usable_fraction"]),
                aqua_r=float(r["R_aqua"]),
                viirs_d=int(r["D_viirs"]),
                viirs_o=int(r["O_viirs"]),
                aqua_d=int(r["D_aqua"]),
                aqua_o=int(r["O_aqua"]),
                period_label=r["ym"],
            )

        residual_spec = fit_region_residual_model(
            region_id=cid,
            region_name=meta["name"],
            a_h=a_h_full,
            obs_train=[_to_obs(r) for r in train_elig],
            obs_dev=[_to_obs(r) for r in dev_elig],
            abstention_z=1.0,
        )

        # Evaluate all 4 continuous rate predictors on open 2022-2025 paired-eligible months
        if app_elig:
            stage_a_errs = []
            seas_errs = []
            ai_errs = []
            for r in app_elig:
                rv = float(r["R_viirs"])
                ra = float(r["R_aqua"])
                phase = (int(r["month"]) - 0.5) / 12.0
                ai_r, _, _ = predict_from_spec(
                    residual_spec, rv, float(r["viirs_usable_fraction"]), phase, ablate_residual=False
                )
                stage_a_errs.append(abs(a_h_full * rv - ra))
                seas_errs.append(abs(seasonal_factors[int(r["month"])] * rv - ra))
                ai_errs.append(abs(ai_r - ra))
            sa_mae = round(float(np.mean(stage_a_errs)), 6)
            se_mae = round(float(np.mean(seas_errs)), 6)
            ai_mae = round(float(np.mean(ai_errs)), 6)
            rw_mae = float(eval_2022_2025["raw_mae"])
            eval_2022_2025["stage_a_mae"] = sa_mae
            eval_2022_2025["seasonal_mae"] = se_mae
            eval_2022_2025["residual_ai_mae"] = ai_mae
            method_maes = {
                "raw_handover": rw_mae,
                "stage_a_point": sa_mae,
                "seasonal_ratio": se_mae,
                "residual_ai": ai_mae,
            }
            # Deterministic tie-break favoring simpler method first
            eval_2022_2025["best_mae_method"] = min(
                ("raw_handover", "stage_a_point", "seasonal_ratio", "residual_ai"),
                key=lambda k: method_maes[k],
            )
            eval_2022_2025["ai_beats_stage_a"] = ai_mae < sa_mae
            eval_2022_2025["stage_a_beats_raw"] = sa_mae < rw_mae
            eval_2022_2025["ai_beats_raw"] = ai_mae < rw_mae

        env_vals = list(stage_a_variants.values())
        calibration_block = {
            "training_years": list(TRAINING_YEARS),
            "n_training_months": len(train_elig),
            "stage_a_variants": stage_a_variants,
            "stage_a_envelope": [round(min(env_vals), 6), round(max(env_vals), 6)],
            "ridge_lambda": residual_spec["ridge_lambda"],
            "loyo_fold_a_h": residual_spec["loyo_fold_a_h"],
            "fold_a_h_recomputed": bool(residual_spec["error_model"]["fold_a_h_recomputed"]),
            "oof_mae_2016_2018": residual_spec["error_model"]["oof_mae"],
            "oof_base_sigma": residual_spec["error_model"]["base_sigma"],
            "oof_rate_slope": residual_spec["error_model"]["rate_slope"],
        }

    # Compact monthly 2022-2025 series for map explorer inspection (zero 2020-2021 rows!)
    monthly_2022_2025 = []
    for r in app_rows:
        rv = r["R_viirs"]
        ra = r["R_aqua"]
        r_sa = None
        r_ai = None
        if status == "calibrated_local" and rv is not None and a_h_full is not None and residual_spec is not None:
            r_sa = round(a_h_full * rv, 5)
            phase = (int(r["month"]) - 0.5) / 12.0
            pred_ai, _, _ = predict_from_spec(
                residual_spec, float(rv), float(r["viirs_usable_fraction"]), phase, ablate_residual=False
            )
            r_ai = round(pred_ai, 5)
        monthly_2022_2025.append(
            {
                "ym": r["ym"],
                "elig": r["paired_eligible"],
                "a_days": r["aqua_days"],
                "v_days": r["viirs_days"],
                "days": r["days_in_period"],
                "a_miss_tile_days": r["aqua_missing_tile_days"],
                "v_miss_tile_days": r["viirs_missing_tile_days"],
                "r_aqua": round(ra, 5) if ra is not None else None,
                "r_viirs": round(rv, 5) if rv is not None else None,
                "r_stage_a": r_sa,
                "r_ai": r_ai,
            }
        )

    return {
        "city_id": cid,
        "name": meta["name"],
        "country": meta["country"],
        "bbox": [w, s, e, n],
        "lat": round((s + n) / 2.0, 4),
        "lon": round((w + e) / 2.0, 4),
        "n_fp": n_fp,
        "tiles": sorted(req_tiles.keys()),
        "n_tiles_expected": len(expected_tile_set),
        "checkpoint_schema_version": min_ckpt_ver,
        "january_rebuild_required": has_legacy_v1,
        "status": status,
        "raw_only_reason": raw_only_reason,
        "sealed_window_excluded": [2020, 2021],
        "calibration": calibration_block,
        "eval_2022_2025": eval_2022_2025,
        "monthly_2022_2025": monthly_2022_2025,
    }


def _summarize_method_comparison(completed_cities: list[dict[str, Any]]) -> dict[str, Any]:
    """Honest aggregate summary showing where local calibration helps vs where simpler methods win."""
    cal_with_eval = [
        c
        for c in completed_cities
        if c["status"] == "calibrated_local" and c["eval_2022_2025"]["best_mae_method"] is not None
    ]
    winner_counts = {
        "raw_handover": 0,
        "stage_a_point": 0,
        "seasonal_ratio": 0,
        "residual_ai": 0,
    }
    ai_beats_stage_a = 0
    stage_a_beats_raw = 0
    ai_beats_raw = 0
    for c in cal_with_eval:
        ev = c["eval_2022_2025"]
        winner_counts[ev["best_mae_method"]] += 1
        if ev["ai_beats_stage_a"]:
            ai_beats_stage_a += 1
        if ev["stage_a_beats_raw"]:
            stage_a_beats_raw += 1
        if ev["ai_beats_raw"]:
            ai_beats_raw += 1

    n = len(cal_with_eval)
    return {
        "n_calibrated_cities_scored": n,
        "lowest_mae_winner_counts": winner_counts,
        "residual_ai_beats_stage_a_count": ai_beats_stage_a,
        "stage_a_beats_raw_count": stage_a_beats_raw,
        "residual_ai_beats_raw_count": ai_beats_raw,
        "honest_finding": (
            f"Across {n} locally calibrated small-footprint cities (2022–2025 eligible months), "
            f"Residual AI has the lowest MAE of all four methods in {winner_counts['residual_ai']}/{n} cities "
            f"and beats single-factor a_H in {ai_beats_stage_a}/{n} cities; "
            f"single-factor a_H is lowest in {winner_counts['stage_a_point']}/{n}, "
            f"seasonal ratio in {winner_counts['seasonal_ratio']}/{n}, and raw VIIRS in {winner_counts['raw_handover']}/{n}. "
            "Small city boxes (~2,000–8,000 cells) have much sparser fire counts than statewide footprints "
            "(California 474k cells, BC 1.10M cells), showing where local calibration helps and where simpler methods remain competitive."
        ),
    }


def build_global_cities_artifact(
    ckpt_dir: Path,
    *,
    bundle_out: Path = DEFAULT_BUNDLE_OUT,
    public_out: Path = DEFAULT_PUBLIC_OUT,
    notebook_path: Path = DEFAULT_NOTEBOOK,
    registry_override: dict[str, dict[str, Any]] | None = None,
    legacy_v1_withhold_jan_overlap: bool = False,
) -> dict[str, Any]:
    registry = registry_override if registry_override is not None else load_city_registry(notebook_path)
    tile_files = {p.stem: p for p in sorted(ckpt_dir.glob("h??v??.json"))}
    avail_tiles = set(tile_files.keys())

    # Map each city to required sinusoidal tiles
    city_req_tiles: dict[str, dict[str, int]] = {}
    all_required_tiles: set[str] = set()
    for cid, meta in registry.items():
        req = city_sinu_tile_counts(meta["bbox"])
        city_req_tiles[cid] = req
        all_required_tiles.update(req.keys())

    # Track per-(city, date) received tiles strictly (no guessing/halving on counts!)
    city_daily: dict[str, dict[str, dict[str, Any]]] = defaultdict(
        lambda: defaultdict(
            lambda: {
                "aqua_tiles": set(),
                "viirs_tiles": set(),
                "aqua_by_tile": {},
                "viirs_by_tile": {},
                "common_by_tile": {},
                "aqua_v1_overlap_withheld": False,
            }
        )
    )
    tile_versions: dict[str, int] = {}
    legacy_v1_tiles: list[str] = []

    for t_tag, t_path in sorted(tile_files.items()):
        ver, aqua_dedup, cities_data = parse_checkpoint_file(t_path)
        tile_versions[t_tag] = ver
        if ver < CHECKPOINT_SCHEMA_V2 or not aqua_dedup:
            if not legacy_v1_withhold_jan_overlap:
                raise ValueError(
                    f"Checkpoint {t_path.name} is legacy schema v{ver} (aqua_dates_deduplicated={aqua_dedup}). "
                    "Rebuild with v2 extraction-level (tile, date) deduplication, or pass "
                    "--legacy-v1-withhold-jan-overlap to withhold ambiguous January overlap dates without guessing."
                )
            legacy_v1_tiles.append(t_tag)

        for cid, dmap in cities_data.items():
            if cid not in registry:
                continue
            tile_nfp = city_req_tiles[cid].get(t_tag, 0)
            if tile_nfp <= 0:
                continue
            for d_iso, vals in dmap.items():
                yr = int(d_iso[:4])
                if yr in SEALED_YEARS:
                    continue  # Never load sealed 2020-2021 observations
                if yr not in OPEN_YEARS:
                    continue
                rec = city_daily[cid][d_iso]
                mmdd = d_iso[5:]

                # Aqua: v2 read verbatim; legacy v1 withholds ambiguous MYD14A1 Jan 1-3 overlap dates
                if int(vals.get("aqua_present", 0)) > 0:
                    if (ver < CHECKPOINT_SCHEMA_V2 or not aqua_dedup) and is_myd14a1_year_boundary_overlap(yr, mmdd):
                        rec["aqua_v1_overlap_withheld"] = True
                    else:
                        da = int(vals["D_aqua"])
                        oa = int(vals["O_aqua"])
                        if not (0 <= da <= oa <= tile_nfp):
                            raise ValueError(
                                f"Aqua tile invariant failed in {t_tag}/{cid} on {d_iso}: "
                                f"D={da}, O={oa}, tile_nfp={tile_nfp} (schema v{ver})"
                            )
                        rec["aqua_tiles"].add(t_tag)
                        rec["aqua_by_tile"][t_tag] = (da, oa)

                # VIIRS: always 1 file per tile-day; strict tile invariant check
                if int(vals.get("viirs_present", 0)) > 0:
                    dv = int(vals["D_viirs"])
                    ov = int(vals["O_viirs"])
                    if not (0 <= dv <= ov <= tile_nfp):
                        raise ValueError(
                            f"VIIRS tile invariant failed in {t_tag}/{cid} on {d_iso}: "
                            f"D={dv}, O={ov}, tile_nfp={tile_nfp} (schema v{ver})"
                        )
                    rec["viirs_tiles"].add(t_tag)
                    rec["viirs_by_tile"][t_tag] = (dv, ov)

                if int(vals.get("aqua_present", 0)) > 0 and int(vals.get("viirs_present", 0)) > 0:
                    rec["common_by_tile"][t_tag] = (
                        int(vals.get("O_common", 0)),
                        int(vals.get("D_aqua_common", 0)),
                        int(vals.get("D_viirs_common", 0)),
                    )

    completed_cities: list[dict[str, Any]] = []
    pending_cities: list[dict[str, Any]] = []

    for cid, meta in registry.items():
        req = city_req_tiles[cid]
        missing_tiles = sorted(set(req.keys()) - avail_tiles)
        if missing_tiles:
            w, s, e, n = meta["bbox"]
            pending_cities.append(
                {
                    "city_id": cid,
                    "name": meta["name"],
                    "country": meta["country"],
                    "bbox": [w, s, e, n],
                    "lat": round((s + n) / 2.0, 4),
                    "lon": round((w + e) / 2.0, 4),
                    "n_fp": sum(req.values()),
                    "tiles": sorted(req.keys()),
                    "missing_tiles": missing_tiles,
                    "status": "pending_colab",
                }
            )
        else:
            completed_cities.append(
                _build_city_record(cid, meta, req, city_daily[cid], tile_versions)
            )

    n_cal = sum(1 for c in completed_cities if c["status"] == "calibrated_local")
    n_raw = sum(1 for c in completed_cities if c["status"] == "raw_only")
    method_comp = _summarize_method_comparison(completed_cities)

    payload = {
        "schema_version": "tte-global-cities-layer-v2",
        "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "NASA LP DAAC MYD14A1.061 (MODIS Aqua) + VNP14A1.002 (VIIRS SNPP) via Colab tile-grouped extraction",
        "governance": {
            "cross_region_inheritance": False,
            "training_years": list(TRAINING_YEARS),
            "fold_a_h_recomputed_in_loyo": True,
            "per_tile_daily_completeness_enforced": True,
            "january_value_heuristic_removed": True,
            "sealed_years_excluded": sorted(SEALED_YEARS),
            "legacy_v1_tiles_with_jan_withheld": sorted(legacy_v1_tiles),
            "eligibility_rule": (
                "Both MODIS Aqua and VIIRS SNPP must deliver EVERY expected sinusoidal tile on EVERY day "
                "of the month with O > 0 (zero missing-tile days and zero ambiguous v1 overlap days)."
            ),
            "note": (
                "Each city is calibrated strictly on its own 2016–2018 overlap pixels with 2020–2021 "
                "excluded. Multi-tile cities require all overlapping tiles on each UTC date. "
                "Legacy v1 checkpoints have ambiguous MYD14A1 Jan 1–3 overlap days withheld (never guessed or halved) "
                "until rebuilt with v2 extraction-level (tile, date) deduplication."
            ),
        },
        "progress": {
            "completed_tiles": sorted(avail_tiles & all_required_tiles),
            "pending_tiles": sorted(all_required_tiles - avail_tiles),
            "legacy_v1_tiles": sorted(legacy_v1_tiles),
            "v2_tiles": sorted((avail_tiles & all_required_tiles) - set(legacy_v1_tiles)),
            "n_tiles_completed": len(avail_tiles & all_required_tiles),
            "n_tiles_total": len(all_required_tiles),
            "n_cities_completed": len(completed_cities),
            "n_cities_calibrated": n_cal,
            "n_cities_raw_only": n_raw,
            "n_cities_pending": len(pending_cities),
            "n_cities_total": len(registry),
        },
        "method_comparison_summary": method_comp,
        "cities": completed_cities,
        "pending_cities": pending_cities,
    }

    # Final sealed-window safety assertion on serialized bytes
    raw_bytes = json.dumps(payload, indent=2, sort_keys=True, allow_nan=False).encode("utf-8")
    for c in payload["cities"]:
        for m in c["monthly_2022_2025"]:
            if m["ym"].startswith(("2020-", "2021-")):
                raise RuntimeError(f"Sealed month leaked into {c['city_id']}: {m['ym']}")
    sha = hashlib.sha256(raw_bytes).hexdigest()

    manifest = {
        "artifact": "global_cities_summary.json",
        "schema_version": payload["schema_version"],
        "sha256": sha,
        "bytes": len(raw_bytes),
        "generated_at_utc": payload["generated_at_utc"],
        "n_cities_completed": len(completed_cities),
        "n_cities_calibrated": n_cal,
        "n_cities_raw_only": n_raw,
        "n_cities_pending": len(pending_cities),
        "n_tiles_completed": payload["progress"]["n_tiles_completed"],
        "n_tiles_total": payload["progress"]["n_tiles_total"],
        "n_legacy_v1_tiles": len(legacy_v1_tiles),
        "method_comparison_summary": method_comp,
    }
    manifest_bytes = (json.dumps(manifest, indent=2, sort_keys=True) + "\n").encode("utf-8")

    for target_dir in (bundle_out, public_out):
        target_dir.mkdir(parents=True, exist_ok=True)
        (target_dir / "global_cities_summary.json").write_bytes(raw_bytes)
        (target_dir / "manifest.json").write_bytes(manifest_bytes)

    return manifest


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Build global cities layer from completed Colab tile checkpoints.")
    ap.add_argument("--ckpt-dir", type=Path, required=True, help="Directory holding completed hXXvYY.json files.")
    ap.add_argument("--bundle-out", type=Path, default=DEFAULT_BUNDLE_OUT)
    ap.add_argument("--public-out", type=Path, default=DEFAULT_PUBLIC_OUT)
    ap.add_argument(
        "--legacy-v1-withhold-jan-overlap",
        action="store_true",
        help="Allow legacy unversioned v1 checkpoints by withholding ambiguous Jan 1-3 MYD14A1 overlap dates (never halving).",
    )
    args = ap.parse_args(argv)
    manifest = build_global_cities_artifact(
        args.ckpt_dir,
        bundle_out=args.bundle_out,
        public_out=args.public_out,
        legacy_v1_withhold_jan_overlap=args.legacy_v1_withhold_jan_overlap,
    )
    print(json.dumps(manifest, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
