import type { HistoricalSummaryResponse } from '../../types/historical.ts'

interface HistoricalSummaryProps {
  summary: HistoricalSummaryResponse | null
  loading: boolean
  error: string | null
  onRetry: () => void
}

function fmtPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return `${(value * 100).toFixed(1)}%`
}

function fmtSigned(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) return '—'
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toFixed(digits)}`
}

export function HistoricalSummary({
  summary,
  loading,
  error,
  onRetry,
}: HistoricalSummaryProps) {
  return (
    <section
      className="panel hist-summary"
      aria-labelledby="hist-summary-heading"
      aria-busy={loading}
    >
      <div className="panel__header hist-summary__header">
        <div>
          <h2 id="hist-summary-heading" className="section-title">
            Full Selection Summary
          </h2>
          <span className="panel__subtitle">
            All matching shots — independent of table page
          </span>
        </div>
        <span
          className="hist-xg-badge"
          title="Precomputed MoneyPuck xG (xGoal column), distinct from this app's baseline /predict model"
        >
          Source: MoneyPuck xG
        </span>
      </div>

      {error ? (
        <div className="prediction-error" role="alert">
          <p className="prediction-error__title">Unable to load summary</p>
          <p className="prediction-error__msg">{error}</p>
          <button type="button" className="btn-primary" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : loading && !summary ? (
        <div className="prediction-state">
          <div className="spinner" aria-hidden="true" />
          <p className="prediction-caption">Computing full-selection stats…</p>
        </div>
      ) : !summary ? null : summary.attempts === 0 ? (
        <p className="hist-empty-note" data-testid="summary-empty">
          No historical shots match the current filters.
        </p>
      ) : (
        <>
          <div className={`hist-kpi-grid ${loading ? 'hist-dimmed' : ''}`}>
            <div className="hist-kpi" data-testid="summary-attempts">
              <span className="hist-kpi__label">Unblocked Attempts</span>
              <span className="hist-kpi__value">
                {summary.attempts.toLocaleString()}
              </span>
              <span className="hist-kpi__sub">
                {summary.shots_on_goal.toLocaleString()} SOG ·{' '}
                {summary.misses.toLocaleString()} miss
              </span>
            </div>

            <div className="hist-kpi" data-testid="summary-goals">
              <span className="hist-kpi__label">Goals</span>
              <span className="hist-kpi__value">
                {summary.goals.toLocaleString()}
              </span>
              <span className="hist-kpi__sub">
                {summary.empty_net_goals.toLocaleString()} EN goals (
                {summary.empty_net_attempts.toLocaleString()} EN att)
              </span>
            </div>

            <div className="hist-kpi" data-testid="summary-sh-sog">
              <span className="hist-kpi__label">Shooting % (Goals / SOG)</span>
              <span className="hist-kpi__value">
                {fmtPct(summary.shooting_pct_on_sog)}
              </span>
              <span className="hist-kpi__sub">
                {summary.goals.toLocaleString()} /{' '}
                {summary.shots_on_goal.toLocaleString()} shots on goal
              </span>
            </div>

            <div className="hist-kpi" data-testid="summary-sh-att">
              <span className="hist-kpi__label">Goal Rate (Goals / Attempts)</span>
              <span className="hist-kpi__value">
                {fmtPct(summary.shooting_pct_on_attempts)}
              </span>
              <span className="hist-kpi__sub">
                {summary.goals.toLocaleString()} /{' '}
                {summary.attempts.toLocaleString()} unblocked attempts
              </span>
            </div>

            <div className="hist-kpi" data-testid="summary-xg">
              <span className="hist-kpi__label">MoneyPuck xG</span>
              <span className="hist-kpi__value">
                {summary.moneypuck_xg_sum !== null
                  ? summary.moneypuck_xg_sum.toFixed(1)
                  : '—'}
              </span>
              <span className="hist-kpi__sub">
                Avg{' '}
                {summary.moneypuck_xg_mean !== null
                  ? `${(summary.moneypuck_xg_mean * 100).toFixed(2)}%`
                  : '—'}{' '}
                per attempt
              </span>
            </div>

            <div className="hist-kpi" data-testid="summary-gax">
              <span className="hist-kpi__label">Goals − MoneyPuck xG</span>
              <span
                className={`hist-kpi__value ${
                  summary.goals_minus_xg === null
                    ? ''
                    : summary.goals_minus_xg >= 0
                      ? 'hist-pos'
                      : 'hist-neg'
                }`}
              >
                {fmtSigned(summary.goals_minus_xg, 2)}
              </span>
              <span className="hist-kpi__sub">
                {summary.regular_attempts.toLocaleString()} reg ·{' '}
                {summary.playoff_attempts.toLocaleString()} PO
              </span>
            </div>
          </div>

          <div className="hist-analytics-row">
            <div className="hist-subpanel">
              <h3 className="hist-subpanel__title">Zone Breakdown</h3>
              <ul className="hist-zone-list">
                <li>
                  <span>Interactive OZ (x: 25–89, rounded)</span>
                  <span className="hist-mono">
                    {summary.zone_counts.interactive_oz.toLocaleString()}
                  </span>
                </li>
                <li>
                  <span>Outside OZ (x &lt; 25)</span>
                  <span className="hist-mono">
                    {summary.zone_counts.outside_oz.toLocaleString()}
                  </span>
                </li>
                <li>
                  <span>Behind Goal Line (x &gt; 89)</span>
                  <span className="hist-mono">
                    {summary.zone_counts.behind_goal.toLocaleString()}
                  </span>
                </li>
                <li>
                  <span>Corners / |y| &gt; 42.5</span>
                  <span className="hist-mono">
                    {(
                      summary.zone_counts.rounded_corner +
                      summary.zone_counts.outside_boards +
                      summary.zone_counts.too_close
                    ).toLocaleString()}
                  </span>
                </li>
              </ul>
            </div>

            <div className="hist-subpanel">
              <h3 className="hist-subpanel__title">Shot Type Breakdown</h3>
              <div className="hist-type-bars">
                {summary.by_shot_type.map((row) => {
                  const pct =
                    summary.attempts > 0
                      ? (row.attempts / summary.attempts) * 100
                      : 0
                  return (
                    <div key={row.shot_type} className="hist-type-row">
                      <span className="hist-type-row__name">{row.shot_type}</span>
                      <div className="hist-type-row__track" aria-hidden="true">
                        <div
                          className="hist-type-row__fill"
                          style={{ width: `${Math.max(1.5, pct)}%` }}
                        />
                      </div>
                      <span className="hist-mono hist-type-row__val">
                        {row.attempts.toLocaleString()} ({row.goals} G)
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          <p className="hist-footnote">
            Conventional NHL shooting percentage uses{' '}
            <strong>Shots on Goal (GOAL + SHOT)</strong>. Goal rate uses all{' '}
            <strong>unblocked attempts (GOAL + SHOT + MISS)</strong>. Blocked
            shots are not present in MoneyPuck shot CSVs.
          </p>
        </>
      )}
    </section>
  )
}
