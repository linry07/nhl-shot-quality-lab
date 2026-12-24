from pathlib import Path
import joblib

from nhl_shot_quality.data import load_season

model = joblib.load("artifacts/xg_model.joblib")
print("Model loaded successfully!")

# Get one example shot
shot = load_season(2024, Path("data/raw")).iloc[[0]].copy()

# Calculate the feature our model expects
shot["distanceSquared"] = shot["shotDistance"] ** 2

# Predict the probability of scoring
probability = model.predict_proba(shot)[0, 1]

print(f"Predicted xG: {probability:.2%}")

print(shot[[
    "shotDistance",
    "shotAngle",
    "shotRebound",
    "shotRush",
    "shotType"
]].iloc[0].to_json())