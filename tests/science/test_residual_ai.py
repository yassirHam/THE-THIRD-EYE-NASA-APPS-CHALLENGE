"""Tests for science.methods.residual_ai and science.methods.reversal."""

from __future__ import annotations

import math

import pytest

from science.methods.residual_ai import (
    PairedObservation,
    fit_region_residual_model,
    predict_from_spec,
)
from science.methods.reversal import compute_reversal_analysis


def _synth_obs(year: int, n_weeks: int = 26) -> list[PairedObservation]:
    """Synthetic seasonal paired data where true ratio varies with season."""
    obs = []
    for i in range(n_weeks):
        phase = (i + 0.5) / n_weeks
        viirs_r = 0.05 + 0.15 * max(0.0, math.sin(math.pi * phase))
        usable = 0.55 + 0.35 * math.sin(math.pi * phase)
        # True factor is 1.40 + 0.25 * cos(2*pi*phase) -> higher in winter, lower in summer
        true_factor = 1.40 + 0.25 * math.cos(2.0 * math.pi * phase)
        aqua_r = max(0.0, true_factor * viirs_r)
        obs.append(
            PairedObservation(
                region_id="SYNTH-R1",
                region_name="Synthetic Region",
                year=year,
                season_phase=phase,
                viirs_r=viirs_r,
                viirs_usable_fraction=usable,
                aqua_r=aqua_r,
                viirs_d=int(round(viirs_r * 1000)),
                viirs_o=1_000_000,
                aqua_d=int(round(aqua_r * 1000)),
                aqua_o=1_000_000,
                period_label=f"{year}-W{i+1:02d}",
            )
        )
    return obs


class TestResidualAI:
    def test_learns_seasonal_residual_and_improves_dev_mae(self) -> None:
        train = _synth_obs(2016) + _synth_obs(2017) + _synth_obs(2018)
        dev = _synth_obs(2019)
        spec = fit_region_residual_model(
            region_id="SYNTH-R1",
            region_name="Synthetic Region",
            a_h=1.40,
            obs_train=train,
            obs_dev=dev,
        )
        assert spec["dev_diagnostics"]["residual_ai_mae"] < spec["dev_diagnostics"]["stage_a_mae"]
        assert len(spec["top_learned_effects"]) == 5
        assert len(spec["seasonal_effective_factor_profile"]) == 12

    def test_ablation_removes_residual_exactly(self) -> None:
        train = _synth_obs(2016) + _synth_obs(2017) + _synth_obs(2018)
        dev = _synth_obs(2019)
        spec = fit_region_residual_model(
            region_id="SYNTH-R1",
            region_name="Synthetic Region",
            a_h=1.40,
            obs_train=train,
            obs_dev=dev,
        )
        pred_ab, delta_ab, sigma_ab = predict_from_spec(
            spec, viirs_r=0.10, viirs_usable_fraction=0.75, season_phase=0.5, ablate_residual=True
        )
        assert delta_ab == pytest.approx(0.0)
        assert pred_ab == pytest.approx(0.14)
        assert sigma_ab > 0.0

    def test_refuses_sealed_years(self) -> None:
        train = _synth_obs(2020)
        dev = _synth_obs(2019)
        with pytest.raises(RuntimeError, match="Sealed year 2020"):
            fit_region_residual_model("SYNTH-R1", "Synthetic", 1.4, train, dev)

    def test_loyo_recomputes_a_h_inside_each_fold_without_heldout_leakage(self) -> None:
        """Held-out training year must never influence its own fold a_H or OOF prediction."""
        from science.methods.residual_ai import _fit_ridge, _predict_ridge, _prepare_loyo_folds

        # Construct 3 training years with deliberately different sensor ratios
        def _year_with_ratio(year: int, factor: float) -> list[PairedObservation]:
            out = []
            for i in range(12):
                phase = (i + 0.5) / 12
                viirs_r = 0.08 + 0.04 * math.sin(math.pi * phase)
                aqua_r = factor * viirs_r
                out.append(
                    PairedObservation(
                        region_id="SYNTH-R1",
                        region_name="Synthetic",
                        year=year,
                        season_phase=phase,
                        viirs_r=viirs_r,
                        viirs_usable_fraction=0.70 + 0.05 * (year - 2016),
                        aqua_r=aqua_r,
                        viirs_d=int(round(viirs_r * 10_000)),
                        viirs_o=10_000_000,
                        aqua_d=int(round(aqua_r * 10_000)),
                        aqua_o=10_000_000,
                        period_label=f"{year}-W{i+1:02d}",
                    )
                )
            return out

        obs_a = _year_with_ratio(2016, 1.30) + _year_with_ratio(2017, 1.40) + _year_with_ratio(2018, 1.50)
        obs_b = _year_with_ratio(2016, 1.30) + _year_with_ratio(2017, 1.40) + _year_with_ratio(2018, 4.50)

        folds_a = {f["hold_yr"]: f for f in _prepare_loyo_folds(obs_a, fallback_a_h=9.99)}
        folds_b = {f["hold_yr"]: f for f in _prepare_loyo_folds(obs_b, fallback_a_h=9.99)}

        # Held-out 2018 fold must have identical a_h, usable_mean, X_tr, y_tr, and OOF prediction
        fa, fb = folds_a[2018], folds_b[2018]
        assert fa["a_h_recomputed"] is True
        assert fa["a_h"] == pytest.approx(fb["a_h"], rel=1e-12)
        assert fa["a_h"] == pytest.approx(1.35, rel=1e-3)
        assert fa["usable_mean"] == pytest.approx(fb["usable_mean"], rel=1e-12)

        ic_a, w_a, m_a, s_a = _fit_ridge(fa["X_tr"], fa["y_tr"], 10.0)
        ic_b, w_b, m_b, s_b = _fit_ridge(fb["X_tr"], fb["y_tr"], 10.0)
        pred_a = fa["a_h"] * fa["viirs_va"] + _predict_ridge(fa["X_va"], ic_a, w_a, m_a, s_a)
        pred_b = fb["a_h"] * fb["viirs_va"] + _predict_ridge(fb["X_va"], ic_b, w_b, m_b, s_b)
        assert pred_a == pytest.approx(pred_b, rel=1e-12)

        # Full model fit must record fold_a_h_recomputed and exclude 2019 from parameters
        dev_normal = _year_with_ratio(2019, 1.40)
        dev_extreme = _year_with_ratio(2019, 9.00)
        spec1 = fit_region_residual_model("SYNTH-R1", "Synthetic", 1.40, obs_a, dev_normal)
        spec2 = fit_region_residual_model("SYNTH-R1", "Synthetic", 1.40, obs_a, dev_extreme)
        assert spec1["error_model"]["fold_a_h_recomputed"] is True
        assert spec1["error_model"]["calibration_source"] == "2016-2018_loyo_out_of_fold_recomputed_a_h"
        assert spec1["loyo_fold_a_h"]["ex_2018"] == pytest.approx(1.35, rel=1e-3)
        assert spec1["error_model"] == spec2["error_model"]
        assert spec1["weights"] == spec2["weights"]
        assert spec1["ridge_lambda"] == spec2["ridge_lambda"]


