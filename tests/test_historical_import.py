"""Unit tests for the streaming stdlib historical importer (synthetic ZIPs only)."""

from __future__ import annotations

import csv
import io
import json
from pathlib import Path
import sqlite3
import zipfile

import pytest

from nhl_shot_quality.historical_import import import_seasons
from nhl_shot_quality.historical_schema import REQUIRED_CSV_COLUMNS


def _write_synthetic_zip(
    zip_path: Path,
    rows: list[dict[str, str]],
    extra_cols: list[str] | None = None,
) -> None:
    fieldnames = list(REQUIRED_CSV_COLUMNS) + (extra_cols or [])
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=fieldnames)
    writer.writeheader()
    for row in rows:
        full = {col: "" for col in fieldnames}
        full.update(row)
        writer.writerow(full)
    with zipfile.ZipFile(zip_path, "w") as zf:
        zf.writestr(zip_path.stem + ".csv", buf.getvalue())


def _sample_row(**overrides: str) -> dict[str, str]:
    base = {
        "season": "2023",
        "game_id": "20001",
        "id": "10",
        "shotID": "0",
        "period": "1",
        "time": "61",
        "isPlayoffGame": "0",
        "teamCode": "CAR",
        "homeTeamCode": "CAR",
        "awayTeamCode": "NYI",
        "isHomeTeam": "1.0",
        "shooterPlayerId": "8478427.0",
        "shooterName": "Sebastian Aho",
        "goalieIdForShot": "8478009.0",
        "goalieNameForShot": "Ilya Sorokin",
        "event": "SHOT",
        "goal": "0",
        "shotWasOnGoal": "1.0",
        "shotType": "wrist",
        "shotRebound": "0",
        "shotRush": "0",
        "shotOnEmptyNet": "0",
        "xCord": "59",
        "yCord": "-26",
        "xCordAdjusted": "59",
        "yCordAdjusted": "-26",
        "shotDistance": "39.6988664826",
        "shotAngle": "-40.91438322",
        "xGoal": "0.04",
    }
    base.update(overrides)
    return base


