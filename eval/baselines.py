"""
eval/baselines.py — Baseline A–D and interpretable residual AI predictors for
the held-out sensor-switch experiment (Section 9A + IEEE extension).

BASELINE DEFINITIONS (frozen, do not retune on holdouts):
  A — Raw sensor handover: apply VIIRS R directly with no calibration.
      Computes effect = viirs_r - aqua_r_baseline.
      Always issues a decision when both VIIRS target and pre-switch Aqua
      baseline have O > 0.
  B — Point a_H harmonization: multiply VIIRS R by the full-training a_H
      factor (Aqua own-support pooled rate / VIIRS own-support pooled rate),
      then compute effect = viirs_r * a_H - aqua_r_baseline.
      Always issues a decision (same coverage as A).
  C — Uncertainty-aware baseline: block-bootstrap confidence interval at a
      registered confidence level around the a_H-adjusted period effect.
      Abstains when the interval straddles ±tau (within-margin) or when
      minimum independent blocks cannot be formed.
  D — Stage A finite registered-factor audit: applies each leave-one-year-out
      factor variant to VIIRS R, subtracts the pre-switch aqua_r_baseline,
      and abstains (unresolved) when variants disagree on direction beyond tau.
  E — Interpretable residual AI model: predicts Aqua-scale rate as
      max(0, a_H * viirs_r + residual(viirs_r, usable_coverage, season))
      using frozen Ridge parameters trained on 2016-2018 overlap observations,
      and abstains when |predicted_effect| <= tau + z * sigma_hat (calibrated
      on 2016-2018 leave-one-year-out out-of-fold residuals with fold-recomputed
      a_H; 2019 is previously inspected development data excluded from current fit).
      Also supports ablate_residual=True to isolate the learned residual
      contribution from the abstention rule.

RULES (non-negotiable):
- Target Aqua observations (aqua_r_target, reference_value, reference_direction)
  are SCORING METADATA ONLY. Predictors NEVER read them to form predictions,
  directions, or abstentions.
- Every method receives the identical pre-switch baseline (aqua_r_baseline).
- O=0 or missing baseline -> unavailable; CaseResult.has_usable_prediction=False;
  predicted_value=None; predicted_direction=None; is_abstention=False
  (unavailable != abstention).
- FIRMS hotspot points never enter D, O, baselines or verdicts.
"""

from __future__ import annotations

import math
import random
from typing import Any, Mapping, Sequence

from eval.metrics import CaseResult


# ---------------------------------------------------------------------------
# Baseline A — Raw sensor handover
# ---------------------------------------------------------------------------

def predict_baseline_a(
    viirs_r: float | None,
    has_usable_obs: bool,
    case_id: str,
    year: int,
    block_id: str,
    region_id: str,
    reference_value: float | None,
    reference_direction: int | None,
    has_usable_reference: bool,
    outage_flag: bool,
    practical_margin_tau: float,
    aqua_r_baseline: float | None = None,
) -> CaseResult:
    """
    Baseline A: raw VIIRS R minus pre-switch Aqua baseline, no calibration.

    Target Aqua metadata (reference_value, reference_direction,
    has_usable_reference) is attached strictly for downstream scoring and is
    never read to compute predicted_value or predicted_direction.
    """
    if not has_usable_obs or viirs_r is None or aqua_r_baseline is None:
        return CaseResult(
            case_id=case_id,
            reference_value=reference_value,
            predicted_value=None,
            is_abstention=False,        # unavailable ≠ abstention
            reference_direction=reference_direction,
            predicted_direction=None,
            practical_margin_tau=practical_margin_tau,
            has_usable_reference=has_usable_reference,
            has_usable_prediction=False,
            outage_flag=outage_flag,
            year=year,
            block_id=block_id,
            region_id=region_id,
        )
    predicted_effect = viirs_r - aqua_r_baseline
    pred_dir = _direction_from_effect(predicted_effect, practical_margin_tau)
    return CaseResult(
        case_id=case_id,
        reference_value=reference_value,
        predicted_value=predicted_effect,
        is_abstention=False,
        reference_direction=reference_direction,
        predicted_direction=pred_dir,
        practical_margin_tau=practical_margin_tau,
        has_usable_reference=has_usable_reference,
        has_usable_prediction=True,
        outage_flag=outage_flag,
        year=year,
        block_id=block_id,
        region_id=region_id,
    )


# ---------------------------------------------------------------------------
# Baseline B — Point a_H harmonization
# ---------------------------------------------------------------------------