class TestReversalAnalysis:
    def test_plan_illustrative_example_10_and_8(self) -> None:
        """Aqua baseline = 10, VIIRS = 8 -> equality factor = 1.25 (plan.txt §2)."""
        rev = compute_reversal_analysis(
            aqua_r_baseline=10.0,
            viirs_r_target=8.0,
            practical_margin_tau=0.8,
            stage_a_factors={"full_training": 1.40, "ex_2016": 1.35, "ex_2017": 1.45},
            ai_predicted_rate=11.4,
            ai_sigma_hat=0.3,
            ai_abstention_z=1.0,
        )
        assert rev["available"] is True
        sc = rev["scalar_reversal"]
        assert sc["equality_factor"] == pytest.approx(1.25)
        assert sc["decrease_boundary_factor"] == pytest.approx(9.2 / 8.0)  # 1.15
        assert sc["increase_boundary_factor"] == pytest.approx(10.8 / 8.0)  # 1.35
        assert sc["envelope_crosses_boundary"] is True  # ex_2016 == 1.35 sits on boundary
        assert "not total sensor uncertainty" in sc["envelope_label"]
        assert rev["ai_reversal"]["ai_verdict"] == "increase"
        assert rev["ai_reversal"]["error_to_flip_in_sigma"] > 0

    def test_zero_viirs_rate_reports_no_scalar_reversal(self) -> None:
        rev = compute_reversal_analysis(
            aqua_r_baseline=5.0,
            viirs_r_target=0.0,
            practical_margin_tau=0.5,
            stage_a_factors={"full_training": 1.4},
        )
        assert rev["scalar_reversal"]["reversal_possible"] is False
        assert rev["scalar_reversal"]["equality_factor"] is None
