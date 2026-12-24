"""API tests for read-only /historical/* routes (synthetic fixture DB only)."""

from __future__ import annotations

import csv
import io
import math
from pathlib import Path
import zipfile

from fastapi import FastAPI
from fastapi.testclient import TestClient
import joblib
import numpy as np
import pandas as pd
import pytest

from backend.historical import router as historical_router
from backend.main import create_app
from nhl_shot_quality.historical_import import import_seasons
from nhl_shot_quality.historical_schema import REQUIRED_CSV_COLUMNS
from nhl_shot_quality.modeling import build_model


def _historical_test_app() -> FastAPI:
    hist_app = FastAPI()
    hist_app.include_router(historical_router)
    return hist_app


def _fit_synthetic_predict_model(path: Path) -> None:
    # Test-only synthetic fixture; never writes to or replaces artifacts/.
    df = pd.DataFrame({
        "shotDistance": [10.0, 15.0, 35.0, 50.0, 12.0, 45.0],
        "shotAngle": [5.0, 15.0, 30.0, 45.0, 10.0, 50.0],
        "shotRebound": [1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
        "shotRush": [0.0, 1.0, 0.0, 0.0, 0.0, 0.0],
        "shotType": ["WRIST", "SNAP", "SLAP", "WRIST", "BACK", "UNKNOWN"],
        "distanceSquared": [100.0, 225.0, 1225.0, 2500.0, 144.0, 2025.0],
    })
    y = np.array([1, 1, 0, 0, 1, 0])
    pipe = build_model(contextual=True, include_distance_squared=True)
    pipe.fit(df, y)
    joblib.dump(pipe, path)


def _write_zip(path: Path, rows: list[dict[str, str]]) -> None:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=list(REQUIRED_CSV_COLUMNS))
    writer.writeheader()
    for row in rows:
        full = {col: "" for col in REQUIRED_CSV_COLUMNS}
        full.update(row)
        writer.writerow(full)
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr(path.stem + ".csv", buf.getvalue())


def _row(**overrides: str) -> dict[str, str]:
    base = {
        "season": "2023",
        "game_id": "20001",
        "id": "10",
        "shotID": "0",
        "period": "1",
        "time": "100",
        "isPlayoffGame": "0",
        "teamCode": "CAR",
        "homeTeamCode": "CAR",
        "awayTeamCode": "NYI",
        "isHomeTeam": "1",
        "shooterPlayerId": "8478427",
        "shooterName": "Sebastian Aho",
        "goalieIdForShot": "8478009",
        "goalieNameForShot": "Ilya Sorokin",
        "event": "SHOT",
        "goal": "0",
        "shotWasOnGoal": "1",
        "shotType": "WRIST",
        "shotRebound": "0",
        "shotRush": "0",
        "shotOnEmptyNet": "0",
        "xCord": "69",
        "yCord": "0",
        "xCordAdjusted": "69",
        "yCordAdjusted": "0",
        "shotDistance": "20.0",
        "shotAngle": "0.0",
        "xGoal": "0.10",
    }
    base.update(overrides)
    return base


@pytest.fixture()
def seeded_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    raw_dir = tmp_path / "raw"
    raw_dir.mkdir()
    db_path = tmp_path / "shots.sqlite"

    _write_zip(
        raw_dir / "shots_2023.zip",
        [
            _row(id="10", event="GOAL", goal="1", shotType="WRIST", xCordAdjusted="79", yCordAdjusted="0", shotDistance="10", xGoal="0.25"),
            _row(id="11", event="SHOT", goal="0", shotType="SLAP", xCordAdjusted="69", yCordAdjusted="10", shotDistance="22.36", xGoal="0.05"),
            _row(
                id="12",
                event="MISS",
                goal="0",
                shotWasOnGoal="0",
                shotType="",
                shooterPlayerId="8480222",
                shooterName="Sebastian Aho",
                teamCode="NYI",
                isHomeTeam="0",
                xCordAdjusted="21",
                yCordAdjusted="43",
                shotDistance="80.4",
                xGoal="0.02",
            ),
            _row(
                id="13",
                game_id="30001",
                isPlayoffGame="1",
                event="GOAL",
                goal="1",
                shotOnEmptyNet="1",
                goalieIdForShot="0",
                goalieNameForShot="",
                shooterPlayerId="8477505",
                shooterName="Alex Wennberg",
                teamCode="ARI",
                homeTeamCode="ARI",
                xCordAdjusted="92",
                yCordAdjusted="30",
                shotDistance="30.15",
                shotAngle="84.29",
                xGoal="0.40",
            ),
            _row(
                id="14",
                game_id="30001",
                isPlayoffGame="1",
                event="SHOT",
                goal="0",
                shooterPlayerId="8477505",
                shooterName="Alexander Wennberg",
                teamCode="ARI",
                homeTeamCode="ARI",
                xCordAdjusted="88",
                yCordAdjusted="41",
                shotDistance="41.01",
                shotAngle="88.6",
                xGoal="0.03",
            ),
        ],
    )
    _write_zip(
        raw_dir / "shots_2024.zip",
        [
            _row(
                season="2024",
                game_id="20002",
                id="20",
                event="GOAL",
                goal="1",
                teamCode="UTA",
                homeTeamCode="UTA",
                shooterPlayerId="8480012",
                shooterName="Elias Pettersson",
                xCordAdjusted="70",
                yCordAdjusted="-5",
                shotDistance="19.65",
                shotAngle="-14.7",
                xGoal="0.12",
            ),
            _row(
                season="2024",
                game_id="20002",
                id="21",
                event="MISS",
                goal="0",
                shotWasOnGoal="0",
                teamCode="UTA",
                homeTeamCode="UTA",
                shooterPlayerId="8483678",
                shooterName="Elias Pettersson",
                xCordAdjusted="40",
                yCordAdjusted="-20",
                shotDistance="52.92",
                shotAngle="-22.2",
                xGoal="0.01",
            ),
        ],
    )
    import_seasons([2023, 2024], raw_dir=raw_dir, db_path=db_path)
    monkeypatch.setenv("HISTORICAL_DB_PATH", str(db_path))
    return db_path


