# Vercel Hobby Demo Runbook & Security Design

This document describes the lean, self-contained **Vercel Hobby** demo using **Vercel Services** (`frontend/` Vite + `demo_api/` FastAPI pinned to **Python 3.14**). Full local WSL development (`backend/`, `src/nhl_shot_quality/`, SQLite Historical Explorer) remains unchanged.

> **Status:** Local implementation only. Do not deploy, push, create Vercel projects, upload artifacts, or configure credentials without explicit owner approval.

## 1. Service Topology

- **`frontend/` (Vite):** Explicit demo build via `vercel.json` (`"buildCommand": "npm run build:demo"`), setting `VITE_APP_MODE=demo`, and `"devCommand": "VITE_APP_MODE=demo vite --host 127.0.0.1 --port $PORT --strictPort"` so `vercel dev --local` binds cleanly to Vercel's dynamically allocated `$PORT`. Local `npm run dev` and `npm run build` default to `'full'`.
- **`demo_api/` (FastAPI, Python `3.14`):** Self-contained service root pinned via `demo_api/.python-version` (`3.14`) and `demo_api/pyproject.toml` (`requires-python = "==3.14.*"`, explicit `[tool.setuptools] packages = ["nhl_demo"]` and `py-modules = ["index"]` to prevent flat-layout discovery of `artifacts/`, with exact runtime pins mirrored in `demo_api/requirements.txt`). Zero `parents[1]` or `sys.path` mutations; imports `nhl_demo.*` consistently in both isolated runtime and tests.
- **Included endpoints (only 3):**
  - `GET /health` → `200 {"status": "ok"}` when verified model + evaluation JSON are loaded, else `503 {"status": "unavailable"}`.
  - `POST /predict` → real inference from verified `xg_model.joblib` with strict bounded finite validation.
  - `GET /evaluation/benchmark` → exact verified aggregate `model_evaluation_2025.json` (~18 KB, zero runtime inference, zero raw ZIPs).
- **Excluded / blocked:**
  - `/historical` and `/historical/*` → unconditionally `403` JSON (no runtime env var can enable them).
  - `/docs`, `/redoc`, `/openapi.json` → disabled at FastAPI init and routed to `api` returning `404` JSON.
  - Protected prefixes, dotfiles, and bare extensions (`.sqlite*`, `.joblib`, `.zip`, `.csv`, `.env`, `/sqlite`, `/joblib`, etc.) → `404` JSON.

## 2. Offline Validation vs. Runtime Verification

- **Manifest:** `demo_api/demo_manifest.json` (canonical deterministic JSON, `sort_keys=True`, trailing newline).
- **Immutable Trust Anchor:** `demo_api/nhl_demo/trust_anchor.py` pins `PINNED_MANIFEST_SHA256` directly in tracked source. **No runtime env var can override or bypass it.**
- **Offline validation (`scripts/provision_demo_artifacts.py --source local`):**
  1. Verifies SHA256 + byte size of original `artifacts/xg_model.joblib`, `artifacts/model_evaluation_2025.json`, all **3** raw MoneyPuck ZIPs (`shots_2023.zip`, `shots_2024.zip`, `shots_2025.zip`), and the 5 additional documented provenance files.
  2. Cross-checks all 9 hashes against `artifacts/model_evaluation_2025.json["provenance"]["hashes"]` and confirms `evaluation_schema_version == "1"` (`str`).
  3. Verifies `demo_api/demo_manifest.json` matches the immutable trust anchor.
  4. Rejects symlinks, unexpected files in `demo_api/artifacts/`, and destructive replacements outside the scoped staging dir.
  5. Stages strictly the **2** runtime files (`xg_model.joblib`, `model_evaluation_2025.json`) into gitignored `demo_api/artifacts/` (`0700` dir, `0600` files) via atomic temp file + `os.fsync` + `os.replace`.
- **Runtime verification (`demo_api/nhl_demo/manifest.py`):**
  - Requires **zero** raw ZIPs or SQLite files.
  - Verifies `demo_manifest.json` against `PINNED_MANIFEST_SHA256`.
  - Verifies `demo_api/artifacts/` contains strictly the 2 expected regular files (no symlinks, no extras).
  - Verifies exact byte size + SHA256 **before** calling `joblib.load(io.BytesIO(model_bytes))` (eliminates TOCTOU).
  - Fails closed at startup if any check fails.

```bash
# Offline check only (no files written)
.venv/bin/python scripts/provision_demo_artifacts.py --source local --check-only

# Stage the 2 verified runtime files into demo_api/artifacts/ (gitignored)
.venv/bin/python scripts/provision_demo_artifacts.py --source local
```

## 3. Future Optional Private Vercel Blob Provisioning (Disabled)

Not active in this phase: no `@vercel/blob` dependency, no credentials, no uploads, and no network calls. Passing `--source blob` exits non-zero.

