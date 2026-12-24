from pathlib import Path
from sklearn.metrics import brier_score_loss
import matplotlib.pyplot as plt
import joblib

from nhl_shot_quality.data import load_season
from nhl_shot_quality.modeling import build_model, evaluate

# Load training and validation data
train = load_season(2023, Path("data/raw"))
valid = load_season(2024, Path("data/raw"))

# Create the new feature
train["distanceSquared"] = train["shotDistance"] ** 2
valid["distanceSquared"] = valid["shotDistance"] ** 2

print(train[["shotDistance", "distanceSquared"]].head())

# Create two logistic regression models
original = build_model(contextual=True)

with_feature = build_model(
    contextual=True,
    include_close_rebound=True
)

with_squared_distance = build_model(
    contextual=True,
    include_distance_squared=True
)

# Next: Train both models!
original.fit(train, train["goal"])
with_feature.fit(train, train["goal"])
with_squared_distance.fit(train, train["goal"])

original_predictions = original.predict_proba(valid)[:, 1]
original_brier = brier_score_loss(valid["goal"], original_predictions)

feature_predictions = with_feature.predict_proba(valid)[:, 1]
feature_brier = brier_score_loss(valid["goal"], feature_predictions)

squared_predictions = with_squared_distance.predict_proba(valid)[:, 1]
squared_brier = brier_score_loss(valid["goal"], squared_predictions)
print(f"Squared Distance Brier Score: {squared_brier:.6f}")

print(f"Original Brier Score: {original_brier:.6f}")
print(f"Enhanced Brier Score: {feature_brier:.6f}")


import pandas as pd

calibration_df = pd.DataFrame({
    "predicted": original_predictions,
    "actual": valid["goal"].to_numpy()
})

print(calibration_df.head())

calibration_df["probability_group"] = pd.cut(
    calibration_df["predicted"],
    bins=[0, 0.05, 0.10, 0.15, 0.20, 1.0],
    include_lowest=True
)

print(calibration_df.head())

# Average predicted probability in each group
average_predicted = calibration_df.groupby(
    "probability_group", observed=True
)["predicted"].mean()

# Actual scoring percentage in each group
actual_goal_rate = calibration_df.groupby(
    "probability_group", observed=True
)["actual"].mean()

print("Average Predicted Probabilities:")
print(average_predicted.map(lambda x: f"{x:.2%}"))

print("\nActual Goal Rates:")
print(actual_goal_rate.map(lambda x: f"{x:.2%}"))

group_counts = calibration_df.groupby(
    "probability_group", observed=True
).size()

print(group_counts)

x = average_predicted.values
y = actual_goal_rate.values

plt.figure(figsize=(8, 5))

# Plot actual calibration results
plt.plot(x, y, marker="o")

# Plot perfect calibration line
plt.plot([0, 0.3], [0, 0.3], linestyle="--")

plt.title("NHL xG Model Calibration")
plt.xlabel("Predicted Goal Probability")
plt.ylabel("Actual Goal Rate")
plt.savefig("artifacts/calibration_plot.png")
plt.close()


Path("artifacts").mkdir(exist_ok=True)

joblib.dump(
    with_squared_distance,
    "artifacts/xg_model.joblib"
)

print("Model saved successfully!")