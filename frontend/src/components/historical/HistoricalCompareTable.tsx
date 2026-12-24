import { LOW_SAMPLE_THRESHOLD } from '../../types/historical.ts'
import type { HistoricalSummaryResponse } from '../../types/historical.ts'
import type { CompareSideResult } from '../../hooks/useHistoricalComparison.ts'

interface HistoricalCompareTableProps {
  labelA: string
  labelB: string
  sideA: CompareSideResult
  sideB: CompareSideResult
  onRetryA: () => void
  onRetryB: () => void
}

function fmtInt(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  return v.toLocaleString()
}

function fmtPct(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  return `${(v * 100).toFixed(2)}%`
}

function fmtDec(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  return v.toFixed(digits)
}

function fmtDiff(
  a: number | null | undefined,
  b: number | null | undefined,
  kind: 'int' | 'xg' | 'pp' | 'signed_xg',
): { text: string; dir: 'a' | 'b' | 'tie' | 'na' } {
  if (
    a === null ||
    a === undefined ||
    b === null ||
    b === undefined ||
    !Number.isFinite(a) ||
    !Number.isFinite(b)
  ) {
    return { text: '—', dir: 'na' }
  }
  const diff = a - b
  if (Math.abs(diff) < (kind === 'int' ? 0.5 : 1e-6)) {
    return { text: kind === 'pp' ? '0.00 pp (Equal)' : '0 (Equal)', dir: 'tie' }
  }
  const sign = diff > 0 ? '+' : ''
  const dir = diff > 0 ? 'a' : 'b'
  const sideText = diff > 0 ? 'A higher' : 'B higher'
  if (kind === 'int') {
    return { text: `${sign}${Math.round(diff).toLocaleString()} (${sideText})`, dir }
  }
  if (kind === 'pp') {
    return { text: `${sign}${(diff * 100).toFixed(2)} pp (${sideText})`, dir }
  }
  return { text: `${sign}${diff.toFixed(2)} (${sideText})`, dir }
}

interface MetricRowDef {
  id: string
  label: string
  detail: string
  aText: string
  bText: string
  diff: { text: string; dir: 'a' | 'b' | 'tie' | 'na' }
}

