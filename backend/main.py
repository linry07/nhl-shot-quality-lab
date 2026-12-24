from contextlib import asynccontextmanager
from pathlib import Path

import joblib
import pandas as pd
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field

from backend.evaluation import router as evaluation_router
from backend.historical import router as historical_router

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_MODEL_PATH = PROJECT_ROOT / "artifacts/xg_model.joblib"


# Define the information needed for one shot
class ShotInput(BaseModel):
    shotDistance: float = Field(ge=0)
    shotAngle: float
    shotRebound: int = Field(ge=0, le=1)
    shotRush: int = Field(ge=0, le=1)
    shotType: str


def create_app(model_path: Path | None = None) -> FastAPI:
    resolved_model_path = model_path if model_path is not None else DEFAULT_MODEL_PATH

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if not resolved_model_path.is_file():
            raise FileNotFoundError(
                f"Model artifact not found at {resolved_model_path}. "
                "Place an approved copy of artifacts/xg_model.joblib locally "
                "(see README.md and docs/MODEL_PROVENANCE.md)."
            )
        # Only load trusted joblib artifacts.
        app.state.model = joblib.load(resolved_model_path)
        yield

    app = FastAPI(title="NHL Shot Quality Lab", lifespan=lifespan)
    app.include_router(historical_router)
    app.include_router(evaluation_router)

    @app.get("/health")
    def health():
        return {"status": "ok"}

    @app.post("/predict")
    def predict(shot: ShotInput, request: Request):
        model = getattr(request.app.state, "model", None)
        if model is None:
            raise HTTPException(
                status_code=503,
                detail=(
                    "Prediction model is not loaded. Start the app with lifespan "
                    "enabled and artifacts/xg_model.joblib present."
                ),
            )
        shot_data = shot.model_dump()

        # Automatically generate our engineered feature
        shot_data["distanceSquared"] = shot_data["shotDistance"] ** 2

        shot_df = pd.DataFrame([shot_data])

        probability = float(model.predict_proba(shot_df)[0, 1])

        return {"xg": probability}

    return app


app = create_app()
