"""Evaluate the registered regional transfer experiment from Earth Engine daily CSVs."""

from __future__ import annotations

import argparse
import calendar
import csv
import hashlib
import json
from collections import Counter
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from itertools import groupby
from pathlib import Path

import numpy as np

from benchmark.regional_transfer_repair import run_repair
from science.methods.residual_ai import PairedObservation, fit_region_residual_model, predict_from_spec


ROOT = Path(__file__).resolve().parents[1]
PROTOCOL_PATH = ROOT / "benchmark" / "regional_transfer_protocol.json"
SENSORS = ("aqua", "viirs")
METHODS = ("direct_viirs", "fixed_conversion", "shared_residual", "local_residual")


def file_digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


@dataclass(frozen=True)
class Support:
    files: int
    processed: int
    detections: int
    usable: int


def count(value: str) -> int:
    number = Decimal(value)
    if not number.is_finite() or number != number.to_integral_value():
        raise ValueError(f"Expected an integer count, got {value!r}")
    return int(number)


def read_daily(paths: list[Path], protocol: dict, protocol_hash: str) -> tuple[dict, int, str]:
    years = protocol["training_years"] + protocol["evaluation_years"]
    expected = {
        date(year, 1, 1) + timedelta(days=i)
        for year in years for i in range(366 if calendar.isleap(year) else 365)
    }
    daily = {}
    footprint = None
    acquisition = None
    for path in paths:
        with path.open(encoding="utf-8-sig", newline="") as stream:
            for row in csv.DictReader(stream):
                day = date.fromisoformat(row["date"])
                if day not in expected or day in daily:
                    raise ValueError(f"{path}: unexpected or duplicate day {day}")
                if row["protocol_sha256"] != protocol_hash:
                    raise ValueError(f"{path}: export does not match the frozen protocol")
                source = row.get("acquisition_route", "earth_engine")
                if source not in {"earth_engine", "lp_daac_granules"} or acquisition not in (None, source):
                    raise ValueError(f"{path}: use one acquisition route per evaluation report")
                acquisition = source
                n = count(row["footprint_cells"])
                if n <= 0 or (footprint is not None and n != footprint):
                    raise ValueError(f"{path}: invalid or inconsistent footprint on {day}")
                footprint = n
                daily[day] = {}
                for sensor in SENSORS:
                    files, processed, d, o = (
                        count(row[f"{sensor}_{field}"]) for field in ("files", "processed", "d", "o")
                    )
                    if (files not in (0, 1) or not 0 <= d <= o <= processed <= n
                            or (files == 0 and processed != 0)):
                        raise ValueError(f"{path}: invalid {sensor} accounting on {day}")
                    daily[day][sensor] = Support(files, processed, d, o)
    if missing := sorted(expected - daily.keys()):
        raise ValueError(f"Missing export rows, starting on {missing[0]} ({len(missing)} total).")
    assert footprint is not None and acquisition is not None
    return dict(sorted(daily.items())), footprint, acquisition


def period(days: list, footprint: int) -> tuple[dict, list[str]]:
    totals = {}
    reasons = []
    for sensor in SENSORS:
        rows = [row[sensor] for row in days]
        totals[sensor] = (sum(row.detections for row in rows), sum(row.usable for row in rows))
        if any(row.files == 0 for row in rows):
            reasons.append(f"{sensor}_missing_file")
        if any(row.files and row.processed < footprint for row in rows):
            reasons.append(f"{sensor}_incomplete_footprint")
        if totals[sensor][1] == 0:
            reasons.append(f"{sensor}_no_usable_observations")
    return totals, reasons


def rate(counts: tuple[int, int]) -> float:
    d, o = counts
    return 1000 * d / o


def pooled_rate(counts: list[tuple[int, int]]) -> float:
    return rate((sum(d for d, _ in counts), sum(o for _, o in counts)))


def direction(effect: float, margin: float) -> int:
    return int(effect > margin) - int(effect < -margin)


def classify(reference: int, conclusion: int | None) -> str:
    if conclusion is None:
        return "withheld"
    if conclusion == reference:
        return "correct_directional" if reference else "correct_within_margin"
    if conclusion == 0:
        return "missed_change"
    return "wrong_direction" if reference else "unsupported_direction"


