import { useMemo, useState } from 'react'
import type {
  CompareMapMetric,
  HistoricalBin,
  HistoricalBinSize,
  HistoricalBinsResponse,
} from '../../types/historical.ts'
import type { CompareSideResult } from '../../hooks/useHistoricalComparison.ts'
import { HalfRinkMarkings } from './HalfRinkMarkings.tsx'

interface HistoricalCompareRinkPairProps {
  compareMapKey: string
  labelA: string
  labelB: string
  sideA: CompareSideResult
  sideB: CompareSideResult
  binSize: HistoricalBinSize
  mapMetric: CompareMapMetric
  onChangeBinSize: (b: HistoricalBinSize) => void
  onChangeMapMetric: (m: CompareMapMetric) => void
  onRetryA: () => void
  onRetryB: () => void
}

function getBinXgCount(bin: HistoricalBin): number {
  return bin.moneypuck_xg_count ?? bin.attempts
}

function getBinAvgXg(bin: HistoricalBin): number | null {
  const count = getBinXgCount(bin)
  if (count <= 0) return null
  if (bin.moneypuck_xg_mean !== undefined) return bin.moneypuck_xg_mean
  return bin.moneypuck_xg_sum / count
}

function volumeColor(attempts: number, maxAttempts: number): string {
  if (attempts <= 0 || maxAttempts <= 0) return 'rgba(56, 189, 248, 0.16)'
  const t = maxAttempts <= 1 ? 1 : Math.log(attempts) / Math.log(maxAttempts)
  if (t < 0.25) return 'rgba(14, 165, 233, 0.42)'
  if (t < 0.5) return 'rgba(56, 189, 248, 0.62)'
  if (t < 0.72) return 'rgba(251, 191, 36, 0.74)'
  if (t < 0.88) return 'rgba(249, 115, 22, 0.84)'
  return 'rgba(244, 63, 94, 0.90)'
}

function avgXgColor(avgXg: number, maxAvgXg: number): string {
  if (maxAvgXg <= 0) return 'rgba(56, 189, 248, 0.28)'
  const t = Math.min(1, Math.max(0, avgXg / maxAvgXg))
  if (t < 0.2) return 'rgba(14, 165, 233, 0.36)'
  if (t < 0.4) return 'rgba(45, 212, 191, 0.58)'
  if (t < 0.6) return 'rgba(250, 204, 21, 0.72)'
  if (t < 0.8) return 'rgba(249, 115, 22, 0.82)'
  return 'rgba(239, 68, 68, 0.92)'
}

function computeSharedViewBox(
  binsA: HistoricalBinsResponse | null,
  binsB: HistoricalBinsResponse | null,
): string {
  let minX = 0
  let maxX = 104
  let minY = -46
  let maxY = 46

  const expand = (resp: HistoricalBinsResponse | null) => {
    if (!resp) return
    for (const b of resp.bins) {
      if (b.x0 < minX) minX = b.x0
      if (b.x1 > maxX) maxX = b.x1
      const svgTop = -b.y1
      const svgBot = -b.y0
      if (svgTop < minY) minY = svgTop
      if (svgBot > maxY) maxY = svgBot
    }
  }
  expand(binsA)
  expand(binsB)

  const pad = 2
  return `${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`
}

