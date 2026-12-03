"""Tests for science.methods.matched_date_experiment."""

from __future__ import annotations

from datetime import date

import pytest

from science.methods.matched_date_experiment import (
    compute_matched_date_diagnostic,
    fit_seasonal_ratio_baseline,
)


def _synth_month_rows(year: int, month: int, missing_viirs_days: set[int]) -> list[dict]:
    rows = []
    for day in range(1, 31):
        # Days 10..15 have a huge wildfire spike
        spike = 400 if 10 <= day <= 15 else 50
        v_pres = 0 if day in missing_viirs_days else 1
        rows.append({
            "ADM1_CODE": 3218,
            "_date": date(year, month, day),
            "date": f"{year}-{month:02d}-{day:02d}",
            "aqua_file_present": 1,
            "viirs_file_present": v_pres,
            "D_aqua": int(spike * 1.4),
            "O_aqua": 100000,
            "D_viirs": spike if v_pres else None,
            "O_viirs": 100000 if v_pres else None,
            "D_aqua_common": int(spike * 1.4) if v_pres else None,
            "D_viirs_common": spike if v_pres else None,
            "O_common": 95000 if v_pres else None,
            "N_fp": 100000,
        })
    return rows


class TestMatchedDateDiagnostic:
    def test_decomposes_missing_date_shift_from_sensor_shift(self) -> None:
        rows = _synth_month_rows(2024, 6, missing_viirs_days={10, 11, 12, 13, 14, 15})
        diag = compute_matched_date_diagnostic(
            rows, adm1_code=3218, year=2024, month=6,
            aqua_baseline_rate=0.90, a_h=1.4, tau=0.05,
        )
        assert diag["aqua_days_present"] == 30
        assert diag["viirs_days_present"] == 24
        assert diag["shared_dates_count"] == 24
        # Full 30d Aqua sees the spike -> increase (> 0.90); VIIRS misses the spike -> decrease (< 0.90)
        assert diag["view_1_available_days"]["aqua_direction"] == "increase"
        assert diag["view_1_available_days"]["viirs_direction"] == "decrease"
        # Restricting Aqua to the same 24 dates drops Aqua dramatically (date-selection shift < 0)
        assert diag["view_2_matched_dates_fixed_aqua"]["date_selection_shift"] < 0
        # Common-pixel ratio recovers ~1.4 even on the 24 non-spike days
        assert diag["view_3_same_date_sensor_and_common_pixel"]["common_pixel_ratio_aqua_over_viirs"] == pytest.approx(1.4, rel=1e-3)

    def test_seasonal_ratio_baseline_refuses_sealed_years(self) -> None:
        rows = _synth_month_rows(2020, 6, missing_viirs_days=set())
        with pytest.raises(RuntimeError, match="Sealed"):
            fit_seasonal_ratio_baseline(rows, adm1_code=3218, fallback_a_h=1.4, training_years=(2020,))

    def test_seasonal_ratio_recovers_exact_monthly_factor(self) -> None:
        rows = _synth_month_rows(2016, 6, missing_viirs_days=set())
        res = fit_seasonal_ratio_baseline(rows, adm1_code=3218, fallback_a_h=1.2, training_years=(2016,))
        assert res["factors_by_month"]["6"] == pytest.approx(1.4, rel=1e-3)
        assert res["factors_by_month"]["1"] == pytest.approx(1.2, rel=1e-3)  # fallback for empty month
