"""Read-only FastAPI router for the Historical Shots Explorer.

Serves metadata, whole-selection summaries, paginated shot records, and
un-clamped spatial bins from the derived local SQLite database. Never touches
data/raw/, trained model artifacts, or /predict semantics.
"""

from __future__ import annotations

from contextlib import contextmanager
import json
import math
import os
from pathlib import Path
import sqlite3
from typing import Iterator, Literal
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query

from nhl_shot_quality.historical_schema import (
    ALLOWED_BIN_SIZES,
    ALLOWED_EVENTS,
    ALLOWED_SHOT_TYPES,
    DEFAULT_HISTORICAL_DB_PATH,
    EmptyNetFilter,
    PlayoffFilter,
    ZoneFilter,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SortOption = Literal[
    "chronological",
    "newest",
    "distance_asc",
    "distance_desc",
    "xg_desc",
    "xg_asc",
]

SORT_SQL_MAP: dict[str, str] = {
    "chronological": "s.season ASC, s.game_id ASC, s.period ASC, s.game_time_sec ASC, s.event_id ASC",
    "newest": "s.season DESC, s.game_id DESC, s.period DESC, s.game_time_sec DESC, s.event_id DESC",
    "distance_asc": "s.shot_distance ASC, s.season ASC, s.game_id ASC, s.event_id ASC",
    "distance_desc": "s.shot_distance DESC, s.season ASC, s.game_id ASC, s.event_id ASC",
    "xg_desc": "COALESCE(s.moneypuck_xg, -1) DESC, s.season ASC, s.game_id ASC, s.event_id ASC",
    "xg_asc": "COALESCE(s.moneypuck_xg, 2) ASC, s.season ASC, s.game_id ASC, s.event_id ASC",
}

router = APIRouter(prefix="/historical", tags=["historical"])


def get_historical_db_path() -> Path:
    env_override = os.environ.get("HISTORICAL_DB_PATH")
    if env_override:
        return Path(env_override)
    return PROJECT_ROOT / DEFAULT_HISTORICAL_DB_PATH


@contextmanager
def open_readonly_db() -> Iterator[sqlite3.Connection]:
    db_path = get_historical_db_path()
    if not db_path.is_file():
        raise HTTPException(
            status_code=503,
            detail=(
                f"Historical shots database not found at {db_path}. "
                "Build it locally with: .venv/bin/python -m nhl_shot_quality.historical_import"
            ),
        )
    uri = f"file:{quote(str(db_path.resolve()), safe='/')}?mode=ro"
    try:
        conn = sqlite3.connect(uri, uri=True, check_same_thread=False)
    except sqlite3.Error as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Unable to open historical shots database at {db_path}: {exc}",
        ) from exc
    conn.row_factory = sqlite3.Row
    try:
        required = conn.execute(
            """
            SELECT COUNT(*) FROM sqlite_master
            WHERE type = 'table' AND name IN ('historical_shots', 'players', 'db_meta')
            """
        ).fetchone()[0]
        if required < 3:
            raise HTTPException(
                status_code=503,
                detail=(
                    f"Historical shots database at {db_path} is incomplete. "
                    "Re-run: .venv/bin/python -m nhl_shot_quality.historical_import"
                ),
            )
        yield conn
    finally:
        conn.close()


def _validate_seasons(seasons: list[int] | None) -> list[int] | None:
    if not seasons:
        return None
    cleaned = sorted(set(seasons))
    for yr in cleaned:
        if yr < 2007 or yr > 2026:
            raise HTTPException(
                status_code=422,
                detail=f"Invalid season {yr}; expected integer between 2007 and 2026.",
            )
    return cleaned


def _validate_shot_type(shot_type: str | None) -> str | None:
    if shot_type is None:
        return None
    norm = shot_type.strip().upper()
    if norm not in ALLOWED_SHOT_TYPES:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid shot_type {shot_type!r}. Allowed: {', '.join(ALLOWED_SHOT_TYPES)}",
        )
    return norm


def _validate_event(event: str | None) -> str | None:
    if event is None:
        return None
    norm = event.strip().upper()
    if norm not in ALLOWED_EVENTS:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid event {event!r}. Allowed: {', '.join(ALLOWED_EVENTS)}",
        )
    return norm


