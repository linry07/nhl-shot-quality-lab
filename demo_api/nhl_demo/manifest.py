"""Fail-closed manifest verification and runtime artifact loading.

Clearly separates:
- Offline validation (performed by scripts/provision_demo_artifacts.py with raw
  MoneyPuck ZIPs present) from
- Runtime verification (performed here at FastAPI lifespan startup using ONLY
  demo_manifest.json, xg_model.joblib, and model_evaluation_2025.json — zero
  raw ZIPs, zero SQLite, zero local-only paths).
"""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import io
import json
from pathlib import Path
import re
from typing import Any

import joblib

from nhl_demo.contracts import (
    EVALUATION_SCHEMA_VERSION,
    validate_evaluation_payload,
)
from nhl_demo.trust_anchor import PINNED_MANIFEST_SHA256

MANIFEST_SCHEMA_VERSION = 1
MAX_MANIFEST_BYTES = 16_384
MAX_MODEL_BYTES = 64_000
MAX_EVAL_JSON_BYTES = 262_144

MODEL_FILENAME = "xg_model.joblib"
EVAL_FILENAME = "model_evaluation_2025.json"
EXPECTED_RUNTIME_FILES = frozenset({MODEL_FILENAME, EVAL_FILENAME})

_SHA256_RE = re.compile(r"^[0-9a-f]{64}$")


class ManifestVerificationError(RuntimeError):
    """Raised when manifest trust anchor or runtime artifacts fail verification."""


