import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../App.tsx'
import type {
  HistoricalBinsResponse,
  HistoricalMetadataResponse,
  HistoricalSummaryResponse,
} from '../../types/historical.ts'

const MOCK_METADATA: HistoricalMetadataResponse = {
  seasons: [
    {
      season: 2023,
      row_count: 122472,
      regular_games: 1312,
      playoff_games: 88,
      regular_attempts: 114783,
      playoff_attempts: 7689,
    },
    {
      season: 2024,
      row_count: 119870,
      regular_games: 1312,
      playoff_games: 86,
      regular_attempts: 112152,
      playoff_attempts: 7718,
    },
    {
      season: 2025,
      row_count: 119271,
      regular_games: 1312,
      playoff_games: 82,
      regular_attempts: 112011,
      playoff_attempts: 7260,
    },
  ],
  teams: [
    { team_code: 'DET', seasons: [2023, 2024, 2025], row_count: 10365 },
    { team_code: 'TOR', seasons: [2023, 2024, 2025], row_count: 11319 },
    { team_code: 'CAR', seasons: [2023, 2024, 2025], row_count: 12000 },
  ],
  shot_types: [
    { shot_type: 'WRIST', row_count: 8000 },
    { shot_type: 'SLAP', row_count: 3000 },
  ],
  events: [
    { event: 'SHOT', row_count: 7000 },
    { event: 'MISS', row_count: 3500 },
    { event: 'GOAL', row_count: 700 },
  ],
  empty_net_options: ['include', 'all', 'exclude', 'only'],
  playoff_options: ['all', 'regular', 'playoff'],
  zone_options: ['all', 'interactive_oz', 'outside_oz', 'behind_goal', 'outside_interactive'],
  players: [
    {
      player_id: 8478427,
      display_name: 'Sebastian Aho',
      aliases: ['Sebastian Aho'],
      teams: ['CAR'],
      seasons: [2023, 2024, 2025],
      shooter_attempts: 1142,
      shooter_goals: 108,
    },
    {
      player_id: 8480222,
      display_name: 'Sebastian Aho',
      aliases: ['Sebastian Aho'],
      teams: ['NYI'],
      seasons: [2023],
      shooter_attempts: 77,
      shooter_goals: 2,
    },
    {
      player_id: 8480012,
      display_name: 'Elias Pettersson',
      aliases: ['Elias Pettersson'],
      teams: ['VAN'],
      seasons: [2023, 2024, 2025],
      shooter_attempts: 748,
      shooter_goals: 65,
    },
    {
      player_id: 8483678,
      display_name: 'Elias Pettersson',
      aliases: ['Elias Pettersson'],
      teams: ['VAN'],
      seasons: [2024, 2025],
      shooter_attempts: 127,
      shooter_goals: 4,
    },
  ],
  players_scoped_to_filters: false,
  all_shooters_count: 4,
  total_rows: 361613,
  xg_source: 'MoneyPuck xGoal',
  attribution: 'MoneyPuck.com — noncommercial use with attribution',
  schema_version: '1',
}

function makeSummary(
  attempts: number,
  goals: number,
  sog: number,
  xgSum: number,
): HistoricalSummaryResponse {
  return {
    attempts,
    goals,
    shots_on_goal: sog,
    saved_shots: sog - goals,
    misses: attempts - sog,
    empty_net_attempts: 0,
    empty_net_goals: 0,
    regular_attempts: attempts,
    playoff_attempts: 0,
    shooting_pct_on_attempts: attempts > 0 ? goals / attempts : null,
    shooting_pct_on_attempts_label: 'Goals / Unblocked Attempts (GOAL + SHOT + MISS)',
    shooting_pct_on_sog: sog > 0 ? goals / sog : null,
    shooting_pct_on_sog_label: 'Goals / Shots on Goal (GOAL + SHOT)',
    moneypuck_xg_count: attempts,
    moneypuck_xg_sum: attempts > 0 ? xgSum : null,
    moneypuck_xg_mean: attempts > 0 ? xgSum / attempts : null,
    goals_minus_xg: attempts > 0 ? goals - xgSum : null,
    xg_source: 'MoneyPuck xGoal',
    zone_counts: {
      interactive_oz: attempts,
      outside_oz: 0,
      behind_goal: 0,
      rounded_corner: 0,
      outside_boards: 0,
      too_close: 0,
    },
    by_shot_type: [],
  }
}

