# Model & Data Provenance

This document records **verified facts**, **supporting evidence**, and **remaining uncertainties** for the local artifacts in `nhl-shot-quality-lab`. It does not modify any model, archive, or training module.

## Deployed vs. Baseline Saved Artifacts

Two distinct serialized scikit-learn pipelines exist locally in `artifacts/`:

| File | Size | Modified (local time) | Type / Features | Role | Covered by `artifacts/metrics.json`? |
|---|---:|---|---|---|---|
| `artifacts/xg_model.joblib` | `4,058 B` | `2026-12-23 14:41:57` | Bare `Pipeline` (`LogisticRegression`), **13** transformed features (adds `distanceSquared = shotDistance ** 2`) | **Served by `backend/main.py` (`POST /predict`)** and benchmarked in Task 7 | **No** |
| `artifacts/shot_model.joblib` | `3,961 B` | `2026-12-08 21:32:11` | `dict{"model", "selected_model": "contextual"}`, **12** transformed features (`shotDistance`, `shotAngle`, `shotRebound`, `shotRush`, 8 one-hot `shotType` categories) | Baseline output of `src/nhl_shot_quality/train.py` | **Yes** |

## Evidence vs. Inference (`artifacts/xg_model.joblib`)

**Directly observed facts:**
- `analysis/compare_features.py` loads only `2023` (training) and `2024` (validation), fits a `contextual + distanceSquared` pipeline, writes `artifacts/calibration_plot.png`, and dumps `artifacts/xg_model.joblib`. It never loads `2025`.
- `analysis/compare_features.py` was modified at `2026-12-23 14:41:36`, and `artifacts/xg_model.joblib` was written 21 seconds later (`2026-12-23 14:41:57`).
- Read-only inspection of `artifacts/xg_model.joblib` confirms:
  - `classes_ = [0, 1]` (positive class index `1`).
  - `OneHotEncoder` categories: `['BACK', 'DEFL', 'SLAP', 'SNAP', 'TIP', 'UNKNOWN', 'WRAP', 'WRIST']` (`handle_unknown='ignore'`).
  - `SimpleImputer(median)` and `StandardScaler` means/scales for the 4 shared numeric features (`shotDistance`, `shotAngle`, `shotRebound`, `shotRush`) match `artifacts/shot_model.joblib` to full float precision (consistent with the same 2023–24 `load_season(2023)` sample of `121,629` rows).

**What this supports vs. what remains unverified:**
- **Supported inference:** The code, timestamps, and identical preprocessing statistics strongly support that `artifacts/xg_model.joblib` is consistent with 2023–24 fitting and 2024–25 feature selection, with 2025–26 as the intended held-out evaluation season.
- **Unverified / uncertainty:** No embedded training manifest, command log, or cryptographic attestation exists inside `artifacts/xg_model.joblib` establishing exact invocation history. Likewise, MoneyPuck's precomputed `xGoal` model uses unknown training seasons, richer features, and unknown deployment overlap — it is **not** a clean controlled holdout or ablation.

## Verified Local Snapshot Hashes (SHA256)

| Path | Local CSV Rows | SHA256 |
|---|---:|---|
| `data/raw/shots_2023.zip` | `122,472` | `f28710f668baaa65756edd49e832ef96c835c2335ee6b955c18649403d6e6367` |
| `data/raw/shots_2024.zip` | `119,870` | `0b0a1de7eec3ac62130ebb6da85020ef11a70be6307fafcb6b7b8963d3eb32be` |
| `data/raw/shots_2025.zip` | `119,271` | `7863a4fc86ae226809d3272f40d1793946050759b862aa957b8459f6157b0f19` |

Total local raw unblocked shot attempts across the three snapshots: **`361,613`** (`data/historical/shots.sqlite` local snapshot SHA256: `19217538de68ea14515c6cc0630c55d8a8105e77d2e96f26f9a4d4c7251dbcd4`).

