import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useShotPrediction } from './useShotPrediction.ts'
import type { ShotConfig } from '../types/shot.ts'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const SHOT_X: ShotConfig = {
  point: { x: 69, y: 0 },
  context: { shotType: 'WRIST', rebound: false, rush: false },
}

const SHOT_Y: ShotConfig = {
  point: { x: 79, y: 0 },
  context: { shotType: 'SLAP', rebound: true, rush: false },
}

describe('useShotPrediction', () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  it('aborts superseded requests and ignores late non-aborted resolution after X -> Y -> X', async () => {
    const resolvers: Array<(res: Response) => void> = []
    const signals: Array<AbortSignal | null | undefined> = []

    fetchMock.mockImplementation((_input, init) => {
      signals.push(init?.signal)
      return new Promise<Response>((resolve) => {
        resolvers.push(resolve)
      })
    })

    const { result, rerender } = renderHook(
      ({ shot, rev }) => useShotPrediction(shot, rev, true),
      { initialProps: { shot: SHOT_X, rev: 0 } },
    )

    expect(result.current.loading).toBe(true)
    expect(resolvers).toHaveLength(1)

    // Move to Y (rev 1)
    rerender({ shot: SHOT_Y, rev: 1 })
    expect(signals[0]?.aborted).toBe(true)
    expect(resolvers).toHaveLength(2)

    // Rapidly return to identical input X (rev 2)
    rerender({ shot: SHOT_X, rev: 2 })
    expect(signals[1]?.aborted).toBe(true)
    expect(resolvers).toHaveLength(3)
    expect(result.current.loading).toBe(true)
    expect(result.current.xg).toBeNull()

    // Even if request 1 (same input X!) resolves late without AbortError, ignore it
    await act(async () => {
      resolvers[0]?.(jsonResponse({ xg: 0.05 }))
    })
    expect(result.current.loading).toBe(true)
    expect(result.current.xg).toBeNull()

    // Request 3 resolves and commits
    await act(async () => {
      resolvers[2]?.(jsonResponse({ xg: 0.19 }))
    })
    await waitFor(() => {
      expect(result.current.isCurrentSuccess).toBe(true)
    })
    expect(result.current.xg).toBe(0.19)
  })

  it('synchronously hides stale xG on revision change before the next effect resolves', async () => {
    const resolvers: Array<(res: Response) => void> = []
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolvers.push(resolve)
        }),
    )

    const { result, rerender } = renderHook(
      ({ shot, rev }) => useShotPrediction(shot, rev, true),
      { initialProps: { shot: SHOT_X, rev: 0 } },
    )

    await act(async () => {
      resolvers[0]?.(jsonResponse({ xg: 0.14 }))
    })
    expect(result.current.xg).toBe(0.14)

    rerender({ shot: SHOT_X, rev: 1 })
    expect(result.current.loading).toBe(true)
    expect(result.current.xg).toBeNull()
    expect(result.current.isCurrentSuccess).toBe(false)
  })

  it('reuses settled success across disable/re-enable, but transitions failed requests to loading and refetches', async () => {
    let shouldFail = false
    fetchMock.mockImplementation(async () => {
      if (shouldFail) {
        return jsonResponse({ detail: 'Server failure' }, 500)
      }
      return jsonResponse({ xg: 0.21 })
    })

    const { result, rerender } = renderHook(
      ({ enabled, rev }) => useShotPrediction(SHOT_X, rev, enabled),
      { initialProps: { enabled: true, rev: 0 } },
    )

    await waitFor(() => {
      expect(result.current.xg).toBe(0.21)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Disable and re-enable without changing shot/rev -> cached settled success reused
    rerender({ enabled: false, rev: 0 })
    rerender({ enabled: true, rev: 0 })
    expect(result.current.isCurrentSuccess).toBe(true)
    expect(result.current.xg).toBe(0.21)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Trigger failure on rev 1
    shouldFail = true
    rerender({ enabled: true, rev: 1 })
    await waitFor(() => {
      expect(result.current.isCurrentError).toBe(true)
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // Disable then re-enable after failure -> transitions synchronously to loading and refetches
    shouldFail = false
    rerender({ enabled: false, rev: 1 })
    rerender({ enabled: true, rev: 1 })
    expect(result.current.loading).toBe(true)
    expect(result.current.error).toBeNull()

    await waitFor(() => {
      expect(result.current.isCurrentSuccess).toBe(true)
    })
    expect(result.current.xg).toBe(0.21)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})
