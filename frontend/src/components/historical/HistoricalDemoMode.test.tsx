import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HistoricalExplorer } from './HistoricalExplorer.tsx'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('HistoricalExplorer demo mode and 403 fallback', () => {
  it('renders LocalOnlyNotice with zero API calls when VITE_APP_MODE=demo', async () => {
    vi.stubEnv('VITE_APP_MODE', 'demo')
    vi.resetModules()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const { HistoricalExplorer: DemoExplorer } = await import('./HistoricalExplorer.tsx')

    render(<DemoExplorer />)

    expect(screen.getByTestId('historical-local-only-notice')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Local Only/i })).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('falls back to LocalOnlyNotice if backend returns 403 in full mode', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ detail: 'This endpoint is disabled in the public demo.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    render(<HistoricalExplorer />)

    await waitFor(() => {
      expect(screen.getByTestId('historical-local-only-notice')).toBeInTheDocument()
    })
  })
})
