"""Shared schema, constants, and pure-stdlib normalization helpers for the
local historical shots SQLite database.

This module is strictly separate from src/nhl_shot_quality/data.py (the model
training loader) and never modifies raw archives, models, or training code.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Literal

SCHEMA_VERSION = "1"
DEFAULT_RAW_DIR = Path("data/raw")
DEFAULT_HISTORICAL_DB_PATH = Path("data/historical/shots.sqlite")

# Interactive offensive zone constants mirrored from geometry.py / geometry.ts
BLUE_LINE_X = 25.0
GOAL_X = 89.0
END_BOARD_X = 100.0
HALF_WIDTH = 42.5
MIN_DISTANCE = 1.0
CORNER_RADIUS = 28.0
CORNER_CENTER_X = END_BOARD_X - CORNER_RADIUS
CORNER_CENTER_ABS_Y = HALF_WIDTH - CORNER_RADIUS

ALLOWED_EVENTS = ("GOAL", "SHOT", "MISS")
ALLOWED_SHOT_TYPES = ("WRIST", "SLAP", "SNAP", "BACK", "TIP", "DEFL", "WRAP", "UNKNOWN")
ALLOWED_ZONE_CLASSES = (
    "interactive_oz",
    "outside_oz",
    "behind_goal",
    "rounded_corner",
    "outside_boards",
    "too_close",
)
ALLOWED_BIN_SIZES = (2, 4, 5)

PlayoffFilter = Literal["all", "regular", "playoff"]
EmptyNetFilter = Literal["all", "include", "exclude", "only"]
ZoneFilter = Literal[
    "all",
    "interactive_oz",
    "outside_oz",
    "behind_goal",
    "outside_interactive",
]

# Required MoneyPuck CSV columns (exact intersection present across 2023/2024/2025).
# Extra columns such as the 13 empty columns in shots_2024.csv are safely ignored.
REQUIRED_CSV_COLUMNS = (
    "season",
    "game_id",
    "id",
    "shotID",
    "period",
    "time",
    "isPlayoffGame",
    "teamCode",
    "homeTeamCode",
    "awayTeamCode",
    "isHomeTeam",
    "shooterPlayerId",
    "shooterName",
    "goalieIdForShot",
    "goalieNameForShot",
    "event",
    "goal",
    "shotWasOnGoal",
    "shotType",
    "shotRebound",
    "shotRush",
    "shotOnEmptyNet",
    "xCord",
    "yCord",
    "xCordAdjusted",
    "yCordAdjusted",
    "shotDistance",
    "shotAngle",
    "xGoal",
)

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS db_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS import_runs (
    season INTEGER PRIMARY KEY,
    source_zip TEXT NOT NULL,
    source_sha256 TEXT NOT NULL,
    row_count INTEGER NOT NULL,
    schema_col_count INTEGER NOT NULL,
    extra_columns_json TEXT NOT NULL,
    imported_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS historical_shots (
    season INTEGER NOT NULL,
    game_id INTEGER NOT NULL,
    event_id INTEGER NOT NULL,
    shot_id INTEGER,
    period INTEGER NOT NULL,
    game_time_sec INTEGER NOT NULL,
    is_playoff INTEGER NOT NULL CHECK (is_playoff IN (0, 1)),
    team_code TEXT NOT NULL,
    home_team_code TEXT NOT NULL,
    away_team_code TEXT NOT NULL,
    is_home INTEGER NOT NULL CHECK (is_home IN (0, 1)),
    shooter_id INTEGER,
    shooter_name_raw TEXT,
    goalie_id INTEGER,
    goalie_name_raw TEXT,
    event TEXT NOT NULL CHECK (event IN ('GOAL', 'SHOT', 'MISS')),
    is_goal INTEGER NOT NULL CHECK (is_goal IN (0, 1)),
    is_on_goal INTEGER NOT NULL CHECK (is_on_goal IN (0, 1)),
    shot_type TEXT NOT NULL,
    is_rebound INTEGER NOT NULL CHECK (is_rebound IN (0, 1)),
    is_rush INTEGER NOT NULL CHECK (is_rush IN (0, 1)),
    is_empty_net INTEGER NOT NULL CHECK (is_empty_net IN (0, 1)),
    x_raw REAL,
    y_raw REAL,
    x_adj REAL NOT NULL,
    y_adj REAL NOT NULL,
    shot_distance REAL NOT NULL,
    shot_angle REAL NOT NULL,
    shot_angle_abs REAL NOT NULL,
    moneypuck_xg REAL,
    zone_class TEXT NOT NULL CHECK (
        zone_class IN (
            'interactive_oz',
            'outside_oz',
            'behind_goal',
            'rounded_corner',
            'outside_boards',
            'too_close'
        )
    ),
    PRIMARY KEY (season, game_id, event_id)
);

CREATE TABLE IF NOT EXISTS players (
    player_id INTEGER PRIMARY KEY,
    display_name TEXT NOT NULL,
    aliases_json TEXT NOT NULL,
    teams_json TEXT NOT NULL,
    seasons_json TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('shooter', 'goalie', 'both')),
    shooter_attempts INTEGER NOT NULL DEFAULT 0,
    shooter_goals INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_hs_season_playoff_team
    ON historical_shots (season, is_playoff, team_code);
CREATE INDEX IF NOT EXISTS idx_hs_shooter_season
    ON historical_shots (shooter_id, season);
CREATE INDEX IF NOT EXISTS idx_hs_goalie_season
    ON historical_shots (goalie_id, season);
CREATE INDEX IF NOT EXISTS idx_hs_season_event_type
    ON historical_shots (season, event, shot_type, is_empty_net);
CREATE INDEX IF NOT EXISTS idx_hs_game_order
    ON historical_shots (season, game_id, period, game_time_sec, event_id);
CREATE INDEX IF NOT EXISTS idx_hs_zone_season
    ON historical_shots (zone_class, season);
CREATE INDEX IF NOT EXISTS idx_players_name
    ON players (display_name COLLATE NOCASE);
"""


