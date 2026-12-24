"""Tests for offline xG benchmark evaluator and read-only /evaluation/benchmark API."""

from __future__ import annotations

import csv
import io
import json
import math
from pathlib import Path
import zipfile

from fastapi import FastAPI
from fastapi.testclient import TestClient
import joblib
import numpy as np
import pandas as pd
import pytest

from backend.evaluation import router as evaluation_router
from nhl_shot_quality.evaluate_benchmark import (
    EVALUATION_SCHEMA_VERSION,
    compute_calibration_bins,
    compute_game_cluster_bootstrap,
    compute_high_xg_slices,
    compute_model_metrics,
    run_benchmark,
)
from nhl_shot_quality.modeling import build_model

CSV_COLS = [
    "season",
    "game_id",
    "id",
    "event",
    "goal",
    "shotOnEmptyNet",
    "shotDistance",
    "shotAngle",
    "shotRebound",
    "shotRush",
    "shotType",
    "xGoal",
]


def _write_eval_zip(path: Path, rows: list[dict[str, str]]) -> None:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=CSV_COLS)
    writer.writeheader()
    for r in rows:
        full = {c: "" for c in CSV_COLS}
        full.update(r)
        writer.writerow(full)
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr(path.stem + ".csv", buf.getvalue())


def _fit_tiny_model(path: Path) -> None:
    df = pd.DataFrame({
        "shotDistance": [10.0, 15.0, 35.0, 50.0, 12.0, 45.0],
        "shotAngle": [5.0, 15.0, 30.0, 45.0, 10.0, 50.0],
        "shotRebound": [1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
        "shotRush": [0.0, 1.0, 0.0, 0.0, 0.0, 0.0],
        "shotType": ["WRIST", "SNAP", "SLAP", "WRIST", "BACK", "UNKNOWN"],
        "distanceSquared": [100.0, 225.0, 1225.0, 2500.0, 144.0, 2025.0],
    })
    y = np.array([1, 1, 0, 0, 1, 0])
    pipe = build_model(contextual=True, include_distance_squared=True)
    pipe.fit(df, y)
    joblib.dump(pipe, path)


def test_exact_log_loss_handles_zero_and_one_without_clipping():
    labels = np.array([1, 0, 1], dtype=np.uint8)
    probs = np.array([0.0, 0.2, 0.8], dtype=np.float64)
    metrics = compute_model_metrics(labels, probs)
    assert metrics["log_loss"] is None
    assert metrics["log_loss_undefined_reason"] == "infinite_log_loss_impossible_outcome"
    assert metrics["infinite_log_loss_count"] == 1
    assert metrics["brier_score"] is not None

    probs_one = np.array([0.9, 1.0, 0.8], dtype=np.float64)
    metrics_one = compute_model_metrics(labels, probs_one)
    assert metrics_one["log_loss"] is None
    assert metrics_one["infinite_log_loss_count"] == 1


def test_tie_aware_auc_bins_sum_and_high_xg_thresholds():
    labels = np.array([0, 1, 0, 1], dtype=np.uint8)
    # All tied predictions -> ROC-AUC must be exactly 0.5
    probs = np.array([0.1, 0.1, 0.1, 0.1], dtype=np.float64)
    m = compute_model_metrics(labels, probs)
    assert math.isclose(m["roc_auc"], 0.5)

    bins = compute_calibration_bins(labels, probs)
    assert sum(b["count"] for b in bins) == 4
    empty_bin = bins[0]
    assert empty_bin["count"] == 0
    assert empty_bin["mean_predicted"] is None
    assert empty_bin["observed_goal_rate"] is None

    # Exact boundary behavior: [e_i, e_{i+1}) except final [0.70, 1.0] inclusive
    edge_probs = np.array([0.0, 0.02, 0.70, 1.0], dtype=np.float64)
    edge_bins = compute_calibration_bins(labels, edge_probs)
    assert edge_bins[0]["count"] == 1  # 0.0 in [0.0, 0.02)
    assert edge_bins[1]["count"] == 1  # 0.02 in [0.02, 0.05)
    assert edge_bins[9]["count"] == 2  # 0.70 and 1.0 in [0.70, 1.0]
    assert sum(b["count"] for b in edge_bins) == 4

    # High-xG thresholds
    hi_probs = np.array([0.05, 0.35, 0.55, 0.75], dtype=np.float64)
    hi = compute_high_xg_slices(labels, hi_probs)
    assert [h["count"] for h in hi] == [3, 2, 1]


def test_game_cluster_bootstrap_is_reproducible_and_ratio_of_sums():
    labels = np.array([1, 0, 1, 0, 0, 1], dtype=np.uint8)
    p_lab = np.array([0.6, 0.2, 0.7, 0.3, 0.4, 0.5], dtype=np.float64)
    p_mp = np.array([0.7, 0.1, 0.6, 0.2, 0.3, 0.6], dtype=np.float64)
    games = np.array([100, 100, 100, 200, 200, 300], dtype=np.int32)
    b1 = compute_game_cluster_bootstrap(labels, p_lab, p_mp, games, replicates=200, seed=42)
    b2 = compute_game_cluster_bootstrap(labels, p_lab, p_mp, games, replicates=200, seed=42)
    assert b1 == b2
    assert b1["n_games"] == 3
    assert b1["method"] == "game_cluster_percentile_ratio_of_sums"
    assert b1["brier_lab_minus_moneypuck"]["ci95_low"] <= b1["brier_lab_minus_moneypuck"]["ci95_high"]


def test_run_benchmark_and_api_freshness_guards(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    raw_dir = tmp_path / "raw"
    raw_dir.mkdir()
    model_path = tmp_path / "xg_model.joblib"
    out_json = tmp_path / "eval.json"
    out_csv = tmp_path / "preds.csv"
    _fit_tiny_model(model_path)

    _write_eval_zip(
        raw_dir / "shots_2023.zip",
        [
            {"season": "2023", "game_id": "1", "id": "1", "event": "GOAL", "goal": "1", "shotOnEmptyNet": "0", "shotDistance": "12", "shotAngle": "5", "shotRebound": "1", "shotRush": "0", "shotType": "WRIST", "xGoal": "0.2"},
            {"season": "2023", "game_id": "1", "id": "2", "event": "SHOT", "goal": "0", "shotOnEmptyNet": "0", "shotDistance": "40", "shotAngle": "30", "shotRebound": "0", "shotRush": "0", "shotType": "SLAP", "xGoal": "0.03"},
            {"season": "2023", "game_id": "1", "id": "3", "event": "GOAL", "goal": "1", "shotOnEmptyNet": "1", "shotDistance": "20", "shotAngle": "10", "shotRebound": "0", "shotRush": "0", "shotType": "WRIST", "xGoal": "0.6"},
        ],
    )
    _write_eval_zip(
        raw_dir / "shots_2025.zip",
        [
            {"season": "2025", "game_id": "10", "id": "1", "event": "GOAL", "goal": "1", "shotOnEmptyNet": "0", "shotDistance": "10", "shotAngle": "-8", "shotRebound": "", "shotRush": "", "shotType": "", "xGoal": "0.35"},
            {"season": "2025", "game_id": "10", "id": "2", "event": "MISS", "goal": "0", "shotOnEmptyNet": "0", "shotDistance": "48", "shotAngle": "40", "shotRebound": "0", "shotRush": "0", "shotType": "WRIST", "xGoal": "0.02"},
            {"season": "2025", "game_id": "10", "id": "3", "event": "SHOT", "goal": "0", "shotOnEmptyNet": "1", "shotDistance": "50", "shotAngle": "20", "shotRebound": "0", "shotRush": "0", "shotType": "WRIST", "xGoal": "0.01"},
            {"season": "2025", "game_id": "11", "id": "1", "event": "SHOT", "goal": "0", "shotOnEmptyNet": "0", "shotDistance": "25", "shotAngle": "15", "shotRebound": "0", "shotRush": "0", "shotType": "SNAP", "xGoal": "1.5"},  # invalid xGoal
        ],
    )

    payload = run_benchmark(
        model_path=model_path,
        raw_dir=raw_dir,
        output_json=out_json,
        predictions_csv=out_csv,
        bootstrap_replicates=50,
        bootstrap_seed=7,
    )
    assert payload["training_prior_2023"]["eligible_rows"] == 2
    assert payload["training_prior_2023"]["constant_prior"] == 0.5
    assert payload["coverage"]["raw_rows"] == 4
    assert payload["coverage"]["excluded_empty_net"] == 1
    assert payload["coverage"]["excluded_missing_or_invalid_moneypuck_xg"] == 1
    assert payload["coverage"]["evaluated_intersection"] == 2
    assert payload["coverage"]["imputed_shot_rebound_blank"] == 1
    assert payload["coverage"]["imputed_shot_rush_blank"] == 1
    assert payload["coverage"]["blank_shot_type_mapped_unknown"] == 1
    assert payload["calibration"]["bin_edge_convention"].startswith("Left-closed")
    assert set(payload["paired_differences"]["lab_minus_moneypuck"].keys()) == {
        "brier_score",
        "log_loss",
        "roc_auc",
        "mean_predicted",
        "actual_goal_rate",
        "predicted_goals",
        "actual_goals",
        "predicted_minus_actual",
    }
    assert payload["metrics"]["lab"]["min_predicted"] is not None
    assert payload["metrics"]["lab"]["max_predicted"] is not None
    assert out_csv.is_file()
    with out_csv.open() as fh:
        csv_row = next(csv.DictReader(fh))
        assert float(csv_row["p_constant"]) == 0.5

    # API tests: missing -> 503, valid -> 200, stale/malformed/untrusted split -> 409
    monkeypatch.setenv("EVAL_MODEL_PATH", str(model_path))
    monkeypatch.setenv("EVAL_RAW_DIR", str(raw_dir))
    monkeypatch.setenv("EVAL_ARTIFACT_PATH", str(tmp_path / "missing.json"))
    eval_app = FastAPI()
    eval_app.include_router(evaluation_router)
    client = TestClient(eval_app)
    assert client.get("/evaluation/benchmark").status_code == 503

    monkeypatch.setenv("EVAL_ARTIFACT_PATH", str(out_json))
    ok = client.get("/evaluation/benchmark")
    assert ok.status_code == 200
    assert ok.json()["evaluation_schema_version"] == EVALUATION_SCHEMA_VERSION

    # Corrupt train zip SHA inside JSON -> 409 stale
    stale = json.loads(out_json.read_text())
    stale["provenance"]["hashes"]["shots_train_zip"] = "deadbeef"
    out_json.write_text(json.dumps(stale))
    assert client.get("/evaluation/benchmark").status_code == 409

    # Untrusted split season in JSON -> 409 (never used as file path)
    untrusted = json.loads(out_json.read_text())
    untrusted["provenance"]["hashes"]["shots_train_zip"] = payload["provenance"]["hashes"]["shots_train_zip"]
    untrusted["provenance"]["split"]["train_season"] = "../../etc/passwd"
    out_json.write_text(json.dumps(untrusted))
    assert client.get("/evaluation/benchmark").status_code == 409

    # Malformed missing metrics shape -> 409
    bad_shape = json.loads(out_json.read_text())
    bad_shape["provenance"]["split"]["train_season"] = 2023
    del bad_shape["metrics"]["lab"]
    out_json.write_text(json.dumps(bad_shape))
    assert client.get("/evaluation/benchmark").status_code == 409

    # Wrong schema version -> 409
    bad_ver = json.loads(json.dumps(payload))
    bad_ver["evaluation_schema_version"] = "999"
    out_json.write_text(json.dumps(bad_ver))
    assert client.get("/evaluation/benchmark").status_code == 409


def test_run_benchmark_guards_distinct_splits_collisions_and_nonpositive_ids(tmp_path: Path):
    raw_dir = tmp_path / "raw_guards"
    raw_dir.mkdir()
    model_path = tmp_path / "xg_model.joblib"
    _fit_tiny_model(model_path)

    with pytest.raises(ValueError, match="must be distinct"):
        run_benchmark(
            model_path=model_path,
            raw_dir=raw_dir,
            output_json=tmp_path / "out.json",
            train_season=2023,
            valid_season=2023,
            test_season=2025,
        )

    with pytest.raises(ValueError, match="collides with protected input"):
        run_benchmark(model_path=model_path, raw_dir=raw_dir, output_json=model_path)

    _write_eval_zip(
        raw_dir / "shots_2023.zip",
        [{"season": "2023", "game_id": "0", "id": "1", "event": "GOAL", "goal": "1", "shotOnEmptyNet": "0", "shotDistance": "10", "shotAngle": "5", "shotRebound": "0", "shotRush": "0", "shotType": "WRIST", "xGoal": "0.2"}],
    )
    _write_eval_zip(raw_dir / "shots_2025.zip", [])
    with pytest.raises(ValueError, match="positive integer"):
        run_benchmark(model_path=model_path, raw_dir=raw_dir, output_json=tmp_path / "out.json")


def test_run_benchmark_rejects_duplicate_key_and_goal_mismatch(tmp_path: Path):
    raw_dir = tmp_path / "raw_bad"
    raw_dir.mkdir()
    model_path = tmp_path / "xg_model.joblib"
    _fit_tiny_model(model_path)

    _write_eval_zip(
        raw_dir / "shots_2023.zip",
        [
            {"season": "2023", "game_id": "1", "id": "1", "event": "GOAL", "goal": "0", "shotOnEmptyNet": "0", "shotDistance": "10", "shotAngle": "5", "shotRebound": "0", "shotRush": "0", "shotType": "WRIST", "xGoal": "0.2"},
        ],
    )
    _write_eval_zip(raw_dir / "shots_2025.zip", [])
    with pytest.raises(ValueError, match="disagrees with goal"):
        run_benchmark(model_path=model_path, raw_dir=raw_dir, output_json=tmp_path / "out.json")

    _write_eval_zip(
        raw_dir / "shots_2023.zip",
        [
            {"season": "2023", "game_id": "1", "id": "1", "event": "GOAL", "goal": "1", "shotOnEmptyNet": "0", "shotDistance": "10", "shotAngle": "5", "shotRebound": "0", "shotRush": "0", "shotType": "WRIST", "xGoal": "0.2"},
            {"season": "2023", "game_id": "1", "id": "1", "event": "SHOT", "goal": "0", "shotOnEmptyNet": "0", "shotDistance": "20", "shotAngle": "10", "shotRebound": "0", "shotRush": "0", "shotType": "WRIST", "xGoal": "0.1"},
        ],
    )
    with pytest.raises(ValueError, match="duplicate composite key"):
        run_benchmark(model_path=model_path, raw_dir=raw_dir, output_json=tmp_path / "out.json")
