import { useId } from 'react'
import { formatSeasonLabel } from '../../types/historical.ts'
import type {
  HistoricalEmptyNetFilter,
  HistoricalFilters,
  HistoricalMetadataResponse,
  HistoricalPlayoffFilter,
  HistoricalZoneFilter,
} from '../../types/historical.ts'
import { HistoricalPlayerCombobox } from './HistoricalPlayerCombobox.tsx'

interface HistoricalFiltersProps {
  filters: HistoricalFilters
  metadata: HistoricalMetadataResponse | null
  metaLoading: boolean
  metaError: string | null
  playerQuery: string
  onPlayerQueryChange: (q: string) => void
  onChangeFilters: (next: HistoricalFilters) => void
  onResetFilters: () => void
}

const ZONE_LABELS: Record<HistoricalZoneFilter, string> = {
  all: 'All Zones (No Exclusion)',
  interactive_oz: 'Interactive OZ (x: 25–89, rounded)',
  outside_oz: 'Outside OZ (x < 25)',
  behind_goal: 'Behind Goal Line (x > 89)',
  outside_interactive: 'All Outside Interactive Zone',
}

const PLAYOFF_LABELS: Record<HistoricalPlayoffFilter, string> = {
  all: 'Regular + Playoffs',
  regular: 'Regular Season Only',
  playoff: 'Playoffs Only',
}

const EMPTY_NET_OPTIONS: ReadonlyArray<{
  value: HistoricalEmptyNetFilter
  label: string
}> = [
  { value: 'include', label: 'Include Empty Net (Default)' },
  { value: 'exclude', label: 'Exclude Empty Net (Goalie in Net)' },
  { value: 'only', label: 'Empty Net Only' },
]

const EVENT_DISPLAY_LABELS: Record<string, string> = {
  GOAL: 'Goal',
  SHOT: 'Saved Shot',
  MISS: 'Missed',
}

