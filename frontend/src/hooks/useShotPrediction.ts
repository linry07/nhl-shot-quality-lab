import { useEffect, useMemo, useRef, useState } from 'react'
import { buildPredictRequest, predictShot } from '../lib/api.ts'
import { shotGeometry } from '../lib/geometry.ts'
import type { ShotConfig, ShotGeometry } from '../types/shot.ts'

export interface UseShotPredictionCallbacks {
  onSuccess?: () => void
  onError?: (err: unknown) => void
}

export interface ShotPredictionResult {
  geometry: ShotGeometry
  xg: number | null
  loading: boolean
  error: string | null
  isCurrentSuccess: boolean
  isCurrentError: boolean
}

interface PredictionInternalState {
  key: string | null
  requestId: number
  status: 'idle' | 'loading' | 'success' | 'error'
  xg: number | null
  error: string | null
}

const INITIAL_STATE: PredictionInternalState = {
  key: null,
  requestId: 0,
  status: 'idle',
  xg: null,
  error: null,
}

export function useShotPrediction(
  shot: ShotConfig,
  revision: number,
  enabled: boolean,
  callbacks: UseShotPredictionCallbacks = {},
): ShotPredictionResult {
  const [state, setState] = useState<PredictionInternalState>(INITIAL_STATE)
  const [prevEnabled, setPrevEnabled] = useState(enabled)

  const activeRequestIdRef = useRef(0)
  const settledSuccessKeyRef = useRef<string | null>(null)
  const callbacksRef = useRef(callbacks)

  useEffect(() => {
    callbacksRef.current = callbacks
  })

  if (prevEnabled !== enabled) {
    setPrevEnabled(enabled)
    if (!enabled && state.status !== 'success') {
      setState(INITIAL_STATE)
    }
  }

  const geometry = useMemo(
    () => shotGeometry(shot.point.x, shot.point.y),
    [shot.point.x, shot.point.y],
  )

  const signature = `${shot.point.x},${shot.point.y},${shot.context.shotType},${shot.context.rebound},${shot.context.rush}`
  const targetKey = `${signature}|rev:${revision}`

  useEffect(() => {
    if (!enabled) {
      return
    }
    if (settledSuccessKeyRef.current === targetKey) {
      return
    }

    const requestId = activeRequestIdRef.current + 1
    activeRequestIdRef.current = requestId
    const controller = new AbortController()
    const payload = buildPredictRequest(geometry, shot.context)

    predictShot(payload, controller.signal)
      .then((response) => {
        if (controller.signal.aborted || activeRequestIdRef.current !== requestId) {
          return
        }
        settledSuccessKeyRef.current = targetKey
        setState({
          key: targetKey,
          requestId,
          status: 'success',
          xg: response.xg,
          error: null,
        })
        callbacksRef.current.onSuccess?.()
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return
        }
        if (controller.signal.aborted || activeRequestIdRef.current !== requestId) {
          return
        }
        if (settledSuccessKeyRef.current === targetKey) {
          settledSuccessKeyRef.current = null
        }
        setState({
          key: targetKey,
          requestId,
          status: 'error',
          xg: null,
          error:
            err instanceof Error ? err.message : 'Unable to fetch prediction.',
        })
        callbacksRef.current.onError?.(err)
      })

    return () => {
      controller.abort()
      if (activeRequestIdRef.current === requestId) {
        activeRequestIdRef.current = requestId + 1
      }
    }
  }, [enabled, geometry, shot.context, targetKey])

  const matchesTarget = state.key === targetKey
  const isCurrentSuccess =
    enabled && matchesTarget && state.status === 'success' && state.xg !== null
  const isCurrentError =
    enabled && matchesTarget && state.status === 'error' && state.error !== null
  const loading = enabled && !isCurrentSuccess && !isCurrentError

  return {
    geometry,
    xg: isCurrentSuccess ? state.xg : null,
    loading,
    error: isCurrentError ? state.error : null,
    isCurrentSuccess,
    isCurrentError,
  }
}
