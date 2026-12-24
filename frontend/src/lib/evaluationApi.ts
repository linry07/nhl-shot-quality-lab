import { ApiError } from './api.ts'
import type { EvaluationBenchmarkResponse } from '../types/evaluation.ts'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function fetchEvaluationBenchmark(
  signal?: AbortSignal,
): Promise<EvaluationBenchmarkResponse> {
  let response: Response
  try {
    response = await fetch('/evaluation/benchmark', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err
    }
    throw new ApiError(
      'Unable to reach evaluation API. Confirm the FastAPI server is running on port 8000.',
      null,
    )
  }

  const data: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const detail =
      isRecord(data) && typeof data.detail === 'string' && data.detail.trim()
        ? data.detail
        : `Evaluation API failed with status ${response.status}.`
    throw new ApiError(detail, response.status)
  }

  if (!isRecord(data) || !isRecord(data.metrics) || !isRecord(data.coverage)) {
    throw new ApiError(
      'Evaluation API returned an unexpected payload.',
      response.status,
    )
  }

  return data as unknown as EvaluationBenchmarkResponse
}
