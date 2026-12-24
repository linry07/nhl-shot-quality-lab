#!/usr/bin/env python3
"""Offline verification and secure local staging for the Vercel demo API.

Clearly separates offline validation (requiring the original model, aggregate
benchmark JSON, and all 3 raw MoneyPuck ZIPs) from runtime verification inside
demo_api/nhl_demo/manifest.py (which never sees raw ZIPs or SQLite).

No cloud calls, no credentials, no uploads, and no modifications to data/raw/,
data/historical/, or artifacts/.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
DEMO_API_ROOT = REPO_ROOT / "demo_api"
DEFAULT_MANIFEST_PATH = DEMO_API_ROOT / "demo_manifest.json"
DEFAULT_STAGING_DIR = DEMO_API_ROOT / "artifacts"

MODEL_REL = "artifacts/xg_model.joblib"
EVAL_REL = "artifacts/model_evaluation_2025.json"
ZIP_RELS = (
    "data/raw/shots_2023.zip",
    "data/raw/shots_2024.zip",
    "data/raw/shots_2025.zip",
)
DOCUMENTED_EXTRA_RELS = (
    "artifacts/shot_model.joblib",
    "artifacts/metrics.json",
    "analysis/compare_features.py",
    "src/nhl_shot_quality/data.py",
    "src/nhl_shot_quality/modeling.py",
)

PROVENANCE_TO_REL = (
    ("xg_model_joblib", MODEL_REL),
    ("shots_train_zip", "data/raw/shots_2023.zip"),
    ("shots_valid_zip", "data/raw/shots_2024.zip"),
    ("shots_test_zip", "data/raw/shots_2025.zip"),
    ("artifacts/shot_model.joblib", "artifacts/shot_model.joblib"),
    ("artifacts/metrics.json", "artifacts/metrics.json"),
    ("analysis/compare_features.py", "analysis/compare_features.py"),
    ("src/nhl_shot_quality/data.py", "src/nhl_shot_quality/data.py"),
    ("src/nhl_shot_quality/modeling.py", "src/nhl_shot_quality/modeling.py"),
)

MANIFEST_SCHEMA_VERSION = 1
EVALUATION_SCHEMA_VERSION = "1"
RUNTIME_MAP = (
    ("xg_model.joblib", MODEL_REL),
    ("model_evaluation_2025.json", EVAL_REL),
)
_SHA256_RE = re.compile(r"^[0-9a-f]{64}$")


class ProvisionError(RuntimeError):
    """Fail-closed provisioning error."""


def _sha256_and_size(path: Path) -> tuple[str, int]:
    if path.is_symlink():
        raise ProvisionError(f"Refusing to read symlink: {path}")
    if not path.is_file():
        raise ProvisionError(f"Required file missing: {path}")
    digest = hashlib.sha256()
    size = 0
    with path.open("rb") as fh:
        while chunk := fh.read(1024 * 1024):
            size += len(chunk)
            digest.update(chunk)
    if size <= 0:
        raise ProvisionError(f"Required file is empty: {path}")
    return digest.hexdigest(), size


def _canonical_manifest_bytes(manifest: dict[str, Any]) -> bytes:
    return (
        json.dumps(manifest, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
        + "\n"
    ).encode("utf-8")


def _load_pinned_anchor() -> str:
    anchor_file = DEMO_API_ROOT / "nhl_demo" / "trust_anchor.py"
    if anchor_file.is_symlink() or not anchor_file.is_file():
        raise ProvisionError("Immutable trust anchor file missing or symlinked.")
    text = anchor_file.read_text(encoding="utf-8")
    match = re.search(r'^PINNED_MANIFEST_SHA256\s*=\s*"([0-9a-f]{64})"\s*$', text, re.MULTILINE)
    if not match:
        raise ProvisionError("PINNED_MANIFEST_SHA256 is not validly pinned.")
    return match.group(1)


def _reject_nonfinite(token: str) -> Any:
    raise ProvisionError(f"Non-finite JSON token not allowed: {token}")


def _verify_eval_provenance(repo_root: Path, actual_hashes: dict[str, tuple[str, int]]) -> dict[str, Any]:
    eval_path = repo_root / EVAL_REL
    raw_bytes = eval_path.read_bytes()
    payload = json.loads(raw_bytes.decode("utf-8", errors="strict"), parse_constant=_reject_nonfinite)
    if not isinstance(payload, dict):
        raise ProvisionError("Evaluation JSON root must be an object.")
    version = payload.get("evaluation_schema_version")
    if not isinstance(version, str) or version != EVALUATION_SCHEMA_VERSION:
        raise ProvisionError(
            f"Evaluation schema version mismatch: got {version!r}, expected {EVALUATION_SCHEMA_VERSION!r}."
        )
    prov = payload.get("provenance")
    if not isinstance(prov, dict) or not isinstance(prov.get("hashes"), dict):
        raise ProvisionError("Evaluation JSON missing provenance.hashes.")
    recorded = prov["hashes"]
    for rec_key, rel_path in PROVENANCE_TO_REL:
        if rel_path not in actual_hashes:
            raise ProvisionError(f"Missing actual hash for {rel_path}.")
        expected_digest = actual_hashes[rel_path][0]
        if recorded.get(rec_key) != expected_digest:
            raise ProvisionError(
                f"Benchmark provenance hash mismatch for {rec_key} ({rel_path})."
            )
    return payload


def _collect_actual_offline_hashes(repo_root: Path) -> dict[str, tuple[str, int]]:
    all_rels = (MODEL_REL, EVAL_REL, *ZIP_RELS, *DOCUMENTED_EXTRA_RELS)
    hashes: dict[str, tuple[str, int]] = {}
    for rel in all_rels:
        hashes[rel] = _sha256_and_size(repo_root / rel)
    return hashes


def build_manifest(repo_root: Path) -> dict[str, Any]:
    actual = _collect_actual_offline_hashes(repo_root)
    _verify_eval_provenance(repo_root, actual)
    return {
        "manifest_schema_version": MANIFEST_SCHEMA_VERSION,
        "evaluation_schema_version": EVALUATION_SCHEMA_VERSION,
        "runtime_files": {
            dst: {"sha256": actual[src][0], "size_bytes": actual[src][1]}
            for dst, src in RUNTIME_MAP
        },
        "offline_inputs": {
            rel: {"sha256": digest, "size_bytes": size}
            for rel, (digest, size) in sorted(actual.items())
        },
    }


def verify_offline(
    *,
    repo_root: Path,
    manifest_path: Path,
    expected_anchor: str,
) -> dict[str, Any]:
    if not _SHA256_RE.match(expected_anchor):
        raise ProvisionError("Trust anchor must be a 64-character lowercase hex SHA256.")
    if manifest_path.is_symlink() or not manifest_path.is_file():
        raise ProvisionError(f"Manifest missing or symlinked: {manifest_path}")

    manifest_bytes = manifest_path.read_bytes()
    actual_manifest_sha = hashlib.sha256(manifest_bytes).hexdigest()
    if actual_manifest_sha != expected_anchor:
        raise ProvisionError("Manifest SHA256 does not match immutable trust anchor.")

    manifest = json.loads(
        manifest_bytes.decode("utf-8", errors="strict"),
        parse_constant=_reject_nonfinite,
    )
    if not isinstance(manifest, dict) or _canonical_manifest_bytes(manifest) != manifest_bytes:
        raise ProvisionError("Manifest is not canonically formatted JSON.")
    if manifest.get("manifest_schema_version") != MANIFEST_SCHEMA_VERSION:
        raise ProvisionError("Unsupported manifest_schema_version.")
    if manifest.get("evaluation_schema_version") != EVALUATION_SCHEMA_VERSION:
        raise ProvisionError("Unsupported evaluation_schema_version.")

    actual = _collect_actual_offline_hashes(repo_root)
    _verify_eval_provenance(repo_root, actual)

    offline_inputs = manifest.get("offline_inputs")
    if not isinstance(offline_inputs, dict):
        raise ProvisionError("Manifest missing offline_inputs.")
    for rel, (digest, size) in actual.items():
        entry = offline_inputs.get(rel)
        if not isinstance(entry, dict) or entry.get("sha256") != digest or entry.get("size_bytes") != size:
            raise ProvisionError(f"Offline input mismatch against manifest: {rel}")

    runtime_files = manifest.get("runtime_files")
    if not isinstance(runtime_files, dict) or set(runtime_files.keys()) != {dst for dst, _ in RUNTIME_MAP}:
        raise ProvisionError("Manifest runtime_files must list exactly model and evaluation JSON.")
    for dst, src in RUNTIME_MAP:
        entry = runtime_files[dst]
        digest, size = actual[src]
        if not isinstance(entry, dict) or entry.get("sha256") != digest or entry.get("size_bytes") != size:
            raise ProvisionError(f"Runtime manifest entry mismatch for {dst}.")

    return manifest


def _assert_no_symlink_ancestors(path: Path, *, stop_at: Path) -> None:
    resolved_stop = stop_at.resolve()
    current = path
    while True:
        if current.is_symlink():
            raise ProvisionError(f"Refusing symlinked path component: {current}")
        if current == stop_at or (current.exists() and current.resolve() == resolved_stop):
            break
        parent = current.parent
        if parent == current:
            break
        current = parent


def _assert_safe_staging_dir(target_dir: Path, *, repo_root: Path, allow_custom: bool) -> None:
    _assert_no_symlink_ancestors(target_dir, stop_at=repo_root)
    resolved_target = target_dir.resolve()
    resolved_default = (repo_root / "demo_api" / "artifacts").resolve()

    if not allow_custom and resolved_target != resolved_default:
        raise ProvisionError("Refusing to write outside scoped demo_api/artifacts directory.")

    # Never target repo root or any protected directory.
    protected = {
        repo_root.resolve(),
        (repo_root / "artifacts").resolve(),
        (repo_root / "data").resolve(),
        (repo_root / "data" / "raw").resolve(),
        (repo_root / "data" / "historical").resolve(),
        (repo_root / "src").resolve(),
        (repo_root / "backend").resolve(),
        (repo_root / "frontend").resolve(),
        (repo_root / "demo_api").resolve(),
    }
    if resolved_target in protected:
        raise ProvisionError(f"Refusing to stage into protected directory: {resolved_target}")
    for p in (repo_root / "artifacts", repo_root / "data"):
        if p.resolve() in resolved_target.parents:
            raise ProvisionError(f"Refusing to stage inside protected directory: {resolved_target}")

    if target_dir.exists():
        if not target_dir.is_dir():
            raise ProvisionError(f"Staging target exists and is not a directory: {target_dir}")
        for child in target_dir.iterdir():
            if child.is_symlink():
                raise ProvisionError(f"Refusing to operate on staging dir containing symlink: {child}")
            if child.name not in {dst for dst, _ in RUNTIME_MAP}:
                raise ProvisionError(
                    f"Staging directory contains unexpected file ({child.name}); refusing destructive cleanup."
                )


def stage_local_artifacts(
    *,
    repo_root: Path,
    manifest_path: Path,
    target_dir: Path,
    expected_anchor: str,
    allow_custom_target: bool = False,
) -> list[Path]:
    manifest = verify_offline(
        repo_root=repo_root,
        manifest_path=manifest_path,
        expected_anchor=expected_anchor,
    )
    _assert_safe_staging_dir(target_dir, repo_root=repo_root, allow_custom=allow_custom_target)

    target_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(target_dir, 0o700)

    runtime_files = manifest["runtime_files"]
    written: list[Path] = []
    for dst_name, src_rel in RUNTIME_MAP:
        src_path = repo_root / src_rel
        if src_path.is_symlink():
            raise ProvisionError(f"Refusing to read symlink: {src_path}")
        # Read once and reverify bytes immediately before staging (eliminates TOCTOU).
        data = src_path.read_bytes()
        expected = runtime_files[dst_name]
        if len(data) != expected["size_bytes"] or hashlib.sha256(data).hexdigest() != expected["sha256"]:
            raise ProvisionError(f"Source file changed before staging: {src_rel}")

        dst_path = target_dir / dst_name
        if dst_path.is_symlink():
            raise ProvisionError(f"Refusing to overwrite symlink: {dst_path}")
        fd, tmp_name = tempfile.mkstemp(prefix=f".{dst_name}.", dir=target_dir)
        tmp_path = Path(tmp_name)
        try:
            os.fchmod(fd, 0o600)
            with os.fdopen(fd, "wb") as fh:
                fh.write(data)
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(tmp_path, dst_path)
            os.chmod(dst_path, 0o600)
            written.append(dst_path)
        except Exception:
            if tmp_path.exists():
                tmp_path.unlink(missing_ok=True)
            raise
    return written


def _handle_blob_stub() -> int:
    print(
        "ERROR: --source blob is a disabled future option. "
        "No Vercel Blob SDK, credentials, or cloud transfers are configured in this phase. "
        "See docs/VERCEL_DEMO_PLAN.md for the future private Blob build-time design.",
        file=sys.stderr,
    )
    return 2


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source",
        choices=("local", "blob"),
        default="local",
        help="Artifact source ('local' active; 'blob' disabled future stub).",
    )
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="Verify offline inputs and manifest anchor without writing files.",
    )
    parser.add_argument(
        "--generate-manifest",
        action="store_true",
        help="Create canonical demo_api/demo_manifest.json only if it does not already exist (no overwrites).",
    )
    parser.add_argument(
        "--manifest",
        type=Path,
        default=DEFAULT_MANIFEST_PATH,
        help="Path to canonical demo_manifest.json.",
    )
    parser.add_argument(
        "--target-dir",
        type=Path,
        default=DEFAULT_STAGING_DIR,
        help="Scoped staging directory (default: demo_api/artifacts).",
    )
    args = parser.parse_args(argv)

    if args.source == "blob":
        return _handle_blob_stub()

    try:
        if args.generate_manifest:
            out_path = DEFAULT_MANIFEST_PATH
            _assert_no_symlink_ancestors(out_path, stop_at=REPO_ROOT)
            if out_path.exists():
                raise ProvisionError(
                    f"Refusing to overwrite existing manifest: {out_path}"
                )
            manifest = build_manifest(REPO_ROOT)
            raw = _canonical_manifest_bytes(manifest)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            fd = os.open(out_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
            with os.fdopen(fd, "wb") as fh:
                fh.write(raw)
                fh.flush()
                os.fsync(fh.fileno())
            digest = hashlib.sha256(raw).hexdigest()
            print(f"Generated {out_path} ({len(raw)} bytes) sha256={digest}")
            return 0

        anchor = _load_pinned_anchor()
        if args.check_only:
            verify_offline(
                repo_root=REPO_ROOT,
                manifest_path=args.manifest,
                expected_anchor=anchor,
            )
            print("OK: offline inputs, benchmark provenance hashes, and manifest trust anchor verified.")
            return 0

        written = stage_local_artifacts(
            repo_root=REPO_ROOT,
            manifest_path=args.manifest,
            target_dir=args.target_dir,
            expected_anchor=anchor,
            allow_custom_target=False,
        )
        print(f"OK: staged {len(written)} verified runtime files into {args.target_dir} (dir 0700, files 0600).")
        return 0
    except ProvisionError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
