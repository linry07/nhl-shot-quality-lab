"""Strict demo-only input and evaluation schema contracts.

Intentionally separate from local WSL backend/main.py and backend/evaluation.py
so local development contracts remain backward-compatible while the public demo
enforces tight finite bounds and exact categorical literals.
"""

from __future__ import annotations

import math
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, field_validator

# Derived from attack-normalized offensive-zone domain:
#   25 <= x <= 89, -42.5 <= y <= 42.5, distance >= 1.0
# Max corner distance: hypot(89 - 25, 42.5) = 76.8261... ft
MIN_SHOT_DISTANCE = 1.0
MAX_SHOT_DISTANCE = 77.0
MIN_SHOT_ANGLE = 0.0
MAX_SHOT_ANGLE = 90.0

ALLOWED_SHOT_TYPES = (
    "BACK",
    "DEFL",
    "SLAP",
    "SNAP",
    "TIP",
    "UNKNOWN",
    "WRAP",
    "WRIST",
)
ShotTypeLiteral = Literal[
    "BACK", "DEFL", "SLAP", "SNAP", "TIP", "UNKNOWN", "WRAP", "WRIST"
]

# Matches artifacts/model_evaluation_2025.json ("1", str) and evaluate_benchmark.py.
EVALUATION_SCHEMA_VERSION = "1"
EXPECTED_TRAIN_SEASON = 2023
EXPECTED_VALID_SEASON = 2024
EXPECTED_TEST_SEASON = 2025


def _validate_finite_float_in_range(
    value: Any, *, field_name: str, low: float, high: float
) -> float:
    # Accept JSON int or float; reject bool, str, None, NaN, Infinity.
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{field_name} must be a finite number.")
    fval = float(value)
    if not math.isfinite(fval):
        raise ValueError(f"{field_name} must be finite.")
    if fval < low or fval > high:
        raise ValueError(f"{field_name} must be between {low} and {high}.")
    return fval


def _validate_binary_flag(value: Any, *, field_name: str) -> int:
    # Strict integer 0 or 1; reject bool, float, str.
    if isinstance(value, bool) or not isinstance(value, int) or value not in (0, 1):
        raise ValueError(f"{field_name} must be integer 0 or 1.")
    return value


class DemoShotInput(BaseModel):
    """Strictly bounded, finite, extra-forbid shot input for the public demo."""

    model_config = ConfigDict(extra="forbid")

    shotDistance: float
    shotAngle: float
    shotRebound: Literal[0, 1]
    shotRush: Literal[0, 1]
    shotType: ShotTypeLiteral

    @field_validator("shotDistance", mode="before")
    @classmethod
    def _check_distance(cls, value: Any) -> float:
        return _validate_finite_float_in_range(
            value,
            field_name="shotDistance",
            low=MIN_SHOT_DISTANCE,
            high=MAX_SHOT_DISTANCE,
        )

    @field_validator("shotAngle", mode="before")
    @classmethod
    def _check_angle(cls, value: Any) -> float:
        return _validate_finite_float_in_range(
            value,
            field_name="shotAngle",
            low=MIN_SHOT_ANGLE,
            high=MAX_SHOT_ANGLE,
        )

    @field_validator("shotRebound", mode="before")
    @classmethod
    def _check_rebound(cls, value: Any) -> int:
        return _validate_binary_flag(value, field_name="shotRebound")

    @field_validator("shotRush", mode="before")
    @classmethod
    def _check_rush(cls, value: Any) -> int:
        return _validate_binary_flag(value, field_name="shotRush")

    @field_validator("shotType", mode="before")
    @classmethod
    def _check_shot_type(cls, value: Any) -> str:
        if not isinstance(value, str) or value not in ALLOWED_SHOT_TYPES:
            raise ValueError("shotType is not an allowed category.")
        return value


def build_feature_row(shot: DemoShotInput) -> dict[str, float | int | str]:
    """Build single-row model feature dict including engineered distanceSquared."""
    return {
        "shotDistance": shot.shotDistance,
        "shotAngle": shot.shotAngle,
        "shotRebound": shot.shotRebound,
        "shotRush": shot.shotRush,
        "shotType": shot.shotType,
        "distanceSquared": shot.shotDistance * shot.shotDistance,
    }


def validate_evaluation_payload(payload: Any) -> list[str]:
    """Pure-stdlib structural and schema validation for aggregate benchmark JSON."""
    if not isinstance(payload, dict):
        return ["payload must be a JSON object"]

    errors: list[str] = []
    version = payload.get("evaluation_schema_version")
    if not isinstance(version, str) or version != EVALUATION_SCHEMA_VERSION:
        errors.append("unexpected evaluation_schema_version")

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

    metrics = payload.get("metrics")
    if isinstance(metrics, dict):
        for model_key in ("lab", "moneypuck", "constant_2023"):
            if not isinstance(metrics.get(model_key), dict):
                errors.append(f"missing metrics.{model_key}")

    paired = payload.get("paired_differences")
    if isinstance(paired, dict):
        for pair_key in ("lab_minus_moneypuck", "lab_minus_constant"):
            if not isinstance(paired.get(pair_key), dict):
                errors.append(f"missing paired_differences.{pair_key}")

    provenance = payload.get("provenance")
    if isinstance(provenance, dict):
        hashes = provenance.get("hashes")
        if not isinstance(hashes, dict):
            errors.append("missing provenance.hashes")
        split = provenance.get("split")
        if not isinstance(split, dict):
            errors.append("missing provenance.split")
        else:
            tr = split.get("train_season")
            va = split.get("validation_season")
            te = split.get("test_season")
            if isinstance(tr, bool) or tr != EXPECTED_TRAIN_SEASON:
                errors.append("unexpected train_season")
            if isinstance(va, bool) or va != EXPECTED_VALID_SEASON:
                errors.append("unexpected validation_season")
            if isinstance(te, bool) or te != EXPECTED_TEST_SEASON:
                errors.append("unexpected test_season")

    return errors
