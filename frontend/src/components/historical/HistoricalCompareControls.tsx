import {
  formatCompareSideLabel,
  formatSeasonLabel,
} from '../../types/historical.ts'
import type {
  CompareEntityType,
  CompareSharedFilters,
  CompareSideSelection,
  HistoricalEmptyNetFilter,
  HistoricalMetadataResponse,
  HistoricalPlayoffFilter,
  HistoricalZoneFilter,
} from '../../types/historical.ts'
import type { CompareSideResult } from '../../hooks/useHistoricalComparison.ts'
import { HistoricalPlayerCombobox } from './HistoricalPlayerCombobox.tsx'

interface HistoricalCompareControlsProps {
  entityType: CompareEntityType
  onChangeEntityType: (t: CompareEntityType) => void
  metadata: HistoricalMetadataResponse | null
  metaLoading: boolean
  metaError: string | null
  onRetryMeta: () => void
  sideASelection: CompareSideSelection
  sideBSelection: CompareSideSelection
  sideA: CompareSideResult
  sideB: CompareSideResult
  onChangeSideA: (s: CompareSideSelection) => void
  onChangeSideB: (s: CompareSideSelection) => void
  onChangePlayerQueryA: (q: string) => void
  onChangePlayerQueryB: (q: string) => void
  sharedFilters: CompareSharedFilters
  onChangeSharedFilters: (f: CompareSharedFilters) => void
  onSwapSides: () => void
  onReset: () => void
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

export function HistoricalCompareControls({
  entityType,
  onChangeEntityType,
  metadata,
  metaLoading,
  metaError,
  onRetryMeta,
  sideASelection,
  sideBSelection,
  sideA,
  sideB,
  onChangeSideA,
  onChangeSideB,
  onChangePlayerQueryA,
  onChangePlayerQueryB,
  sharedFilters,
  onChangeSharedFilters,
  onSwapSides,
  onReset,
}: HistoricalCompareControlsProps) {
  const seasons = metadata?.seasons ?? []
  const teams = metadata?.teams ?? []
  const shotTypes = metadata?.shot_types ?? []

  const toggleSeason = (
    selection: CompareSideSelection,
    onChange: (next: CompareSideSelection) => void,
    season: number,
  ) => {
    const exists = selection.seasons.includes(season)
    const nextSeasons = exists
      ? selection.seasons.filter((yr) => yr !== season)
      : [...selection.seasons, season].sort((a, b) => a - b)
    onChange({ ...selection, seasons: nextSeasons })
  }

  const renderSideCard = (
    slot: 'A' | 'B',
    selection: CompareSideSelection,
    sideData: CompareSideResult,
    onChange: (next: CompareSideSelection) => void,
    onQueryChange: (q: string) => void,
  ) => {
    const labelText = formatCompareSideLabel(entityType, selection)
    return (
      <div
        className={`hist-cmp-side hist-cmp-side--${slot.toLowerCase()}`}
        data-testid={`compare-side-${slot.toLowerCase()}`}
      >
        <div className="hist-cmp-side__header">
          <span className={`slot-label slot-label--${slot.toLowerCase()}`}>
            <span
              className={`slot-swatch slot-swatch--${slot.toLowerCase()}`}
              aria-hidden="true"
            />
            Side {slot}
          </span>
          <span className="hist-cmp-side__summary">{labelText}</span>
        </div>

        {entityType === 'team' ? (
          <label className="hist-field">
            <span className="control-label">Team {slot}</span>
            <select
              className="select-input"
              aria-label={`Team ${slot}`}
              value={selection.teamCode}
              onChange={(e) =>
                onChange({ ...selection, teamCode: e.target.value })
              }
            >
              <option value="">
                {metaLoading && teams.length === 0
                  ? 'Loading teams…'
                  : 'Select team…'}
              </option>
              {teams.map((t) => (
                <option key={t.team_code} value={t.team_code}>
                  {t.team_code} ({t.seasons.map(formatSeasonLabel).join(', ')})
                </option>
              ))}
            </select>
          </label>
        ) : (
          <HistoricalPlayerCombobox
            label={`Shooter ${slot} (Name, Alias, or Player ID)`}
            players={sideData.players}
            loading={sideData.playersLoading}
            query={sideData.playerQuery}
            selectedPlayerId={selection.playerId}
            selectedPlayerLabel={selection.playerLabel}
            onQueryChange={onQueryChange}
            onSelectPlayer={(player, formattedLabel) =>
              onChange({
                ...selection,
                playerId: player.player_id,
                playerLabel: formattedLabel,
              })
            }
            onClearPlayer={() =>
              onChange({ ...selection, playerId: null, playerLabel: '' })
            }
            testIdPrefix={`compare-player-${slot.toLowerCase()}`}
          />
        )}

        <div className="control-group hist-cmp-seasons">
          <div className="control-label-row">
            <span className="control-label">Side {slot} Seasons</span>
            <span className="control-meta">
              {selection.seasons.length === 0
                ? 'All available'
                : `${selection.seasons.length} selected`}
            </span>
          </div>
          <div
            className="hist-season-pills"
            role="group"
            aria-label={`Side ${slot} seasons`}
          >
            <button
              type="button"
              className={`hist-pill ${selection.seasons.length === 0 ? 'hist-pill--active' : ''}`}
              aria-pressed={selection.seasons.length === 0}
              onClick={() => onChange({ ...selection, seasons: [] })}
            >
              All Seasons
            </button>
            {seasons.map((s) => {
              const active = selection.seasons.includes(s.season)
              return (
                <button
                  key={s.season}
                  type="button"
                  className={`hist-pill ${active ? 'hist-pill--active' : ''}`}
                  aria-pressed={active}
                  onClick={() => toggleSeason(selection, onChange, s.season)}
                >
                  {formatSeasonLabel(s.season)}
                </button>
              )
            })}
          </div>
        </div>
      </div>
    )
  }

  return (
    <section
      className="panel hist-cmp-controls"
      aria-labelledby="hist-cmp-controls-heading"
    >
      <div className="panel__header hist-filters__header">
        <div>
          <h2 id="hist-cmp-controls-heading" className="section-title">
            Comparison Setup
          </h2>
          <span className="panel__subtitle">
            Compare players by unique ID, teams by code, or the same entity across seasons
          </span>
        </div>

        <div className="hist-cmp-toolbar">
          <div
            className="mode-toggle"
            role="group"
            aria-label="Comparison entity type"
          >
            <button
              type="button"
              className={`mode-toggle__btn ${entityType === 'team' ? 'mode-toggle__btn--active' : ''}`}
              aria-pressed={entityType === 'team'}
              onClick={() => onChangeEntityType('team')}
            >
              Teams
            </button>
            <button
              type="button"
              className={`mode-toggle__btn ${entityType === 'player' ? 'mode-toggle__btn--active' : ''}`}
              aria-pressed={entityType === 'player'}
              onClick={() => onChangeEntityType('player')}
            >
              Players
            </button>
          </div>

          <button
            type="button"
            className="btn-secondary compare-action-btn"
            onClick={onSwapSides}
          >
            Swap A ↔ B
          </button>
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={onReset}
          >
            Reset
          </button>
        </div>
      </div>

      {metaError && !metadata && (
        <div className="prediction-error" role="alert">
          <p className="prediction-error__title">Unable to load filter options</p>
          <p className="prediction-error__msg">{metaError}</p>
          <button type="button" className="btn-primary" onClick={onRetryMeta}>
            Retry Options
          </button>
        </div>
      )}

      <div className="hist-cmp-sides-grid">
        {renderSideCard(
          'A',
          sideASelection,
          sideA,
          onChangeSideA,
          onChangePlayerQueryA,
        )}
        {renderSideCard(
          'B',
          sideBSelection,
          sideB,
          onChangeSideB,
          onChangePlayerQueryB,
        )}
      </div>

      <div className="hist-cmp-shared">
        <div className="hist-cmp-shared__grid">
          <label className="hist-field">
            <span className="control-label">Shared Shot Type</span>
            <select
              className="select-input"
              aria-label="Shared Shot Type"
              value={sharedFilters.shotType}
              onChange={(e) =>
                onChangeSharedFilters({
                  ...sharedFilters,
                  shotType: e.target.value,
                })
              }
            >
              <option value="">
                {metaLoading && shotTypes.length === 0
                  ? 'Loading shot types…'
                  : 'All Shot Types'}
              </option>
              {shotTypes.map((st) => (
                <option key={st.shot_type} value={st.shot_type}>
                  {st.shot_type} ({st.row_count.toLocaleString()})
                </option>
              ))}
            </select>
          </label>

          <label className="hist-field">
            <span className="control-label">Shared Game Type</span>
            <select
              className="select-input"
              aria-label="Shared Game Type"
              value={sharedFilters.playoff}
              onChange={(e) =>
                onChangeSharedFilters({
                  ...sharedFilters,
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

          <label className="hist-field">
            <span className="control-label">Shared Empty Net</span>
            <select
              className="select-input"
              aria-label="Shared Empty Net"
              value={sharedFilters.emptyNet}
              onChange={(e) =>
                onChangeSharedFilters({
                  ...sharedFilters,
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

          <label className="hist-field">
            <span className="control-label">Shared Zone Scope</span>
            <select
              className="select-input"
              aria-label="Shared Zone Scope"
              value={sharedFilters.zone}
              onChange={(e) =>
                onChangeSharedFilters({
                  ...sharedFilters,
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

        <p className="hist-footnote" data-testid="compare-no-outcome-note">
          Outcome-only filtering (Goal / Saved Shot / Missed) is intentionally
          omitted in Compare mode and is never inherited from Explore, so
          attempt volume, shooting percentages, and MoneyPuck xG stay
          apples-to-apples.
        </p>
      </div>
    </section>
  )
}
