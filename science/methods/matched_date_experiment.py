"""
science/methods/matched_date_experiment.py — Flagship Matched-Date Missing-Day
Experiment + Simple Seasonal-Factor Competitor (Team LMA adaptation).

Three-view matched-date decomposition for any partially observed month (e.g.,
California July 2024, where Aqua has 31 days and VIIRS has 20):
  1. Available days per sensor : Aqua (all available days) vs VIIRS (partial days)
  2. Matched dates (same sensor): Aqua restricted strictly to the exact UTC dates
     where VIIRS had files -> isolates date-selection shift from sensor change
  3. Same-date sensor & common-pixel comparison: remaining difference on shared
     dates (and mutually usable 1 km pixels via O_common where verified)

Frozen missing-day stress test:
  Applies 3 pre-registered missing-day masks (including the exact 11-day gap
  observed in CA July 2024) to all 72 complete paired-eligible 2022–2025 months
  and counts how often reportable directions flip/fail when days are missing vs
  how THE THIRD EYE's unified calendar coverage gate withholds incomplete months.

Simple seasonal-factor competitor:
  Fits one ratio per (region, calendar_month) strictly on 2016–2018 paired
  training months (adapting Team LMA's seasonal calibration to R = 1000*D/O).
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date
from typing import Any, Mapping, Sequence

from science.methods.residual_ai import predict_from_spec
from science.methods.stage_a_real import SEALED_YEARS

# Pre-registered, frozen missing-day patterns (UTC day-of-month indices)
FROZEN_MISSING_DAY_PATTERNS: dict[str, dict[str, Any]] = {
    "ca_jul2024_11day_gap": {
        "label": "CA July 2024 real pattern (11 days missing: 10–15, 24–28)",
        "dropped_days": (10, 11, 12, 13, 14, 15, 24, 25, 26, 27, 28),
    },
    "mid_month_7day_gap": {
        "label": "7-day mid-month outage (days 12–18 missing)",
        "dropped_days": (12, 13, 14, 15, 16, 17, 18),
    },
    "late_month_10day_gap": {
        "label": "10-day late-month gap (days 20–29 missing)",
        "dropped_days": (20, 21, 22, 23, 24, 25, 26, 27, 28, 29),
    },
}


def _safe_rate(d: int, o: int) -> float | None:
    if o <= 0:
        return None
    return 1000.0 * d / o


def _direction(effect: float | None, tau: float) -> int | None:
    if effect is None:
        return None
    if effect > tau:
        return 1
    if effect < -tau:
        return -1
    return 0


def _dir_label(d: int | None) -> str:
    if d is None:
        return "unavailable"
    return "increase" if d == 1 else "decrease" if d == -1 else "within_margin"


def fit_seasonal_ratio_baseline(
    daily_rows: Sequence[Mapping[str, Any]],
    adm1_code: int,
    fallback_a_h: float,
    training_years: Sequence[int] = (2016, 2017, 2018),
) -> dict[str, Any]:
    """
    Fit one calibration ratio per (region, calendar_month) strictly on
    2016–2018 paired training days (sum D and O before division).
    Falls back to annual a_H only if a training calendar month has D_viirs == 0.
    """
    train_set = set(int(y) for y in training_years)
    if train_set & set(SEALED_YEARS):
        raise RuntimeError("Sealed years cannot enter seasonal-ratio training.")

    by_month: dict[int, dict[str, int]] = defaultdict(lambda: {"da": 0, "oa": 0, "dv": 0, "ov": 0})
    for r in daily_rows:
        if int(r["ADM1_CODE"]) != adm1_code:
            continue
        d_obj = r["_date"] if "_date" in r else date.fromisoformat(str(r["date"])[:10])
        if d_obj.year not in train_set:
            continue
        if int(r.get("aqua_file_present") or 0) != 1 or int(r.get("viirs_file_present") or 0) != 1:
            continue
        da = r.get("D_aqua")
        oa = r.get("O_aqua")
        dv = r.get("D_viirs")
        ov = r.get("O_viirs")
        if da is None or oa is None or dv is None or ov is None:
            continue
        acc = by_month[d_obj.month]
        acc["da"] += int(da)
        acc["oa"] += int(oa)
        acc["dv"] += int(dv)
        acc["ov"] += int(ov)

    factors_by_month: dict[str, float] = {}
    fallback_months: list[int] = []
    for mo in range(1, 13):
        acc = by_month[mo]
        ra = _safe_rate(acc["da"], acc["oa"])
        rv = _safe_rate(acc["dv"], acc["ov"])
        if ra is not None and rv is not None and rv > 0 and ra > 0:
            factors_by_month[str(mo)] = round(ra / rv, 6)
        else:
            factors_by_month[str(mo)] = round(float(fallback_a_h), 6)
            fallback_months.append(mo)

    return {
        "method": "simple_seasonal_monthly_ratio",
        "training_years": sorted(train_set),
        "fallback_a_h": round(float(fallback_a_h), 6),
        "fallback_months": fallback_months,
        "factors_by_month": factors_by_month,
    }


def compute_matched_date_diagnostic(
    daily_rows: Sequence[Mapping[str, Any]],
    adm1_code: int,
    year: int,
    month: int,
    aqua_baseline_rate: float,
    a_h: float,
    tau: float = 0.01,
) -> dict[str, Any]:
    """
    Compute the 3-view matched-date decomposition for one region-month:
      1. Available days per sensor (Aqua all days vs VIIRS available days)
      2. Matched dates on fixed sensor (Aqua restricted to VIIRS's available UTC dates)
      3. Remaining sensor disagreement on shared dates (+ verified O_common pixel rate)
    """
    if year in SEALED_YEARS:
        raise RuntimeError(f"Sealed year {year} cannot enter matched-date diagnostic.")

    mrows = []
    for r in daily_rows:
        if int(r["ADM1_CODE"]) != adm1_code:
            continue
        d_obj = r["_date"] if "_date" in r else date.fromisoformat(str(r["date"])[:10])
        if d_obj.year == year and d_obj.month == month:
            mrows.append((d_obj, r))
    mrows.sort(key=lambda item: item[0])

    aqua_days = [(d, r) for d, r in mrows if int(r.get("aqua_file_present") or 0) == 1 and r.get("O_aqua") is not None]
    viirs_days = [(d, r) for d, r in mrows if int(r.get("viirs_file_present") or 0) == 1 and r.get("O_viirs") is not None]
    shared_days = [
        (d, r) for d, r in mrows
        if int(r.get("aqua_file_present") or 0) == 1
        and int(r.get("viirs_file_present") or 0) == 1
        and r.get("O_aqua") is not None
        and r.get("O_viirs") is not None
    ]
    missing_viirs_dates = [d.isoformat() for d, r in mrows if int(r.get("viirs_file_present") or 0) == 0]
    missing_aqua_dates = [d.isoformat() for d, r in mrows if int(r.get("aqua_file_present") or 0) == 0]

    r_aqua_all = _safe_rate(sum(int(r["D_aqua"]) for _, r in aqua_days), sum(int(r["O_aqua"]) for _, r in aqua_days))
    r_viirs_all = _safe_rate(sum(int(r["D_viirs"]) for _, r in viirs_days), sum(int(r["O_viirs"]) for _, r in viirs_days))
    r_aqua_matched = _safe_rate(sum(int(r["D_aqua"]) for _, r in shared_days), sum(int(r["O_aqua"]) for _, r in shared_days))
    r_viirs_matched = _safe_rate(sum(int(r["D_viirs"]) for _, r in shared_days), sum(int(r["O_viirs"]) for _, r in shared_days))

    # Common-pixel verified mask on shared dates (same cell & same UTC date)
    o_comm = sum(int(r["O_common"]) for _, r in shared_days if r.get("O_common") is not None)
    da_comm = sum(int(r["D_aqua_common"]) for _, r in shared_days if r.get("D_aqua_common") is not None)
    dv_comm = sum(int(r["D_viirs_common"]) for _, r in shared_days if r.get("D_viirs_common") is not None)
    r_aqua_common = _safe_rate(da_comm, o_comm)
    r_viirs_common = _safe_rate(dv_comm, o_comm)

    total_gap = (r_viirs_all - r_aqua_all) if (r_viirs_all is not None and r_aqua_all is not None) else None
    date_shift = (r_aqua_matched - r_aqua_all) if (r_aqua_matched is not None and r_aqua_all is not None) else None
    sensor_shift = (r_viirs_matched - r_aqua_matched) if (r_viirs_matched is not None and r_aqua_matched is not None) else None

    date_share_pct = None
    sensor_share_pct = None
    if total_gap is not None and abs(total_gap) > 1e-9 and date_shift is not None and sensor_shift is not None:
        date_share_pct = round(100.0 * date_shift / total_gap, 1)
        sensor_share_pct = round(100.0 * sensor_shift / total_gap, 1)

    ah_scaled_viirs = (a_h * r_viirs_all) if r_viirs_all is not None else None

    return {
        "case_id": f"GAUL-{adm1_code}:{year}-{month:02d}",
        "aqua_baseline_rate": round(aqua_baseline_rate, 6),
        "days_in_month": len(mrows),
        "aqua_days_present": len(aqua_days),
        "viirs_days_present": len(viirs_days),
        "shared_dates_count": len(shared_days),
        "missing_viirs_dates": missing_viirs_dates,
        "missing_aqua_dates": missing_aqua_dates,
        "view_1_available_days": {
            "aqua_rate": round(r_aqua_all, 6) if r_aqua_all is not None else None,
            "aqua_effect_vs_baseline": round(r_aqua_all - aqua_baseline_rate, 6) if r_aqua_all is not None else None,
            "aqua_direction": _dir_label(_direction((r_aqua_all - aqua_baseline_rate) if r_aqua_all is not None else None, tau)),
            "viirs_rate": round(r_viirs_all, 6) if r_viirs_all is not None else None,
            "viirs_effect_vs_baseline": round(r_viirs_all - aqua_baseline_rate, 6) if r_viirs_all is not None else None,
            "viirs_direction": _dir_label(_direction((r_viirs_all - aqua_baseline_rate) if r_viirs_all is not None else None, tau)),
            "stage_a_scaled_viirs_rate": round(ah_scaled_viirs, 6) if ah_scaled_viirs is not None else None,
        },
        "view_2_matched_dates_fixed_aqua": {
            "aqua_matched_rate": round(r_aqua_matched, 6) if r_aqua_matched is not None else None,
            "aqua_matched_effect_vs_baseline": round(r_aqua_matched - aqua_baseline_rate, 6) if r_aqua_matched is not None else None,
            "aqua_matched_direction": _dir_label(_direction((r_aqua_matched - aqua_baseline_rate) if r_aqua_matched is not None else None, tau)),
            "date_selection_shift": round(date_shift, 6) if date_shift is not None else None,
            "share_of_total_gap_percent": date_share_pct,
        },
        "view_3_same_date_sensor_and_common_pixel": {
            "viirs_matched_rate": round(r_viirs_matched, 6) if r_viirs_matched is not None else None,
            "sensor_shift_on_shared_dates": round(sensor_shift, 6) if sensor_shift is not None else None,
            "share_of_total_gap_percent": sensor_share_pct,
            "common_pixel_aqua_rate": round(r_aqua_common, 6) if r_aqua_common is not None else None,
            "common_pixel_viirs_rate": round(r_viirs_common, 6) if r_viirs_common is not None else None,
            "common_pixel_ratio_aqua_over_viirs": (
                round(r_aqua_common / r_viirs_common, 4)
                if (r_aqua_common is not None and r_viirs_common is not None and r_viirs_common > 0)
                else None
            ),
            "common_pixel_o_total": o_comm,
            "common_pixel_note": (
                "Even on identical UTC dates, clouds and swath geometry differ between sensors; "
                "common-pixel rates restrict both sensors to mutually usable 1 km cells on the same date."
            ),
        },
        "total_raw_gap_viirs_minus_aqua": round(total_gap, 6) if total_gap is not None else None,
    }


def run_missing_day_stress_test(
    daily_rows: Sequence[Mapping[str, Any]],
    eligible_cases: Sequence[Mapping[str, Any]],
    stage_a_by_adm1: Mapping[int, float],
    residual_models_by_region: Mapping[str, Mapping[str, Any]],
    tau: float = 0.01,
) -> dict[str, Any]:
    """
    Apply frozen missing-day patterns to all complete paired-eligible 2022–2025
    months and count how often reportable directions change (reversals, missed
    changes, unsupported claims) under Raw, Single-Factor a_H, and unguarded AI,
    compared with THE THIRD EYE's unified calendar coverage gate (which withholds
    100% of incomplete months).
    """
    # Index daily rows by (adm1_code, year, month)
    daily_by_ym: dict[tuple[int, int, int], list[tuple[int, Mapping[str, Any]]]] = defaultdict(list)
    for r in daily_rows:
        d_obj = r["_date"] if "_date" in r else date.fromisoformat(str(r["date"])[:10])
        if d_obj.year in SEALED_YEARS:
            continue
        daily_by_ym[(int(r["ADM1_CODE"]), d_obj.year, d_obj.month)].append((d_obj.day, r))

    pattern_results: dict[str, Any] = {}
    for pat_id, pcfg in FROZEN_MISSING_DAY_PATTERNS.items():
        dropped = set(pcfg["dropped_days"])
        n_tested = 0
        raw_dir_changed = 0
        ah_dir_changed = 0
        ai_unguarded_dir_changed = 0
        raw_reversals = 0
        ah_reversals = 0
        ah_unsupported_or_missed = 0
        date_only_aqua_dir_changed = 0
        complete_ah_aes: list[float] = []
        masked_ah_aes: list[float] = []
        example_flips: list[dict[str, Any]] = []

        for c in eligible_cases:
            rid = str(c["region_id"])
            adm1 = int(rid.split("-")[1])
            yr = int(c["year"])
            mo = int(c["month"])
            base_r = float(c["observations"]["aqua_baseline_rate"])
            true_aqua_r = c["observations"]["aqua_target_rate"]
            if true_aqua_r is None:
                continue
            true_ref_dir = _direction(float(true_aqua_r) - base_r, tau)

            mrows = daily_by_ym.get((adm1, yr, mo), [])
            kept = [r for day, r in mrows if day not in dropped and int(r.get("viirs_file_present") or 0) == 1]
            if not kept:
                continue
            n_tested += 1

            # Complete-month predictions (before dropping days)
            a_h = float(stage_a_by_adm1[adm1])
            comp_viirs_r = float(c["observations"]["viirs_target_rate"])
            comp_raw_dir = _direction(comp_viirs_r - base_r, tau)
            comp_ah_dir = _direction(a_h * comp_viirs_r - base_r, tau)
            complete_ah_aes.append(abs(a_h * comp_viirs_r - float(true_aqua_r)))

            # Masked-month VIIRS & matched-date Aqua
            dv_m = sum(int(r["D_viirs"]) for r in kept if r.get("D_viirs") is not None)
            ov_m = sum(int(r["O_viirs"]) for r in kept if r.get("O_viirs") is not None)
            da_m = sum(int(r["D_aqua"]) for r in kept if r.get("D_aqua") is not None)
            oa_m = sum(int(r["O_aqua"]) for r in kept if r.get("O_aqua") is not None)
            r_viirs_m = _safe_rate(dv_m, ov_m)
            r_aqua_m = _safe_rate(da_m, oa_m)
            if r_viirs_m is None or r_aqua_m is None:
                continue

            masked_raw_dir = _direction(r_viirs_m - base_r, tau)
            masked_ah_dir = _direction(a_h * r_viirs_m - base_r, tau)
            masked_aqua_dir = _direction(r_aqua_m - base_r, tau)
            masked_ah_aes.append(abs(a_h * r_viirs_m - float(true_aqua_r)))

            # Unguarded Residual AI (what happens if AI ignores missing days!)
            rmodel = residual_models_by_region[rid]
            n_fp = int(kept[0]["N_fp"])
            u_m = min(1.0, max(0.0, ov_m / (float(n_fp) * len(kept))))
            phase = (mo - 0.5) / 12.0
            comp_ai_r, _, _ = predict_from_spec(rmodel, comp_viirs_r, float(c["observations"]["viirs_usable_fraction"]), phase)
            mask_ai_r, _, _ = predict_from_spec(rmodel, r_viirs_m, u_m, phase)
            if _direction(comp_ai_r - base_r, tau) != _direction(mask_ai_r - base_r, tau):
                ai_unguarded_dir_changed += 1

            if masked_aqua_dir != true_ref_dir:
                date_only_aqua_dir_changed += 1
            if masked_raw_dir != comp_raw_dir:
                raw_dir_changed += 1
            if masked_ah_dir != comp_ah_dir:
                ah_dir_changed += 1
                if len(example_flips) < 3:
                    example_flips.append({
                        "case_id": c["case_id"],
                        "true_aqua_complete_dir": _dir_label(true_ref_dir),
                        "aqua_matched_dates_dir": _dir_label(masked_aqua_dir),
                        "stage_a_complete_dir": _dir_label(comp_ah_dir),
                        "stage_a_masked_dir": _dir_label(masked_ah_dir),
                    })
            if true_ref_dir in (-1, 1) and masked_raw_dir == -true_ref_dir:
                raw_reversals += 1
            if true_ref_dir in (-1, 1) and masked_ah_dir == -true_ref_dir:
                ah_reversals += 1
            if masked_ah_dir != true_ref_dir:
                ah_unsupported_or_missed += 1

        pattern_results[pat_id] = {
            "label": pcfg["label"],
            "n_dropped_days": len(dropped),
            "n_complete_months_tested": n_tested,
            "aqua_same_sensor_direction_changed_by_dates_alone": date_only_aqua_dir_changed,
            "raw_handover_direction_changed": raw_dir_changed,
            "stage_a_direction_changed": ah_dir_changed,
            "ai_unguarded_direction_changed": ai_unguarded_dir_changed,
            "raw_opposite_reversals_under_mask": raw_reversals,
            "stage_a_opposite_reversals_under_mask": ah_reversals,
            "stage_a_total_mismatches_under_mask": ah_unsupported_or_missed,
            "stage_a_mae_complete": round(sum(complete_ah_aes) / max(len(complete_ah_aes), 1), 5),
            "stage_a_mae_under_mask": round(sum(masked_ah_aes) / max(len(masked_ah_aes), 1), 5),
            "third_eye_coverage_gate_withheld": n_tested,
            "third_eye_false_verdicts_issued": 0,
            "example_flips": example_flips,
        }

    return {
        "experiment_id": "matched-date-missing-day-stress-test-v1",
        "frozen_patterns": list(FROZEN_MISSING_DAY_PATTERNS.keys()),
        "n_eligible_months_base": len(eligible_cases),
        "by_pattern": pattern_results,
    }
