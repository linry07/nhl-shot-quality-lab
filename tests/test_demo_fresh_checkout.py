"""Isolated fresh-checkout tests proving demo_api/ is self-contained without repo files."""

from __future__ import annotations

import ast
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

import joblib
import numpy as np
import pandas as pd
import pytest
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

REPO_ROOT = Path(__file__).resolve().parents[1]
DEMO_API_ROOT = REPO_ROOT / "demo_api"

EXPLICIT_ROOT_FILES = (
    "index.py",
    "pyproject.toml",
    "requirements.txt",
    ".python-version",
)
EXPLICIT_PKG_FILES = (
    "__init__.py",
    "app.py",
    "contracts.py",
    "manifest.py",
    "security.py",
    "trust_anchor.py",
)


def _copy_explicit_sources(dst: Path) -> None:
    dst.mkdir(parents=True, exist_ok=True)
    for rel in EXPLICIT_ROOT_FILES:
        shutil.copy2(DEMO_API_ROOT / rel, dst / rel)
    pkg_dst = dst / "nhl_demo"
    pkg_dst.mkdir()
    for rel in EXPLICIT_PKG_FILES:
        shutil.copy2(DEMO_API_ROOT / "nhl_demo" / rel, pkg_dst / rel)


def _write_synthetic_artifacts(isolated: Path) -> None:
    art = isolated / "artifacts"
    art.mkdir(mode=0o700)

    df = pd.DataFrame([
        {"shotDistance": 15.0, "shotAngle": 10.0, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST", "distanceSquared": 225.0},
        {"shotDistance": 45.0, "shotAngle": 35.0, "shotRebound": 1, "shotRush": 1, "shotType": "SLAP", "distanceSquared": 2025.0},
        {"shotDistance": 20.0, "shotAngle": 5.0, "shotRebound": 0, "shotRush": 0, "shotType": "SNAP", "distanceSquared": 400.0},
        {"shotDistance": 60.0, "shotAngle": 50.0, "shotRebound": 0, "shotRush": 0, "shotType": "BACK", "distanceSquared": 3600.0},
    ])
    y = np.array([1, 0, 1, 0])
    num_cols = ["shotDistance", "shotAngle", "shotRebound", "shotRush", "distanceSquared"]
    pre = ColumnTransformer([
        ("num", Pipeline([("imp", SimpleImputer(strategy="median")), ("sc", StandardScaler())]), num_cols),
        ("cat", OneHotEncoder(handle_unknown="ignore"), ["shotType"]),
    ])
    pipe = Pipeline([("pre", pre), ("clf", LogisticRegression())])
    pipe.fit(df, y)
    model_path = art / "xg_model.joblib"
    joblib.dump(pipe, model_path)
    model_bytes = model_path.read_bytes()
    model_sha = hashlib.sha256(model_bytes).hexdigest()

    zip_sha = hashlib.sha256(b"synthetic-zip").hexdigest()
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
        "coverage": {"evaluated_intersection": 4},
        "metrics": {"lab": {}, "moneypuck": {}, "constant_2023": {}},
        "paired_differences": {"lab_minus_moneypuck": {}, "lab_minus_constant": {}},
        "bootstrap": {},
        "calibration": {},
        "high_xg_thresholds": {},
    }
    eval_bytes = json.dumps(eval_payload).encode("utf-8")
    (art / "model_evaluation_2025.json").write_bytes(eval_bytes)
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
            "data/raw/shots_2023.zip": {"sha256": zip_sha, "size_bytes": 13},
            "data/raw/shots_2024.zip": {"sha256": zip_sha, "size_bytes": 13},
            "data/raw/shots_2025.zip": {"sha256": zip_sha, "size_bytes": 13},
        },
    }
    manifest_bytes = (
        json.dumps(manifest, sort_keys=True, separators=(",", ":"), ensure_ascii=True) + "\n"
    ).encode("utf-8")
    (isolated / "demo_manifest.json").write_bytes(manifest_bytes)
    anchor = hashlib.sha256(manifest_bytes).hexdigest()

    # Patch ONLY the isolated copy's trust anchor so synthetic test stays self-contained.
    (isolated / "nhl_demo" / "trust_anchor.py").write_text(
        f'PINNED_MANIFEST_SHA256 = "{anchor}"\n',
        encoding="utf-8",
    )