def predict_baseline_b(
    viirs_r: float | None,
    a_h: float,
    has_usable_obs: bool,
    case_id: str,
    year: int,
    block_id: str,
    region_id: str,
    reference_value: float | None,
    reference_direction: int | None,
    has_usable_reference: bool,
    outage_flag: bool,
    practical_margin_tau: float,
    aqua_r_baseline: float | None = None,
) -> CaseResult:
    """
    Baseline B: apply the full-training a_H factor to VIIRS R and compare
    against the pre-switch Aqua baseline rate.

    Raises ValueError if a_H <= 0 (plan §6: 'nonpositive factor -> unavailable').
    """
    if a_h <= 0:
        raise ValueError(
            f"Baseline B: a_H must be > 0; got {a_h}. "
            "A nonpositive factor means the baseline is unavailable."
        )
    if not has_usable_obs or viirs_r is None or aqua_r_baseline is None:
        return CaseResult(
            case_id=case_id,
            reference_value=reference_value,
            predicted_value=None,
            is_abstention=False,
            reference_direction=reference_direction,
            predicted_direction=None,
            practical_margin_tau=practical_margin_tau,
            has_usable_reference=has_usable_reference,
            has_usable_prediction=False,
            outage_flag=outage_flag,
            year=year,
            block_id=block_id,
            region_id=region_id,
        )
    adjusted_target = viirs_r * a_h
    predicted_effect = adjusted_target - aqua_r_baseline
    pred_dir = _direction_from_effect(predicted_effect, practical_margin_tau)
    return CaseResult(
        case_id=case_id,
        reference_value=reference_value,
        predicted_value=predicted_effect,
        is_abstention=False,
        reference_direction=reference_direction,
        predicted_direction=pred_dir,
        practical_margin_tau=practical_margin_tau,
        has_usable_reference=has_usable_reference,
        has_usable_prediction=True,
        outage_flag=outage_flag,
        year=year,
        block_id=block_id,
        region_id=region_id,
    )


# ---------------------------------------------------------------------------
# Baseline C — Block-bootstrap uncertainty-aware interval
# ---------------------------------------------------------------------------

