"""
science/methods/reversal.py — Counterfactual reversal analysis ("What would
reverse this conclusion?").

For any comparison with pre-switch Aqua baseline R_0, target VIIRS rate R_V,
and practical margin tau >= 0:
  1. Scalar correction boundaries (Z = a * R_V):
       - Equality factor:            a_eq = R_0 / R_V
       - Meaningful-increase cutoff: a_up = (R_0 + tau) / R_V
       - Meaningful-decrease cutoff: a_dn = (R_0 - tau) / R_V  (if R_0 > tau, else impossible)
     Displays where the region's Stage A training-year sensitivity variants
     (full_training and leave-one-year-out 2016/2017/2018) fall on that scale,
     explicitly labeled as sensitivity to training years, not total uncertainty.
  2. Residual AI reversal margin:
       - Exact residual error delta_rev (in fire cell-days per 1,000 usable land
         cell-days) that would move the AI estimate across the decision boundary,
         expressed both in raw rate units and as a multiple of OOF-calibrated sigma_hat.
"""

from __future__ import annotations

from typing import Any, Mapping


def compute_reversal_analysis(
    *,
    aqua_r_baseline: float | None,
    viirs_r_target: float | None,
    practical_margin_tau: float,
    stage_a_factors: Mapping[str, float],
    ai_predicted_rate: float | None = None,
    ai_sigma_hat: float | None = None,
    ai_abstention_z: float = 1.0,
) -> dict[str, Any]:
    """
    Compute exact reversal thresholds for scalar harmonization and the
    interpretable residual AI model.
    """
    if practical_margin_tau < 0:
        raise ValueError(f"practical_margin_tau must be >= 0; got {practical_margin_tau}")

    if aqua_r_baseline is None or viirs_r_target is None:
        return {
            "available": False,
            "reason": "Missing pre-switch Aqua baseline or target VIIRS rate; reversal boundaries are undefined.",
        }

    r0 = float(aqua_r_baseline)
    rv = float(viirs_r_target)
    tau = float(practical_margin_tau)

    # --- Scalar correction boundaries ---
    sorted_variants = [
        {"variant_id": k, "factor": round(float(v), 6)}
        for k, v in sorted(stage_a_factors.items())
        if isinstance(v, (int, float)) and float(v) > 0
    ]
    factor_vals = [v["factor"] for v in sorted_variants]
    full_a = float(stage_a_factors["full_training"]) if "full_training" in stage_a_factors else (
        sum(factor_vals) / len(factor_vals) if factor_vals else None
    )

    if rv <= 0.0:
        scalar_block: dict[str, Any] = {
            "reversal_possible": False,
            "reason": (
                "Target VIIRS fire rate is 0.0. Any positive scalar multiplier "
                "a * 0 = 0 leaves the scaled estimate at 0, so a scalar factor alone "
                "cannot reverse the comparison."
            ),
            "equality_factor": None,
            "decrease_boundary_factor": None,
            "increase_boundary_factor": None,
            "decrease_possible": r0 > tau,
            "increase_possible": False,
            "stage_a_variants": sorted_variants,
            "stage_a_envelope": [min(factor_vals), max(factor_vals)] if factor_vals else None,
            "envelope_label": (
                "Training-year sensitivity (2016-2018 leave-one-year-out spread; "
                "not total sensor uncertainty)"
            ),
            "envelope_crosses_boundary": False,
        }
    else:
        a_eq = r0 / rv
        a_up = (r0 + tau) / rv
        decrease_possible = r0 > tau
        a_dn = (r0 - tau) / rv if decrease_possible else None

        # Check whether the training-year sensitivity envelope crosses any boundary
        env_lo = min(factor_vals) if factor_vals else None
        env_hi = max(factor_vals) if factor_vals else None
        crosses = False
        if env_lo is not None and env_hi is not None:
            if env_lo <= a_up <= env_hi:
                crosses = True
            if a_dn is not None and env_lo <= a_dn <= env_hi:
                crosses = True

        # Distance from full_training a_H to the nearest conclusion-changing boundary
        nearest_boundary: float | None = None
        nearest_label: str | None = None
        if full_a is not None:
            full_effect = full_a * rv - r0
            if full_effect > tau:
                nearest_boundary = a_up
                nearest_label = "drops out of meaningful increase (into margin or decrease)"
            elif full_effect < -tau:
                nearest_boundary = a_dn
                nearest_label = "rises out of meaningful decrease (into margin or increase)"
            else:
                # Currently within margin; nearest boundary is whichever of a_dn / a_up is closer
                candidates = [(abs(a_up - full_a), a_up, "crosses into meaningful increase")]
                if a_dn is not None:
                    candidates.append((abs(full_a - a_dn), a_dn, "crosses into meaningful decrease"))
                _, nearest_boundary, nearest_label = min(candidates, key=lambda item: item[0])

        pct_shift = (
            round(100.0 * (nearest_boundary - full_a) / full_a, 2)
            if (nearest_boundary is not None and full_a is not None and full_a > 0)
            else None
        )

        scalar_block = {
            "reversal_possible": True,
            "equality_factor": round(a_eq, 6),
            "decrease_boundary_factor": round(a_dn, 6) if a_dn is not None else None,
            "increase_boundary_factor": round(a_up, 6),
            "decrease_possible": decrease_possible,
            "increase_possible": True,
            "stage_a_variants": sorted_variants,
            "stage_a_envelope": [round(env_lo, 6), round(env_hi, 6)] if env_lo is not None and env_hi is not None else None,
            "envelope_label": (
                "Training-year sensitivity (2016-2018 leave-one-year-out spread; "
                "not total sensor uncertainty)"
            ),
            "envelope_crosses_boundary": crosses,
            "nearest_boundary_factor": round(nearest_boundary, 6) if nearest_boundary is not None else None,
            "nearest_boundary_description": nearest_label,
            "percent_factor_shift_to_reverse": pct_shift,
            "plain_explanation": _plain_scalar_explanation(
                r0=r0, rv=rv, tau=tau, a_eq=a_eq, a_dn=a_dn, a_up=a_up, full_a=full_a
            ),
        }

    # --- AI residual reversal margin ---
    ai_block: dict[str, Any] | None = None
    if ai_predicted_rate is not None:
        pred = float(ai_predicted_rate)
        effect = pred - r0
        gate = tau + (float(ai_abstention_z) * float(ai_sigma_hat) if ai_sigma_hat is not None else 0.0)
        if effect > gate:
            verdict = "increase"
            margin_to_withhold = effect - gate
            margin_to_opposite = effect + tau
        elif effect < -gate:
            verdict = "decrease"
            margin_to_withhold = (-effect) - gate
            margin_to_opposite = (-effect) + tau
        else:
            verdict = "insufficient_evidence"
            margin_to_withhold = 0.0
            margin_to_opposite = max(0.0, gate - abs(effect))

        sigma_mult_opposite = (
            round(margin_to_opposite / float(ai_sigma_hat), 2)
            if ai_sigma_hat is not None and float(ai_sigma_hat) > 0
            else None
        )
        sigma_mult_withhold = (
            round(margin_to_withhold / float(ai_sigma_hat), 2)
            if ai_sigma_hat is not None and float(ai_sigma_hat) > 0
            else None
        )
        ai_block = {
            "ai_verdict": verdict,
            "effective_factor": round(pred / rv, 6) if rv > 0 else None,
            "predicted_effect": round(effect, 6),
            "decision_gate_margin": round(gate, 6),
            "rate_error_to_withhold": round(margin_to_withhold, 6),
            "rate_error_to_flip_sign": round(margin_to_opposite, 6),
            "dev_sigma_hat": round(float(ai_sigma_hat), 6) if ai_sigma_hat is not None else None,
            "error_to_withhold_in_sigma": sigma_mult_withhold,
            "error_to_flip_in_sigma": sigma_mult_opposite,
            "assumption_note": (
                "Reversal margin holds the pre-switch Aqua baseline fixed and measures "
                "how much Aqua-scale prediction error on the target period would change "
                "the AI verdict under the frozen 2016-2018 OOF-calibrated gate."
            ),
        }

    return {
        "available": True,
        "aqua_r_baseline": round(r0, 6),
        "viirs_r_target": round(rv, 6),
        "practical_margin_tau": round(tau, 6),
        "unit": "detected fire cell-days per 1,000 usable land cell-days",
        "scalar_reversal": scalar_block,
        "ai_reversal": ai_block,
    }


def _plain_scalar_explanation(
    *,
    r0: float,
    rv: float,
    tau: float,
    a_eq: float,
    a_dn: float | None,
    a_up: float,
    full_a: float | None,
) -> str:
    parts = [
        f"A factor of {a_eq:.3f} makes the later VIIRS rate ({rv:.4f}) equal to the earlier Aqua rate ({r0:.4f})."
    ]
    if tau > 0:
        if a_dn is not None:
            parts.append(
                f"With practical margin ±{tau:.4f}, factors below {a_dn:.3f} indicate a meaningful decrease, "
                f"factors above {a_up:.3f} indicate a meaningful increase, and factors between them stay within margin."
            )
        else:
            parts.append(
                f"With practical margin ±{tau:.4f}, no positive factor can produce a meaningful decrease; "
                f"factors above {a_up:.3f} indicate a meaningful increase."
            )
    if full_a is not None:
        parts.append(f"The region's 2016–2018 fitted factor is {full_a:.3f}.")
    return " ".join(parts)