def test_demo_api_sources_have_no_parent_hacks_or_local_db_imports():
    forbidden_modules = ("sqlite3", "historical_schema", "nhl_shot_quality", "backend")
    source_files = [
        DEMO_API_ROOT / "index.py",
        *[DEMO_API_ROOT / "nhl_demo" / name for name in EXPLICIT_PKG_FILES],
    ]
    for py_file in source_files:
        text = py_file.read_text(encoding="utf-8")
        tree = ast.parse(text, filename=str(py_file))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    for mod in forbidden_modules:
                        assert alias.name != mod and not alias.name.startswith(f"{mod}."), (
                            f"Forbidden import {alias.name!r} in {py_file}"
                        )
            elif isinstance(node, ast.ImportFrom) and node.module:
                for mod in forbidden_modules:
                    assert node.module != mod and not node.module.startswith(f"{mod}."), (
                        f"Forbidden from-import {node.module!r} in {py_file}"
                    )
            elif isinstance(node, ast.Attribute) and node.attr == "path":
                if isinstance(node.value, ast.Name) and node.value.id == "sys":
                    raise AssertionError(f"Forbidden sys.path usage in {py_file}")
            elif isinstance(node, ast.Subscript):
                if isinstance(node.value, ast.Attribute) and node.value.attr == "parents":
                    raise AssertionError(f"Forbidden Path.parents[...] traversal in {py_file}")
            elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
                assert node.func.id != "__import__", f"Forbidden __import__ call in {py_file}"


def test_demo_api_isolated_synthetic_fresh_checkout(tmp_path: Path):
    isolated = tmp_path / "demo_api"
    _copy_explicit_sources(isolated)
    _write_synthetic_artifacts(isolated)

    script = """
from fastapi.testclient import TestClient
import index

with TestClient(index.app) as client:
    assert client.get("/health").json() == {"status": "ok"}
    pred = client.post(
        "/predict",
        json={"shotDistance": 20, "shotAngle": 5, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST"},
    )
    assert pred.status_code == 200
    assert 0.0 <= pred.json()["xg"] <= 1.0
    ev = client.get("/evaluation/benchmark")
    assert ev.status_code == 200
    assert ev.json()["evaluation_schema_version"] == "1"
    assert client.get("/historical/shots").status_code == 403
    assert client.get("/docs").status_code == 404
    assert client.get("/.sqlite").status_code == 404
print("ISOLATED_SYNTHETIC_OK")
"""
    env = {
        "PATH": os.environ.get("PATH", ""),
        "HOME": os.environ.get("HOME", ""),
        "PYTHONNOUSERSITE": "1",
    }
    proc = subprocess.run(
        [sys.executable, "-I", "-c", f"import sys; sys.path.insert(0, '.'); {script}"],
        cwd=isolated,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"stdout={proc.stdout}\nstderr={proc.stderr}"
    assert "ISOLATED_SYNTHETIC_OK" in proc.stdout


@pytest.mark.skipif(
    not (
        (DEMO_API_ROOT / "artifacts" / "xg_model.joblib").is_file()
        and (DEMO_API_ROOT / "artifacts" / "model_evaluation_2025.json").is_file()
    ),
    reason="Optional local test requires staged demo_api/artifacts/ files.",
)
def test_demo_api_isolated_real_staged_artifacts(tmp_path: Path):
    isolated = tmp_path / "demo_api"
    _copy_explicit_sources(isolated)
    shutil.copy2(DEMO_API_ROOT / "demo_manifest.json", isolated / "demo_manifest.json")
    art = isolated / "artifacts"
    art.mkdir(mode=0o700)
    shutil.copy2(DEMO_API_ROOT / "artifacts" / "xg_model.joblib", art / "xg_model.joblib")
    shutil.copy2(
        DEMO_API_ROOT / "artifacts" / "model_evaluation_2025.json",
        art / "model_evaluation_2025.json",
    )

    script = """
from fastapi.testclient import TestClient
import index

with TestClient(index.app) as client:
    assert client.get("/health").json() == {"status": "ok"}
    ev = client.get("/evaluation/benchmark")
    assert ev.status_code == 200
    assert ev.json()["coverage"]["evaluated_intersection"] == 118238
print("ISOLATED_REAL_OK")
"""
    env = {
        "PATH": os.environ.get("PATH", ""),
        "HOME": os.environ.get("HOME", ""),
        "PYTHONNOUSERSITE": "1",
    }
    proc = subprocess.run(
        [sys.executable, "-I", "-c", f"import sys; sys.path.insert(0, '.'); {script}"],
        cwd=isolated,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"stdout={proc.stdout}\nstderr={proc.stderr}"
    assert "ISOLATED_REAL_OK" in proc.stdout
