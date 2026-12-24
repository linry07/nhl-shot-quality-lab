import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError } from '../lib/api.ts'
import {
  buildHistoricalFilterParams,
  fetchHistoricalBins,
  fetchHistoricalShots,
  fetchHistoricalSummary,
} from '../lib/historicalApi.ts'
import {
  DEFAULT_HISTORICAL_FILTERS,
  INDIVIDUAL_MARKER_THRESHOLD,
} from '../types/historical.ts'
import type {
  HistoricalBinSize,
  HistoricalBinsResponse,
  HistoricalFilters,
  HistoricalMetadataResponse,
  HistoricalShotRecord,
  HistoricalShotsResponse,
  HistoricalSort,
  HistoricalSummaryResponse,
} from '../types/historical.ts'

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError'
}

function toErrorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message
  if (err instanceof Error && err.message) return err.message
  return 'Unexpected error loading historical shots.'
}

interface AsyncSlot<T> {
  key: string | null
  data: T | null
  error: string | null
}

interface MapState {
  key: string | null
  mode: 'empty' | 'markers' | 'bins'
  markers: HistoricalShotRecord[] | null
  bins: HistoricalBinsResponse | null
  error: string | null
}

export interface UseHistoricalShotsResult {
  filters: HistoricalFilters
  filterKey: string
  mapKey: string
  setFilters: (next: HistoricalFilters) => void
  resetFilters: () => void
  playerQuery: string
  setPlayerQuery: (q: string) => void
  page: number
  setPage: (p: number) => void
  pageSize: number
  setPageSize: (n: number) => void
  sort: HistoricalSort
  setSort: (s: HistoricalSort) => void
  binSize: HistoricalBinSize
  setBinSize: (b: HistoricalBinSize) => void
  metadata: HistoricalMetadataResponse | null
  metaLoading: boolean
  metaError: string | null
  summary: HistoricalSummaryResponse | null
  summaryLoading: boolean
  summaryError: string | null
  mapMode: 'empty' | 'markers' | 'bins'
  markers: HistoricalShotRecord[] | null
  bins: HistoricalBinsResponse | null
  mapLoading: boolean
  mapError: string | null
  table: HistoricalShotsResponse | null
  tableLoading: boolean
  tableError: string | null
  retryAll: () => void
}