@dataclass(frozen=True)
class VerifiedRuntimeArtifacts:
    model: Any
    evaluation_payload: dict[str, Any]
    manifest_sha256: str


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def canonical_manifest_bytes(manifest: dict[str, Any]) -> bytes:
    """Deterministic JSON serialization used for trust-anchor hashing."""
    return (
        json.dumps(manifest, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
        + "\n"
    ).encode("utf-8")


def _reject_nonfinite(token: str) -> Any:
    raise ManifestVerificationError(f"Non-finite JSON token in artifact: {token}")


def _read_regular_file_bounded(path: Path, *, max_bytes: int, label: str) -> bytes:
    if path.is_symlink():
        raise ManifestVerificationError(f"{label} must not be a symlink.")
    if not path.is_file():
        raise ManifestVerificationError(f"{label} is missing.")
    size = path.stat().st_size
    if size <= 0 or size > max_bytes:
        raise ManifestVerificationError(f"{label} size out of bounds ({size} bytes).")
    with path.open("rb") as fh:
        data = fh.read(max_bytes + 1)
    if len(data) > max_bytes or len(data) != size:
        raise ManifestVerificationError(f"{label} size changed during read.")
    return data


def _validate_sha_entry(entry: Any, *, label: str) -> tuple[str, int]:
    if not isinstance(entry, dict):
        raise ManifestVerificationError(f"Manifest entry {label!r} is invalid.")
    digest = entry.get("sha256")
    size = entry.get("size_bytes")
    if not isinstance(digest, str) or not _SHA256_RE.match(digest):
        raise ManifestVerificationError(f"Manifest sha256 for {label!r} is invalid.")
    if isinstance(size, bool) or not isinstance(size, int) or size <= 0:
        raise ManifestVerificationError(f"Manifest size_bytes for {label!r} is invalid.")
    return digest, size


def load_and_verify_manifest(
    manifest_path: Path,
    *,
    expected_manifest_sha256: str | None = None,
) -> tuple[dict[str, Any], str]:
    """Load manifest and verify its exact canonical SHA256 against the trust anchor."""
    anchor = (
        PINNED_MANIFEST_SHA256
        if expected_manifest_sha256 is None
        else expected_manifest_sha256
    )
    if not isinstance(anchor, str) or not _SHA256_RE.match(anchor):
        raise ManifestVerificationError("Manifest trust anchor is not pinned.")

    raw_bytes = _read_regular_file_bounded(
        manifest_path, max_bytes=MAX_MANIFEST_BYTES, label="demo_manifest.json"
    )
    actual_raw_sha = sha256_bytes(raw_bytes)
    if actual_raw_sha != anchor:
        raise ManifestVerificationError("demo_manifest.json SHA256 mismatch against trust anchor.")

    try:
        manifest = json.loads(
            raw_bytes.decode("utf-8", errors="strict"),
            parse_constant=_reject_nonfinite,
        )
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ManifestVerificationError("demo_manifest.json is not valid UTF-8 JSON.") from exc

    if not isinstance(manifest, dict):
        raise ManifestVerificationError("demo_manifest.json root must be an object.")
    if manifest.get("manifest_schema_version") != MANIFEST_SCHEMA_VERSION:
        raise ManifestVerificationError("Unsupported manifest_schema_version.")
    if manifest.get("evaluation_schema_version") != EVALUATION_SCHEMA_VERSION:
        raise ManifestVerificationError("Unsupported evaluation_schema_version in manifest.")

    # Confirm canonical serialization matches the exact bytes hashed above.
    if canonical_manifest_bytes(manifest) != raw_bytes:
        raise ManifestVerificationError("demo_manifest.json is not canonically serialized.")

    runtime_files = manifest.get("runtime_files")
    if not isinstance(runtime_files, dict) or set(runtime_files.keys()) != EXPECTED_RUNTIME_FILES:
        raise ManifestVerificationError("Manifest runtime_files must list exactly model and eval JSON.")
    for name in EXPECTED_RUNTIME_FILES:
        _validate_sha_entry(runtime_files[name], label=f"runtime_files.{name}")

    offline_inputs = manifest.get("offline_inputs")
    if not isinstance(offline_inputs, dict):
        raise ManifestVerificationError("Manifest offline_inputs must be an object.")
    for req in (
        "artifacts/xg_model.joblib",
        "artifacts/model_evaluation_2025.json",
        "data/raw/shots_2023.zip",
        "data/raw/shots_2024.zip",
        "data/raw/shots_2025.zip",
    ):
        _validate_sha_entry(offline_inputs.get(req), label=f"offline_inputs.{req}")

    return manifest, actual_raw_sha


def verify_and_load_runtime_artifacts(
    *,
    manifest_path: Path,
    artifacts_dir: Path,
    expected_manifest_sha256: str | None = None,
) -> VerifiedRuntimeArtifacts:
    """Verify and load ONLY the 2 runtime artifacts into memory (zero raw ZIPs).

    Reads each file once, enforces no symlinks and no unexpected files, checks
    exact byte size + SHA256 before deserializing joblib from BytesIO (no TOCTOU).
    """
    manifest, manifest_sha = load_and_verify_manifest(
        manifest_path, expected_manifest_sha256=expected_manifest_sha256
    )

    if artifacts_dir.is_symlink() or not artifacts_dir.is_dir():
        raise ManifestVerificationError("Runtime artifacts directory is missing or invalid.")

    entries = sorted(p.name for p in artifacts_dir.iterdir())
    if set(entries) != EXPECTED_RUNTIME_FILES:
        raise ManifestVerificationError(
            "Runtime artifacts directory must contain strictly the verified model and evaluation JSON."
        )

    runtime_files = manifest["runtime_files"]

    # 1. Verify evaluation JSON bytes before parsing.
    eval_expected_sha, eval_expected_size = _validate_sha_entry(
        runtime_files[EVAL_FILENAME], label=EVAL_FILENAME
    )
    eval_bytes = _read_regular_file_bounded(
        artifacts_dir / EVAL_FILENAME,
        max_bytes=MAX_EVAL_JSON_BYTES,
        label=EVAL_FILENAME,
    )
    if len(eval_bytes) != eval_expected_size or sha256_bytes(eval_bytes) != eval_expected_sha:
        raise ManifestVerificationError("Evaluation JSON failed integrity verification.")

    try:
        eval_payload = json.loads(
            eval_bytes.decode("utf-8", errors="strict"),
            parse_constant=_reject_nonfinite,
        )
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ManifestVerificationError("Evaluation JSON could not be parsed.") from exc

    shape_errors = validate_evaluation_payload(eval_payload)
    if shape_errors:
        raise ManifestVerificationError("Evaluation JSON failed schema validation.")

    # Cross-check embedded provenance hashes against manifest's offline inputs.
    offline_inputs = manifest["offline_inputs"]
    recorded_hashes = eval_payload["provenance"]["hashes"]
    expected_pairs = (
        ("xg_model_joblib", "artifacts/xg_model.joblib"),
        ("shots_train_zip", "data/raw/shots_2023.zip"),
        ("shots_valid_zip", "data/raw/shots_2024.zip"),
        ("shots_test_zip", "data/raw/shots_2025.zip"),
    )
    for rec_key, man_key in expected_pairs:
        if recorded_hashes.get(rec_key) != offline_inputs[man_key]["sha256"]:
            raise ManifestVerificationError(
                f"Evaluation provenance mismatch for {rec_key}."
            )

    # 2. Verify model bytes strictly BEFORE joblib.load() (in-memory BytesIO prevents TOCTOU).
    model_expected_sha, model_expected_size = _validate_sha_entry(
        runtime_files[MODEL_FILENAME], label=MODEL_FILENAME
    )
    model_bytes = _read_regular_file_bounded(
        artifacts_dir / MODEL_FILENAME,
        max_bytes=MAX_MODEL_BYTES,
        label=MODEL_FILENAME,
    )
    if len(model_bytes) != model_expected_size or sha256_bytes(model_bytes) != model_expected_sha:
        raise ManifestVerificationError("Model artifact failed integrity verification.")

    model = joblib.load(io.BytesIO(model_bytes))

    return VerifiedRuntimeArtifacts(
        model=model,
        evaluation_payload=eval_payload,
        manifest_sha256=manifest_sha,
    )
