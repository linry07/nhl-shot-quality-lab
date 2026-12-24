export type HistoricalEvent = 'GOAL' | 'SHOT' | 'MISS'
export type HistoricalPlayoffFilter = 'all' | 'regular' | 'playoff'
export type HistoricalEmptyNetFilter = 'include' | 'all' | 'exclude' | 'only'
export type HistoricalZoneFilter =
  | 'all'
  | 'interactive_oz'
  | 'outside_oz'
  | 'behind_goal'
  | 'outside_interactive'
export type HistoricalZoneClass =
  | 'interactive_oz'
  | 'outside_oz'
  | 'behind_goal'
  | 'rounded_corner'
  | 'outside_boards'
  | 'too_close'
export type HistoricalBinSize = 2 | 4 | 5
export type HistoricalSort =
  | 'chronological'
  | 'newest'
  | 'distance_asc'
  | 'distance_desc'
  | 'xg_desc'
  | 'xg_asc'

export const INDIVIDUAL_MARKER_THRESHOLD = 200

export interface HistoricalFilters {
  seasons: number[]
  team: string
  shooterId: number | null
  shooterLabel: string
  shotType: string
  event: string
  playoff: HistoricalPlayoffFilter
  emptyNet: HistoricalEmptyNetFilter
  zone: HistoricalZoneFilter
}

export const DEFAULT_HISTORICAL_FILTERS: HistoricalFilters = {
  seasons: [],
  team: '',
  shooterId: null,
  shooterLabel: '',
  shotType: '',
  event: '',
  playoff: 'all',
  emptyNet: 'include',
  zone: 'all',
}

export interface HistoricalSeasonMeta {
  season: number
  row_count: number
  regular_games: number
  playoff_games: number
  regular_attempts: number
  playoff_attempts: number
}

export interface HistoricalTeamMeta {
  team_code: string
  seasons: number[]
  row_count: number
}

export interface HistoricalCountItem {
  row_count: number
}

export interface HistoricalPlayerMeta {
  player_id: number
  display_name: string
  aliases: string[]
  teams: string[]
  seasons: number[]
  shooter_attempts: number
  shooter_goals: number
}

export interface HistoricalMetadataResponse {
  seasons: HistoricalSeasonMeta[]
  teams: HistoricalTeamMeta[]
  shot_types: Array<{ shot_type: string; row_count: number }>
  events: Array<{ event: HistoricalEvent; row_count: number }>
  empty_net_options: HistoricalEmptyNetFilter[]
  playoff_options: HistoricalPlayoffFilter[]
  zone_options: HistoricalZoneFilter[]
  players: HistoricalPlayerMeta[]
  players_scoped_to_filters: boolean
  all_shooters_count: number
  total_rows: number
  xg_source: string
  attribution: string
  schema_version: string
}

export interface HistoricalZoneCounts {
  interactive_oz: number
  outside_oz: number
  behind_goal: number
  rounded_corner: number
  outside_boards: number
  too_close: number
}

export interface HistoricalShotTypeSummary {
  shot_type: string
  attempts: number
  goals: number
  shots_on_goal: number
  moneypuck_xg_sum: number
}

export interface HistoricalSummaryResponse {
  attempts: number
  goals: number
  shots_on_goal: number
  saved_shots: number
  misses: number
  empty_net_attempts: number
  empty_net_goals: number
  regular_attempts: number
  playoff_attempts: number
  shooting_pct_on_attempts: number | null
  shooting_pct_on_attempts_label: string
  shooting_pct_on_sog: number | null
  shooting_pct_on_sog_label: string
  moneypuck_xg_count: number
  moneypuck_xg_sum: number | null
  moneypuck_xg_mean: number | null
  goals_minus_xg: number | null
  xg_source: string
  zone_counts: HistoricalZoneCounts
  by_shot_type: HistoricalShotTypeSummary[]
}

export interface HistoricalShotRecord {
  season: number
  game_id: number
  event_id: number
  shot_id: number | null
  period: number
  game_time_sec: number
  is_playoff: number
  team_code: string
  home_team_code: string
  away_team_code: string
  is_home: number
  shooter_id: number | null
  shooter_display_name: string | null
  shooter_name_raw: string | null
  goalie_id: number | null
  goalie_name_raw: string | null
  event: HistoricalEvent
  is_goal: number
  is_on_goal: number
  shot_type: string
  is_rebound: number
  is_rush: number
  is_empty_net: number
  x_raw: number | null
  y_raw: number | null
  x_adj: number
  y_adj: number
  shot_distance: number
  shot_angle: number
  shot_angle_abs: number
  moneypuck_xg: number | null
  zone_class: HistoricalZoneClass
}

