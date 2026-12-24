"""Read-only FastAPI router serving precomputed offline benchmark JSON.

Zero model loading, zero inference, zero evaluation per request. Validates
schema version and SHA256 freshness against the model and 2023/2025 raw ZIPs.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path

from fastapi import APIRouter, HTTPException

from nhl_shot_quality.evaluate_benchmark import (
    DEFAULT_MODEL_PATH,
    DEFAULT_OUTPUT_JSON,
    DEFAULT_RAW_DIR,
    DEFAULT_TEST_SEASON,
    DEFAULT_TRAIN_SEASON,
    EVALUATION_SCHEMA_VERSION,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
router = APIRouter(prefix="/evaluation", tags=["evaluation"])

# Cache SHA256 per (resolved_path, size, mtime_ns) so freshness checks are instant.
_HASH_CACHE: dict[tuple[str, int, int], str] = {}


def _cached_sha256(path: Path) -> str:
    st = path.stat()
    key = (str(path.resolve()), st.st_size, st.st_mtime_ns)
    cached = _HASH_CACHE.get(key)
    if cached is not None:
        return cached
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        while chunk := fh.read(1024 * 1024):
            digest.update(chunk)
    val = digest.hexdigest()
    _HASH_CACHE[key] = val
    return val


def _eval_artifact_path() -> Path:
    override = os.environ.get("EVAL_ARTIFACT_PATH")
    return Path(override) if override else PROJECT_ROOT / DEFAULT_OUTPUT_JSON


def _eval_model_path() -> Path:
    override = os.environ.get("EVAL_MODEL_PATH")
    return Path(override) if override else PROJECT_ROOT / DEFAULT_MODEL_PATH


def _eval_raw_dir() -> Path:
    override = os.environ.get("EVAL_RAW_DIR")
    return Path(override) if override else PROJECT_ROOT / DEFAULT_RAW_DIR


def _validate_payload_shape(payload: dict) -> list[str]:
    errors: list[str] = []
    for key in (
        "provenance",
        "coverage",
        "metrics",
        "paired_differences",
        "bootstrap",
        "calibration",
        "high_xg_thresholds",
    ):
        if not isinstance(payload.get(key), dict):
            errors.append(f"missing or invalid {key!r}")
    if isinstance(payload.get("metrics"), dict):
        for model_key in ("lab", "moneypuck", "constant_2023"):
            if not isinstance(payload["metrics"].get(model_key), dict):
                errors.append(f"missing metrics.{model_key}")
    if isinstance(payload.get("paired_differences"), dict):
        for pair_key in ("lab_minus_moneypuck", "lab_minus_constant"):
            if not isinstance(payload["paired_differences"].get(pair_key), dict):
                errors.append(f"missing paired_differences.{pair_key}")
    if isinstance(payload.get("provenance"), dict):
        if not isinstance(payload["provenance"].get("hashes"), dict):
            errors.append("missing provenance.hashes")
        split = payload["provenance"].get("split")
        if not isinstance(split, dict):
            errors.append("missing provenance.split")
        else:
            tr = split.get("train_season")
            te = split.get("test_season")
            if isinstance(tr, bool) or tr != DEFAULT_TRAIN_SEASON:
                errors.append(f"unexpected train_season {tr!r} (expected {DEFAULT_TRAIN_SEASON})")
            if isinstance(te, bool) or te != DEFAULT_TEST_SEASON:
                errors.append(f"unexpected test_season {te!r} (expected {DEFAULT_TEST_SEASON})")
    return errors


@router.get("/benchmark")
def get_benchmark():
    artifact_path = _eval_artifact_path()
    if not artifact_path.is_file():
        raise HTTPException(
            status_code=503,
            detail=(
                f"Evaluation artifact not found at {artifact_path}. "
                "Generate it locally with: .venv/bin/python -m nhl_shot_quality.evaluate_benchmark"
            ),
        )

    try:
        payload = json.loads(artifact_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Unable to read evaluation artifact {artifact_path}: {exc}",
        ) from exc

    if not isinstance(payload, dict):
        raise HTTPException(
            status_code=409,
            detail="Evaluation artifact payload is invalid; regenerate with evaluate_benchmark.",
        )

    version = payload.get("evaluation_schema_version")
    if version != EVALUATION_SCHEMA_VERSION:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Evaluation artifact schema mismatch (found {version!r}, expected "
                f"{EVALUATION_SCHEMA_VERSION!r}). Re-run: .venv/bin/python -m nhl_shot_quality.evaluate_benchmark"
            ),
        )

    shape_errors = _validate_payload_shape(payload)
    if shape_errors:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Evaluation artifact is malformed or incompatible ({'; '.join(shape_errors)}). "
                "Re-run: .venv/bin/python -m nhl_shot_quality.evaluate_benchmark"
            ),
        )

    hashes = payload["provenance"]["hashes"]
    model_path = _eval_model_path()
    raw_dir = _eval_raw_dir()
    # Use fixed server-configured seasons (never construct paths from untrusted JSON fields).
    checks = [
        ("xg_model_joblib", model_path),
        ("shots_train_zip", raw_dir / f"shots_{DEFAULT_TRAIN_SEASON}.zip"),
        ("shots_test_zip", raw_dir / f"shots_{DEFAULT_TEST_SEASON}.zip"),
    ]
    mismatches: list[str] = []
    for hash_key, path in checks:
        recorded = hashes.get(hash_key)
        if not path.is_file():
            mismatches.append(f"{hash_key} missing at {path}")
            continue
        actual = _cached_sha256(path)
        if not recorded or recorded != actual:
            mismatches.append(f"{hash_key} SHA256 changed")

    if mismatches:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Evaluation artifact is stale ({'; '.join(mismatches)}). "
                "Re-run: .venv/bin/python -m nhl_shot_quality.evaluate_benchmark"
            ),
        )

    return payload
