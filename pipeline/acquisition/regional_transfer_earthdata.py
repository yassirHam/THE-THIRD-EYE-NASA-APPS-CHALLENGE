"""Export the registered Top End daily counts from NASA LP DAAC granules."""

from __future__ import annotations

import argparse
import calendar
import csv
import hashlib
import json
import re
import tempfile
from datetime import date, timedelta
from pathlib import Path

import numpy as np


PRODUCTS = {
    "aqua": ("MYD14A1", "061", "C2565794059-LPCLOUD", ".hdf"),
    "viirs": ("VNP14A1", "002", "C2545314541-LPCLOUD", ".h5"),
}
REGISTERED_YEARS = (2016, 2017, 2018, 2022, 2023, 2024, 2025)
REGISTERED_BOUNDS = (132.0, -14.0, 134.0, -12.5)
FIELDS = ("files", "processed", "d", "o")
RESUME_VERSION = "top-end-lp-daac-v1"
TILE_N = 1200
SINU_R = 6371007.181
SINU_T = 1111950.5196666666
SINU_X0 = -20015109.354
SINU_Y0 = 10007554.677


def tile_masks(bounds: tuple[float, ...]) -> dict[str, np.ndarray]:
    if bounds != REGISTERED_BOUNDS:
        raise ValueError("The direct extractor is registered for the Top End study rectangle.")
    west, south, east, north = bounds
    pixel_offsets = (np.arange(TILE_N) + 0.5) * (SINU_T / TILE_N)
    lat = np.degrees((SINU_Y0 - 10 * SINU_T - pixel_offsets) / SINU_R)
    masks = {}
    for h in (30, 31):
        x = SINU_X0 + h * SINU_T + pixel_offsets
        lon = np.degrees(x[None, :] / (SINU_R * np.cos(np.radians(lat))[:, None]))
        masks[f"h{h:02d}v10"] = (
            (lon >= west) & (lon <= east) & ((lat >= south) & (lat <= north))[:, None]
        )
    return masks


def granule_name(granule, sensor: str) -> str:
    product, version, _, suffix = PRODUCTS[sensor]
    name = granule["umm"]["GranuleUR"]
    if not name.endswith(suffix):
        name += suffix
    if not re.fullmatch(rf"{product}\.A\d{{7}}\.h\d{{2}}v\d{{2}}\.{version}\.\d+{re.escape(suffix)}", name):
        raise ValueError(f"Unexpected granule name for {sensor}: {name}")
    return name


def tile_and_day(name: str) -> tuple[str, date]:
    _, stamp, tile, *_ = name.split(".")
    year, doy = int(stamp[1:5]), int(stamp[5:])
    if not 1 <= doy <= (366 if calendar.isleap(year) else 365):
        raise ValueError(f"Invalid day of year in {name}")
    return tile, date(year, 1, 1) + timedelta(days=doy - 1)


def _arrays(path: Path, sensor: str) -> tuple[np.ndarray, np.ndarray]:
    if sensor == "aqua":
        from pyhdf.SD import SD, SDC

        handle = SD(str(path), SDC.READ)
        try:
            return handle.select("FireMask").get(), handle.select("QA").get()
        finally:
            handle.end()

    import h5py

    with h5py.File(path, "r") as handle:
        bands = {"FireMask": [], "QA": []}

        def find(name, item):
            key = name.rsplit("/", 1)[-1]
            if key in bands and isinstance(item, h5py.Dataset):
                bands[key].append(item)

        handle.visititems(find)
        if any(len(items) != 1 for items in bands.values()):
            raise ValueError(f"Expected one FireMask and QA dataset in {path.name}.")
        return bands["FireMask"][0][...], bands["QA"][0][...]


def read_granule(path: Path, sensor: str, mask: np.ndarray, year: int) -> dict[str, list[int]]:
    firemask, qa = _arrays(path, sensor)
    if firemask.ndim == 2:
        firemask, qa = firemask[None, ...], qa[None, ...]
    if (firemask.shape != qa.shape or firemask.ndim != 3 or firemask.shape[1:] != mask.shape
            or not 1 <= firemask.shape[0] <= (8 if sensor == "aqua" else 1)):
        raise ValueError(f"Unexpected FireMask/QA dimensions in {path.name}: {firemask.shape}, {qa.shape}")
    _, first_day = tile_and_day(path.name)
    days = {}
    for index, (fire_band, qa_band) in enumerate(zip(firemask, qa, strict=True)):
        day = first_day + timedelta(days=index)
        if day.year != year:
            continue
        classes = fire_band[mask]
        if np.any((classes < 0) | (classes > 9)):
            raise ValueError(f"Undocumented FireMask class in {path.name} on {day}.")
        land = (qa_band[mask] & 3) == 2
        detections = (classes >= 7) & land
        usable = ((classes == 5) & land) | detections
        days[day.isoformat()] = [
            int(np.count_nonzero(classes >= 3)), int(detections.sum()), int(usable.sum()),
        ]
    return days


def save_json(path: Path, data: dict) -> None:
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data), encoding="utf-8")
    temporary.replace(path)


