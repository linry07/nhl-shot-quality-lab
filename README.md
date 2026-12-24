# NHL Shot Quality Lab

An explainable, full-stack NHL **expected goals (xG)** lab built with Python, scikit-learn, FastAPI, SQLite, React, and TypeScript. Explore counterfactual shot probabilities on an interactive offensive-zone rink, analyze 361,613 historical NHL unblocked shot attempts (2023–24 through 2025–26), compare players and teams on shared scales, and audit the deployed baseline model against MoneyPuck's precomputed `xGoal`.

**Live demo (restricted public deployment):** [https://nhl-shot-quality-lab.vercel.app](https://nhl-shot-quality-lab.vercel.app) — serves live `/predict` (Single Shot & Compare Shots) and precomputed 2025–26 aggregate Model Evaluation with [MoneyPuck.com](https://moneypuck.com/data.htm) attribution. Historical Shots (`361,613`-row SQLite explorer) is **Local Only** on the hosted demo (`HTTP 403`) and available in full local WSL development below.

## Application Modes

1. **Single Shot** — Click or keyboard-nudge anywhere inside the offensive zone (in front of the goal line, rounded boards) and toggle shot type, rebound, and rush to request live `P(goal | unblocked attempt, goalie in net)` predictions from `POST /predict` (`artifacts/xg_model.joblib`).
2. **Compare Shots** — Side-by-side counterfactual builder comparing **Shot A** and **Shot B** on the same interactive rink with live ΔxG.
3. **Historical Shots (`Explore | Compare`)** — Browse **361,613** archived MoneyPuck unblocked attempts (`GOAL`, `SHOT`, `MISS`, empty-net included by default) from a local SQLite database:
   - **Explore:** Filter by season, team (`ARI`→`UTA` preserved), searchable **player ID** (disambiguates duplicate names like Sebastian Aho and Elias Pettersson plus aliases), shot type, outcome, regular/playoff, empty net, and zone scope. Individual markers render for `≤ 200` attempts; fixed un-clamped spatial density bins (`2 ft` / `4 ft`) render for larger selections, including neutral-zone and behind-goal coordinates.
   - **Compare:** Side-by-side Team vs. Team, Player vs. Player (by unique ID), or same entity across different seasons with an 8-metric table (signed `A − B` and percentage-point diffs), compact A/B summary cards, and paired maps sharing an identical `viewBox` and common **Volume** / **Avg MoneyPuck xG per Attempt** scale. Outcome-only filtering is intentionally omitted in Compare mode.
   - **xG label distinction:** Historical Shots displays **MoneyPuck precomputed `xGoal`** — *not* predictions from this app's baseline `/predict` model.
4. **Model Evaluation** — Displays precomputed offline 2025–26 benchmark results served read-only from `GET /evaluation/benchmark` (zero runtime inference): data-driven Key Findings, 3 model cards (`Lab Baseline`, `MoneyPuck xG`, `Constant 2023 Prior`), paired differences with 95% game-level cluster bootstrap CIs, predicted vs. actual goals, symmetric `0–50%` zoomed / `Full 0–100%` calibration SVG with accessible bin table, coverage funnel, high-xG tail slices, and provenance caveats.

## Architecture

```mermaid
flowchart LR
    UI["React 19 + TypeScript + Vite<br/>(Single | Compare | Historical | Evaluation)"]
    API["FastAPI Backend<br/>(/health, /predict, /historical/*, /evaluation/*)"]
    MOD["scikit-learn Pipeline<br/>artifacts/xg_model.joblib (13 features)"]
    DB["Local SQLite (mode=ro)<br/>data/historical/shots.sqlite (361,613 rows)"]
    EVAL["Precomputed Benchmark JSON<br/>artifacts/model_evaluation_2025.json"]

    UI -->|"Vite dev proxy"| API
    API -->|"live inference"| MOD
    API -->|"parameterized SQL"| DB
    API -->|"freshness-checked read"| EVAL
```

## Screenshots

| Mode | Screenshot |
|---|---|
| **Single Shot** | ![Single Shot interactive offensive-zone rink and live xG prediction card](docs/screenshots/nhl-lab-single-shot.jpg)<br>*Data source: MoneyPuck.com (model trained on unblocked non-empty-net attempts).* |
| **Compare Shots** | ![Compare Shots side-by-side counterfactual builder comparing Shot A and Shot B on the same rink](docs/screenshots/nhl-lab-compare-shots.jpg)<br>*Data source: MoneyPuck.com.* |
| **Historical Shots** | ![Historical Shots explorer showing normalized half-rink density map and full-selection summary](docs/screenshots/nhl-lab-historical.jpg)<br>*Historical xG values are precomputed MoneyPuck `xGoal` (MoneyPuck.com).* |
| **Model Evaluation** | ![Model Evaluation overview showing key findings and 3 model metric cards](docs/screenshots/nhl-lab-evaluation.jpg)<br>*Evaluated on 2025–26 unblocked non-empty-net shots (MoneyPuck.com).* |
| **Calibration (Desktop)** | ![Calibration curve comparing Lab Baseline, MoneyPuck xG, and Constant 2023 prior on a common probability scale](docs/screenshots/nhl-lab-calibration.jpg)<br>*Common probability bins across 2025–26 shots (MoneyPuck.com).* |
| **Calibration (Mobile)** | ![Mobile layout of the calibration curve and scrollable calibration bins table with no horizontal page overflow](docs/screenshots/nhl-lab-calibration-mobile.jpg)<br>*Mobile responsive evaluation view (MoneyPuck.com).* |

## Modeling Methodology, Split & 2025–26 Evaluation

**Model features:** The deployed model (`artifacts/xg_model.joblib`) is a transparent `LogisticRegression` pipeline (`SimpleImputer(median)` → `StandardScaler` on numeric features, `OneHotEncoder(handle_unknown="ignore")` on `shotType`) using pre-shot features only: `shotDistance`, `abs(shotAngle)`, `shotRebound`, `shotRush`, `shotType`, and `distanceSquared = shotDistance ** 2` (13 transformed features). Post-shot outcomes, `xGoal`, and goalie IDs are excluded to prevent leakage. Empty-net attempts and blocked shots (absent from MoneyPuck shot CSVs) are excluded from model training and evaluation.

**Sequential split & provenance:**
- **2023–24 (`shots_2023.zip`):** training split (`121,629` eligible shots, `8,088` goals → constant prior `0.066497`).
- **2024–25 (`shots_2024.zip`):** validation / feature-selection split (`118,911` eligible shots, `7,895` goals).
- **2025–26 (`shots_2025.zip`):** intended held-out evaluation split (`118,238` eligible shots across `1,394` games, `8,055` goals).
- Matching numeric preprocessing stats and file timestamps **support** consistency with `analysis/compare_features.py` (which loads only `2023` and `2024`), but no embedded manifest exists inside `artifacts/xg_model.joblib` to cryptographically prove exact invocation. Full details and SHA256 hashes live in [docs/MODEL_PROVENANCE.md](docs/MODEL_PROVENANCE.md).

**Metric definitions:**
- **Brier score (lower is better):** mean squared error `mean((p − y)^2)` between predicted probability `p` and goal indicator `y ∈ {0, 1}`.
- **Log loss (lower is better):** exact mean natural-log cross-entropy `−mean(y ln(p) + (1 − y) ln(1 − p))` with **no silent epsilon clipping** (mathematically **`+∞`** for an impossible exact `0` on a goal or `1` on a non-goal; represented in JSON as `null` with `log_loss_undefined_reason`).
- **ROC-AUC (higher is better):** tie-aware Mann-Whitney U ranking separation (`0.5` = random/constant).

**2025–26 Benchmark Summary (`n = 118,238`, `1,394` games, `8,055` goals):**

| Model | Brier Score ↓ | Log Loss (`ln`) ↓ | ROC-AUC ↑ | Mean Pred | Pred Goals | Pred − Actual |
|---|---:|---:|---:|---:|---:|---:|
| **Lab Baseline (`xg_model.joblib`)** | `0.061119` | `0.228110` | `0.731923` | `7.355%` | `8,696.1` | `+641.1` |
| **MoneyPuck (`xGoal`)** | `0.058470` | `0.217836` | `0.766568` | `6.854%` | `8,103.9` | `+48.9` |
| **Constant 2023–24 Prior (`0.066497`)** | `0.063487` | `0.248784` | `0.500000` | `6.650%` | `7,862.5` | `-192.5` |

- **vs. Constant 2023–24 prior:** Lab achieves lower Brier (`−0.002368`), lower log loss (`−0.020674`), and higher ROC-AUC (`+0.231923`).
- **vs. MoneyPuck (`Lab − MoneyPuck`, paired game-cluster bootstrap, `B = 2,000`, seed `20261223`, ratio-of-sums):**
  - Δ Brier: `+0.002649` (95% CI `[+0.002286, +0.002981]`)
  - Δ Log Loss: `+0.010274` (95% CI `[+0.009011, +0.011388]`)
  - Δ ROC-AUC: `-0.034645`
- **Limitations & caveats:** Lab over-predicts above ~`18%` (`≥ 30%`, `n = 1,056`, `34.0%` mean pred vs. `20.7%` observed) and outputs `0` shots `≥ 50%` (max `49.0%`). MoneyPuck may use richer pre-shot context and different training data/overlap; these CIs describe this 2025–26 sample, not universal superiority.

## Reproducible Local Setup

All commands below assume you start from the **repository root**.

### Prerequisites
- **Python:** verified on **`3.14.6`** (package supports `>=3.10`). Check `python3.14 --version` (or `python3 --version`) before creating the venv.
- **Node.js:** **`24.24.0`** (pinned in `.nvmrc`; system Node 18 is incompatible with Rolldown/Vitest 5).

### Quick Test (Source-Only Checkout — No Data or Model Required)

Reviewers can run the test suites and frontend build without downloading MoneyPuck archives or providing `artifacts/xg_model.joblib` — Python tests use synthetic `tmp_path` fixtures and frontend tests mock `fetch`:

```bash
# 1. Python unit & API tests (after step 1 below)
.venv/bin/python -m pytest -q

# 2. Frontend tests, lint, typecheck & production build (after step 2 below)
(cd frontend && npm run test && npm run lint && npm run typecheck && npm run build)
```

Starting the live FastAPI server requires `artifacts/xg_model.joblib` (step 4). The Historical Shots tab (`/historical/*`) additionally requires `data/historical/shots.sqlite` (step 5), and the Model Evaluation tab (`/evaluation/benchmark`) additionally requires `artifacts/model_evaluation_2025.json` plus `data/raw/shots_2023.zip` and `data/raw/shots_2025.zip` for SHA256 freshness (steps 3 and 6).

### 1. Python Environment

```bash
python3.14 -m venv .venv
.venv/bin/python -m pip install -c requirements-verified.txt -e '.[api,dev,analysis]'
```

### 2. Frontend Dependencies

```bash
# User-local nvm (uses .nvmrc -> 24.24.0)
nvm install && nvm use
(cd frontend && npm ci)
```

*Verification notes:*
- **Task 8 full-data clean-copy check** (Python `3.14.6` venv with `requirements-verified.txt`, `pip check` passed, `npm ci` with `101` packages, and a **copied `artifacts/xg_model.joblib`**): independently rebuilt `shots.sqlite` (`361,613` rows, exact season counts) and the 2025–26 benchmark (`118,238` shots, `1,394` games, `8,055` goals, exact metric match), passed `23` Python tests (one nonfatal Starlette httpx deprecation warning) and `80` frontend tests + lint + typecheck + build, and served HTTP `200` on `/health`, `/historical/metadata`, `/historical/summary`, `/evaluation/benchmark`, and `/predict` through the Vite proxy on alternate loopback ports (live low-slot prediction matched `0.25998795679629044`).
- **True source-only test verification** *(exact `95` candidate public files; no original ZIP, SQLite DB, trained model, benchmark JSON, or prediction CSV)*: independently verified with a fresh Python `3.14.6` venv using documented constraints (`pip check` passed) and `npm ci` (`101` packages); passed `25/25` pytest tests (one nonfatal Starlette httpx deprecation warning), `80/80` frontend tests, lint (zero warnings/errors), typecheck, and production build.

### 3. Approved Data Download

Data source: [MoneyPuck.com](https://moneypuck.com/data.htm). Download the 2023–24, 2024–25, and 2025–26 season shot archives via the listed URLs:

```bash
.venv/bin/python -m nhl_shot_quality.download --seasons 2023 2024 2025
```

Or download manually from MoneyPuck and save unchanged at `data/raw/shots_2023.zip`, `data/raw/shots_2024.zip`, and `data/raw/shots_2025.zip`. Our pinned local snapshots contain `122,472` (`2023`), `119,870` (`2024`), and `119,271` (`2025`) CSV rows (`361,613` total; SHA256s in [docs/MODEL_PROVENANCE.md](docs/MODEL_PROVENANCE.md)). *Snapshot drift note:* as of `2026-12-23`, MoneyPuck's official data page lists `119,871` rows for `2024–25` vs. `119,870` in our local snapshot, so fresh downloads may yield slightly different hashes, row counts, or metrics.

### 4. Local Model Artifact Prerequisite

`backend/main.py` loads the fixed path `artifacts/xg_model.joblib` inside FastAPI `lifespan` and **fails fast on startup** if it is missing (no fake runtime predictions; calling `POST /predict` without lifespan returns HTTP `503`). The model artifact is required to start the FastAPI backend; `data/historical/shots.sqlite` is only required for the **Historical Shots** tab (`/historical/*`), and `artifacts/model_evaluation_2025.json` plus `shots_2023.zip`/`shots_2025.zip` (for SHA256 freshness) are only required for the **Model Evaluation** tab (`/evaluation/benchmark`).

To provide the model artifact, either:
- Place an approved copy of the original `artifacts/xg_model.joblib` (SHA256 in [docs/MODEL_PROVENANCE.md](docs/MODEL_PROVENANCE.md)), **or**
- **Only in a clean separate local checkout with no original deployed artifact**, independently reproduce an *equivalent* baseline model (warning: this **overwrites `artifacts/xg_model.joblib`**, and fresh training cannot guarantee a byte-identical SHA256 hash):

```bash
MPLBACKEND=Agg .venv/bin/python analysis/compare_features.py
```

*(Optional: `.venv/bin/python -m nhl_shot_quality.train` writes the separate 12-feature `artifacts/shot_model.joblib` + `artifacts/metrics.json`.)*

### 5. Build Local Historical SQLite DB (stdlib streaming, idempotent)

```bash
.venv/bin/python -m nhl_shot_quality.historical_import --seasons 2023 2024 2025
```

### 6. Generate Offline 2025–26 Benchmark JSON (+ optional predictions CSV)

```bash
.venv/bin/python -m nhl_shot_quality.evaluate_benchmark --predictions-csv artifacts/eval_2025_predictions.csv
```

### 7. Run API & Frontend

Optional environment overrides are documented in [`.env.example`](.env.example). The app does **not** automatically load a root `.env` file — export overrides explicitly (e.g., `set -a && source .env && set +a`). Note that `EVAL_MODEL_PATH` only controls the benchmark SHA256 freshness check; `POST /predict` always loads the fixed path `artifacts/xg_model.joblib`. By default, Vite proxies `/health`, `/predict`, `/historical`, and `/evaluation` to `http://127.0.0.1:8000`.

```bash
# Terminal 1 — FastAPI backend
.venv/bin/uvicorn backend.main:app --host 127.0.0.1 --port 8000

# Terminal 2 — React + Vite dev server
(cd frontend && npm run dev)
```

*(If `shots.sqlite` or `model_evaluation_2025.json` is absent or stale, `/historical/*` and `/evaluation/benchmark` return actionable HTTP `503`/`409` messages without affecting `/health` or `/predict`.)*

### 8. Run Verification Tests

```bash
.venv/bin/python -m pytest -q
(cd frontend && npm run test && npm run lint && npm run typecheck && npm run build)
```

## Deployment & Live Demo

- **Live restricted Vercel Hobby demo:** [https://nhl-shot-quality-lab.vercel.app](https://nhl-shot-quality-lab.vercel.app) — lean, self-contained Vite + FastAPI Vercel Services deployment configured in [vercel.json](vercel.json) and `demo_api/` (Python `3.14`), documented in [docs/VERCEL_DEMO_PLAN.md](docs/VERCEL_DEMO_PLAN.md). It serves only live `/predict` (verified `xg_model.joblib`), read-only aggregate `/evaluation/benchmark` (exact precomputed `model_evaluation_2025.json`), and `/health`. It excludes raw MoneyPuck ZIPs, `shots.sqlite`, and row-level CSVs; all `/historical/*` routes return backend-enforced `HTTP 403` and the demo UI (`npm run build:demo`, `VITE_APP_MODE=demo`) displays a clear **Local Only** notice. Runtime verification checks `demo_api/demo_manifest.json` against the immutable tracked trust anchor in `demo_api/nhl_demo/trust_anchor.py` with zero runtime raw-ZIP dependency.
- **Full local WSL application (unchanged):** Keep using the local commands above (`backend/`, `src/nhl_shot_quality/`, `data/historical/shots.sqlite`, and default `frontend` build) for the complete 4-mode app including the 361,613-row Historical Shots Explorer and live raw-ZIP SHA256 freshness checks.

Data credit: [MoneyPuck.com](https://moneypuck.com/data.htm) (noncommercial use with attribution; no raw archives or row-level data redistributed).

## License

The original application source code in this repository is licensed under the [MIT License](LICENSE) (`Copyright (c) 2026 Ryan Lin`). This license does **not** cover MoneyPuck datasets, row-level derived data (`shots.sqlite`, `eval_2025_predictions.csv`), trained model artifacts (`*.joblib`), or third-party material. See Data Attribution & Redistribution Note below for MoneyPuck.com terms and required attribution.

## Data Attribution & Redistribution Note

Data: [MoneyPuck.com](https://moneypuck.com/data.htm). MoneyPuck states listed downloads are free to use for **non-commercial purposes and by journalists for ad-hoc use**, provided you clearly credit **MoneyPuck.com** wherever the data is displayed or used as an input; for other uses contact `moneypuck.com@gmail.com`. Non-approved scraping is blocked and requires prior approval. Because redistribution permission for raw archives, row-level derived data, and serialized models is unclear, `data/raw/*.zip`, `data/historical/shots.sqlite`, `artifacts/eval_2025_predictions.csv`, and `artifacts/*.joblib` are excluded by `.gitignore`.

*Security note:* `joblib` artifacts are pickle-based — only load trusted files.

## Project Structure

```text
├── src/nhl_shot_quality/   # Data loader, geometry, modeling, importer, offline benchmark
├── backend/                # FastAPI routers (/predict, /historical/*, /evaluation/*)
├── frontend/               # React + TypeScript + Vite SPA (4 modes, Vitest + Oxlint)
├── analysis/               # Standalone exploration & compare_features.py scripts
├── docs/                   # Model provenance & actual UI screenshots
├── tests/                  # Python unit & API tests (synthetic fixtures)
├── data/raw/               # Local MoneyPuck ZIPs (gitignored)
├── data/historical/        # Local derived SQLite DB (gitignored)
└── artifacts/              # Local models, eval JSON, CSV, plots (gitignored)
```
