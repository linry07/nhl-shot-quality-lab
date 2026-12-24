export function LocalOnlyNotice() {
  return (
    <section
      className="panel prediction-state"
      role="region"
      aria-labelledby="historical-local-only-heading"
      data-testid="historical-local-only-notice"
    >
      <div className="panel__header">
        <div>
          <h2 id="historical-local-only-heading" className="section-title">
            Historical Shots Explorer — Local Only
          </h2>
          <span className="panel__subtitle">
            Disabled on the hosted demo · Available in full local WSL development
          </span>
        </div>
        <span className="hist-xg-badge">Local Only</span>
      </div>
      <p>
        The interactive Historical Shots Explorer queries a derived local SQLite
        database (<code>data/historical/shots.sqlite</code>, ~107 MB) built from
        archived MoneyPuck shot files. To keep this public demo lean and avoid
        redistributing row-level archives, all <code>/historical/*</code> API
        endpoints are disabled on the hosted service (<code>HTTP 403</code>).
      </p>
      <p className="hist-footnote">
        Use <strong>Single Shot</strong>, <strong>Compare Shots</strong>, or{' '}
        <strong>Model Evaluation</strong> in this demo, or run the full app
        locally (see <code>README.md</code>). Data credit:{' '}
        <a
          href="https://moneypuck.com/data.htm"
          target="_blank"
          rel="noopener noreferrer"
        >
          MoneyPuck.com
        </a>{' '}
        (noncommercial use with attribution).
      </p>
    </section>
  )
}
