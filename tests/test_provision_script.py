"""Tests for scripts/provision_demo_artifacts.py (offline checks & Blob stub)."""

from __future__ import annotations

import hashlib
import importlib.util
import json
from pathlib import Path
import stat

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPT_PATH = REPO_ROOT / "scripts" / "provision_demo_artifacts.py"
_SPEC = importlib.util.spec_from_file_location("provision_demo_artifacts", SCRIPT_PATH)
prov = importlib.util.module_from_spec(_SPEC)
assert _SPEC and _SPEC.loader
_SPEC.loader.exec_module(prov)


def _setup_fake_repo(tmp_path: Path) -> tuple[Path, Path, str]:
    files = {
        "artifacts/xg_model.joblib": b"fake-model-bytes",
        "artifacts/shot_model.joblib": b"fake-shot-model",
        "artifacts/metrics.json": b'{"ok":true}',
        "data/raw/shots_2023.zip": b"zip2023",
        "data/raw/shots_2024.zip": b"zip2024",
        "data/raw/shots_2025.zip": b"zip2025",
        "analysis/compare_features.py": b"# compare\n",
        "src/nhl_shot_quality/data.py": b"# data\n",
        "src/nhl_shot_quality/modeling.py": b"# modeling\n",
    }
    hashes = {}
    for rel, content in files.items():
        p = tmp_path / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(content)
        hashes[rel] = hashlib.sha256(content).hexdigest()

    eval_payload = {
        "evaluation_schema_version": "1",
        "provenance": {
            "hashes": {
                "xg_model_joblib": hashes["artifacts/xg_model.joblib"],
                "shots_train_zip": hashes["data/raw/shots_2023.zip"],
                "shots_valid_zip": hashes["data/raw/shots_2024.zip"],
                "shots_test_zip": hashes["data/raw/shots_2025.zip"],
                "artifacts/shot_model.joblib": hashes["artifacts/shot_model.joblib"],
                "artifacts/metrics.json": hashes["artifacts/metrics.json"],
                "analysis/compare_features.py": hashes["analysis/compare_features.py"],
                "src/nhl_shot_quality/data.py": hashes["src/nhl_shot_quality/data.py"],
                "src/nhl_shot_quality/modeling.py": hashes["src/nhl_shot_quality/modeling.py"],
            }
        },
    }
    eval_path = tmp_path / "artifacts/model_evaluation_2025.json"
    eval_path.write_text(json.dumps(eval_payload), encoding="utf-8")

    manifest = prov.build_manifest(tmp_path)
    manifest_bytes = prov._canonical_manifest_bytes(manifest)
    manifest_path = tmp_path / "demo_manifest.json"
    manifest_path.write_bytes(manifest_bytes)
    anchor = hashlib.sha256(manifest_bytes).hexdigest()
    return tmp_path, manifest_path, anchor


def test_offline_stage_succeeds_with_restrictive_perms(tmp_path: Path):
    fake_repo, manifest_path, anchor = _setup_fake_repo(tmp_path)
    target = fake_repo / "demo_api" / "artifacts"
    written = prov.stage_local_artifacts(
        repo_root=fake_repo,
        manifest_path=manifest_path,
        target_dir=target,
        expected_anchor=anchor,
    )
    assert sorted(p.name for p in written) == ["model_evaluation_2025.json", "xg_model.joblib"]
    assert stat.S_IMODE(target.stat().st_mode) == 0o700
    for p in written:
        assert stat.S_IMODE(p.stat().st_mode) == 0o600


def test_offline_stage_fails_closed_if_zip_changes(tmp_path: Path):
    fake_repo, manifest_path, anchor = _setup_fake_repo(tmp_path)
    (fake_repo / "data/raw/shots_2024.zip").write_bytes(b"TAMPERED")
    with pytest.raises(prov.ProvisionError, match="shots_valid_zip|shots_2024.zip"):
        prov.stage_local_artifacts(
            repo_root=fake_repo,
            manifest_path=manifest_path,
            target_dir=fake_repo / "demo_api" / "artifacts",
            expected_anchor=anchor,
        )


def test_offline_stage_rejects_symlink_and_unscoped_target(tmp_path: Path):
    fake_repo, manifest_path, anchor = _setup_fake_repo(tmp_path)
    outside = tmp_path / "outside_dir"
    outside.mkdir()
    target = fake_repo / "demo_api" / "artifacts"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.symlink_to(outside)
    with pytest.raises(prov.ProvisionError, match="symlink"):
        prov.stage_local_artifacts(
            repo_root=fake_repo,
            manifest_path=manifest_path,
            target_dir=target,
            expected_anchor=anchor,
        )
    target.unlink()

    with pytest.raises(prov.ProvisionError, match="outside scoped"):
        prov.stage_local_artifacts(
            repo_root=fake_repo,
            manifest_path=manifest_path,
            target_dir=outside,
            expected_anchor=anchor,
            allow_custom_target=False,
        )


def test_generate_manifest_refuses_arbitrary_path_and_existing_file(capsys):
    # Passing a positional path after --generate-manifest must fail argparse (no arbitrary writes).
    with pytest.raises(SystemExit):
        prov.main(["--generate-manifest", "/tmp/evil_manifest.json"])

    # Existing canonical demo_api/demo_manifest.json must never be overwritten.
    assert prov.DEFAULT_MANIFEST_PATH.is_file()
    rc = prov.main(["--generate-manifest"])
    assert rc == 1
    assert "overwrite" in capsys.readouterr().err.lower()


def test_offline_stage_rejects_parent_symlink_even_when_target_exists(tmp_path: Path):
    fake_repo, manifest_path, anchor = _setup_fake_repo(tmp_path)
    real_parent = tmp_path / "real_demo_api"
    real_artifacts = real_parent / "artifacts"
    real_artifacts.mkdir(parents=True)

    symlink_parent = fake_repo / "demo_api"
    symlink_parent.symlink_to(real_parent)
    target = symlink_parent / "artifacts"
    assert target.exists() and target.is_dir()

    with pytest.raises(prov.ProvisionError, match="symlink"):
        prov.stage_local_artifacts(
            repo_root=fake_repo,
            manifest_path=manifest_path,
            target_dir=target,
            expected_anchor=anchor,
        )


def test_blob_source_is_disabled_stub(capsys):
    rc = prov.main(["--source", "blob"])
    assert rc == 2
    err = capsys.readouterr().err
    assert "disabled" in err.lower()
