import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../App.tsx'
import type {
  HistoricalBinsResponse,
  HistoricalMetadataResponse,
  HistoricalShotRecord,
  HistoricalShotsResponse,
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
  ],
  teams: [
    { team_code: 'CAR', seasons: [2023, 2024], row_count: 6000 },
    { team_code: 'NYI', seasons: [2023, 2024], row_count: 5000 },
    { team_code: 'UTA', seasons: [2024], row_count: 3500 },
  ],
  shot_types: [
    { shot_type: 'WRIST', row_count: 8000 },
    { shot_type: 'SLAP', row_count: 3000 },
    { shot_type: 'UNKNOWN', row_count: 200 },
  ],
  events: [
    { event: 'SHOT', row_count: 7000 },
    { event: 'MISS', row_count: 3500 },
    { event: 'GOAL', row_count: 700 },
  ],
  empty_net_options: ['include', 'all', 'exclude', 'only'],
  playoff_options: ['all', 'regular', 'playoff'],
  zone_options: [
    'all',
    'interactive_oz',
    'outside_oz',
    'behind_goal',
    'outside_interactive',
  ],
  players: [
    {
      player_id: 8478427,
      display_name: 'Sebastian Aho',
      aliases: ['Sebastian Aho'],
      teams: ['CAR'],
      seasons: [2023, 2024],
      shooter_attempts: 180,
      shooter_goals: 22,
    },
    {
      player_id: 8480222,
      display_name: 'Sebastian Aho',
      aliases: ['Sebastian Aho'],
      teams: ['NYI'],
      seasons: [2023],
      shooter_attempts: 40,
      shooter_goals: 2,
    },
  ],
  players_scoped_to_filters: false,
  all_shooters_count: 2,
  total_rows: 242342,
  xg_source: 'MoneyPuck xGoal',
  attribution: 'MoneyPuck.com — noncommercial use with attribution',
  schema_version: '1',
}

function makeSummary(attempts: number, goals: number): HistoricalSummaryResponse {
  const sog = Math.max(goals, Math.round(attempts * 0.7))
  const xgSum = Number((attempts * 0.08).toFixed(2))
  return {
    attempts,
    goals,
    shots_on_goal: sog,
    saved_shots: sog - goals,
    misses: attempts - sog,
    empty_net_attempts: 2,
    empty_net_goals: 1,
    regular_attempts: attempts,
    playoff_attempts: 0,
    shooting_pct_on_attempts: attempts > 0 ? goals / attempts : null,
    shooting_pct_on_attempts_label: 'Goals / Unblocked Attempts (GOAL + SHOT + MISS)',
    shooting_pct_on_sog: sog > 0 ? goals / sog : null,
    shooting_pct_on_sog_label: 'Goals / Shots on Goal (GOAL + SHOT)',
    moneypuck_xg_count: attempts,
    moneypuck_xg_sum: attempts > 0 ? xgSum : null,
    moneypuck_xg_mean: attempts > 0 ? 0.08 : null,
    goals_minus_xg: attempts > 0 ? goals - xgSum : null,
    xg_source: 'MoneyPuck xGoal',
    zone_counts: {
      interactive_oz: Math.max(0, attempts - 2),
      outside_oz: attempts > 0 ? 1 : 0,
      behind_goal: attempts > 0 ? 1 : 0,
      rounded_corner: 0,
      outside_boards: 0,
      too_close: 0,
    },
    by_shot_type: [
      {
        shot_type: 'WRIST',
        attempts,
        goals,
        shots_on_goal: sog,
        moneypuck_xg_sum: xgSum,
      },
    ],
  }
}

