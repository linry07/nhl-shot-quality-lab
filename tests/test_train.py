import zipfile

import numpy as np
import pandas as pd

from nhl_shot_quality.train import run_training
from nhl_shot_quality.predict import predict_at_point


def test_pipeline_end_to_end_on_synthetic_data(tmp_path):
    """Smoke test only. Synthetic data must never be presented as real NHL metrics."""
    rng = np.random.default_rng(42)
    data_dir = tmp_path / "raw"
    data_dir.mkdir()
    for season in (2023, 2024, 2025):
        n = 120
        frame = pd.DataFrame({
            "shotDistance": rng.uniform(6, 60, n),
            "shotAngle": rng.uniform(-60, 60, n),
            "shotRebound": rng.integers(0, 2, n),
            "shotRush": rng.integers(0, 2, n),
            "shotType": rng.choice(["WRIST", "SLAP", "BACK"], n),
            "event": ["GOAL" if i % 8 == 0 else "SHOT" for i in range(n)],
            "shotOnEmptyNet": [0] * n,
        })
        with zipfile.ZipFile(data_dir / f"shots_{season}.zip", "w") as zf:
            zf.writestr(f"shots_{season}.csv", frame.to_csv(index=False))
    output_dir = tmp_path / "artifacts"
    summary = run_training(data_dir, output_dir)
    assert summary["selected_model"] in {"geometry", "contextual"}
    assert 0 <= summary["test"]["brier_score"] <= 1
    assert (output_dir / "shot_model.joblib").exists()
    assert (output_dir / "metrics.json").exists()
    prediction = predict_at_point(output_dir / "shot_model.joblib", 70, 10, "WRIST")
    assert 0 <= prediction["goal_probability"] <= 1