def predict_baseline_c(
    block_viirs_d: Sequence[int | None],
    block_viirs_o: Sequence[int],
    block_aqua_d_baseline: Sequence[int | None],
    block_aqua_o_baseline: Sequence[int],
    a_h: float,
    n_replicates: int,
    confidence_level: float,
    min_independent_blocks: int,
    practical_margin_tau: float,
    rng_seed: int,
    case_id: str,
    year: int,
    block_id: str,
    region_id: str,
    reference_value: float | None,
    reference_direction: int | None,
    has_usable_reference: bool,
    outage_flag: bool,
) -> CaseResult:
    """
    Baseline C: block-bootstrap CI on the a_H-adjusted period effect.

    Resamples registered geographic blocks jointly across both periods.
    Abstains when:
    - fewer than min_independent_blocks usable blocks exist, OR
    - the interval straddles ±tau (within-margin undecidable).
    """
    if a_h <= 0:
        raise ValueError(f"Baseline C: a_H must be > 0; got {a_h}.")

    n_blocks = len(block_viirs_d)
    if (
        n_blocks != len(block_viirs_o)
        or n_blocks != len(block_aqua_d_baseline)
        or n_blocks != len(block_aqua_o_baseline)
    ):
        raise ValueError("Baseline C: block arrays must all have the same length.")

    # Identify usable blocks: both periods must have O > 0 and non-null D
    usable_idx = [
        i
        for i in range(n_blocks)
        if block_viirs_o[i] > 0
        and block_viirs_d[i] is not None
        and block_aqua_o_baseline[i] > 0
        and block_aqua_d_baseline[i] is not None
    ]
    n_usable = len(usable_idx)

    # Branch 1: truly unavailable (zero usable blocks) -> unavailable != abstention
    if n_usable == 0:
        return CaseResult(
            case_id=case_id,
            reference_value=reference_value,
            predicted_value=None,
            is_abstention=False,
            reference_direction=reference_direction,
            predicted_direction=None,
            practical_margin_tau=practical_margin_tau,
            has_usable_reference=has_usable_reference,
            has_usable_prediction=False,
            outage_flag=outage_flag,
            year=year,
            block_id=block_id,
            region_id=region_id,
        )

    # Branch 2: data exists but fewer than min_independent_blocks -> abstention
    if n_usable < min_independent_blocks:
        return CaseResult(
            case_id=case_id,
            reference_value=reference_value,
            predicted_value=None,
            is_abstention=True,
            reference_direction=reference_direction,
            predicted_direction=None,
            practical_margin_tau=practical_margin_tau,
            has_usable_reference=has_usable_reference,
            has_usable_prediction=True,
            outage_flag=outage_flag,
            year=year,
            block_id=block_id,
            region_id=region_id,
        )

    rng = random.Random(rng_seed)
    alpha = 1.0 - confidence_level
    lower_pct = alpha / 2.0
    upper_pct = 1.0 - alpha / 2.0

    bootstrap_effects: list[float] = []
    for _ in range(n_replicates):
        sample_idx = [rng.choice(usable_idx) for _ in range(n_usable)]
        viirs_d_sum = sum(int(block_viirs_d[i]) for i in sample_idx)  # type: ignore[arg-type]
        viirs_o_sum = sum(block_viirs_o[i] for i in sample_idx)
        aqua_d_sum = sum(int(block_aqua_d_baseline[i]) for i in sample_idx)  # type: ignore[arg-type]
        aqua_o_sum = sum(block_aqua_o_baseline[i] for i in sample_idx)
        if viirs_o_sum == 0 or aqua_o_sum == 0:
            continue
        viirs_r_rep = 1000.0 * viirs_d_sum / viirs_o_sum
        aqua_r_base = 1000.0 * aqua_d_sum / aqua_o_sum
        effect = viirs_r_rep * a_h - aqua_r_base
        bootstrap_effects.append(effect)

    if len(bootstrap_effects) < 2:
        return CaseResult(
            case_id=case_id,
            reference_value=reference_value,
            predicted_value=None,
            is_abstention=True,
            reference_direction=reference_direction,
            predicted_direction=None,
            practical_margin_tau=practical_margin_tau,
            has_usable_reference=has_usable_reference,
            has_usable_prediction=True,
            outage_flag=outage_flag,
            year=year,
            block_id=block_id,
            region_id=region_id,
        )

    bootstrap_effects.sort()
    n_eff = len(bootstrap_effects)
    lo = bootstrap_effects[max(0, math.ceil(lower_pct * n_eff) - 1)]
    hi = bootstrap_effects[min(n_eff - 1, math.ceil(upper_pct * n_eff) - 1)]
    point_effect = sum(bootstrap_effects) / n_eff

    # Decision rule: abstain unless CI lies wholly above +tau or wholly below -tau
    if lo > practical_margin_tau:
        pred_dir = 1
        is_abs = False
    elif hi < -practical_margin_tau:
        pred_dir = -1
        is_abs = False
    else:
        pred_dir = None
        is_abs = True

    return CaseResult(
        case_id=case_id,
        reference_value=reference_value,
        predicted_value=point_effect if not is_abs else None,
        is_abstention=is_abs,
        reference_direction=reference_direction,
        predicted_direction=pred_dir,
        practical_margin_tau=practical_margin_tau,
        has_usable_reference=has_usable_reference,
        has_usable_prediction=True,
        outage_flag=outage_flag,
        year=year,
        block_id=block_id,
        region_id=region_id,
    )


# ---------------------------------------------------------------------------
# Baseline D — Stage A finite registered-factor audit
# ---------------------------------------------------------------------------