const SAMPLE_SHOTS: HistoricalShotRecord[] = [
  {
    season: 2023,
    game_id: 20001,
    event_id: 10,
    shot_id: 0,
    period: 1,
    game_time_sec: 120,
    is_playoff: 0,
    team_code: 'CAR',
    home_team_code: 'CAR',
    away_team_code: 'NYI',
    is_home: 1,
    shooter_id: 8478427,
    shooter_display_name: 'Sebastian Aho',
    shooter_name_raw: 'Sebastian Aho',
    goalie_id: 8478009,
    goalie_name_raw: 'Ilya Sorokin',
    event: 'GOAL',
    is_goal: 1,
    is_on_goal: 1,
    shot_type: 'WRIST',
    is_rebound: 0,
    is_rush: 0,
    is_empty_net: 0,
    x_raw: 92,
    y_raw: 30,
    x_adj: 92,
    y_adj: 30,
    shot_distance: 30.15,
    shot_angle: 84.29,
    shot_angle_abs: 84.29,
    moneypuck_xg: 0.25,
    zone_class: 'behind_goal',
  },
  {
    season: 2023,
    game_id: 20001,
    event_id: 11,
    shot_id: 1,
    period: 1,
    game_time_sec: 200,
    is_playoff: 0,
    team_code: 'CAR',
    home_team_code: 'CAR',
    away_team_code: 'NYI',
    is_home: 1,
    shooter_id: 8478427,
    shooter_display_name: 'Sebastian Aho',
    shooter_name_raw: 'Sebastian Aho',
    goalie_id: 8478009,
    goalie_name_raw: 'Ilya Sorokin',
    event: 'SHOT',
    is_goal: 0,
    is_on_goal: 1,
    shot_type: 'SLAP',
    is_rebound: 0,
    is_rush: 0,
    is_empty_net: 0,
    x_raw: 21,
    y_raw: -43,
    x_adj: 21,
    y_adj: -43,
    shot_distance: 80.4,
    shot_angle: -32.3,
    shot_angle_abs: 32.3,
    moneypuck_xg: 0.03,
    zone_class: 'outside_oz',
  },
]

