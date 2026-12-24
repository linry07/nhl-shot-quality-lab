import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError } from '../lib/api.ts'
import {
  buildHistoricalFilterParams,
  fetchHistoricalBins,
  fetchHistoricalMetadata,
  fetchHistoricalSummary,
} from '../lib/historicalApi.ts'
import {
  DEFAULT_COMPARE_SHARED_FILTERS,
  DEFAULT_COMPARE_SIDE_A,
  DEFAULT_COMPARE_SIDE_B,
  DEFAULT_HISTORICAL_FILTERS,
  buildCompareSideFilters,
} from '../types/historical.ts'
import type {
  CompareEntityType,
  CompareMapMetric,
  CompareSharedFilters,
  CompareSideSelection,
  HistoricalBinSize,
  HistoricalBinsResponse,
  HistoricalMetadataResponse,
  HistoricalSummaryResponse,
} from '../types/historical.ts'

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError'
}

function toErrorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message
  if (err instanceof Error && err.message) return err.message
  return 'Unexpected error loading comparison data.'
}

interface SideDataState {
  key: string | null
  summary: HistoricalSummaryResponse | null
  bins: HistoricalBinsResponse | null
  error: string | null
}

interface PlayerListState {
  key: string | null
  data: HistoricalMetadataResponse | null
  error: string | null
}

export interface CompareSideResult {
  key: string | null
  selected: boolean
  loading: boolean
  error: string | null
  summary: HistoricalSummaryResponse | null
  bins: HistoricalBinsResponse | null
  playerQuery: string
  players: HistoricalMetadataResponse['players']
  playersLoading: boolean
}

export interface UseHistoricalComparisonResult {
  entityType: CompareEntityType
  setEntityType: (t: CompareEntityType) => void
  sideASelection: CompareSideSelection
  sideBSelection: CompareSideSelection
  setSideASelection: (s: CompareSideSelection) => void
  setSideBSelection: (s: CompareSideSelection) => void
  setPlayerQueryA: (q: string) => void
  setPlayerQueryB: (q: string) => void
  sharedFilters: CompareSharedFilters
  setSharedFilters: (f: CompareSharedFilters) => void
  binSize: HistoricalBinSize
  setBinSize: (b: HistoricalBinSize) => void
  mapMetric: CompareMapMetric
  setMapMetric: (m: CompareMapMetric) => void
  swapSides: () => void
  resetComparison: () => void
  retrySideA: () => void
  retrySideB: () => void
  metadata: HistoricalMetadataResponse | null
  metaLoading: boolean
  metaError: string | null
  retryMetadata: () => void
  sideA: CompareSideResult
  sideB: CompareSideResult
  compareMapKey: string
}