export function HistoricalCompareRinkPair({
  compareMapKey,
  labelA,
  labelB,
  sideA,
  sideB,
  binSize,
  mapMetric,
  onChangeBinSize,
  onChangeMapMetric,
  onRetryA,
  onRetryB,
}: HistoricalCompareRinkPairProps) {
  const [selectedState, setSelectedState] = useState<{
    mapKey: string
    slot: 'A' | 'B'
    bin: HistoricalBin
  } | null>(null)
  const [hoveredState, setHoveredState] = useState<{
    mapKey: string
    slot: 'A' | 'B'
    bin: HistoricalBin
  } | null>(null)

  const sharedScaleReady = Boolean(
    sideA.selected &&
      sideB.selected &&
      !sideA.loading &&
      !sideB.loading &&
      !sideA.error &&
      !sideB.error &&
      sideA.bins &&
      sideB.bins,
  )

  const sharedViewBox = useMemo(
    () =>
      sharedScaleReady
        ? computeSharedViewBox(sideA.bins, sideB.bins)
        : computeSharedViewBox(
            sideA.error ? null : sideA.bins,
            sideB.error ? null : sideB.bins,
          ),
    [sharedScaleReady, sideA.bins, sideB.bins, sideA.error, sideB.error],
  )

  const sharedMaxVolume = useMemo(() => {
    if (!sharedScaleReady) return 0
    let maxVal = 0
    for (const b of sideA.bins?.bins ?? []) {
      if (b.attempts > maxVal) maxVal = b.attempts
    }
    for (const b of sideB.bins?.bins ?? []) {
      if (b.attempts > maxVal) maxVal = b.attempts
    }
    return maxVal
  }, [sharedScaleReady, sideA.bins, sideB.bins])

  const sharedMaxAvgXg = useMemo(() => {
    if (!sharedScaleReady) return 0
    let maxVal = 0
    for (const b of [...(sideA.bins?.bins ?? []), ...(sideB.bins?.bins ?? [])]) {
      const avg = getBinAvgXg(b)
      if (avg !== null && avg > maxVal) maxVal = avg
    }
    return maxVal
  }, [sharedScaleReady, sideA.bins, sideB.bins])

  const activeSelection = useMemo(() => {
    if (!sharedScaleReady) return null
    const candidate =
      hoveredState?.mapKey === compareMapKey
        ? hoveredState
        : selectedState?.mapKey === compareMapKey
          ? selectedState
          : null
    if (!candidate) return null
    const sourceBins = candidate.slot === 'A' ? sideA.bins : sideB.bins
    const match = sourceBins?.bins.find(
      (b) => b.x0 === candidate.bin.x0 && b.y0 === candidate.bin.y0,
    )
    if (!match) return null
    return { slot: candidate.slot, bin: match }
  }, [sharedScaleReady, hoveredState, selectedState, compareMapKey, sideA.bins, sideB.bins])

  const renderRink = (
    slot: 'A' | 'B',
    label: string,
    side: CompareSideResult,
    onRetry: () => void,
  ) => {
    const hatchId = `histCmpBehindGoal-${slot}`
    const noXgPatternId = `histCmpNoXg-${slot}`
    const interactive = sharedScaleReady && Boolean(side.bins)

    return (
      <div
        className={`hist-cmp-rink-card hist-cmp-rink-card--${slot.toLowerCase()}`}
        data-testid={`compare-rink-${slot.toLowerCase()}`}
      >
        <div className="hist-cmp-rink-card__header">
          <span className={`slot-label slot-label--${slot.toLowerCase()}`}>
            <span
              className={`slot-swatch slot-swatch--${slot.toLowerCase()}`}
              aria-hidden="true"
            />
            Side {slot}: {label}
          </span>
          <span className="hist-mono hist-cmp-rink-card__meta">
            {!side.selected
              ? 'Not selected'
              : side.loading
                ? 'Loading…'
                : side.error
                  ? 'Error'
                  : side.bins
                    ? `${side.bins.total_attempts.toLocaleString()} att · ${side.bins.bins.length} bins`
                    : '—'}
          </span>
        </div>

        {side.error ? (
          <div className="prediction-error" role="alert">
            <p className="prediction-error__title">Unable to load Side {slot} map</p>
            <p className="prediction-error__msg">{side.error}</p>
            <button type="button" className="btn-primary" onClick={onRetry}>
              Retry Side {slot}
            </button>
          </div>
        ) : (
          <div className="rink-stage hist-rink-stage">
            {side.loading && (
              <div className="hist-map-loading" aria-live="polite">
                <div className="spinner" aria-hidden="true" />
                <span>Loading Side {slot}…</span>
              </div>
            )}
            <svg
              viewBox={sharedViewBox}
              className={`rink-svg hist-rink-svg ${side.loading ? 'hist-dimmed' : ''}`}
              role="img"
              aria-label={`Comparison map for Side ${slot} (${label}) in ${mapMetric === 'volume' ? 'attempt volume' : 'average MoneyPuck xG per attempt'} mode`}
              data-testid={`compare-svg-${slot.toLowerCase()}`}
              data-shared-scale={sharedScaleReady ? 'ready' : 'pending'}
              data-metric={mapMetric}
            >
              <defs>
                <pattern
                  id={noXgPatternId}
                  width="2"
                  height="2"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(-45)"
                >
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="2"
                    stroke="#94a3b8"
                    strokeWidth="0.6"
                    strokeOpacity="0.45"
                  />
                </pattern>
              </defs>

              <HalfRinkMarkings hatchId={hatchId} compact />

              {side.bins?.bins.map((b) => {
                const svgX = b.x0
                const svgY = -b.y1
                const size = b.x1 - b.x0
                const avgXg = getBinAvgXg(b)
                const isMissingXg = mapMetric === 'avg_xg' && avgXg === null
                const fill = !sharedScaleReady
                  ? 'rgba(148, 163, 184, 0.16)'
                  : mapMetric === 'volume'
                    ? volumeColor(b.attempts, sharedMaxVolume)
                    : isMissingXg
                      ? `url(#${noXgPatternId})`
                      : avgXgColor(avgXg ?? 0, sharedMaxAvgXg)
                const isSelected =
                  activeSelection &&
                  activeSelection.slot === slot &&
                  activeSelection.bin.x0 === b.x0 &&
                  activeSelection.bin.y0 === b.y0

                return (
                  <g
                    key={`${b.x0}:${b.y0}`}
                    className="hist-bin"
                    tabIndex={interactive ? 0 : -1}
                    role="button"
                    aria-disabled={!interactive}
                    aria-label={`Side ${slot} bin x ${b.x0} to ${b.x1}, y ${b.y0} to ${b.y1}: ${b.attempts} attempts, ${b.goals} goals, avg MoneyPuck xG ${avgXg !== null ? (avgXg * 100).toFixed(1) + '%' : 'no data'}`}
                    data-testid={`compare-bin-${slot.toLowerCase()}`}
                    data-missing-xg={isMissingXg ? 'true' : 'false'}
                    pointerEvents={interactive ? undefined : 'none'}
                    onMouseEnter={() => {
                      if (!interactive) return
                      setHoveredState({ mapKey: compareMapKey, slot, bin: b })
                    }}
                    onMouseLeave={() => setHoveredState(null)}
                    onFocus={() => {
                      if (!interactive) return
                      setHoveredState({ mapKey: compareMapKey, slot, bin: b })
                    }}
                    onBlur={() => setHoveredState(null)}
                    onClick={() => {
                      if (!interactive) return
                      setSelectedState({ mapKey: compareMapKey, slot, bin: b })
                    }}
                    onKeyDown={(e) => {
                      if (!interactive) return
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setSelectedState({ mapKey: compareMapKey, slot, bin: b })
                      }
                    }}
                  >
                    <rect
                      x={svgX}
                      y={svgY}
                      width={size}
                      height={size}
                      fill={fill}
                      stroke={
                        isSelected
                          ? '#f8fafc'
                          : b.outside_interactive_attempts > 0
                            ? 'rgba(251, 191, 36, 0.55)'
                            : 'rgba(15, 23, 42, 0.35)'
                      }
                      strokeWidth={isSelected ? 0.45 : 0.16}
                    />
                  </g>
                )
              })}

              {!side.selected && (
                <text
                  x={50}
                  y={0}
                  textAnchor="middle"
                  fontSize="3.4"
                  fill="#94a3b8"
                  fontWeight="600"
                >
                  Select Side {slot} above
                </text>
              )}
              {side.selected &&
                !side.loading &&
                side.bins &&
                side.bins.total_attempts === 0 && (
                  <text
                    x={50}
                    y={0}
                    textAnchor="middle"
                    fontSize="3.4"
                    fill="#94a3b8"
                    fontWeight="600"
                  >
                    No matching shots
                  </text>
                )}
            </svg>
          </div>
        )}
      </div>
    )
  }

  return (
    <section
      className="panel hist-cmp-maps-panel"
      aria-labelledby="hist-cmp-maps-heading"
    >
      <div className="panel__header hist-filters__header">
        <div>
          <h2 id="hist-cmp-maps-heading" className="section-title">
            Side-by-Side Shot Location Maps
          </h2>
          <span className="panel__subtitle">
            Identical normalized half-rink viewBox, un-clamped bins, and shared color scale on both sides
          </span>
        </div>

        <div className="hist-cmp-map-controls">
          <div
            className="mode-toggle"
            role="group"
            aria-label="Comparison map metric"
          >
            <button
              type="button"
              className={`mode-toggle__btn ${mapMetric === 'volume' ? 'mode-toggle__btn--active' : ''}`}
              aria-pressed={mapMetric === 'volume'}
              onClick={() => onChangeMapMetric('volume')}
            >
              Volume (Attempts)
            </button>
            <button
              type="button"
              className={`mode-toggle__btn ${mapMetric === 'avg_xg' ? 'mode-toggle__btn--active' : ''}`}
              aria-pressed={mapMetric === 'avg_xg'}
              onClick={() => onChangeMapMetric('avg_xg')}
            >
              Avg MoneyPuck xG / Attempt
            </button>
          </div>

          <div
            className="hist-bin-toggle"
            role="group"
            aria-label="Comparison bin size"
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
        </div>
      </div>

      {/* Shared legend with explicit comparability status */}
      <div
        className={`hist-cmp-legend ${sharedScaleReady ? '' : 'hist-cmp-legend--pending'}`}
        data-testid="compare-shared-legend"
      >
        {!sharedScaleReady ? (
          <span className="hist-legend-label">
            {sideA.error || sideB.error
              ? 'Shared scale unavailable — resolve side error to compare maps on a common scale.'
              : !sideA.selected || !sideB.selected
                ? 'Shared scale pending — select both Side A and Side B to establish a common scale.'
                : 'Shared scale pending — waiting for both sides to finish loading before applying common colors.'}
          </span>
        ) : mapMetric === 'volume' ? (
          sharedMaxVolume === 0 ? (
            <span className="hist-legend-label">No matching attempts</span>
          ) : (
            <>
              <span className="hist-legend-label">
                Shared Volume Scale (Attempts / {binSize} ft bin, log):
              </span>
              <div className="hist-ramp" aria-hidden="true">
                <span style={{ background: 'rgba(14, 165, 233, 0.42)' }} />
                <span style={{ background: 'rgba(56, 189, 248, 0.62)' }} />
                <span style={{ background: 'rgba(251, 191, 36, 0.74)' }} />
                <span style={{ background: 'rgba(249, 115, 22, 0.84)' }} />
                <span style={{ background: 'rgba(244, 63, 94, 0.90)' }} />
              </div>
              <span className="hist-mono">
                1 → {sharedMaxVolume.toLocaleString()}
              </span>
              <span className="hist-cmp-legend__note">
                Raw opportunity volume (not rate-adjusted)
              </span>
            </>
          )
        ) : (sideA.bins?.total_attempts ?? 0) + (sideB.bins?.total_attempts ?? 0) ===
          0 ? (
          <span className="hist-legend-label">No matching attempts</span>
        ) : sharedMaxAvgXg === 0 ? (
          <span className="hist-legend-label">
            No MoneyPuck xG data (0 non-null rows)
          </span>
        ) : (
          <>
            <span className="hist-legend-label">
              Shared Avg MoneyPuck xG / Attempt Scale ({binSize} ft bin):
            </span>
            <div className="hist-ramp" aria-hidden="true">
              <span style={{ background: 'rgba(14, 165, 233, 0.36)' }} />
              <span style={{ background: 'rgba(45, 212, 191, 0.58)' }} />
              <span style={{ background: 'rgba(250, 204, 21, 0.72)' }} />
              <span style={{ background: 'rgba(249, 115, 22, 0.82)' }} />
              <span style={{ background: 'rgba(239, 68, 68, 0.92)' }} />
            </div>
            <span className="hist-mono">
              0.0% → {(sharedMaxAvgXg * 100).toFixed(1)}%
            </span>
            <span className="legend-item">
              <span className="hist-cmp-noxg-swatch" aria-hidden="true" />
              No xG data (null)
            </span>
            <span className="hist-cmp-legend__note">
              Mean xGoal per attempt (not sum); small bins can vary widely
            </span>
          </>
        )}
      </div>

      <div className="hist-cmp-rinks-grid">
        {renderRink('A', labelA, sideA, onRetryA)}
        {renderRink('B', labelB, sideB, onRetryB)}
      </div>

      <div
        className="hist-inspector"
        aria-live="polite"
        data-testid="compare-bin-inspector"
      >
        {!sharedScaleReady ? (
          <span className="hist-inspector__hint">
            Bin inspection is disabled while either side is loading, empty-selection, or in error.
          </span>
        ) : activeSelection ? (
          <>
            <strong>
              Side {activeSelection.slot} · Bin x:[{activeSelection.bin.x0},{' '}
              {activeSelection.bin.x1}) · y:[{activeSelection.bin.y0},{' '}
              {activeSelection.bin.y1}) ft
            </strong>
            <span>
              {activeSelection.bin.attempts.toLocaleString()} att ·{' '}
              {activeSelection.bin.goals.toLocaleString()} G ·{' '}
              {activeSelection.bin.shots_on_goal.toLocaleString()} SOG ·{' '}
              {(() => {
                const xgCount = getBinXgCount(activeSelection.bin)
                const avgXg = getBinAvgXg(activeSelection.bin)
                return avgXg !== null
                  ? `Avg MoneyPuck xG ${(avgXg * 100).toFixed(2)}% (sum ${activeSelection.bin.moneypuck_xg_sum.toFixed(2)}, n=${xgCount})`
                  : 'No MoneyPuck xG data (0 non-null rows)'
              })()}
              {activeSelection.bin.outside_interactive_attempts > 0
                ? ` · ${activeSelection.bin.outside_interactive_attempts.toLocaleString()} outside interactive OZ`
                : ''}
            </span>
          </>
        ) : (
          <span className="hist-inspector__hint">
            Hover, focus, or tap any bin on Side A or Side B to inspect exact coordinates, volume, goals, and MoneyPuck xG details.
          </span>
        )}
      </div>
    </section>
  )
}