const DET_BINS: HistoricalBinsResponse = {
  bin_size_ft: 4,
  total_attempts: 10365,
  total_goals: 747,
  bounds: { x_min: 0, x_max: 100, y_min: -43, y_max: 43 },
  bins: [
    {
      x0: 68,
      y0: -4,
      x1: 72,
      y1: 0,
      cx: 70,
      cy: -2,
      attempts: 500,
      goals: 45,
      shots_on_goal: 350,
      misses: 150,
      moneypuck_xg_count: 500,
      moneypuck_xg_sum: 40,
      moneypuck_xg_mean: 0.08,
      outside_interactive_attempts: 0,
    },
    {
      // Missing xG bin must render distinctly, never as 0%
      x0: 100,
      y0: 40,
      x1: 104,
      y1: 44,
      cx: 102,
      cy: 42,
      attempts: 12,
      goals: 0,
      shots_on_goal: 8,
      misses: 4,
      moneypuck_xg_count: 0,
      moneypuck_xg_sum: 0,
      moneypuck_xg_mean: null,
      outside_interactive_attempts: 12,
    },
  ],
  clamped: false,
  xg_source: 'MoneyPuck xGoal',
}

const TOR_BINS: HistoricalBinsResponse = {
  bin_size_ft: 4,
  total_attempts: 11319,
  total_goals: 865,
  bounds: { x_min: 0, x_max: 99, y_min: -42, y_max: 42 },
  bins: [
    {
      x0: 72,
      y0: -4,
      x1: 76,
      y1: 0,
      cx: 74,
      cy: -2,
      attempts: 620,
      goals: 60,
      shots_on_goal: 440,
      misses: 180,
      moneypuck_xg_count: 620,
      moneypuck_xg_sum: 62,
      moneypuck_xg_mean: 0.1,
      outside_interactive_attempts: 0,
    },
  ],
  clamped: false,
  xg_source: 'MoneyPuck xGoal',
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('Historical Shots Compare view', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults to DET vs TOR, never inherits Explore outcome filter, shares viewBox/scales, and handles missing xG bins', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/health')) return jsonResponse({ status: 'ok' })
      if (url.startsWith('/predict')) return jsonResponse({ xg: 0.15 })
      if (url.startsWith('/historical/metadata')) return jsonResponse(MOCK_METADATA)
      if (url.startsWith('/historical/summary')) {
        if (url.includes('team=DET')) return jsonResponse(makeSummary(10365, 747, 6930, 754.93))
        if (url.includes('team=TOR')) return jsonResponse(makeSummary(11319, 865, 7656, 846.24))
        return jsonResponse(makeSummary(361613, 25566, 240736, 26067.88))
      }
      if (url.startsWith('/historical/bins')) {
        if (url.includes('team=DET')) return jsonResponse(DET_BINS)
        if (url.includes('team=TOR')) return jsonResponse(TOR_BINS)
        return jsonResponse(DET_BINS)
      }
      if (url.startsWith('/historical/shots')) {
        return jsonResponse({
          items: [],
          page: 1,
          page_size: 50,
          total_count: 361613,
          total_pages: 7233,
          sort: 'chronological',
          xg_source: 'MoneyPuck xGoal',
        })
      }
      return jsonResponse({ detail: 'Not found' }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)

    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Historical Shots' }))

    // Set Explore Outcome filter to GOAL before switching to Compare
    const outcomeSelect = await screen.findByLabelText('Outcome')
    await user.selectOptions(outcomeSelect, 'GOAL')

    await user.click(screen.getByRole('button', { name: 'Compare' }))
    expect(await screen.findByTestId('historical-compare-view')).toBeInTheDocument()
    expect(screen.getByTestId('compare-no-outcome-note')).toHaveTextContent(/never inherited/i)

    // Verify Compare requests NEVER included event=GOAL
    const compareCalls = fetchMock.mock.calls
      .map((c) => String(c[0]))
      .filter((u) => u.includes('team=DET') || u.includes('team=TOR'))
    expect(compareCalls.length).toBeGreaterThanOrEqual(4)
    for (const url of compareCalls) {
      expect(url).not.toContain('event=GOAL')
    }

    // All 8 metrics present with percentage-point diff & direction
    await waitFor(() =>
      expect(screen.getByTestId('compare-row-attempts')).toHaveTextContent('10,365'),
    )
    expect(screen.getByTestId('compare-row-attempts')).toHaveTextContent('11,319')
    expect(screen.getByTestId('compare-row-attempts')).toHaveTextContent('-954 (B higher)')
    expect(screen.getByTestId('compare-row-sh_sog')).toHaveTextContent('pp')
    expect(screen.getByTestId('compare-row-sh_att')).toHaveTextContent('pp')
    expect(screen.getByTestId('compare-row-xg_sum')).toHaveTextContent('754.93')
    expect(screen.getByTestId('compare-row-xg_per_att')).toHaveTextContent('pp')
    expect(screen.getByTestId('compare-row-gax')).toHaveTextContent('-7.93')

    // Identical shared viewBox covering x=100..104 on both maps
    const svgA = screen.getByTestId('compare-svg-a')
    const svgB = screen.getByTestId('compare-svg-b')
    expect(svgA.getAttribute('viewBox')).toBe(svgB.getAttribute('viewBox'))
    expect(svgA).toHaveAttribute('data-shared-scale', 'ready')
    expect(svgB).toHaveAttribute('data-shared-scale', 'ready')
    const vbParts = (svgA.getAttribute('viewBox') ?? '').split(' ').map(Number)
    expect(vbParts[0] + vbParts[2]).toBeGreaterThanOrEqual(104)

    // Verify compact side-by-side summary cards render real values
    const cardA = screen.getByTestId('compare-summary-card-a')
    const cardB = screen.getByTestId('compare-summary-card-b')
    expect(cardA).toHaveTextContent('10,365')
    expect(cardA).toHaveTextContent('747')
    expect(cardB).toHaveTextContent('11,319')
    expect(cardB).toHaveTextContent('865')

    // Select a DET bin, then switch metric to Avg MoneyPuck xG / Attempt:
    // inspector clears stale selection & missing-xG bin is flagged honestly
    const binsA = screen.getAllByTestId('compare-bin-a')
    await user.click(binsA[0])
    expect(screen.getByTestId('compare-bin-inspector')).toHaveTextContent('500 att')

    await user.click(screen.getByRole('button', { name: 'Avg MoneyPuck xG / Attempt' }))
    expect(screen.getByTestId('compare-bin-inspector')).not.toHaveTextContent('500 att')
    expect(screen.getByTestId('compare-shared-legend')).toHaveTextContent('0.0% → 10.0%')
    const updatedBinsA = screen.getAllByTestId('compare-bin-a')
    expect(updatedBinsA[1]).toHaveAttribute('data-missing-xg', 'true')

    // Regression A -> B -> A: Reset returns to default DET vs TOR volume key;
    // the old selected 500-att bin must NOT resurrect!
    await user.click(screen.getByRole('button', { name: 'Reset' }))
    expect(screen.getByTestId('compare-bin-inspector')).not.toHaveTextContent('500 att')
    expect(screen.getByTestId('compare-bin-inspector')).toHaveTextContent(/Hover, focus, or tap any bin/i)

    // Switching back to Explore preserves GOAL filter without extra refetch
    const exploreCallsBefore = fetchMock.mock.calls.length
    await user.click(screen.getByRole('button', { name: 'Explore' }))
    expect(screen.getByLabelText('Outcome')).toHaveValue('GOAL')
    expect(fetchMock.mock.calls.length).toBe(exploreCallsBefore)
  })

  it('displays No matching attempts instead of 1 -> 0 when both sides are empty in volume mode', async () => {
    const emptyBins: HistoricalBinsResponse = {
      bin_size_ft: 4,
      total_attempts: 0,
      total_goals: 0,
      bounds: null,
      bins: [],
      clamped: false,
      xg_source: 'MoneyPuck xGoal',
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/health')) return jsonResponse({ status: 'ok' })
      if (url.startsWith('/predict')) return jsonResponse({ xg: 0.15 })
      if (url.startsWith('/historical/metadata')) return jsonResponse(MOCK_METADATA)
      if (url.startsWith('/historical/summary')) return jsonResponse(makeSummary(0, 0, 0, 0))
      if (url.startsWith('/historical/bins')) return jsonResponse(emptyBins)
      if (url.startsWith('/historical/shots')) {
        return jsonResponse({
          items: [],
          page: 1,
          page_size: 50,
          total_count: 0,
          total_pages: 0,
          sort: 'chronological',
          xg_source: 'MoneyPuck xGoal',
        })
      }
      return jsonResponse({ detail: 'Not found' }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)

    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Historical Shots' }))
    await user.click(screen.getByRole('button', { name: 'Compare' }))

    await waitFor(() =>
      expect(screen.getByTestId('compare-shared-legend')).toHaveTextContent('No matching attempts'),
    )
    expect(screen.getByTestId('compare-shared-legend')).not.toHaveTextContent('1 → 0')
  })

  it('starts Player mode blank, disambiguates duplicate IDs, flags low/empty samples, and blocks comparability while loading', async () => {
    const deferredSideB: { resolve: ((res: Response) => void) | null } = {
      resolve: null,
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/health')) return jsonResponse({ status: 'ok' })
      if (url.startsWith('/predict')) return jsonResponse({ xg: 0.15 })
      if (url.startsWith('/historical/metadata')) return jsonResponse(MOCK_METADATA)
      if (url.startsWith('/historical/summary')) {
        if (url.includes('shooter_id=8478427')) return jsonResponse(makeSummary(15, 2, 10, 1.4))
        if (url.includes('shooter_id=8480222')) {
          return new Promise<Response>((resolve) => {
            deferredSideB.resolve = resolve
          })
        }
        return jsonResponse(makeSummary(10365, 747, 6930, 754.93))
      }
      if (url.startsWith('/historical/bins')) {
        return jsonResponse({ ...DET_BINS, total_attempts: 15, bins: [DET_BINS.bins[0]] })
      }
      if (url.startsWith('/historical/shots')) {
        return jsonResponse({
          items: [],
          page: 1,
          page_size: 50,
          total_count: 100,
          total_pages: 2,
          sort: 'chronological',
          xg_source: 'MoneyPuck xGoal',
        })
      }
      return jsonResponse({ detail: 'Not found' }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)

    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Historical Shots' }))
    await user.click(screen.getByRole('button', { name: 'Compare' }))
    await user.click(screen.getByRole('button', { name: 'Players' }))

    // Player mode starts blank (no fake zeros) and legend shows pending state
    expect(screen.getByTestId('compare-shared-legend')).toHaveTextContent(/select both Side A and Side B/i)
    expect(screen.getByTestId('compare-row-attempts')).toHaveTextContent('—')

    // Select CAR Aho (#8478427) on Side A -> low sample caution (<30)
    const inputA = screen.getByTestId('compare-player-a-input')
    await user.click(inputA)
    expect(await screen.findByText('ID #8478427')).toBeInTheDocument()
    expect(screen.getByText('ID #8480222')).toBeInTheDocument()
    expect(screen.getByText('ID #8480012')).toBeInTheDocument()
    expect(screen.getByText('ID #8483678')).toBeInTheDocument()
    await user.keyboard('{ArrowDown}{Enter}')

    await waitFor(() =>
      expect(screen.getByTestId('compare-sample-notices')).toHaveTextContent(/small sample \(n = 15 < 30\)/i),
    )

    // Select NYI Aho (#8480222) on Side B while Side B fetch is pending:
    // shared legend must say pending and map scale must NOT claim readiness
    const inputB = screen.getByTestId('compare-player-b-input')
    await user.click(inputB)
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    await waitFor(() =>
      expect(screen.getByTestId('compare-shared-legend')).toHaveTextContent(/waiting for both sides/i),
    )
    expect(screen.getByTestId('compare-svg-a')).toHaveAttribute('data-shared-scale', 'pending')

    // Resolve NYI Aho with 0 matching attempts -> empty notice & — rates
    deferredSideB.resolve?.(jsonResponse(makeSummary(0, 0, 0, 0)))
    await waitFor(() =>
      expect(screen.getByTestId('compare-sample-notices')).toHaveTextContent(/0 matching attempts/i),
    )
    expect(screen.getByTestId('compare-row-sh_sog')).toHaveTextContent('—')
  })

  it('independently loads global metadata when switching Explore -> Compare before Explore metadata returns', async () => {
    let metadataCalls = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith('/health')) return jsonResponse({ status: 'ok' })
      if (url.startsWith('/predict')) return jsonResponse({ xg: 0.15 })
      if (url.startsWith('/historical/metadata')) {
        metadataCalls += 1
        // First metadata call (Explore) stays pending until aborted
        if (metadataCalls === 1) {
          return new Promise<Response>((_, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'))
            })
          })
        }
        return jsonResponse(MOCK_METADATA)
      }
      if (url.startsWith('/historical/summary')) {
        if (url.includes('team=DET')) return jsonResponse(makeSummary(10365, 747, 6930, 754.93))
        if (url.includes('team=TOR')) return jsonResponse(makeSummary(11319, 865, 7656, 846.24))
        return jsonResponse(makeSummary(361613, 25566, 240736, 26067.88))
      }
      if (url.startsWith('/historical/bins')) {
        return jsonResponse(url.includes('team=TOR') ? TOR_BINS : DET_BINS)
      }
      if (url.startsWith('/historical/shots')) {
        return jsonResponse({
          items: [],
          page: 1,
          page_size: 50,
          total_count: 361613,
          total_pages: 7233,
          sort: 'chronological',
          xg_source: 'MoneyPuck xGoal',
        })
      }
      return jsonResponse({ detail: 'Not found' }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)

    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Historical Shots' }))
    // Immediately jump to Compare before Explore metadata resolves
    await user.click(screen.getByRole('button', { name: 'Compare' }))

    const teamA = await screen.findByLabelText('Team A')
    const teamB = screen.getByLabelText('Team B')
    await waitFor(() => {
      expect(teamA).toHaveValue('DET')
      expect(teamB).toHaveValue('TOR')
    })

    // Shared shot type selector and season pills populated independently
    const shotTypeSelect = screen.getByLabelText('Shared Shot Type')
    expect(shotTypeSelect).toHaveTextContent(/WRIST/)
    expect(shotTypeSelect).toHaveTextContent(/SLAP/)
    expect(screen.getByRole('group', { name: 'Side A seasons' })).toHaveTextContent('2023–24')
    expect(metadataCalls).toBe(2)
  })
})
