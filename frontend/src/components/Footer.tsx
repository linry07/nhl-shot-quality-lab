import { IS_DEMO_MODE } from '../lib/appMode.ts'
import type { AppMode } from '../types/shot.ts'

interface FooterProps {
  mode?: AppMode
}

export function Footer({ mode = 'single' }: FooterProps) {
  return (
    <footer className="site-footer">
      <p>
        Data credit:{' '}
        <a
          href="https://moneypuck.com/data.htm"
          target="_blank"
          rel="noopener noreferrer"
        >
          MoneyPuck.com
        </a>{' '}
        (noncommercial use with attribution).
      </p>
      {mode === 'evaluation' ? (
        <p className="site-footer__note">
          Model Evaluation displays precomputed offline benchmark metrics on the
          shared 2025–26 eligible unblocked, non-empty-net shot set (zero
          runtime inference). Compares deployed <strong>Lab baseline</strong> (
          <code>xg_model.joblib</code>), precomputed{' '}
          <strong>MoneyPuck xG</strong> (<code>xGoal</code>), and the{' '}
          <strong>2023–24 constant prior</strong>.
        </p>
      ) : mode === 'historical' && IS_DEMO_MODE ? (
        <p className="site-footer__note">
          Historical Shots is <strong>Local Only</strong> in the hosted demo.
          Row-level archives and SQLite exploration are disabled by the API (
          <code>HTTP 403</code>) and available only in local WSL development.
        </p>
      ) : mode === 'historical' ? (
        <p className="site-footer__note">
          Historical Shots displays archived <strong>unblocked attempts</strong>{' '}
          (goals, saved shots, and misses; blocked shots not present) with{' '}
          <strong>empty-net attempts included by default</strong> (use the Empty
          Net filter to exclude or isolate them). Historical xG values are
          precomputed <strong>MoneyPuck xG</strong> (<code>xGoal</code>), not
          predictions from this app&apos;s <code>/predict</code> baseline model.
        </p>
      ) : (
        <p className="site-footer__note">
          Probabilities represent <strong>P(goal | unblocked attempt)</strong>{' '}
          with a goalie in net (empty-net and blocked shots excluded). This
          interface sends live requests to the FastAPI model endpoint and never
          displays simulated xG values.
        </p>
      )}
    </footer>
  )
}