def predict_baseline_d(
    viirs_r: float | None,
    factor_variants: Mapping[str, float],
    has_usable_obs: bool,
    practical_margin_tau: float,
    case_id: str,
    year: int,
    block_id: str,
    region_id: str,
    reference_value: float | None,
    reference_direction: int | None,
    has_usable_reference: bool,
    outage_flag: bool,
    aqua_r_baseline: float | None = None,
) -> CaseResult:
    """
    Baseline D: Stage A finite registered-factor audit.

    Applies each leave-one-year-out factor variant (and the full-training variant)
    to VIIRS R, computes effect = viirs_r * fv - aqua_r_baseline, and checks
    directional consensus across variants.

    Abstains (unresolved) when variants disagree on direction or any variant
    falls within ±tau. Never reads target Aqua (reference_value).
    """
    if not factor_variants:
        raise ValueError(
            "Baseline D: factor_variants must be non-empty. "
            "Register all leave-one-year-out variants before evaluation."
        )
    for vid, fv in factor_variants.items():
        if fv <= 0:
            raise ValueError(
                f"Baseline D: factor {vid!r} = {fv} is non-positive. "
                "Per plan §6, a nonpositive/undefined factor is unavailable; "
                "unresolved precedence applies."
            )

    if not has_usable_obs or viirs_r is None or aqua_r_baseline is None:
        return CaseResult(
            case_id=case_id,
            reference_value=reference_value,
            predicted_value=None,
            is_abstention=False,
            reference_direction=reference_direction,
            predicted_direction=None,
            practical_margin_tau=practical_margin_tau,
            has_usable_reference=has_usable_reference,
            has_usable_prediction=False,
            outage_flag=outage_flag,
            year=year,
            block_id=block_id,
            region_id=region_id,
        )

    # Apply each factor against the pre-switch Aqua baseline only
    dirs: set[int] = set()
    variant_effects: list[float] = []
    for fv in factor_variants.values():
        effect = viirs_r * fv - aqua_r_baseline
        variant_effects.append(effect)
        dirs.add(_direction_from_effect(effect, practical_margin_tau))

    if "full_training" in factor_variants:
        point_effect = viirs_r * factor_variants["full_training"] - aqua_r_baseline
    else:
        point_effect = sum(variant_effects) / len(variant_effects)

    # Consensus check (strictly independent of reference_value / has_usable_reference)
    unique_decisive = {d for d in dirs if d != 0}
    has_within_margin = 0 in dirs
    is_unresolved = len(unique_decisive) > 1 or has_within_margin or len(dirs) > 1

    if is_unresolved:
        return CaseResult(
            case_id=case_id,
            reference_value=reference_value,
            predicted_value=point_effect,
            is_abstention=True,
            reference_direction=reference_direction,
            predicted_direction=None,
            practical_margin_tau=practical_margin_tau,
            has_usable_reference=has_usable_reference,
            has_usable_prediction=True,
            outage_flag=outage_flag,
            year=year,
            block_id=block_id,
            region_id=region_id,
        )

    pred_dir = next(iter(dirs))
    return CaseResult(
        case_id=case_id,
        reference_value=reference_value,
        predicted_value=point_effect,
        is_abstention=False,
        reference_direction=reference_direction,
        predicted_direction=pred_dir,
        practical_margin_tau=practical_margin_tau,
        has_usable_reference=has_usable_reference,
        has_usable_prediction=True,
        outage_flag=outage_flag,
        year=year,
        block_id=block_id,
        region_id=region_id,
    )


# ---------------------------------------------------------------------------
# Baseline E — Interpretable Residual AI Model (+ residual-removed ablation)
# ---------------------------------------------------------------------------

def evaluate_residual_features(
    viirs_r: float,
    viirs_usable_fraction: float,
    season_phase: float,
    usable_mean: float,
) -> dict[str, float]:
    """
    Compute the deterministic, inference-available feature vector for the
    interpretable residual model.

    Inputs (all available before consulting Aqua target):
      viirs_r               : target-period VIIRS rate (1000 * D / O)
      viirs_usable_fraction : usable land observation fraction O / (N_fp * days), clipped [0, 1]
      season_phase          : calendar phase in [0, 1), e.g. (month - 0.5)/12 or (week - 0.5)/52
      usable_mean           : training-set mean usable fraction for centering
    """
    u_centered = max(0.0, min(1.0, float(viirs_usable_fraction))) - float(usable_mean)
    angle1 = 2.0 * math.pi * float(season_phase)
    angle2 = 4.0 * math.pi * float(season_phase)
    s1, c1 = math.sin(angle1), math.cos(angle1)
    s2, c2 = math.sin(angle2), math.cos(angle2)
    return {
        "viirs_r": float(viirs_r),
        "viirs_r_sin1": float(viirs_r) * s1,
        "viirs_r_cos1": float(viirs_r) * c1,
        "viirs_r_sin2": float(viirs_r) * s2,
        "viirs_r_cos2": float(viirs_r) * c2,
        "viirs_r_usable_centered": float(viirs_r) * u_centered,
        "sin1": s1,
        "cos1": c1,
        "usable_centered": u_centered,
    }


