"""Offline reproducible xG benchmark: Lab xg_model.joblib vs MoneyPuck xGoal vs 2023 prior.

WSL 8 GB safe: streams raw MoneyPuck ZIP archives one at a time via stdlib
csv.DictReader, feeds narrow 2,500-row pandas batches into the saved sklearn
pipeline (never refits), and retains only compact 1D NumPy arrays.

Never modifies data/raw/, artifacts/xg_model.joblib, artifacts/shot_model.joblib,
artifacts/metrics.json, or any training module.
"""

from __future__ import annotations

import argparse
from collections import defaultdict
import csv
from datetime import datetime, timezone
import hashlib
import io
import json
import math
from pathlib import Path
from typing import Any
import zipfile

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score

EVALUATION_SCHEMA_VERSION = "1"
DEFAULT_RAW_DIR = Path("data/raw")
DEFAULT_MODEL_PATH = Path("artifacts/xg_model.joblib")
DEFAULT_OUTPUT_JSON = Path("artifacts/model_evaluation_2025.json")
DEFAULT_TRAIN_SEASON = 2023
DEFAULT_VALID_SEASON = 2024
DEFAULT_TEST_SEASON = 2025
DEFAULT_BATCH_SIZE = 2500
DEFAULT_BOOTSTRAP_REPLICATES = 2000
DEFAULT_BOOTSTRAP_SEED = 20261223
DEFAULT_BOOTSTRAP_CHUNK = 250

EVENTS = frozenset({"GOAL", "SHOT", "MISS"})
CALIBRATION_EDGES = (0.0, 0.02, 0.05, 0.08, 0.12, 0.18, 0.25, 0.35, 0.50, 0.70, 1.0)
HIGH_XG_THRESHOLDS = (0.30, 0.50, 0.70)

REQUIRED_EVAL_COLUMNS = frozenset({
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
})

MODEL_INPUT_COLUMNS = (
    "shotDistance",
    "shotAngle",
    "shotRebound",
    "shotRush",
    "shotType",
    "distanceSquared",
)


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        while chunk := fh.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def _parse_strict_int(raw: str | None, field: str, line_no: int) -> int:
    if raw is None or raw.strip() == "":
        raise ValueError(f"Line {line_no}: missing required integer field {field!r}")
    try:
        val = float(raw.strip())
    except ValueError as exc:
        raise ValueError(f"Line {line_no}: invalid integer {field!r}={raw!r}") from exc
    if not math.isfinite(val) or not val.is_integer():
        raise ValueError(f"Line {line_no}: non-integer {field!r}={raw!r}")
    return int(val)


def _parse_strict_positive_int(raw: str | None, field: str, line_no: int) -> int:
    val = _parse_strict_int(raw, field, line_no)
    if val <= 0:
        raise ValueError(f"Line {line_no}: expected positive integer for {field!r}, got {val}")
    return val


def _assert_no_output_collision(
    targets: list[tuple[str, Path]],
    protected: list[tuple[str, Path]],
) -> None:
    resolved_protected = {name: p.resolve() for name, p in protected}
    resolved_targets: list[tuple[str, Path]] = []
    for tname, tpath in targets:
        rp = tpath.resolve()
        for pname, pp in resolved_protected.items():
            if rp == pp:
                raise ValueError(
                    f"Output {tname} ({tpath}) collides with protected input {pname} ({pp})"
                )
        for prev_name, prev_path in resolved_targets:
            if rp == prev_path:
                raise ValueError(
                    f"Output {tname} ({tpath}) collides with output {prev_name} ({prev_path})"
                )
        resolved_targets.append((tname, rp))


def _parse_strict_flag(raw: str | None, field: str, line_no: int) -> int:
    val = _parse_strict_int(raw, field, line_no)
    if val not in (0, 1):
        raise ValueError(f"Line {line_no}: expected binary 0/1 for {field!r}, got {raw!r}")
    return val


def _parse_optional_binary(raw: str | None, field: str, line_no: int) -> float:
    """Allow blank/missing rebound or rush for pipeline median imputation; reject non-binary."""
    if raw is None or raw.strip() == "":
        return float("nan")
    try:
        val = float(raw.strip())
    except ValueError as exc:
        raise ValueError(f"Line {line_no}: invalid numeric {field!r}={raw!r}") from exc
    if not math.isfinite(val):
        raise ValueError(f"Line {line_no}: non-finite {field!r}={raw!r}")
    if val not in (0.0, 1.0):
        raise ValueError(f"Line {line_no}: expected binary 0/1 or blank for {field!r}, got {raw!r}")
    return val


def _parse_optional_float(raw: str | None) -> float | None:
    if raw is None or raw.strip() == "":
        return None
    try:
        val = float(raw.strip())
    except ValueError:
        return None
    if not math.isfinite(val):
        return None
    return val


