"""Regression tests for artifact_pipeline.build_global_cities_layer.

Covers:
  1. Multi-tile missing-tile completeness (removing one tile on one day makes
     the month ineligible and excludes partial-tile counts).
  2. Extraction-deduplicated v2 checkpoints never halve valid January counts.
  3. Legacy unversioned v1 checkpoints fail closed by default and withhold
     ambiguous Jan 1-3 overlap dates (without guessing/halving) when opted in.
  4. Sealed 2020-2021 dates never enter open outputs or model calibration.
  5. Colab notebook JSON & Python syntax validity.
"""

from __future__ import annotations

import ast
import calendar
import json
from pathlib import Path

import pytest

from artifact_pipeline.build_global_cities_layer import (
    DEFAULT_NOTEBOOK,
    build_global_cities_artifact,
    city_sinu_tile_counts,
)


def _v2_ckpt(tile_tag: str, cities: dict) -> dict:
    return {
        "checkpoint_schema_version": 2,
        "tile_tag": tile_tag,
        "deduplicated_by": ["tile_tag", "date_iso"],
        "aqua_dates_deduplicated": True,
        "viirs_dates_deduplicated": True,
        "cities": cities,
    }


def _populate_month(dmap: dict, year: int, month: int, *, da: int, oa: int, dv: int, ov: int, oc: int = 0) -> None:
    for day in range(1, calendar.monthrange(year, month)[1] + 1):
        dmap[f"{year}-{month:02d}-{day:02d}"] = {
            "aqua_present": 1,
            "viirs_present": 1,
            "D_aqua": da,
            "O_aqua": oa,
            "D_viirs": dv,
            "O_viirs": ov,
            "O_common": oc,
            "D_aqua_common": 0,
            "D_viirs_common": 0,
        }