def _build_where(
    seasons: list[int] | None = None,
    team: str | None = None,
    shooter_id: int | None = None,
    shot_type: str | None = None,
    event: str | None = None,
    playoff: PlayoffFilter = "all",
    empty_net: EmptyNetFilter = "include",
    zone: ZoneFilter = "all",
    alias: str = "s",
) -> tuple[str, list]:
    clauses: list[str] = []
    params: list = []

    if seasons:
        placeholders = ",".join("?" for _ in seasons)
        clauses.append(f"{alias}.season IN ({placeholders})")
        params.extend(seasons)
    if team is not None:
        clauses.append(f"{alias}.team_code = ?")
        params.append(team.upper())
    if shooter_id is not None:
        clauses.append(f"{alias}.shooter_id = ?")
        params.append(shooter_id)
    if shot_type is not None:
        clauses.append(f"{alias}.shot_type = ?")
        params.append(shot_type)
    if event is not None:
        clauses.append(f"{alias}.event = ?")
        params.append(event)
    if playoff == "regular":
        clauses.append(f"{alias}.is_playoff = 0")
    elif playoff == "playoff":
        clauses.append(f"{alias}.is_playoff = 1")
    if empty_net == "exclude":
        clauses.append(f"{alias}.is_empty_net = 0")
    elif empty_net == "only":
        clauses.append(f"{alias}.is_empty_net = 1")
    # 'all' and 'include' intentionally apply no empty-net filter.

    if zone == "interactive_oz":
        clauses.append(f"{alias}.zone_class = 'interactive_oz'")
    elif zone == "outside_oz":
        clauses.append(f"{alias}.zone_class = 'outside_oz'")
    elif zone == "behind_goal":
        clauses.append(f"{alias}.zone_class = 'behind_goal'")
    elif zone == "outside_interactive":
        clauses.append(f"{alias}.zone_class != 'interactive_oz'")

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    return where_sql, params


def _filters_echo(
    seasons: list[int] | None,
    team: str | None,
    shooter_id: int | None,
    shot_type: str | None,
    event: str | None,
    playoff: PlayoffFilter,
    empty_net: EmptyNetFilter,
    zone: ZoneFilter,
) -> dict:
    return {
        "season": seasons,
        "team": team,
        "shooter_id": shooter_id,
        "shot_type": shot_type,
        "event": event,
        "playoff": playoff,
        "empty_net": empty_net,
        "zone": zone,
    }


