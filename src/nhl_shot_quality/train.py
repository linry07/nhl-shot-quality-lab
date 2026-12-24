"""Train on 2023-24, select using 2024-25, test on 2025-26 once.

This is a starter experiment. Do NOT retune using the held-out test season.
"""

import argparse
import json
from pathlib import Path

import joblib

from nhl_shot_quality.data import load_season
from nhl_shot_quality.modeling import build_model, evaluate


def run_training(data_dir: Path, output_dir: Path) -> dict:
    train = load_season(2023, data_dir)
    valid = load_season(2024, data_dir)
    test = load_season(2025, data_dir)

    for name, frame in [("train", train), ("validation", valid), ("test", test)]:
        if frame.empty or frame["goal"].nunique() != 2:
            raise ValueError(f"{name} split must contain both goals and non-goals")

    models = {}
    for name, contextual in [("geometry", False), ("contextual", True)]:
        model = build_model(contextual=contextual)
        model.fit(train, train["goal"])
        models[name] = {"model": model, "validation": evaluate(model, valid)}

    best_name = min(models, key=lambda name: models[name]["validation"]["brier_score"])
    best_model = models[best_name]["model"]

    # Evaluate test season only after deciding which model to use.
    summary = {
        "source": "https://moneypuck.com/data.htm",
        "attribution": "MoneyPuck.com — noncommercial use with attribution",
        "split": {"train": "2023-24", "validation": "2024-25", "test": "2025-26"},
        "selection_metric": "validation Brier score (lower is better)",
        "validation": {name: item["validation"] for name, item in models.items()},
        "selected_model": best_name,
        "test": evaluate(best_model, test),
    }

    output_dir.mkdir(parents=True, exist_ok=True)
    model_path = output_dir / "shot_model.joblib"
    # Only load artifacts that you created/trust: joblib is pickle-based.
    joblib.dump({"model": best_model, "selected_model": best_name}, model_path)
    (output_dir / "metrics.json").write_text(json.dumps(summary, indent=2) + "\n")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, default=Path("data/raw"))
    parser.add_argument("--output-dir", type=Path, default=Path("artifacts"))
    args = parser.parse_args()
    summary = run_training(args.data_dir, args.output_dir)
    print(json.dumps(summary, indent=2))
    print(f"Model and metrics written to {args.output_dir}/")


if __name__ == "__main__":
    main()