export function HistoricalFiltersPanel({
  filters,
  metadata,
  metaLoading,
  metaError,
  playerQuery,
  onPlayerQueryChange,
  onChangeFilters,
  onResetFilters,
}: HistoricalFiltersProps) {
  const baseId = useId()

  const players = metadata?.players ?? []
  const seasons = metadata?.seasons ?? []
  const teams = metadata?.teams ?? []
  const shotTypes = metadata?.shot_types ?? []
  const events = metadata?.events ?? []

  const toggleSeason = (season: number) => {
    const exists = filters.seasons.includes(season)
    const nextSeasons = exists
      ? filters.seasons.filter((s) => s !== season)
      : [...filters.seasons, season].sort((a, b) => a - b)
    onChangeFilters({ ...filters, seasons: nextSeasons })
  }

  return (
    <section
      className="panel hist-filters"
      aria-labelledby={`${baseId}-filters-heading`}
    >
      <div className="panel__header hist-filters__header">
        <div>
          <h2 id={`${baseId}-filters-heading`} className="section-title">
            Historical Filters
          </h2>
          <span className="panel__subtitle">
            {metadata
              ? `${metadata.total_rows.toLocaleString()} archived attempts · Equal criteria for Summary, Map & Table`
              : 'Loading archive metadata…'}
          </span>
        </div>
        <button
          type="button"
          className="btn-ghost-sm"
          onClick={onResetFilters}
        >
          Reset Filters
        </button>
      </div>

      {metaError && (
        <p className="inline-error" role="alert">
          {metaError}
        </p>
      )}

      {/* Season multi-select */}
      <div className="control-group">
        <div className="control-label-row">
          <span className="control-label">Seasons</span>
          <span className="control-meta">
            {filters.seasons.length === 0
              ? 'All available'
              : `${filters.seasons.length} selected`}
          </span>
        </div>
        <div
          className="hist-season-pills"
          role="group"
          aria-label="Filter by season"
        >
          <button
            type="button"
            className={`hist-pill ${filters.seasons.length === 0 ? 'hist-pill--active' : ''}`}
            aria-pressed={filters.seasons.length === 0}
            onClick={() => onChangeFilters({ ...filters, seasons: [] })}
          >
            All Seasons
          </button>
          {seasons.map((s) => {
            const active = filters.seasons.includes(s.season)
            return (
              <button
                key={s.season}
                type="button"
                className={`hist-pill ${active ? 'hist-pill--active' : ''}`}
                aria-pressed={active}
                onClick={() => toggleSeason(s.season)}
              >
                {formatSeasonLabel(s.season)}{' '}
                <span className="hist-pill__count">
                  {s.row_count.toLocaleString()}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Main filter grid */}
      <div className="hist-filter-grid">
        {/* Team */}
        <label className="hist-field">
          <span className="control-label">Team</span>
          <select
            className="select-input"
            aria-label="Team"
            value={filters.team}
            onChange={(e) =>
              onChangeFilters({ ...filters, team: e.target.value })
            }
          >
            <option value="">All Teams</option>
            {teams.map((t) => (
              <option key={t.team_code} value={t.team_code}>
                {t.team_code} ({t.seasons.map(formatSeasonLabel).join(', ')})
              </option>
            ))}
          </select>
        </label>

        {/* Accessible keyboard searchable player ID combobox */}
        <HistoricalPlayerCombobox
          label="Shooter (Name, Alias, or Player ID)"
          players={players}
          loading={metaLoading}
          query={playerQuery}
          selectedPlayerId={filters.shooterId}
          selectedPlayerLabel={filters.shooterLabel}
          onQueryChange={onPlayerQueryChange}
          onSelectPlayer={(player, formattedLabel) =>
            onChangeFilters({
              ...filters,
              shooterId: player.player_id,
              shooterLabel: formattedLabel,
            })
          }
          onClearPlayer={() =>
            onChangeFilters({ ...filters, shooterId: null, shooterLabel: '' })
          }
        />

        {/* Shot Type */}
        <label className="hist-field">
          <span className="control-label">Shot Type</span>
          <select
            className="select-input"
            aria-label="Shot Type"
            value={filters.shotType}
            onChange={(e) =>
              onChangeFilters({ ...filters, shotType: e.target.value })
            }
          >
            <option value="">All Shot Types</option>
            {shotTypes.map((st) => (
              <option key={st.shot_type} value={st.shot_type}>
                {st.shot_type} ({st.row_count.toLocaleString()})
              </option>
            ))}
          </select>
        </label>

        {/* Event / Outcome */}
        <label className="hist-field">
          <span className="control-label">Outcome (Event)</span>
          <select
            className="select-input"
            aria-label="Outcome"
            value={filters.event}
            onChange={(e) =>
              onChangeFilters({ ...filters, event: e.target.value })
            }
          >
            <option value="">All Outcomes (GOAL/SHOT/MISS)</option>
            {events.map((ev) => (
              <option key={ev.event} value={ev.event}>
                {EVENT_DISPLAY_LABELS[ev.event] ?? ev.event} (
                {ev.row_count.toLocaleString()})
              </option>
            ))}
          </select>
        </label>

        {/* Game Type */}
        <label className="hist-field">
          <span className="control-label">Game Type</span>
          <select
            className="select-input"
            aria-label="Game Type"
            value={filters.playoff}
            onChange={(e) =>
              onChangeFilters({
                ...filters,
                playoff: e.target.value as HistoricalPlayoffFilter,
              })
            }
          >
            {Object.entries(PLAYOFF_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>
        </label>

        {/* Empty Net */}
        <label className="hist-field">
          <span className="control-label">Empty Net</span>
          <select
            className="select-input"
            aria-label="Empty Net"
            value={filters.emptyNet}
            onChange={(e) =>
              onChangeFilters({
                ...filters,
                emptyNet: e.target.value as HistoricalEmptyNetFilter,
              })
            }
          >
            {EMPTY_NET_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        {/* Zone Scope */}
        <label className="hist-field">
          <span className="control-label">Zone Scope</span>
          <select
            className="select-input"
            aria-label="Zone Scope"
            value={filters.zone}
            onChange={(e) =>
              onChangeFilters({
                ...filters,
                zone: e.target.value as HistoricalZoneFilter,
              })
            }
          >
            {Object.entries(ZONE_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  )
}
