"""Unit tests for artifact_pipeline.build_sealed_2020_2021_package."""

from __future__ import annotations

import calendar
import json
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from artifact_pipeline.build_sealed_2020_2021_package import (
    assemble_and_run_sealed_eval,
    build_sealed_cases_from_daily_rows,
    load_frozen_2016_2018_baselines,
)


def _synthetic_sealed_daily_rows(*, drop_aug2020_aqua_days: tuple[int, ...] = (16, 17, 18)) -> list[dict]:
    rows = []
    for adm1, n_fp in ((3218, 473731), (826, 1101703)):
        for yr in (2020, 2021):
            for mo in range(1, 13):
                for day in range(1, calendar.monthrange(yr, mo)[1] + 1):
                    a_ok = not (yr == 2020 and mo == 8 and day in drop_aug2020_aqua_days)
                    rows.append({
                        "ADM1_CODE": adm1,
                        "date": f"{yr}-{mo:02d}-{day:02d}",
                        "N_fp": n_fp,
                        "aqua_file_present": 1 if a_ok else 0,
                        "viirs_file_present": 1,
                        "D_aqua": 40 if a_ok else None,
                        "O_aqua": 300000 if a_ok else None,
                        "D_viirs": 30,
                        "O_viirs": 300000,
                    })
    return rows


def test_rejects_non_sealed_year() -> None:
    baselines = load_frozen_2016_2018_baselines()
    bad = [{
        "ADM1_CODE": 3218, "date": "2019-07-01", "N_fp": 473731,
        "aqua_file_present": 1, "viirs_file_present": 1,
        "D_aqua": 10, "O_aqua": 100000, "D_viirs": 10, "O_viirs": 100000,
    }]
    with pytest.raises(ValueError, match="Non-sealed year"):
        build_sealed_cases_from_daily_rows(bad, baselines)


def test_aug2020_outage_flagged_and_eval_runs_end_to_end(tmp_path: Path) -> None:
    rows = _synthetic_sealed_daily_rows(drop_aug2020_aqua_days=(16, 17, 18))
    pq_path = tmp_path / "sealed_daily_CA_BC_2020_2021.parquet"
    pq.write_table(pa.Table.from_pylist(rows), pq_path)

    sealed_dir = tmp_path / "sealed_eval_dir"
    out_summary = tmp_path / "eval_summary_sealed_2020_2021.json"
    summary = assemble_and_run_sealed_eval(pq_path, sealed_dir, out_summary, only_eligible=True)

    all_48 = json.loads((sealed_dir / "cases_all_48.json").read_text(encoding="utf-8"))
    eligible = json.loads((sealed_dir / "cases.json").read_text(encoding="utf-8"))
    assert len(all_48) == 48
    assert len(eligible) == 46  # Aug 2020 dropped for CA & BC due to Aqua outage
    aug20_ca = next(c for c in all_48 if c["case_id"] == "GAUL-3218:2020-08")
    assert aug20_ca["paired_comparison_eligible"] is False
    assert aug20_ca["outage_flag"] is True
    assert "aqua_missing_days" in aug20_ca["ineligible_reasons"]
    assert "baseline_e_residual_ai" in summary
    assert out_summary.exists()
    manifest = json.loads((sealed_dir / "sealed_manifest.json").read_text(encoding="utf-8"))
    assert manifest["n_cases_all_48"] == 48
    assert manifest["n_cases_scored"] == 46
    assert "GAUL-3218:2020-08" in manifest["outage_flagged_cases"]


def test_missing_tile_day_marks_sealed_month_ineligible() -> None:
    baselines = load_frozen_2016_2018_baselines()
    rows = _synthetic_sealed_daily_rows(drop_aug2020_aqua_days=())
    for r in rows:
        r["tiles_expected"] = 3 if r["ADM1_CODE"] == 3218 else 5
        r["aqua_tiles"] = r["tiles_expected"]
        r["viirs_tiles"] = r["tiles_expected"]
        if r["ADM1_CODE"] == 3218 and r["date"] == "2021-05-10":
            r["viirs_tiles"] = 2  # 1 of 3 tiles missing!
    cases = build_sealed_cases_from_daily_rows(rows, baselines)
    may21_ca = next(c for c in cases if c["case_id"] == "GAUL-3218:2021-05")
    assert may21_ca["paired_comparison_eligible"] is False
    assert may21_ca["viirs_days_with_file"] == 30
    assert "viirs_missing_days" in may21_ca["ineligible_reasons"]


def test_sealed_colab_notebook_json_and_python_syntax_valid() -> None:
    import ast
    nb_path = Path(__file__).resolve().parents[2] / "notebooks" / "THE_THIRD_EYE_Sealed_2020_2021_Holdout_Colab.ipynb"
    nb = json.loads(nb_path.read_text(encoding="utf-8"))
    code_cells = [c for c in nb["cells"] if c["cell_type"] == "code"]
    assert len(code_cells) >= 4
    for idx, cell in enumerate(code_cells):
        src = "".join(cell["source"])
        cleaned = "\n".join("" if ln.lstrip().startswith("!") else ln for ln in src.splitlines())
        ast.parse(cleaned, filename=f"sealed_colab_cell_{idx}")
