"""Security, strict validation, limit, and error-handling tests for demo_api."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import sys

from fastapi.testclient import TestClient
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
if str(DEMO_API_ROOT) not in sys.path:
    sys.path.insert(0, str(DEMO_API_ROOT))

from nhl_demo.app import create_demo_app  # noqa: E402
from nhl_demo.contracts import ALLOWED_SHOT_TYPES, EVALUATION_SCHEMA_VERSION  # noqa: E402
from nhl_demo.manifest import canonical_manifest_bytes  # noqa: E402


def _make_synthetic_bundle(tmp_path: Path) -> tuple[Path, Path, str]:
    artifacts_dir = tmp_path / "artifacts"
    artifacts_dir.mkdir(mode=0o700)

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
    model_path = artifacts_dir / "xg_model.joblib"
    joblib.dump(pipe, model_path)
    model_bytes = model_path.read_bytes()

    fake_zip_sha = hashlib.sha256(b"zip").hexdigest()
    model_sha = hashlib.sha256(model_bytes).hexdigest()
    eval_payload = {
        "evaluation_schema_version": EVALUATION_SCHEMA_VERSION,
        "provenance": {
            "split": {"train_season": 2023, "validation_season": 2024, "test_season": 2025},
            "hashes": {
                "xg_model_joblib": model_sha,
                "shots_train_zip": fake_zip_sha,
                "shots_valid_zip": fake_zip_sha,
                "shots_test_zip": fake_zip_sha,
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
    eval_path = artifacts_dir / "model_evaluation_2025.json"
    eval_path.write_bytes(eval_bytes)
    eval_sha = hashlib.sha256(eval_bytes).hexdigest()

    manifest = {
        "manifest_schema_version": 1,
        "evaluation_schema_version": EVALUATION_SCHEMA_VERSION,
        "runtime_files": {
            "xg_model.joblib": {"sha256": model_sha, "size_bytes": len(model_bytes)},
            "model_evaluation_2025.json": {"sha256": eval_sha, "size_bytes": len(eval_bytes)},
        },
        "offline_inputs": {
            "artifacts/xg_model.joblib": {"sha256": model_sha, "size_bytes": len(model_bytes)},
            "artifacts/model_evaluation_2025.json": {"sha256": eval_sha, "size_bytes": len(eval_bytes)},
            "data/raw/shots_2023.zip": {"sha256": fake_zip_sha, "size_bytes": 3},
            "data/raw/shots_2024.zip": {"sha256": fake_zip_sha, "size_bytes": 3},
            "data/raw/shots_2025.zip": {"sha256": fake_zip_sha, "size_bytes": 3},
        },
    }
    manifest_bytes = canonical_manifest_bytes(manifest)
    manifest_path = tmp_path / "demo_manifest.json"
    manifest_path.write_bytes(manifest_bytes)
    anchor = hashlib.sha256(manifest_bytes).hexdigest()
    return manifest_path, artifacts_dir, anchor


def _client_ctx(tmp_path: Path):
    manifest_path, artifacts_dir, anchor = _make_synthetic_bundle(tmp_path)
    app = create_demo_app(
        manifest_path=manifest_path,
        artifacts_dir=artifacts_dir,
        expected_manifest_sha256=anchor,
    )
    return TestClient(app, raise_server_exceptions=False)


def _assert_security_headers(resp) -> None:
    assert resp.headers.get("x-content-type-options") == "nosniff"
    assert resp.headers.get("x-frame-options") == "DENY"
    assert resp.headers.get("referrer-policy") == "no-referrer"
    assert resp.headers.get("cache-control") == "no-store"
    assert "permissions-policy" in resp.headers


def test_health_ready_and_unavailable_without_lifespan(tmp_path: Path):
    manifest_path, artifacts_dir, anchor = _make_synthetic_bundle(tmp_path)
    app = create_demo_app(
        manifest_path=manifest_path,
        artifacts_dir=artifacts_dir,
        expected_manifest_sha256=anchor,
    )
    # Without lifespan -> 503 unavailable
    no_life = TestClient(app)
    r503 = no_life.get("/health")
    assert r503.status_code == 503
    assert r503.json() == {"status": "unavailable"}
    _assert_security_headers(r503)

    # With lifespan -> 200 ok
    with TestClient(app) as client:
        r200 = client.get("/health")
        assert r200.status_code == 200
        assert r200.json() == {"status": "ok"}
        _assert_security_headers(r200)


def test_predict_valid_bounds_and_all_shot_types(tmp_path: Path):
    with _client_ctx(tmp_path) as client:
        for shot_type in ALLOWED_SHOT_TYPES:
            resp = client.post(
                "/predict",
                json={
                    "shotDistance": 20,
                    "shotAngle": 0,
                    "shotRebound": 0,
                    "shotRush": 1,
                    "shotType": shot_type,
                },
            )
            assert resp.status_code == 200, shot_type
            xg = resp.json()["xg"]
            assert isinstance(xg, float) and 0.0 <= xg <= 1.0
            _assert_security_headers(resp)

        # Exact min/max boundary values
        edge_lo = client.post(
            "/predict",
            json={"shotDistance": 1.0, "shotAngle": 0.0, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST"},
        )
        edge_hi = client.post(
            "/predict",
            json={"shotDistance": 77.0, "shotAngle": 90.0, "shotRebound": 1, "shotRush": 1, "shotType": "SLAP"},
        )
        assert edge_lo.status_code == 200
        assert edge_hi.status_code == 200


@pytest.mark.parametrize(
    "payload",
    [
        {"shotDistance": 0.9, "shotAngle": 10, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST"},
        {"shotDistance": 77.1, "shotAngle": 10, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST"},
        {"shotDistance": 20, "shotAngle": -0.1, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST"},
        {"shotDistance": 20, "shotAngle": 90.1, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST"},
        {"shotDistance": True, "shotAngle": 10, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST"},
        {"shotDistance": "20", "shotAngle": 10, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST"},
        {"shotDistance": 20, "shotAngle": 10, "shotRebound": True, "shotRush": 0, "shotType": "WRIST"},
        {"shotDistance": 20, "shotAngle": 10, "shotRebound": 0.0, "shotRush": 0, "shotType": "WRIST"},
        {"shotDistance": 20, "shotAngle": 10, "shotRebound": 0, "shotRush": "1", "shotType": "WRIST"},
        {"shotDistance": 20, "shotAngle": 10, "shotRebound": 0, "shotRush": 2, "shotType": "WRIST"},
        {"shotDistance": 20, "shotAngle": 10, "shotRebound": 0, "shotRush": 0, "shotType": "wrist"},
        {"shotDistance": 20, "shotAngle": 10, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST "},
        {"shotDistance": 20, "shotAngle": 10, "shotRebound": 0, "shotRush": 0, "shotType": "A" * 500},
        {"shotDistance": 20, "shotAngle": 10, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST", "extra": 1},
    ],
)
def test_predict_rejects_invalid_inputs_with_safe_422(tmp_path: Path, payload: dict):
    with _client_ctx(tmp_path) as client:
        resp = client.post("/predict", json=payload)
        assert resp.status_code == 422
        assert resp.json() == {"detail": "Invalid request parameters."}
        assert str(tmp_path) not in resp.text
        _assert_security_headers(resp)


@pytest.mark.parametrize(
    "raw_json",
    [
        b'{"shotDistance": NaN, "shotAngle": 10, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST"}',
        b'{"shotDistance": Infinity, "shotAngle": 10, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST"}',
        b'{"shotDistance": -Infinity, "shotAngle": 10, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST"}',
        b'{"shotDistance": 20, "shotDistance": 30, "shotAngle": 10, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST"}',
        b'{"shotDistance": ' + b"9" * 100 + b', "shotAngle": 10, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST"}',
        b'{"shotDistance": ' + b"9" * 1900 + b"}",
        b"[" * 1005 + b"]" * 1005,
        b'[]',
        b'\xff\xfe',
        b'',
    ],
)
def test_predict_rejects_nonfinite_duplicate_and_bad_json(tmp_path: Path, raw_json: bytes):
    with _client_ctx(tmp_path) as client:
        resp = client.post(
            "/predict",
            content=raw_json,
            headers={"Content-Type": "application/json"},
        )
        assert resp.status_code == 400
        assert resp.json() == {"detail": "Invalid request."}
        _assert_security_headers(resp)


def test_request_body_header_and_url_limits(tmp_path: Path):
    with _client_ctx(tmp_path) as client:
        # Wrong Content-Type -> 415
        r415 = client.post("/predict", content=b"{}", headers={"Content-Type": "text/plain"})
        assert r415.status_code == 415

        # Query string on /predict -> 400
        r_qs = client.post(
            "/predict?foo=bar",
            json={"shotDistance": 20, "shotAngle": 5, "shotRebound": 0, "shotRush": 0, "shotType": "WRIST"},
        )
        assert r_qs.status_code == 400

        # Body > 2048 bytes -> 413
        big_body = b'{"shotType":"' + b"A" * 2100 + b'"}'
        r413 = client.post("/predict", content=big_body, headers={"Content-Type": "application/json"})
        assert r413.status_code == 413
        assert r413.json() == {"detail": "Request body too large."}

        # URL > 512 bytes -> 414
        r414 = client.get("/" + "a" * 600)
        assert r414.status_code == 414

        # Wrong method -> 405 safe message
        r405 = client.get("/predict")
        assert r405.status_code == 405
        assert r405.json() == {"detail": "Method not allowed."}


def test_streamed_chunked_body_aborts_at_limit_without_content_length():
    import asyncio
    from nhl_demo.security import DemoSecurityMiddleware

    called_inner = False

    async def _dummy_app(_scope, _receive, _send):
        nonlocal called_inner
        called_inner = True

    middleware = DemoSecurityMiddleware(_dummy_app)
    chunks_sent = 0
    messages = [{"type": "http.request", "body": b"x" * 700, "more_body": i < 4} for i in range(5)]

    async def _receive():
        nonlocal chunks_sent
        msg = messages[chunks_sent]
        chunks_sent += 1
        return msg

    sent: list[dict] = []

    async def _send(msg):
        sent.append(msg)

    scope = {
        "type": "http",
        "method": "POST",
        "path": "/predict",
        "query_string": b"",
        "headers": [(b"content-type", b"application/json")],
    }
    asyncio.run(middleware(scope, _receive, _send))
    assert not called_inner
    assert chunks_sent == 3  # 700 + 700 + 700 = 2100 > 2048; aborted early before chunk 4 & 5
    start = sent[0]
    assert start["status"] == 413
    hdrs = {k.lower(): v for k, v in start["headers"]}
    assert hdrs[b"cache-control"] == b"no-store"
    assert hdrs[b"x-content-type-options"] == b"nosniff"
    assert json.loads(sent[1]["body"]) == {"detail": "Request body too large."}


def test_strict_json_rejects_huge_int_and_deep_recursion():
    from nhl_demo.security import parse_strict_json_object

    with pytest.raises(ValueError, match="too large"):
        parse_strict_json_object(b'{"shotDistance":' + b"9" * 5000 + b"}")

    # Depth 10000 triggers RecursionError in json.loads -> converted safely to ValueError (400).
    with pytest.raises(ValueError, match="too deep|overflow|expected JSON object"):
        parse_strict_json_object(b"[" * 10000 + b"]" * 10000)


def test_predict_nested_valid_json_returns_safe_422(tmp_path: Path):
    nested = b'{"a":' * 300 + b"1" + b"}" * 300
    with _client_ctx(tmp_path) as client:
        resp = client.post(
            "/predict",
            content=nested,
            headers={"Content-Type": "application/json"},
        )
        assert resp.status_code == 422
        assert resp.json() == {"detail": "Invalid request parameters."}
        _assert_security_headers(resp)


@pytest.mark.parametrize(
    "path",
    [
        "/historical",
        "/historical/",
        "/historical/metadata",
        "/historical/summary",
        "/historical/shots",
        "/historical/bins",
        "/historical//shots",
        "/historical/%73hots",
        "/historical/%2573hots",
        "/historical/foo/../shots",
        "/historical\\shots",
        "/%2568istorical/shots",
        "http://testserver//historical/shots",
        "///historical/%252573hots",
    ],
)
def test_historical_routes_always_denied_even_with_env_vars(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, path: str
):
    # Ensure no env var can ever unlock historical routes.
    monkeypatch.setenv("POC_ACCESS_MODE", "full")
    monkeypatch.setenv("POC_HISTORICAL_POLICY", "allow")
    monkeypatch.setenv("ALLOW_HISTORICAL", "1")
    with _client_ctx(tmp_path) as client:
        resp = client.get(path)
        assert resp.status_code == 403, f"{path} returned {resp.status_code}"
        assert resp.json() == {"detail": "This endpoint is disabled in the public demo."}
        _assert_security_headers(resp)


@pytest.mark.parametrize(
    "path",
    [
        "/docs",
        "/docs/",
        "/docs/oauth2-redirect",
        "/redoc",
        "/openapi.json",
        "/artifacts",
        "/artifacts/xg_model.joblib",
        "/data",
        "/data/historical/shots.sqlite",
        "/data/raw/shots_2025.zip",
        "/shots.sqlite",
        "/.sqlite",
        "/.sqlite3",
        "/.joblib",
        "/.zip",
        "/.csv",
        "/.env",
        "/.env.local",
        "/.git/config",
        "/.vercel/project.json",
        "/.python-version",
        "/sqlite",
        "/joblib",
        "/zip",
        "/csv",
        "/db",
        "/demo_manifest.json",
        "/pyproject.toml",
        "/requirements.txt",
        "/src/nhl_shot_quality/data.py",
        "/backend/main.py",
        "/demo_api/index.py",
        "/nhl_demo/trust_anchor.py",
        "/foo.joblib",
        "/%2eenv",
        "/foo/%2esqlite",
        "http://testserver//artifacts/xg_model.joblib",
        "http://testserver//artifacts/not_an_ext",
    ],
)
def test_protected_paths_docs_and_bare_extensions_return_404(tmp_path: Path, path: str):
    with _client_ctx(tmp_path) as client:
        resp = client.get(path)
        assert resp.status_code == 404, f"{path} returned {resp.status_code}"
        assert resp.json() == {"detail": "Not found."}
        _assert_security_headers(resp)


def test_unhandled_exception_returns_safe_500_with_security_headers(tmp_path: Path):
    from fastapi import FastAPI
    from nhl_demo.security import DemoSecurityMiddleware

    boom_app = FastAPI()
    boom_app.add_middleware(DemoSecurityMiddleware)

    @boom_app.get("/boom")
    def _boom():
        raise RuntimeError("/secret/local/path boom")

    client = TestClient(boom_app, raise_server_exceptions=False)
    resp = client.get("/boom")
    assert resp.status_code == 500
    assert resp.json() == {"detail": "Internal server error."}
    assert "/secret/local/path" not in resp.text
    _assert_security_headers(resp)