export interface HistoricalShotsResponse {
  items: HistoricalShotRecord[]
  page: number
  page_size: number
  total_count: number
  total_pages: number
  sort: HistoricalSort
  xg_source: string
}

export interface HistoricalBin {
  x0: number
  y0: number
  x1: number
  y1: number
  cx: number
  cy: number
  attempts: number
  goals: number
  shots_on_goal: number
  misses: number
  moneypuck_xg_count?: number
  moneypuck_xg_sum: number
  moneypuck_xg_mean?: number | null
  outside_interactive_attempts: number
}

export interface HistoricalBounds {
  x_min: number
  x_max: number
  y_min: number
  y_max: number
}

export interface HistoricalBinsResponse {
  bin_size_ft: HistoricalBinSize
  total_attempts: number
  total_goals: number
  bounds: HistoricalBounds | null
  bins: HistoricalBin[]
  clamped: boolean
  xg_source: string
}

export function formatSeasonLabel(season: number): string {
  const next = String(season + 1).slice(-2)
  return `${season}–${next}`
}

export function shotRecordKey(
  shot: Pick<HistoricalShotRecord, 'season' | 'game_id' | 'event_id'>,
): string {
  return `${shot.season}:${shot.game_id}:${shot.event_id}`
}

export function formatGameClock(totalSec: number): string {
  const clamped = Math.max(0, Math.floor(totalSec))
  const mins = Math.floor(clamped / 60)
  const secs = clamped % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export type HistoricalSubView = 'explore' | 'compare'
export type CompareEntityType = 'player' | 'team'
export type CompareMapMetric = 'volume' | 'avg_xg'

export const LOW_SAMPLE_THRESHOLD = 30

export interface CompareSideSelection {
  teamCode: string
  playerId: number | null
  playerLabel: string
  seasons: number[]
}

export interface CompareSharedFilters {
  shotType: string
  playoff: HistoricalPlayoffFilter
  emptyNet: HistoricalEmptyNetFilter
  zone: HistoricalZoneFilter
}

export const DEFAULT_COMPARE_SHARED_FILTERS: CompareSharedFilters = {
  shotType: '',
  playoff: 'all',
  emptyNet: 'include',
  zone: 'all',
}

export const DEFAULT_COMPARE_SIDE_A: CompareSideSelection = {
  teamCode: 'DET',
  playerId: null,
  playerLabel: '',
  seasons: [],
}

export const DEFAULT_COMPARE_SIDE_B: CompareSideSelection = {
  teamCode: 'TOR',
  playerId: null,
  playerLabel: '',
  seasons: [],
}

export function buildCompareSideFilters(
  entityType: CompareEntityType,
  side: CompareSideSelection,
  shared: CompareSharedFilters,
): HistoricalFilters | null {
  if (entityType === 'team') {
    if (!side.teamCode) return null
    return {
      seasons: side.seasons,
      team: side.teamCode,
      shooterId: null,
      shooterLabel: '',
      shotType: shared.shotType,
      event: '', // Never inherit Explore outcome-only filter
      playoff: shared.playoff,
      emptyNet: shared.emptyNet,
      zone: shared.zone,
    }
  }
  if (side.playerId === null) return null
  return {
    seasons: side.seasons,
    team: '',
    shooterId: side.playerId,
    shooterLabel: side.playerLabel,
    shotType: shared.shotType,
    event: '', // Never inherit Explore outcome-only filter
    playoff: shared.playoff,
    emptyNet: shared.emptyNet,
    zone: shared.zone,
  }
}

export function formatCompareSideLabel(
  entityType: CompareEntityType,
  side: CompareSideSelection,
): string {
  const seasonText =
    side.seasons.length === 0
      ? 'All Seasons'
      : [...side.seasons]
          .sort((a, b) => a - b)
          .map(formatSeasonLabel)
          .join(', ')
  if (entityType === 'team') {
    return side.teamCode
      ? `${side.teamCode} · ${seasonText}`
      : 'Select a team'
  }
  if (side.playerId === null) return 'Select a shooter'
  const baseName = side.playerLabel.split(' (')[0] || `Player #${side.playerId}`
  return `${baseName} (#${side.playerId}) · ${seasonText}`
}
