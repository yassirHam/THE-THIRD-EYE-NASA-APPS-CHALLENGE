# Changelog

Dates are UTC. Commit IDs refer to this repository.

## Frozen before the sealed test (pre-registration trail)

Everything that decides a verdict was committed before the one-shot sealed 2020–2021 run:

| What | File | Last changed |
|---|---|---|
| Benchmark metrics, practical margin ±0.01, baselines A–D | `eval/`, `benchmark/bootstrap_config.json` | `a5a7621` (2026-11-14), `6b754f4` (2026-12-02) |
| Single-factor calibration a_H per region | `benchmark/factor_registry.json` | `6b754f4` (2026-12-02 22:35) |
| Residual AI weights and out-of-fold error scale | `benchmark/residual_model.json` | `191e79c` (2026-12-03 10:46) |
| Evaluation runner | `eval/run_eval.py` | `411b195` (2026-12-03 08:07) |
| **Sealed 2020–2021 run recorded** | `eval/sealed_2020_2021/sealed_manifest.json` | **`6e08205` (2026-12-04 11:28)** |

Check it yourself: `git log -1 --format=%ad -- benchmark/residual_model.json` and compare with `git log -1 --format=%ad 6e08205`.

The Northern Australia transfer protocol (`benchmark/regional_transfer_protocol.json`, minimum 24 eligible months) was
written on 2026-12-06 as a separate pilot. It is fixed before that pilot's scores, not before the sealed CA/BC test.

## Benchmark versions

- **v1 — 2026-12-02** · `frontend/public/artifacts/ieee_benchmark/sensor_switch_benchmark.json`, sha256 `9393004e…a27`.
  120 cases (60 California + 60 British Columbia). Its field `split_governance.sealed_holdout_status` still reads
  `pending_external_sealed_dir` because the file was generated before the sealed run. The file is kept byte-identical
  (it is addressed by its hash); the sealed results are in `eval/sealed_2020_2021/` and
  `frontend/public/artifacts/ieee_benchmark/risk_coverage_results.json` (`frozen_sealed_2020_2021_citation`).
- **Sealed 2020–2021 run — 2026-12-04** · 46 eligible months. Residual AI: 25 of 31 correct directions, 0 reversals,
  0 unsupported claims, MAE 0.01910. a_H with the same gate: 26 of 31, 0 and 0, MAE 0.02128. The AI's gain is the
  −10.3% rate error, not more correct decisions.

## Site

- 2026-12-07 · Methods page, honest scorecard, single source of truth for numbers (`frontend/src/content/facts.ts`),
  Blind Pilot consent, randomisation and automatic collection, clearer Fire Cases and Research Lab.
