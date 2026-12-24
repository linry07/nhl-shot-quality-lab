import { useMemo, useState } from 'react'
import {
  INDIVIDUAL_MARKER_THRESHOLD,
  formatGameClock,
  formatSeasonLabel,
  shotRecordKey,
} from '../../types/historical.ts'
import type {
  HistoricalBin,
  HistoricalBinSize,
  HistoricalBinsResponse,
  HistoricalShotRecord,
} from '../../types/historical.ts'
import { HalfRinkMarkings } from './HalfRinkMarkings.tsx'

interface HistoricalRinkProps {
  mapKey: string
  mapMode: 'empty' | 'markers' | 'bins'
  markers: HistoricalShotRecord[] | null
  bins: HistoricalBinsResponse | null
  binSize: HistoricalBinSize
  onChangeBinSize: (b: HistoricalBinSize) => void
  loading: boolean
  error: string | null
  onRetry: () => void
  selectedShotKey: string | null
  onSelectShot: (shot: HistoricalShotRecord) => void
}

/** Perceptual dark-friendly ramp for bin attempt counts (log-scaled). */
function binColor(attempts: number, maxAttempts: number): string {
  if (attempts <= 0 || maxAttempts <= 0) return 'rgba(56, 189, 248, 0.2)'
  const t =
    maxAttempts <= 1
      ? 1
      : Math.log(attempts) / Math.log(maxAttempts)
  if (t < 0.25) return 'rgba(14, 165, 233, 0.42)'
  if (t < 0.5) return 'rgba(56, 189, 248, 0.62)'
  if (t < 0.72) return 'rgba(251, 191, 36, 0.72)'
  if (t < 0.88) return 'rgba(249, 115, 22, 0.82)'
  return 'rgba(244, 63, 94, 0.90)'
}

function formatZoneLabel(zoneClass: string): string {
  switch (zoneClass) {
    case 'interactive_oz':
      return 'Interactive OZ'
    case 'outside_oz':
      return 'Outside OZ (x < 25)'
    case 'behind_goal':
      return 'Behind Goal (x > 89)'
    case 'rounded_corner':
      return 'Outside Rounded Corner'
    case 'outside_boards':
      return 'Outside Boards (|y| > 42.5)'
    case 'too_close':
      return 'Within 1 ft of Goal'
    default:
      return zoneClass
  }
}

