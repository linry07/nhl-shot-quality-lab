import {
  formatGameClock,
  formatSeasonLabel,
  shotRecordKey,
} from '../../types/historical.ts'
import type {
  HistoricalShotRecord,
  HistoricalShotsResponse,
  HistoricalSort,
} from '../../types/historical.ts'

interface HistoricalShotTableProps {
  table: HistoricalShotsResponse | null
  loading: boolean
  error: string | null
  page: number
  pageSize: number
  sort: HistoricalSort
  selectedShotKey: string | null
  onChangePage: (page: number) => void
  onChangePageSize: (size: number) => void
  onChangeSort: (sort: HistoricalSort) => void
  onSelectShot: (shot: HistoricalShotRecord) => void
  onRetry: () => void
}

const SORT_LABELS: Record<HistoricalSort, string> = {
  chronological: 'Oldest First (Chronological)',
  newest: 'Newest First',
  xg_desc: 'MoneyPuck xG (High → Low)',
  xg_asc: 'MoneyPuck xG (Low → High)',
  distance_asc: 'Distance (Close → Far)',
  distance_desc: 'Distance (Far → Close)',
}

export function HistoricalShotTable({
  table,
  loading,
  error,
  page,
  pageSize,
  sort,
  selectedShotKey,
  onChangePage,
  onChangePageSize,
  onChangeSort,
  onSelectShot,
  onRetry,
}: HistoricalShotTableProps) {
  const totalCount = table?.total_count ?? 0
  const totalPages = table?.total_pages ?? 0
  const startIdx = totalCount === 0 ? 0 : (page - 1) * pageSize + 1
  const endIdx = Math.min(totalCount, page * pageSize)

  return (
    <section
      className="panel hist-table-panel"
      aria-labelledby="hist-table-heading"
      aria-busy={loading}
    >
      <div className="panel__header hist-table__header">
        <div>
          <h2 id="hist-table-heading" className="section-title">
            Shot Records
          </h2>
          <span className="panel__subtitle" data-testid="table-range-label">
            {table
              ? totalCount === 0
                ? 'Showing 0 of 0 matching attempts'
                : `Showing ${startIdx.toLocaleString()}–${endIdx.toLocaleString()} of ${totalCount.toLocaleString()} matching attempts`
              : 'Loading records…'}
          </span>
        </div>

        <div className="hist-table-controls">
          <label className="hist-inline-select">
            <span>Sort</span>
            <select
              className="select-input"
              aria-label="Sort shot records"
              value={sort}
              onChange={(e) => onChangeSort(e.target.value as HistoricalSort)}
            >
              {Object.entries(SORT_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="hist-inline-select">
            <span>Rows</span>
            <select
              className="select-input"
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => onChangePageSize(Number(e.target.value))}
            >
              {[25, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {error ? (
        <div className="prediction-error" role="alert">
          <p className="prediction-error__title">Unable to load shot records</p>
          <p className="prediction-error__msg">{error}</p>
          <button type="button" className="btn-primary" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : loading && !table ? (
        <div className="prediction-state">
          <div className="spinner" aria-hidden="true" />
          <p className="prediction-caption">Loading shot records…</p>
        </div>
      ) : !table || table.items.length === 0 ? (
        <p className="hist-empty-note" data-testid="table-empty">
          No shot records match the current filters.
        </p>
      ) : (
        <>
          <div className={`hist-table-scroll ${loading ? 'hist-dimmed' : ''}`}>
            <table className="hist-table">
              <thead>
                <tr>
                  <th scope="col">Season / Game</th>
                  <th scope="col" title="Elapsed game time from start of game (not period clock)">
                    Game Elapsed
                  </th>
                  <th scope="col">Shooter (ID)</th>
                  <th scope="col">Team</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Type</th>
                  <th scope="col">Coords (ft)</th>
                  <th scope="col">Dist / Angle</th>
                  <th scope="col">Flags</th>
                  <th scope="col">MoneyPuck xG</th>
                </tr>
              </thead>
              <tbody>
                {table.items.map((shot) => {
                  const key = shotRecordKey(shot)
                  const isSelected = key === selectedShotKey
                  return (
                    <tr
                      key={key}
                      className={`hist-row ${shot.event === 'GOAL' ? 'hist-row--goal' : ''} ${isSelected ? 'hist-row--selected' : ''}`}
                      onClick={() => onSelectShot(shot)}
                    >
                      <td className="hist-mono">
                        {formatSeasonLabel(shot.season)} · {shot.game_id}
                        {shot.is_playoff === 1 && (
                          <span className="hist-tag hist-tag--po">PO</span>
                        )}
                      </td>
                      <td
                        className="hist-mono"
                        title={`Period ${shot.period}, ${formatGameClock(shot.game_time_sec)} elapsed game time`}
                      >
                        P{shot.period} · {formatGameClock(shot.game_time_sec)}
                      </td>
                      <td>
                        {shot.shooter_display_name ??
                          shot.shooter_name_raw ??
                          'Unknown'}
                        {shot.shooter_id !== null && (
                          <span className="hist-id-sub">#{shot.shooter_id}</span>
                        )}
                      </td>
                      <td className="hist-mono">{shot.team_code}</td>
                      <td>
                        <span
                          className={`hist-event-pill hist-event-pill--${shot.event.toLowerCase()}`}
                        >
                          {shot.event}
                        </span>
                      </td>
                      <td>{shot.shot_type}</td>
                      <td className="hist-mono">
                        ({shot.x_adj.toFixed(1)}, {shot.y_adj.toFixed(1)})
                        {shot.zone_class !== 'interactive_oz' && (
                          <span
                            className="hist-tag hist-tag--out"
                            title={`Zone: ${shot.zone_class}`}
                          >
                            {shot.zone_class === 'behind_goal'
                              ? 'BG'
                              : shot.zone_class === 'outside_oz'
                                ? 'OUT'
                                : 'EDGE'}
                          </span>
                        )}
                      </td>
                      <td className="hist-mono">
                        {shot.shot_distance.toFixed(1)} ft /{' '}
                        {shot.shot_angle.toFixed(1)}°
                      </td>
                      <td>
                        {shot.is_empty_net === 1 && (
                          <span className="hist-tag hist-tag--en">EN</span>
                        )}
                        {shot.is_rebound === 1 && (
                          <span className="hist-tag">REB</span>
                        )}
                        {shot.is_rush === 1 && (
                          <span className="hist-tag">RUSH</span>
                        )}
                      </td>
                      <td className="hist-mono">
                        {shot.moneypuck_xg !== null
                          ? `${(shot.moneypuck_xg * 100).toFixed(2)}%`
                          : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="hist-pagination">
            <button
              type="button"
              className="btn-secondary"
              disabled={page <= 1 || loading}
              onClick={() => onChangePage(page - 1)}
            >
              Previous
            </button>
            <span className="hist-mono" data-testid="table-page-indicator">
              Page {page} of {Math.max(1, totalPages)}
            </span>
            <button
              type="button"
              className="btn-secondary"
              disabled={page >= totalPages || loading}
              onClick={() => onChangePage(page + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </section>
  )
}