export function useHistoricalComparison(
  enabled: boolean,
  externalMetadata: HistoricalMetadataResponse | null = null,
): UseHistoricalComparisonResult {
  const [entityType, setEntityTypeState] = useState<CompareEntityType>('team')
  const [sideASelection, setSideASelection] = useState<CompareSideSelection>(
    DEFAULT_COMPARE_SIDE_A,
  )
  const [sideBSelection, setSideBSelection] = useState<CompareSideSelection>(
    DEFAULT_COMPARE_SIDE_B,
  )
  const [sharedFilters, setSharedFilters] = useState<CompareSharedFilters>(
    DEFAULT_COMPARE_SHARED_FILTERS,
  )
  const [binSize, setBinSize] = useState<HistoricalBinSize>(4)
  const [mapMetric, setMapMetric] = useState<CompareMapMetric>('volume')

  const [playerQueryA, setPlayerQueryA] = useState('')
  const [playerQueryB, setPlayerQueryB] = useState('')
  const [debouncedQueryA, setDebouncedQueryA] = useState('')
  const [debouncedQueryB, setDebouncedQueryB] = useState('')

  const [reloadNonceA, setReloadNonceA] = useState(0)
  const [reloadNonceB, setReloadNonceB] = useState(0)
  const [metaRetryNonce, setMetaRetryNonce] = useState(0)
  const [mapRevision, setMapRevision] = useState(0)
  const bumpRevision = useCallback(() => setMapRevision((r) => r + 1), [])

  const [globalMetaState, setGlobalMetaState] = useState<PlayerListState>({
    key: null,
    data: null,
    error: null,
  })

  const [sideAState, setSideAState] = useState<SideDataState>({
    key: null,
    summary: null,
    bins: null,
    error: null,
  })
  const [sideBState, setSideBState] = useState<SideDataState>({
    key: null,
    summary: null,
    bins: null,
    error: null,
  })
  const [playersAState, setPlayersAState] = useState<PlayerListState>({
    key: null,
    data: null,
    error: null,
  })
  const [playersBState, setPlayersBState] = useState<PlayerListState>({
    key: null,
    data: null,
    error: null,
  })

  const seqARef = useRef(0)
  const seqBRef = useRef(0)
  const metaSeqARef = useRef(0)
  const metaSeqBRef = useRef(0)
  const globalMetaSeqRef = useRef(0)
  const lastFetchedARef = useRef<string | null>(null)
  const lastFetchedBRef = useRef<string | null>(null)
  const lastFetchedMetaARef = useRef<string | null>(null)
  const lastFetchedMetaBRef = useRef<string | null>(null)
  const lastFetchedGlobalMetaRef = useRef<string | null>(null)

  const trimmedA = playerQueryA.trim()
  const trimmedB = playerQueryB.trim()
  const effectiveQueryA = trimmedA === '' ? '' : debouncedQueryA
  const effectiveQueryB = trimmedB === '' ? '' : debouncedQueryB

  useEffect(() => {
    if (!enabled || trimmedA === '' || entityType !== 'player') return
    const timer = window.setTimeout(() => setDebouncedQueryA(trimmedA), 180)
    return () => window.clearTimeout(timer)
  }, [enabled, trimmedA, entityType])

  useEffect(() => {
    if (!enabled || trimmedB === '' || entityType !== 'player') return
    const timer = window.setTimeout(() => setDebouncedQueryB(trimmedB), 180)
    return () => window.clearTimeout(timer)
  }, [enabled, trimmedB, entityType])

  const filtersA = useMemo(
    () => buildCompareSideFilters(entityType, sideASelection, sharedFilters),
    [entityType, sideASelection, sharedFilters],
  )
  const filtersB = useMemo(
    () => buildCompareSideFilters(entityType, sideBSelection, sharedFilters),
    [entityType, sideBSelection, sharedFilters],
  )

  const requestKeyA = useMemo(() => {
    if (!filtersA) return null
    return `${buildHistoricalFilterParams(filtersA).toString()}|bin=${binSize}|r=${reloadNonceA}`
  }, [filtersA, binSize, reloadNonceA])

  const requestKeyB = useMemo(() => {
    if (!filtersB) return null
    return `${buildHistoricalFilterParams(filtersB).toString()}|bin=${binSize}|r=${reloadNonceB}`
  }, [filtersB, binSize, reloadNonceB])

  const hasValidExternalMeta = Boolean(
    externalMetadata &&
      externalMetadata.teams.length > 0 &&
      externalMetadata.seasons.length > 0 &&
      externalMetadata.shot_types.length > 0,
  )
  const resolvedMetadata = hasValidExternalMeta
    ? externalMetadata
    : globalMetaState.data
  const globalMetaRequestKey = `global|r=${metaRetryNonce}`

  // Independent global metadata fetch when Compare activates before Explore completes
  useEffect(() => {
    if (!enabled || hasValidExternalMeta) return
    if (
      lastFetchedGlobalMetaRef.current === globalMetaRequestKey &&
      globalMetaState.data
    ) {
      return
    }
    const seq = ++globalMetaSeqRef.current
    const controller = new AbortController()
    const key = globalMetaRequestKey

    fetchHistoricalMetadata(DEFAULT_HISTORICAL_FILTERS, '', 25, controller.signal)
      .then((data) => {
        if (controller.signal.aborted || seq !== globalMetaSeqRef.current) return
        lastFetchedGlobalMetaRef.current = key
        setGlobalMetaState({ key, data, error: null })
      })
      .catch((err) => {
        if (
          isAbortError(err) ||
          controller.signal.aborted ||
          seq !== globalMetaSeqRef.current
        ) {
          return
        }
        lastFetchedGlobalMetaRef.current = null
        setGlobalMetaState((prev) => ({
          key,
          data: prev.data,
          error: toErrorMessage(err),
        }))
      })

    return () => controller.abort()
  }, [enabled, hasValidExternalMeta, globalMetaRequestKey, globalMetaState.data])

  // Player metadata search A
  useEffect(() => {
    if (!enabled || entityType !== 'player') return
    if (lastFetchedMetaARef.current === effectiveQueryA && playersAState.data) {
      return
    }
    const seq = ++metaSeqARef.current
    const controller = new AbortController()
    const query = effectiveQueryA

    fetchHistoricalMetadata(DEFAULT_HISTORICAL_FILTERS, query, 25, controller.signal)
      .then((data) => {
        if (controller.signal.aborted || seq !== metaSeqARef.current) return
        lastFetchedMetaARef.current = query
        setPlayersAState({ key: query, data, error: null })
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || seq !== metaSeqARef.current) {
          return
        }
        setPlayersAState((prev) => ({
          key: query,
          data: prev.data,
          error: toErrorMessage(err),
        }))
      })
    return () => controller.abort()
  }, [enabled, entityType, effectiveQueryA, playersAState.data])

  // Player metadata search B
  useEffect(() => {
    if (!enabled || entityType !== 'player') return
    if (lastFetchedMetaBRef.current === effectiveQueryB && playersBState.data) {
      return
    }
    const seq = ++metaSeqBRef.current
    const controller = new AbortController()
    const query = effectiveQueryB

    fetchHistoricalMetadata(DEFAULT_HISTORICAL_FILTERS, query, 25, controller.signal)
      .then((data) => {
        if (controller.signal.aborted || seq !== metaSeqBRef.current) return
        lastFetchedMetaBRef.current = query
        setPlayersBState({ key: query, data, error: null })
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || seq !== metaSeqBRef.current) {
          return
        }
        setPlayersBState((prev) => ({
          key: query,
          data: prev.data,
          error: toErrorMessage(err),
        }))
      })
    return () => controller.abort()
  }, [enabled, entityType, effectiveQueryB, playersBState.data])

  // Independent Side A summary + bins fetch (skipped if already loaded with same key)
  useEffect(() => {
    if (!enabled || !filtersA || !requestKeyA) return
    if (lastFetchedARef.current === requestKeyA) return
    const seq = ++seqARef.current
    const controller = new AbortController()
    const key = requestKeyA

    Promise.all([
      fetchHistoricalSummary(filtersA, controller.signal),
      fetchHistoricalBins(filtersA, binSize, controller.signal),
    ])
      .then(([summary, bins]) => {
        if (controller.signal.aborted || seq !== seqARef.current) return
        lastFetchedARef.current = key
        setSideAState({ key, summary, bins, error: null })
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || seq !== seqARef.current) {
          return
        }
        lastFetchedARef.current = null
        setSideAState({
          key,
          summary: null,
          bins: null,
          error: toErrorMessage(err),
        })
      })

    return () => controller.abort()
  }, [enabled, filtersA, requestKeyA, binSize])

  // Independent Side B summary + bins fetch (skipped if already loaded with same key)
  useEffect(() => {
    if (!enabled || !filtersB || !requestKeyB) return
    if (lastFetchedBRef.current === requestKeyB) return
    const seq = ++seqBRef.current
    const controller = new AbortController()
    const key = requestKeyB

    Promise.all([
      fetchHistoricalSummary(filtersB, controller.signal),
      fetchHistoricalBins(filtersB, binSize, controller.signal),
    ])
      .then(([summary, bins]) => {
        if (controller.signal.aborted || seq !== seqBRef.current) return
        lastFetchedBRef.current = key
        setSideBState({ key, summary, bins, error: null })
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || seq !== seqBRef.current) {
          return
        }
        lastFetchedBRef.current = null
        setSideBState({
          key,
          summary: null,
          bins: null,
          error: toErrorMessage(err),
        })
      })

    return () => controller.abort()
  }, [enabled, filtersB, requestKeyB, binSize])

  const setSideA = useCallback(
    (next: CompareSideSelection) => {
      setSideASelection(next)
      bumpRevision()
    },
    [bumpRevision],
  )

  const setSideB = useCallback(
    (next: CompareSideSelection) => {
      setSideBSelection(next)
      bumpRevision()
    },
    [bumpRevision],
  )

  const setShared = useCallback(
    (next: CompareSharedFilters) => {
      setSharedFilters(next)
      bumpRevision()
    },
    [bumpRevision],
  )

  const updateBinSize = useCallback(
    (next: HistoricalBinSize) => {
      setBinSize(next)
      bumpRevision()
    },
    [bumpRevision],
  )

  const updateMapMetric = useCallback(
    (next: CompareMapMetric) => {
      setMapMetric(next)
      bumpRevision()
    },
    [bumpRevision],
  )

  const setEntityType = useCallback(
    (next: CompareEntityType) => {
      setEntityTypeState(next)
      bumpRevision()
      // Switching to player mode keeps player selection blank until user picks one
    },
    [bumpRevision],
  )

  const swapSides = useCallback(() => {
    setSideASelection(sideBSelection)
    setSideBSelection(sideASelection)
    setPlayerQueryA(playerQueryB)
    setPlayerQueryB(playerQueryA)
    bumpRevision()
  }, [sideASelection, sideBSelection, playerQueryA, playerQueryB, bumpRevision])

  const resetComparison = useCallback(() => {
    setEntityTypeState('team')
    setSideASelection(DEFAULT_COMPARE_SIDE_A)
    setSideBSelection(DEFAULT_COMPARE_SIDE_B)
    setSharedFilters(DEFAULT_COMPARE_SHARED_FILTERS)
    setPlayerQueryA('')
    setPlayerQueryB('')
    setDebouncedQueryA('')
    setDebouncedQueryB('')
    setBinSize(4)
    setMapMetric('volume')
    bumpRevision()
  }, [bumpRevision])

  const retrySideA = useCallback(() => {
    lastFetchedARef.current = null
    setReloadNonceA((n) => n + 1)
    bumpRevision()
  }, [bumpRevision])

  const retrySideB = useCallback(() => {
    lastFetchedBRef.current = null
    setReloadNonceB((n) => n + 1)
    bumpRevision()
  }, [bumpRevision])

  const sideALoading = Boolean(
    enabled && requestKeyA !== null && sideAState.key !== requestKeyA,
  )
  const sideAError =
    requestKeyA !== null && sideAState.key === requestKeyA
      ? sideAState.error
      : null

  const sideBLoading = Boolean(
    enabled && requestKeyB !== null && sideBState.key !== requestKeyB,
  )
  const sideBError =
    requestKeyB !== null && sideBState.key === requestKeyB
      ? sideBState.error
      : null

  const sideA: CompareSideResult = {
    key: requestKeyA,
    selected: requestKeyA !== null,
    loading: sideALoading,
    error: sideAError,
    summary: sideAState.key === requestKeyA ? sideAState.summary : null,
    bins: sideAState.key === requestKeyA ? sideAState.bins : null,
    playerQuery: playerQueryA,
    players: playersAState.data?.players ?? [],
    playersLoading:
      enabled && entityType === 'player' && playersAState.key !== effectiveQueryA,
  }

  const sideB: CompareSideResult = {
    key: requestKeyB,
    selected: requestKeyB !== null,
    loading: sideBLoading,
    error: sideBError,
    summary: sideBState.key === requestKeyB ? sideBState.summary : null,
    bins: sideBState.key === requestKeyB ? sideBState.bins : null,
    playerQuery: playerQueryB,
    players: playersBState.data?.players ?? [],
    playersLoading:
      enabled && entityType === 'player' && playersBState.key !== effectiveQueryB,
  }

  // Strictly monotonic revision guarantees old bin selection never resurrects on A->B->A / Reset.
  const compareMapKey = `rev=${mapRevision}|A=${requestKeyA ?? 'none'}|B=${requestKeyB ?? 'none'}|metric=${mapMetric}|bin=${binSize}`

  const retryMetadata = useCallback(() => {
    lastFetchedGlobalMetaRef.current = null
    setMetaRetryNonce((n) => n + 1)
  }, [])

  const metaLoading = Boolean(
    enabled &&
      !hasValidExternalMeta &&
      globalMetaState.key !== globalMetaRequestKey,
  )
  const metaError =
    !hasValidExternalMeta && globalMetaState.key === globalMetaRequestKey
      ? globalMetaState.error
      : null

  return {
    entityType,
    setEntityType,
    sideASelection,
    sideBSelection,
    setSideASelection: setSideA,
    setSideBSelection: setSideB,
    setPlayerQueryA,
    setPlayerQueryB,
    sharedFilters,
    setSharedFilters: setShared,
    binSize,
    setBinSize: updateBinSize,
    mapMetric,
    setMapMetric: updateMapMetric,
    swapSides,
    resetComparison,
    retrySideA,
    retrySideB,
    metadata: resolvedMetadata,
    metaLoading,
    metaError,
    retryMetadata,
    sideA,
    sideB,
    compareMapKey,
  }
}
