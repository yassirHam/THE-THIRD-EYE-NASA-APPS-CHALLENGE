"""Tests for science.methods.evidence_repair (Section 9D one-observation experiment)."""

from __future__ import annotations

import math

import pytest

from science.methods.evidence_repair import (
    TargetComparisonCase,
    apply_frozen_update_rule,
    run_evidence_repair_experiment,
    split_candidate_pool,
)
from science.methods.residual_ai import PairedObservation, fit_region_residual_model


def _make_obs(year: int, n_weeks: int = 12) -> list[PairedObservation]:
    out = []
    for i in range(n_weeks):
        phase = (i + 0.5) / n_weeks
        viirs_r = 0.04 + 0.12 * max(0.0, math.sin(math.pi * phase))
        usable = 0.45 + 0.45 * math.sin(math.pi * phase)
        true_factor = 1.45 + 0.30 * math.cos(2.0 * math.pi * phase)
        aqua_r = max(0.0, true_factor * viirs_r)
        out.append(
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
    return out


class TestEvidenceRepair:
    def test_pre_reveal_split_excludes_sealed_years(self) -> None:
        with pytest.raises(RuntimeError, match="Sealed year 2020"):
            split_candidate_pool(_make_obs(2020, 4))

    def test_model_inadequacy_triggers_when_all_scenarios_contradicted(self) -> None:
        train = _make_obs(2016) + _make_obs(2017) + _make_obs(2018)
        dev = _make_obs(2019)
        rmodel = fit_region_residual_model("SYNTH-R1", "Synthetic", 1.45, train, dev)
        pub, hid = split_candidate_pool(dev)
        tc = TargetComparisonCase(
            case_id="SYNTH:2022-07", region_id="SYNTH-R1", region_name="Synthetic",
            year=2022, month=7, period_label="July 2022", season_phase=6.5 / 12.0,
            aqua_r_baseline=0.10, viirs_r_target=0.12, viirs_usable_fraction=0.80,
            aqua_r_target=0.18, practical_margin_tau=0.01,
            viirs_d=120, viirs_o=1_000_000, aqua_d_baseline=100, aqua_o_baseline=1_000_000,
            aqua_d_target=180, aqua_o_target=1_000_000,
        )
        # Inject an extreme outlier Aqua reading that contradicts every scenario
        extreme_hidden = type(hid[pub[0].candidate_id])(
            candidate_id=pub[0].candidate_id, aqua_r=5.0, aqua_d=5000, aqua_o=1_000_000
        )
        res = apply_frozen_update_rule(
            tc, pub[0], extreme_hidden,
            {"full_training": 1.45, "ex_2016": 1.42, "ex_2017": 1.48},
            rmodel, z_inadequacy=2.5,
        )
        assert res["after_reveal_status"] == "inconsistent"
        assert res["is_abstention"] is True
        assert res["predicted_direction"] is None

    def test_experiment_runs_all_selectors_and_audits_novelty(self) -> None:
        train = _make_obs(2016) + _make_obs(2017) + _make_obs(2018)
        dev = _make_obs(2019)
        rmodel = fit_region_residual_model("SYNTH-R1", "Synthetic", 1.45, train, dev)
        cases = [
            TargetComparisonCase(
                case_id=f"SYNTH:2022-{m:02d}", region_id="SYNTH-R1", region_name="Synthetic",
                year=2022, month=m, period_label=f"2022-{m:02d}", season_phase=(m - 0.5) / 12.0,
                aqua_r_baseline=0.10, viirs_r_target=0.08, viirs_usable_fraction=0.70,
                aqua_r_target=0.12, practical_margin_tau=0.005,
                viirs_d=80, viirs_o=1_000_000, aqua_d_baseline=100, aqua_o_baseline=1_000_000,
                aqua_d_target=120, aqua_o_target=1_000_000,
            )
            for m in (1, 4, 7, 10)
        ]
        result = run_evidence_repair_experiment(
            target_cases=cases,
            pools_by_region={"SYNTH-R1": dev},
            stage_a_variants_by_region={"SYNTH-R1": {"full_training": 1.45, "ex_2016": 1.40, "ex_2017": 1.50}},
            residual_models_by_region={"SYNTH-R1": rmodel},
            n_random_seeds=5,
        )
        assert "ai_evidence_repair" in result["summary_by_selector"]
        assert "highest_activity" in result["summary_by_selector"]
        assert "least_covered" in result["summary_by_selector"]
        assert "uncertainty_aware" in result["summary_by_selector"]
        assert "random_mean_25_seeds" in result["summary_by_selector"]
        assert result["algebraic_novelty_audit"]["n_cases_checked"] == 4
        assert result["algebraic_novelty_audit"]["algebraic_non_equivalence_verified"] is True
        assert len(result["cases"]) == 4
        assert len(result["cases"][0]["interactive_candidates"]) >= 2
