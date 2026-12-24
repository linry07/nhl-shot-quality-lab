import { ApiError } from './api.ts'
import type {
  HistoricalBinSize,
  HistoricalBinsResponse,
  HistoricalFilters,
  HistoricalMetadataResponse,
  HistoricalShotsResponse,
  HistoricalSort,
  HistoricalSummaryResponse,
} from '../types/historical.ts'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function extractDetail(body: unknown): string | null {
  if (!isRecord(body)) return null
  const detail = body.detail
  if (typeof detail === 'string' && detail.trim()) return detail
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0]
    if (isRecord(first) && typeof first.msg === 'string') return first.msg
  }
  return null
}

export function buildHistoricalFilterParams(
  filters: HistoricalFilters,
  options?: { includeShooterId?: boolean },
): URLSearchParams {
  const params = new URLSearchParams()
  const includeShooter = options?.includeShooterId ?? true
  for (const yr of [...filters.seasons].sort((a, b) => a - b)) {
    params.append('season', String(yr))
  }
  if (filters.team) params.set('team', filters.team)
  if (includeShooter && filters.shooterId !== null) {
    params.set('shooter_id', String(filters.shooterId))
  }
  if (filters.shotType) params.set('shot_type', filters.shotType)
  if (filters.event) params.set('event', filters.event)
  if (filters.playoff) params.set('playoff', filters.playoff)
  if (filters.emptyNet) params.set('empty_net', filters.emptyNet)
  if (filters.zone) params.set('zone', filters.zone)
  return params
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err
    }
    throw new ApiError(
      'Unable to reach historical shots API. Confirm the FastAPI server is running on port 8000.',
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
    const detail = extractDetail(data)
    throw new ApiError(
      detail
        ? `Historical API error (${response.status}): ${detail}`
        : `Historical API request failed with status ${response.status}.`,
      response.status,
    )
  }

  if (!isRecord(data)) {
    throw new ApiError('Historical API returned an unexpected payload.', response.status)
  }
  return data as T
}

export async function fetchHistoricalMetadata(
  filters: HistoricalFilters,
  query: string,
  playerLimit = 25,
  signal?: AbortSignal,
): Promise<HistoricalMetadataResponse> {
  const params = buildHistoricalFilterParams(filters, { includeShooterId: false })
  const trimmed = query.trim()
  if (trimmed) params.set('q', trimmed)
  params.set('player_limit', String(playerLimit))
  return fetchJson<HistoricalMetadataResponse>(
    `/historical/metadata?${params.toString()}`,
    signal,
  )
}

export async function fetchHistoricalSummary(
  filters: HistoricalFilters,
  signal?: AbortSignal,
): Promise<HistoricalSummaryResponse> {
  const params = buildHistoricalFilterParams(filters)
  return fetchJson<HistoricalSummaryResponse>(
    `/historical/summary?${params.toString()}`,
    signal,
  )
}

export async function fetchHistoricalShots(
  filters: HistoricalFilters,
  page: number,
  pageSize: number,
  sort: HistoricalSort,
  signal?: AbortSignal,
): Promise<HistoricalShotsResponse> {
  const params = buildHistoricalFilterParams(filters)
  params.set('page', String(page))
  params.set('page_size', String(pageSize))
  params.set('sort', sort)
  return fetchJson<HistoricalShotsResponse>(
    `/historical/shots?${params.toString()}`,
    signal,
  )
}

export async function fetchHistoricalBins(
  filters: HistoricalFilters,
  binSize: HistoricalBinSize,
  signal?: AbortSignal,
): Promise<HistoricalBinsResponse> {
  const params = buildHistoricalFilterParams(filters)
  params.set('bin_size', String(binSize))
  return fetchJson<HistoricalBinsResponse>(
    `/historical/bins?${params.toString()}`,
    signal,
  )
}
