"""Standalone streaming stdlib importer from MoneyPuck shot ZIPs to SQLite.

Uses ONLY Python standard library modules (no pandas/numpy) and streams one
ZIP archive at a time with bounded batch inserts to keep memory usage low.
Never modifies data/raw/, artifacts/, or model training code.
"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import csv
from datetime import datetime, timezone
import hashlib
import io
import json
from pathlib import Path
import sqlite3
import zipfile

from nhl_shot_quality.historical_schema import (
    DEFAULT_HISTORICAL_DB_PATH,
    DEFAULT_RAW_DIR,
    REQUIRED_CSV_COLUMNS,
    SCHEMA_SQL,
    SCHEMA_VERSION,
    classify_zone,
    normalize_event,
    normalize_shot_type,
    normalize_text,
    parse_flag,
    parse_optional_float,
    parse_optional_int,
    parse_required_float,
    parse_required_int,
)

BATCH_SIZE = 2000

UPSERT_SHOT_SQL = """
INSERT INTO historical_shots (
    season, game_id, event_id, shot_id, period, game_time_sec, is_playoff,
    team_code, home_team_code, away_team_code, is_home,
    shooter_id, shooter_name_raw, goalie_id, goalie_name_raw,
    event, is_goal, is_on_goal, shot_type, is_rebound, is_rush, is_empty_net,
    x_raw, y_raw, x_adj, y_adj,
    shot_distance, shot_angle, shot_angle_abs, moneypuck_xg, zone_class
) VALUES (
    ?, ?, ?, ?, ?, ?, ?,
    ?, ?, ?, ?,
    ?, ?, ?, ?,
    ?, ?, ?, ?, ?, ?, ?,
    ?, ?, ?, ?,
    ?, ?, ?, ?, ?
)
ON CONFLICT(season, game_id, event_id) DO UPDATE SET
    shot_id = excluded.shot_id,
    period = excluded.period,
    game_time_sec = excluded.game_time_sec,
    is_playoff = excluded.is_playoff,
    team_code = excluded.team_code,
    home_team_code = excluded.home_team_code,
    away_team_code = excluded.away_team_code,
    is_home = excluded.is_home,
    shooter_id = excluded.shooter_id,
    shooter_name_raw = excluded.shooter_name_raw,
    goalie_id = excluded.goalie_id,
    goalie_name_raw = excluded.goalie_name_raw,
    event = excluded.event,
    is_goal = excluded.is_goal,
    is_on_goal = excluded.is_on_goal,
    shot_type = excluded.shot_type,
    is_rebound = excluded.is_rebound,
    is_rush = excluded.is_rush,
    is_empty_net = excluded.is_empty_net,
    x_raw = excluded.x_raw,
    y_raw = excluded.y_raw,
    x_adj = excluded.x_adj,
    y_adj = excluded.y_adj,
    shot_distance = excluded.shot_distance,
    shot_angle = excluded.shot_angle,
    shot_angle_abs = excluded.shot_angle_abs,
    moneypuck_xg = excluded.moneypuck_xg,
    zone_class = excluded.zone_class
"""

UPSERT_IMPORT_RUN_SQL = """
INSERT INTO import_runs (
    season, source_zip, source_sha256, row_count, schema_col_count, extra_columns_json, imported_at
) VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(season) DO UPDATE SET
    source_zip = excluded.source_zip,
    source_sha256 = excluded.source_sha256,
    row_count = excluded.row_count,
    schema_col_count = excluded.schema_col_count,
    extra_columns_json = excluded.extra_columns_json,
    imported_at = excluded.imported_at
