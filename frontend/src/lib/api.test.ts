import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  buildPredictRequest,
  checkHealth,
  isConnectivityError,
  predictShot,
} from './api.ts'

describe('api client', () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  it('builds the exact POST /predict payload shape', () => {
    const payload = buildPredictRequest(
      { distance: 20, angle: 0 },
      { shotType: 'WRIST', rebound: true, rush: false },
    )
    expect(payload).toEqual({
      shotDistance: 20,
      shotAngle: 0,
      shotRebound: 1,
      shotRush: 0,
      shotType: 'WRIST',
    })
  })

  it('posts JSON to /predict and returns validated xg', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ xg: 0.1423 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const payload = {
      shotDistance: 20,
      shotAngle: 0,
      shotRebound: 0 as const,
      shotRush: 0 as const,
      shotType: 'WRIST' as const,
    }
    const result = await predictShot(payload)
    expect(result).toEqual({ xg: 0.1423 })
    expect(fetchMock).toHaveBeenCalledWith(
      '/predict',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    )
  })

  it('surfaces FastAPI detail message on non-2xx responses', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: 'Invalid shot distance' }), {
        status: 422,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    await expect(
      predictShot({
        shotDistance: 20,
        shotAngle: 0,
        shotRebound: 0,
        shotRush: 0,
        shotType: 'WRIST',
      }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      status: 422,
      message: expect.stringContaining('Invalid shot distance'),
    })
  })

  it('throws ApiError on malformed or out-of-range xg payloads', async () => {
    for (const body of [{}, { xg: '0.1' }, { xg: -0.1 }, { xg: 1.5 }]) {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify(body), { status: 200 }),
      )
      await expect(
        predictShot({
          shotDistance: 20,
          shotAngle: 0,
          shotRebound: 0,
          shotRush: 0,
          shotType: 'WRIST',
        }),
      ).rejects.toBeInstanceOf(ApiError)
    }
  })

  it('throws ApiError on network errors', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(
      predictShot({
        shotDistance: 20,
        shotAngle: 0,
        shotRebound: 0,
        shotRush: 0,
        shotType: 'WRIST',
      }),
    ).rejects.toThrowError(/Unable to reach prediction API/)
  })

  it('rethrows AbortError without wrapping', async () => {
    const abortError = new DOMException('Aborted', 'AbortError')
    fetchMock.mockRejectedValueOnce(abortError)
    await expect(
      predictShot({
        shotDistance: 20,
        shotAngle: 0,
        shotRebound: 0,
        shotRush: 0,
        shotType: 'WRIST',
      }),
    ).rejects.toBe(abortError)
  })

  it('classifies only network and gateway proxy failures as connectivity errors', () => {
    expect(isConnectivityError(new ApiError('offline', null))).toBe(true)
    expect(isConnectivityError(new ApiError('bad gateway', 502))).toBe(true)
    expect(isConnectivityError(new ApiError('unavailable', 503))).toBe(true)
    expect(isConnectivityError(new ApiError('timeout', 504))).toBe(true)
    expect(isConnectivityError(new ApiError('validation error', 422))).toBe(false)
    expect(isConnectivityError(new ApiError('bad request', 400))).toBe(false)
    expect(isConnectivityError(new ApiError('server error', 500))).toBe(false)
    expect(isConnectivityError(new Error('generic'))).toBe(false)
  })

  it('checks /health status accurately', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'ok' }), { status: 200 }),
    )
    expect(await checkHealth()).toBe(true)

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'degraded' }), { status: 200 }),
    )
    expect(await checkHealth()).toBe(false)

    fetchMock.mockRejectedValueOnce(new TypeError('offline'))
    expect(await checkHealth()).toBe(false)
  })
})
