import { useMemo, useState } from 'react'
import type {
  EvalCalibrationBin,
  EvaluationBenchmarkResponse,
} from '../../types/evaluation.ts'

interface EvalCalibrationChartProps {
  data: EvaluationBenchmarkResponse
}

type ZoomMode = 'low' | 'full'

const CHART_W = 540
const CHART_H = 348
const PAD = { left: 60, right: 20, top: 20, bottom: 52 }
const PLOT_W = CHART_W - PAD.left - PAD.right
const PLOT_H = CHART_H - PAD.top - PAD.bottom

function isPopulated(
  b: EvalCalibrationBin,
): b is EvalCalibrationBin & {
  mean_predicted: number
  observed_goal_rate: number
} {
  return b.count > 0 && b.mean_predicted !== null && b.observed_goal_rate !== null
}

function isInBounds(
  b: EvalCalibrationBin & { mean_predicted: number; observed_goal_rate: number },
  maxBound: number,
): boolean {
  return b.mean_predicted <= maxBound && b.observed_goal_rate <= maxBound
}

export function EvalCalibrationChart({ data }: EvalCalibrationChartProps) {
  const [zoom, setZoom] = useState<ZoomMode>('low')
  const [hoveredPoint, setHoveredPoint] = useState<{
    series: string
    bin: EvalCalibrationBin
  } | null>(null)
  const [pinnedPoint, setPinnedPoint] = useState<{
    series: string
    bin: EvalCalibrationBin
  } | null>(null)

  const maxBound = zoom === 'low' ? 0.5 : 1.0
  const ticks =
    zoom === 'low'
      ? [0, 0.1, 0.2, 0.3, 0.4, 0.5]
      : [0, 0.2, 0.4, 0.6, 0.8, 1.0]

  const sx = (v: number) => PAD.left + (v / maxBound) * PLOT_W
  const sy = (v: number) => PAD.top + (1 - v / maxBound) * PLOT_H

  const labBins = data.calibration.lab
  const mpBins = data.calibration.moneypuck
  const constPt = data.calibration.constant_2023.find(isPopulated) ?? null

  const labPop = useMemo(() => labBins.filter(isPopulated), [labBins])
  const mpPop = useMemo(() => mpBins.filter(isPopulated), [mpBins])

  const labVisible = useMemo(
    () => labPop.filter((b) => isInBounds(b, maxBound)),
    [labPop, maxBound],
  )
  const mpVisible = useMemo(
    () => mpPop.filter((b) => isInBounds(b, maxBound)),
    [mpPop, maxBound],
  )
  const constVisible =
    constPt && isInBounds(constPt, maxBound) ? constPt : null

  const omittedLab = labPop.length - labVisible.length
  const omittedMp = mpPop.length - mpVisible.length
  const omittedConst = constPt && !constVisible ? 1 : 0
  const totalOmitted = omittedLab + omittedMp + omittedConst

  const buildPolyline = (
    bins: Array<
      EvalCalibrationBin & { mean_predicted: number; observed_goal_rate: number }
    >,
  ) =>
    bins
      .map((b) => `${sx(b.mean_predicted).toFixed(1)},${sy(b.observed_goal_rate).toFixed(1)}`)
      .join(' ')

  const activeCandidate = hoveredPoint ?? pinnedPoint
  const activePoint =
    activeCandidate &&
    isPopulated(activeCandidate.bin) &&
    isInBounds(activeCandidate.bin, maxBound)
      ? activeCandidate
      : null

  const handleZoomChange = (next: ZoomMode) => {
    setZoom(next)
    const nextMax = next === 'low' ? 0.5 : 1.0
    if (
      pinnedPoint &&
      (!isPopulated(pinnedPoint.bin) || !isInBounds(pinnedPoint.bin, nextMax))
    ) {
      setPinnedPoint(null)
    }
    setHoveredPoint(null)
  }

  return (
    <section className="panel eval-cal-panel" aria-labelledby="eval-cal-heading">
      <div className="panel__header">
        <div>
          <h3 id="eval-cal-heading" className="section-title">
            Calibration Curve (
            {zoom === 'low' ? '0–50% Zoom' : 'Full 0–100% Scale'})
          </h3>
          <span
            className="panel__subtitle"
            title={data.calibration.bin_edge_convention}
          >
            Bins [lower, upper), last includes 100% · Empty bins omitted (not 0) · High-xG bins are sparse
          </span>
        </div>

        <div className="eval-cal-header-actions">
          <div
            className="mode-toggle"
            role="group"
            aria-label="Calibration plot zoom"
          >
            <button
              type="button"
              className={`mode-toggle__btn ${zoom === 'low' ? 'mode-toggle__btn--active' : ''}`}
              aria-pressed={zoom === 'low'}
              onClick={() => handleZoomChange('low')}
            >
              0–50% Zoom
            </button>
            <button
              type="button"
              className={`mode-toggle__btn ${zoom === 'full' ? 'mode-toggle__btn--active' : ''}`}
              aria-pressed={zoom === 'full'}
              onClick={() => handleZoomChange('full')}
            >
              Full 0–100%
            </button>
          </div>
        </div>
      </div>

      <div className="rink-legend eval-cal-legend">
        <span className="legend-item">
          <span className="eval-swatch eval-swatch--lab" aria-hidden="true" />
          Lab Baseline
        </span>
        <span className="legend-item">
          <span className="eval-swatch eval-swatch--mp" aria-hidden="true" />
          MoneyPuck xG
        </span>
        <span className="legend-item">
          <span className="eval-swatch eval-swatch--const" aria-hidden="true" />
          Constant 2023
        </span>
        <span className="legend-item">
          <span className="eval-swatch eval-swatch--ref" aria-hidden="true" />
          Perfect calibration (y = x)
        </span>
      </div>

      {totalOmitted > 0 && (
        <p className="eval-zoom-note" data-testid="eval-zoom-omitted-note">
          {totalOmitted} populated calibration{' '}
          {totalOmitted === 1 ? 'point exceeds' : 'points exceed'} the 0–
          {(maxBound * 100).toFixed(0)}% axis range (
          {[
            omittedLab > 0 ? `Lab: ${omittedLab}` : null,
            omittedMp > 0 ? `MoneyPuck: ${omittedMp}` : null,
            omittedConst > 0 ? `Constant: ${omittedConst}` : null,
          ]
            .filter(Boolean)
            .join(', ')}
          ). Switch to <strong>Full 0–100%</strong> to plot all points; all{' '}
          {labBins.length} bins remain listed in the table below.
        </p>
      )}

      <div className="eval-cal-stage">
        <svg
          viewBox={`0 0 ${CHART_W} ${CHART_H}`}
          className="eval-cal-svg"
          role="img"
          aria-label={`Calibration plot on symmetric 0 to ${(maxBound * 100).toFixed(0)}% scale comparing Lab baseline, MoneyPuck xG, and constant 2023 prior against perfect calibration diagonal`}
          data-testid="eval-calibration-svg"
          data-zoom={zoom}
        >
          {/* Gridlines & axis ticks */}
          {ticks.map((t) => (
            <g key={t} aria-hidden="true">
              <line
                x1={sx(t)}
                y1={sy(0)}
                x2={sx(t)}
                y2={sy(maxBound)}
                stroke="rgba(148,163,184,0.14)"
                strokeWidth="1"
              />
              <line
                x1={sx(0)}
                y1={sy(t)}
                x2={sx(maxBound)}
                y2={sy(t)}
                stroke="rgba(148,163,184,0.14)"
                strokeWidth="1"
              />
              <text
                x={sx(t)}
                y={sy(0) + 21}
                textAnchor="middle"
                fontSize="13.5"
                fill="#cbd5e1"
              >
                {(t * 100).toFixed(0)}%
              </text>
              <text
                x={sx(0) - 10}
                y={sy(t) + 4.5}
                textAnchor="end"
                fontSize="13.5"
                fill="#cbd5e1"
              >
                {(t * 100).toFixed(0)}%
              </text>
            </g>
          ))}

          {/* Axes titles */}
          <text
            x={PAD.left + PLOT_W / 2}
            y={CHART_H - 8}
            textAnchor="middle"
            fontSize="14"
            fill="#e2e8f0"
            fontWeight="600"
          >
            Mean Predicted Goal Probability
          </text>
          <text
            x={16}
            y={PAD.top + PLOT_H / 2}
            textAnchor="middle"
            fontSize="14"
            fill="#e2e8f0"
            fontWeight="600"
            transform={`rotate(-90 16 ${PAD.top + PLOT_H / 2})`}
          >
            Observed Goal Rate
          </text>

          {/* Perfect calibration diagonal (y = x) */}
          <line
            x1={sx(0)}
            y1={sy(0)}
            x2={sx(maxBound)}
            y2={sy(maxBound)}
            stroke="#64748b"
            strokeWidth="1.5"
            strokeDasharray="6 5"
          />

          {/* Polylines */}
          <polyline
            points={buildPolyline(mpVisible)}
            fill="none"
            stroke="#fbbf24"
            strokeWidth="2.4"
          />
          <polyline
            points={buildPolyline(labVisible)}
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2.4"
          />

          {/* Points */}
          {mpVisible.map((b) => (
            <circle
              key={`mp-${b.bin_index}`}
              cx={sx(b.mean_predicted)}
              cy={sy(b.observed_goal_rate)}
              r={Math.min(7.5, Math.max(3.5, Math.sqrt(b.count) * 0.045))}
              fill="#fbbf24"
              stroke="#0f172a"
              strokeWidth="1.2"
              tabIndex={0}
              role="button"
              aria-label={`MoneyPuck bin ${(b.x0 * 100).toFixed(0)}–${(b.x1 * 100).toFixed(0)}%: n=${b.count}, mean predicted ${(b.mean_predicted * 100).toFixed(1)}%, observed ${(b.observed_goal_rate * 100).toFixed(1)}%`}
              onMouseEnter={() => setHoveredPoint({ series: 'MoneyPuck xG', bin: b })}
              onMouseLeave={() => setHoveredPoint(null)}
              onFocus={() => setHoveredPoint({ series: 'MoneyPuck xG', bin: b })}
              onBlur={() => setHoveredPoint(null)}
              onClick={() => setPinnedPoint({ series: 'MoneyPuck xG', bin: b })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setPinnedPoint({ series: 'MoneyPuck xG', bin: b })
                }
              }}
            />
          ))}

          {labVisible.map((b) => (
            <circle
              key={`lab-${b.bin_index}`}
              cx={sx(b.mean_predicted)}
              cy={sy(b.observed_goal_rate)}
              r={Math.min(7.5, Math.max(3.5, Math.sqrt(b.count) * 0.045))}
              fill="#38bdf8"
              stroke="#0f172a"
              strokeWidth="1.2"
              tabIndex={0}
              role="button"
              aria-label={`Lab Baseline bin ${(b.x0 * 100).toFixed(0)}–${(b.x1 * 100).toFixed(0)}%: n=${b.count}, mean predicted ${(b.mean_predicted * 100).toFixed(1)}%, observed ${(b.observed_goal_rate * 100).toFixed(1)}%`}
              onMouseEnter={() => setHoveredPoint({ series: 'Lab Baseline', bin: b })}
              onMouseLeave={() => setHoveredPoint(null)}
              onFocus={() => setHoveredPoint({ series: 'Lab Baseline', bin: b })}
              onBlur={() => setHoveredPoint(null)}
              onClick={() => setPinnedPoint({ series: 'Lab Baseline', bin: b })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setPinnedPoint({ series: 'Lab Baseline', bin: b })
                }
              }}
            />
          ))}

          {constVisible && (
            <rect
              x={sx(constVisible.mean_predicted) - 5}
              y={sy(constVisible.observed_goal_rate) - 5}
              width={10}
              height={10}
              transform={`rotate(45 ${sx(constVisible.mean_predicted)} ${sy(constVisible.observed_goal_rate)})`}
              fill="#34d399"
              stroke="#052e16"
              strokeWidth="1.2"
              tabIndex={0}
              role="button"
              aria-label={`Constant 2023 Prior: n=${constVisible.count}, predicted ${(constVisible.mean_predicted * 100).toFixed(2)}%, observed ${(constVisible.observed_goal_rate * 100).toFixed(2)}%`}
              onMouseEnter={() =>
                setHoveredPoint({ series: 'Constant 2023 Prior', bin: constVisible })
              }
              onMouseLeave={() => setHoveredPoint(null)}
              onFocus={() =>
                setHoveredPoint({ series: 'Constant 2023 Prior', bin: constVisible })
              }
              onBlur={() => setHoveredPoint(null)}
              onClick={() =>
                setPinnedPoint({ series: 'Constant 2023 Prior', bin: constVisible })
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setPinnedPoint({ series: 'Constant 2023 Prior', bin: constVisible })
                }
              }}
            />
          )}
        </svg>
      </div>

      <div className="hist-inspector" aria-live="polite" data-testid="eval-cal-inspector">
        {activePoint ? (
          <>
            <strong>
              {activePoint.series} · Bin [{(activePoint.bin.x0 * 100).toFixed(0)}%,{' '}
              {(activePoint.bin.x1 * 100).toFixed(0)}%{activePoint.bin.x1 === 1 ? ']' : ')'}
            </strong>
            <span>
              n = {activePoint.bin.count.toLocaleString()} shots ·{' '}
              {activePoint.bin.actual_goals.toLocaleString()} goals · Mean pred{' '}
              {activePoint.bin.mean_predicted !== null
                ? `${(activePoint.bin.mean_predicted * 100).toFixed(2)}%`
                : '—'}{' '}
              · Observed{' '}
              {activePoint.bin.observed_goal_rate !== null
                ? `${(activePoint.bin.observed_goal_rate * 100).toFixed(2)}%`
                : '—'}
            </span>
          </>
        ) : (
          <span className="hist-inspector__hint">
            Hover, focus, tap, or press Enter on any calibration point to inspect exact bin range, sample count, mean predicted probability, and observed goal rate.
          </span>
        )}
      </div>

      <p className="eval-scroll-hint" aria-hidden="true">
        Swipe horizontally to view all columns →
      </p>
      <div
        className="hist-table-scroll eval-cal-table-wrap"
        role="region"
        aria-label="Calibration bins table (scrollable)"
        tabIndex={0}
      >
        <table className="hist-table" data-testid="eval-calibration-table">
          <thead>
            <tr>
              <th scope="col">Probability Bin</th>
              <th scope="col">Lab n</th>
              <th scope="col">Lab Pred / Obs</th>
              <th scope="col">MoneyPuck n</th>
              <th scope="col">MoneyPuck Pred / Obs</th>
            </tr>
          </thead>
          <tbody>
            {labBins.map((lb, idx) => {
              const mb = mpBins[idx]
              const rangeLabel = `[${(lb.x0 * 100).toFixed(0)}%, ${(lb.x1 * 100).toFixed(0)}%${lb.x1 === 1 ? ']' : ')'}`
              return (
                <tr key={lb.bin_index}>
                  <td className="hist-mono">{rangeLabel}</td>
                  <td className="hist-mono">{lb.count.toLocaleString()}</td>
                  <td className="hist-mono">
                    {lb.count > 0
                      ? `${(lb.mean_predicted! * 100).toFixed(1)}% / ${(lb.observed_goal_rate! * 100).toFixed(1)}%`
                      : '—'}
                  </td>
                  <td className="hist-mono">{mb.count.toLocaleString()}</td>
                  <td className="hist-mono">
                    {mb.count > 0
                      ? `${(mb.mean_predicted! * 100).toFixed(1)}% / ${(mb.observed_goal_rate! * 100).toFixed(1)}%`
                      : '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