"""


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        while chunk := fh.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def _init_connection(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    # Explicit manual transaction control guarantees predictable rollback on error.
    conn = sqlite3.connect(str(db_path), isolation_level=None)
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = DELETE")
    conn.execute("PRAGMA synchronous = NORMAL")
    conn.executescript(SCHEMA_SQL)
    conn.execute(
        """
        INSERT INTO db_meta (key, value) VALUES ('schema_version', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
        """,
        (SCHEMA_VERSION,),
    )
    conn.execute(
        """
        INSERT INTO db_meta (key, value) VALUES ('source_attribution', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
        """,
        ("MoneyPuck.com — noncommercial use with attribution",),
    )
    return conn


def _parse_row(row: dict[str, str], expected_season: int, line_no: int) -> tuple:
    try:
        season = parse_required_int(row["season"], "season")
        if season != expected_season:
            raise ValueError(f"Expected season {expected_season}, got {season}")
        game_id = parse_required_int(row["game_id"], "game_id")
        event_id = parse_required_int(row["id"], "id")
        shot_id = parse_optional_int(row["shotID"], "shotID")
        period = parse_required_int(row["period"], "period")
        game_time_sec = parse_required_int(row["time"], "time")
        is_playoff = parse_flag(row["isPlayoffGame"], "isPlayoffGame")

        team_code = normalize_text(row["teamCode"])
        home_team_code = normalize_text(row["homeTeamCode"])
        away_team_code = normalize_text(row["awayTeamCode"])
        if not team_code or not home_team_code or not away_team_code:
            raise ValueError("Missing required team code")
        is_home = parse_flag(row["isHomeTeam"], "isHomeTeam")

        shooter_id = parse_optional_int(row["shooterPlayerId"], "shooterPlayerId")
        if shooter_id is not None and shooter_id <= 0:
            shooter_id = None
        shooter_name_raw = normalize_text(row["shooterName"])

        goalie_id = parse_optional_int(row["goalieIdForShot"], "goalieIdForShot")
        # Sentinel 0 / 0.0 denotes empty net in MoneyPuck archives.
        if goalie_id is not None and goalie_id <= 0:
            goalie_id = None
        goalie_name_raw = normalize_text(row["goalieNameForShot"])

        event = normalize_event(row["event"])
        is_goal = parse_flag(row["goal"], "goal")
        if (event == "GOAL") != (is_goal == 1):
            raise ValueError(f"Inconsistent event={event!r} and goal={is_goal}")
        is_on_goal = parse_flag(row["shotWasOnGoal"], "shotWasOnGoal")
        shot_type = normalize_shot_type(row["shotType"])
        is_rebound = parse_flag(row["shotRebound"], "shotRebound")
        is_rush = parse_flag(row["shotRush"], "shotRush")
        is_empty_net = parse_flag(row["shotOnEmptyNet"], "shotOnEmptyNet")

        x_raw = parse_optional_float(row["xCord"], "xCord")
        y_raw = parse_optional_float(row["yCord"], "yCord")
        x_adj = parse_required_float(row["xCordAdjusted"], "xCordAdjusted")
        y_adj = parse_required_float(row["yCordAdjusted"], "yCordAdjusted")
        shot_distance = parse_required_float(row["shotDistance"], "shotDistance")
        shot_angle = parse_required_float(row["shotAngle"], "shotAngle")
        shot_angle_abs = abs(shot_angle)
        moneypuck_xg = parse_optional_float(row["xGoal"], "xGoal")

        zone_class = classify_zone(x_adj, y_adj)
    except Exception as exc:
        raise ValueError(f"Season {expected_season} CSV line {line_no}: {exc}") from exc

    return (
        season,
        game_id,
        event_id,
        shot_id,
        period,
        game_time_sec,
        is_playoff,
        team_code.upper(),
        home_team_code.upper(),
        away_team_code.upper(),
        is_home,
        shooter_id,
        shooter_name_raw,
        goalie_id,
        goalie_name_raw,
        event,
        is_goal,
        is_on_goal,
        shot_type,
        is_rebound,
        is_rush,
        is_empty_net,
        x_raw,
        y_raw,
        x_adj,
        y_adj,
        shot_distance,
        shot_angle,
        shot_angle_abs,
        moneypuck_xg,
        zone_class,
    )


def import_season_zip(
    conn: sqlite3.Connection,
    season: int,
    zip_path: Path,
    batch_size: int = BATCH_SIZE,
) -> dict:
    """Stream one season ZIP into SQLite inside a single atomic transaction."""
    if not zip_path.is_file():
        raise FileNotFoundError(f"Missing archive: {zip_path}")
    if batch_size < 1:
        raise ValueError("batch_size must be >= 1")

    sha256 = _sha256_file(zip_path)
    required_set = set(REQUIRED_CSV_COLUMNS)
    row_count = 0
    batch: list[tuple] = []

    with zipfile.ZipFile(zip_path) as archive:
        csv_candidates = [
            name for name in archive.namelist() if name.lower().endswith(".csv")
        ]
        if len(csv_candidates) != 1:
            raise ValueError(
                f"Expected exactly one CSV in {zip_path}; found {csv_candidates}"
            )
        csv_name = csv_candidates[0]

        with archive.open(csv_name) as raw_stream, io.TextIOWrapper(
            raw_stream, encoding="utf-8-sig", newline=""
        ) as text_stream:
            reader = csv.DictReader(text_stream)
            if reader.fieldnames is None:
                raise ValueError(f"{zip_path} ({csv_name}) is missing a CSV header")
            header = list(reader.fieldnames)
            missing = sorted(required_set - set(header))
            if missing:
                raise ValueError(
                    f"{zip_path} ({csv_name}) is missing required columns: {missing}"
                )
            extra_columns = [col for col in header if col not in required_set]
            # Keep track of ignored columns beyond the common 124-column footprint only
            # for provenance reporting.
            conn.execute("BEGIN IMMEDIATE")
            try:
                for line_no, raw_row in enumerate(reader, start=2):
                    batch.append(_parse_row(raw_row, season, line_no))
                    row_count += 1
                    if len(batch) >= batch_size:
                        conn.executemany(UPSERT_SHOT_SQL, batch)
                        batch.clear()
                if batch:
                    conn.executemany(UPSERT_SHOT_SQL, batch)
                    batch.clear()
                imported_at = datetime.now(timezone.utc).isoformat()
                conn.execute(
                    UPSERT_IMPORT_RUN_SQL,
                    (
                        season,
                        zip_path.name,
                        sha256,
                        row_count,
                        len(header),
                        json.dumps(extra_columns),
                        imported_at,
                    ),
                )
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise

    return {
        "season": season,
        "source_zip": zip_path.name,
        "source_sha256": sha256,
        "row_count": row_count,
        "schema_col_count": len(header),
        "non_required_col_count": len(extra_columns),
    }


def rebuild_players_table(conn: sqlite3.Connection) -> int:
    """Rebuild canonical players lookup via streaming SQL cursor (bounded memory)."""
    name_counts: dict[int, Counter[str]] = defaultdict(Counter)
    latest_name_season: dict[tuple[int, str], int] = {}
    teams: dict[int, set[str]] = defaultdict(set)
    seasons: dict[int, set[int]] = defaultdict(set)
    roles: dict[int, set[str]] = defaultdict(set)
    shooter_attempts: Counter[int] = Counter()
    shooter_goals: Counter[int] = Counter()

    cur = conn.execute(
        """
        SELECT season, team_code, shooter_id, shooter_name_raw, is_goal
        FROM historical_shots
        WHERE shooter_id IS NOT NULL
        """
    )
    for season, team_code, shooter_id, shooter_name, is_goal in cur:
        pid = int(shooter_id)
        roles[pid].add("shooter")
        teams[pid].add(team_code)
        seasons[pid].add(int(season))
        shooter_attempts[pid] += 1
        shooter_goals[pid] += int(is_goal)
        if shooter_name:
            name_counts[pid][shooter_name] += 1
            key = (pid, shooter_name)
            if season > latest_name_season.get(key, -1):
                latest_name_season[key] = int(season)

    gcur = conn.execute(
        """
        SELECT season, home_team_code, away_team_code, is_home, goalie_id, goalie_name_raw
        FROM historical_shots
        WHERE goalie_id IS NOT NULL
        """
    )
    for season, home_team, away_team, is_home, goalie_id, goalie_name in gcur:
        pid = int(goalie_id)
        roles[pid].add("goalie")
        defending_team = away_team if is_home == 1 else home_team
        teams[pid].add(defending_team)
        seasons[pid].add(int(season))
        if goalie_name:
            name_counts[pid][goalie_name] += 1
            key = (pid, goalie_name)
            if season > latest_name_season.get(key, -1):
                latest_name_season[key] = int(season)

    rows_to_upsert: list[tuple] = []
    for pid in sorted(roles.keys()):
        counts = name_counts.get(pid)
        if counts:
            # Deterministic canonical name: highest count, then latest season, then longest, then lex.
            display_name = max(
                counts.keys(),
                key=lambda nm: (
                    counts[nm],
                    latest_name_season.get((pid, nm), -1),
                    len(nm),
                    nm,
                ),
            )
            aliases = sorted(counts.keys())
        else:
            display_name = f"Player #{pid}"
            aliases = []
        role_set = roles[pid]
        role = "both" if len(role_set) == 2 else next(iter(role_set))
        rows_to_upsert.append(
            (
                pid,
                display_name,
                json.dumps(aliases),
                json.dumps(sorted(teams[pid])),
                json.dumps(sorted(seasons[pid])),
                role,
                shooter_attempts.get(pid, 0),
                shooter_goals.get(pid, 0),
            )
        )

    conn.execute("BEGIN IMMEDIATE")
    try:
        conn.executemany(
            """
            INSERT INTO players (
                player_id, display_name, aliases_json, teams_json, seasons_json,
                role, shooter_attempts, shooter_goals
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(player_id) DO UPDATE SET
                display_name = excluded.display_name,
                aliases_json = excluded.aliases_json,
                teams_json = excluded.teams_json,
                seasons_json = excluded.seasons_json,
                role = excluded.role,
                shooter_attempts = excluded.shooter_attempts,
                shooter_goals = excluded.shooter_goals
            """,
            rows_to_upsert,
        )
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise

    return len(rows_to_upsert)


def import_seasons(
    seasons: list[int],
    raw_dir: Path = DEFAULT_RAW_DIR,
    db_path: Path = DEFAULT_HISTORICAL_DB_PATH,
    batch_size: int = BATCH_SIZE,
) -> dict:
    conn = _init_connection(db_path)
    try:
        season_results = []
        for season in seasons:
            zip_path = raw_dir / f"shots_{season}.zip"
            season_results.append(
                import_season_zip(conn, season, zip_path, batch_size=batch_size)
            )
        player_count = rebuild_players_table(conn)
        total_rows = conn.execute("SELECT COUNT(*) FROM historical_shots").fetchone()[0]
        conn.execute(
            """
            INSERT INTO db_meta (key, value) VALUES ('last_import_at', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
            """,
            (datetime.now(timezone.utc).isoformat(),),
        )
    finally:
        conn.close()

    return {
        "db_path": str(db_path),
        "seasons": season_results,
        "total_rows_in_db": total_rows,
        "players_count": player_count,
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Stream MoneyPuck shot ZIPs into local historical SQLite DB (stdlib only)."
    )
    parser.add_argument(
        "--seasons", type=int, nargs="+", default=[2023, 2024, 2025]
    )
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR)
    parser.add_argument("--db", type=Path, default=DEFAULT_HISTORICAL_DB_PATH)
    parser.add_argument("--batch-size", type=int, default=BATCH_SIZE)
    args = parser.parse_args()

    result = import_seasons(
        seasons=args.seasons,
        raw_dir=args.raw_dir,
        db_path=args.db,
        batch_size=args.batch_size,
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
