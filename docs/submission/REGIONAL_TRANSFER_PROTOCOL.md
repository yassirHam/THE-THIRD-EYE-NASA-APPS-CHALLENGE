# Top End savanna transfer pilot

This pilot tests a fixed study rectangle in Northern Australia's Top End, where the dry season creates a different seasonal setting from California and British Columbia. The registered bounds are 132°E to 134°E and 14°S to 12.5°S. Results apply to the rectangle and the tested months. [Parks Australia seasonal context](https://kakadu.gov.au/plan/when-come/seasons/).

## Export with NASA Earthdata

Use [the Earthdata Colab notebook](../../notebooks/THE_THIRD_EYE_Regional_Transfer_Earthdata_Colab.ipynb) when Earth Engine access is unavailable. It uses the original NASA LP DAAC granules and applies the same registered footprint and count rules. It needs a free [NASA Earthdata Login](https://urs.earthdata.nasa.gov/) account and downloads several years of original products. Run the two-granule check to confirm sign-in and extraction before starting with 2017.

Upload [the extraction script](../../pipeline/acquisition/regional_transfer_earthdata.py) and [the protocol](../../benchmark/regional_transfer_protocol.json) when prompted. Once 2017 completes, run `2016,2018,2022,2023,2024,2025` in the year field. Keep the Drive checkpoints for resuming and use the seven CSVs for the qualification and evaluation commands below. Keep all seven CSVs from the same acquisition route. The direct granule extraction and the Earth Engine ingest use different provenance and need a parity check before pooling outputs.

## Export with Earth Engine

1. Review and freeze the protocol, extractor, and evaluator in a commit before the evaluation steward opens the 2022–2025 detections. The registration records the baseline commit and content hashes for the reused model and scoring code. Keep the evaluation exports with the steward through the freeze.
2. Open [THE_THIRD_EYE_Regional_Transfer_Colab.ipynb](../../notebooks/THE_THIRD_EYE_Regional_Transfer_Colab.ipynb) in Google Colab. Connect with the ID of a registered Earth Engine project your Google account can access. If Google returns `USER_PROJECT_DENIED`, use a project you control or ask the project's administrator to grant your Google account the Service Usage Consumer role and the required Earth Engine access. Use **Sign in again** if Colab selected the wrong Google account. [Set up Earth Engine access](https://developers.google.com/earth-engine/guides/access).
3. Upload [regional_transfer_protocol.json](../../benchmark/regional_transfer_protocol.json) when prompted. Run the two-day training extract check, then queue the exports. Once all seven tasks show `COMPLETED`, download the CSVs from the Drive folder printed by Colab. Retain the task IDs and exported files for replay.
## Score the exported CSVs

From the repository root, have the steward run the qualification report first and review the coverage and exclusions. After the freeze, run the full report to generate scores, replay cases, and evidence card data for a region that qualifies.

```powershell
$daily = (Get-ChildItem -LiteralPath 'C:\path\to\top_end_exports' -Filter 'top_end_daily_*.csv').FullName
python -m benchmark.run_regional_transfer --qualification-only --out top_end_qualification.json $daily
python -m benchmark.run_regional_transfer --out top_end_report.json $daily
```

## Frozen comparisons

- The extractor uses native grid cell centers and requires matching native Aqua and VIIRS grids. Daily checks enforce detections ≤ usable land observations ≤ processed cells ≤ footprint cells. The report keeps missing files distinct from zero detections. An eligible evaluation month has both products on every UTC date, full processed coverage in both products, positive usable support, and at least two complete Aqua months of the same calendar month in 2016–2018. The pilot requires at least 24 eligible evaluation months spanning at least three of the four evaluation years. [Aqua product](https://developers.google.com/earth-engine/datasets/catalog/MODIS_061_MYD14A1), [VIIRS product](https://developers.google.com/earth-engine/datasets/catalog/NASA_VIIRS_002_VNP14A1).
- Every method uses the same earlier, local Aqua seasonal baseline, pooled as summed detections divided by summed usable observations. Target-month Aqua provides the reference direction and the rate used to score errors. This evaluates consistency with Aqua satellite detections.
- The two transfer baselines use VIIRS directly and use the arithmetic mean of the two frozen donor conversion factors. The shared residual method averages the predictions of the frozen California and British Columbia models. Its guard is the maximum of each donor model's error scale plus its distance from the shared prediction. The shared methods fit no parameters on local VIIRS.
- The local residual method uses the same weekly model family and held-out-year error calibration as the donor models. It fits eligible 2016–2018 ISO weeks using pooled detection rates and requires at least 26 complete weeks per year. It reports unavailable when those data cannot support fitting. The shared results are still reported when the evaluation coverage passes.
- The fixed practical margin is 0.01 detections per 1,000 usable cell-days. The ungated baselines can conclude that a change is within this margin. A residual model withholds within its error guard. Reports break down correct directional claims, correct within-margin conclusions, missed changes, wrong directions, unsupported directions, and withheld judgments. Reported 95% intervals resample whole evaluation years, so uncertainty estimates based on three or four years are exploratory.

## Three-day archive replay

The same registered months support a replay when local calibration succeeds. The frozen uncertainty-spread selector and highest visible neighbor-activity rule each retrieve one three-day block. Uniform random uses the exact expected result over those same choices. Both rules see only visible VIIRS counts, candidate dates, the earlier Aqua baseline, and the local model. Target Aqua is used after selection for scoring.

The report includes all three standard masks and adds the first qualifying local missing-file pattern from 2016–2018 when available. The report identifies that source month and preserves a missing-pattern status when no training outage qualifies. The report groups gained, lost, and newly wrong conclusions by distinct month across masks. Each replay trial also records whether the selector helped, tied, or did worse against the highest-activity choice, using +1 for a correct directional claim, 0 for withholding, and −1 for an unsupported or wrong claim.

## Recorded Top End qualification result (`AU-TOP-END-SAVANNA-V1`)

All seven NASA LP DAAC daily exports (`2016–2018` and `2022–2025`, `lp_daac_granules` route, 42,048 native 1 km cells) passed protocol SHA-256 verification (`9ec4c906dd8014b74626e1af699ba7a072eb54dbdcc8624f6b46ac6ba339f35e`) and daily accounting checks. Under the frozen `tte-regional-transfer-v1` gate, the region returned **`insufficient_overlap`** and test scores remain closed:

- **Eligible evaluation months**: **22 / 48** across all four evaluation years (`2022–2025`), two months below the preregistered minimum of **24**.
- **Complete paired training weeks**: `2016: 50`, `2017: 50`, `2018: 48` (all above the 26-week minimum).
- **Excluded evaluation months (26 total)**: `10` with `viirs_missing_file` (including the 2022 and 2024 Suomi NPP archive gaps), `10` with `aqua_incomplete_footprint` (partial-tile MODIS Aqua days), `8` with `insufficient_aqua_baseline` (February and March each had only 1 complete Aqua training month in 2016–2018), and `1` with `aqua_missing_file` (`2022-04`, Aqua safe-mode outage); three months had two exclusion reasons.
- **Canonical report**: [`benchmark/regional_transfer_top_end.json`](../../benchmark/regional_transfer_top_end.json) (also published to `frontend/public/artifacts/ieee_benchmark/regional_transfer_top_end.json` so the Global Map displays the exact qualification record).
