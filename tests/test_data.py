import zipfile
import pandas as pd

from nhl_shot_quality.data import load_season


def test_load_excludes_empty_net_and_goal_leakage(tmp_path):
    frame = pd.DataFrame({
        "shotDistance": [10, 20, 30, 40],
        "shotAngle": [-20, 5, 3, 10],
        "shotRebound": [0, 1, 0, 0],
        "shotRush": [0, 0, 1, 0],
        "shotType": ["wrist", "Slap", "Wrist", "Wrist"],
        "event": ["GOAL", "MISS", "GOAL", "BLOCK"],
        "shotOnEmptyNet": [0, 0, 1, 0],
        "xGoal": [0.99, 0.99, 0.99, 0.99],
        "shotWasOnGoal": [1, 0, 1, 0],
    })
    with zipfile.ZipFile(tmp_path / "shots_2023.zip", "w") as zf:
        zf.writestr("shots_2023.csv", frame.to_csv(index=False))
    result = load_season(2023, tmp_path)
    assert len(result) == 2
    assert result["goal"].tolist() == [1, 0]
    assert result["shotAngle"].tolist() == [20, 5]
    assert result["shotType"].tolist() == ["WRIST", "SLAP"]
    assert "xGoal" not in result
    assert "shotWasOnGoal" not in result
    assert "event" not in result