def _normalize_shot_type(raw: str | None) -> tuple[str, bool]:
    if raw is None:
        return "UNKNOWN", True
    text = raw.strip().upper()
    if text == "":
        return "UNKNOWN", True
    return text, False


def _open_single_csv(zip_path: Path):
    if not zip_path.is_file():
        raise FileNotFoundError(f"Missing raw archive: {zip_path}")
    zf = zipfile.ZipFile(zip_path)
    candidates = [n for n in zf.namelist() if n.lower().endswith(".csv")]
    if len(candidates) != 1:
        zf.close()
        raise ValueError(f"Expected exactly one CSV in {zip_path}; found {candidates}")
    return zf, candidates[0]


def _extract_model_metadata(model_path: Path) -> tuple[Any, int, dict[str, Any]]:
    """Read-only joblib load + attribute inspection (never calls fit or dump)."""
    loaded = joblib.load(model_path)
    if isinstance(loaded, dict) and "model" in loaded:
        pipeline = loaded["model"]
        wrapper = "dict"
    else:
        pipeline = loaded
        wrapper = type(pipeline).__name__

    if not hasattr(pipeline, "predict_proba") or not hasattr(pipeline, "named_steps"):
        raise ValueError(f"Expected sklearn Pipeline with predict_proba in {model_path}")

    clf = pipeline.named_steps["model"]
    classes = [int(c) for c in clf.classes_.tolist()]
    if 1 not in classes:
        raise ValueError(f"Positive class 1 missing from model classes_: {classes}")
    pos_idx = classes.index(1)

    pre = pipeline.named_steps["preprocess"]
    transformers_info: dict[str, Any] = {}
    for name, trans, cols in pre.transformers_:
        if name == "numeric":
            imp = trans.named_steps["imputer"]
            sc = trans.named_steps["scale"]
            transformers_info["numeric"] = {
                "columns": list(cols),
                "imputer_strategy": imp.strategy,
                "imputer_statistics": [float(v) for v in imp.statistics_.tolist()],
                "scaler_mean": [float(v) for v in sc.mean_.tolist()],
                "scaler_scale": [float(v) for v in sc.scale_.tolist()],
            }
        elif name == "categorical":
            transformers_info["categorical"] = {
                "columns": list(cols),
                "handle_unknown": trans.handle_unknown,
                "categories": [list(cat.tolist()) for cat in trans.categories_],
            }

    meta = {
        "model_path": str(model_path),
        "model_sha256": sha256_file(model_path),
        "model_wrapper": wrapper,
        "classifier": type(clf).__name__,
        "classes": classes,
        "positive_class_index": pos_idx,
        "feature_names_in": [str(c) for c in getattr(pre, "feature_names_in_", [])],
        "required_eval_inputs": list(MODEL_INPUT_COLUMNS),
        "intercept": [float(v) for v in clf.intercept_.tolist()],
        "n_transformed_features": int(clf.coef_.shape[1]),
        "transformers": transformers_info,
    }
    return pipeline, pos_idx, meta


def compute_train_prior(zip_path: Path, expected_season: int) -> dict[str, Any]:
    """Stream training season archive to compute eligible non-EN constant prior."""
    raw_rows = 0
    excluded_event = 0
    excluded_empty_net = 0
    excluded_geom = 0
    eligible_rows = 0
    eligible_goals = 0
    seen_keys: set[tuple[int, int, int]] = set()
    games: set[int] = set()

    zf, csv_name = _open_single_csv(zip_path)
    try:
        with zf.open(csv_name) as raw_stream, io.TextIOWrapper(
            raw_stream, encoding="utf-8-sig", newline=""
        ) as txt:
            reader = csv.DictReader(txt)
            if reader.fieldnames is None:
                raise ValueError(f"{zip_path} ({csv_name}) missing CSV header")
            missing = sorted(
                {"season", "game_id", "id", "event", "goal", "shotOnEmptyNet", "shotDistance", "shotAngle"}
                - set(reader.fieldnames)
            )
            if missing:
                raise ValueError(f"{zip_path} missing columns: {missing}")

            for line_no, row in enumerate(reader, start=2):
                raw_rows += 1
                season = _parse_strict_int(row["season"], "season", line_no)
                if season != expected_season:
                    raise ValueError(
                        f"Line {line_no}: expected season {expected_season}, got {season}"
                    )
                game_id = _parse_strict_positive_int(row["game_id"], "game_id", line_no)
                event_id = _parse_strict_positive_int(row["id"], "id", line_no)
                key = (season, game_id, event_id)
                if key in seen_keys:
                    raise ValueError(f"Line {line_no}: duplicate composite key {key}")
                seen_keys.add(key)

                event = (row["event"] or "").strip().upper()
                if event not in EVENTS:
                    excluded_event += 1
                    continue

                goal_flag = _parse_strict_flag(row["goal"], "goal", line_no)
                event_goal = 1 if event == "GOAL" else 0
                if event_goal != goal_flag:
                    raise ValueError(
                        f"Line {line_no}: event={event!r} disagrees with goal={goal_flag}"
                    )

                en_flag = _parse_strict_flag(row["shotOnEmptyNet"], "shotOnEmptyNet", line_no)
                if en_flag != 0:
                    excluded_empty_net += 1
                    continue

                dist = _parse_optional_float(row["shotDistance"])
                ang = _parse_optional_float(row["shotAngle"])
                if dist is None or ang is None:
                    excluded_geom += 1
                    continue
                ang_abs = abs(ang)
                if not (0.0 <= dist <= 200.0 and 0.0 <= ang_abs <= 180.0):
                    excluded_geom += 1
                    continue

                eligible_rows += 1
                eligible_goals += event_goal
                games.add(game_id)
    finally:
        zf.close()

    if eligible_rows == 0:
        raise ValueError(f"No eligible rows found in training archive {zip_path}")

    return {
        "season": expected_season,
        "source_zip": zip_path.name,
        "source_sha256": sha256_file(zip_path),
        "raw_rows": raw_rows,
        "excluded_event": excluded_event,
        "excluded_empty_net": excluded_empty_net,
        "excluded_missing_or_invalid_geom": excluded_geom,
        "eligible_rows": eligible_rows,
        "eligible_goals": eligible_goals,
        "distinct_games": len(games),
        "constant_prior": eligible_goals / eligible_rows,
    }


