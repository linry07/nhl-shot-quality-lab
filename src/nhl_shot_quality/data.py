"""Load a limited, pre-shot-only set of MoneyPuck fields.

We deliberately DON'T ingest xGoal, post-shot outcomes (other than event as
our target), or goalie actions such as shotWasOnGoal. Avoiding accidental data
leakage is more important than collecting every available column.
"""

from pathlib import Path
import zipfile

import pandas as pd

NUMERIC_FEATURES = ["shotDistance", "shotAngle", "shotRebound", "shotRush"]
CATEGORICAL_FEATURES = ["shotType"]
FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES
REQUIRED_COLUMNS = set(FEATURES + ["event", "shotOnEmptyNet"])
EVENTS = {"GOAL", "SHOT", "MISS"}


def load_season(season: int, data_dir: Path = Path("data/raw")) -> pd.DataFrame:
    zip_path = Path(data_dir) / f"shots_{season}.zip"
    if not zip_path.is_file():
        raise FileNotFoundError(
            f"Missing {zip_path}. First run: "
            "python -m nhl_shot_quality.download --seasons 2023 2024 2025"
        )
    with zipfile.ZipFile(zip_path) as archive:
        candidates = [name for name in archive.namelist() if name.lower().endswith(".csv")]
        if len(candidates) != 1:
            raise ValueError(f"Expected one CSV in {zip_path}; found {candidates}")
        with archive.open(candidates[0]) as stream:
            df = pd.read_csv(stream, usecols=lambda c: c in REQUIRED_COLUMNS, low_memory=False)

    missing = REQUIRED_COLUMNS - set(df.columns)
    if missing:
        raise ValueError(f"{zip_path} is missing required columns: {sorted(missing)}")

    df["event"] = df["event"].astype("string").str.strip().str.upper()
    df = df.loc[df["event"].isin(EVENTS)].copy()

    # Empty-net attempts have fundamentally different odds. Start with a
    # non-empty-net model; empty-net shots can be modeled separately later.
    df["shotOnEmptyNet"] = pd.to_numeric(df["shotOnEmptyNet"], errors="coerce")
    df = df.loc[df["shotOnEmptyNet"] == 0].copy()
    for col in NUMERIC_FEATURES:
        df[col] = pd.to_numeric(df[col], errors="coerce")
    df["shotAngle"] = df["shotAngle"].abs()
    df["shotType"] = df["shotType"].fillna("UNKNOWN").astype(str).str.strip().str.upper()
    df.loc[df["shotType"] == "", "shotType"] = "UNKNOWN"

    # Drop observations with missing geometric features rather than inventing
    # locations; model may impute a missing rebound/rush indicator if needed.
    df = df.dropna(subset=["shotDistance", "shotAngle"])
    df = df.loc[df["shotDistance"].between(0, 200) & df["shotAngle"].between(0, 180)]
    df["goal"] = (df["event"] == "GOAL").astype(int)
    df["season"] = season
    df["close_rebound"] = (
        (df["shotDistance"] <= 20) & 
        (df["shotRebound"] == 1)
    ).astype(int)
    return df.loc[:, FEATURES + ["close_rebound", "goal", "season"]].reset_index(drop=True)