def prediction_summary(cases: list[dict], method: str) -> dict:
    def metrics(sample: list[dict]) -> dict:
        predictions = [case["predictions"][method] for case in sample]
        outcomes = Counter(p["outcome"] for p in predictions)
        n = len(predictions)
        return {
            "mae": sum(p["absolute_error"] for p in predictions) / n,
            "correct": (outcomes["correct_directional"] + outcomes["correct_within_margin"]) / n,
            "wrong": (outcomes["wrong_direction"] + outcomes["unsupported_direction"]
                      + outcomes["missed_change"]) / n,
            "withheld": outcomes["withheld"] / n,
        }

    values = metrics(cases)
    counts = Counter(case["predictions"][method]["outcome"] for case in cases)
    years = [list(rows) for _, rows in groupby(cases, key=lambda case: case["year"])]
    # Resample entire years to keep within-season months together.
    rng = np.random.default_rng(27)
    samples = [
        metrics([case for index in indices for case in years[index]])
        for indices in rng.integers(len(years), size=(2000, len(years)))
    ]
    return {
        "evaluated_months": len(cases),
        "evaluated_years": len(years),
        "mae": values["mae"],
        **{key: round(values[key] * len(cases)) for key in ("correct", "wrong", "withheld")},
        "outcomes": dict(sorted(counts.items())),
        "intervals_95": {key: np.quantile([s[key] for s in samples], [0.025, 0.975]).tolist()
                         for key in values},
    }


def training_weeks(daily: dict, footprint: int, protocol: dict) -> list[PairedObservation]:
    region = protocol["region"]
    observations = []
    for (year, week), rows in groupby(daily.items(), key=lambda item: item[0].isocalendar()[:2]):
        if year not in protocol["training_years"]:
            continue
        days = [counts for day, counts in rows if day.year in protocol["training_years"]]
        if len(days) != 7:
            continue
        totals, reasons = period(days, footprint)
        if reasons:
            continue
        da, oa = totals["aqua"]
        dv, ov = totals["viirs"]
        observations.append(PairedObservation(
            region["id"], region["name"], year, ((week - 0.5) / 52.0) % 1.0,
            rate((dv, ov)), ov / (footprint * 7), rate((da, oa)), dv, ov, da, oa,
            f"{year}-W{week:02d}",
        ))
    return observations


