import type {
  EvalBootstrapCI,
  EvalModelMetrics,
  EvalPairedDiff,
  EvaluationBenchmarkResponse,
} from '../../types/evaluation.ts'

interface EvalMetricsCardsProps {
  data: EvaluationBenchmarkResponse
}

function fmtNum(v: number | null, digits = 6): string {
  if (v === null || !Number.isFinite(v)) return '—'
  return v.toFixed(digits)
}

function fmtPct(v: number | null, digits = 2): string {
  if (v === null || !Number.isFinite(v)) return '—'
  return `${(v * 100).toFixed(digits)}%`
}

function fmtSigned(v: number | null, digits = 1): string {
  if (v === null || !Number.isFinite(v)) return '—'
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}`
}

function fmtDiff(d: EvalPairedDiff, digits = 6): string {
  if (d.signed_diff === null || d.direction === null) return '—'
  const sign = d.signed_diff > 0 ? '+' : ''
  return `${sign}${d.signed_diff.toFixed(digits)} (${d.direction})`
}

function fmtCI(ci: EvalBootstrapCI | null, digits = 6): string {
  if (!ci || ci.ci95_low === null || ci.ci95_high === null) {
    return ci?.undefined_reason ? `Unavailable (${ci.undefined_reason})` : '—'
  }
  const s = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(digits)}`
  return `95% CI [${s(ci.ci95_low)}, ${s(ci.ci95_high)}]`
}