class TestGlobalCitiesLayer:
    def test_multi_tile_missing_viirs_tile_on_one_day_marks_month_ineligible(self, tmp_path: Path) -> None:
        """Exact reviewer repro: 2-tile city (US-ATLANTA), drop VIIRS from 1 tile on Feb 7."""
        atlanta = {"US-ATLANTA": {"name": "Atlanta, GA, USA", "country": "USA", "bbox": (-84.68, 33.55, -84.10, 34.02)}}
        req = city_sinu_tile_counts(atlanta["US-ATLANTA"]["bbox"])
        assert sorted(req.keys()) == ["h10v05", "h11v05"]

        ckpt_dir = tmp_path / "ckpts"
        ckpt_dir.mkdir()

        for t_tag, tnfp in req.items():
            dmap: dict = {}
            for yr in (2016, 2017, 2018, 2023):
                for mo in range(1, 13):
                    _populate_month(
                        dmap, yr, mo,
                        da=1, oa=min(100, tnfp),
                        dv=1, ov=min(100, tnfp),
                        oc=min(90, tnfp),
                    )
            # Remove VIIRS from ONE tile (h11v05) on 2023-02-07
            if t_tag == "h11v05":
                dmap["2023-02-07"]["viirs_present"] = 0
                dmap["2023-02-07"]["D_viirs"] = 0
                dmap["2023-02-07"]["O_viirs"] = 0
            (ckpt_dir / f"{t_tag}.json").write_text(
                json.dumps(_v2_ckpt(t_tag, {"US-ATLANTA": dmap})), encoding="utf-8"
            )

        out_b = tmp_path / "bundle"
        out_p = tmp_path / "public"
        build_global_cities_artifact(
            ckpt_dir, bundle_out=out_b, public_out=out_p, registry_override=atlanta
        )
        doc = json.loads((out_p / "global_cities_summary.json").read_text(encoding="utf-8"))
        city = doc["cities"][0]
        feb23 = next(m for m in city["monthly_2022_2025"] if m["ym"] == "2023-02")
        assert feb23["days"] == 28
        assert feb23["a_days"] == 28
        assert feb23["v_days"] == 27
        assert feb23["v_miss_tile_days"] == 1
        assert feb23["elig"] is False
        # Complete months (e.g. 2023-03) remain eligible
        mar23 = next(m for m in city["monthly_2022_2025"] if m["ym"] == "2023-03")
        assert mar23["v_days"] == 31
        assert mar23["v_miss_tile_days"] == 0
        assert mar23["elig"] is True

    def test_v2_january_single_observation_never_halved(self, tmp_path: Path) -> None:
        """Exact reviewer repro: valid Jan 1 record supplied once in v2 must NOT be halved."""
        la = {"US-LOSANGELES": {"name": "Los Angeles, CA, USA", "country": "USA", "bbox": (-118.68, 33.70, -117.85, 34.35)}}
        req = city_sinu_tile_counts(la["US-LOSANGELES"]["bbox"])
        assert list(req.keys()) == ["h08v05"]

        ckpt_dir = tmp_path / "ckpts"
        ckpt_dir.mkdir()
        dmap: dict = {}
        # Populate 2023-01 with distinct rate on Jan 1 (even D=4, O=1000, O_common=0 -> old heuristic would halve!)
        _populate_month(dmap, 2023, 1, da=1, oa=1000, dv=1, ov=1000, oc=0)
        dmap["2023-01-01"]["D_aqua"] = 4
        dmap["2023-01-01"]["O_aqua"] = 1000
        dmap["2023-01-02"]["D_aqua"] = 4
        dmap["2023-01-02"]["O_aqua"] = 1000
        dmap["2023-01-03"]["D_aqua"] = 4
        dmap["2023-01-03"]["O_aqua"] = 1000

        (ckpt_dir / "h08v05.json").write_text(
            json.dumps(_v2_ckpt("h08v05", {"US-LOSANGELES": dmap})), encoding="utf-8"
        )

        out_b = tmp_path / "bundle"
        out_p = tmp_path / "public"
        build_global_cities_artifact(
            ckpt_dir, bundle_out=out_b, public_out=out_p, registry_override=la
        )
        doc = json.loads((out_p / "global_cities_summary.json").read_text(encoding="utf-8"))
        jan23 = next(m for m in doc["cities"][0]["monthly_2022_2025"] if m["ym"] == "2023-01")
        # Exact expected sum: 3 * 4 + 28 * 1 = 40 fire cell-days over 31 * 1000 = 31000 usable -> R = 40/31
        expected_r = round(1000.0 * 40 / 31000, 5)
        assert jan23["elig"] is True
        assert jan23["a_days"] == 31
        assert jan23["r_aqua"] == pytest.approx(expected_r, abs=1e-5)

    def test_legacy_v1_fails_closed_by_default_and_withholds_jan_when_opted_in(self, tmp_path: Path) -> None:
        la = {"US-LOSANGELES": {"name": "Los Angeles, CA, USA", "country": "USA", "bbox": (-118.68, 33.70, -117.85, 34.35)}}
        ckpt_dir = tmp_path / "ckpts"
        ckpt_dir.mkdir()
        dmap: dict = {}
        _populate_month(dmap, 2023, 1, da=2, oa=5000, dv=1, ov=1000, oc=900)
        # Double Jan 1-3 as legacy v1 did (exceeding tile N_fp=6442)
        for day in ("01", "02", "03"):
            dmap[f"2023-01-{day}"]["O_aqua"] = 10000
            dmap[f"2023-01-{day}"]["D_aqua"] = 4
        _populate_month(dmap, 2023, 2, da=1, oa=1000, dv=1, ov=1000, oc=900)
        # Legacy unversioned v1 flat dict
        (ckpt_dir / "h08v05.json").write_text(json.dumps({"US-LOSANGELES": dmap}), encoding="utf-8")

        with pytest.raises(ValueError, match="legacy schema v1"):
            build_global_cities_artifact(
                ckpt_dir, bundle_out=tmp_path / "b1", public_out=tmp_path / "p1", registry_override=la
            )

        build_global_cities_artifact(
            ckpt_dir,
            bundle_out=tmp_path / "b2",
            public_out=tmp_path / "p2",
            registry_override=la,
            legacy_v1_withhold_jan_overlap=True,
        )
        doc = json.loads((tmp_path / "p2" / "global_cities_summary.json").read_text(encoding="utf-8"))
        city = doc["cities"][0]
        assert city["checkpoint_schema_version"] == 1
        assert city["january_rebuild_required"] is True
        jan23 = next(m for m in city["monthly_2022_2025"] if m["ym"] == "2023-01")
        feb23 = next(m for m in city["monthly_2022_2025"] if m["ym"] == "2023-02")
        # Jan 1-3 withheld (28/31 days, ineligible) — never halved; Feb intact
        assert jan23["a_days"] == 28
        assert jan23["elig"] is False
        assert feb23["a_days"] == 28
        assert feb23["elig"] is True

    def test_sealed_2020_2021_excluded_from_outputs_and_fit(self, tmp_path: Path) -> None:
        la = {"US-LOSANGELES": {"name": "Los Angeles, CA, USA", "country": "USA", "bbox": (-118.68, 33.70, -117.85, 34.35)}}
        ckpt_dir = tmp_path / "ckpts"
        ckpt_dir.mkdir()
        dmap: dict = {}
        for yr in (2016, 2017, 2018, 2020, 2021, 2022):
            for mo in range(1, 13):
                _populate_month(dmap, yr, mo, da=2 if yr not in (2020, 2021) else 999, oa=1000, dv=1, ov=1000, oc=900)
        (ckpt_dir / "h08v05.json").write_text(
            json.dumps(_v2_ckpt("h08v05", {"US-LOSANGELES": dmap})), encoding="utf-8"
        )
        build_global_cities_artifact(
            ckpt_dir, bundle_out=tmp_path / "b", public_out=tmp_path / "p", registry_override=la
        )
        doc = json.loads((tmp_path / "p" / "global_cities_summary.json").read_text(encoding="utf-8"))
        city = doc["cities"][0]
        assert city["calibration"]["stage_a_variants"]["full_training"] == pytest.approx(2.0, abs=1e-6)
        assert all(not m["ym"].startswith(("2020-", "2021-")) for m in city["monthly_2022_2025"])

    def test_colab_notebook_json_and_python_syntax_valid(self) -> None:
        nb = json.loads(DEFAULT_NOTEBOOK.read_text(encoding="utf-8"))
        code_cells = [c for c in nb["cells"] if c["cell_type"] == "code"]
        assert len(code_cells) >= 8
        for idx, cell in enumerate(code_cells):
            src = "".join(cell["source"])
            cleaned = "\n".join("" if ln.lstrip().startswith("!") else ln for ln in src.splitlines())
            ast.parse(cleaned, filename=f"colab_cell_{idx}")


