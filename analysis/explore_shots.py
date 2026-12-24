from pathlib import Path
from nhl_shot_quality.data import load_season

import pandas as pd
import matplotlib.pyplot as plt
import matplotlib.ticker as mtick

# Load Data
df = load_season(2023, Path("data/raw"))

# Basic Dataset Statistics
print(df.shape)
print(df.head())
print(df.columns.tolist())

# Total Shots Taken 2023-24
shots = len(df)
print("Total Shots: ", shots)

# Percentage of Shots Resulting in Goals 2023-24
goal_percentage = df['goal'].mean()
print(f"Percentage of Shots Resulting in Goals: {goal_percentage:.2%}")

# Analyze goal percentage by shot distance
df["distance_group"] = pd.cut(
    df["shotDistance"],
    bins=[0, 15, 30, 45, float("inf")]
)

goal_rates = df.groupby("distance_group", observed=True)["goal"].mean()
print(goal_rates.map(lambda x: f"{x:.2%}"))

# Do rebounds increase scoring probability?
rebound_rates = df.groupby("shotRebound", observed=True)["goal"].mean()
print(rebound_rates.map(lambda x: f"{x:.2%}"))

# Bar Chart
x = goal_rates.index.astype(str)
y = goal_rates.values * 100

plt.figure(figsize=(8, 5))
plt.bar(x, y)
plt.title("NHL Scoring Rate by Shot Distance")
plt.xlabel("Shot Distance (feet)")
plt.ylabel("Goal Percentage")
plt.tight_layout()
plt.savefig("artifacts/goal_rate_by_distance.png")
plt.close()

# Rebound Chart
plt.figure(figsize=(8, 5))

x = ["non_rebound", "rebound"]
y = rebound_rates.values * 100
plt.bar(x,y)
plt.xlabel("Rebound or Non-Rebound")
plt.ylabel("Goal Percentage (%)")
plt.tight_layout()
plt.savefig("artifacts/goal_rate_by_rebound.png")
plt.close()

# Compare rebound vs non-rebound scoring rates at different distances
distance_rebound_rates= df.groupby(
    ["distance_group", "shotRebound"],
    observed=True
)["goal"].mean()

print(distance_rebound_rates)

print(
    df.groupby(
        ["distance_group", "shotRebound"],
        observed=True
    )["goal"].count()
)

# Grouped Bar Chart: Rebound vs Non-Rebound by Distance
comparison = distance_rebound_rates.unstack()
print(comparison)

(comparison * 100).plot(kind="bar")
plt.title("Rebound vs Non-Rebound Scoring Rate by Distance")
plt.xlabel("Shot Distance (feet)")
plt.ylabel("Goal Percentage (%)")
plt.xticks(rotation=0)
plt.tight_layout()
plt.legend(["Non-Rebound", "Rebound"])
plt.savefig("artifacts/grouped_goal_rate_by_rebound.png")
plt.close()


# Feature Engineering

# Create a new column called "close_rebound"
df["close_rebound"] = (
    (df["shotDistance"] <= 20) & 
    (df["shotRebound"] == 1)
).astype(int)

close_percentage = df.groupby("close_rebound")["goal"].mean()

print(close_percentage.map(lambda x: f"{x:.2%}"))

# New column
df["distanceSquared"] = df["shotDistance"] ** 2

print(df[["shotDistance", "distanceSquared"]].head())