def _floor_sql(expr: str, bin_param: str) -> str:
    """Portable SQLite integer floor for arbitrary positive or negative coordinates."""
    return (
        f"(CAST({expr} / {bin_param} AS INTEGER) - "
        f"CASE WHEN {expr} < 0 AND ({expr} / {bin_param}) != CAST({expr} / {bin_param} AS INTEGER) "
        f"THEN 1 ELSE 0 END)"
    )


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("/metadata")
def get_metadata(
    q: str | None = Query(default=None, min_length=1, max_length=60),
    season: list[int] | None = Query(default=None),
    team: str | None = Query(default=None, pattern=r"^[A-Z]{3}$"),
    shot_type: str | None = Query(default=None),
    event: str | None = Query(default=None),
    playoff: PlayoffFilter = Query(default="all"),
    empty_net: EmptyNetFilter = Query(default="include"),
    zone: ZoneFilter = Query(default="all"),
    player_limit: int = Query(default=25, ge=1, le=100),
):
    seasons = _validate_seasons(season)
    norm_shot_type = _validate_shot_type(shot_type)
    norm_event = _validate_event(event)
    has_scope = any(
        [
            seasons is not None,
            team is not None,
            norm_shot_type is not None,
            norm_event is not None,
            playoff != "all",
            empty_net not in ("all", "include"),
            zone != "all",
        ]
    )

    with open_readonly_db() as conn:
        # Always expose full database availability so UI selectors never lock out.
        season_rows = conn.execute(
            """
            SELECT
                season,
                COUNT(*) AS row_count,
                COUNT(DISTINCT CASE WHEN is_playoff = 0 THEN game_id END) AS regular_games,
                COUNT(DISTINCT CASE WHEN is_playoff = 1 THEN game_id END) AS playoff_games,
                SUM(CASE WHEN is_playoff = 0 THEN 1 ELSE 0 END) AS regular_attempts,
                SUM(CASE WHEN is_playoff = 1 THEN 1 ELSE 0 END) AS playoff_attempts
            FROM historical_shots
            GROUP BY season
            ORDER BY season ASC
            """
        ).fetchall()

        team_season_rows = conn.execute(
            """
            SELECT team_code, season, COUNT(*) AS row_count
            FROM historical_shots
            GROUP BY team_code, season
            ORDER BY team_code ASC, season ASC
            """
        ).fetchall()
        teams_map: dict[str, dict] = {}
        for row in team_season_rows:
            entry = teams_map.setdefault(
                row["team_code"],
                {"team_code": row["team_code"], "seasons": [], "row_count": 0},
            )
            entry["seasons"].append(row["season"])
            entry["row_count"] += row["row_count"]

        shot_type_rows = conn.execute(
            """
            SELECT shot_type, COUNT(*) AS row_count
            FROM historical_shots
            GROUP BY shot_type
            ORDER BY row_count DESC, shot_type ASC
            """
        ).fetchall()

        event_rows = conn.execute(
            """
            SELECT event, COUNT(*) AS row_count
            FROM historical_shots
            GROUP BY event
            ORDER BY row_count DESC, event ASC
            """
        ).fetchall()

        total_rows = conn.execute("SELECT COUNT(*) FROM historical_shots").fetchone()[0]
        all_shooters_count = conn.execute(
            "SELECT COUNT(*) FROM players WHERE shooter_attempts > 0"
        ).fetchone()[0]

        meta_rows = {
            r["key"]: r["value"]
            for r in conn.execute("SELECT key, value FROM db_meta").fetchall()
        }

        search_text = q.strip() if q and q.strip() else None
        is_digits = search_text is not None and search_text.isdigit()
        like_pat = f"%{_escape_like(search_text)}%" if search_text else None

        if has_scope:
            where_sql, filter_params = _build_where(
                seasons=seasons,
                team=team,
                shot_type=norm_shot_type,
                event=norm_event,
                playoff=playoff,
                empty_net=empty_net,
                zone=zone,
                alias="s",
            )
            extra_filter = "AND s.shooter_id IS NOT NULL" if where_sql else "WHERE s.shooter_id IS NOT NULL"
            player_where_parts: list[str] = []
            player_params: list = list(filter_params)
            if search_text is not None:
                if is_digits:
                    player_where_parts.append(
                        "(CAST(p.player_id AS TEXT) LIKE ? ESCAPE '\\' "
                        "OR p.display_name LIKE ? ESCAPE '\\' "
                        "OR p.aliases_json LIKE ? ESCAPE '\\')"
                    )
                    player_params.extend([f"{search_text}%", like_pat, like_pat])
                else:
                    player_where_parts.append(
                        "(p.display_name LIKE ? ESCAPE '\\' OR p.aliases_json LIKE ? ESCAPE '\\')"
                    )
                    player_params.extend([like_pat, like_pat])
            outer_where = (
                f"WHERE {' AND '.join(player_where_parts)}"
                if player_where_parts
                else ""
            )
            exact_id_param = int(search_text) if is_digits else -1
            sql = f"""
                WITH scoped AS (
                    SELECT
                        s.shooter_id AS player_id,
                        COUNT(*) AS attempts,
                        SUM(s.is_goal) AS goals
                    FROM historical_shots s
                    {where_sql} {extra_filter}
                    GROUP BY s.shooter_id
                )
                SELECT
                    p.player_id,
                    p.display_name,
                    p.aliases_json,
                    p.teams_json,
                    p.seasons_json,
                    scoped.attempts AS shooter_attempts,
                    scoped.goals AS shooter_goals
                FROM scoped
                JOIN players p ON p.player_id = scoped.player_id
                {outer_where}
                ORDER BY
                    CASE WHEN p.player_id = ? THEN 0 ELSE 1 END,
                    scoped.attempts DESC,
                    p.display_name ASC,
                    p.player_id ASC
                LIMIT ?
            """
            player_rows = conn.execute(
                sql, [*player_params, exact_id_param, player_limit]
            ).fetchall()
        else:
            clauses = ["p.shooter_attempts > 0"]
            params: list = []
            if search_text is not None:
                if is_digits:
                    clauses.append(
                        "(CAST(p.player_id AS TEXT) LIKE ? ESCAPE '\\' "
                        "OR p.display_name LIKE ? ESCAPE '\\' "
                        "OR p.aliases_json LIKE ? ESCAPE '\\')"
                    )
                    params.extend([f"{search_text}%", like_pat, like_pat])
                else:
                    clauses.append(
                        "(p.display_name LIKE ? ESCAPE '\\' OR p.aliases_json LIKE ? ESCAPE '\\')"
                    )
                    params.extend([like_pat, like_pat])
            exact_id_param = int(search_text) if is_digits else -1
            sql = f"""
                SELECT
                    p.player_id,
                    p.display_name,
                    p.aliases_json,
                    p.teams_json,
                    p.seasons_json,
                    p.shooter_attempts,
                    p.shooter_goals
                FROM players p
                WHERE {' AND '.join(clauses)}
                ORDER BY
                    CASE WHEN p.player_id = ? THEN 0 ELSE 1 END,
                    p.shooter_attempts DESC,
                    p.display_name ASC,
                    p.player_id ASC
                LIMIT ?
            """
            player_rows = conn.execute(
                sql, [*params, exact_id_param, player_limit]
            ).fetchall()

    return {
        "seasons": [dict(r) for r in season_rows],
        "teams": list(teams_map.values()),
        "shot_types": [dict(r) for r in shot_type_rows],
        "events": [dict(r) for r in event_rows],
        "empty_net_options": ["include", "all", "exclude", "only"],
        "playoff_options": ["all", "regular", "playoff"],
        "zone_options": [
            "all",
            "interactive_oz",
            "outside_oz",
            "behind_goal",
            "outside_interactive",
        ],
        "players": [
            {
                "player_id": r["player_id"],
                "display_name": r["display_name"],
                "aliases": json.loads(r["aliases_json"]),
                "teams": json.loads(r["teams_json"]),
                "seasons": json.loads(r["seasons_json"]),
                "shooter_attempts": r["shooter_attempts"],
                "shooter_goals": r["shooter_goals"],
            }
            for r in player_rows
        ],
        "players_scoped_to_filters": has_scope,
        "all_shooters_count": all_shooters_count,
        "total_rows": total_rows,
        "xg_source": "MoneyPuck xGoal",
        "attribution": meta_rows.get(
            "source_attribution", "MoneyPuck.com — noncommercial use with attribution"
        ),
        "schema_version": meta_rows.get("schema_version", "1"),
    }


