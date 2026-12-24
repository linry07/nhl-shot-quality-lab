import type { EvaluationBenchmarkResponse } from '../../types/evaluation.ts'

interface EvalCoverageAndTailProps {
  data: EvaluationBenchmarkResponse
}

export function EvalCoverageAndTail({ data }: EvalCoverageAndTailProps) {
  const { coverage, provenance, high_xg_thresholds: tail } = data

  return (
    <div className="eval-bottom-grid">
      <section className="panel" aria-labelledby="eval-coverage-heading">
        <div className="panel__header">
          <div>
            <h3 id="eval-coverage-heading" className="section-title">
              Sample Coverage &amp; Exclusions (2025–26)
            </h3>
            <span className="panel__subtitle">
              No interactive rink filtering applied · exact intersection across all 3 models
            </span>
          </div>
        </div>

        <ul className="hist-zone-list eval-funnel">
          <li>
            <span>Raw Archive Rows (`shots_2025.zip`)</span>
            <span className="hist-mono">{coverage.raw_rows.toLocaleString()}</span>
          </li>
          <li>
            <span>Excluded: Event not GOAL/SHOT/MISS</span>
            <span className="hist-mono">{coverage.excluded_event.toLocaleString()}</span>
          </li>
          <li>
            <span>Excluded: Empty-Net Attempts</span>
            <span className="hist-mono">{coverage.excluded_empty_net.toLocaleString()}</span>
          </li>
          <li>
            <span>Excluded: Missing/Invalid Geometry</span>
            <span className="hist-mono">{coverage.excluded_missing_or_invalid_geom.toLocaleString()}</span>
          </li>
          <li>
            <span>Excluded: Missing/Invalid MoneyPuck xGoal</span>
            <span className="hist-mono">{coverage.excluded_missing_or_invalid_moneypuck_xg.toLocaleString()}</span>
          </li>
          <li>
            <span>Excluded: Missing/Invalid Lab Prediction</span>
            <span className="hist-mono">{coverage.excluded_missing_or_invalid_lab_pred.toLocaleString()}</span>
          </li>
          <li className="eval-funnel__total">
            <strong>Evaluated Intersection</strong>
            <strong className="hist-mono">
              {coverage.evaluated_intersection.toLocaleString()} ({coverage.distinct_games.toLocaleString()} games · {coverage.actual_goals.toLocaleString()} goals)
            </strong>
          </li>
        </ul>

        <p className="hist-footnote">
          Preprocessing counts: {coverage.blank_shot_type_mapped_unknown.toLocaleString()} blank{' '}
          <code>shotType</code> → <code>UNKNOWN</code>;{' '}
          {coverage.imputed_shot_rebound_blank} blank rebound,{' '}
          {coverage.imputed_shot_rush_blank} blank rush imputed.
        </p>
        <p className="hist-footnote eval-sha">
          Sample key SHA256: <code>{coverage.sample_key_sha256}</code>
        </p>
      </section>

      <section className="panel" aria-labelledby="eval-tail-heading">
        <div className="panel__header">
          <div>
            <h3 id="eval-tail-heading" className="section-title">
              High-Probability Tail Slices (Per Model)
            </h3>
            <span className="panel__subtitle">{tail.membership_note}</span>
          </div>
        </div>

        <p className="eval-scroll-hint" aria-hidden="true">
          Swipe horizontally to view all columns →
        </p>
        <div
          className="hist-table-scroll"
          role="region"
          aria-label="High-probability tail slices table (scrollable)"
          tabIndex={0}
        >
          <table className="hist-table">
            <thead>
              <tr>
                <th scope="col">Threshold</th>
                <th scope="col">Model</th>
                <th scope="col">n Shots</th>
                <th scope="col">Mean Pred</th>
                <th scope="col">Observed</th>
                <th scope="col">Pred − Actual</th>
              </tr>
            </thead>
            <tbody>
              {tail.thresholds.flatMap((thr, idx) => {
                const lab = tail.lab[idx]
                const mp = tail.moneypuck[idx]
                return [
                  <tr key={`lab-${thr}`}>
                    <td className="hist-mono">≥ {(thr * 100).toFixed(0)}%</td>
                    <td>Lab Baseline</td>
                    <td className="hist-mono">{lab.count.toLocaleString()}</td>
                    <td className="hist-mono">
                      {lab.mean_predicted !== null ? `${(lab.mean_predicted * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="hist-mono">
                      {lab.observed_goal_rate !== null ? `${(lab.observed_goal_rate * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="hist-mono">
                      {lab.count > 0 ? `${lab.predicted_minus_actual > 0 ? '+' : ''}${lab.predicted_minus_actual.toFixed(1)}` : '—'}
                    </td>
                  </tr>,
                  <tr key={`mp-${thr}`}>
                    <td className="hist-mono">≥ {(thr * 100).toFixed(0)}%</td>
                    <td>MoneyPuck xG</td>
                    <td className="hist-mono">{mp.count.toLocaleString()}</td>
                    <td className="hist-mono">
                      {mp.mean_predicted !== null ? `${(mp.mean_predicted * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="hist-mono">
                      {mp.observed_goal_rate !== null ? `${(mp.observed_goal_rate * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="hist-mono">
                      {mp.count > 0 ? `${mp.predicted_minus_actual > 0 ? '+' : ''}${mp.predicted_minus_actual.toFixed(1)}` : '—'}
                    </td>
                  </tr>,
                ]
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section
        className="panel eval-provenance"
        aria-labelledby="eval-provenance-heading"
        data-testid="eval-provenance-banner"
      >
        <h3 id="eval-provenance-heading" className="section-title">
          Provenance &amp; Methodology Caveats
        </h3>
        <p>{provenance.artifact_status}</p>
        <p>{provenance.moneypuck_caveat}</p>
        <p className="eval-sha">
          <code>xg_model.joblib</code> SHA256:{' '}
          <code>{provenance.hashes.xg_model_joblib}</code> · Generated:{' '}
          {new Date(data.generated_at).toLocaleString()}
        </p>
      </section>
    </div>
  )
}
