import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App.tsx'
import { ERROR_OUTSIDE_BOARDS } from './lib/geometry.ts'
import { SHOT_TYPES } from './types/shot.ts'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function getPredictCalls(mock: ReturnType<typeof vi.fn<typeof fetch>>) {
  return mock.mock.calls.filter(([url]) => url === '/predict')
}

describe('App', () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  it('requests live /predict on load, displays xG, and credits MoneyPuck', async () => {
    fetchMock.mockImplementation(async (input) => {
      if (input === '/health') return jsonResponse({ status: 'ok' })
      return jsonResponse({ xg: 0.1234 })
    })

    render(<App />)

    expect(screen.getByTestId('prediction-loading')).toBeInTheDocument()
    expect(await screen.findByTestId('prediction-percent')).toHaveTextContent('12.3%')
    expect(screen.getByTestId('prediction-raw')).toHaveTextContent('0.1234 xG')
    expect(screen.getByText('API Online')).toBeInTheDocument()

    const predictCalls = getPredictCalls(fetchMock)
    expect(predictCalls).toHaveLength(1)
    const body = JSON.parse(String(predictCalls[0]?.[1]?.body))
    expect(body).toEqual({
      shotDistance: 20,
      shotAngle: 0,
      shotRebound: 0,
      shotRush: 0,
      shotType: 'WRIST',
    })

    // Attribution & probability definition
    expect(screen.getByRole('link', { name: /moneypuck\.com/i })).toHaveAttribute(
      'href',
      'https://moneypuck.com/data.htm',
    )
    expect(screen.getAllByText(/unblocked attempt/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/goalie in net/i).length).toBeGreaterThan(0)
  })

  it('lists all 8 verified shot types and updates POST /predict payload on toggles', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(async (input) => {
      if (input === '/health') return jsonResponse({ status: 'ok' })
      return jsonResponse({ xg: 0.085 })
    })

    render(<App />)
    await screen.findByTestId('prediction-percent')

    const select = screen.getByLabelText(/shot type/i) as HTMLSelectElement
    const optionValues = Array.from(select.options).map((opt) => opt.value)
    expect(new Set(optionValues)).toEqual(new Set(SHOT_TYPES))

    await user.selectOptions(select, 'SLAP')
    await waitFor(() => {
      const last = getPredictCalls(fetchMock).at(-1)
      expect(JSON.parse(String(last?.[1]?.body))).toMatchObject({ shotType: 'SLAP' })
    })

    await user.click(screen.getByRole('switch', { name: /rebound/i }))
    await waitFor(() => {
      const last = getPredictCalls(fetchMock).at(-1)
      expect(JSON.parse(String(last?.[1]?.body))).toMatchObject({
        shotType: 'SLAP',
        shotRebound: 1,
        shotRush: 0,
      })
    })

    await user.click(screen.getByRole('switch', { name: /off the rush/i }))
    await waitFor(() => {
      const last = getPredictCalls(fetchMock).at(-1)
      expect(JSON.parse(String(last?.[1]?.body))).toMatchObject({
        shotType: 'SLAP',
        shotRebound: 1,
        shotRush: 1,
      })
    })
  })

  it('sends identical distance and angle for symmetric left/right dot presets', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(async (input) => {
      if (input === '/health') return jsonResponse({ status: 'ok' })
      return jsonResponse({ xg: 0.071 })
    })

    render(<App />)
    await screen.findByTestId('prediction-percent')

    await user.click(screen.getByRole('button', { name: /left dot/i }))
    await waitFor(() => {
      expect(getPredictCalls(fetchMock).length).toBeGreaterThanOrEqual(2)
    })
    const leftBody = JSON.parse(String(getPredictCalls(fetchMock).at(-1)?.[1]?.body))

    await user.click(screen.getByRole('button', { name: /right dot/i }))
    await waitFor(() => {
      expect(getPredictCalls(fetchMock).length).toBeGreaterThanOrEqual(3)
    })
    const rightBody = JSON.parse(String(getPredictCalls(fetchMock).at(-1)?.[1]?.body))

    expect(rightBody.shotDistance).toBeCloseTo(leftBody.shotDistance, 6)
    expect(rightBody.shotAngle).toBeCloseTo(leftBody.shotAngle, 6)
  })

  it('aborts superseded in-flight requests so stale responses cannot overwrite', async () => {
    const user = userEvent.setup()
    const resolvers: Array<(res: Response) => void> = []
    const signals: Array<AbortSignal | null | undefined> = []

    fetchMock.mockImplementation((input, init) => {
      if (input === '/health') return Promise.resolve(jsonResponse({ status: 'ok' }))
      signals.push(init?.signal)
      return new Promise<Response>((resolve) => {
        resolvers.push(resolve)
      })
    })

    render(<App />)
    await waitFor(() => expect(resolvers).toHaveLength(1))

    await user.click(screen.getByRole('button', { name: /low slot/i }))
    await waitFor(() => expect(resolvers).toHaveLength(2))
    expect(signals[0]?.aborted).toBe(true)

    // Resolve newest first, then stale first
    resolvers[1]?.(jsonResponse({ xg: 0.25 }))
    expect(await screen.findByTestId('prediction-percent')).toHaveTextContent('25.0%')

    resolvers[0]?.(jsonResponse({ xg: 0.05 }))
    await waitFor(() => {
      expect(screen.getByTestId('prediction-percent')).toHaveTextContent('25.0%')
    })
  })

  it('shows real error state with no simulated xG and retries successfully', async () => {
    const user = userEvent.setup()
    let fail = true

    fetchMock.mockImplementation(async (input) => {
      if (input === '/health') {
        return fail ? Promise.reject(new TypeError('offline')) : jsonResponse({ status: 'ok' })
      }
      if (fail) return Promise.reject(new TypeError('Failed to fetch'))
      return jsonResponse({ xg: 0.165 })
    })

    render(<App />)

    expect(await screen.findByTestId('prediction-error')).toBeInTheDocument()
    expect(screen.queryByTestId('prediction-percent')).not.toBeInTheDocument()
    expect(screen.getByText('API Unreachable')).toBeInTheDocument()

    fail = false
    await user.click(screen.getByRole('button', { name: /retry/i }))

    expect(await screen.findByTestId('prediction-percent')).toHaveTextContent('16.5%')
    expect(screen.getByText('API Online')).toBeInTheDocument()
  })

  it('switches status from API Online to API Unreachable on network or 502/503/504 failure, but not on 422', async () => {
    const user = userEvent.setup()
    let mode: 'ok' | 'network' | '502' | '503' | '504' | '422' = 'ok'

    fetchMock.mockImplementation(async (input) => {
      if (input === '/health') return jsonResponse({ status: 'ok' })
      if (mode === 'ok') return jsonResponse({ xg: 0.14 })
      if (mode === 'network') return Promise.reject(new TypeError('Failed to fetch'))
      if (mode === '422') return jsonResponse({ detail: 'Invalid shot input' }, 422)
      return jsonResponse({}, Number(mode))
    })

    render(<App />)
    expect(await screen.findByTestId('prediction-percent')).toHaveTextContent('14.0%')
    expect(screen.getByText('API Online')).toBeInTheDocument()

    // 422 validation error keeps API Online
    mode = '422'
    await user.click(screen.getByRole('button', { name: /low slot/i }))
    expect(await screen.findByTestId('prediction-error')).toHaveTextContent(
      /Invalid shot input/,
    )
    expect(screen.getByText('API Online')).toBeInTheDocument()

    // Network failure flips badge to API Unreachable
    mode = 'network'
    await user.click(screen.getByRole('button', { name: /left dot/i }))
    expect(await screen.findByTestId('prediction-error')).toBeInTheDocument()
    expect(screen.getByText('API Unreachable')).toBeInTheDocument()

    // Recovery flips badge back to API Online
    mode = 'ok'
    await user.click(screen.getByRole('button', { name: /retry/i }))
    expect(await screen.findByTestId('prediction-percent')).toHaveTextContent('14.0%')
    expect(screen.getByText('API Online')).toBeInTheDocument()

    // Vite proxy 502/503/504 flip badge to API Unreachable
    const proxyPresets: Array<{ status: '502' | '503' | '504'; label: RegExp }> = [
      { status: '502', label: /right dot/i },
      { status: '503', label: /point/i },
      { status: '504', label: /low wing/i },
    ]
    for (const { status, label } of proxyPresets) {
      mode = status
      await user.click(screen.getByRole('button', { name: label }))
      expect(await screen.findByTestId('prediction-error')).toBeInTheDocument()
      expect(screen.getByText('API Unreachable')).toBeInTheDocument()

      mode = 'ok'
      await user.click(screen.getByRole('button', { name: /retry/i }))
      expect(await screen.findByTestId('prediction-percent')).toHaveTextContent('14.0%')
      expect(screen.getByText('API Online')).toBeInTheDocument()
    }
  })

  it('rejects manual coordinates outside rounded boards and accepts valid sharp angles', async () => {
    fetchMock.mockImplementation(async (input) => {
      if (input === '/health') return jsonResponse({ status: 'ok' })
      return jsonResponse({ xg: 0.042 })
    })

    render(<App />)
    await screen.findByTestId('prediction-percent')
    const initialCalls = getPredictCalls(fetchMock).length

    const xInput = screen.getByLabelText(/shot x coordinate/i)
    const yInput = screen.getByLabelText(/shot y coordinate/i)
    const applyButton = screen.getByRole('button', { name: /^apply$/i })

    // Reject upper corner (86.2, 40.9)
    fireEvent.change(xInput, { target: { value: '86.2' } })
    fireEvent.change(yInput, { target: { value: '40.9' } })
    fireEvent.click(applyButton)
    expect(screen.getByRole('alert')).toHaveTextContent(ERROR_OUTSIDE_BOARDS)
    expect(getPredictCalls(fetchMock)).toHaveLength(initialCalls)

    // Reject lower corner (86.2, -40.9)
    fireEvent.change(xInput, { target: { value: '86.2' } })
    fireEvent.change(yInput, { target: { value: '-40.9' } })
    fireEvent.click(applyButton)
    expect(screen.getByRole('alert')).toHaveTextContent(ERROR_OUTSIDE_BOARDS)
    expect(getPredictCalls(fetchMock)).toHaveLength(initialCalls)

    // Accept valid sharp-angle boundary point (89, 36.7)
    fireEvent.change(xInput, { target: { value: '89' } })
    fireEvent.change(yInput, { target: { value: '36.7' } })
    fireEvent.click(applyButton)
    await waitFor(() => {
      expect(getPredictCalls(fetchMock)).toHaveLength(initialCalls + 1)
    })
    const body = JSON.parse(
      String(getPredictCalls(fetchMock).at(-1)?.[1]?.body),
    )
    expect(body).toMatchObject({ shotDistance: 36.7, shotAngle: 90 })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('commits manual coordinates atomically on Apply or Enter without blur submit', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(async (input) => {
      if (input === '/health') return jsonResponse({ status: 'ok' })
      return jsonResponse({ xg: 0.065 })
    })

    render(<App />)
    await screen.findByTestId('prediction-percent')

    // Start from (68.3, -21.4)
    fireEvent.change(screen.getByLabelText(/shot x coordinate/i), {
      target: { value: '68.3' },
    })
    fireEvent.change(screen.getByLabelText(/shot y coordinate/i), {
      target: { value: '-21.4' },
    })
    await user.click(screen.getByRole('button', { name: /^apply$/i }))
    await waitFor(() => {
      expect(getPredictCalls(fetchMock)).toHaveLength(2)
    })

    // Editing X and tabbing to Y must not commit (86.2, -21.4), remount, or fetch
    const xInput = screen.getByLabelText(/shot x coordinate/i)
    const yInput = screen.getByLabelText(/shot y coordinate/i)
    await user.clear(xInput)
    await user.type(xInput, '86.2')
    await user.tab()

    expect(yInput).toHaveFocus()
    expect(xInput).toHaveValue(86.2)
    expect(yInput).toHaveValue(-21.4)
    expect(getPredictCalls(fetchMock)).toHaveLength(2)

    // Submitting (86.2, 40.9) via Apply rejects atomically with no new fetch
    await user.clear(yInput)
    await user.type(yInput, '40.9')
    await user.click(screen.getByRole('button', { name: /^apply$/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(ERROR_OUTSIDE_BOARDS)
    expect(getPredictCalls(fetchMock)).toHaveLength(2)

    // Valid edit + Enter commits both coordinates in a single POST /predict
    await user.clear(xInput)
    await user.type(xInput, '88.5')
    await user.tab()
    expect(yInput).toHaveFocus()
    expect(getPredictCalls(fetchMock)).toHaveLength(2)

    await user.clear(yInput)
    await user.type(yInput, '36.7')
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(getPredictCalls(fetchMock)).toHaveLength(3)
    })
    const body = JSON.parse(
      String(getPredictCalls(fetchMock).at(-1)?.[1]?.body),
    )
    expect(body.shotDistance).toBeCloseTo(Math.hypot(0.5, 36.7), 6)
    expect(body.shotAngle).toBeCloseTo(
      (Math.atan2(36.7, 0.5) * 180) / Math.PI,
      6,
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('clears a stale rink alert when a valid point is selected from any control', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(async (input) => {
      if (input === '/health') return jsonResponse({ status: 'ok' })
      return jsonResponse({ xg: 0.11 })
    })

    render(<App />)
    await screen.findByTestId('prediction-percent')

    const svg = screen.getByTestId('offensive-zone-rink') as unknown as SVGSVGElement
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

    // 1. Trigger rink error, clear via preset, return to (69, 0) without resurrecting
    fireEvent.click(svg, { clientX: 86.2, clientY: -40.9 })
    expect(screen.getByTestId('rink-error')).toHaveTextContent(ERROR_OUTSIDE_BOARDS)

    await user.click(screen.getByRole('button', { name: /low slot/i }))
    expect(screen.queryByTestId('rink-error')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /high slot/i }))
    expect(screen.queryByTestId('rink-error')).not.toBeInTheDocument()

    // 2. Trigger rink error, clear via manual Apply submit
    fireEvent.click(svg, { clientX: 86.2, clientY: 40.9 })
    expect(screen.getByTestId('rink-error')).toHaveTextContent(ERROR_OUTSIDE_BOARDS)

    const xInput = screen.getByLabelText(/shot x coordinate/i)
    await user.clear(xInput)
    await user.type(xInput, '74')
    await user.click(screen.getByRole('button', { name: /^apply$/i }))
    expect(screen.queryByTestId('rink-error')).not.toBeInTheDocument()

    // 3. Trigger rink error, clear by re-selecting High Slot at the same coordinates
    await user.click(screen.getByRole('button', { name: /high slot/i }))
    fireEvent.click(svg, { clientX: 86.2, clientY: -40.9 })
    expect(screen.getByTestId('rink-error')).toHaveTextContent(ERROR_OUTSIDE_BOARDS)

    await user.click(screen.getByRole('button', { name: /high slot/i }))
    expect(screen.queryByTestId('rink-error')).not.toBeInTheDocument()
  })
})