def test_import_handles_schema_drift_coercion_aliases_and_zones(tmp_path: Path):
    raw_dir = tmp_path / "raw"
    raw_dir.mkdir()
    db_path = tmp_path / "historical.sqlite"

    # Season 2023: float-formatted IDs, two Sebastian Ahos, duplicate shotID across games,
    # empty-net sentinel goalieId=0.0, blank shotType, behind goal & outside OZ & y=-43.
    _write_synthetic_zip(
        raw_dir / "shots_2023.zip",
        [
            _sample_row(id="10", shotID="0", game_id="20001", event="GOAL", goal="1", xGoal="0.20"),
            _sample_row(
                id="11",
                shotID="0",  # Same shotID as game 20001 — valid because (season, game_id, id) differs
                game_id="30417",
                isPlayoffGame="1",
                teamCode="NYI",
                isHomeTeam="0.0",
                shooterPlayerId="8480222.0",
                shooterName="Sebastian Aho",
                goalieIdForShot="0.0",
                goalieNameForShot="",
                event="MISS",
                goal="0",
                shotWasOnGoal="0.0",
                shotType="",
                shotOnEmptyNet="1",
                xCord="-20",
                yCord="-43",
                xCordAdjusted="20",
                yCordAdjusted="43",
                shotDistance="81.271",
                shotAngle="31.9",
                xGoal="0.15",
            ),
            _sample_row(
                id="12",
                shotID="1",
                game_id="20001",
                shooterPlayerId="8477505.0",
                shooterName="Alex Wennberg",
                xCord="92",
                yCord="30",
                xCordAdjusted="92",
                yCordAdjusted="30",
                shotDistance="30.15",
                shotAngle="84.29",
                xGoal="0.01",
            ),
            _sample_row(
                id="13",
                shotID="2",
                game_id="20001",
                shooterPlayerId="8477505.0",
                shooterName="Alexander Wennberg",
                xCord="99",
                yCord="42",
                xCordAdjusted="99",
                yCordAdjusted="42",
                shotDistance="43.17",
                shotAngle="76.6",
                xGoal="0.01",
            ),
            _sample_row(
                id="14",
                shotID="3",
                game_id="20001",
                shooterPlayerId="8477505.0",
                shooterName="Alexander Wennberg",
                xCord="88",
                yCord="41",
                xCordAdjusted="88",
                yCordAdjusted="41",
                shotDistance="41.01",
                shotAngle="88.6",
                xGoal="0.01",
            ),
        ],
    )

    # Season 2024: extra empty columns mirroring real schema drift
    _write_synthetic_zip(
        raw_dir / "shots_2024.zip",
        [
            _sample_row(
                season="2024",
                game_id="20002",
                id="5",
                shotID="0",
                isHomeTeam="1",
                shooterPlayerId="8478427",
                goalieIdForShot="8478009",
                shotWasOnGoal="1",
                xCord="80",
                yCord="-43",
                xCordAdjusted="80",
                yCordAdjusted="-43",
                shotDistance="43.93",
                shotAngle="-77.9",
                xGoal="0.05",
            )
        ],
        extra_cols=["gameOver", "playoffGame", "roadTeamCode", "shotGoalProbability"],
    )

    summary_1 = import_seasons([2023, 2024], raw_dir=raw_dir, db_path=db_path, batch_size=2)
    assert summary_1["total_rows_in_db"] == 6

    # Re-importing must be strictly idempotent (zero duplicate rows).
    summary_2 = import_seasons([2023, 2024], raw_dir=raw_dir, db_path=db_path, batch_size=2)
    assert summary_2["total_rows_in_db"] == 6

    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        assert conn.execute("SELECT COUNT(*) FROM historical_shots").fetchone()[0] == 6

        # Empty-net sentinel goalieIdForShot=0.0 normalized to NULL while preserving is_empty_net=1
        en_row = conn.execute(
            "SELECT goalie_id, is_empty_net, shot_type, x_adj, y_adj, zone_class "
            "FROM historical_shots WHERE season=2023 AND game_id=30417 AND event_id=11"
        ).fetchone()
        assert en_row["goalie_id"] is None
        assert en_row["is_empty_net"] == 1
        assert en_row["shot_type"] == "UNKNOWN"
        assert en_row["x_adj"] == 20.0 and en_row["y_adj"] == 43.0
        assert en_row["zone_class"] == "outside_oz"

        # Behind-goal and rounded corner retained un-clamped
        zones = {
            r["event_id"]: r["zone_class"]
            for r in conn.execute(
                "SELECT event_id, zone_class FROM historical_shots WHERE season=2023 AND game_id=20001"
            ).fetchall()
        }
        assert zones[12] == "behind_goal"
        assert zones[14] == "rounded_corner"

        y43_zone = conn.execute(
            "SELECT y_adj, zone_class FROM historical_shots WHERE season=2024 AND game_id=20002"
        ).fetchone()
        assert y43_zone["y_adj"] == -43.0
        assert y43_zone["zone_class"] == "outside_boards"

        # Same-name disambiguation: two distinct Sebastian Aho player IDs
        ahos = conn.execute(
            "SELECT player_id, display_name FROM players WHERE display_name = 'Sebastian Aho' ORDER BY player_id"
        ).fetchall()
        assert [r["player_id"] for r in ahos] == [8478427, 8480222]

        # Name alias merging for Wennberg: most frequent wins display_name, both stored in aliases_json
        wenn = conn.execute(
            "SELECT display_name, aliases_json FROM players WHERE player_id = 8477505"
        ).fetchone()
        assert wenn["display_name"] == "Alexander Wennberg"
        assert json.loads(wenn["aliases_json"]) == ["Alex Wennberg", "Alexander Wennberg"]
    finally:
        conn.close()


def test_import_rolls_back_season_on_bad_row(tmp_path: Path):
    raw_dir = tmp_path / "raw"
    raw_dir.mkdir()
    db_path = tmp_path / "historical.sqlite"

    _write_synthetic_zip(raw_dir / "shots_2023.zip", [_sample_row(id="1", event="GOAL", goal="1")])
    import_seasons([2023], raw_dir=raw_dir, db_path=db_path)

    # Second run has valid row 1 then invalid event on row 2 -> entire 2023 tx must roll back.
    _write_synthetic_zip(
        raw_dir / "shots_2023.zip",
        [
            _sample_row(id="2", event="SHOT", goal="0"),
            _sample_row(id="3", event="INVALID_EVENT", goal="0"),
        ],
    )
    with pytest.raises(ValueError, match="Unexpected event"):
        import_seasons([2023], raw_dir=raw_dir, db_path=db_path, batch_size=1)

    conn = sqlite3.connect(db_path)
    try:
        ids = [r[0] for r in conn.execute("SELECT event_id FROM historical_shots WHERE season=2023").fetchall()]
        assert ids == [1]
    finally:
        conn.close()
