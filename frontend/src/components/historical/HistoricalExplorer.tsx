import { useState } from 'react'
import { useHistoricalShots } from '../../hooks/useHistoricalShots.ts'
import { IS_DEMO_MODE } from '../../lib/appMode.ts'
import { shotRecordKey } from '../../types/historical.ts'
import type {
  HistoricalShotRecord,
  HistoricalSubView,
} from '../../types/historical.ts'
import { HistoricalCompare } from './HistoricalCompare.tsx'
import { HistoricalFiltersPanel } from './HistoricalFilters.tsx'
import { HistoricalRink } from './HistoricalRink.tsx'
import { HistoricalShotTable } from './HistoricalShotTable.tsx'
import { HistoricalSummary } from './HistoricalSummary.tsx'
import { LocalOnlyNotice } from './LocalOnlyNotice.tsx'

function isForbiddenMessage(error: string | null): boolean {
  return typeof error === 'string' && /\(403\)/.test(error)
}

function FullHistoricalExplorer() {
  const [subView, setSubView] = useState<HistoricalSubView>('explore')
  const state = useHistoricalShots(subView === 'explore')
  const [selectedShotState, setSelectedShotState] = useState<{
    filterKey: string
    shotKey: string
  } | null>(null)

  if (
    isForbiddenMessage(state.metaError) ||
    isForbiddenMessage(state.summaryError) ||
    isForbiddenMessage(state.tableError) ||
    isForbiddenMessage(state.mapError)
  ) {
    return (
      <main
        className="workspace workspace--historical"
        aria-label="Historical Shots Explorer"
      >
        <LocalOnlyNotice />
      </main>
    )
  }

  const selectedShotKey =
    selectedShotState?.filterKey === state.filterKey
      ? selectedShotState.shotKey
      : null

  const handleSelectShot = (shot: HistoricalShotRecord) => {
    setSelectedShotState({
      filterKey: state.filterKey,
      shotKey: shotRecordKey(shot),
    })
  }

  return (
    <main
      className="workspace workspace--historical"
      aria-label="Historical Shots Explorer"
    >
      <div className="hist-subview-bar">
        <div
          className="mode-toggle"
          role="group"
          aria-label="Historical Shots view"
        >
          <button
            type="button"
            className={`mode-toggle__btn ${subView === 'explore' ? 'mode-toggle__btn--active' : ''}`}
            aria-pressed={subView === 'explore'}
            onClick={() => setSubView('explore')}
          >
            Explore
          </button>
          <button
            type="button"
            className={`mode-toggle__btn ${subView === 'compare' ? 'mode-toggle__btn--active' : ''}`}
            aria-pressed={subView === 'compare'}
            onClick={() => setSubView('compare')}
          >
            Compare
          </button>
        </div>
        <span className="hist-subview-bar__hint">
          {subView === 'explore'
            ? 'Browse individual shots, density maps, and paginated records'
            : 'Compare players by ID, teams, or seasons on shared scales (Explore state preserved)'}
        </span>
      </div>

      {/* Keep Explore mounted with hidden so selections & data persist without refetch */}
      <div className="hist-explore-shell" hidden={subView !== 'explore'}>
        <HistoricalFiltersPanel
          filters={state.filters}
          metadata={state.metadata}
          metaLoading={state.metaLoading}
          metaError={state.metaError}
          playerQuery={state.playerQuery}
          onPlayerQueryChange={state.setPlayerQuery}
          onChangeFilters={(next) => {
            setSelectedShotState(null)
            state.setFilters(next)
          }}
          onResetFilters={() => {
            setSelectedShotState(null)
            state.resetFilters()
          }}
        />

        <div className="hist-main-grid">
          <HistoricalRink
            mapKey={state.mapKey}
            mapMode={state.mapMode}
            markers={state.markers}
            bins={state.bins}
            binSize={state.binSize}
            onChangeBinSize={state.setBinSize}
            loading={state.mapLoading}
            error={state.mapError}
            onRetry={state.retryAll}
            selectedShotKey={selectedShotKey}
            onSelectShot={handleSelectShot}
          />

          <HistoricalSummary
            summary={state.summary}
            loading={state.summaryLoading}
            error={state.summaryError}
            onRetry={state.retryAll}
          />
        </div>

        <HistoricalShotTable
          table={state.table}
          loading={state.tableLoading}
          error={state.tableError}
          page={state.page}
          pageSize={state.pageSize}
          sort={state.sort}
          selectedShotKey={selectedShotKey}
          onChangePage={state.setPage}
          onChangePageSize={state.setPageSize}
          onChangeSort={state.setSort}
          onSelectShot={handleSelectShot}
          onRetry={state.retryAll}
        />
      </div>

      <div hidden={subView !== 'compare'}>
        <HistoricalCompare
          active={subView === 'compare'}
          metadata={state.metadata}
        />
      </div>
    </main>
  )
}

export function HistoricalExplorer() {
  if (IS_DEMO_MODE) {
    return (
      <main
        className="workspace workspace--historical"
        aria-label="Historical Shots Explorer (Local Only)"
      >
        <LocalOnlyNotice />
      </main>
    )
  }
  return <FullHistoricalExplorer />
}