def parse_optional_int(raw: str | None, field: str) -> int | None:
    """Parse integer or float-formatted integer strings (e.g. '8478178.0')."""
    if raw is None:
        return None
    text = raw.strip()
    if text == "":
        return None
    try:
        num = float(text)
    except ValueError as exc:
        raise ValueError(f"Invalid integer value for {field}: {raw!r}") from exc
    if not math.isfinite(num) or not num.is_integer():
        raise ValueError(f"Non-integer value for {field}: {raw!r}")
    return int(num)


def parse_required_int(raw: str | None, field: str) -> int:
    val = parse_optional_int(raw, field)
    if val is None:
        raise ValueError(f"Missing required integer field {field}")
    return val


def parse_flag(raw: str | None, field: str) -> int:
    val = parse_required_int(raw, field)
    if val not in (0, 1):
        raise ValueError(f"Invalid binary flag for {field}: {raw!r}")
    return val


def parse_optional_float(raw: str | None, field: str) -> float | None:
    if raw is None:
        return None
    text = raw.strip()
    if text == "":
        return None
    try:
        num = float(text)
    except ValueError as exc:
        raise ValueError(f"Invalid float value for {field}: {raw!r}") from exc
    if not math.isfinite(num):
        raise ValueError(f"Non-finite float value for {field}: {raw!r}")
    return num


def parse_required_float(raw: str | None, field: str) -> float:
    val = parse_optional_float(raw, field)
    if val is None:
        raise ValueError(f"Missing required float field {field}")
    return val


def normalize_text(raw: str | None) -> str | None:
    if raw is None:
        return None
    text = raw.strip()
    return text if text != "" else None


def normalize_shot_type(raw: str | None) -> str:
    text = normalize_text(raw)
    return text.upper() if text is not None else "UNKNOWN"


def normalize_event(raw: str | None) -> str:
    text = normalize_text(raw)
    if text is None:
        raise ValueError("Missing required event field")
    upper = text.upper()
    if upper not in ALLOWED_EVENTS:
        raise ValueError(f"Unexpected event value: {raw!r}")
    return upper


def is_inside_rink_boards(x: float, y: float) -> bool:
    """Matches OffensiveZoneRink / geometry.ts rounded-end rink check."""
    if not (math.isfinite(x) and math.isfinite(y)):
        return False
    if x < BLUE_LINE_X or x > END_BOARD_X or abs(y) > HALF_WIDTH:
        return False
    abs_y = abs(y)
    if x > CORNER_CENTER_X and abs_y > CORNER_CENTER_ABS_Y:
        return math.hypot(x - CORNER_CENTER_X, abs_y - CORNER_CENTER_ABS_Y) <= CORNER_RADIUS
    return True


def classify_zone(x_adj: float, y_adj: float) -> str:
    """Classify shot location without clamping or dropping any coordinate."""
    if x_adj > GOAL_X:
        return "behind_goal"
    if x_adj < BLUE_LINE_X:
        return "outside_oz"
    if abs(y_adj) > HALF_WIDTH:
        return "outside_boards"
    if math.hypot(GOAL_X - x_adj, y_adj) < MIN_DISTANCE:
        return "too_close"
    if not is_inside_rink_boards(x_adj, y_adj):
        return "rounded_corner"
    return "interactive_oz"
