import type {
  PredictRequest,
  PredictResponse,
  ShotContext,
  ShotGeometry,
} from '../types/shot.ts'

export class ApiError extends Error {
  readonly status: number | null

  constructor(message: string, status: number | null = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export function isConnectivityError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false
  return (
    err.status === null ||
    err.status === 502 ||
    err.status === 503 ||
    err.status === 504
  )
}

export function buildPredictRequest(
  geometry: ShotGeometry,
  context: ShotContext,
): PredictRequest {
  return {
    shotDistance: geometry.distance,
    shotAngle: geometry.angle,
    shotRebound: context.rebound ? 1 : 0,
    shotRush: context.rush ? 1 : 0,
    shotType: context.shotType,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function extractErrorDetail(body: unknown): string | null {
  if (!isRecord(body)) return null
  const detail = body.detail
  if (typeof detail === 'string' && detail.trim()) return detail
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0]
    if (isRecord(first) && typeof first.msg === 'string') {
      return first.msg
    }
  }
  return null
}

export async function predictShot(
  payload: PredictRequest,
  signal?: AbortSignal,
): Promise<PredictResponse> {
  let response: Response
  try {
    response = await fetch('/predict', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err
    }
    throw new ApiError(
      'Unable to reach prediction API. Confirm the FastAPI server is running on port 8000.',
      null,
    )
  }

  let data: unknown = null
  try {
    data = await response.json()
  } catch {
    data = null
  }

  if (!response.ok) {
    const detail = extractErrorDetail(data)
    throw new ApiError(
      detail
        ? `Prediction request failed (${response.status}): ${detail}`
        : `Prediction request failed with status ${response.status}.`,
      response.status,
    )
  }

  if (
    !isRecord(data) ||
    typeof data.xg !== 'number' ||
    !Number.isFinite(data.xg) ||
    data.xg < 0 ||
    data.xg > 1
  ) {
    throw new ApiError(
      'Prediction API returned an unexpected response payload.',
      response.status,
    )
  }

  return { xg: data.xg }
}

export async function checkHealth(signal?: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch('/health', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    })
    if (!response.ok) return false
    const data: unknown = await response.json()
    return isRecord(data) && data.status === 'ok'
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err
    }
    return false
  }
}