def _load_colab_upgrade_namespace(base_out_dir: Path) -> dict:
    """Load the actual upgrade_v1_checkpoints_january_to_v2 helper and its pure
    dependencies directly from the Colab notebook without triggering Earthdata/batch calls."""
    import math
    from collections import defaultdict
    from datetime import date, datetime, timezone
    import numpy as np

    nb = json.loads(DEFAULT_NOTEBOOK.read_text(encoding="utf-8"))
    ns: dict = {
        "json": json,
        "math": math,
        "np": np,
        "Path": Path,
        "defaultdict": defaultdict,
        "date": date,
        "datetime": datetime,
        "timezone": timezone,
        "BASE_OUT_DIR": base_out_dir,
    }
    # Load extract_firemask_counts from Section 3
    for cell in nb["cells"]:
        if cell["cell_type"] != "code":
            continue
        src = "".join(cell["source"])
        if "def extract_firemask_counts" in src:
            fn_src = src[src.index("def extract_firemask_counts"):src.index("def validate_and_quarantine_daily_table")]
            exec(fn_src, ns)
        if "def upgrade_v1_checkpoints_january_to_v2" in src:
            # Execute everything up to `# Optional: run once` so helper functions are defined
            # without executing the live batch runner
            body = src[:src.index("# Optional: run once to promote legacy v1 tile checkpoints")]
            exec(body, ns)
            break
    assert "upgrade_v1_checkpoints_january_to_v2" in ns
    return ns


class _FakeGranule:
    def __init__(self, link: str) -> None:
        self._link = link

    def data_links(self) -> list[str]:
        return [self._link]