> **Upstream snapshot drift (observed `2026-12-23`):** MoneyPuck's official data page currently lists **`119,871`** rows for `2024–25`, whereas our local `data/raw/shots_2024.zip` snapshot contains **`119,870`** rows. Upstream archives can be updated over time, so fresh downloads may not match the pinned SHA256 hashes above and may yield slightly different row counts or evaluation metrics.

| Path | SHA256 |
|---|---|
| `artifacts/xg_model.joblib` | `e14fc9e17a7ef54551f6ca14317173217255f85a22d497d3c6359dc3e61aa4bf` |
| `artifacts/shot_model.joblib` | `3bf1721c122f53f58129a332044c90d91fb83919536671c3d23c8cfc757acf82` |
| `artifacts/metrics.json` | `adceb723998033481a5e657dc41ab32b46390cf103f3bf992fd5463b930a1985` |
| `artifacts/model_evaluation_2025.json` | `e02ba2b17f4c8816efaa2ab096d0dca0dea951c1f493d6e53b671cf2bdccfb62` |
| `artifacts/eval_2025_predictions.csv` | `6195641799951a0b77af78d58adf2c7b8761659bfe012887816fa844b879d1a9` |
| `analysis/compare_features.py` | `6b0efb63406b438acff3fe0f691a1bc980ad5b4d4d7faac8eeeb8d46b60552e3` |
| `src/nhl_shot_quality/data.py` | `e9c76b5aac20de8a3f84c0a7eccc3f3ba5264ea162446517be43d97208f6617b` |
| `src/nhl_shot_quality/geometry.py` | `8958a1f9cdf4dd1bbed5fe926463997510567491cb18d478069d31eadf51c674` |
| `src/nhl_shot_quality/modeling.py` | `f24087974c216bdedb29b315681e18ae55f886e63b9a83c25c3fa43be75e107b` |
| `src/nhl_shot_quality/train.py` | `b2936f6ed57ad86b5e87f2cba79fcfe65150e49343cb340b90b8d11471ac31cb` |
| `src/nhl_shot_quality/predict.py` | `fddff9f34f28dc36fd6afb8b193f2de8f8aed6d911e154a155d55629b14b6570` |
| `src/nhl_shot_quality/evaluate_benchmark.py` | `7fd073d74812f62020ca886be1fddb73ef96f5840f8328536a26eec91bf13a94` |

**Task 7 evaluated 2025–26 intersection sample key SHA256** (sorted `season:game_id:event_id\n` across `n = 118,238` eligible unblocked non-empty-net shots, `1,394` games, `8,055` goals):
`da027803fcb3fbc0e3c6f3b2dd6284167f61108f131c3c7ab748fb5f48fef611`

## Data Source & Redistribution Policy

Data source: [MoneyPuck.com](https://moneypuck.com/data.htm). MoneyPuck states listed downloads are free to use for **non-commercial purposes and by journalists for ad-hoc use**, provided you clearly credit **MoneyPuck.com** wherever the data is displayed or used as an input; for other uses contact `moneypuck.com@gmail.com`. Non-approved scraping is blocked and requires prior approval. Because redistribution permission for complete archives, row-level derivatives, and serialized models trained on MoneyPuck data is unclear, this repository excludes:
- `data/raw/*.zip` (source archives)
- `data/historical/shots.sqlite` (row-level derived database)
- `artifacts/eval_2025_predictions.csv` (row-level derived predictions)
- `artifacts/*.joblib` (serialized trained models)

until the owner clarifies applicable terms.

## Reproducing the Offline Evaluation (Read-Only)

With the approved archives and original `artifacts/xg_model.joblib` in place:

```bash
.venv/bin/python -m nhl_shot_quality.evaluate_benchmark --predictions-csv artifacts/eval_2025_predictions.csv
```

External developers who do not have the original `.joblib` file cannot guarantee a byte-identical SHA256 hash by retraining; see [README.md](../README.md) for separate authorized reproduction notes.