export function HistoricalRink({
  mapKey,
  mapMode,
  markers,
  bins,
  binSize,
  onChangeBinSize,
  loading,
  error,
  onRetry,
  selectedShotKey,
  onSelectShot,
}: HistoricalRinkProps) {
  const [hoveredBinState, setHoveredBinState] = useState<{
    mapKey: string
    bin: HistoricalBin
  } | null>(null)
  const [selectedBinState, setSelectedBinState] = useState<{
    mapKey: string
    bin: HistoricalBin
  } | null>(null)
  const [hoveredShotState, setHoveredShotState] = useState<{
    mapKey: string
    shot: HistoricalShotRecord
  } | null>(null)

  const interactive = !loading && !error

  // Validate hover/selection strictly against current mapKey AND current loaded data
  const activeBin = useMemo(() => {
    if (!interactive || mapMode !== 'bins' || !bins) return null
    const candidate =
      hoveredBinState?.mapKey === mapKey
        ? hoveredBinState.bin
        : selectedBinState?.mapKey === mapKey
          ? selectedBinState.bin
          : null
    if (!candidate) return null
    return (
      bins.bins.find((b) => b.x0 === candidate.x0 && b.y0 === candidate.y0) ??
      null
    )
  }, [interactive, mapMode, bins, mapKey, hoveredBinState, selectedBinState])

  // Dynamic viewBox covers x in [-2, 104+] and y in [-46, +46+] so zero bins or
  // markers are ever clipped at the boards or behind the goal line.
  const viewBox = useMemo(() => {
    let minX = 0
    let maxX = 102
    let minY = -46
    let maxY = 46

    if (mapMode === 'bins' && bins) {
      for (const b of bins.bins) {
        if (b.x0 < minX) minX = b.x0
        if (b.x1 > maxX) maxX = b.x1
        // SVG y = -rinkY
        const svgTop = -b.y1
        const svgBot = -b.y0
        if (svgTop < minY) minY = svgTop
        if (svgBot > maxY) maxY = svgBot
      }
      // Guarantee at least x=104 right margin if any bin extends near end boards
      if (maxX < 104) maxX = 104
    } else if (mapMode === 'markers' && markers) {
      for (const m of markers) {
        if (m.x_adj - 2 < minX) minX = m.x_adj - 2
        if (m.x_adj + 2 > maxX) maxX = m.x_adj + 2
        const svgY = -m.y_adj
        if (svgY - 2 < minY) minY = svgY - 2
        if (svgY + 2 > maxY) maxY = svgY + 2
      }
    }

    const padX = 2
    const padY = 2
    const x = minX - padX
    const y = minY - padY
    const w = maxX - minX + padX * 2
    const h = maxY - minY + padY * 2
    return `${x} ${y} ${w} ${h}`
  }, [mapMode, bins, markers])

  const maxBinAttempts = useMemo(() => {
    if (!bins || bins.bins.length === 0) return 0
    return bins.bins.reduce((m, b) => (b.attempts > m ? b.attempts : m), 0)
  }, [bins])

  const activeShot = useMemo(() => {
    if (!interactive || mapMode !== 'markers' || !markers) return null
    if (hoveredShotState?.mapKey === mapKey) {
      const hoveredKey = shotRecordKey(hoveredShotState.shot)
      return markers.find((m) => shotRecordKey(m) === hoveredKey) ?? null
    }
    if (selectedShotKey) {
      return markers.find((m) => shotRecordKey(m) === selectedShotKey) ?? null
    }
    return null
  }, [interactive, mapMode, markers, mapKey, hoveredShotState, selectedShotKey])

  return (
    <section className="rink-card hist-rink" aria-labelledby="hist-rink-heading">
      <div className="rink-card__header">
        <div>
          <h2 id="hist-rink-heading" className="section-title">
            Normalized Half-Rink Shot Map
          </h2>
          <p className="rink-card__hint">
            True attack-normalized signed coordinates (goal at (89, 0), +y up /
            SVG y inverted). Includes neutral zone, behind-goal, and
            outside-boards shots without clamping.
          </p>
        </div>

        <div className="hist-rink-controls">
          <span className="hist-mode-badge" data-testid="rink-mode-badge">
            {mapMode === 'markers'
              ? `Individual Shots (${markers?.length ?? 0} ≤ ${INDIVIDUAL_MARKER_THRESHOLD})`
              : mapMode === 'bins'
                ? `Spatial Density (${bins?.total_attempts.toLocaleString() ?? '…'} att · ${bins?.bins.length ?? 0} bins)`
                : 'No Matching Shots'}
          </span>

          {mapMode === 'bins' && (
            <div
              className="hist-bin-toggle"
              role="group"
              aria-label="Density bin size"
            >
              {([2, 4] as HistoricalBinSize[]).map((size) => (
                <button
                  key={size}
                  type="button"
                  className={`hist-pill ${binSize === size ? 'hist-pill--active' : ''}`}
                  aria-pressed={binSize === size}
                  onClick={() => onChangeBinSize(size)}
                >
                  {size} ft bins
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {error ? (
        <div className="prediction-error" role="alert">
          <p className="prediction-error__title">Unable to load shot map</p>
          <p className="prediction-error__msg">{error}</p>
          <button type="button" className="btn-primary" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : (
        <div className="rink-stage hist-rink-stage">
          {loading && (
            <div className="hist-map-loading" aria-live="polite">
              <div className="spinner" aria-hidden="true" />
              <span>Updating shot map…</span>
            </div>
          )}

          <svg
            viewBox={viewBox}
            className={`rink-svg hist-rink-svg ${loading ? 'hist-dimmed' : ''}`}
            role="img"
            aria-label={`Historical shot map in ${mapMode} mode using normalized coordinates with no clamping`}
            data-testid="historical-rink-svg"
            data-mode={mapMode}
          >
            <HalfRinkMarkings hatchId="histBehindGoalHatch" />

            {/* Density bins layer (UN-CLAMPED, NO CLIP PATH) */}
            {mapMode === 'bins' &&
              bins?.bins.map((b) => {
                const svgX = b.x0
                const svgY = -b.y1
                const size = b.x1 - b.x0
                const isSelected =
                  activeBin && activeBin.x0 === b.x0 && activeBin.y0 === b.y0
                return (
                  <g
                    key={`${b.x0}:${b.y0}`}
                    className="hist-bin"
                    tabIndex={interactive ? 0 : -1}
                    role="button"
                    aria-disabled={!interactive}
                    aria-label={`Bin x ${b.x0} to ${b.x1}, y ${b.y0} to ${b.y1}: ${b.attempts} attempts, ${b.goals} goals`}
                    data-testid="hist-bin"
                    pointerEvents={interactive ? undefined : 'none'}
                    onMouseEnter={() => {
                      if (!interactive) return
                      setHoveredBinState({ mapKey, bin: b })
                    }}
                    onMouseLeave={() => setHoveredBinState(null)}
                    onFocus={() => {
                      if (!interactive) return
                      setHoveredBinState({ mapKey, bin: b })
                    }}
                    onBlur={() => setHoveredBinState(null)}
                    onClick={() => {
                      if (!interactive) return
                      setSelectedBinState({ mapKey, bin: b })
                    }}
                    onKeyDown={(e) => {
                      if (!interactive) return
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setSelectedBinState({ mapKey, bin: b })
                      }
                    }}
                  >
                    <rect
                      x={svgX}
                      y={svgY}
                      width={size}
                      height={size}
                      fill={binColor(b.attempts, maxBinAttempts)}
                      stroke={
                        isSelected
                          ? '#f8fafc'
                          : b.outside_interactive_attempts > 0
                            ? 'rgba(251, 191, 36, 0.55)'
                            : 'rgba(15, 23, 42, 0.32)'
                      }
                      strokeWidth={isSelected ? 0.45 : 0.15}
                    />
                    {b.goals > 0 && size >= 2 && (
                      <circle
                        cx={svgX + size / 2}
                        cy={svgY + size / 2}
                        r={Math.min(0.65, size * 0.16)}
                        fill="#34d399"
                        fillOpacity="0.85"
                        pointerEvents="none"
                      />
                    )}
                  </g>
                )
              })}

            {/* Individual shot markers layer (UN-CLAMPED, NO CLIP PATH) */}
            {mapMode === 'markers' &&
              markers?.map((shot) => {
                const key = shotRecordKey(shot)
                const isSelected = key === selectedShotKey
                const svgX = shot.x_adj
                const svgY = -shot.y_adj
                const isGoal = shot.event === 'GOAL'
                const isMiss = shot.event === 'MISS'
                const label = `${shot.event}: ${shot.shooter_display_name ?? shot.shooter_name_raw ?? 'Unknown'} (${shot.team_code}) at (${shot.x_adj.toFixed(1)}, ${shot.y_adj.toFixed(1)}) ft, ${shot.shot_type}, MoneyPuck xG ${shot.moneypuck_xg !== null ? (shot.moneypuck_xg * 100).toFixed(1) + '%' : 'N/A'}`

                return (
                  <g
                    key={key}
                    transform={`translate(${svgX} ${svgY})`}
                    className="hist-marker"
                    tabIndex={interactive ? 0 : -1}
                    role="button"
                    aria-disabled={!interactive}
                    aria-label={label}
                    data-testid="hist-marker"
                    data-event={shot.event}
                    data-is-goal={isGoal ? 'true' : 'false'}
                    pointerEvents={interactive ? undefined : 'none'}
                    onMouseEnter={() => {
                      if (!interactive) return
                      setHoveredShotState({ mapKey, shot })
                    }}
                    onMouseLeave={() => setHoveredShotState(null)}
                    onFocus={() => {
                      if (!interactive) return
                      setHoveredShotState({ mapKey, shot })
                    }}
                    onBlur={() => setHoveredShotState(null)}
                    onClick={() => {
                      if (!interactive) return
                      onSelectShot(shot)
                    }}
                    onKeyDown={(e) => {
                      if (!interactive) return
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onSelectShot(shot)
                      }
                    }}
                  >
                    {isGoal ? (
                      <rect
                        x={isSelected ? -1.8 : -1.35}
                        y={isSelected ? -1.8 : -1.35}
                        width={isSelected ? 3.6 : 2.7}
                        height={isSelected ? 3.6 : 2.7}
                        rx={0.25}
                        transform="rotate(45)"
                        fill="#34d399"
                        stroke={isSelected ? '#ffffff' : '#052e16'}
                        strokeWidth={isSelected ? 0.55 : 0.35}
                      />
                    ) : isMiss ? (
                      <circle
                        r={isSelected ? 1.55 : 1.05}
                        fill="rgba(251, 191, 36, 0.2)"
                        stroke={isSelected ? '#ffffff' : '#fbbf24'}
                        strokeWidth={isSelected ? 0.5 : 0.35}
                      />
                    ) : (
                      <circle
                        r={isSelected ? 1.55 : 1.1}
                        fill="#38bdf8"
                        fillOpacity={isSelected ? 1 : 0.85}
                        stroke={isSelected ? '#ffffff' : '#082f49'}
                        strokeWidth={isSelected ? 0.5 : 0.3}
                      />
                    )}
                  </g>
                )
              })}

            {mapMode === 'empty' && !loading && (
              <text
                x={50}
                y={0}
                textAnchor="middle"
                fontSize="3.4"
                fill="#94a3b8"
                fontWeight="600"
              >
                No shots match the current filters
              </text>
            )}
          </svg>
        </div>
      )}

      {/* Legend */}
      <div className="hist-map-footer">
        {mapMode === 'bins' ? (
          <div className="hist-density-legend" aria-label="Bin attempt density legend">
            <span className="hist-legend-label">Attempts / bin (log scale):</span>
            <div className="hist-ramp" aria-hidden="true">
              <span style={{ background: 'rgba(14, 165, 233, 0.42)' }} />
              <span style={{ background: 'rgba(56, 189, 248, 0.62)' }} />
              <span style={{ background: 'rgba(251, 191, 36, 0.72)' }} />
              <span style={{ background: 'rgba(249, 115, 22, 0.82)' }} />
              <span style={{ background: 'rgba(244, 63, 94, 0.90)' }} />
            </div>
            <span className="hist-mono">
              1 → {maxBinAttempts.toLocaleString()}
            </span>
            <span className="legend-item">
              <span className="hist-goal-dot" aria-hidden="true" />
              Bin contains goal(s)
            </span>
            <span className="legend-item">
              <span className="hist-out-swatch" aria-hidden="true" />
              Outside interactive zone
            </span>
          </div>
        ) : (
          <div className="rink-legend">
            <span className="legend-item">
              <span className="hist-legend-goal" aria-hidden="true" />
              Goal
            </span>
            <span className="legend-item">
              <span className="hist-legend-shot" aria-hidden="true" />
              Saved Shot (SHOT)
            </span>
            <span className="legend-item">
              <span className="hist-legend-miss" aria-hidden="true" />
              Missed Shot (MISS)
            </span>
          </div>
        )}

        {/* Inspector strip */}
        <div className="hist-inspector" aria-live="polite" data-testid="rink-inspector">
          {loading ? (
            <span className="hist-inspector__hint">
              Updating selection — waiting for current dataset…
            </span>
          ) : error ? (
            <span className="hist-inspector__hint">
              Selection unavailable while shot map request has an error.
            </span>
          ) : mapMode === 'bins' && activeBin ? (
            <>
              <strong>
                Bin x:[{activeBin.x0}, {activeBin.x1}) · y:[{activeBin.y0},{' '}
                {activeBin.y1}) ft
              </strong>
              <span>
                {activeBin.attempts.toLocaleString()} att ·{' '}
                {activeBin.goals.toLocaleString()} G ·{' '}
                {activeBin.shots_on_goal.toLocaleString()} SOG · MoneyPuck xG{' '}
                {activeBin.moneypuck_xg_sum.toFixed(2)}
                {activeBin.outside_interactive_attempts > 0
                  ? ` · ${activeBin.outside_interactive_attempts.toLocaleString()} outside interactive OZ`
                  : ''}
              </span>
            </>
          ) : mapMode === 'markers' && activeShot ? (
            <>
              <strong>
                {activeShot.event} ·{' '}
                {activeShot.shooter_display_name ??
                  activeShot.shooter_name_raw ??
                  'Unknown'}{' '}
                ({activeShot.team_code})
              </strong>
              <span>
                {formatSeasonLabel(activeShot.season)} G{activeShot.game_id} · P
                {activeShot.period} ·{' '}
                {formatGameClock(activeShot.game_time_sec)} game elapsed · (
                {activeShot.x_adj.toFixed(1)}, {activeShot.y_adj.toFixed(1)}) ft
                · {activeShot.shot_distance.toFixed(1)} ft ·{' '}
                {activeShot.shot_angle.toFixed(1)}° · {activeShot.shot_type} ·{' '}
                {formatZoneLabel(activeShot.zone_class)} · MoneyPuck xG{' '}
                {activeShot.moneypuck_xg !== null
                  ? `${(activeShot.moneypuck_xg * 100).toFixed(1)}%`
                  : 'N/A'}
              </span>
            </>
          ) : (
            <span className="hist-inspector__hint">
              {mapMode === 'bins'
                ? 'Hover or focus a bin to inspect exact coordinates, attempts, goals, and MoneyPuck xG. Narrow filters to ≤200 attempts for individual shot markers.'
                : mapMode === 'markers'
                  ? 'Hover, focus, or click a shot marker to inspect full record details.'
                  : 'Adjust filters to inspect historical shot locations.'}
            </span>
          )}
        </div>
      </div>
    </section>
  )
}