When explicitly authorized in a future phase:
- Use a **Private** Vercel Blob store (never public URLs).
- Authenticate at **build time only** via OIDC (`VERCEL_OIDC_TOKEN` + `BLOB_STORE_ID`), or `BLOB_READ_WRITE_TOKEN` for external CI.
- Never fetch Blob at request runtime and never expose Blob credentials to runtime Function env.
- Download strictly the 2 allow-listed object keys with timeout + byte-size caps, verify exact SHA256 against `demo_manifest.json` + immutable `PINNED_MANIFEST_SHA256`, and atomically install into `demo_api/artifacts/`.

## 4. Vercel Hobby Rate-Limit & Edge Strategy

Current official Vercel Hobby limits:
- **WAF Rate Limiting:** **1 rate-limiting rule** per Hobby project (counts toward the **3 custom Firewall rules** maximum), **Fixed Window** algorithm (Token Bucket is Enterprise-only), counting key = Client IP, first **1,000,000 allowed rate-limit requests/month** included. System Bypass rules are unavailable on Hobby.
- **Function payload limit:** Default **4.5 MB** at edge (`413 FUNCTION_PAYLOAD_TOO_LARGE`); `demo_api` enforces **2,048 bytes** on `POST /predict` (both `Content-Length` and streamed bytes).
- **Python bundle limit:** Standard uncompressed limit is **500 MB** (Fluid compute Large Functions beta supports up to 5 GB if ever needed).

Recommended Dashboard Firewall rules (to configure **only** after deployment approval — not created yet):
1. **Rule 1 — Fixed Window Rate Limit:** Match `/predict` and `/evaluation/benchmark` (exclude static assets). Start at **60 requests / 60s per IP** → Action: **429 Too Many Requests**.
2. **Rule 2 — Custom Deny (defense-in-depth):** Match `/historical` or `/historical/*` → Action: Deny (`403`).
3. **Rule 3 — Custom Deny (defense-in-depth):** Match `*.sqlite*`, `*.joblib`, `*.zip`, `*.csv`, `/.env*`, `/.git*` → Action: Deny (`404`/Block).

**Why no in-memory FastAPI rate limiter:** Serverless instances are ephemeral and scale horizontally, so per-process counters provide unreliable protection. Vercel WAF is the primary rate limiter (no external Redis/Upstash added to keep Hobby lean). Monitor Hobby usage quotas via dashboard alerts.

## 5. Security Controls Summary

| Control | Implementation |
|---|---|
| Input validation | `DemoShotInput` (`extra="forbid"`): `shotDistance` finite `[1.0, 77.0]`, `shotAngle` finite `[0.0, 90.0]`, strict int `0`/`1` flags (no bools/floats/strings), exact 8 uppercase `shotType` literals |
| JSON strictness | UTF-8 strict decode, rejects `NaN`/`Infinity`/`-Infinity`, rejects duplicate JSON keys |
| Request/body caps | URL ≤ 512 B (`414`), query ≤ 256 B (`414`), no query on `/predict` (`400`), `Content-Type: application/json` (`415`), `Content-Length` & streamed body ≤ 2048 B (`413`) |
| Path normalization | Bounded iterative percent-decoding (max 10 passes), null/control-char rejection, `\` → `/`, leading double-slash collapse, `posixpath.normpath` |
| Response headers | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, `Permissions-Policy: camera=(), microphone=(), geolocation=()` |
| Safe errors | Static generic messages only; no stack traces, local paths, env vars, or echoed inputs |
| Docs disabled | `docs_url=None, redoc_url=None, openapi_url=None` + explicit `vercel.json` rewrites to `api` |

## 6. Measured Local Baseline & Exact Verification Commands

Measured locally (Python `3.14.6`, nvm Node `24.24.0`, unlinked `vercel dev --local`):
- **Staged runtime artifacts (`demo_api/artifacts/`):** `22,454 B` total (`xg_model.joblib` `4,058 B` + `model_evaluation_2025.json` `18,396 B`; dir `0700`, files `0600`).
- **Frontend demo build (`frontend/dist/`):** `356K` (`288.11 kB` JS / `85.79 kB` gzip vs. full WSL build `358.11 kB` JS / `101.97 kB` gzip).
- **Python service dependencies (`demo_api/.venv/`):** `363,396,485 B` (`346.56 MiB`) package files (~`380M` disk usage), cleanly under the **500 MB** standard uncompressed Vercel Python Function limit.
- **API RSS:** `192,256 KiB` (~`188 MiB`).
- **Local CLI startup (warm cache, Vite + API):** ~`9s`. *(Cloud serverless cold-start latency has not been measured yet and requires separate approval to deploy.)*
- **Tests:** `120` Python tests passed (`9.96s`–`13.49s` full suite); `82` frontend tests passed (`typecheck` & `oxlint` 0 warnings/0 errors).

Exact local commands (unlinked, zero cloud calls):

```bash
# Offline artifact check and scoped local staging
.venv/bin/python scripts/provision_demo_artifacts.py --source local --check-only
.venv/bin/python scripts/provision_demo_artifacts.py --source local

# Full Python suite (includes synthetic isolated fresh-checkout test)
.venv/bin/python -m pytest tests/ -v

# Frontend checks and both builds under nvm Node 24.24.0
export PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH"
(cd frontend && npm run typecheck && npm run lint && npm test && npm run build && npm run build:demo)