def sensor_year(earthaccess, sensor: str, year: int, bounds: tuple, masks: dict,
                output: Path, protocol_sha: str) -> dict:
    checkpoint = output / f"{RESUME_VERSION}-{protocol_sha[:12]}-{sensor}-{year}.json"
    if checkpoint.exists():
        state = json.loads(checkpoint.read_text(encoding="utf-8"))
    else:
        state = {"dates": {tile: {} for tile in masks}, "granules": []}
    _, _, concept_id, _ = PRODUCTS[sensor]
    granules = earthaccess.search_data(
        concept_id=concept_id, bounding_box=bounds, count=-1,
        temporal=(f"{year}-01-01T00:00:00Z", f"{year}-12-31T23:59:59Z"),
    )
    if not granules:
        raise RuntimeError(f"CMR returned no {sensor} granules for {year}. Retry before treating it as missing.")
    selected = {}
    for granule in granules:
        name = granule_name(granule, sensor)
        tile, day = tile_and_day(name)
        if tile in masks and day.year == year:
            key = (day, tile)
            if key not in selected or name > selected[key][0]:
                selected[key] = (name, granule)
    if not selected:
        raise RuntimeError(f"No expected tiles were returned by CMR for {sensor} {year}.")
    names = [pair[0] for _, pair in sorted(selected.items())]
    completed = state["granules"]
    if names[:len(completed)] != completed:
        raise RuntimeError(f"CMR granule selection changed for {sensor} {year}. Review checkpoint {checkpoint.name}.")
    pending = [pair for _, pair in sorted(selected.items())][len(completed):]
    for start in range(0, len(pending), 24):
        batch = pending[start:start + 24]
        with tempfile.TemporaryDirectory(prefix="tte-lpdaac-") as directory:
            earthaccess.download([granule for _, granule in batch], directory, threads=2)
            for name, _ in batch:
                path = Path(directory) / name
                if not path.is_file():
                    raise RuntimeError(f"Download did not complete for {name}. Rerun to resume.")
                tile, _ = tile_and_day(name)
                for day, counts in read_granule(path, sensor, masks[tile], year).items():
                    # Prefer the earlier anchor if two Aqua containers cover the same UTC day.
                    state["dates"][tile].setdefault(day, counts)
                completed.append(name)
            save_json(checkpoint, state)
    return state["dates"]


def write_year(path: Path, year: int, protocol_sha: str, footprint: int, results: dict) -> None:
    temporary = path.with_suffix(".tmp")
    with temporary.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(["date", "protocol_sha256", "footprint_cells", "acquisition_route"] + [
            f"{sensor}_{field}" for sensor in PRODUCTS for field in FIELDS
        ])
        for offset in range(366 if calendar.isleap(year) else 365):
            day = (date(year, 1, 1) + timedelta(days=offset)).isoformat()
            row = [day, protocol_sha, footprint, "lp_daac_granules"]
            for sensor in PRODUCTS:
                tiles = results[sensor].values()
                if all(day in rows for rows in tiles):
                    row.extend([1, *(sum(values) for values in zip(*(rows[day] for rows in tiles), strict=True))])
                else:
                    row.extend([0, 0, 0, 0])
            writer.writerow(row)
    temporary.replace(path)


def smoke_test(earthaccess, bounds: tuple, masks: dict) -> None:
    for sensor, (_, _, concept_id, _) in PRODUCTS.items():
        granules = earthaccess.search_data(
            concept_id=concept_id, bounding_box=bounds, count=-1,
            temporal=("2017-06-01T00:00:00Z", "2017-06-02T00:00:00Z"),
        )
        for granule in granules:
            name = granule_name(granule, sensor)
            tile, _ = tile_and_day(name)
            if tile in masks:
                break
        else:
            raise RuntimeError(f"CMR did not return a registered {sensor} training granule.")
        with tempfile.TemporaryDirectory(prefix="tte-lpdaac-test-") as directory:
            earthaccess.download([granule], directory, threads=1)
            path = Path(directory) / name
            if not path.is_file():
                raise RuntimeError(f"Download did not complete for {name}. Check your Earthdata access.")
            rows = read_granule(path, sensor, masks[tile], 2017)
            print(f"{sensor}: opened {name}, read {len(rows)} daily slices.")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--protocol", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--years", type=int, nargs="+", default=list(REGISTERED_YEARS))
    parser.add_argument("--footprint-only", action="store_true")
    parser.add_argument("--smoke-test", action="store_true")
    args = parser.parse_args(argv)
    raw = args.protocol.read_bytes().replace(b"\r\n", b"\n")
    protocol = json.loads(raw)
    if (protocol["protocol_version"] != "tte-regional-transfer-v1"
            or protocol["region"]["id"] != "AU-TOP-END-SAVANNA-V1"
            or tuple(protocol["training_years"] + protocol["evaluation_years"]) != REGISTERED_YEARS
            or protocol["products"] != {"aqua": "MODIS/061/MYD14A1", "viirs": "NASA/VIIRS/002/VNP14A1"}
            or not set(args.years) <= set(REGISTERED_YEARS)
            or len(args.years) != len(set(args.years))):
        raise ValueError("Use the registered Top End protocol and years.")
    bounds = tuple(protocol["region"]["bbox_wsen"])
    masks = tile_masks(bounds)
    footprint = sum(int(mask.sum()) for mask in masks.values())
    protocol_sha = hashlib.sha256(raw).hexdigest()
    print(f"Native-grid footprint: {footprint:,} cells across {', '.join(masks)}.")
    if args.footprint_only:
        return

    import earthaccess

    auth = earthaccess.login(strategy="interactive", persist=False)
    if not auth.authenticated:
        raise SystemExit("NASA Earthdata sign-in did not complete.")
    if args.smoke_test:
        smoke_test(earthaccess, bounds, masks)
        return
    args.out.mkdir(parents=True, exist_ok=True)
    for year in args.years:
        results = {sensor: sensor_year(earthaccess, sensor, year, bounds, masks, args.out, protocol_sha)
                   for sensor in PRODUCTS}
        path = args.out / f"top_end_daily_{year}.csv"
        write_year(path, year, protocol_sha, footprint, results)
        print(f"Completed {path}", flush=True)


if __name__ == "__main__":
    main()