def _exact_log_loss(labels: np.ndarray, probs: np.ndarray) -> dict[str, Any]:
    """Exact natural-log loss with zero silent epsilon clipping."""
    n = int(labels.size)
    if n == 0:
        return {
            "log_loss": None,
            "undefined_reason": "empty_sample",
            "infinite_log_loss_count": 0,
        }
    bad_zero = (labels == 1) & (probs == 0.0)
    bad_one = (labels == 0) & (probs == 1.0)
    inf_count = int(np.sum(bad_zero | bad_one))
    if inf_count > 0:
        return {
            "log_loss": None,
            "undefined_reason": "infinite_log_loss_impossible_outcome",
            "infinite_log_loss_count": inf_count,
        }
    losses = np.zeros(n, dtype=np.float64)
    pos = labels == 1
    neg = ~pos
    if np.any(pos):
        losses[pos] = -np.log(probs[pos])
    if np.any(neg):
        losses[neg] = -np.log(1.0 - probs[neg])
    return {
        "log_loss": float(np.mean(losses)),
        "undefined_reason": None,
        "infinite_log_loss_count": 0,
    }


def compute_model_metrics(labels: np.ndarray, probs: np.ndarray) -> dict[str, Any]:
    n = int(labels.size)
    if n == 0:
        return {
            "n": 0,
            "brier_score": None,
            "log_loss": None,
            "log_loss_undefined_reason": "empty_sample",
            "infinite_log_loss_count": 0,
            "roc_auc": None,
            "mean_predicted": None,
            "min_predicted": None,
            "max_predicted": None,
            "actual_goal_rate": None,
            "predicted_goals": None,
            "actual_goals": 0,
            "predicted_minus_actual": None,
        }
    y = labels.astype(np.float64)
    brier = float(np.mean((probs - y) ** 2))
    ll = _exact_log_loss(labels, probs)
    unique_y = np.unique(labels)
    roc_auc = float(roc_auc_score(labels, probs)) if unique_y.size == 2 else None
    mean_pred = float(np.mean(probs))
    min_pred = float(np.min(probs))
    max_pred = float(np.max(probs))
    actual_rate = float(np.mean(y))
    pred_goals = float(np.sum(probs))
    actual_goals = int(np.sum(labels))
    return {
        "n": n,
        "brier_score": brier,
        "log_loss": ll["log_loss"],
        "log_loss_undefined_reason": ll["undefined_reason"],
        "infinite_log_loss_count": ll["infinite_log_loss_count"],
        "roc_auc": roc_auc,
        "mean_predicted": mean_pred,
        "min_predicted": min_pred,
        "max_predicted": max_pred,
        "actual_goal_rate": actual_rate,
        "predicted_goals": pred_goals,
        "actual_goals": actual_goals,
        "predicted_minus_actual": pred_goals - actual_goals,
    }


def _direction_label(delta: float | None, tol: float = 1e-12) -> str | None:
    if delta is None or not math.isfinite(delta):
        return None
    if abs(delta) <= tol:
        return "equal"
    return "higher" if delta > 0 else "lower"


def compute_paired_diff(
    metric_a: float | None,
    metric_b: float | None,
) -> dict[str, Any]:
    if metric_a is None or metric_b is None:
        return {"signed_diff": None, "abs_diff": None, "direction": None}
    diff = float(metric_a - metric_b)
    return {
        "signed_diff": diff,
        "abs_diff": abs(diff),
        "direction": _direction_label(diff),
    }


