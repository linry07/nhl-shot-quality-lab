import { SHOT_TYPE_LABELS } from '../types/shot.ts'
import type {
  ShotContext,
  ShotGeometry,
  ShotPoint,
  ShotSlot,
} from '../types/shot.ts'

interface PredictionCardProps {
  xg: number | null
  loading: boolean
  error: string | null
  point: ShotPoint
  geometry: ShotGeometry
  context: ShotContext
  onRetry: () => void
  slot?: ShotSlot
  isActive?: boolean
  onSelectSlot?: () => void
}

export function PredictionCard({
  xg,
  loading,
  error,
  point,
  geometry,
  context,
  onRetry,
  slot,
  isActive = false,
  onSelectSlot,
}: PredictionCardProps) {
  const isCompare = slot !== undefined
  const suffix = slot ? `-${slot.toLowerCase()}` : ''
  const headingId = isCompare
    ? `prediction-heading-${slot.toLowerCase()}`
    : 'prediction-heading'
  const hasValue = xg !== null && !loading && !error
  const percent = hasValue ? xg * 100 : 0
  const gaugeWidth = hasValue ? Math.min(100, Math.max(0, percent)) : 0

  return (
    <section
      className={`panel prediction-card${
        isCompare
          ? ` prediction-card--compare prediction-card--slot-${slot.toLowerCase()}${
              isActive ? ' prediction-card--active' : ''
            }`
          : ''
      }`}
      aria-labelledby={headingId}
      aria-busy={loading}
      data-testid={isCompare ? `prediction-card${suffix}` : undefined}
    >
      <div className="panel__header">
        {isCompare ? (
          <>
            <div className="compare-card-title">
              <span
                className={`slot-swatch slot-swatch--${slot.toLowerCase()}`}
                aria-hidden="true"
              />
              <h2 id={headingId} className="section-title">
                Shot {slot}
              </h2>
            </div>
            {isActive ? (
              <span className={`editing-pill editing-pill--${slot.toLowerCase()}`}>
                Editing
              </span>
            ) : onSelectSlot ? (
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={onSelectSlot}
                aria-pressed={false}
              >
                Edit {slot}
              </button>
            ) : null}
          </>
        ) : (
          <>
            <h2 id={headingId} className="section-title">
              Expected Goal (xG)
            </h2>
            <span className="panel__subtitle">Live API prediction</span>
          </>
        )}
      </div>

      <div
        className={`prediction-main${isCompare ? ' prediction-main--compact' : ''}`}
        aria-live="polite"
      >
        {loading ? (
          <div
            className="prediction-state"
            data-testid={`prediction-loading${suffix}`}
          >
            <div className="spinner" aria-hidden="true" />
            <div>
              <div className="prediction-value prediction-value--muted">
                Updating…
              </div>
              <p className="prediction-caption">
                Querying <code>POST /predict</code> for{' '}
                {isCompare ? `Shot ${slot}` : 'the selected shot'}
              </p>
            </div>
          </div>
        ) : error ? (
          <div
            className="prediction-error"
            role="alert"
            data-testid={`prediction-error${suffix}`}
          >
            <p className="prediction-error__title">Prediction unavailable</p>
            <p className="prediction-error__msg">{error}</p>
            <button
              type="button"
              className="btn-primary"
              data-testid={isCompare ? `retry${suffix}` : undefined}
              onClick={onRetry}
            >
              {isCompare ? `Retry Shot ${slot}` : 'Retry'}
            </button>
          </div>
        ) : hasValue ? (
          <>
            <div className="prediction-value-row">
              <span
                className={`prediction-value${isCompare ? ' prediction-value--compact' : ''}`}
                data-testid={`prediction-percent${suffix}`}
              >
                {percent.toFixed(1)}%
              </span>
              <span
                className={`prediction-raw${
                  isCompare ? ` prediction-raw--${slot.toLowerCase()}` : ''
                }`}
                data-testid={`prediction-raw${suffix}`}
              >
                {xg.toFixed(4)} xG
              </span>
            </div>
            {!isCompare && (
              <>
                <div
                  className="xg-meter"
                  role="progressbar"
                  aria-label="Expected goal probability"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Number(percent.toFixed(1))}
                >
                  <div
                    className="xg-meter__fill"
                    style={{ width: `${gaugeWidth}%` }}
                  />
                </div>
                <div className="xg-meter__scale" aria-hidden="true">
                  <span>0%</span>
                  <span>25%</span>
                  <span>50%</span>
                  <span>75%</span>
                  <span>100%</span>
                </div>
                <p className="prediction-caption">
                  Estimated <strong>P(goal | unblocked attempt)</strong> with a
                  goalie in net. Empty-net and blocked attempts are excluded.
                </p>
              </>
            )}
          </>
        ) : null}
      </div>

      {isCompare ? (
        <dl className="metrics-grid metrics-grid--compare">
          <div className="metric-box">
            <dt>Distance</dt>
            <dd data-testid={`metric-distance${suffix}`}>
              {geometry.distance.toFixed(2)} ft
            </dd>
          </div>
          <div className="metric-box">
            <dt>Angle</dt>
            <dd data-testid={`metric-angle${suffix}`}>
              {geometry.angle.toFixed(1)}°
            </dd>
          </div>
          <div className="metric-box">
            <dt>Type</dt>
            <dd data-testid={`metric-type${suffix}`}>
              {SHOT_TYPE_LABELS[context.shotType]}
            </dd>
          </div>
          <div className="metric-box">
            <dt>Location</dt>
            <dd data-testid={`metric-location${suffix}`}>
              ({point.x.toFixed(1)}, {point.y.toFixed(1)})
            </dd>
          </div>
          <div className="metric-box">
            <dt>Rebound</dt>
            <dd
              data-testid={`metric-rebound${suffix}`}
              className={context.rebound ? 'metric-flag--on' : 'metric-flag--off'}
            >
              {context.rebound ? 'Yes' : 'No'}
            </dd>
          </div>
          <div className="metric-box">
            <dt>Rush</dt>
            <dd
              data-testid={`metric-rush${suffix}`}
              className={context.rush ? 'metric-flag--on' : 'metric-flag--off'}
            >
              {context.rush ? 'Yes' : 'No'}
            </dd>
          </div>
        </dl>
      ) : (
        <>
          <dl className="metrics-grid">
            <div className="metric-box">
              <dt>Distance</dt>
              <dd data-testid="metric-distance">
                {geometry.distance.toFixed(2)} ft
              </dd>
            </div>
            <div className="metric-box">
              <dt>Shot Angle</dt>
              <dd data-testid="metric-angle">{geometry.angle.toFixed(1)}°</dd>
            </div>
            <div className="metric-box">
              <dt>Location</dt>
              <dd>
                ({point.x.toFixed(1)}, {point.y.toFixed(1)})
              </dd>
            </div>
          </dl>

          <div className="chip-row" aria-label="Active shot attributes">
            <span className="chip chip--type">
              {SHOT_TYPE_LABELS[context.shotType]}
            </span>
            {context.rebound && <span className="chip chip--accent">Rebound</span>}
            {context.rush && <span className="chip chip--accent">Rush</span>}
            {!context.rebound && !context.rush && (
              <span className="chip chip--neutral">Standard play</span>
            )}
          </div>
        </>
      )}
    </section>
  )
}