def run(
    daily: dict, footprint: int, protocol: dict, donors: list[dict], *, qualification_only: bool = False,
) -> dict:
    observations = training_weeks(daily, footprint, protocol)
    training_counts = Counter(obs.year for obs in observations)
    baseline_counts = {month: [] for month in range(1, 13)}
    exclusions = {}
    eligible = []
    for (year, month), rows in groupby(daily.items(), key=lambda item: (item[0].year, item[0].month)):
        rows = list(rows)
        counts, reasons = period([values for _, values in rows], footprint)
        if year in protocol["training_years"]:
            # The observed Aqua baseline is shared by every method, including the
            # no-local-sensor-fitting methods. Require only Aqua support for it.
            if not any(reason.startswith("aqua_") for reason in reasons):
                baseline_counts[month].append(counts["aqua"])
            continue
        if len(baseline_counts[month]) < protocol["min_complete_baseline_months_per_calendar_month"]:
            reasons.append("insufficient_aqua_baseline")
        key = f"{year}-{month:02d}"
        if reasons:
            exclusions[key] = reasons
        else:
            eligible.append((year, month, key, counts, len(rows)))

    eligible_years = sorted({row[0] for row in eligible})
    feasibility_reasons = []
    if len(eligible) < protocol["min_eligible_evaluation_months"]:
        feasibility_reasons.append("too_few_eligible_evaluation_months")
    if len(eligible_years) < protocol["min_evaluation_years_with_eligible_months"]:
        feasibility_reasons.append("too_few_evaluation_years")

    result = {
        "region": protocol["region"],
        "products": protocol["products"],
        "training_years": protocol["training_years"],
        "evaluation_years": protocol["evaluation_years"],
        "footprint_cells": footprint,
        "eligible_evaluation_months": len(eligible),
        "eligible_evaluation_years": eligible_years,
        "complete_training_weeks_by_year": dict(sorted(training_counts.items())),
        "baseline_months_by_calendar_month": {m: len(rows) for m, rows in baseline_counts.items()},
        "excluded_months": exclusions,
        "feasibility_reasons": feasibility_reasons,
        "evidence_card": None,
    }
    if feasibility_reasons:
        return {**result, "status": "insufficient_overlap",
                "repair": {"status": "insufficient_overlap"}}
    if qualification_only:
        return {**result, "status": "eligible_for_evaluation"}

    local = None
    local_unavailable = None
    if any(training_counts[year] < protocol["min_complete_training_weeks_per_year"]
           for year in protocol["training_years"]):
        local_unavailable = "too_few_complete_training_weeks"
    elif any(sum(obs.aqua_d for obs in observations if obs.year != year) == 0
             or sum(obs.viirs_d for obs in observations if obs.year != year) == 0
             for year in protocol["training_years"]):
        local_unavailable = "zero_training_fire_rate_in_leave_one_year_out_fold"
    else:
        aqua = pooled_rate([(obs.aqua_d, obs.aqua_o) for obs in observations])
        viirs = pooled_rate([(obs.viirs_d, obs.viirs_o) for obs in observations])
        local = fit_region_residual_model(
            protocol["region"]["id"], protocol["region"]["name"], aqua / viirs, observations, [],
            abstention_z=protocol["abstention_z"],
        )
        if not local["error_model"]["fold_a_h_recomputed"]:
            raise RuntimeError("Local calibration requires recomputed out-of-fold factors.")

    cases = []
    fixed_factor = sum(spec["a_h"] for spec in donors) / len(donors)
    z = protocol["abstention_z"]
    margin = protocol["practical_margin"]
    for year, month, key, counts, n_days in eligible:
        aqua = rate(counts["aqua"])
        viirs = rate(counts["viirs"])
        baseline = pooled_rate(baseline_counts[month])
        reference = direction(aqua - baseline, margin)
        features = (viirs, counts["viirs"][1] / (footprint * n_days), (month - 0.5) / 12.0)
        donor_predictions = [predict_from_spec(spec, *features) for spec in donors]
        shared = sum(p for p, _, _ in donor_predictions) / len(donors)
        shared_guard = max(abs(p - shared) + z * s for p, _, s in donor_predictions)
        estimates = {
            "direct_viirs": (viirs, 0.0, False),
            "fixed_conversion": (fixed_factor * viirs, 0.0, False),
            "shared_residual": (shared, shared_guard, True),
        }
        if local is not None:
            local_rate, _, local_sigma = predict_from_spec(local, *features)
            estimates["local_residual"] = (local_rate, z * local_sigma, True)
        predictions = {}
        for method, (prediction, guard, abstains) in estimates.items():
            conclusion = direction(prediction - baseline, margin + guard)
            if abstains and conclusion == 0:
                conclusion = None
            predictions[method] = {
                "rate": prediction, "absolute_error": abs(prediction - aqua),
                "direction": conclusion, "outcome": classify(reference, conclusion),
            }
        cases.append({
            "month": key, "year": year, "counts": counts, "baseline_rate": baseline,
            "aqua_rate": aqua, "reference_direction": reference, "predictions": predictions,
        })

    summaries = {method: prediction_summary(cases, method) for method in METHODS
                 if method in cases[0]["predictions"]}
    shared_summary = summaries["shared_residual"]

    def case_priority(case: dict) -> int:
        outcome = case["predictions"]["shared_residual"]["outcome"]
        if outcome in ("wrong_direction", "unsupported_direction"):
            return 0
        if outcome == "withheld" and case["reference_direction"]:
            return 1
        if outcome == "correct_directional":
            return 2
        return 3

    excluded_count = len(exclusions)
    if excluded_count:
        limitation = f"{excluded_count} months lacked complete paired evidence or an Aqua baseline."
    elif shared_summary["wrong"]:
        limitation = f"The shared model issued {shared_summary['wrong']} wrong conclusions."
    elif shared_summary["withheld"]:
        limitation = f"The shared model withheld {shared_summary['withheld']} conclusions."
    else:
        limitation = f"Agreement was measured against Aqua in {len(cases)} months inside this study area."
    return {
        **result, "status": "evaluated", "local_calibration_unavailable": local_unavailable,
        "fixed_factor": fixed_factor, "local_model": local, "methods": summaries, "cases": cases,
        "repair": run_repair(daily, footprint, protocol, local, cases) if local is not None
        else {"status": "local_calibration_unavailable"},
        "evidence_card": {
            "region_name": protocol["region"]["name"], "years": protocol["evaluation_years"],
            "sensors": ["MODIS Aqua", "Suomi NPP VIIRS"], "method": "shared_residual",
            "evaluated_months": len(cases),
            **{key: shared_summary[key] for key in ("correct", "wrong", "withheld")},
            "limitation": limitation,
            "case_month": min(cases, key=case_priority)["month"],
        },
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path, nargs="+", help="One complete registered export per year.")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--qualification-only", action="store_true",
                        help="Report support and exclusions with no test predictions or scores.")
    args = parser.parse_args()
    protocol = json.loads(PROTOCOL_PATH.read_text(encoding="utf-8"))
    protocol_hash = file_digest(PROTOCOL_PATH)
    for name, digest in protocol["frozen_inputs_sha256"].items():
        if file_digest(ROOT / name) != digest:
            raise ValueError(f"Frozen input changed: {name}")
    models = json.loads((ROOT / "benchmark" / "residual_model.json").read_text(encoding="utf-8"))
    donors = [models["by_region"][region] for region in protocol["shared_donor_ids"]]
    daily, footprint, acquisition = read_daily(args.csv, protocol, protocol_hash)
    result = run(daily, footprint, protocol, donors, qualification_only=args.qualification_only)
    result.update(
        protocol_version=protocol["protocol_version"], protocol_sha256=protocol_hash,
        frozen_base_commit=protocol["base_commit"],
        acquisition_route=acquisition,
        source_sha256={str(path): file_digest(path) for path in args.csv},
    )
    args.out.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(f"{result['status']}: {result['eligible_evaluation_months']} eligible months. {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
