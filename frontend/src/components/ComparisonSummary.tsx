import type { ShotPredictionResult } from '../hooks/useShotPrediction.ts'

interface ComparisonSummaryProps {
  predA: ShotPredictionResult
  predB: ShotPredictionResult
}

const TIE_EPSILON = 1e-6

function formatDeltaSummary(xgA: number, xgB: number): {
  headline: string
  detail: string
  winner: 'A' | 'B' | 'tie'
} {
  const diff = xgA - xgB
  const absDiff = Math.abs(diff)
  const deltaPp = absDiff * 100

  if (absDiff < TIE_EPSILON) {
    return {
      headline: 'Tie · 0.0 pp',
      detail: 'Both shots have the same predicted goal probability.',
      winner: 'tie',
    }
  }

  const formattedPp = deltaPp < 0.05 ? '< 0.1 pp' : `${deltaPp.toFixed(1)} pp`
  const winner = diff > 0 ? 'A' : 'B'
  return {
    headline: `Shot ${winner} higher by ${formattedPp}`,
    detail: `Absolute difference: ${absDiff.toFixed(4)} xG`,
    winner,
  }
}

export function ComparisonSummary({ predA, predB }: ComparisonSummaryProps) {
  const canCompare =
    predA.isCurrentSuccess &&
    predB.isCurrentSuccess &&
    predA.xg !== null &&
    predB.xg !== null

  const summary =
    canCompare && predA.xg !== null && predB.xg !== null
      ? formatDeltaSummary(predA.xg, predB.xg)
      : null

  const pctA =
    predA.isCurrentSuccess && predA.xg !== null
      ? Math.min(100, Math.max(0, predA.xg * 100))
      : null
  const pctB =
    predB.isCurrentSuccess && predB.xg !== null
      ? Math.min(100, Math.max(0, predB.xg * 100))
      : null

  return (
    <section
      className="panel compare-summary"
      aria-labelledby="compare-summary-heading"
    >
      <div className="panel__header compare-summary__header">
        <div>
          <h2 id="compare-summary-heading" className="section-title">
            Head-to-Head Comparison
          </h2>
          <span className="compare-summary__sub">
            Shared 0%–100% probability scale · live POST /predict
          </span>
        </div>
        <div
          className={`compare-delta ${
            summary
              ? summary.winner === 'A'
                ? 'compare-delta--a'
                : summary.winner === 'B'
                  ? 'compare-delta--b'
                  : 'compare-delta--tie'
              : 'compare-delta--pending'
          }`}
          aria-live="polite"
          data-testid="compare-delta"
        >
          {summary ? (
            <>
              <span className="compare-delta__headline">{summary.headline}</span>
              <span className="compare-delta__detail">{summary.detail}</span>
            </>
          ) : (
            <span className="compare-delta__pending">
              Comparison available once both live predictions succeed.
            </span>
          )}
        </div>
      </div>

      <div className="compare-bars" aria-label="Paired expected goal probabilities">
        <div className="compare-bar-row">
          <div className="compare-bar-row__meta">
            <span className="slot-label slot-label--a">
              <span className="slot-swatch slot-swatch--a" aria-hidden="true" />
              Shot A
            </span>
            <span
              className="compare-bar-row__val"
              data-testid="compare-bar-value-a"
            >
              {pctA !== null
                ? `${pctA.toFixed(1)}%`
                : predA.isCurrentError
                  ? 'Unavailable'
                  : 'Updating…'}
            </span>
          </div>
          <div
            className="xg-meter compare-bar-track"
            role="progressbar"
            aria-label="Shot A expected goal probability"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pctA !== null ? Number(pctA.toFixed(1)) : undefined}
          >
            {pctA !== null && (
              <div
                className="compare-bar__fill compare-bar__fill--a"
                style={{ width: `${pctA}%` }}
                data-testid="compare-bar-fill-a"
              />
            )}
          </div>
        </div>

        <div className="compare-bar-row">
          <div className="compare-bar-row__meta">
            <span className="slot-label slot-label--b">
              <span className="slot-swatch slot-swatch--b" aria-hidden="true" />
              Shot B
            </span>
            <span
              className="compare-bar-row__val"
              data-testid="compare-bar-value-b"
            >
              {pctB !== null
                ? `${pctB.toFixed(1)}%`
                : predB.isCurrentError
                  ? 'Unavailable'
                  : 'Updating…'}
            </span>
          </div>
          <div
            className="xg-meter compare-bar-track"
            role="progressbar"
            aria-label="Shot B expected goal probability"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pctB !== null ? Number(pctB.toFixed(1)) : undefined}
          >
            {pctB !== null && (
              <div
                className="compare-bar__fill compare-bar__fill--b"
                style={{ width: `${pctB}%` }}
                data-testid="compare-bar-fill-b"
              />
            )}
          </div>
        </div>

        <div className="xg-meter__scale compare-bars__scale" aria-hidden="true">
          <span>0%</span>
          <span>25%</span>
          <span>50%</span>
          <span>75%</span>
          <span>100%</span>
        </div>
      </div>
    </section>
  )
}