@router.get("/summary")
def get_summary(
    season: list[int] | None = Query(default=None),
    team: str | None = Query(default=None, pattern=r"^[A-Z]{3}$"),
    shooter_id: int | None = Query(default=None, gt=0),
    shot_type: str | None = Query(default=None),
    event: str | None = Query(default=None),
    playoff: PlayoffFilter = Query(default="all"),
    empty_net: EmptyNetFilter = Query(default="include"),
    zone: ZoneFilter = Query(default="all"),
):
    seasons = _validate_seasons(season)
    norm_shot_type = _validate_shot_type(shot_type)
    norm_event = _validate_event(event)
    where_sql, params = _build_where(
        seasons=seasons,
        team=team,
        shooter_id=shooter_id,
        shot_type=norm_shot_type,
        event=norm_event,
        playoff=playoff,
        empty_net=empty_net,
        zone=zone,
    )

    with open_readonly_db() as conn:
        agg = conn.execute(
            f"""
            SELECT
                COUNT(*) AS attempts,
                COALESCE(SUM(s.is_goal), 0) AS goals,
                COALESCE(SUM(s.is_on_goal), 0) AS shots_on_goal,
                COALESCE(SUM(CASE WHEN s.event = 'SHOT' THEN 1 ELSE 0 END), 0) AS saved_shots,
                COALESCE(SUM(CASE WHEN s.event = 'MISS' THEN 1 ELSE 0 END), 0) AS misses,
                COALESCE(SUM(s.is_empty_net), 0) AS empty_net_attempts,
                COALESCE(SUM(CASE WHEN s.is_empty_net = 1 AND s.is_goal = 1 THEN 1 ELSE 0 END), 0) AS empty_net_goals,
                COALESCE(SUM(CASE WHEN s.is_playoff = 0 THEN 1 ELSE 0 END), 0) AS regular_attempts,
                COALESCE(SUM(CASE WHEN s.is_playoff = 1 THEN 1 ELSE 0 END), 0) AS playoff_attempts,
                COUNT(s.moneypuck_xg) AS moneypuck_xg_count,
                COALESCE(SUM(s.moneypuck_xg), 0.0) AS moneypuck_xg_sum,
                SUM(CASE WHEN s.zone_class = 'interactive_oz' THEN 1 ELSE 0 END) AS z_interactive_oz,
                SUM(CASE WHEN s.zone_class = 'outside_oz' THEN 1 ELSE 0 END) AS z_outside_oz,
                SUM(CASE WHEN s.zone_class = 'behind_goal' THEN 1 ELSE 0 END) AS z_behind_goal,
                SUM(CASE WHEN s.zone_class = 'rounded_corner' THEN 1 ELSE 0 END) AS z_rounded_corner,
                SUM(CASE WHEN s.zone_class = 'outside_boards' THEN 1 ELSE 0 END) AS z_outside_boards,
                SUM(CASE WHEN s.zone_class = 'too_close' THEN 1 ELSE 0 END) AS z_too_close
            FROM historical_shots s
            {where_sql}
            """,
            params,
        ).fetchone()

        type_rows = conn.execute(
            f"""
            SELECT
                s.shot_type,
                COUNT(*) AS attempts,
                COALESCE(SUM(s.is_goal), 0) AS goals,
                COALESCE(SUM(s.is_on_goal), 0) AS shots_on_goal,
                COALESCE(SUM(s.moneypuck_xg), 0.0) AS moneypuck_xg_sum
            FROM historical_shots s
            {where_sql}
            GROUP BY s.shot_type
            ORDER BY attempts DESC, s.shot_type ASC
            """,
            params,
        ).fetchall()

    attempts = int(agg["attempts"])
    goals = int(agg["goals"])
    sog = int(agg["shots_on_goal"])
    xg_count = int(agg["moneypuck_xg_count"])
    xg_sum = float(agg["moneypuck_xg_sum"]) if xg_count > 0 else 0.0
    xg_mean = (xg_sum / xg_count) if xg_count > 0 else None
    goals_minus_xg = (goals - xg_sum) if xg_count > 0 else None

    return {
        "attempts": attempts,
        "goals": goals,
        "shots_on_goal": sog,
        "saved_shots": int(agg["saved_shots"]),
        "misses": int(agg["misses"]),
        "empty_net_attempts": int(agg["empty_net_attempts"]),
        "empty_net_goals": int(agg["empty_net_goals"]),
        "regular_attempts": int(agg["regular_attempts"]),
        "playoff_attempts": int(agg["playoff_attempts"]),
        "shooting_pct_on_attempts": (goals / attempts) if attempts > 0 else None,
        "shooting_pct_on_attempts_label": "Goals / Unblocked Attempts (GOAL + SHOT + MISS)",
        "shooting_pct_on_sog": (goals / sog) if sog > 0 else None,
        "shooting_pct_on_sog_label": "Goals / Shots on Goal (GOAL + SHOT)",
        "moneypuck_xg_count": xg_count,
        "moneypuck_xg_sum": xg_sum if xg_count > 0 else None,
        "moneypuck_xg_mean": xg_mean,
        "goals_minus_xg": goals_minus_xg,
        "xg_source": "MoneyPuck xGoal",
        "zone_counts": {
            "interactive_oz": int(agg["z_interactive_oz"] or 0),
            "outside_oz": int(agg["z_outside_oz"] or 0),
            "behind_goal": int(agg["z_behind_goal"] or 0),
            "rounded_corner": int(agg["z_rounded_corner"] or 0),
            "outside_boards": int(agg["z_outside_boards"] or 0),
            "too_close": int(agg["z_too_close"] or 0),
        },
        "by_shot_type": [
            {
                "shot_type": r["shot_type"],
                "attempts": int(r["attempts"]),
                "goals": int(r["goals"]),
                "shots_on_goal": int(r["shots_on_goal"]),
                "moneypuck_xg_sum": float(r["moneypuck_xg_sum"]),
            }
            for r in type_rows
        ],
        "filters_applied": _filters_echo(
            seasons, team, shooter_id, norm_shot_type, norm_event, playoff, empty_net, zone
        ),
    }