def predict_residual_ai_rate(
    viirs_r: float,
    viirs_usable_fraction: float,
    season_phase: float,
    model_spec: Mapping[str, Any],
    *,
    ablate_residual: bool = False,
) -> tuple[float, float, float]:
    """
    Predict (aqua_scale_rate, learned_residual, estimated_error_scale) from a
    frozen JSON residual model specification.

    When ablate_residual=True, sets learned_residual=0.0 while retaining the
    identical base factor a_H and OOF-calibrated error scale rule.
    """
    a_h = float(model_spec["a_h"])
    if a_h <= 0:
        raise ValueError(f"Residual AI model: a_h must be > 0; got {a_h}.")
    base_rate = a_h * float(viirs_r)

    if ablate_residual:
        delta_r = 0.0
    else:
        usable_mean = float(model_spec.get("usable_mean", 0.5))
        feats = evaluate_residual_features(
            viirs_r=viirs_r,
            viirs_usable_fraction=viirs_usable_fraction,
            season_phase=season_phase,
            usable_mean=usable_mean,
        )
        intercept = float(model_spec.get("intercept", 0.0))
        weights: Mapping[str, float] = model_spec.get("weights", {})
        means: Mapping[str, float] = model_spec.get("feature_means", {})
        scales: Mapping[str, float] = model_spec.get("feature_scales", {})
        delta_r = intercept
        for fname, w in weights.items():
            x = feats.get(fname, 0.0)
            mu = float(means.get(fname, 0.0))
            sd = float(scales.get(fname, 1.0))
            z = (x - mu) / sd if sd > 0 else 0.0
            delta_r += float(w) * z

    pred_rate = max(0.0, base_rate + delta_r)

    # Heteroscedastic error allowance (calibrated strictly on 2016-2018 LOYO OOF residuals)
    err_cfg = model_spec.get("error_model", {})
    base_sigma = float(err_cfg.get("base_sigma", 0.0))
    rate_slope = float(err_cfg.get("rate_slope", 0.0))
    cov_slope = float(err_cfg.get("coverage_gap_slope", 0.0))
    min_sigma = float(err_cfg.get("min_sigma", 0.0))
    cov_gap = max(0.0, 1.0 - max(0.0, min(1.0, float(viirs_usable_fraction))))
    sigma_hat = max(min_sigma, base_sigma + rate_slope * pred_rate + cov_slope * cov_gap)
    return pred_rate, delta_r, sigma_hat


def predict_baseline_e_residual_ai(
    viirs_r: float | None,
    viirs_usable_fraction: float | None,
    season_phase: float | None,
    model_spec: Mapping[str, Any],
    has_usable_obs: bool,
    practical_margin_tau: float,
    case_id: str,
    year: int,
    block_id: str,
    region_id: str,
    reference_value: float | None,
    reference_direction: int | None,
    has_usable_reference: bool,
    outage_flag: bool,
    aqua_r_baseline: float | None = None,
    *,
    ablate_residual: bool = False,
) -> CaseResult:
    """
    Baseline E: interpretable Ridge residual model over Stage A a_H, with a
    2016-2018 LOYO out-of-fold calibrated abstention gate.

    Abstains when |predicted_effect| <= practical_margin_tau + z_threshold * sigma_hat,
    indicating typical out-of-fold training error could reverse the directional claim.
    When ablate_residual=True, removes the learned residual term so the judge can
    inspect what the AI residual itself contributed beyond a_H + abstention.
    """
    a_h = float(model_spec.get("a_h", 0.0))
    if a_h <= 0:
        raise ValueError(f"Baseline E: a_h must be > 0; got {a_h}.")

    if (
        not has_usable_obs
        or viirs_r is None
        or aqua_r_baseline is None
        or viirs_usable_fraction is None
        or season_phase is None
    ):
        return CaseResult(
            case_id=case_id,
            reference_value=reference_value,
            predicted_value=None,
            is_abstention=False,
            reference_direction=reference_direction,
            predicted_direction=None,
            practical_margin_tau=practical_margin_tau,
            has_usable_reference=has_usable_reference,
            has_usable_prediction=False,
            outage_flag=outage_flag,
            year=year,
            block_id=block_id,
            region_id=region_id,
        )

    pred_rate, _delta_r, sigma_hat = predict_residual_ai_rate(
        viirs_r=viirs_r,
        viirs_usable_fraction=viirs_usable_fraction,
        season_phase=season_phase,
        model_spec=model_spec,
        ablate_residual=ablate_residual,
    )
    predicted_effect = pred_rate - aqua_r_baseline
    z_thresh = float(model_spec.get("abstention_z", 1.0))
    gate_margin = practical_margin_tau + z_thresh * sigma_hat

    if predicted_effect > gate_margin:
        pred_dir: int | None = 1
        is_abs = False
    elif predicted_effect < -gate_margin:
        pred_dir = -1
        is_abs = False
    else:
        pred_dir = None
        is_abs = True

    return CaseResult(
        case_id=case_id,
        reference_value=reference_value,
        predicted_value=predicted_effect,
        is_abstention=is_abs,
        reference_direction=reference_direction,
        predicted_direction=pred_dir,
        practical_margin_tau=practical_margin_tau,
        has_usable_reference=has_usable_reference,
        has_usable_prediction=True,
        outage_flag=outage_flag,
        year=year,
        block_id=block_id,
        region_id=region_id,
    )


# ---------------------------------------------------------------------------
# Private helpers
# ---------------------------------------------------------------------------

def _direction_from_effect(effect: float, tau: float) -> int:
    """Encode sign of effect relative to ±tau (+1 increase, -1 decrease, 0 within margin)."""
    if effect > tau:
        return 1
    if effect < -tau:
        return -1
    return 0
