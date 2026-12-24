import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App.tsx'
import { SHOT_TYPES } from './types/shot.ts'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function parseBody(init?: RequestInit) {
  return JSON.parse(String(init?.body)) as {
    shotDistance: number
    shotAngle: number
    shotRebound: 0 | 1
    shotRush: 0 | 1
    shotType: string
  }
}

function getPredictCalls(mock: ReturnType<typeof vi.fn<typeof fetch>>) {
  return mock.mock.calls.filter(([url]) => url === '/predict')
}

function stubSvgCtm(svg: SVGSVGElement) {
  Object.defineProperty(svg, 'createSVGPoint', {
    configurable: true,
    value: () => ({
      x: 0,
      y: 0,
      matrixTransform(this: { x: number; y: number }) {
        return { x: this.x, y: this.y }
      },
    }),
  })
  Object.defineProperty(svg, 'getScreenCTM', {
    configurable: true,
    value: () => ({ inverse: () => ({}) }),
  })
}

describe('Compare Shots Mode', () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  it('uses current Single Shot as A, preserves B across mode switches, and clears draft coordinates across mode transitions', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(async (input, init) => {
      if (input === '/health') return jsonResponse({ status: 'ok' })
      const body = parseBody(init)
      return jsonResponse({ xg: body.shotDistance === 10 ? 0.24 : 0.08 })
    })

    render(<App />)
    expect(await screen.findByTestId('prediction-percent')).toHaveTextContent('8.0%')
    expect(getPredictCalls(fetchMock)).toHaveLength(1)

    // Customize Single Shot to Left Dot (69, 22) + SLAP
    await user.click(screen.getByRole('button', { name: /left dot/i }))
    await user.selectOptions(screen.getByLabelText(/shot type/i), 'SLAP')
    await waitFor(() => {
      const last = parseBody(getPredictCalls(fetchMock).at(-1)?.[1])
      expect(last.shotType).toBe('SLAP')
      expect(last.shotDistance).toBeCloseTo(Math.hypot(20, 22), 5)
    })

    // Enter an unapplied X draft before switching mode
    const xInputSingle = screen.getByLabelText(/shot x coordinate/i)
    await user.clear(xInputSingle)
    await user.type(xInputSingle, '55')
    expect(xInputSingle).toHaveValue(55)

    // Switch to Compare Shots -> A inherits Single Shot, B starts at Low Slot (79, 0), draft cleared
    await user.click(screen.getByRole('button', { name: /compare shots/i }))
    expect(screen.getByTestId('metric-location-a')).toHaveTextContent('(69.0, 22.0)')
    expect(screen.getByTestId('metric-type-a')).toHaveTextContent('Slap Shot')
    expect(screen.getByTestId('metric-location-b')).toHaveTextContent('(79.0, 0.0)')
    expect(screen.getByLabelText(/shot x coordinate/i)).toHaveValue(69)

    expect(await screen.findByTestId('prediction-percent-b')).toHaveTextContent('24.0%')
    expect(screen.getByTestId('prediction-percent-a')).toHaveTextContent('8.0%')
    expect(screen.getByTestId('compare-delta')).toHaveTextContent(
      'Shot B higher by 16.0 pp',
    )

    // Edit Shot B to Point (34, 0) + Rebound
    await user.click(screen.getByRole('button', { name: /^shot b$/i }))
    await user.click(screen.getByRole('button', { name: /^point/i }))
    await user.click(screen.getByRole('switch', { name: /rebound/i }))
    expect(screen.getByTestId('metric-location-b')).toHaveTextContent('(34.0, 0.0)')
    expect(screen.getByTestId('metric-rebound-b')).toHaveTextContent('Yes')

    // Draft in Compare mode clears when switching back to Single Shot
    const xInputB = screen.getByLabelText(/shot x coordinate/i)
    await user.clear(xInputB)
    await user.type(xInputB, '41')
    expect(xInputB).toHaveValue(41)

    await user.click(screen.getByRole('button', { name: /single shot/i }))
    expect(screen.getByLabelText(/shot x coordinate/i)).toHaveValue(69)
    const callsInSingle = getPredictCalls(fetchMock).length

    // Return to Compare Shots -> A, B, and activeSlot B preserved without extra refetch
    await user.click(screen.getByRole('button', { name: /compare shots/i }))
    expect(screen.getByTestId('metric-location-a')).toHaveTextContent('(69.0, 22.0)')
    expect(screen.getByTestId('metric-location-b')).toHaveTextContent('(34.0, 0.0)')
    expect(screen.getByTestId('metric-rebound-b')).toHaveTextContent('Yes')
    expect(screen.getByRole('button', { name: /^shot b$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByLabelText(/shot x coordinate/i)).toHaveValue(34)
    expect(getPredictCalls(fetchMock)).toHaveLength(callsInSingle)
  })

  it('supports independent editing of all 8 shot types, rebound/rush, rink clicks, and never refetches on slot select alone', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(async (input) => {
      if (input === '/health') return jsonResponse({ status: 'ok' })
      return jsonResponse({ xg: 0.15 })
    })

    render(<App />)
    await screen.findByTestId('prediction-percent')
    await user.click(screen.getByRole('button', { name: /compare shots/i }))
    await screen.findByTestId('prediction-percent-b')

    const callsBeforeSlotSelect = getPredictCalls(fetchMock).length
    await user.click(screen.getByRole('button', { name: /^shot b$/i }))
    await user.click(screen.getByRole('button', { name: /^shot a$/i }))
    await user.click(screen.getByRole('button', { name: /^shot b$/i }))
    expect(getPredictCalls(fetchMock)).toHaveLength(callsBeforeSlotSelect)

    // All 8 shot types available
    const select = screen.getByLabelText(/shot type/i) as HTMLSelectElement
    expect(new Set(Array.from(select.options).map((o) => o.value))).toEqual(
      new Set(SHOT_TYPES),
    )

    // Edit B context & rink click -> only B changes
    await user.selectOptions(select, 'WRAP')
    await user.click(screen.getByRole('switch', { name: /off the rush/i }))
    const svg = screen.getByTestId('offensive-zone-rink') as unknown as SVGSVGElement
    stubSvgCtm(svg)
    fireEvent.click(svg, { clientX: 60, clientY: -10 })

    expect(screen.getByTestId('metric-location-a')).toHaveTextContent('(69.0, 0.0)')
    expect(screen.getByTestId('metric-type-a')).toHaveTextContent('Wrist Shot')
    expect(screen.getByTestId('metric-rush-a')).toHaveTextContent('No')

    expect(screen.getByTestId('metric-location-b')).toHaveTextContent('(60.0, 10.0)')
    expect(screen.getByTestId('metric-type-b')).toHaveTextContent('Wraparound')
    expect(screen.getByTestId('metric-rush-b')).toHaveTextContent('Yes')
  })

  it('shows independent error/retry with no stale delta, and transitions failed B re-enable to loading', async () => {
    const user = userEvent.setup()
    let failB = true
    const deferredBResolvers: Array<(res: Response) => void> = []
    let deferNextB = false

    fetchMock.mockImplementation((input, init) => {
      if (input === '/health') return Promise.resolve(jsonResponse({ status: 'ok' }))
      const body = parseBody(init)
      // B starts at Low Slot (distance 10)
      if (body.shotDistance === 10) {
        if (failB) {
          return Promise.reject(new TypeError('Failed to fetch'))
        }
        if (deferNextB) {
          return new Promise<Response>((resolve) => {
            deferredBResolvers.push(resolve)
          })
        }
        return Promise.resolve(jsonResponse({ xg: 0.25 }))
      }
      return Promise.resolve(jsonResponse({ xg: 0.1 }))
    })

    render(<App />)
    await screen.findByTestId('prediction-percent')
    await user.click(screen.getByRole('button', { name: /compare shots/i }))

    expect(await screen.findByTestId('prediction-percent-a')).toHaveTextContent('10.0%')
    expect(await screen.findByTestId('prediction-error-b')).toBeInTheDocument()
    expect(screen.queryByTestId('prediction-percent-b')).not.toBeInTheDocument()
    expect(screen.getByTestId('compare-delta')).toHaveTextContent(
      /once both live predictions succeed/i,
    )
    expect(screen.getByTestId('compare-bar-value-a')).toHaveTextContent('10.0%')
    expect(screen.getByTestId('compare-bar-value-b')).toHaveTextContent('Unavailable')
    expect(screen.getByText('API Unreachable')).toBeInTheDocument()

    // Switch to Single Shot and back while B failed -> B transitions immediately to loading & refetches
    failB = false
    deferNextB = true
    await user.click(screen.getByRole('button', { name: /single shot/i }))
    await user.click(screen.getByRole('button', { name: /compare shots/i }))
    expect(screen.getByTestId('prediction-loading-b')).toBeInTheDocument()
    expect(screen.queryByTestId('prediction-error-b')).not.toBeInTheDocument()
    expect(screen.getByTestId('prediction-percent-a')).toHaveTextContent('10.0%')
    expect(screen.getByTestId('compare-delta')).toHaveTextContent(
      /once both live predictions succeed/i,
    )

    // Resolve B -> both succeed and delta displays
    deferredBResolvers[0]?.(jsonResponse({ xg: 0.25 }))
    expect(await screen.findByTestId('prediction-percent-b')).toHaveTextContent('25.0%')
    expect(screen.getByTestId('compare-delta')).toHaveTextContent(
      'Shot B higher by 15.0 pp',
    )
    expect(screen.getByText('API Online')).toBeInTheDocument()

    // Verify independent Retry Shot A refetches only A
    const callsBeforeRetry = getPredictCalls(fetchMock).length
    failB = false
    // Trigger 422 on A only via Low Wing
    fetchMock.mockImplementationOnce(async () =>
      jsonResponse({ detail: 'Bad angle' }, 422),
    )
    await user.click(screen.getByRole('button', { name: /low wing/i }))
    expect(await screen.findByTestId('prediction-error-a')).toHaveTextContent(
      /Bad angle/,
    )
    expect(screen.getByTestId('prediction-percent-b')).toHaveTextContent('25.0%')
    expect(screen.getByText('API Online')).toBeInTheDocument()
    expect(screen.getByTestId('compare-delta')).toHaveTextContent(
      /once both live predictions succeed/i,
    )

    await user.click(screen.getByTestId('retry-a'))
    expect(await screen.findByTestId('prediction-percent-a')).toHaveTextContent('10.0%')
    expect(getPredictCalls(fetchMock).length).toBe(callsBeforeRetry + 2)
  })

  it('aborts in-flight requests on swap, reset, and mode switch leaving compare with zero stale xG', async () => {
    const user = userEvent.setup()
    const resolvers: Array<{
      body: ReturnType<typeof parseBody>
      signal?: AbortSignal | null
      resolve: (res: Response) => void
    }> = []

    fetchMock.mockImplementation((input, init) => {
      if (input === '/health') return Promise.resolve(jsonResponse({ status: 'ok' }))
      return new Promise<Response>((resolve) => {
        resolvers.push({
          body: parseBody(init),
          signal: init?.signal,
          resolve,
        })
      })
    })

    render(<App />)
    await waitFor(() => expect(resolvers).toHaveLength(1))
    resolvers[0]?.resolve(jsonResponse({ xg: 0.12 }))
    expect(await screen.findByTestId('prediction-percent')).toHaveTextContent('12.0%')

    // Enter Compare mode -> B starts in-flight
    await user.click(screen.getByRole('button', { name: /compare shots/i }))
    await waitFor(() => expect(resolvers).toHaveLength(2))

    // Leaving Compare while B is in-flight aborts B
    await user.click(screen.getByRole('button', { name: /single shot/i }))
    expect(resolvers[1]?.signal?.aborted).toBe(true)

    // Re-enter Compare -> fresh B request dispatched
    await user.click(screen.getByRole('button', { name: /compare shots/i }))
    await waitFor(() => expect(resolvers).toHaveLength(3))
    resolvers[2]?.resolve(jsonResponse({ xg: 0.28 }))
    expect(await screen.findByTestId('prediction-percent-b')).toHaveTextContent('28.0%')
    expect(screen.getByTestId('compare-delta')).toHaveTextContent(
      'Shot B higher by 16.0 pp',
    )

    // Swap A <-> B -> immediately hides stale xG & delta and refetches both
    await user.click(screen.getByRole('button', { name: /swap a/i }))
    expect(screen.getByTestId('prediction-loading-a')).toBeInTheDocument()
    expect(screen.getByTestId('prediction-loading-b')).toBeInTheDocument()
    expect(screen.queryByTestId('prediction-percent-a')).not.toBeInTheDocument()
    expect(screen.queryByTestId('prediction-percent-b')).not.toBeInTheDocument()
    expect(screen.getByTestId('compare-delta')).toHaveTextContent(
      /once both live predictions succeed/i,
    )
    expect(screen.getByTestId('metric-location-a')).toHaveTextContent('(79.0, 0.0)')
    expect(screen.getByTestId('metric-location-b')).toHaveTextContent('(69.0, 0.0)')

    await waitFor(() => expect(resolvers).toHaveLength(5))
    resolvers[3]?.resolve(jsonResponse({ xg: 0.28 }))
    resolvers[4]?.resolve(jsonResponse({ xg: 0.12 }))
    expect(await screen.findByTestId('compare-delta')).toHaveTextContent(
      'Shot A higher by 16.0 pp',
    )

    // Reset -> restores defaults, selects A, and refetches both
    await user.click(screen.getByRole('button', { name: /^shot b$/i }))
    await user.click(screen.getByRole('button', { name: /^reset$/i }))
    expect(screen.getByRole('button', { name: /^shot a$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByTestId('metric-location-a')).toHaveTextContent('(69.0, 0.0)')
    expect(screen.getByTestId('metric-location-b')).toHaveTextContent('(79.0, 0.0)')
    await waitFor(() => expect(resolvers).toHaveLength(7))
  })

  it('formats exact ties, tiny <0.1 pp deltas, and displays coincident markers honestly', async () => {
    const user = userEvent.setup()
    let mode: 'tie' | 'tiny' = 'tie'

    fetchMock.mockImplementation(async (input, init) => {
      if (input === '/health') return jsonResponse({ status: 'ok' })
      const body = parseBody(init)
      if (mode === 'tie') return jsonResponse({ xg: 0.15 })
      return jsonResponse({ xg: body.shotRebound === 1 ? 0.1502 : 0.15 })
    })

    render(<App />)
    await screen.findByTestId('prediction-percent')
    await user.click(screen.getByRole('button', { name: /compare shots/i }))
    expect(await screen.findByTestId('compare-delta')).toHaveTextContent(
      'Tie · 0.0 pp',
    )

    // Place Shot B on Shot A's exact coordinates (High Slot 69, 0)
    await user.click(screen.getByRole('button', { name: /^shot b$/i }))
    await user.click(screen.getByRole('button', { name: /high slot/i }))
    expect(screen.getByTestId('coincident-indicator')).toBeInTheDocument()
    expect(screen.getByTestId('shot-marker-a')).toHaveAttribute(
      'transform',
      'translate(69 0)',
    )
    expect(screen.getByTestId('shot-marker-b')).toHaveAttribute(
      'transform',
      'translate(69 0)',
    )

    // Non-tie difference < 0.05 pp prints "< 0.1 pp" rather than "0.0 pp"
    mode = 'tiny'
    await user.click(screen.getByRole('switch', { name: /rebound/i }))
    expect(await screen.findByTestId('compare-delta')).toHaveTextContent(
      'Shot B higher by < 0.1 pp',
    )
  })
})
