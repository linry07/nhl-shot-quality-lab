"""Small CLI proving a shot clicked on a rink can feed the trained model."""

import argparse
from pathlib import Path

import joblib
import pandas as pd

from nhl_shot_quality.geometry import shot_geometry


def predict_at_point(model_path: Path, x: float, y: float, shot_type: str,
                     rebound: bool = False, rush: bool = False) -> dict:
    distance, angle = shot_geometry(x, y)
    # Never load a joblib artifact from an untrusted source.
    payload = joblib.load(model_path)
    model = payload["model"]
    row = pd.DataFrame([{
        "shotDistance": distance,
        "shotAngle": angle,
        "shotRebound": int(rebound),
        "shotRush": int(rush),
        "shotType": shot_type.strip().upper(),
    }])
    if payload["selected_model"] == "contextual":
        categories = model.named_steps["preprocess"].named_transformers_["categorical"].categories_[0]
        if row.at[0, "shotType"] not in categories:
            raise ValueError(f"Unknown shot type {shot_type!r}. Available: {', '.join(categories)}")
    p = float(model.predict_proba(row)[0, 1])
    return {"distance_ft": round(distance, 2), "angle_deg": round(angle, 2),
            "goal_probability": p, "percent": round(100 * p, 2)}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--x", type=float, required=True)
    parser.add_argument("--y", type=float, required=True)
    parser.add_argument("--shot-type", default="WRIST")
    parser.add_argument("--rebound", action="store_true")
    parser.add_argument("--rush", action="store_true")
    parser.add_argument("--model", type=Path, default=Path("artifacts/shot_model.joblib"))
    args = parser.parse_args()
    result = predict_at_point(args.model, args.x, args.y,
                              args.shot_type, args.rebound, args.rush)
    print(f"Shot from ({args.x:.1f}, {args.y:.1f}) on normalized rink")
    print(f"Distance: {result['distance_ft']} ft; angle: {result['angle_deg']}°")
    print(f"Predicted P(goal | unblocked attempt): {result['percent']}%")


if __name__ == "__main__":
    main()
