"""FastAPI application factory for the lean Vercel Hobby demo service."""

from __future__ import annotations

from contextlib import asynccontextmanager
import json
import math
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
import pandas as pd
from pydantic import ValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException

from nhl_demo.contracts import DemoShotInput, build_feature_row
from nhl_demo.manifest import verify_and_load_runtime_artifacts
from nhl_demo.security import (
    DemoSecurityMiddleware,
    parse_strict_json_object,
    safe_json_response,
)

SERVICE_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_MANIFEST_PATH = SERVICE_ROOT / "demo_manifest.json"
DEFAULT_ARTIFACTS_DIR = SERVICE_ROOT / "artifacts"


def create_demo_app(
    *,
    manifest_path: Path | None = None,
    artifacts_dir: Path | None = None,
    expected_manifest_sha256: str | None = None,
) -> FastAPI:
    resolved_manifest = manifest_path if manifest_path is not None else DEFAULT_MANIFEST_PATH
    resolved_artifacts = artifacts_dir if artifacts_dir is not None else DEFAULT_ARTIFACTS_DIR

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        verified = verify_and_load_runtime_artifacts(
            manifest_path=resolved_manifest,
            artifacts_dir=resolved_artifacts,
            expected_manifest_sha256=expected_manifest_sha256,
        )
        app.state.model = verified.model
        app.state.evaluation_payload = verified.evaluation_payload
        app.state.manifest_sha256 = verified.manifest_sha256
        yield

    app = FastAPI(
        title="NHL Shot Quality Lab Demo",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )
    app.add_middleware(DemoSecurityMiddleware)

    @app.exception_handler(StarletteHTTPException)
    async def _safe_http_exception(_request: Request, exc: StarletteHTTPException):
        return safe_json_response(exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def _safe_validation_exception(_request: Request, _exc: RequestValidationError):
        return safe_json_response(422)

    @app.exception_handler(Exception)
    async def _safe_unhandled_exception(_request: Request, _exc: Exception):
        return safe_json_response(500)

    @app.get("/health")
    def health(request: Request):
        model_ok = getattr(request.app.state, "model", None) is not None
        eval_ok = getattr(request.app.state, "evaluation_payload", None) is not None
        if not (model_ok and eval_ok):
            return JSONResponse(status_code=503, content={"status": "unavailable"})
        return {"status": "ok"}

    @app.post("/predict")
    async def predict(request: Request):
        model = getattr(request.app.state, "model", None)
        if model is None:
            return safe_json_response(503)

        raw_body = await request.body()
        try:
            payload = parse_strict_json_object(raw_body)
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError):
            return safe_json_response(400)

        try:
            shot = DemoShotInput.model_validate(payload)
        except ValidationError:
            return safe_json_response(422)

        shot_df = pd.DataFrame([build_feature_row(shot)])
        probability = float(model.predict_proba(shot_df)[0, 1])
        if not math.isfinite(probability) or probability < 0.0 or probability > 1.0:
            return safe_json_response(500)

        return {"xg": probability}

    @app.get("/evaluation/benchmark")
    def get_benchmark(request: Request):
        payload = getattr(request.app.state, "evaluation_payload", None)
        if payload is None:
            return safe_json_response(503)
        return payload

    return app