class TestColabCheckpointUpgradeFailClosed:
    """Regression tests for upgrade_v1_checkpoints_january_to_v2 in the Colab notebook."""

    def test_empty_nasa_search_preserves_legacy_v1(self, tmp_path: Path) -> None:
        la = {"US-LOSANGELES": {"name": "Los Angeles, CA, USA", "country": "USA", "bbox": (-118.68, 33.70, -117.85, 34.35)}}
        ckpt_root = tmp_path / "_tile_checkpoints"
        ckpt_root.mkdir(parents=True)
        dmap: dict = {}
        _populate_month(dmap, 2023, 1, da=2, oa=5000, dv=1, ov=1000, oc=900)
        dmap["2023-01-01"]["D_aqua"] = 99  # stale legacy value
        legacy_payload = {"US-LOSANGELES": dmap}
        ckpt_file = ckpt_root / "h08v05.json"
        ckpt_file.write_text(json.dumps(legacy_payload), encoding="utf-8")

        ns = _load_colab_upgrade_namespace(tmp_path)
        ns["search_data_with_retry"] = lambda **kwargs: []
        ns["download_granules_resilient"] = lambda grans, out_dir: []

        upgraded = ns["upgrade_v1_checkpoints_january_to_v2"](la, years=[2023])
        assert upgraded == []

        after = json.loads(ckpt_file.read_text(encoding="utf-8"))
        assert "checkpoint_schema_version" not in after
        assert after["US-LOSANGELES"]["2023-01-01"]["D_aqua"] == 99

        # Builder must still fail closed on the untouched legacy v1 checkpoint
        with pytest.raises(ValueError, match="legacy schema v1"):
            build_global_cities_artifact(
                ckpt_root, bundle_out=tmp_path / "b", public_out=tmp_path / "p", registry_override=la
            )

    def test_partial_nasa_search_preserves_legacy_v1(self, tmp_path: Path) -> None:
        """2022 resolves cleanly, 2023 returns empty -> must NOT promote tile to v2."""
        import numpy as np

        la = {"US-LOSANGELES": {"name": "Los Angeles, CA, USA", "country": "USA", "bbox": (-118.68, 33.70, -117.85, 34.35)}}
        ckpt_root = tmp_path / "_tile_checkpoints"
        ckpt_root.mkdir(parents=True)
        dmap: dict = {}
        _populate_month(dmap, 2022, 1, da=2, oa=5000, dv=1, ov=1000, oc=900)
        _populate_month(dmap, 2023, 1, da=2, oa=5000, dv=1, ov=1000, oc=900)
        dmap["2022-01-01"]["D_aqua"] = 77
        dmap["2023-01-01"]["D_aqua"] = 88
        ckpt_file = ckpt_root / "h08v05.json"
        ckpt_file.write_text(json.dumps({"US-LOSANGELES": dmap}), encoding="utf-8")

        ns = _load_colab_upgrade_namespace(tmp_path)

        def fake_search(**kwargs):
            yr = int(kwargs["temporal"][0][:4])
            if yr == 2022:
                return [_FakeGranule("https://example.org/MYD14A1.A2022001.h08v05.061.hdf")]
            return []  # 2023 unresolved!

        def fake_download(grans, out_dir):
            out_dir.mkdir(parents=True, exist_ok=True)
            f = out_dir / Path(grans[0].data_links()[0]).name
            f.write_bytes(b"fake")
            return [f]

        def fake_read_hdf4(p: Path):
            fm = np.full((3, 1200, 1200), 5, dtype=np.uint8)
            qa = np.full((3, 1200, 1200), 2, dtype=np.uint8)
            return fm, qa

        ns["search_data_with_retry"] = fake_search
        ns["download_granules_resilient"] = fake_download
        ns["read_myd14a1_hdf4"] = fake_read_hdf4

        upgraded = ns["upgrade_v1_checkpoints_january_to_v2"](la, years=[2022, 2023])
        assert upgraded == []

        after = json.loads(ckpt_file.read_text(encoding="utf-8"))
        assert "checkpoint_schema_version" not in after
        assert after["US-LOSANGELES"]["2022-01-01"]["D_aqua"] == 77
        assert after["US-LOSANGELES"]["2023-01-01"]["D_aqua"] == 88

    def test_partial_slice_count_in_granule_preserves_legacy_v1(self, tmp_path: Path) -> None:
        """Granule returns only 2 slices (Jan 1-2) instead of all 3 (Jan 1-3) -> stay legacy v1."""
        import numpy as np

        la = {"US-LOSANGELES": {"name": "Los Angeles, CA, USA", "country": "USA", "bbox": (-118.68, 33.70, -117.85, 34.35)}}
        ckpt_root = tmp_path / "_tile_checkpoints"
        ckpt_root.mkdir(parents=True)
        dmap: dict = {}
        _populate_month(dmap, 2023, 1, da=2, oa=5000, dv=1, ov=1000, oc=900)
        ckpt_file = ckpt_root / "h08v05.json"
        ckpt_file.write_text(json.dumps({"US-LOSANGELES": dmap}), encoding="utf-8")

        ns = _load_colab_upgrade_namespace(tmp_path)
        ns["search_data_with_retry"] = lambda **kw: [_FakeGranule("https://example.org/MYD14A1.A2023001.h08v05.061.hdf")]
        ns["download_granules_resilient"] = lambda grans, out_dir: [out_dir / "MYD14A1.A2023001.h08v05.061.hdf"]
        ns["read_myd14a1_hdf4"] = lambda p: (
            np.full((2, 1200, 1200), 5, dtype=np.uint8),
            np.full((2, 1200, 1200), 2, dtype=np.uint8),
        )

        upgraded = ns["upgrade_v1_checkpoints_january_to_v2"](la, years=[2023])
        assert upgraded == []
        after = json.loads(ckpt_file.read_text(encoding="utf-8"))
        assert "checkpoint_schema_version" not in after

    def test_complete_resolution_promotes_to_v2_and_builds_cleanly(self, tmp_path: Path) -> None:
        import numpy as np

        la = {"US-LOSANGELES": {"name": "Los Angeles, CA, USA", "country": "USA", "bbox": (-118.68, 33.70, -117.85, 34.35)}}
        ckpt_root = tmp_path / "_tile_checkpoints"
        ckpt_root.mkdir(parents=True)
        dmap: dict = {}
        _populate_month(dmap, 2023, 1, da=1, oa=1000, dv=1, ov=1000, oc=900)
        dmap["2023-01-01"]["D_aqua"] = 999  # stale legacy value to be overwritten
        dmap["2023-01-15"]["D_aqua"] = 3    # untouched mid-month value
        ckpt_file = ckpt_root / "h08v05.json"
        ckpt_file.write_text(json.dumps({"US-LOSANGELES": dmap}), encoding="utf-8")

        ns = _load_colab_upgrade_namespace(tmp_path)
        ns["search_data_with_retry"] = lambda **kw: [_FakeGranule("https://example.org/MYD14A1.A2023001.h08v05.061.hdf")]
        ns["download_granules_resilient"] = lambda grans, out_dir: [out_dir / "MYD14A1.A2023001.h08v05.061.hdf"]
        ns["read_myd14a1_hdf4"] = lambda p: (
            np.full((3, 1200, 1200), 5, dtype=np.uint8),
            np.full((3, 1200, 1200), 2, dtype=np.uint8),
        )

        upgraded = ns["upgrade_v1_checkpoints_january_to_v2"](la, years=[2023])
        assert upgraded == ["h08v05"]

        after = json.loads(ckpt_file.read_text(encoding="utf-8"))
        assert after["checkpoint_schema_version"] == 2
        assert after["aqua_dates_deduplicated"] is True
        assert after["cities"]["US-LOSANGELES"]["2023-01-01"]["D_aqua"] == 0
        assert after["cities"]["US-LOSANGELES"]["2023-01-01"]["O_aqua"] == city_sinu_tile_counts(la["US-LOSANGELES"]["bbox"])["h08v05"]
        assert after["cities"]["US-LOSANGELES"]["2023-01-15"]["D_aqua"] == 3

        # Now builds cleanly WITHOUT legacy_v1_withhold_jan_overlap!
        build_global_cities_artifact(
            ckpt_root, bundle_out=tmp_path / "b", public_out=tmp_path / "p", registry_override=la
        )
        doc = json.loads((tmp_path / "p" / "global_cities_summary.json").read_text(encoding="utf-8"))
        assert doc["cities"][0]["checkpoint_schema_version"] == 2
        jan23 = next(m for m in doc["cities"][0]["monthly_2022_2025"] if m["ym"] == "2023-01")
        assert jan23["elig"] is True
        assert jan23["a_days"] == 31

    def test_untargeted_stored_city_preserves_legacy_v1(self, tmp_path: Path) -> None:
        """If a legacy tile holds another city missing from `targets`, refuse v2 promotion."""
        la = {"US-LOSANGELES": {"name": "Los Angeles, CA, USA", "country": "USA", "bbox": (-118.68, 33.70, -117.85, 34.35)}}
        ckpt_root = tmp_path / "_tile_checkpoints"
        ckpt_root.mkdir(parents=True)
        dmap: dict = {}
        _populate_month(dmap, 2023, 1, da=1, oa=1000, dv=1, ov=1000, oc=900)
        ckpt_file = ckpt_root / "h08v05.json"
        ckpt_file.write_text(json.dumps({"US-LOSANGELES": dmap, "US-SANDIEGO": dmap}), encoding="utf-8")

        ns = _load_colab_upgrade_namespace(tmp_path)
        upgraded = ns["upgrade_v1_checkpoints_january_to_v2"](la, years=[2023])
        assert upgraded == []
        after = json.loads(ckpt_file.read_text(encoding="utf-8"))
        assert "checkpoint_schema_version" not in after

    def test_two_year_tile_repairing_only_one_year_preserves_legacy_v1(self, tmp_path: Path) -> None:
        """Exact reviewer repro: tile holds Jan 2022 + Jan 2023; repairing ONLY 2023 must NOT
        promote the tile to v2 (stale 2022 would otherwise become eligible). Repairing BOTH
        2022 and 2023 promotes cleanly to v2."""
        import numpy as np

        la = {"US-LOSANGELES": {"name": "Los Angeles, CA, USA", "country": "USA", "bbox": (-118.68, 33.70, -117.85, 34.35)}}
        ckpt_root = tmp_path / "_tile_checkpoints"
        ckpt_root.mkdir(parents=True)
        dmap: dict = {}
        _populate_month(dmap, 2022, 1, da=1, oa=1000, dv=1, ov=1000, oc=900)
        _populate_month(dmap, 2023, 1, da=1, oa=1000, dv=1, ov=1000, oc=900)
        dmap["2022-01-01"]["D_aqua"] = 888  # stale legacy 2022 count
        dmap["2023-01-01"]["D_aqua"] = 999  # stale legacy 2023 count
        ckpt_file = ckpt_root / "h08v05.json"
        ckpt_file.write_text(json.dumps({"US-LOSANGELES": dmap}), encoding="utf-8")

        ns = _load_colab_upgrade_namespace(tmp_path)
        ns["search_data_with_retry"] = lambda **kw: [
            _FakeGranule(f"https://example.org/MYD14A1.A{kw['temporal'][0][:4]}001.h08v05.061.hdf")
        ]
        ns["download_granules_resilient"] = lambda grans, out_dir: [
            out_dir / Path(grans[0].data_links()[0]).name
        ]
        ns["read_myd14a1_hdf4"] = lambda p: (
            np.full((3, 1200, 1200), 5, dtype=np.uint8),
            np.full((3, 1200, 1200), 2, dtype=np.uint8),
        )

        # 1. Repairing ONLY 2023 must fail closed and leave legacy v1 untouched on disk
        upgraded_one = ns["upgrade_v1_checkpoints_january_to_v2"](la, years=[2023])
        assert upgraded_one == []
        after_one = json.loads(ckpt_file.read_text(encoding="utf-8"))
        assert "checkpoint_schema_version" not in after_one
        assert after_one["US-LOSANGELES"]["2022-01-01"]["D_aqua"] == 888
        with pytest.raises(ValueError, match="legacy schema v1"):
            build_global_cities_artifact(
                ckpt_root, bundle_out=tmp_path / "b1", public_out=tmp_path / "p1", registry_override=la
            )

        # 2. Repairing BOTH stored January years (2022 and 2023) promotes cleanly to v2
        upgraded_both = ns["upgrade_v1_checkpoints_january_to_v2"](la, years=[2022, 2023])
        assert upgraded_both == ["h08v05"]
        after_both = json.loads(ckpt_file.read_text(encoding="utf-8"))
        assert after_both["checkpoint_schema_version"] == 2
        assert after_both["cities"]["US-LOSANGELES"]["2022-01-01"]["D_aqua"] == 0
        assert after_both["cities"]["US-LOSANGELES"]["2023-01-01"]["D_aqua"] == 0
