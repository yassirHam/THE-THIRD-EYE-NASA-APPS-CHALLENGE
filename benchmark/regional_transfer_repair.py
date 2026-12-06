"""Fixed three-day archive replay for the registered transfer experiment."""

from collections import defaultdict
from itertools import groupby
from types import SimpleNamespace

from science.methods import masked_repair_benchmark as repair


def observed_mask(daily: dict, training_years: list[int]) -> dict | None:
    for (year, month), rows in groupby(daily.items(), key=lambda row: (row[0].year, row[0].month)):
        if year not in training_years:
            continue
        missing = [day.day for day, values in rows if day.day <= 28 and values["viirs"].files == 0]
        blocks = []
        for _, run in groupby(enumerate(missing), key=lambda item: item[1] - item[0]):
            days = [day for _, day in run]
            blocks.extend(tuple(days[i:i + 3]) for i in range(0, len(days) - 2, 3))
        if len(blocks) >= 3:
            return {"mask_id": "local_observed_9d", "source_month": f"{year}-{month:02d}",
                    "blocks": tuple(blocks[:3])}
    return None


def run_repair(daily: dict, footprint: int, protocol: dict, local: dict, cases: list[dict]) -> dict:
    primary = protocol["repair"]["frozen_selector"]
    real_mask = observed_mask(daily, protocol["training_years"])
    masks = [*repair.MASK_PATTERNS]
    if real_mask:
        masks.append(real_mask)
    by_month = defaultdict(dict)
    for day, values in daily.items():
        if day.year in protocol["evaluation_years"]:
            viirs = values["viirs"]
            by_month[day.strftime("%Y-%m")][day.day] = SimpleNamespace(
                d_viirs=viirs.detections, o_viirs=viirs.usable,
            )
    trials = []
    month_counts = defaultdict(lambda: defaultdict(float))
    for case in cases:
        key = case["month"]
        month = int(key[-2:])
        by_day = by_month[key]
        baseline = case["baseline_rate"]
        reference = case["reference_direction"]

        def verdict(rows: dict) -> int | None:
            detections = sum(row.d_viirs for row in rows.values())
            usable = sum(row.o_viirs for row in rows.values())
            if usable == 0:
                return None
            return repair._predict_month_verdict(
                detections, usable, len(rows), footprint, (month - 0.5) / 12.0,
                baseline, protocol["practical_margin"], local, protocol["abstention_z"],
            )["pred_dir"]

        def payoff(prediction: int | None) -> int:
            if prediction is None:
                return 0
            return 1 if reference and prediction == reference else -1

        for mask in masks:
            blocks = mask["blocks"]
            hidden_days = {day for block in blocks for day in block}
            visible = {day: row for day, row in by_day.items() if day not in hidden_days}
            before_direction = verdict(visible)
            choices = {
                selector: repair._select_block_index(
                    selector, blocks=blocks, visible_by_day=visible, n_fp=footprint, month=month,
                    aqua_base=baseline, tau=protocol["practical_margin"],
                    stage_a_variants=local["loyo_fold_a_h"], model_spec=local,
                )
                for selector in (primary, "highest_activity_neighbor")
            }
            after_directions = [verdict({**visible, **{day: by_day[day] for day in block}})
                                for block in blocks]
            before = payoff(before_direction)
            after = [payoff(prediction) for prediction in after_directions]
            for selector, scores in {
                **{selector: [after[index]] for selector, index in choices.items()},
                "uniform_random": after,
            }.items():
                for metric, event in (
                    ("correct_gained", sum(before != 1 and s == 1 for s in scores)),
                    ("correct_lost", sum(before == 1 and s != 1 for s in scores)),
                    ("wrong_introduced", sum(before != -1 and s == -1 for s in scores)),
                ):
                    month_counts[key][f"{selector}.{metric}"] += event / len(scores)
            difference = after[choices[primary]] - after[choices["highest_activity_neighbor"]]
            trials.append({
                "month": key, "mask": mask["mask_id"], "candidate_blocks": blocks,
                "reference_direction": reference, "before_direction": before_direction,
                "after_directions_by_block": after_directions, "selected_block_indexes": choices,
                "choice_mattered": "helped" if difference > 0 else "worse" if difference < 0 else "tied",
            })
    return {
        "status": "evaluated",
        "budget_days": protocol["repair"]["budget_days"],
        "selector": primary,
        "distinct_months": len(month_counts),
        "mask_trials": len(trials),
        "observed_mask": real_mask,
        "observed_mask_status": "available" if real_mask else "no_qualifying_training_outage",
        "expected_events_by_month_across_masks": dict(month_counts),
        "trials": trials,
    }