@router.get("/shots")
def get_shots(
    season: list[int] | None = Query(default=None),
    team: str | None = Query(default=None, pattern=r"^[A-Z]{3}$"),
    shooter_id: int | None = Query(default=None, gt=0),
    shot_type: str | None = Query(default=None),
    event: str | None = Query(default=None),
    playoff: PlayoffFilter = Query(default="all"),
    empty_net: EmptyNetFilter = Query(default="include"),
    zone: ZoneFilter = Query(default="all"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    sort: SortOption = Query(default="chronological"),
):
    seasons = _validate_seasons(season)
    norm_shot_type = _validate_shot_type(shot_type)
    norm_event = _validate_event(event)
    where_sql, params = _build_where(
        seasons=seasons,
        team=team,
        shooter_id=shooter_id,
        shot_type=norm_shot_type,
        event=norm_event,
        playoff=playoff,
        empty_net=empty_net,
        zone=zone,
    )
    order_sql = SORT_SQL_MAP[sort]
    offset = (page - 1) * page_size

    with open_readonly_db() as conn:
        total_count = int(
            conn.execute(
                f"SELECT COUNT(*) FROM historical_shots s {where_sql}", params
            ).fetchone()[0]
        )
        rows = conn.execute(
            f"""
            SELECT
                s.season,
                s.game_id,
                s.event_id,
                s.shot_id,
                s.period,
                s.game_time_sec,
                s.is_playoff,
                s.team_code,
                s.home_team_code,
                s.away_team_code,
                s.is_home,
                s.shooter_id,
                p.display_name AS shooter_display_name,
                s.shooter_name_raw,
                s.goalie_id,
                s.goalie_name_raw,
                s.event,
                s.is_goal,
                s.is_on_goal,
                s.shot_type,
                s.is_rebound,
                s.is_rush,
                s.is_empty_net,
                s.x_raw,
                s.y_raw,
                s.x_adj,
                s.y_adj,
                s.shot_distance,
                s.shot_angle,
                s.shot_angle_abs,
                s.moneypuck_xg,
                s.zone_class
            FROM historical_shots s
            LEFT JOIN players p ON p.player_id = s.shooter_id
            {where_sql}
            ORDER BY {order_sql}
            LIMIT ? OFFSET ?
            """,
            [*params, page_size, offset],
        ).fetchall()

    total_pages = math.ceil(total_count / page_size) if total_count > 0 else 0
    return {
        "items": [dict(r) for r in rows],
        "page": page,
        "page_size": page_size,
        "total_count": total_count,
        "total_pages": total_pages,
        "sort": sort,
        "xg_source": "MoneyPuck xGoal",
        "filters_applied": _filters_echo(
            seasons, team, shooter_id, norm_shot_type, norm_event, playoff, empty_net, zone
        ),
    }


@router.get("/bins")
def get_bins(
    season: list[int] | None = Query(default=None),
    team: str | None = Query(default=None, pattern=r"^[A-Z]{3}$"),
    shooter_id: int | None = Query(default=None, gt=0),
    shot_type: str | None = Query(default=None),
    event: str | None = Query(default=None),
    playoff: PlayoffFilter = Query(default="all"),
    empty_net: EmptyNetFilter = Query(default="include"),
    zone: ZoneFilter = Query(default="all"),
    bin_size: int = Query(default=2),
):
    if bin_size not in ALLOWED_BIN_SIZES:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid bin_size {bin_size}. Allowed: {', '.join(map(str, ALLOWED_BIN_SIZES))}",
        )
    seasons = _validate_seasons(season)
    norm_shot_type = _validate_shot_type(shot_type)
    norm_event = _validate_event(event)
    where_sql, params = _build_where(
        seasons=seasons,
        team=team,
        shooter_id=shooter_id,
        shot_type=norm_shot_type,
        event=norm_event,
        playoff=playoff,
        empty_net=empty_net,
        zone=zone,
    )

    bx_expr = _floor_sql("s.x_adj", "?")
    by_expr = _floor_sql("s.y_adj", "?")
    bin_float = float(bin_size)

    with open_readonly_db() as conn:
        bounds_row = conn.execute(
            f"""
            SELECT
                COUNT(*) AS total_attempts,
                COALESCE(SUM(s.is_goal), 0) AS total_goals,
                MIN(s.x_adj) AS x_min,
                MAX(s.x_adj) AS x_max,
                MIN(s.y_adj) AS y_min,
                MAX(s.y_adj) AS y_max
            FROM historical_shots s
            {where_sql}
            """,
            params,
        ).fetchone()

        # Bind 3 bin_size placeholders per axis (bx_expr, by_expr) before WHERE params.
        bin_rows = conn.execute(
            f"""
            SELECT
                {bx_expr} AS bx,
                {by_expr} AS by,
                COUNT(*) AS attempts,
                COALESCE(SUM(s.is_goal), 0) AS goals,
                COALESCE(SUM(s.is_on_goal), 0) AS shots_on_goal,
                COALESCE(SUM(CASE WHEN s.event = 'MISS' THEN 1 ELSE 0 END), 0) AS misses,
                COUNT(s.moneypuck_xg) AS moneypuck_xg_count,
                COALESCE(SUM(s.moneypuck_xg), 0.0) AS moneypuck_xg_sum,
                COALESCE(SUM(CASE WHEN s.zone_class != 'interactive_oz' THEN 1 ELSE 0 END), 0) AS outside_interactive_attempts
            FROM historical_shots s
            {where_sql}
            GROUP BY bx, by
            ORDER BY bx ASC, by ASC
            """,
            [bin_float, bin_float, bin_float, bin_float, bin_float, bin_float, *params],
        ).fetchall()

    bins = []
    for r in bin_rows:
        x0 = float(r["bx"]) * bin_float
        y0 = float(r["by"]) * bin_float
        xg_count = int(r["moneypuck_xg_count"])
        xg_sum = float(r["moneypuck_xg_sum"])
        bins.append(
            {
                "x0": x0,
                "y0": y0,
                "x1": x0 + bin_float,
                "y1": y0 + bin_float,
                "cx": x0 + bin_float / 2.0,
                "cy": y0 + bin_float / 2.0,
                "attempts": int(r["attempts"]),
                "goals": int(r["goals"]),
                "shots_on_goal": int(r["shots_on_goal"]),
                "misses": int(r["misses"]),
                "moneypuck_xg_count": xg_count,
                "moneypuck_xg_sum": xg_sum,
                "moneypuck_xg_mean": (xg_sum / xg_count) if xg_count > 0 else None,
                "outside_interactive_attempts": int(r["outside_interactive_attempts"]),
            }
        )

    total_attempts = int(bounds_row["total_attempts"])
    return {
        "bin_size_ft": bin_size,
        "total_attempts": total_attempts,
        "total_goals": int(bounds_row["total_goals"]),
        "bounds": (
            {
                "x_min": float(bounds_row["x_min"]),
                "x_max": float(bounds_row["x_max"]),
                "y_min": float(bounds_row["y_min"]),
                "y_max": float(bounds_row["y_max"]),
            }
            if total_attempts > 0
            else None
        ),
        "bins": bins,
        "clamped": False,
        "xg_source": "MoneyPuck xGoal",
        "filters_applied": _filters_echo(
            seasons, team, shooter_id, norm_shot_type, norm_event, playoff, empty_net, zone
        ),
    }