function buildMetricRows(
  a: HistoricalSummaryResponse | null,
  b: HistoricalSummaryResponse | null,
): MetricRowDef[] {
  const xgPerAttA = a ? a.moneypuck_xg_mean : null
  const xgPerAttB = b ? b.moneypuck_xg_mean : null

  return [
    {
      id: 'attempts',
      label: 'Unblocked Attempts',
      detail: 'GOAL + SHOT + MISS (no blocked shots)',
      aText: a ? fmtInt(a.attempts) : '—',
      bText: b ? fmtInt(b.attempts) : '—',
      diff: fmtDiff(a?.attempts, b?.attempts, 'int'),
    },
    {
      id: 'goals',
      label: 'Goals',
      detail: 'Total goals in selection',
      aText: a ? fmtInt(a.goals) : '—',
      bText: b ? fmtInt(b.goals) : '—',
      diff: fmtDiff(a?.goals, b?.goals, 'int'),
    },
    {
      id: 'sog',
      label: 'Shots on Goal (SOG)',
      detail: 'GOAL + SHOT',
      aText: a ? fmtInt(a.shots_on_goal) : '—',
      bText: b ? fmtInt(b.shots_on_goal) : '—',
      diff: fmtDiff(a?.shots_on_goal, b?.shots_on_goal, 'int'),
    },
    {
      id: 'sh_sog',
      label: 'Shooting % (Goals / SOG)',
      detail: 'Conventional NHL denominator (percentage-point diff)',
      aText: a ? fmtPct(a.shooting_pct_on_sog) : '—',
      bText: b ? fmtPct(b.shooting_pct_on_sog) : '—',
      diff: fmtDiff(a?.shooting_pct_on_sog, b?.shooting_pct_on_sog, 'pp'),
    },
    {
      id: 'sh_att',
      label: 'Goal Rate (Goals / Attempts)',
      detail: 'Unblocked attempt denominator (percentage-point diff)',
      aText: a ? fmtPct(a.shooting_pct_on_attempts) : '—',
      bText: b ? fmtPct(b.shooting_pct_on_attempts) : '—',
      diff: fmtDiff(
        a?.shooting_pct_on_attempts,
        b?.shooting_pct_on_attempts,
        'pp',
      ),
    },
    {
      id: 'xg_sum',
      label: 'MoneyPuck xG (Sum)',
      detail: 'Precomputed xGoal sum — not Lab /predict xG',
      aText: a ? fmtDec(a.moneypuck_xg_sum, 2) : '—',
      bText: b ? fmtDec(b.moneypuck_xg_sum, 2) : '—',
      diff: fmtDiff(a?.moneypuck_xg_sum, b?.moneypuck_xg_sum, 'xg'),
    },
    {
      id: 'xg_per_att',
      label: 'MoneyPuck xG / Attempt',
      detail: 'Mean across attempts with non-null xGoal (diff in pp)',
      aText:
        a && xgPerAttA !== null
          ? `${fmtPct(xgPerAttA)} (${xgPerAttA.toFixed(4)})`
          : '—',
      bText:
        b && xgPerAttB !== null
          ? `${fmtPct(xgPerAttB)} (${xgPerAttB.toFixed(4)})`
          : '—',
      diff: fmtDiff(xgPerAttA, xgPerAttB, 'pp'),
    },
    {
      id: 'gax',
      label: 'Goals − MoneyPuck xG',
      detail: 'Observed goals minus MoneyPuck xG sum',
      aText:
        a && a.goals_minus_xg !== null
          ? `${a.goals_minus_xg > 0 ? '+' : ''}${a.goals_minus_xg.toFixed(2)}`
          : '—',
      bText:
        b && b.goals_minus_xg !== null
          ? `${b.goals_minus_xg > 0 ? '+' : ''}${b.goals_minus_xg.toFixed(2)}`
          : '—',
      diff: fmtDiff(a?.goals_minus_xg, b?.goals_minus_xg, 'signed_xg'),
    },
  ]
}