export function EvalMetricsCards({ data }: EvalMetricsCardsProps) {
  const { lab, moneypuck, constant_2023: constant } = data.metrics
  const modelCards: Array<{
    id: string
    title: string
    subtitle: string
    accent: string
    m: EvalModelMetrics
  }> = [
    {
      id: 'lab',
      title: 'Lab Baseline Model',
      subtitle: 'artifacts/xg_model.joblib (13 features)',
      accent: 'lab',
      m: lab,
    },
    {
      id: 'moneypuck',
      title: 'MoneyPuck xG',
      subtitle: 'Precomputed xGoal (external benchmark)',
      accent: 'mp',
      m: moneypuck,
    },
    {
      id: 'constant',
      title: 'Constant Prior (2023–24)',
      subtitle: `p = ${fmtPct(data.training_prior_2023.constant_prior, 3)} (${data.training_prior_2023.eligible_goals.toLocaleString()}/${data.training_prior_2023.eligible_rows.toLocaleString()})`,
      accent: 'const',
      m: constant,
    },
  ]

  const maxGoals = Math.max(
    lab.actual_goals,
    lab.predicted_goals ?? 0,
    moneypuck.predicted_goals ?? 0,
    constant.predicted_goals ?? 0,
    1,
  )

  const goalBars = [
    { label: 'Actual Goals (2025–26)', value: lab.actual_goals, cls: 'actual' },
    { label: 'Lab Predicted Goals', value: lab.predicted_goals ?? 0, cls: 'lab' },
    {
      label: 'MoneyPuck Predicted Goals',
      value: moneypuck.predicted_goals ?? 0,
      cls: 'mp',
    },
    {
      label: 'Constant 2023 Prior Goals',
      value: constant.predicted_goals ?? 0,
      cls: 'const',
    },
  ]

  const diffMp = data.paired_differences.lab_minus_moneypuck
  const diffConst = data.paired_differences.lab_minus_constant

  const labHi30 = data.high_xg_thresholds.lab.find((s) => Math.abs(s.threshold - 0.3) < 1e-6)
  const labHi50 = data.high_xg_thresholds.lab.find((s) => Math.abs(s.threshold - 0.5) < 1e-6)
  const brierCi = data.bootstrap.brier_lab_minus_moneypuck
  const llCi = data.bootstrap.log_loss_lab_minus_moneypuck

  const findings: string[] = []
  if (
    diffConst.brier_score.signed_diff !== null &&
    diffConst.log_loss.signed_diff !== null &&
    diffConst.roc_auc.signed_diff !== null
  ) {
    const bWord = diffConst.brier_score.signed_diff < 0 ? 'lower' : 'higher'
    const lWord = diffConst.log_loss.signed_diff < 0 ? 'lower' : 'higher'
    const aWord = diffConst.roc_auc.signed_diff > 0 ? 'higher' : 'lower'
    findings.push(
      `Vs. the 2023–24 constant prior, Lab Baseline has ${bWord} Brier (${fmtDiff(diffConst.brier_score, 6)}), ${lWord} log loss (${fmtDiff(diffConst.log_loss, 6)}), and ${aWord} ROC-AUC (${fmtDiff(diffConst.roc_auc, 6)}).`,
    )
  }
  if (
    diffMp.brier_score.signed_diff !== null &&
    diffMp.log_loss.signed_diff !== null &&
    diffMp.roc_auc.signed_diff !== null
  ) {
    const mpBrierWord = diffMp.brier_score.signed_diff > 0 ? 'lower' : 'higher'
    const mpLlWord = diffMp.log_loss.signed_diff > 0 ? 'lower' : 'higher'
    const mpAucWord = diffMp.roc_auc.signed_diff < 0 ? 'higher' : 'lower'
    const ciSuffix =
      brierCi && brierCi.ci95_low !== null && brierCi.ci95_high !== null &&
      llCi && llCi.ci95_low !== null && llCi.ci95_high !== null
        ? ` (Lab − MoneyPuck 95% game-cluster CIs: ΔBrier [${brierCi.ci95_low >= 0 ? '+' : ''}${brierCi.ci95_low.toFixed(6)}, ${brierCi.ci95_high >= 0 ? '+' : ''}${brierCi.ci95_high.toFixed(6)}], Δlog loss [${llCi.ci95_low >= 0 ? '+' : ''}${llCi.ci95_low.toFixed(6)}, ${llCi.ci95_high >= 0 ? '+' : ''}${llCi.ci95_high.toFixed(6)}]).`
        : '.'
    findings.push(
      `On the same ${data.coverage.evaluated_intersection.toLocaleString()} shots, MoneyPuck has ${mpBrierWord} Brier, ${mpLlWord} log loss, and ${mpAucWord} ROC-AUC than Lab Baseline${ciSuffix} These intervals describe this 2025–26 sample, not universal superiority.`,
    )
  }
  if (lab.predicted_minus_actual !== null && moneypuck.predicted_minus_actual !== null) {
    const labDir = lab.predicted_minus_actual >= 0 ? 'over-predicts' : 'under-predicts'
    const mpDir = moneypuck.predicted_minus_actual >= 0 ? 'over-predicts' : 'under-predicts'
    findings.push(
      `Aggregate goal totals: Lab Baseline ${labDir} by ${fmtSigned(lab.predicted_minus_actual, 1)} goals (${(lab.predicted_goals ?? 0).toFixed(1)} vs ${lab.actual_goals.toLocaleString()} actual); MoneyPuck ${mpDir} by ${fmtSigned(moneypuck.predicted_minus_actual, 1)} goals (${(moneypuck.predicted_goals ?? 0).toFixed(1)} predicted).`,
    )
  }
  if (labHi30 && labHi30.count > 0 && labHi30.mean_predicted !== null && labHi30.observed_goal_rate !== null) {
    const hiDir = labHi30.predicted_minus_actual >= 0 ? 'over-prediction' : 'under-prediction'
    const capNote =
      labHi50 && labHi50.count === 0
        ? ` Lab outputs 0 shots ≥ 50% (max ${fmtPct(lab.max_predicted, 1)}).`
        : ''
    findings.push(
      `High-xG tail (Lab ≥ 30%, n = ${labHi30.count.toLocaleString()}): mean predicted ${fmtPct(labHi30.mean_predicted, 1)} vs observed ${fmtPct(labHi30.observed_goal_rate, 1)} (${hiDir} of ${fmtSigned(labHi30.predicted_minus_actual, 1)} goals).${capNote}`,
    )
  }

  return (
    <>
      {findings.length > 0 && (
        <section
          className="panel eval-findings"
          aria-labelledby="eval-findings-heading"
          data-testid="eval-findings"
        >
          <h3 id="eval-findings-heading" className="section-title">
            Key Findings (2025–26 Sample)
          </h3>
          <ul className="eval-findings__list">
            {findings.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="eval-cards-grid" aria-label="Model benchmark metric cards">
        {modelCards.map(({ id, title, subtitle, accent, m }) => (
          <article
            key={id}
            className={`panel eval-card eval-card--${accent}`}
            data-testid={`eval-card-${id}`}
          >
            <div className="eval-card__header">
              <h3 className="section-title">{title}</h3>
              <span className="eval-card__sub">{subtitle}</span>
            </div>
            <dl className="eval-metric-list">
              <div>
                <dt>Brier Score (lower is better)</dt>
                <dd className="hist-mono">{fmtNum(m.brier_score, 6)}</dd>
              </div>
              <div>
                <dt>Log Loss (natural log)</dt>
                <dd className="hist-mono">
                  {m.log_loss !== null
                    ? fmtNum(m.log_loss, 6)
                    : `Undefined (${m.log_loss_undefined_reason ?? '∞'})`}
                </dd>
              </div>
              <div>
                <dt>ROC-AUC (tie-aware)</dt>
                <dd className="hist-mono">{fmtNum(m.roc_auc, 6)}</dd>
              </div>
              <div>
                <dt>Min / Max Predicted</dt>
                <dd className="hist-mono">
                  {fmtPct(m.min_predicted, 2)} / {fmtPct(m.max_predicted, 2)}
                </dd>
              </div>
              <div>
                <dt>Mean Predicted / Actual Rate</dt>
                <dd className="hist-mono">
                  {fmtPct(m.mean_predicted, 3)} / {fmtPct(m.actual_goal_rate, 3)}
                </dd>
              </div>
              <div>
                <dt>Predicted / Actual Goals</dt>
                <dd className="hist-mono">
                  {m.predicted_goals !== null ? m.predicted_goals.toFixed(1) : '—'} /{' '}
                  {m.actual_goals.toLocaleString()}
                </dd>
              </div>
              <div>
                <dt>Predicted − Actual Goals</dt>
                <dd
                  className={`hist-mono ${
                    m.predicted_minus_actual === null
                      ? ''
                      : Math.abs(m.predicted_minus_actual) < 100
                        ? 'hist-pos'
                        : 'eval-warn-text'
                  }`}
                >
                  {fmtSigned(m.predicted_minus_actual, 1)}
                </dd>
              </div>
            </dl>
          </article>
        ))}
      </section>

      <div className="eval-paired-grid">
        <section className="panel" aria-labelledby="eval-paired-heading">
          <div className="panel__header">
            <div>
              <h3 id="eval-paired-heading" className="section-title">
                Paired Differences &amp; Game-Cluster Bootstrap
              </h3>
              <span className="panel__subtitle">
                {data.bootstrap.n_games.toLocaleString()} games · B ={' '}
                {data.bootstrap.replicates.toLocaleString()} replicates · seed{' '}
                {data.bootstrap.seed} · ratio-of-sums cluster bootstrap
              </span>
            </div>
          </div>

          <p className="eval-scroll-hint" aria-hidden="true">
            Swipe horizontally to view all columns →
          </p>
          <div
            className="hist-table-scroll"
            role="region"
            aria-label="Paired differences table (scrollable)"
            tabIndex={0}
          >
            <table className="hist-table eval-diff-table">
              <thead>
                <tr>
                  <th scope="col">Metric</th>
                  <th scope="col">Lab − MoneyPuck (Signed / Abs)</th>
                  <th scope="col">Lab − Constant 2023 (Signed / Abs)</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    { key: 'brier_score', label: 'Brier Score', digits: 6, note: fmtCI(data.bootstrap.brier_lab_minus_moneypuck, 6) },
                    { key: 'log_loss', label: 'Log Loss (ln)', digits: 6, note: fmtCI(data.bootstrap.log_loss_lab_minus_moneypuck, 6) },
                    { key: 'roc_auc', label: 'ROC-AUC', digits: 6, note: null },
                    { key: 'mean_predicted', label: 'Mean Predicted Prob', digits: 6, note: null },
                    { key: 'actual_goal_rate', label: 'Actual Goal Rate', digits: 6, note: null },
                    { key: 'predicted_goals', label: 'Predicted Goals', digits: 2, note: null },
                    { key: 'actual_goals', label: 'Actual Goals', digits: 0, note: null },
                    { key: 'predicted_minus_actual', label: 'Predicted − Actual Goals', digits: 2, note: null },
                  ] as const
                ).map(({ key, label, digits, note }) => {
                  const dm = diffMp[key]
                  const dc = diffConst[key]
                  return (
                    <tr key={key} data-testid={`eval-diff-row-${key}`}>
                      <td>
                        <strong>{label}</strong>
                        {note && <span className="eval-cell-sub">{note}</span>}
                      </td>
                      <td className="hist-mono">
                        {fmtDiff(dm, digits)}
                        {dm.abs_diff !== null && (
                          <span className="eval-cell-sub">
                            abs {dm.abs_diff.toFixed(digits)}
                          </span>
                        )}
                      </td>
                      <td className="hist-mono">
                        {fmtDiff(dc, digits)}
                        {dc.abs_diff !== null && (
                          <span className="eval-cell-sub">
                            abs {dc.abs_diff.toFixed(digits)}
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="hist-footnote">
            Lower Brier score and log loss indicate smaller error; higher ROC-AUC
            indicates stronger ranking separation. Bootstrap resamples whole games
            with replacement (not individual shots).
          </p>
        </section>

        <section className="panel" aria-labelledby="eval-goals-heading">
          <div className="panel__header">
            <div>
              <h3 id="eval-goals-heading" className="section-title">
                Predicted vs. Actual Goals (2025–26)
              </h3>
              <span className="panel__subtitle">
                Exact intersection n = {data.coverage.evaluated_intersection.toLocaleString()} non-EN unblocked attempts
              </span>
            </div>
          </div>

          <div className="eval-goal-bars" data-testid="eval-goal-bars">
            {goalBars.map((bar) => (
              <div key={bar.label} className="eval-goal-row">
                <div className="eval-goal-row__meta">
                  <span>{bar.label}</span>
                  <span className="hist-mono">{bar.value.toFixed(bar.cls === 'actual' ? 0 : 1)}</span>
                </div>
                <div className="eval-goal-track" aria-hidden="true">
                  <div
                    className={`eval-goal-fill eval-goal-fill--${bar.cls}`}
                    style={{ width: `${Math.max(1, (bar.value / maxGoals) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  )
}