def compute_calibration_bins(
    labels: np.ndarray,
    probs: np.ndarray,
    edges: tuple[float, ...] = CALIBRATION_EDGES,
) -> list[dict[str, Any]]:
    bins_out: list[dict[str, Any]] = []
    n_bins = len(edges) - 1
    for i in range(n_bins):
        lo = edges[i]
        hi = edges[i + 1]
        if i == n_bins - 1:
            mask = (probs >= lo) & (probs <= hi)
        else:
            mask = (probs >= lo) & (probs < hi)
        cnt = int(np.sum(mask))
        if cnt == 0:
            bins_out.append({
                "bin_index": i,
                "x0": lo,
                "x1": hi,
                "count": 0,
                "mean_predicted": None,
                "actual_goals": 0,
                "observed_goal_rate": None,
            })
        else:
            actual_g = int(np.sum(labels[mask]))
            bins_out.append({
                "bin_index": i,
                "x0": lo,
                "x1": hi,
                "count": cnt,
                "mean_predicted": float(np.mean(probs[mask])),
                "actual_goals": actual_g,
                "observed_goal_rate": actual_g / cnt,
            })
    total_counted = sum(b["count"] for b in bins_out)
    if total_counted != int(labels.size):
        raise AssertionError(
            f"Calibration bin count sum {total_counted} != sample size {labels.size}"
        )
    return bins_out


