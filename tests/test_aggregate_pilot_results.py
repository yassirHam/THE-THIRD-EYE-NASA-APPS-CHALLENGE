"""Regression tests for benchmark.aggregate_pilot_results."""

from __future__ import annotations

import csv
from pathlib import Path

import pytest

from benchmark.aggregate_pilot_results import aggregate_pilot_csvs

HEADER = [
    "participant_id", "role", "years_exp", "order_group", "case_id", "slot_type",
    "condition", "paired_comparison_eligible", "chosen_direction", "approved_publish",
    "confidence_1_5", "seconds_elapsed", "aqua_reference_direction",
    "is_unsupported_claim", "is_supported_withheld",
]


def _make_participant_rows(pid: str = "P01", *, flip_first: bool = False) -> list[dict[str, str]]:
    cases = [
        ("GAUL-3218:2024-07", "calibrated_calendar", "increase", "true", "true", "false"),
        ("GAUL-3218:2023-02", "calibrated_calendar", "insufficient_evidence", "false", "false", "false"),
        ("GAUL-826:2022-11", "calibrated_calendar", "increase", "true", "true", "false"),
        ("GAUL-826:2023-09", "calibrated_calendar", "increase", "true", "false", "false"),
        ("GAUL-826:2022-08", "the_third_eye", "insufficient_evidence", "false", "false", "false"),
        ("GAUL-3218:2023-04", "the_third_eye", "insufficient_evidence", "false", "false", "false"),
        ("GAUL-826:2022-12", "the_third_eye", "insufficient_evidence", "false", "false", "true"),
        ("GAUL-826:2025-08", "the_third_eye", "decrease", "true", "false", "false"),
    ]
    rows = []
    for i, (cid, cond, ch, pub, unsup, withh) in enumerate(cases):
        if i == 0 and flip_first:
            ch, pub, unsup = "insufficient_evidence", "false", "false"
        rows.append({
            "participant_id": pid,
            "role": "GIS Analyst",
            "years_exp": "4",
            "order_group": "group_a",
            "case_id": cid,
            "slot_type": "test",
            "condition": cond,
            "paired_comparison_eligible": "true",
            "chosen_direction": ch,
            "approved_publish": pub,
            "confidence_1_5": "4",
            "seconds_elapsed": "20",
            "aqua_reference_direction": "increase",
            "is_unsupported_claim": unsup,
            "is_supported_withheld": withh,
        })
    return rows


def _write_csv(path: Path, rows: list[dict[str, str]]) -> None:
    with path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=HEADER)
        w.writeheader()
        w.writerows(rows)


def test_identical_duplicate_csv_counted_once(tmp_path: Path) -> None:
    rows = _make_participant_rows("P01")
    _write_csv(tmp_path / "pilot_results_P01.csv", rows)
    _write_csv(tmp_path / "pilot_results_P01_copy.csv", rows)

    summary = aggregate_pilot_csvs(tmp_path)
    assert summary["n_participants"] == 1
    assert summary["n_total_decisions"] == 8
    assert summary["n_duplicate_rows_deduplicated"] == 8
    assert summary["calibrated_calendar"]["n_decisions"] == 4
    assert summary["calibrated_calendar"]["unsupported_claims_approved"] == 2
    assert summary["the_third_eye"]["n_decisions"] == 4
    assert summary["the_third_eye"]["unsupported_claims_approved"] == 0
    assert summary["the_third_eye"]["supported_trends_withheld"] == 1


def test_conflicting_duplicate_raises(tmp_path: Path) -> None:
    _write_csv(tmp_path / "pilot_results_P01_a.csv", _make_participant_rows("P01", flip_first=False))
    _write_csv(tmp_path / "pilot_results_P01_b.csv", _make_participant_rows("P01", flip_first=True))

    with pytest.raises(ValueError, match="Conflicting duplicate"):
        aggregate_pilot_csvs(tmp_path)


def test_incomplete_participant_raises(tmp_path: Path) -> None:
    rows = _make_participant_rows("P01")[:-1]  # only 3 in the_third_eye
    _write_csv(tmp_path / "pilot_results_P01.csv", rows)

    with pytest.raises(ValueError, match="expected 4 decisions per condition"):
        aggregate_pilot_csvs(tmp_path)


def test_outside_protocol_case_id_raises(tmp_path: Path) -> None:
    rows = _make_participant_rows("P01")
    rows[0]["case_id"] = "outside-protocol"
    _write_csv(tmp_path / "pilot_results_P01.csv", rows)

    with pytest.raises(ValueError, match="Unregistered case_id"):
        aggregate_pilot_csvs(tmp_path)


def test_mixed_condition_within_registered_set_raises(tmp_path: Path) -> None:
    rows = _make_participant_rows("P01")
    # Swap condition between 1 case in set_1 and 1 case in set_2 (keeps 4+4 count but violates set assignment)
    rows[0]["condition"] = "the_third_eye"
    rows[4]["condition"] = "calibrated_calendar"
    _write_csv(tmp_path / "pilot_results_P01.csv", rows)

    with pytest.raises(ValueError, match="Invalid set-to-condition assignment"):
        aggregate_pilot_csvs(tmp_path)


def test_order_group_mismatch_raises(tmp_path: Path) -> None:
    rows = _make_participant_rows("P01")
    for r in rows:
        r["order_group"] = "group_b"  # claims group_b while set_1 uses calibrated_calendar
    _write_csv(tmp_path / "pilot_results_P01.csv", rows)

    with pytest.raises(ValueError, match="order_group"):
        aggregate_pilot_csvs(tmp_path)
