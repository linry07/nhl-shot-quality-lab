"""Tests for backend.main.create_app startup and missing-artifact guards."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient
import pytest

from backend.main import create_app


def test_lifespan_fails_fast_when_model_artifact_is_missing(tmp_path: Path):
    missing_model = tmp_path / "missing_xg_model.joblib"
    test_app = create_app(model_path=missing_model)
    with pytest.raises(FileNotFoundError, match="Model artifact not found"):
        with TestClient(test_app):
            pass


def test_predict_returns_503_without_lifespan(tmp_path: Path):
    missing_model = tmp_path / "missing_xg_model.joblib"
    test_app = create_app(model_path=missing_model)
    assert getattr(test_app.state, "model", None) is None
    client = TestClient(test_app)
    resp = client.post(
        "/predict",
        json={
            "shotDistance": 20,
            "shotAngle": 0,
            "shotRebound": 0,
            "shotRush": 0,
            "shotType": "WRIST",
        },
    )
    assert resp.status_code == 503
    assert "not loaded" in resp.json()["detail"].lower()