def compute_high_xg_slices(
    labels: np.ndarray,
    probs: np.ndarray,
    thresholds: tuple[float, ...] = HIGH_XG_THRESHOLDS,
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for thr in thresholds:
        mask = probs >= thr
        cnt = int(np.sum(mask))
        if cnt == 0:
            out.append({
                "threshold": thr,
                "count": 0,
                "mean_predicted": None,
                "actual_goals": 0,
                "observed_goal_rate": None,
                "predicted_goals": 0.0,
                "predicted_minus_actual": 0.0,
            })
        else:
            actual_g = int(np.sum(labels[mask]))
            pred_g = float(np.sum(probs[mask]))
            out.append({
                "threshold": thr,
                "count": cnt,
                "mean_predicted": float(np.mean(probs[mask])),
                "actual_goals": actual_g,
                "observed_goal_rate": actual_g / cnt,
                "predicted_goals": pred_g,
                "predicted_minus_actual": pred_g - actual_g,
            })
    return out


def compute_game_cluster_bootstrap(
    labels: np.ndarray,
    p_lab: np.ndarray,
    p_mp: np.ndarray,
    game_ids: np.ndarray,
    replicates: int = DEFAULT_BOOTSTRAP_REPLICATES,
    seed: int = DEFAULT_BOOTSTRAP_SEED,
    chunk_size: int = DEFAULT_BOOTSTRAP_CHUNK,
) -> dict[str, Any]:
    """Paired game-level cluster bootstrap (ratio of sums, bounded chunks)."""
    ll_lab_info = _exact_log_loss(labels, p_lab)
    ll_mp_info = _exact_log_loss(labels, p_mp)
    can_bootstrap_ll = (
        ll_lab_info["log_loss"] is not None and ll_mp_info["log_loss"] is not None
    )

    y = labels.astype(np.float64)
    brier_lab = (p_lab - y) ** 2
    brier_mp = (p_mp - y) ** 2

    if can_bootstrap_ll:
        ll_lab = np.where(labels == 1, -np.log(p_lab), -np.log(1.0 - p_lab))
        ll_mp = np.where(labels == 1, -np.log(p_mp), -np.log(1.0 - p_mp))
    else:
        ll_lab = None
        ll_mp = None

    game_counts: dict[int, int] = defaultdict(int)
    g_brier_lab: dict[int, float] = defaultdict(float)
    g_brier_mp: dict[int, float] = defaultdict(float)
    g_ll_lab: dict[int, float] = defaultdict(float)
    g_ll_mp: dict[int, float] = defaultdict(float)

    for i in range(labels.size):
        gid = int(game_ids[i])
        game_counts[gid] += 1
        g_brier_lab[gid] += float(brier_lab[i])
        g_brier_mp[gid] += float(brier_mp[i])
        if can_bootstrap_ll and ll_lab is not None and ll_mp is not None:
            g_ll_lab[gid] += float(ll_lab[i])
            g_ll_mp[gid] += float(ll_mp[i])

    ordered_gids = sorted(game_counts.keys())
    n_games = len(ordered_gids)
    counts_arr = np.array([game_counts[g] for g in ordered_gids], dtype=np.float64)
    bl_arr = np.array([g_brier_lab[g] for g in ordered_gids], dtype=np.float64)
    bm_arr = np.array([g_brier_mp[g] for g in ordered_gids], dtype=np.float64)
    if can_bootstrap_ll:
        lll_arr = np.array([g_ll_lab[g] for g in ordered_gids], dtype=np.float64)
        llm_arr = np.array([g_ll_mp[g] for g in ordered_gids], dtype=np.float64)
    else:
        lll_arr = None
        llm_arr = None

    if n_games == 0 or replicates < 1:
        return {
            "method": "game_cluster_percentile_ratio_of_sums",
            "n_games": n_games,
            "replicates": replicates,
            "seed": seed,
            "brier_lab_minus_moneypuck": None,
            "log_loss_lab_minus_moneypuck": None,
        }

    rng = np.random.default_rng(seed)
    delta_brier = np.empty(replicates, dtype=np.float64)
    delta_ll = np.empty(replicates, dtype=np.float64) if can_bootstrap_ll else None

    done = 0
    while done < replicates:
        batch = min(chunk_size, replicates - done)
        idx = rng.integers(0, n_games, size=(batch, n_games))
        denom = counts_arr[idx].sum(axis=1)
        delta_brier[done : done + batch] = (
            bl_arr[idx].sum(axis=1) - bm_arr[idx].sum(axis=1)
        ) / denom
        if delta_ll is not None and lll_arr is not None and llm_arr is not None:
            delta_ll[done : done + batch] = (
                lll_arr[idx].sum(axis=1) - llm_arr[idx].sum(axis=1)
            ) / denom
        done += batch

    b_lo, b_hi = np.percentile(delta_brier, [2.5, 97.5])
    result: dict[str, Any] = {
        "method": "game_cluster_percentile_ratio_of_sums",
        "n_games": n_games,
        "replicates": replicates,
        "seed": seed,
        "brier_lab_minus_moneypuck": {
            "mean": float(np.mean(delta_brier)),
            "ci95_low": float(b_lo),
            "ci95_high": float(b_hi),
        },
    }
    if delta_ll is not None:
        l_lo, l_hi = np.percentile(delta_ll, [2.5, 97.5])
        result["log_loss_lab_minus_moneypuck"] = {
            "mean": float(np.mean(delta_ll)),
            "ci95_low": float(l_lo),
            "ci95_high": float(l_hi),
        }
    else:
        result["log_loss_lab_minus_moneypuck"] = {
            "mean": None,
            "ci95_low": None,
            "ci95_high": None,
            "undefined_reason": "infinite_log_loss_impossible_outcome",
        }
    return result


def _flush_prediction_batch(
    pipeline: Any,
    pos_idx: int,
    batch_rows: list[dict[str, Any]],
    batch_meta: list[tuple[int, int, int, int, float]],
    out_keys: list[tuple[int, int, int]],
    out_labels: list[int],
    out_game_ids: list[int],
    out_p_lab: list[float],
    out_p_mp: list[float],
) -> int:
    """Run pipeline.predict_proba on a narrow batch; reject invalid predictions."""
    frame = pd.DataFrame(batch_rows, columns=list(MODEL_INPUT_COLUMNS))
    probs = pipeline.predict_proba(frame)[:, pos_idx]
    excluded_lab = 0
    for i, prob in enumerate(probs):
        p_val = float(prob)
        season, game_id, event_id, goal, p_mp = batch_meta[i]
        if not math.isfinite(p_val) or not (0.0 <= p_val <= 1.0):
            excluded_lab += 1
            continue
        out_keys.append((season, game_id, event_id))
        out_labels.append(goal)
        out_game_ids.append(game_id)
        out_p_lab.append(p_val)
        out_p_mp.append(p_mp)
    return excluded_lab


def run_benchmark(
    model_path: Path = DEFAULT_MODEL_PATH,
    raw_dir: Path = DEFAULT_RAW_DIR,
    output_json: Path = DEFAULT_OUTPUT_JSON,
    predictions_csv: Path | None = None,
    train_season: int = DEFAULT_TRAIN_SEASON,
    valid_season: int = DEFAULT_VALID_SEASON,
    test_season: int = DEFAULT_TEST_SEASON,
    batch_size: int = DEFAULT_BATCH_SIZE,
    bootstrap_replicates: int = DEFAULT_BOOTSTRAP_REPLICATES,
    bootstrap_seed: int = DEFAULT_BOOTSTRAP_SEED,
) -> dict[str, Any]:
    if batch_size < 1:
        raise ValueError("batch_size must be >= 1")
    if len({train_season, valid_season, test_season}) != 3:
        raise ValueError(
            f"train_season ({train_season}), valid_season ({valid_season}), and "
            f"test_season ({test_season}) must be distinct."
        )

    train_zip = raw_dir / f"shots_{train_season}.zip"
    valid_zip = raw_dir / f"shots_{valid_season}.zip"
    test_zip = raw_dir / f"shots_{test_season}.zip"

    output_targets: list[tuple[str, Path]] = [("output_json", output_json)]
    if predictions_csv is not None:
        output_targets.append(("predictions_csv", predictions_csv))
    protected_inputs: list[tuple[str, Path]] = [
        ("model_path", model_path),
        ("train_zip", train_zip),
        ("valid_zip", valid_zip),
        ("test_zip", test_zip),
        ("shot_model_joblib", Path("artifacts/shot_model.joblib")),
        ("metrics_json", Path("artifacts/metrics.json")),
    ]
    _assert_no_output_collision(output_targets, protected_inputs)

    pipeline, pos_idx, model_meta = _extract_model_metadata(model_path)

    train_prior = compute_train_prior(train_zip, train_season)
    p_const_val = float(train_prior["constant_prior"])

    # Provenance hashes for code & reference artifacts (read-only)
    reference_hashes: dict[str, str | None] = {}
    for rel in (
        "analysis/compare_features.py",
        "src/nhl_shot_quality/data.py",
        "src/nhl_shot_quality/modeling.py",
        "artifacts/shot_model.joblib",
        "artifacts/metrics.json",
    ):
        rp = Path(rel)
        reference_hashes[rel] = sha256_file(rp) if rp.is_file() else None
    valid_sha = sha256_file(valid_zip) if valid_zip.is_file() else None

    raw_rows = 0
    excluded_event = 0
    excluded_empty_net = 0
    excluded_geom = 0
    excluded_mp_xg = 0
    excluded_lab_pred = 0
    blank_shot_type_count = 0
    imputed_rebound_count = 0
    imputed_rush_count = 0

    seen_keys: set[tuple[int, int, int]] = set()
    batch_rows: list[dict[str, Any]] = []
    batch_meta: list[tuple[int, int, int, int, float]] = []

    out_keys: list[tuple[int, int, int]] = []
    out_labels: list[int] = []
    out_game_ids: list[int] = []
    out_p_lab: list[float] = []
    out_p_mp: list[float] = []

    zf, csv_name = _open_single_csv(test_zip)
    try:
        with zf.open(csv_name) as raw_stream, io.TextIOWrapper(
            raw_stream, encoding="utf-8-sig", newline=""
        ) as txt:
            reader = csv.DictReader(txt)
            if reader.fieldnames is None:
                raise ValueError(f"{test_zip} ({csv_name}) missing CSV header")
            missing = sorted(REQUIRED_EVAL_COLUMNS - set(reader.fieldnames))
            if missing:
                raise ValueError(f"{test_zip} missing required columns: {missing}")

            for line_no, row in enumerate(reader, start=2):
                raw_rows += 1
                season = _parse_strict_int(row["season"], "season", line_no)
                if season != test_season:
                    raise ValueError(
                        f"Line {line_no}: expected season {test_season}, got {season}"
                    )
                game_id = _parse_strict_positive_int(row["game_id"], "game_id", line_no)
                event_id = _parse_strict_positive_int(row["id"], "id", line_no)
                key = (season, game_id, event_id)
                if key in seen_keys:
                    raise ValueError(f"Line {line_no}: duplicate composite key {key}")
                seen_keys.add(key)

                event = (row["event"] or "").strip().upper()
                if event not in EVENTS:
                    excluded_event += 1
                    continue

                goal_flag = _parse_strict_flag(row["goal"], "goal", line_no)
                event_goal = 1 if event == "GOAL" else 0
                if event_goal != goal_flag:
                    raise ValueError(
                        f"Line {line_no}: event={event!r} disagrees with goal={goal_flag}"
                    )

                en_flag = _parse_strict_flag(row["shotOnEmptyNet"], "shotOnEmptyNet", line_no)
                if en_flag != 0:
                    excluded_empty_net += 1
                    continue

                dist = _parse_optional_float(row["shotDistance"])
                ang = _parse_optional_float(row["shotAngle"])
                if dist is None or ang is None:
                    excluded_geom += 1
                    continue
                ang_abs = abs(ang)
                if not (0.0 <= dist <= 200.0 and 0.0 <= ang_abs <= 180.0):
                    excluded_geom += 1
                    continue

                mp_xg = _parse_optional_float(row["xGoal"])
                if mp_xg is None or not (0.0 <= mp_xg <= 1.0):
                    excluded_mp_xg += 1
                    continue

                rebound = _parse_optional_binary(row["shotRebound"], "shotRebound", line_no)
                if math.isnan(rebound):
                    imputed_rebound_count += 1
                rush = _parse_optional_binary(row["shotRush"], "shotRush", line_no)
                if math.isnan(rush):
                    imputed_rush_count += 1
                shot_type, was_blank = _normalize_shot_type(row["shotType"])
                if was_blank:
                    blank_shot_type_count += 1

                batch_rows.append({
                    "shotDistance": dist,
                    "shotAngle": ang_abs,
                    "shotRebound": rebound,
                    "shotRush": rush,
                    "shotType": shot_type,
                    "distanceSquared": dist ** 2,
                })
                batch_meta.append((season, game_id, event_id, event_goal, mp_xg))

                if len(batch_rows) >= batch_size:
                    excluded_lab_pred += _flush_prediction_batch(
                        pipeline,
                        pos_idx,
                        batch_rows,
                        batch_meta,
                        out_keys,
                        out_labels,
                        out_game_ids,
                        out_p_lab,
                        out_p_mp,
                    )
                    batch_rows.clear()
                    batch_meta.clear()

            if batch_rows:
                excluded_lab_pred += _flush_prediction_batch(
                    pipeline,
                    pos_idx,
                    batch_rows,
                    batch_meta,
                    out_keys,
                    out_labels,
                    out_game_ids,
                    out_p_lab,
                    out_p_mp,
                )
                batch_rows.clear()
                batch_meta.clear()
    finally:
        zf.close()

    # Deterministic sorted sample key hash (auditable intersection)
    key_digest = hashlib.sha256()
    for s, g, e in sorted(out_keys):
        key_digest.update(f"{s}:{g}:{e}\n".encode("ascii"))
    sample_key_sha256 = key_digest.hexdigest()

    labels_arr = np.array(out_labels, dtype=np.uint8)
    game_ids_arr = np.array(out_game_ids, dtype=np.int32)
    p_lab_arr = np.array(out_p_lab, dtype=np.float64)
    p_mp_arr = np.array(out_p_mp, dtype=np.float64)
    p_const_arr = np.full(labels_arr.size, p_const_val, dtype=np.float64)

    metrics_lab = compute_model_metrics(labels_arr, p_lab_arr)
    metrics_mp = compute_model_metrics(labels_arr, p_mp_arr)
    metrics_const = compute_model_metrics(labels_arr, p_const_arr)

    eligible_before_model = raw_rows - excluded_event - excluded_empty_net - excluded_geom
    test_sha = sha256_file(test_zip)

    bootstrap = compute_game_cluster_bootstrap(
        labels_arr,
        p_lab_arr,
        p_mp_arr,
        game_ids_arr,
        replicates=bootstrap_replicates,
        seed=bootstrap_seed,
    )

    payload: dict[str, Any] = {
        "evaluation_schema_version": EVALUATION_SCHEMA_VERSION,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "source": "https://moneypuck.com/data.htm",
        "attribution": "MoneyPuck.com — noncommercial use with attribution",
        "provenance": {
            "split": {
                "train_season": train_season,
                "validation_season": valid_season,
                "test_season": test_season,
            },
            "artifact_status": (
                "No embedded training manifest exists inside artifacts/xg_model.joblib. "
                "Preprocessing statistics match artifacts/shot_model.joblib to float precision "
                "and analysis/compare_features.py loads only 2023 (train) and 2024 (validation), "
                "providing strong evidence of 2023 fitting / 2024 feature selection with 2025 as "
                "intended held-out. artifacts/metrics.json describes shot_model.joblib (12 features), "
                "not xg_model.joblib (13 features)."
            ),
            "moneypuck_caveat": (
                "MoneyPuck precomputed xGoal may use richer pre-shot context (e.g., player/line "
                "attributes, last-event speed/angle, time on ice, arena adjustments), different "
                "training seasons, and unknown deployment overlap. This is a comparison of deployed "
                "outputs on a shared 2025–26 shot set, not a controlled feature ablation or clean "
                "MoneyPuck holdout."
            ),
            "interactive_rink_filter_applied": False,
            "hashes": {
                "xg_model_joblib": model_meta["model_sha256"],
                "shots_train_zip": train_prior["source_sha256"],
                "shots_valid_zip": valid_sha,
                "shots_test_zip": test_sha,
                **reference_hashes,
            },
        },
        "model_metadata": model_meta,
        "training_prior_2023": train_prior,
        "coverage": {
            "test_season": test_season,
            "raw_rows": raw_rows,
            "excluded_event": excluded_event,
            "excluded_empty_net": excluded_empty_net,
            "excluded_missing_or_invalid_geom": excluded_geom,
            "eligible_before_xg_checks": eligible_before_model,
            "excluded_missing_or_invalid_moneypuck_xg": excluded_mp_xg,
            "excluded_missing_or_invalid_lab_pred": excluded_lab_pred,
            "evaluated_intersection": int(labels_arr.size),
            "distinct_games": int(np.unique(game_ids_arr).size) if game_ids_arr.size > 0 else 0,
            "actual_goals": int(np.sum(labels_arr)),
            "blank_shot_type_mapped_unknown": blank_shot_type_count,
            "imputed_shot_rebound_blank": imputed_rebound_count,
            "imputed_shot_rush_blank": imputed_rush_count,
            "sample_key_sha256": sample_key_sha256,
            "predictions_csv": str(predictions_csv) if predictions_csv else None,
        },
        "metrics": {
            "lab": metrics_lab,
            "moneypuck": metrics_mp,
            "constant_2023": metrics_const,
        },
        "paired_differences": {
            "lab_minus_moneypuck": {
                metric_name: compute_paired_diff(
                    metrics_lab[metric_name], metrics_mp[metric_name]
                )
                for metric_name in (
                    "brier_score",
                    "log_loss",
                    "roc_auc",
                    "mean_predicted",
                    "actual_goal_rate",
                    "predicted_goals",
                    "actual_goals",
                    "predicted_minus_actual",
                )
            },
            "lab_minus_constant": {
                metric_name: compute_paired_diff(
                    metrics_lab[metric_name], metrics_const[metric_name]
                )
                for metric_name in (
                    "brier_score",
                    "log_loss",
                    "roc_auc",
                    "mean_predicted",
                    "actual_goal_rate",
                    "predicted_goals",
                    "actual_goals",
                    "predicted_minus_actual",
                )
            },
        },
        "bootstrap": bootstrap,
        "calibration": {
            "bin_edges": list(CALIBRATION_EDGES),
            "bin_edge_convention": (
                "Left-closed, right-open intervals [edge_i, edge_{i+1}) for all bins "
                "except the final bin [edge_{n-1}, edge_n], which is closed on both ends "
                "so p=1.0 is included."
            ),
            "lab": compute_calibration_bins(labels_arr, p_lab_arr),
            "moneypuck": compute_calibration_bins(labels_arr, p_mp_arr),
            "constant_2023": compute_calibration_bins(labels_arr, p_const_arr),
        },
        "high_xg_thresholds": {
            "thresholds": list(HIGH_XG_THRESHOLDS),
            "membership_note": (
                "Each model selects a different subset of shots above a given probability "
                "threshold; compare counts and calibration within each model separately."
            ),
            "lab": compute_high_xg_slices(labels_arr, p_lab_arr),
            "moneypuck": compute_high_xg_slices(labels_arr, p_mp_arr),
        },
    }

    output_json.parent.mkdir(parents=True, exist_ok=True)
    tmp_json = output_json.with_suffix(".json.tmp")
    tmp_json.write_text(
        json.dumps(payload, indent=2, allow_nan=False) + "\n", encoding="utf-8"
    )
    tmp_json.replace(output_json)

    if predictions_csv is not None:
        predictions_csv.parent.mkdir(parents=True, exist_ok=True)
        tmp_csv = predictions_csv.with_suffix(".csv.tmp")
        with tmp_csv.open("w", encoding="utf-8", newline="") as fh:
            writer = csv.writer(fh)
            writer.writerow([
                "season",
                "game_id",
                "event_id",
                "game_key",
                "goal",
                "p_lab",
                "p_moneypuck",
                "p_constant",
            ])
            for i, (s, g, e) in enumerate(out_keys):
                writer.writerow([
                    s,
                    g,
                    e,
                    f"{s}:{g}",
                    int(labels_arr[i]),
                    repr(float(p_lab_arr[i])),
                    repr(float(p_mp_arr[i])),
                    repr(float(p_const_val)),
                ])
        tmp_csv.replace(predictions_csv)

    return payload


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run reproducible offline 2025-26 xG benchmark evaluation."
    )
    parser.add_argument("--model", type=Path, default=DEFAULT_MODEL_PATH)
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_JSON)
    parser.add_argument("--predictions-csv", type=Path, default=None)
    parser.add_argument("--batch-size", type=int, default=DEFAULT_BATCH_SIZE)
    parser.add_argument(
        "--bootstrap-replicates", type=int, default=DEFAULT_BOOTSTRAP_REPLICATES
    )
    parser.add_argument("--bootstrap-seed", type=int, default=DEFAULT_BOOTSTRAP_SEED)
    args = parser.parse_args()

    payload = run_benchmark(
        model_path=args.model,
        raw_dir=args.raw_dir,
        output_json=args.output,
        predictions_csv=args.predictions_csv,
        batch_size=args.batch_size,
        bootstrap_replicates=args.bootstrap_replicates,
        bootstrap_seed=args.bootstrap_seed,
    )
    print(
        json.dumps(
            {
                "output": str(args.output),
                "evaluated_intersection": payload["coverage"]["evaluated_intersection"],
                "distinct_games": payload["coverage"]["distinct_games"],
                "actual_goals": payload["coverage"]["actual_goals"],
                "brier": {
                    k: payload["metrics"][k]["brier_score"]
                    for k in ("lab", "moneypuck", "constant_2023")
                },
                "log_loss": {
                    k: payload["metrics"][k]["log_loss"]
                    for k in ("lab", "moneypuck", "constant_2023")
                },
                "roc_auc": {
                    k: payload["metrics"][k]["roc_auc"]
                    for k in ("lab", "moneypuck", "constant_2023")
                },
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