const MOCK_BINS: HistoricalBinsResponse = {
  bin_size_ft: 4,
  total_attempts: 500,
  total_goals: 35,
  bounds: { x_min: 0, x_max: 100, y_min: -43, y_max: 43 },
  bins: [
    {
      x0: 68,
      y0: -4,
      x1: 72,
      y1: 0,
      cx: 70,
      cy: -2,
      attempts: 320,
      goals: 28,
      shots_on_goal: 230,
      misses: 90,
      moneypuck_xg_sum: 25.6,
      outside_interactive_attempts: 0,
    },
    {
      x0: 100,
      y0: 40,
      x1: 104,
      y1: 44,
      cx: 102,
      cy: 42,
      attempts: 180,
      goals: 7,
      shots_on_goal: 120,
      misses: 60,
      moneypuck_xg_sum: 4.1,
      outside_interactive_attempts: 180,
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

describe('Historical Shots Explorer', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('switches into Historical Shots, renders density bins through x=104, and disambiguates same-name player IDs', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/health')) return jsonResponse({ status: 'ok' })
      if (url.startsWith('/predict')) return jsonResponse({ xg: 0.14 })
      if (url.startsWith('/historical/metadata')) return jsonResponse(MOCK_METADATA)
      if (url.startsWith('/historical/summary')) {
        if (url.includes('shooter_id=8478427')) {
          return jsonResponse(makeSummary(2, 1))
        }
        return jsonResponse(makeSummary(500, 35))
      }
      if (url.startsWith('/historical/bins')) return jsonResponse(MOCK_BINS)
      if (url.startsWith('/historical/shots')) {
        const isShooter = url.includes('shooter_id=8478427')
        const body: HistoricalShotsResponse = {
          items: SAMPLE_SHOTS,
          page: url.includes('page=2') ? 2 : 1,
          page_size: url.includes('page_size=200') ? 200 : 50,
          total_count: isShooter ? 2 : 500,
          total_pages: isShooter ? 1 : 10,
          sort: 'chronological',
          xg_source: 'MoneyPuck xGoal',
        }
        return jsonResponse(body)
      }
      return jsonResponse({ detail: 'Not found' }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)

    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Historical Shots' }))

    // Large selection renders density bins with dynamic viewBox covering x=104+
    const svg = await screen.findByTestId('historical-rink-svg')
    await waitFor(() => expect(svg).toHaveAttribute('data-mode', 'bins'))
    const viewBox = svg.getAttribute('viewBox') ?? ''
    const parts = viewBox.split(' ').map(Number)
    expect(parts[0] + parts[2]).toBeGreaterThanOrEqual(104)

    // Summary displays full selection (500 attempts, Goals/SOG %, MoneyPuck xG, Goals - xG)
    expect(screen.getByTestId('summary-attempts')).toHaveTextContent('500')
    expect(screen.getByTestId('summary-goals')).toHaveTextContent('35')
    expect(screen.getByTestId('summary-sh-sog')).toHaveTextContent('10.0%')
    expect(screen.getByTestId('summary-xg')).toHaveTextContent('40.0')
    expect(screen.getByTestId('summary-gax')).toHaveTextContent('-5.00')

    // Pagination must NOT re-fetch summary
    const summaryCallsBefore = fetchMock.mock.calls.filter((c) =>
      String(c[0]).startsWith('/historical/summary'),
    ).length
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() =>
      expect(screen.getByTestId('table-page-indicator')).toHaveTextContent('Page 2 of 10'),
    )
    const summaryCallsAfter = fetchMock.mock.calls.filter((c) =>
      String(c[0]).startsWith('/historical/summary'),
    ).length
    expect(summaryCallsAfter).toBe(summaryCallsBefore)

    // Accessible keyboard player combobox shows BOTH Sebastian Aho IDs and selects CAR #8478427
    const combo = screen.getByRole('combobox', { name: /Shooter/i })
    await user.click(combo)
    expect(await screen.findByText('ID #8478427')).toBeInTheDocument()
    expect(screen.getByText('ID #8480222')).toBeInTheDocument()
    await user.keyboard('{ArrowDown}{Enter}')

    // Small selection (<=200) switches to individual markers with SVG y inverted
    await waitFor(() => expect(svg).toHaveAttribute('data-mode', 'markers'))
    const markers = await screen.findAllByTestId('hist-marker')
    expect(markers).toHaveLength(2)
    expect(markers[0]).toHaveAttribute('data-is-goal', 'true')
    // (x=92, y=30) -> svg translate(92 -30)
    expect(markers[0]).toHaveAttribute('transform', 'translate(92 -30)')
    expect(markers[1]).toHaveAttribute('data-is-goal', 'false')
    expect(markers[1]).toHaveAttribute('transform', 'translate(21 43)')

    // Switching back to Single Shot preserves existing app mode
    await user.click(screen.getByRole('button', { name: 'Single Shot' }))
    expect(screen.getByTestId('offensive-zone-rink')).toBeInTheDocument()
  })

  it('shows 503 error state cleanly and recovers on retry', async () => {
    let fail = true
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/health')) return jsonResponse({ status: 'ok' })
      if (url.startsWith('/predict')) return jsonResponse({ xg: 0.14 })
      if (url.startsWith('/historical/')) {
        if (fail) {
          return jsonResponse(
            { detail: 'Historical shots database not found.' },
            503,
          )
        }
        if (url.startsWith('/historical/metadata')) return jsonResponse(MOCK_METADATA)
        if (url.startsWith('/historical/summary')) return jsonResponse(makeSummary(2, 1))
        if (url.startsWith('/historical/shots')) {
          return jsonResponse({
            items: SAMPLE_SHOTS,
            page: 1,
            page_size: 50,
            total_count: 2,
            total_pages: 1,
            sort: 'chronological',
            xg_source: 'MoneyPuck xGoal',
          })
        }
      }
      return jsonResponse({ detail: 'Not found' }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)

    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Historical Shots' }))

    expect(await screen.findAllByText(/Historical shots database not found/i)).not.toHaveLength(0)

    fail = false
    const retryButtons = screen.getAllByRole('button', { name: 'Retry' })
    await user.click(retryButtons[0])

    await waitFor(() =>
      expect(screen.getByTestId('summary-attempts')).toHaveTextContent('2'),
    )
  })

  it('ignores stale out-of-order summary responses after rapid filter changes', async () => {
    const deferred: { resolve: ((res: Response) => void) | null } = {
      resolve: null,
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/health')) return jsonResponse({ status: 'ok' })
      if (url.startsWith('/predict')) return jsonResponse({ xg: 0.14 })
      if (url.startsWith('/historical/metadata')) return jsonResponse(MOCK_METADATA)
      if (url.startsWith('/historical/summary')) {
        if (url.includes('team=UTA')) {
          return jsonResponse(makeSummary(42, 6))
        }
        return new Promise<Response>((resolve) => {
          deferred.resolve = resolve
        })
      }
      if (url.startsWith('/historical/shots')) {
        return jsonResponse({
          items: SAMPLE_SHOTS,
          page: 1,
          page_size: url.includes('page_size=200') ? 200 : 50,
          total_count: url.includes('team=UTA') ? 42 : 500,
          total_pages: 1,
          sort: 'chronological',
          xg_source: 'MoneyPuck xGoal',
        })
      }
      return jsonResponse(MOCK_BINS)
    })
    vi.stubGlobal('fetch', fetchMock)

    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Historical Shots' }))

    // Wait for team option to render from metadata, then immediately switch team
    const teamSelect = await screen.findByLabelText('Team')
    await waitFor(() =>
      expect(screen.getByRole('option', { name: /UTA/ })).toBeInTheDocument(),
    )
    await user.selectOptions(teamSelect, 'UTA')

    await waitFor(() =>
      expect(screen.getByTestId('summary-attempts')).toHaveTextContent('42'),
    )

    // Resolving the stale initial response must NOT overwrite the UTA summary
    deferred.resolve?.(jsonResponse(makeSummary(999, 99)))
    await Promise.resolve()
    expect(screen.getByTestId('summary-attempts')).toHaveTextContent('42')
  })

  it('clears stale selected bin on filter/bin-size change, disables interaction while loading, and updates footer/labels', async () => {
    const deferredSeasonBins: { resolve: ((res: Response) => void) | null } = {
      resolve: null,
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/health')) return jsonResponse({ status: 'ok' })
      if (url.startsWith('/predict')) return jsonResponse({ xg: 0.14 })
      if (url.startsWith('/historical/metadata')) return jsonResponse(MOCK_METADATA)
      if (url.startsWith('/historical/summary')) {
        return jsonResponse(makeSummary(500, 35))
      }
      if (url.startsWith('/historical/bins')) {
        if (url.includes('season=2023')) {
          return new Promise<Response>((resolve) => {
            deferredSeasonBins.resolve = resolve
          })
        }
        return jsonResponse(MOCK_BINS)
      }
      if (url.startsWith('/historical/shots')) {
        return jsonResponse({
          items: SAMPLE_SHOTS,
          page: 1,
          page_size: url.includes('page_size=200') ? 200 : 50,
          total_count: 500,
          total_pages: 10,
          sort: 'chronological',
          xg_source: 'MoneyPuck xGoal',
        })
      }
      return jsonResponse({ detail: 'Not found' }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)

    const user = userEvent.setup()
    render(<App />)

    // Single Shot footer still states goalie-in-net / empty-net excluded
    expect(screen.getByText(/empty-net and blocked shots excluded/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Historical Shots' }))

    // Historical footer reflects MoneyPuck precomputed xG and empty-net included by default
    expect(screen.getByText(/empty-net attempts included by default/i)).toBeInTheDocument()
    expect(screen.getAllByText(/Source: MoneyPuck xG/i).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/Game Elapsed/i)).toBeInTheDocument()

    // Outcome labels are Goal / Saved Shot / Missed and Empty Net has 3 options only
    const outcomeSelect = screen.getByLabelText('Outcome')
    expect(outcomeSelect).toHaveTextContent(/Goal \(/)
    expect(outcomeSelect).toHaveTextContent(/Saved Shot \(/)
    expect(outcomeSelect).toHaveTextContent(/Missed \(/)
    const enSelect = screen.getByLabelText('Empty Net')
    expect(enSelect.querySelectorAll('option')).toHaveLength(3)

    // Select a density bin (320 att) and verify inspector displays it
    const binsBefore = await screen.findAllByTestId('hist-bin')
    await user.click(binsBefore[0])
    expect(screen.getByTestId('rink-inspector')).toHaveTextContent('320 att')

    // Change filter to season 2023 while bins request is pending:
    // inspector must immediately clear stale 320-att bin and disable interactions
    await user.click(screen.getByRole('button', { name: /2023–24/ }))
    await waitFor(() => {
      expect(screen.getByTestId('rink-inspector')).not.toHaveTextContent('320 att')
      expect(screen.getByTestId('rink-inspector')).toHaveTextContent(/waiting for current dataset/i)
    })
    const binsWhileLoading = screen.getAllByTestId('hist-bin')
    expect(binsWhileLoading[0]).toHaveAttribute('aria-disabled', 'true')

    // Resolve season 2023 bins with new counts — stale 320 att must stay gone
    deferredSeasonBins.resolve?.(
      jsonResponse({
        ...MOCK_BINS,
        total_attempts: 250,
        bins: [
          {
            ...MOCK_BINS.bins[0],
            attempts: 111,
            goals: 9,
          },
        ],
      }),
    )
    await waitFor(() =>
      expect(screen.getByTestId('rink-inspector')).not.toHaveTextContent(/waiting for current dataset/i),
    )
    expect(screen.getByTestId('rink-inspector')).not.toHaveTextContent('320 att')

    // Selecting new bin shows new data (111 att)
    const binsAfter = screen.getAllByTestId('hist-bin')
    await user.click(binsAfter[0])
    expect(screen.getByTestId('rink-inspector')).toHaveTextContent('111 att')

    // Switching bin size (4 ft -> 2 ft) clears selected bin too
    await user.click(screen.getByRole('button', { name: '2 ft bins' }))
    await waitFor(() =>
      expect(screen.getByTestId('rink-inspector')).not.toHaveTextContent('111 att'),
    )
  })
})
