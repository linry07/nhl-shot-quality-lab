"""Manifest trust-anchor, integrity, symlink, and schema tests for demo_api."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import sys

import joblib
import numpy as np
import pandas as pd
import pytest
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline

REPO_ROOT = Path(__file__).resolve().parents[1]
DEMO_API_ROOT = REPO_ROOT / "demo_api"
if str(DEMO_API_ROOT) not in sys.path:
    sys.path.insert(0, str(DEMO_API_ROOT))

from nhl_demo.contracts import EVALUATION_SCHEMA_VERSION  # noqa: E402
from nhl_demo.manifest import (  # noqa: E402
    ManifestVerificationError,
    canonical_manifest_bytes,
    verify_and_load_runtime_artifacts,
)
from nhl_demo.trust_anchor import PINNED_MANIFEST_SHA256  # noqa: E402
from nhl_shot_quality.evaluate_benchmark import (  # noqa: E402
    EVALUATION_SCHEMA_VERSION as OFFLINE_EVAL_SCHEMA_VERSION,
)


def _create_bundle(tmp_path: Path) -> tuple[Path, Path, str]:
    art = tmp_path / "artifacts"
    art.mkdir(mode=0o700)

    df = pd.DataFrame({"x": [1.0, 2.0, 3.0, 4.0]})
    pipe = Pipeline([("clf", LogisticRegression())])
    pipe.fit(df, np.array([0, 0, 1, 1]))
    model_path = art / "xg_model.joblib"
    joblib.dump(pipe, model_path)
    model_bytes = model_path.read_bytes()
    model_sha = hashlib.sha256(model_bytes).hexdigest()

    zip_sha = hashlib.sha256(b"zip").hexdigest()
    eval_payload = {
        "evaluation_schema_version": "1",
        "provenance": {
            "split": {"train_season": 2023, "validation_season": 2024, "test_season": 2025},
            "hashes": {
                "xg_model_joblib": model_sha,
                "shots_train_zip": zip_sha,
                "shots_valid_zip": zip_sha,
                "shots_test_zip": zip_sha,
            },
        },
        "coverage": {},
        "metrics": {"lab": {}, "moneypuck": {}, "constant_2023": {}},
        "paired_differences": {"lab_minus_moneypuck": {}, "lab_minus_constant": {}},
        "bootstrap": {},
        "calibration": {},
        "high_xg_thresholds": {},
    }
    eval_bytes = json.dumps(eval_payload).encode("utf-8")
    eval_path = art / "model_evaluation_2025.json"
    eval_path.write_bytes(eval_bytes)
    eval_sha = hashlib.sha256(eval_bytes).hexdigest()

    manifest = {
        "manifest_schema_version": 1,
        "evaluation_schema_version": "1",
        "runtime_files": {
            "xg_model.joblib": {"sha256": model_sha, "size_bytes": len(model_bytes)},
            "model_evaluation_2025.json": {"sha256": eval_sha, "size_bytes": len(eval_bytes)},
        },
        "offline_inputs": {
            "artifacts/xg_model.joblib": {"sha256": model_sha, "size_bytes": len(model_bytes)},
            "artifacts/model_evaluation_2025.json": {"sha256": eval_sha, "size_bytes": len(eval_bytes)},
            "data/raw/shots_2023.zip": {"sha256": zip_sha, "size_bytes": 3},
            "data/raw/shots_2024.zip": {"sha256": zip_sha, "size_bytes": 3},
            "data/raw/shots_2025.zip": {"sha256": zip_sha, "size_bytes": 3},
        },
    }
    m_bytes = canonical_manifest_bytes(manifest)
    m_path = tmp_path / "demo_manifest.json"
    m_path.write_bytes(m_bytes)
    return m_path, art, hashlib.sha256(m_bytes).hexdigest()


def test_schema_version_matches_offline_evaluator_and_anchor_is_pinned():
    assert EVALUATION_SCHEMA_VERSION == OFFLINE_EVAL_SCHEMA_VERSION == "1"
    assert len(PINNED_MANIFEST_SHA256) == 64
    real_manifest = (DEMO_API_ROOT / "demo_manifest.json").read_bytes()
    assert hashlib.sha256(real_manifest).hexdigest() == PINNED_MANIFEST_SHA256


def test_valid_runtime_load_without_raw_zips(tmp_path: Path):
    m_path, art, anchor = _create_bundle(tmp_path)
    verified = verify_and_load_runtime_artifacts(
        manifest_path=m_path,
        artifacts_dir=art,
        expected_manifest_sha256=anchor,
    )
    assert verified.manifest_sha256 == anchor
    assert verified.model is not None
    assert verified.evaluation_payload["evaluation_schema_version"] == "1"


def test_fails_closed_on_tampered_anchor_model_json_extra_file_or_symlink(tmp_path: Path):
    m_path, art, anchor = _create_bundle(tmp_path)

    # Wrong anchor
    with pytest.raises(ManifestVerificationError, match="trust anchor"):
        verify_and_load_runtime_artifacts(
            manifest_path=m_path, artifacts_dir=art, expected_manifest_sha256="0" * 64
        )

    # Extra file in artifacts dir
    extra = art / "shots.sqlite"
    extra.write_bytes(b"nope")
    with pytest.raises(ManifestVerificationError, match="strictly"):
        verify_and_load_runtime_artifacts(
            manifest_path=m_path, artifacts_dir=art, expected_manifest_sha256=anchor
        )
    extra.unlink()

    # Tampered model bytes
    orig_model = (art / "xg_model.joblib").read_bytes()
    (art / "xg_model.joblib").write_bytes(orig_model + b"X")
    with pytest.raises(ManifestVerificationError, match="Model artifact"):
        verify_and_load_runtime_artifacts(
            manifest_path=m_path, artifacts_dir=art, expected_manifest_sha256=anchor
        )
    (art / "xg_model.joblib").write_bytes(orig_model)

    # Tampered eval JSON bytes
    orig_eval = (art / "model_evaluation_2025.json").read_bytes()
    (art / "model_evaluation_2025.json").write_bytes(orig_eval + b" ")
    with pytest.raises(ManifestVerificationError, match="Evaluation JSON"):
        verify_and_load_runtime_artifacts(
            manifest_path=m_path, artifacts_dir=art, expected_manifest_sha256=anchor
        )
    (art / "model_evaluation_2025.json").write_bytes(orig_eval)

    # Symlink replacing model
    outside = tmp_path / "outside.joblib"
    outside.write_bytes(orig_model)
    (art / "xg_model.joblib").unlink()
    (art / "xg_model.joblib").symlink_to(outside)
    with pytest.raises(ManifestVerificationError, match="symlink"):
        verify_and_load_runtime_artifacts(
            manifest_path=m_path, artifacts_dir=art, expected_manifest_sha256=anchor
        )