export function useHistoricalShots(enabled: boolean): UseHistoricalShotsResult {
  const [filters, setFiltersState] = useState<HistoricalFilters>(
    DEFAULT_HISTORICAL_FILTERS,
  )
  const [playerQuery, setPlayerQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSizeState] = useState(50)
  const [sort, setSortState] = useState<HistoricalSort>('chronological')
  const [binSize, setBinSizeState] = useState<HistoricalBinSize>(4)
  const [reloadNonce, setReloadNonce] = useState(0)

  const [metaState, setMetaState] = useState<AsyncSlot<HistoricalMetadataResponse>>({
    key: null,
    data: null,
    error: null,
  })
  const [summaryState, setSummaryState] = useState<AsyncSlot<HistoricalSummaryResponse>>({
    key: null,
    data: null,
    error: null,
  })
  const [mapState, setMapState] = useState<MapState>({
    key: null,
    mode: 'empty',
    markers: null,
    bins: null,
    error: null,
  })
  const [tableState, setTableState] = useState<AsyncSlot<HistoricalShotsResponse>>({
    key: null,
    data: null,
    error: null,
  })

  const metaSeqRef = useRef(0)
  const outerSeqRef = useRef(0)
  const innerMapSeqRef = useRef(0)
  const tableSeqRef = useRef(0)
  const lastMetaKeyRef = useRef<string | null>(null)
  const lastOuterKeyRef = useRef<string | null>(null)
  const lastTableKeyRef = useRef<string | null>(null)

  // Derive effective empty query synchronously so debounce effect only sets state in timeout.
  const trimmedQuery = playerQuery.trim()
  const effectiveQuery = trimmedQuery === '' ? '' : debouncedQuery

  useEffect(() => {
    if (!enabled || trimmedQuery === '') return
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmedQuery)
    }, 180)
    return () => window.clearTimeout(timer)
  }, [enabled, trimmedQuery])

  const filterKey = useMemo(
    () => buildHistoricalFilterParams(filters).toString(),
    [filters],
  )
  const metaFilterParams = useMemo(
    () => buildHistoricalFilterParams(filters, { includeShooterId: false }).toString(),
    [filters],
  )
  const metaRequestKey = `${metaFilterParams}|q=${effectiveQuery}|r=${reloadNonce}`
  const outerRequestKey = `${filterKey}|bin=${binSize}|r=${reloadNonce}`
  const tableRequestKey = `${filterKey}|p=${page}|ps=${pageSize}|sort=${sort}|r=${reloadNonce}`

  const setFilters = useCallback((next: HistoricalFilters) => {
    setFiltersState(next)
    setPage(1)
  }, [])

  const resetFilters = useCallback(() => {
    setFiltersState(DEFAULT_HISTORICAL_FILTERS)
    setPlayerQuery('')
    setDebouncedQuery('')
    setPage(1)
  }, [])

  const setPageSize = useCallback((n: number) => {
    setPageSizeState(n)
    setPage(1)
  }, [])

  const setSort = useCallback((s: HistoricalSort) => {
    setSortState(s)
    setPage(1)
  }, [])

  const setBinSize = useCallback((b: HistoricalBinSize) => {
    setBinSizeState(b)
  }, [])

  const retryAll = useCallback(() => {
    lastMetaKeyRef.current = null
    lastOuterKeyRef.current = null
    lastTableKeyRef.current = null
    setReloadNonce((n) => n + 1)
  }, [])

  const fetchParams = useMemo(() => {
    const p = new URLSearchParams(metaFilterParams)
    if (effectiveQuery) p.set('q', effectiveQuery)
    p.set('player_limit', '25')
    return p.toString()
  }, [metaFilterParams, effectiveQuery])

  // Metadata fetch (always shows full selector availability; scopes player search)
  useEffect(() => {
    if (!enabled) return
    if (lastMetaKeyRef.current === metaRequestKey) return
    const seq = ++metaSeqRef.current
    const controller = new AbortController()
    const requestKey = metaRequestKey

    fetch(`/historical/metadata?${fetchParams}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
      .then(async (res) => {
        const body: unknown = await res.json().catch(() => null)
        if (!res.ok) {
          const detail =
            body &&
            typeof body === 'object' &&
            'detail' in body &&
            typeof body.detail === 'string'
              ? body.detail
              : `Historical API request failed with status ${res.status}.`
          throw new ApiError(`Historical API error (${res.status}): ${detail}`, res.status)
        }
        return body as HistoricalMetadataResponse
      })
      .then((data) => {
        if (controller.signal.aborted || seq !== metaSeqRef.current) return
        lastMetaKeyRef.current = requestKey
        setMetaState({ key: requestKey, data, error: null })
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || seq !== metaSeqRef.current) {
          return
        }
        lastMetaKeyRef.current = null
        setMetaState((prev) => ({
          key: requestKey,
          data: prev.data,
          error: toErrorMessage(err),
        }))
      })

    return () => controller.abort()
  }, [enabled, metaRequestKey, fetchParams])

  // Outer summary + inner map fetch (strict cancellation for both outer and inner requests)
  useEffect(() => {
    if (!enabled) return
    if (lastOuterKeyRef.current === outerRequestKey) return
    const outerSeq = ++outerSeqRef.current
    const outerController = new AbortController()
    let innerController: AbortController | null = null
    const requestKey = outerRequestKey

    fetchHistoricalSummary(filters, outerController.signal)
      .then((summ) => {
        if (outerController.signal.aborted || outerSeq !== outerSeqRef.current) return
        setSummaryState({ key: requestKey, data: summ, error: null })

        if (summ.attempts === 0) {
          lastOuterKeyRef.current = requestKey
          setMapState({
            key: requestKey,
            mode: 'empty',
            markers: [],
            bins: null,
            error: null,
          })
          return
        }

        const innerSeq = ++innerMapSeqRef.current
        innerController = new AbortController()
        const activeInner = innerController

        if (summ.attempts <= INDIVIDUAL_MARKER_THRESHOLD) {
          fetchHistoricalShots(
            filters,
            1,
            INDIVIDUAL_MARKER_THRESHOLD,
            'chronological',
            activeInner.signal,
          )
            .then((resp) => {
              if (
                activeInner.signal.aborted ||
                outerController.signal.aborted ||
                outerSeq !== outerSeqRef.current ||
                innerSeq !== innerMapSeqRef.current
              ) {
                return
              }
              lastOuterKeyRef.current = requestKey
              setMapState({
                key: requestKey,
                mode: 'markers',
                markers: resp.items,
                bins: null,
                error: null,
              })
            })
            .catch((err) => {
              if (
                isAbortError(err) ||
                activeInner.signal.aborted ||
                outerSeq !== outerSeqRef.current ||
                innerSeq !== innerMapSeqRef.current
              ) {
                return
              }
              lastOuterKeyRef.current = null
              setMapState({
                key: requestKey,
                mode: 'markers',
                markers: null,
                bins: null,
                error: toErrorMessage(err),
              })
            })
        } else {
          fetchHistoricalBins(filters, binSize, activeInner.signal)
            .then((resp) => {
              if (
                activeInner.signal.aborted ||
                outerController.signal.aborted ||
                outerSeq !== outerSeqRef.current ||
                innerSeq !== innerMapSeqRef.current
              ) {
                return
              }
              lastOuterKeyRef.current = requestKey
              setMapState({
                key: requestKey,
                mode: 'bins',
                markers: null,
                bins: resp,
                error: null,
              })
            })
            .catch((err) => {
              if (
                isAbortError(err) ||
                activeInner.signal.aborted ||
                outerSeq !== outerSeqRef.current ||
                innerSeq !== innerMapSeqRef.current
              ) {
                return
              }
              lastOuterKeyRef.current = null
              setMapState({
                key: requestKey,
                mode: 'bins',
                markers: null,
                bins: null,
                error: toErrorMessage(err),
              })
            })
        }
      })
      .catch((err) => {
        if (
          isAbortError(err) ||
          outerController.signal.aborted ||
          outerSeq !== outerSeqRef.current
        ) {
          return
        }
        lastOuterKeyRef.current = null
        const msg = toErrorMessage(err)
        setSummaryState((prev) => ({
          key: requestKey,
          data: prev.data,
          error: msg,
        }))
        setMapState({
          key: requestKey,
          mode: 'empty',
          markers: null,
          bins: null,
          error: msg,
        })
      })

    return () => {
      outerController.abort()
      innerController?.abort()
    }
  }, [enabled, outerRequestKey, filters, binSize])

  // Independent table pagination/sort fetch (never affects summary or map)
  useEffect(() => {
    if (!enabled) return
    if (lastTableKeyRef.current === tableRequestKey) return
    const seq = ++tableSeqRef.current
    const controller = new AbortController()
    const requestKey = tableRequestKey

    fetchHistoricalShots(filters, page, pageSize, sort, controller.signal)
      .then((resp) => {
        if (controller.signal.aborted || seq !== tableSeqRef.current) return
        lastTableKeyRef.current = requestKey
        setTableState({ key: requestKey, data: resp, error: null })
      })
      .catch((err) => {
        if (
          isAbortError(err) ||
          controller.signal.aborted ||
          seq !== tableSeqRef.current
        ) {
          return
        }
        lastTableKeyRef.current = null
        setTableState((prev) => ({
          key: requestKey,
          data: prev.data,
          error: toErrorMessage(err),
        }))
      })

    return () => controller.abort()
  }, [enabled, tableRequestKey, filters, page, pageSize, sort])

  const metaLoading = enabled && metaState.key !== metaRequestKey
  const metaError = metaState.key === metaRequestKey ? metaState.error : null

  const summaryLoading = enabled && summaryState.key !== outerRequestKey
  const summaryError =
    summaryState.key === outerRequestKey ? summaryState.error : null

  const mapLoading = enabled && mapState.key !== outerRequestKey
  const mapError = mapState.key === outerRequestKey ? mapState.error : null

  const tableLoading = enabled && tableState.key !== tableRequestKey
  const tableError = tableState.key === tableRequestKey ? tableState.error : null

  return {
    filters,
    filterKey,
    mapKey: outerRequestKey,
    setFilters,
    resetFilters,
    playerQuery,
    setPlayerQuery,
    page,
    setPage,
    pageSize,
    setPageSize,
    sort,
    setSort,
    binSize,
    setBinSize,
    metadata: metaState.data,
    metaLoading,
    metaError,
    summary: summaryState.data,
    summaryLoading,
    summaryError,
    mapMode: mapState.mode,
    markers: mapState.markers,
    bins: mapState.bins,
    mapLoading,
    mapError,
    table: tableState.data,
    tableLoading,
    tableError,
    retryAll,
  }
}