export function HistoricalCompareTable({
  labelA,
  labelB,
  sideA,
  sideB,
  onRetryA,
  onRetryB,
}: HistoricalCompareTableProps) {
  const rows = buildMetricRows(sideA.summary, sideB.summary)
  const sampleNote = (slot: 'A' | 'B', side: CompareSideResult) => {
    if (!side.selected) return `Side ${slot}: select an entity above.`
    if (side.loading) return `Side ${slot}: loading…`
    if (side.error) return null
    if (!side.summary) return null
    if (side.summary.attempts === 0) {
      return `Side ${slot}: 0 matching attempts under current filters (rates shown as —).`
    }
    if (side.summary.attempts < LOW_SAMPLE_THRESHOLD) {
      return `Side ${slot}: small sample (n = ${side.summary.attempts} < ${LOW_SAMPLE_THRESHOLD}); interpret percentages and differences cautiously.`
    }
    return null
  }

  const noteA = sampleNote('A', sideA)
  const noteB = sampleNote('B', sideB)

  return (
    <section
      className="panel hist-cmp-table-panel"
      aria-labelledby="hist-cmp-table-heading"
    >
      <div className="panel__header hist-table__header">
        <div>
          <h2 id="hist-cmp-table-heading" className="section-title">
            Full-Selection Comparison
          </h2>
          <span className="panel__subtitle">
            All 8 metrics across complete filtered selections · Difference = A − B (descriptive only, no talent inference or per-60 rates)
          </span>
        </div>
        <span className="hist-xg-badge">Source: MoneyPuck xG</span>
      </div>

      {(sideA.error || sideB.error) && (
        <div className="hist-cmp-errors">
          {sideA.error && (
            <div className="prediction-error" role="alert">
              <p className="prediction-error__title">Side A failed to load</p>
              <p className="prediction-error__msg">{sideA.error}</p>
              <button type="button" className="btn-primary" onClick={onRetryA}>
                Retry Side A
              </button>
            </div>
          )}
          {sideB.error && (
            <div className="prediction-error" role="alert">
              <p className="prediction-error__title">Side B failed to load</p>
              <p className="prediction-error__msg">{sideB.error}</p>
              <button type="button" className="btn-primary" onClick={onRetryB}>
                Retry Side B
              </button>
            </div>
          )}
        </div>
      )}

      {(noteA || noteB) && (
        <div className="hist-cmp-notices" data-testid="compare-sample-notices">
          {noteA && <p className="hist-cmp-notice">{noteA}</p>}
          {noteB && <p className="hist-cmp-notice">{noteB}</p>}
        </div>
      )}

      {/* Compact side-by-side at-a-glance summary cards (zero extra requests) */}
      <div
        className="hist-cmp-summary-cards"
        data-testid="compare-summary-cards"
        aria-label="At-a-glance Side A and Side B summaries"
      >
        {(
          [
            { slot: 'A' as const, label: labelA, side: sideA },
            { slot: 'B' as const, label: labelB, side: sideB },
          ]
        ).map(({ slot, label, side }) => {
          const s = side.summary
          return (
            <article
              key={slot}
              className={`hist-cmp-card hist-cmp-card--${slot.toLowerCase()}`}
              data-testid={`compare-summary-card-${slot.toLowerCase()}`}
            >
              <div className="hist-cmp-card__header">
                <span className={`slot-label slot-label--${slot.toLowerCase()}`}>
                  <span
                    className={`slot-swatch slot-swatch--${slot.toLowerCase()}`}
                    aria-hidden="true"
                  />
                  Side {slot}
                </span>
                <span className="hist-cmp-card__label">{label}</span>
              </div>

              {!side.selected ? (
                <p className="hist-cmp-card__state">Not selected</p>
              ) : side.loading ? (
                <p className="hist-cmp-card__state">Loading…</p>
              ) : side.error ? (
                <p className="hist-cmp-card__state">Unavailable (error)</p>
              ) : !s ? (
                <p className="hist-cmp-card__state">—</p>
              ) : (
                <dl className="hist-cmp-card__stats">
                  <div>
                    <dt>Attempts</dt>
                    <dd className="hist-mono">{fmtInt(s.attempts)}</dd>
                  </div>
                  <div>
                    <dt>Goals</dt>
                    <dd className="hist-mono">{fmtInt(s.goals)}</dd>
                  </div>
                  <div>
                    <dt>Sh% (G/SOG)</dt>
                    <dd className="hist-mono">{fmtPct(s.shooting_pct_on_sog)}</dd>
                  </div>
                  <div>
                    <dt>MoneyPuck xG/Att</dt>
                    <dd className="hist-mono">{fmtPct(s.moneypuck_xg_mean)}</dd>
                  </div>
                </dl>
              )}
            </article>
          )
        })}
      </div>

      <div className="hist-table-scroll hist-cmp-table-scroll">
        <table className="hist-table hist-cmp-table">
          <thead>
            <tr>
              <th scope="col">Metric</th>
              <th scope="col" className="hist-cmp-th--a">
                Side A
                <span className="hist-cmp-th-sub">{labelA}</span>
              </th>
              <th scope="col" className="hist-cmp-th--b">
                Side B
                <span className="hist-cmp-th-sub">{labelB}</span>
              </th>
              <th scope="col">Difference (A − B)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} data-testid={`compare-row-${row.id}`}>
                <td>
                  <div className="hist-cmp-metric-name">{row.label}</div>
                  <div className="hist-cmp-metric-detail">{row.detail}</div>
                </td>
                <td className="hist-mono hist-cmp-val">{row.aText}</td>
                <td className="hist-mono hist-cmp-val">{row.bText}</td>
                <td className="hist-mono">
                  <span
                    className={`hist-cmp-diff hist-cmp-diff--${row.diff.dir}`}
                  >
                    {row.diff.text}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
