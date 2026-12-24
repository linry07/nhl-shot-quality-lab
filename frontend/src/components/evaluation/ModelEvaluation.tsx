import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../../lib/api.ts'
import { fetchEvaluationBenchmark } from '../../lib/evaluationApi.ts'
import type { EvaluationBenchmarkResponse } from '../../types/evaluation.ts'
import { EvalCalibrationChart } from './EvalCalibrationChart.tsx'
import { EvalCoverageAndTail } from './EvalCoverageAndTail.tsx'
import { EvalMetricsCards } from './EvalMetricsCards.tsx'

interface EvalState {
  nonce: number
  data: EvaluationBenchmarkResponse | null
  error: string | null
  status: number | null
}

export function ModelEvaluation() {
  const [reloadNonce, setReloadNonce] = useState(0)
  const [state, setState] = useState<EvalState>({
    nonce: -1,
    data: null,
    error: null,
    status: null,
  })
  const seqRef = useRef(0)

  const handleRetry = useCallback(() => {
    setReloadNonce((n) => n + 1)
  }, [])

  useEffect(() => {
    const seq = ++seqRef.current
    const controller = new AbortController()
    const currentNonce = reloadNonce

    fetchEvaluationBenchmark(controller.signal)
      .then((data) => {
        if (controller.signal.aborted || seq !== seqRef.current) return
        setState({ nonce: currentNonce, data, error: null, status: 200 })
      })
      .catch((err) => {
        if (
          err instanceof DOMException &&
          err.name === 'AbortError'
        ) {
          return
        }
        if (controller.signal.aborted || seq !== seqRef.current) return
        const msg =
          err instanceof ApiError
            ? err.message
            : 'Unable to load evaluation benchmark.'
        const status = err instanceof ApiError ? err.status : null
        setState({ nonce: currentNonce, data: null, error: msg, status })
      })

    return () => controller.abort()
  }, [reloadNonce])

  const loading = state.nonce !== reloadNonce
  const error = state.nonce === reloadNonce ? state.error : null
  const data = state.nonce === reloadNonce ? state.data : null

  return (
    <main
      className="workspace workspace--evaluation"
      aria-label="Model Evaluation Benchmark"
      data-testid="model-evaluation-view"
    >
      <div className="panel eval-header-panel">
        <div className="panel__header">
          <div>
            <h2 className="section-title">
              xG Model Evaluation &amp; MoneyPuck Benchmark (2025–26)
            </h2>
            <span className="panel__subtitle">
              Precomputed offline benchmark served read-only · Zero runtime model inference · Fair comparison on shared eligible shots
            </span>
          </div>
          <span className="hist-xg-badge">Schema v1</span>
        </div>
      </div>

      {loading ? (
        <div className="panel prediction-state">
          <div className="spinner" aria-hidden="true" />
          <p className="prediction-caption">Loading precomputed evaluation artifact…</p>
        </div>
      ) : error ? (
        <div className="panel prediction-error" role="alert">
          <p className="prediction-error__title">
            {state.status === 409
              ? 'Evaluation artifact is stale'
              : 'Evaluation artifact unavailable'}
          </p>
          <p className="prediction-error__msg">{error}</p>
          <button type="button" className="btn-primary" onClick={handleRetry}>
            Retry
          </button>
        </div>
      ) : data ? (
        <>
          <EvalMetricsCards data={data} />
          <EvalCalibrationChart data={data} />
          <EvalCoverageAndTail data={data} />
        </>
      ) : null}
    </main>
  )
}
