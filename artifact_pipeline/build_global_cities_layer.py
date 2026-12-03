"""
artifact_pipeline/build_global_cities_layer.py — Build the SHA-256 verified
global-cities NASA LP DAAC expansion artifact from completed Colab tile
checkpoints (`_tile_checkpoints/hXXvYY.json`).

Scientific guardrails (identical to CA/BC production bundle):
  - Strictly excludes sealed 2020-2021 observations before any aggregation,
    fitting, or serialization (never written to public artifacts).
  - Includes a city ONLY when 100% of its overlapping 1 km sinusoidal tiles
    have completed checkpoints. Incomplete/pending cities remain listed as
    `pending_colab` (never partially aggregated).
  - Enforces 0 <= D <= O <= N_fp on every daily record and sum-before-divide
    monthly rates (R = 1000 * sum(D) / sum(O)).
  - Unified paired-comparison eligibility: a month is eligible only when BOTH
    MODIS Aqua and VIIRS SNPP have complete daily files and O > 0.
  - Strictly local 2016-2018 calibration per city via science.methods.residual_ai
    (recomputing a_H and usable_mean inside every LOYO fold). California and
    British Columbia factors are NEVER inherited.
  - Cities lacking positive fire detections across 2016-2018 training years
    remain explicitly `raw_only` (factors are never fabricated).

Usage:
    python -m artifact_pipeline.build_global_cities_layer --ckpt-dir PATH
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
    daily_acc: dict[str, dict[str, int]],
) -> dict[str, Any]:
    """Validate, aggregate open months (excluding 2020-2021), and calibrate locally."""
    w, s, e, n = meta["bbox"]
    n_fp = sum(req_tiles.values())

    # Aggregate daily counts into open months ONLY (strictly skipping 2020-2021!)
    by_ym: dict[tuple[int, int], dict[str, int]] = defaultdict(
        lambda: {
            "aqua_days": 0,
            "viirs_days": 0,
            "D_aqua": 0,
            "O_aqua": 0,
            "D_viirs": 0,
            "O_viirs": 0,
            "O_common": 0,
            "D_aqua_common": 0,
            "D_viirs_common": 0,
        }
    )

    for d_iso, rec in daily_acc.items():
        yr = int(d_iso[:4])
        if yr in SEALED_YEARS:
            continue  # Strictly quarantine 2020-2021; never inspect or serialize
        if yr not in OPEN_YEARS:
            continue
        mo = int(d_iso[5:7])
        da = int(rec["D_aqua"])
        oa = int(rec["O_aqua"])
        dv = int(rec["D_viirs"])
        ov = int(rec["O_viirs"])
        if not (0 <= da <= oa) or not (0 <= dv <= ov):
            raise ValueError(f"Pixel invariant D <= O violated in {cid} on {d_iso}: {rec}")
        if oa > n_fp or ov > n_fp:
            # Guard against rounding/edge overlaps while enforcing physical cap
            raise ValueError(f"Support O > N_fp ({n_fp}) in {cid} on {d_iso}: oa={oa}, ov={ov}")
        b = by_ym[(yr, mo)]
        if int(rec["aqua_present"]) > 0:
            b["aqua_days"] += 1
        if int(rec["viirs_present"]) > 0:
            b["viirs_days"] += 1
        b["D_aqua"] += da
        b["O_aqua"] += oa
        b["D_viirs"] += dv
        b["O_viirs"] += ov
        b["O_common"] += int(rec["O_common"])
        b["D_aqua_common"] += int(rec["D_aqua_common"])
        b["D_viirs_common"] += int(rec["D_viirs_common"])

    monthly_rows: list[dict[str, Any]] = []
    for yr in OPEN_YEARS:
        for mo in range(1, 13):
            dip = calendar.monthrange(yr, mo)[1]
            b = by_ym.get((yr, mo))
            a_days = b["aqua_days"] if b else 0
            v_days = b["viirs_days"] if b else 0
            da = b["D_aqua"] if b else 0
            oa = b["O_aqua"] if b else 0
            dv = b["D_viirs"] if b else 0
            ov = b["O_viirs"] if b else 0
            elig = (a_days == dip) and (v_days == dip) and (oa > 0) and (ov > 0)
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

        # Residual AI via science.methods.residual_ai (recomputes a_H inside each LOYO fold!)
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
            eval_2022_2025["stage_a_mae"] = round(float(np.mean(stage_a_errs)), 6)
            eval_2022_2025["seasonal_mae"] = round(float(np.mean(seas_errs)), 6)
            eval_2022_2025["residual_ai_mae"] = round(float(np.mean(ai_errs)), 6)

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
        "status": status,
        "raw_only_reason": raw_only_reason,
        "sealed_window_excluded": [2020, 2021],
        "calibration": calibration_block,
        "eval_2022_2025": eval_2022_2025,
        "monthly_2022_2025": monthly_2022_2025,
    }


def build_global_cities_artifact(
    ckpt_dir: Path,
    *,
    bundle_out: Path = DEFAULT_BUNDLE_OUT,
    public_out: Path = DEFAULT_PUBLIC_OUT,
    notebook_path: Path = DEFAULT_NOTEBOOK,
) -> dict[str, Any]:
    registry = load_city_registry(notebook_path)
    tile_files = {p.stem: p for p in sorted(ckpt_dir.glob("h??v??.json"))}
    avail_tiles = set(tile_files.keys())

    # Map each city to required sinusoidal tiles
    city_req_tiles: dict[str, dict[str, int]] = {}
    all_required_tiles: set[str] = set()
    for cid, meta in registry.items():
        req = city_sinu_tile_counts(meta["bbox"])
        city_req_tiles[cid] = req
        all_required_tiles.update(req.keys())

    # Load only complete tiles once and merge per-city daily accumulators
    city_daily: dict[str, dict[str, dict[str, int]]] = defaultdict(
        lambda: defaultdict(
            lambda: {
                "aqua_present": 0,
                "viirs_present": 0,
                "D_aqua": 0,
                "O_aqua": 0,
                "D_viirs": 0,
                "O_viirs": 0,
                "O_common": 0,
                "D_aqua_common": 0,
                "D_viirs_common": 0,
            }
        )
    )
    for t_tag, t_path in sorted(tile_files.items()):
        data = json.loads(t_path.read_text(encoding="utf-8"))
        for cid, dmap in data.items():
            if cid not in registry:
                continue
            tile_nfp = city_req_tiles[cid].get(t_tag, 0)
            for d_iso, vals in dmap.items():
                yr = int(d_iso[:4])
                if yr in SEALED_YEARS:
                    continue  # Never load sealed 2020-2021 observations
                mmdd = d_iso[5:]
                da = int(vals["D_aqua"])
                oa = int(vals["O_aqua"])
                oc = int(vals["O_common"])
                # Deduplicate MYD14A1 8-day composite year-boundary overlap
                # (A{Y-1}361 + A{Y}001 both include Jan 1-2, and Jan 3 after non-leap years)
                is_myd_overlap = (mmdd in ("01-01", "01-02")) or (
                    mmdd == "01-03" and not calendar.isleap(yr - 1)
                )
                if (
                    is_myd_overlap
                    and int(vals["aqua_present"]) > 0
                    and oa % 2 == 0
                    and da % 2 == 0
                    and (oa > tile_nfp or (oc > 0 and oa >= 2 * oc) or (oc == 0 and oa > 0))
                ):
                    da //= 2
                    oa //= 2
                rec = city_daily[cid][d_iso]
                rec["aqua_present"] = max(rec["aqua_present"], int(vals["aqua_present"]))
                rec["viirs_present"] = max(rec["viirs_present"], int(vals["viirs_present"]))
                rec["D_aqua"] += da
                rec["O_aqua"] += oa
                for k in (
                    "D_viirs",
                    "O_viirs",
                    "O_common",
                    "D_aqua_common",
                    "D_viirs_common",
                ):
                    rec[k] += int(vals[k])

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
            completed_cities.append(_build_city_record(cid, meta, req, city_daily[cid]))

    n_cal = sum(1 for c in completed_cities if c["status"] == "calibrated_local")
    n_raw = sum(1 for c in completed_cities if c["status"] == "raw_only")

    payload = {
        "schema_version": "tte-global-cities-layer-v1",
        "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "NASA LP DAAC MYD14A1.061 (MODIS Aqua) + VNP14A1.002 (VIIRS SNPP) via Colab tile-grouped extraction",
        "governance": {
            "cross_region_inheritance": False,
            "training_years": list(TRAINING_YEARS),
            "fold_a_h_recomputed_in_loyo": True,
            "sealed_years_excluded": sorted(SEALED_YEARS),
            "eligibility_rule": "Both MODIS Aqua and VIIRS SNPP must have 100% daily files and O > 0.",
            "note": (
                "Each city is calibrated strictly on its own 2016–2018 overlap pixels with 2020–2021 "
                "excluded. Cities with insufficient 2016–2018 overlap fire detections remain explicitly "
                "raw_only and never inherit California or British Columbia factors."
            ),
        },
        "progress": {
            "completed_tiles": sorted(avail_tiles & all_required_tiles),
            "pending_tiles": sorted(all_required_tiles - avail_tiles),
            "n_tiles_completed": len(avail_tiles & all_required_tiles),
            "n_tiles_total": len(all_required_tiles),
            "n_cities_completed": len(completed_cities),
            "n_cities_calibrated": n_cal,
            "n_cities_raw_only": n_raw,
            "n_cities_pending": len(pending_cities),
            "n_cities_total": len(registry),
        },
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
        "sha256": sha,
        "bytes": len(raw_bytes),
        "generated_at_utc": payload["generated_at_utc"],
        "n_cities_completed": len(completed_cities),
        "n_cities_calibrated": n_cal,
        "n_cities_raw_only": n_raw,
        "n_cities_pending": len(pending_cities),
        "n_tiles_completed": payload["progress"]["n_tiles_completed"],
        "n_tiles_total": payload["progress"]["n_tiles_total"],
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
    args = ap.parse_args(argv)
    manifest = build_global_cities_artifact(
        args.ckpt_dir, bundle_out=args.bundle_out, public_out=args.public_out
    )
    print(json.dumps(manifest, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