# Unlinked local Vercel Services test (must include root Python 3.14.6 + Node 24.24.0 on PATH)
export PATH="$PWD/.venv/bin:$HOME/.nvm/versions/node/v24.24.0/bin:$PATH"
export VERCEL_TELEMETRY_DISABLED=1
vercel dev --local --listen 127.0.0.1:41741 --yes
```

## 7. Environment Requirements

- **Runtime (`demo_api/`):** **Zero required environment variables or secrets** for the direct-bundle flow. `demo_api/demo_manifest.json` and `demo_api/nhl_demo/trust_anchor.py` are tracked in source, and no env var can bypass manifest verification or enable `/historical/*`.
- **Private runtime artifacts (~`22.5 KB`):** The two verified runtime files (`xg_model.joblib` `4,058 B` + `model_evaluation_2025.json` `18,396 B` = `22,454 B`) are gitignored and must be separately provisioned offline via `scripts/provision_demo_artifacts.py --source local`. `.vercelignore` excludes everything else under `demo_api/artifacts/*` and contains strictly those **two** deliberate exceptions (`!demo_api/artifacts/xg_model.joblib`, `!demo_api/artifacts/model_evaluation_2025.json`).
- **Frontend build:** `vercel.json` explicitly invokes `npm run build:demo` (sets `VITE_APP_MODE=demo`) and `devCommand` sets `VITE_APP_MODE=demo vite --host 127.0.0.1 --port $PORT --strictPort`. Local WSL `npm run dev` / `npm run build` default to `'full'`.
- **Local CLI tooling:** Root `.venv/bin` (Python `3.14.6`) and nvm Node `24.24.0` on `PATH`; set `VERCEL_TELEMETRY_DISABLED=1` for unlinked local tests.
- **Future optional Private Blob (disabled):** Not configured; no `VERCEL_OIDC_TOKEN`, `BLOB_STORE_ID`, or `BLOB_READ_WRITE_TOKEN` is read or required in the current phase.

## 8. Future Deployment Preflight & Rollback (Not Executed)

**Plan / cost expectation:** Vercel Hobby is **$0/month within included Hobby quotas**. Monitor usage in the Vercel Dashboard; do not enable automatic paid upgrades.

**Preflight (only after explicit owner approval & licensing review):**
1. Confirm MoneyPuck redistribution terms cover the serialized model (`xg_model.joblib`, `4,058 B`) and aggregate JSON (`model_evaluation_2025.json`, `18,396 B`).
2. Run `.venv/bin/python scripts/provision_demo_artifacts.py --source local --check-only` and confirm all 9 provenance hashes + manifest trust anchor pass.
3. Verify `.vercelignore` excludes `data/`, `artifacts/`, `demo_api/.venv/`, `demo_api/build/`, `.vercel/`, and allows strictly the two verified files under `demo_api/artifacts/` (or enable approved Private Blob build-time fetch).
4. Run full test suites, both frontend builds, and unlinked `vercel dev --local` route audit (Section 6).
5. Because an initial Vercel CLI deployment may establish the **production** deployment even without `--prod`, protect access during initial verification (e.g., authorized access control until verification completes) before opening public access. Verify live Python `3.14` runtime, cold-start latency, uncompressed bundle `< 500 MB`, `/health` `200`, `/predict` parity, exact `/evaluation/benchmark` match, `/historical*` `403`, `/docs*` and protected/bare extensions `404`, and `Cache-Control: no-store`.
6. Configure Hobby WAF Firewall rules (Section 4): Rule 1 Fixed Window rate limit (`60 req / 60s per IP -> 429`), Rules 2–3 defense-in-depth blocks.

**Rollback:**
- Promote the previous known-good deployment instantly in the Vercel Dashboard (Deployments → Promote / Instant Rollback) or revert the commit on `main` and redeploy only with owner approval.
- Disable/revoke any future Blob credentials immediately if suspected exposed, and rotate `demo_manifest.json` + `PINNED_MANIFEST_SHA256` together via reviewed commit if artifacts are updated.

## 9. Known Limitations & Deployment / Licensing Gate

- **No deployment performed:** Future cloud deployment, project creation, artifact uploads, WAF rule setup, and Private Blob provisioning are distinct from source-only repository publication and require separate explicit owner approval.
- **Redistribution / licensing gate:** Per `docs/MODEL_PROVENANCE.md`, MoneyPuck terms cover non-commercial use with attribution, while redistribution terms for raw archives, row-level derivatives, and serialized models remain for the owner to confirm before hosting publicly. `demo_api/artifacts/` remains gitignored.
- **Rate limiting deferred to edge:** No in-memory rate limiter is included; Hobby WAF Fixed Window rate limiting (1 rule, max 3 custom rules total) must be configured in the Vercel Dashboard after deployment approval.
- **Runtime scope:** `demo_api` omits `historical.py`, SQLite, and raw ZIPs; full historical exploration (`361,613` records) runs strictly in local WSL dev.
- **Local CLI hygiene:** `demo_api/.venv/`, `demo_api/build/` (setuptools generated copies), `demo_api/artifacts/`, and `.vercel/` are excluded in both `.gitignore` and `.vercelignore`.