def test_missing_db_returns_503_without_affecting_health_or_predict(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("HISTORICAL_DB_PATH", str(tmp_path / "does_not_exist.sqlite"))
    synth_model_path = tmp_path / "synthetic_xg_model.joblib"
    _fit_synthetic_predict_model(synth_model_path)
    test_app = create_app(model_path=synth_model_path)
    with TestClient(test_app) as client:
        for ep in ("/historical/metadata", "/historical/summary", "/historical/shots", "/historical/bins"):
            resp = client.get(ep)
            assert resp.status_code == 503
            assert "historical_import" in resp.json()["detail"]

        assert client.get("/health").status_code == 200
        pred = client.post(
            "/predict",
            json={
                "shotDistance": 20,
                "shotAngle": 0,
                "shotRebound": 0,
                "shotRush": 0,
                "shotType": "WRIST",
            },
        )
        assert pred.status_code == 200
        assert 0.0 <= pred.json()["xg"] <= 1.0


def test_metadata_keeps_all_selectors_and_disambiguates_players(seeded_db: Path):
    client = TestClient(_historical_test_app())
    # Filtering by team=UTA must still list all seasons and all teams in metadata
    resp = client.get("/historical/metadata", params={"team": "UTA", "q": "Elias"})
    assert resp.status_code == 200
    data = resp.json()
    assert [s["season"] for s in data["seasons"]] == [2023, 2024]
    team_codes = {t["team_code"] for t in data["teams"]}
    assert {"CAR", "NYI", "ARI", "UTA"}.issubset(team_codes)
    assert [p["player_id"] for p in data["players"]] == [8480012, 8483678]

    # Same-name disambiguation for Sebastian Aho
    aho_resp = client.get("/historical/metadata", params={"q": "Sebastian Aho"}).json()
    assert sorted(p["player_id"] for p in aho_resp["players"]) == [8478427, 8480222]

    # Alias search finds Wennberg by alternate name & exact ID
    w_alias = client.get("/historical/metadata", params={"q": "Alex Wennberg"}).json()
    assert [p["player_id"] for p in w_alias["players"]] == [8477505]
    assert "Alexander Wennberg" in w_alias["players"][0]["aliases"]

    w_id = client.get("/historical/metadata", params={"q": "8477505"}).json()
    assert w_id["players"][0]["player_id"] == 8477505

    # SQL metacharacters handled safely
    inj = client.get("/historical/metadata", params={"q": "' OR 1=1 --"}).json()
    assert inj["players"] == []


def test_summary_metrics_and_filter_parity_across_endpoints(seeded_db: Path):
    client = TestClient(_historical_test_app())

    # Default empty_net=include must match empty_net=all
    s_inc = client.get("/historical/summary").json()
    s_all = client.get("/historical/summary", params={"empty_net": "all"}).json()
    assert s_inc == {**s_all, "filters_applied": s_inc["filters_applied"]}
    assert s_inc["attempts"] == 7
    assert s_inc["goals"] == 3
    assert s_inc["shots_on_goal"] == 5
    assert s_inc["misses"] == 2
    assert s_inc["empty_net_attempts"] == 1
    assert s_inc["empty_net_goals"] == 1
    assert math.isclose(s_inc["shooting_pct_on_attempts"], 3 / 7)
    assert math.isclose(s_inc["shooting_pct_on_sog"], 3 / 5)
    assert math.isclose(s_inc["moneypuck_xg_sum"], 0.88)
    assert math.isclose(s_inc["goals_minus_xg"], 3 - 0.88)
    assert "unblocked_attempts" in s_inc["shooting_pct_on_attempts_label"].lower() or "unblocked" in s_inc["shooting_pct_on_attempts_label"].lower()
    assert "shots on goal" in s_inc["shooting_pct_on_sog_label"].lower()

    # Check parity across /summary, /shots, /bins for multiple filter sets
    for params in [
        {},
        {"empty_net": "exclude"},
        {"empty_net": "only"},
        {"playoff": "playoff"},
        {"playoff": "regular", "season": 2023},
        {"shooter_id": 8478427},
        {"team": "CAR"},
        {"zone": "outside_interactive"},
        {"zone": "behind_goal"},
    ]:
        summ = client.get("/historical/summary", params=params).json()
        shots = client.get("/historical/shots", params={**params, "page_size": 50}).json()
        bins = client.get("/historical/bins", params={**params, "bin_size": 2}).json()
        assert shots["total_count"] == summ["attempts"]
        assert bins["total_attempts"] == summ["attempts"]
        assert bins["total_goals"] == summ["goals"]
        assert sum(b["attempts"] for b in bins["bins"]) == summ["attempts"]
        assert sum(b["goals"] for b in bins["bins"]) == summ["goals"]


def test_bins_do_not_clamp_out_of_zone_and_pagination_is_stable(seeded_db: Path):
    client = TestClient(_historical_test_app())
    bins = client.get("/historical/bins", params={"bin_size": 2}).json()
    assert bins["clamped"] is False
    # Expect x=21 -> [20,22), x=92 -> [92,94), y=43 -> [42,44)
    coords = {(b["x0"], b["y0"]) for b in bins["bins"]}
    assert (20.0, 42.0) in coords
    assert (92.0, 30.0) in coords

    # Pagination has no duplicates/gaps across page_size=2
    seen_keys = []
    for page in range(1, 5):
        resp = client.get("/historical/shots", params={"page": page, "page_size": 2}).json()
        for item in resp["items"]:
            seen_keys.append((item["season"], item["game_id"], item["event_id"]))
    assert len(seen_keys) == 7
    assert len(set(seen_keys)) == 7

    # Zero-match selection returns null percentages cleanly
    empty = client.get("/historical/summary", params={"team": "BOS"}).json()
    assert empty["attempts"] == 0
    assert empty["shooting_pct_on_attempts"] is None
    assert empty["shooting_pct_on_sog"] is None
    assert empty["goals_minus_xg"] is None

    # Validation checks
    assert client.get("/historical/shots", params={"page_size": 201}).status_code == 422
    assert client.get("/historical/shots", params={"page": 0}).status_code == 422
    assert client.get("/historical/bins", params={"bin_size": 3}).status_code == 422
    assert client.get("/historical/summary", params={"team": "bad"}).status_code == 422
    assert client.get("/historical/summary", params={"shot_type": "DROP TABLE"}).status_code == 422
    assert client.get("/historical/summary", params={"season": 1999}).status_code == 422


def test_bins_expose_additive_xg_count_and_mean_with_null_xgoal(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    raw_dir = tmp_path / "raw_null_xg"
    raw_dir.mkdir()
    db_path = tmp_path / "null_xg.sqlite"
    _write_zip(
        raw_dir / "shots_2023.zip",
        [
            # Bin (68, 0): 1 shot with NULL xGoal -> count=0, mean=None
            _row(id="1", xCordAdjusted="69", yCordAdjusted="1", xGoal=""),
            # Bin (72, 0): 1 valid xGoal (0.20) + 1 NULL xGoal -> count=1, mean=0.20
            _row(id="2", xCordAdjusted="73", yCordAdjusted="1", xGoal="0.20"),
            _row(id="3", xCordAdjusted="73", yCordAdjusted="1", xGoal=""),
        ],
    )
    import_seasons([2023], raw_dir=raw_dir, db_path=db_path)
    monkeypatch.setenv("HISTORICAL_DB_PATH", str(db_path))

    client = TestClient(_historical_test_app())
    resp = client.get("/historical/bins", params={"bin_size": 2}).json()
    by_coord = {(b["x0"], b["y0"]): b for b in resp["bins"]}
    null_bin = by_coord[(68.0, 0.0)]
    assert null_bin["attempts"] == 1
    assert null_bin["moneypuck_xg_count"] == 0
    assert null_bin["moneypuck_xg_mean"] is None

    mixed_bin = by_coord[(72.0, 0.0)]
    assert mixed_bin["attempts"] == 2
    assert mixed_bin["moneypuck_xg_count"] == 1
    assert math.isclose(mixed_bin["moneypuck_xg_sum"], 0.20)
    assert math.isclose(mixed_bin["moneypuck_xg_mean"], 0.20)
