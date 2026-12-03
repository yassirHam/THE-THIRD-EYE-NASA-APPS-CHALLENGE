"""
science/methods/residual_ai.py — Interpretable supervised residual model over
Stage A's regional harmonization factor a_H.

Scientific job (plan.txt §2):
  Learn the residual error left by Stage A's single regional multiplier a_H:
      y_residual = R_aqua - a_H * R_viirs
  using ONLY inference-available predictors:
      - VIIRS fire rate R_viirs (1000 * D_viirs / O_viirs)
      - VIIRS usable observation coverage fraction O_viirs / (N_fp * days)
      - Season (1st and 2nd calendar Fourier harmonics)
      - Registered region (separate model per region; never inherited across regions)

Leakage & split discipline:
  - Strictly excludes sealed 2020-2021 observations (raises SealedDataError).
  - Weights, Ridge penalty lambda, AND heteroscedastic error scale sigma_hat
    are fitted strictly on 2016-2018 training observations. Inside every
    leave-one-year-out (LOYO) fold, both the Stage A sensor correction factor
    a_H and feature centering (usable_mean) are recomputed strictly on the
    remaining training years so the held-out training year never influences
    its own out-of-fold prediction.
  - Current fitting and error-scale calibration exclude 2019 entirely. Because
    an earlier release used 2019 outcomes to calibrate sigma_hat, 2019 is
    documented as previously inspected development data (not an unseen
    holdout) and retained for development diagnostics and Evidence Repair
    candidate weeks.
  - Target Aqua observations are never inputs to prediction.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Iterable, Mapping, Sequence

import numpy as np

from science.methods.stage_a_real import (
    DEV_YEAR,
    REGIONS,
    SEALED_YEARS,
    TRAINING_YEARS,
    assert_no_sealed_rows,
)

FEATURE_NAMES: tuple[str, ...] = (
    "viirs_r",
    "viirs_r_sin1",
    "viirs_r_cos1",
    "viirs_r_sin2",
    "viirs_r_cos2",
    "viirs_r_usable_centered",
    "sin1",
    "cos1",
    "usable_centered",
)

FEATURE_DESCRIPTIONS: dict[str, str] = {
    "viirs_r": "VIIRS fire intensity scaling (nonlinear ratio shift during high-fire periods)",
    "viirs_r_sin1": "Annual seasonal slope (sine) modulating VIIRS-to-Aqua ratio",
    "viirs_r_cos1": "Annual seasonal slope (cosine, winter vs summer ratio shift)",
    "viirs_r_sin2": "Semi-annual seasonal slope (sine, spring/autumn shoulder seasons)",
    "viirs_r_cos2": "Semi-annual seasonal slope (cosine, peak-season sharpness)",
    "viirs_r_usable_centered": "Interaction of VIIRS fire rate with clear-sky usable observation fraction",
    "sin1": "Additive annual seasonal offset (sine)",
    "cos1": "Additive annual seasonal offset (cosine)",
    "usable_centered": "Additive clear-sky usable observation fraction offset",
}

DEFAULT_LAMBDA_GRID: tuple[float, ...] = (0.5, 2.0, 5.0, 10.0, 25.0, 50.0, 100.0, 250.0)


@dataclass(frozen=True)
class PairedObservation:
    """One paired Aqua/VIIRS overlap observation (weekly or monthly) for training/dev."""

    region_id: str
    region_name: str
    year: int
    season_phase: float          # in [0, 1)
    viirs_r: float               # 1000 * D_viirs / O_viirs
    viirs_usable_fraction: float # O_viirs / (N_fp * days), clipped [0, 1]
    aqua_r: float                # 1000 * D_aqua / O_aqua
    viirs_d: int
    viirs_o: int
    aqua_d: int
    aqua_o: int
    period_label: str = ""


def build_feature_row(
    viirs_r: float,
    viirs_usable_fraction: float,
    season_phase: float,
    usable_mean: float,
) -> np.ndarray:
    """Return the deterministic 1D feature vector aligned with FEATURE_NAMES."""
    u_centered = max(0.0, min(1.0, float(viirs_usable_fraction))) - float(usable_mean)
    a1 = 2.0 * math.pi * float(season_phase)
    a2 = 4.0 * math.pi * float(season_phase)
    s1, c1 = math.sin(a1), math.cos(a1)
    s2, c2 = math.sin(a2), math.cos(a2)
    r = float(viirs_r)
    return np.array(
        [r, r * s1, r * c1, r * s2, r * c2, r * u_centered, s1, c1, u_centered],
        dtype=np.float64,
    )


def _fit_ridge(
    X: np.ndarray, y: np.ndarray, lam: float
) -> tuple[float, np.ndarray, np.ndarray, np.ndarray]:
    """Fit standardized Ridge regression with unpenalized intercept."""
    means = X.mean(axis=0)
    scales = X.std(axis=0)
    scales = np.where(scales > 1e-12, scales, 1.0)
    Z = (X - means) / scales
    y_mean = float(y.mean())
    yc = y - y_mean
    p = Z.shape[1]
    A = Z.T @ Z + float(lam) * np.eye(p, dtype=np.float64)
    w = np.linalg.solve(A, Z.T @ yc)
    return y_mean, w, means, scales


def _predict_ridge(
    X: np.ndarray, intercept: float, w: np.ndarray, means: np.ndarray, scales: np.ndarray
) -> np.ndarray:
    Z = (X - means) / scales
    return intercept + Z @ w


def _compute_pooled_a_h(obs: Sequence[PairedObservation]) -> float | None:
    """
    Compute Stage A own-support harmonization factor a_H = R_aqua / R_viirs
    (sum D and O before dividing) strictly over the supplied observations.
    Returns None if support or positive detections are absent.
    """
    o_a = sum(o.aqua_o for o in obs)
    o_v = sum(o.viirs_o for o in obs)
    d_a = sum(o.aqua_d for o in obs)
    d_v = sum(o.viirs_d for o in obs)
    if o_a <= 0 or o_v <= 0 or d_a <= 0 or d_v <= 0:
        return None
    ra = 1000.0 * d_a / o_a
    rv = 1000.0 * d_v / o_v
    if rv <= 0.0 or ra <= 0.0:
        return None
    return float(ra / rv)


def _prepare_loyo_folds(
    obs_train: Sequence[PairedObservation],
    fallback_a_h: float,
) -> list[dict[str, Any]]:
    """
    Build leave-one-year-out folds inside the training split where EVERY
    fold-level quantity (sensor factor a_H, usable_mean, feature matrices,
    and residual targets) is computed strictly on the remaining training years
    (year != hold_yr) so the held-out training year never influences its own
    prediction.
    """
    years = sorted({o.year for o in obs_train})
    if len(years) < 2:
        return []

    folds: list[dict[str, Any]] = []
    for hold_yr in years:
        tr_obs = [o for o in obs_train if o.year != hold_yr]
        va_obs = [o for o in obs_train if o.year == hold_yr]
        if len(tr_obs) < 3 or not va_obs:
            continue
        fold_a_h = _compute_pooled_a_h(tr_obs)
        recomputed = fold_a_h is not None
        if fold_a_h is None:
            fold_a_h = float(fallback_a_h)
        fold_usable_mean = float(np.mean([o.viirs_usable_fraction for o in tr_obs]))
        X_tr = np.vstack([
            build_feature_row(o.viirs_r, o.viirs_usable_fraction, o.season_phase, fold_usable_mean)
            for o in tr_obs
        ])
        X_va = np.vstack([
            build_feature_row(o.viirs_r, o.viirs_usable_fraction, o.season_phase, fold_usable_mean)
            for o in va_obs
        ])
        y_tr = np.array([o.aqua_r - fold_a_h * o.viirs_r for o in tr_obs], dtype=np.float64)
        viirs_va = np.array([o.viirs_r for o in va_obs], dtype=np.float64)
        aqua_va = np.array([o.aqua_r for o in va_obs], dtype=np.float64)
        folds.append({
            "hold_yr": hold_yr,
            "a_h": fold_a_h,
            "a_h_recomputed": recomputed,
            "usable_mean": fold_usable_mean,
            "X_tr": X_tr,
            "X_va": X_va,
            "y_tr": y_tr,
            "viirs_va": viirs_va,
            "aqua_va": aqua_va,
            "va_obs": va_obs,
        })
    return folds


def _select_lambda_loyo(
    obs_train: Sequence[PairedObservation],
    a_h: float,
    lambda_grid: Sequence[float] = DEFAULT_LAMBDA_GRID,
    *,
    folds: Sequence[Mapping[str, Any]] | None = None,
) -> tuple[float, dict[str, float]]:
    """
    Select Ridge penalty lambda strictly by leave-one-year-out CV inside the
    training split (2016-2018), recomputing a_H and usable_mean inside each
    fold so the held-out training year never influences its own prediction.
    """
    loyo_folds = list(folds) if folds is not None else _prepare_loyo_folds(obs_train, a_h)
    if not loyo_folds:
        return float(lambda_grid[len(lambda_grid) // 2]), {}

    cv_mae: dict[str, float] = {}
    best_lam = float(lambda_grid[0])
    best_score = float("inf")
    for lam in lambda_grid:
        abs_errors: list[float] = []
        for fold in loyo_folds:
            intercept, w, means, scales = _fit_ridge(fold["X_tr"], fold["y_tr"], lam)
            delta_pred = _predict_ridge(fold["X_va"], intercept, w, means, scales)
            pred_rate = np.maximum(0.0, fold["a_h"] * fold["viirs_va"] + delta_pred)
            abs_errors.extend(np.abs(pred_rate - fold["aqua_va"]).tolist())
        score = float(np.mean(abs_errors)) if abs_errors else float("inf")
        cv_mae[str(lam)] = round(score, 8)
        if score < best_score:
            best_score = score
            best_lam = float(lam)
    return best_lam, cv_mae


def _fit_dev_error_model(
    obs_dev: Sequence[PairedObservation],
    pred_rates_dev: Sequence[float],
) -> dict[str, float]:
    """
    Calibrate a simple, non-negative heteroscedastic residual scale sigma_hat(x)
    from out-of-fold 2016-2018 training residuals (2019 outcomes excluded):
        sigma_hat = max(min_sigma, base_sigma + rate_slope * pred_rate + cov_slope * (1 - u))
    """
    if not obs_dev:
        return {
            "base_sigma": 0.005,
            "rate_slope": 0.15,
            "coverage_gap_slope": 0.005,
            "min_sigma": 0.002,
            "dev_mae": 0.0,
            "dev_rmse": 0.0,
        }

    abs_res = np.array(
        [abs(o.aqua_r - pr) for o, pr in zip(obs_dev, pred_rates_dev)],
        dtype=np.float64,
    )
    rates = np.array(pred_rates_dev, dtype=np.float64)
    cov_gaps = np.array(
        [max(0.0, 1.0 - max(0.0, min(1.0, o.viirs_usable_fraction))) for o in obs_dev],
        dtype=np.float64,
    )

    # Fit regularized linear model to absolute residuals, then clamp slopes >= 0
    X = np.column_stack([np.ones_like(rates), rates, cov_gaps])
    reg = np.diag([1e-6, 1e-2, 1e-2])
    coef = np.linalg.solve(X.T @ X + reg, X.T @ abs_res)
    base_sigma = max(0.0, float(coef[0]))
    rate_slope = max(0.0, float(coef[1]))
    cov_slope = max(0.0, float(coef[2]))

    # Ensure well-scaled floor (25th percentile of positive dev errors or small floor)
    pos_res = abs_res[abs_res > 0]
    min_sigma = float(np.percentile(pos_res, 25)) if len(pos_res) >= 4 else float(np.mean(abs_res) * 0.25)
    min_sigma = max(min_sigma, 1e-4)

    # Rescale so median normalized dev error ~ 0.6745 (normal-like scale) or >= 1x dev MAE
    raw_sig = np.maximum(min_sigma, base_sigma + rate_slope * rates + cov_slope * cov_gaps)
    ratios = abs_res / np.maximum(raw_sig, 1e-9)
    # Use 75th percentile of |res| / raw_sig so 1*sigma_hat covers ~75% of dev residuals
    scale_factor = float(np.percentile(ratios, 75)) if len(ratios) >= 4 else 1.0
    scale_factor = max(0.5, min(scale_factor, 4.0))

    return {
        "base_sigma": round(base_sigma * scale_factor, 8),
        "rate_slope": round(rate_slope * scale_factor, 8),
        "coverage_gap_slope": round(cov_slope * scale_factor, 8),
        "min_sigma": round(min_sigma * scale_factor, 8),
        "dev_mae": round(float(np.mean(abs_res)), 8),
        "dev_rmse": round(float(np.sqrt(np.mean(abs_res ** 2))), 8),
    }


def fit_region_residual_model(
    region_id: str,
    region_name: str,
    a_h: float,
    obs_train: Sequence[PairedObservation],
    obs_dev: Sequence[PairedObservation],
    *,
    abstention_z: float = 1.0,
    lambda_grid: Sequence[float] = DEFAULT_LAMBDA_GRID,
) -> dict[str, Any]:
    """
    Train and calibrate one region's interpretable residual AI model.

    Strictly verifies that no observation comes from SEALED_YEARS (2020-2021).
    Returns a JSON-serializable model specification compatible with
    eval.baselines.predict_baseline_e_residual_ai.
    """
    if a_h <= 0:
        raise ValueError(f"a_h must be > 0; got {a_h}")
    for o in (*obs_train, *obs_dev):
        if o.year in SEALED_YEARS:
            raise RuntimeError(f"Sealed year {o.year} cannot enter residual AI training/dev.")
    if len(obs_train) < 5:
        raise ValueError(f"Need at least 5 training observations for {region_id}; got {len(obs_train)}.")

    usable_mean = float(np.mean([o.viirs_usable_fraction for o in obs_train]))
    loyo_folds = _prepare_loyo_folds(obs_train, a_h)
    best_lam, cv_mae = _select_lambda_loyo(obs_train, a_h, lambda_grid, folds=loyo_folds)

    X_train = np.vstack([
        build_feature_row(o.viirs_r, o.viirs_usable_fraction, o.season_phase, usable_mean)
        for o in obs_train
    ])
    y_train = np.array([o.aqua_r - a_h * o.viirs_r for o in obs_train], dtype=np.float64)
    intercept, w, means, scales = _fit_ridge(X_train, y_train, best_lam)

    # Evaluate on training & previously inspected 2019 dev sets (before & after residual)
    def _eval_split(split_obs: Sequence[PairedObservation]) -> dict[str, Any]:
        if not split_obs:
            return {"n": 0, "raw_mae": None, "stage_a_mae": None, "residual_ai_mae": None}
        X_s = np.vstack([
            build_feature_row(o.viirs_r, o.viirs_usable_fraction, o.season_phase, usable_mean)
            for o in split_obs
        ])
        deltas = _predict_ridge(X_s, intercept, w, means, scales)
        raw_preds = np.array([o.viirs_r for o in split_obs], dtype=np.float64)
        base_preds = np.array([a_h * o.viirs_r for o in split_obs], dtype=np.float64)
        ai_preds = np.maximum(0.0, base_preds + deltas)
        actuals = np.array([o.aqua_r for o in split_obs], dtype=np.float64)
        return {
            "n": len(split_obs),
            "raw_mae": round(float(np.mean(np.abs(raw_preds - actuals))), 8),
            "stage_a_mae": round(float(np.mean(np.abs(base_preds - actuals))), 8),
            "residual_ai_mae": round(float(np.mean(np.abs(ai_preds - actuals))), 8),
            "stage_a_bias": round(float(np.mean(base_preds - actuals)), 8),
            "residual_ai_bias": round(float(np.mean(ai_preds - actuals)), 8),
            "ai_preds": ai_preds.tolist(),
        }

    train_eval = _eval_split(obs_train)
    dev_eval = _eval_split(obs_dev)

    # Calibrate error_model strictly on 2016-2018 LOYO out-of-fold residuals,
    # recomputing sensor factor a_H and usable_mean inside each fold so the
    # held-out training year never influences its own out-of-fold prediction.
    # 2019 outcomes do not enter current fitting or error-scale calibration
    # (2019 is previously inspected development data from an earlier release).
    oof_obs: list[PairedObservation] = []
    oof_preds: list[float] = []
    loyo_fold_a_h: dict[str, float] = {}
    all_folds_recomputed = bool(loyo_folds)
    for fold in loyo_folds:
        fold_a_h = float(fold["a_h"])
        loyo_fold_a_h[f"ex_{fold['hold_yr']}"] = round(fold_a_h, 8)
        all_folds_recomputed = all_folds_recomputed and bool(fold["a_h_recomputed"])
        ic_cv, w_cv, m_cv, s_cv = _fit_ridge(fold["X_tr"], fold["y_tr"], best_lam)
        d_cv = _predict_ridge(fold["X_va"], ic_cv, w_cv, m_cv, s_cv)
        for o, delta_val in zip(fold["va_obs"], d_cv):
            oof_obs.append(o)
            oof_preds.append(max(0.0, fold_a_h * o.viirs_r + float(delta_val)))

    if oof_obs:
        error_model = _fit_dev_error_model(oof_obs, oof_preds)
        error_model["oof_mae"] = error_model["dev_mae"]
        error_model["oof_rmse"] = error_model["dev_rmse"]
        error_model["fold_a_h_recomputed"] = all_folds_recomputed
        error_model["loyo_fold_a_h"] = loyo_fold_a_h
        error_model["calibration_source"] = "2016-2018_loyo_out_of_fold_recomputed_a_h"
    else:
        error_model = _fit_dev_error_model(obs_train, train_eval.get("ai_preds", []))
        error_model["oof_mae"] = error_model["dev_mae"]
        error_model["oof_rmse"] = error_model["dev_rmse"]
        error_model["fold_a_h_recomputed"] = False
        error_model["loyo_fold_a_h"] = {}
        error_model["calibration_source"] = "2016-2018_in_sample_fallback"

    # Build human-readable top learned effects (sorted by |standardized weight|)
    weights_dict = {name: round(float(val), 8) for name, val in zip(FEATURE_NAMES, w)}
    ranked_features = sorted(
        [
            {
                "feature": name,
                "standardized_weight": round(float(val), 6),
                "description": FEATURE_DESCRIPTIONS[name],
            }
            for name, val in zip(FEATURE_NAMES, w)
        ],
        key=lambda item: abs(item["standardized_weight"]),
        reverse=True,
    )

    # Summarize seasonal effective multiplier curve across 12 calendar months at median active rate
    active_rates = [o.viirs_r for o in obs_train if o.viirs_r > 0.005]
    ref_rate = float(np.median(active_rates)) if active_rates else 0.05
    seasonal_profile = []
    for month in range(1, 13):
        phase = (month - 0.5) / 12.0
        x_m = build_feature_row(ref_rate, usable_mean, phase, usable_mean).reshape(1, -1)
        d_m = float(_predict_ridge(x_m, intercept, w, means, scales)[0])
        eff_rate = max(0.0, a_h * ref_rate + d_m)
        seasonal_profile.append({
            "month": month,
            "effective_factor": round(eff_rate / ref_rate, 4) if ref_rate > 0 else round(a_h, 4),
            "residual_shift": round(d_m, 6),
        })

    return {
        "model_family": "ridge_residual_over_stage_a_v1",
        "region_id": region_id,
        "region_name": region_name,
        "training_years": sorted({o.year for o in obs_train}),
        "dev_years": sorted({o.year for o in obs_dev}),
        "dev_2019_provenance": "previously_inspected_development_data_excluded_from_current_fit",
        "a_h": round(float(a_h), 8),
        "loyo_fold_a_h": loyo_fold_a_h,
        "ridge_lambda": best_lam,
        "loyo_cv_mae_by_lambda": cv_mae,
        "usable_mean": round(usable_mean, 8),
        "intercept": round(float(intercept), 8),
        "weights": weights_dict,
        "feature_means": {name: round(float(val), 8) for name, val in zip(FEATURE_NAMES, means)},
        "feature_scales": {name: round(float(val), 8) for name, val in zip(FEATURE_NAMES, scales)},
        "abstention_z": float(abstention_z),
        "error_model": error_model,
        "top_learned_effects": ranked_features[:5],
        "seasonal_effective_factor_profile": seasonal_profile,
        "train_diagnostics": {k: v for k, v in train_eval.items() if k != "ai_preds"},
        "dev_diagnostics": {k: v for k, v in dev_eval.items() if k != "ai_preds"},
    }


def extract_weekly_observations(
    rows: Iterable[Mapping[str, Any]],
    adm1_code: int,
    years: Sequence[int],
    *,
    c_min: float = 0.99,
) -> list[PairedObservation]:
    """
    Convert non-sealed weekly parquet rows into PairedObservation records for
    a single registered region and year set.
    """
    rows_list = list(rows)
    assert_no_sealed_rows(rows_list)
    year_set = set(int(y) for y in years)
    region_name = REGIONS.get(adm1_code, str(adm1_code))
    region_id = f"GAUL-{adm1_code}"
    out: list[PairedObservation] = []

    for r in rows_list:
        if int(r["ADM1_CODE"]) != adm1_code:
            continue
        yr = int(r["iso_year"])
        if yr not in year_set:
            continue
        if not bool(r.get("comparison_eligible", False)):
            continue
        if r.get("state_aqua") != "complete" or r.get("state_viirs") != "complete":
            continue
        cov_a = float(r.get("coverage_aqua") or 0.0)
        cov_v = float(r.get("coverage_viirs") or 0.0)
        if cov_a < c_min or cov_v < c_min:
            continue
        o_a = int(r["O_aqua"])
        o_v = int(r["O_viirs"])
        d_a = int(r["D_aqua"])
        d_v = int(r["D_viirs"])
        n_fp = int(r["N_fp"])
        if o_a <= 0 or o_v <= 0 or n_fp <= 0:
            continue
        week_num = int(r["iso_week"])
        phase = ((week_num - 0.5) / 52.0) % 1.0
        usable_frac = min(1.0, max(0.0, o_v / (float(n_fp) * 7.0)))
        out.append(
            PairedObservation(
                region_id=region_id,
                region_name=region_name,
                year=yr,
                season_phase=phase,
                viirs_r=1000.0 * d_v / o_v,
                viirs_usable_fraction=usable_frac,
                aqua_r=1000.0 * d_a / o_a,
                viirs_d=d_v,
                viirs_o=o_v,
                aqua_d=d_a,
                aqua_o=o_a,
                period_label=f"{yr}-W{week_num:02d}",
            )
        )
    out.sort(key=lambda o: (o.year, o.period_label))
    return out


def predict_from_spec(
    model_spec: Mapping[str, Any],
    viirs_r: float,
    viirs_usable_fraction: float,
    season_phase: float,
    *,
    ablate_residual: bool = False,
) -> tuple[float, float, float]:
    """
    Predict (aqua_scale_rate, learned_residual, sigma_hat) using a fitted model
    specification dict. Mirrors eval.baselines.predict_residual_ai_rate exactly.
    """
    a_h = float(model_spec["a_h"])
    base_rate = a_h * float(viirs_r)
    if ablate_residual:
        delta_r = 0.0
    else:
        usable_mean = float(model_spec["usable_mean"])
        x = build_feature_row(viirs_r, viirs_usable_fraction, season_phase, usable_mean)
        intercept = float(model_spec["intercept"])
        weights = np.array([float(model_spec["weights"][n]) for n in FEATURE_NAMES], dtype=np.float64)
        means = np.array([float(model_spec["feature_means"][n]) for n in FEATURE_NAMES], dtype=np.float64)
        scales = np.array([float(model_spec["feature_scales"][n]) for n in FEATURE_NAMES], dtype=np.float64)
        delta_r = float(_predict_ridge(x.reshape(1, -1), intercept, weights, means, scales)[0])
    pred_rate = max(0.0, base_rate + delta_r)
    err = model_spec["error_model"]
    cov_gap = max(0.0, 1.0 - max(0.0, min(1.0, float(viirs_usable_fraction))))
    sigma_hat = max(
        float(err["min_sigma"]),
        float(err["base_sigma"]) + float(err["rate_slope"]) * pred_rate + float(err["coverage_gap_slope"]) * cov_gap,
    )
    return pred_rate, delta_r, sigma_hat


def train_ca_bc_residual_models(
    rows: Sequence[Mapping[str, Any]],
    stage_a_factors_by_adm1: Mapping[int, float],
    *,
    c_min: float = 0.99,
    abstention_z: float = 1.0,
) -> dict[str, Any]:
    """Fit separate interpretable residual models for California (3218) and BC (826)."""
    assert_no_sealed_rows(rows)
    by_region: dict[str, Any] = {}
    for adm1_code, name in REGIONS.items():
        if adm1_code not in stage_a_factors_by_adm1:
            continue
        obs_train = extract_weekly_observations(rows, adm1_code, TRAINING_YEARS, c_min=c_min)
        obs_dev = extract_weekly_observations(rows, adm1_code, (DEV_YEAR,), c_min=c_min)
        rid = f"GAUL-{adm1_code}"
        by_region[rid] = fit_region_residual_model(
            region_id=rid,
            region_name=name,
            a_h=float(stage_a_factors_by_adm1[adm1_code]),
            obs_train=obs_train,
            obs_dev=obs_dev,
            abstention_z=abstention_z,
        )
    return {
        "schema_version": "tte-residual-ai-v1",
        "training_years": list(TRAINING_YEARS),
        "dev_years": [DEV_YEAR],
        "dev_2019_status": (
            "previously_inspected_development_data (excluded from current 2016-2018 "
            "fitting and LOYO error-scale calibration; a prior release used 2019 outcomes)"
        ),
        "sealed_years_excluded": list(SEALED_YEARS),
        "c_min": c_min,
        "by_region": by_region,
    }
