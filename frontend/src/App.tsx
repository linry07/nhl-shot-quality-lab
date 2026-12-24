import { useCallback, useEffect, useState } from 'react'
import { ComparisonSummary } from './components/ComparisonSummary.tsx'
import { ModelEvaluation } from './components/evaluation/ModelEvaluation.tsx'
import { Footer } from './components/Footer.tsx'
import { HistoricalExplorer } from './components/historical/HistoricalExplorer.tsx'
import { OffensiveZoneRink } from './components/OffensiveZoneRink.tsx'
import { PredictionCard } from './components/PredictionCard.tsx'
import { ShotControls } from './components/ShotControls.tsx'
import { useShotPrediction } from './hooks/useShotPrediction.ts'
import { checkHealth, isConnectivityError } from './lib/api.ts'
import { IS_DEMO_MODE } from './lib/appMode.ts'
import {
  DEFAULT_COMPARE_SHOT_B_CONTEXT,
  DEFAULT_COMPARE_SHOT_B_POINT,
  DEFAULT_SHOT_CONTEXT,
  DEFAULT_SHOT_POINT,
} from './types/shot.ts'
import type {
  AppMode,
  HealthState,
  ShotConfig,
  ShotContext,
  ShotPoint,
  ShotSlot,
} from './types/shot.ts'

export function App() {
  const [mode, setMode] = useState<AppMode>('single')
  const [activeSlot, setActiveSlot] = useState<ShotSlot>('A')
  const [shotA, setShotA] = useState<ShotConfig>({
    point: DEFAULT_SHOT_POINT,
    context: DEFAULT_SHOT_CONTEXT,
  })
  const [shotB, setShotB] = useState<ShotConfig>({
    point: DEFAULT_COMPARE_SHOT_B_POINT,
    context: DEFAULT_COMPARE_SHOT_B_CONTEXT,
  })
  const [revisionA, setRevisionA] = useState(0)
  const [revisionB, setRevisionB] = useState(0)
  const [selectionVersion, setSelectionVersion] = useState(0)
  const [formResetVersion, setFormResetVersion] = useState(0)
  const [health, setHealth] = useState<HealthState>('checking')

  const handlePredictionSuccess = useCallback(() => {
    setHealth('online')
  }, [])

  const handlePredictionError = useCallback((err: unknown) => {
    if (isConnectivityError(err)) {
      setHealth('offline')
    }
  }, [])

  const predA = useShotPrediction(shotA, revisionA, true, {
    onSuccess: handlePredictionSuccess,
    onError: handlePredictionError,
  })
  const predB = useShotPrediction(shotB, revisionB, mode === 'compare', {
    onSuccess: handlePredictionSuccess,
    onError: handlePredictionError,
  })

  useEffect(() => {
    const controller = new AbortController()
    checkHealth(controller.signal)
      .then((ok) => {
        if (!controller.signal.aborted) {
          setHealth(ok ? 'online' : 'offline')
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        if (!controller.signal.aborted) {
          setHealth('offline')
        }
      })
    return () => controller.abort()
  }, [])

  const isCompare = mode === 'compare'
  const isHistorical = mode === 'historical'
  const isEvaluation = mode === 'evaluation'
  const activeShot = isCompare && activeSlot === 'B' ? shotB : shotA
  const activePred = isCompare && activeSlot === 'B' ? predB : predA

  const handleModeChange = (nextMode: AppMode) => {
    if (nextMode === mode) return
    setMode(nextMode)
    setSelectionVersion((v) => v + 1)
    setFormResetVersion((v) => v + 1)
  }

  const handleSelectSlot = (slot: ShotSlot) => {
    if (slot === activeSlot) return
    setActiveSlot(slot)
    setSelectionVersion((v) => v + 1)
    setFormResetVersion((v) => v + 1)
  }

  const handleSelectPoint = (next: ShotPoint) => {
    const targetSlot = isCompare ? activeSlot : 'A'
    if (targetSlot === 'A') {
      if (shotA.point.x !== next.x || shotA.point.y !== next.y) {
        setShotA({ ...shotA, point: next })
        setRevisionA((r) => r + 1)
      }
    } else if (shotB.point.x !== next.x || shotB.point.y !== next.y) {
      setShotB({ ...shotB, point: next })
      setRevisionB((r) => r + 1)
    }
    setSelectionVersion((v) => v + 1)
  }

  const handleChangeContext = (next: ShotContext) => {
    const targetSlot = isCompare ? activeSlot : 'A'
    if (targetSlot === 'A') {
      const changed =
        shotA.context.shotType !== next.shotType ||
        shotA.context.rebound !== next.rebound ||
        shotA.context.rush !== next.rush
      if (changed) {
        setShotA({ ...shotA, context: next })
        setRevisionA((r) => r + 1)
      }
    } else {
      const changed =
        shotB.context.shotType !== next.shotType ||
        shotB.context.rebound !== next.rebound ||
        shotB.context.rush !== next.rush
      if (changed) {
        setShotB({ ...shotB, context: next })
        setRevisionB((r) => r + 1)
      }
    }
  }

  const handleRetry = (slot: ShotSlot) => {
    if (slot === 'A') {
      setRevisionA((r) => r + 1)
    } else {
      setRevisionB((r) => r + 1)
    }
    checkHealth()
      .then((ok) => setHealth(ok ? 'online' : 'offline'))
      .catch(() => setHealth('offline'))
  }

  const handleSwap = () => {
    setShotA(shotB)
    setShotB(shotA)
    setRevisionA((r) => r + 1)
    setRevisionB((r) => r + 1)
    setSelectionVersion((v) => v + 1)
    setFormResetVersion((v) => v + 1)
  }

  const handleReset = () => {
    setShotA({ point: DEFAULT_SHOT_POINT, context: DEFAULT_SHOT_CONTEXT })
    setShotB({
      point: DEFAULT_COMPARE_SHOT_B_POINT,
      context: DEFAULT_COMPARE_SHOT_B_CONTEXT,
    })
    setActiveSlot('A')
    setRevisionA((r) => r + 1)
    setRevisionB((r) => r + 1)
    setSelectionVersion((v) => v + 1)
    setFormResetVersion((v) => v + 1)
  }

  const coordFormKey = isCompare
    ? `${activeSlot}-${activeShot.point.x}-${activeShot.point.y}-${formResetVersion}`
    : `single-${shotA.point.x}-${shotA.point.y}-${formResetVersion}`

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="brand">
          <div className="brand__mark" aria-hidden="true">
            xG
          </div>
          <div>
            <h1 className="brand__title">NHL Shot Quality Lab</h1>
            <p className="brand__subtitle">
              Build Your Own Shot · Interactive Offensive-Zone Explorer
            </p>
          </div>
        </div>
        <div className="header-actions">
          <div
            className="mode-toggle"
            role="group"
            aria-label="Workspace mode"
          >
            <button
              type="button"
              className={`mode-toggle__btn ${!isCompare && !isHistorical && !isEvaluation ? 'mode-toggle__btn--active' : ''}`}
              aria-pressed={!isCompare && !isHistorical && !isEvaluation}
              onClick={() => handleModeChange('single')}
            >
              Single Shot
            </button>
            <button
              type="button"
              className={`mode-toggle__btn ${isCompare ? 'mode-toggle__btn--active' : ''}`}
              aria-pressed={isCompare}
              onClick={() => handleModeChange('compare')}
            >
              Compare Shots
            </button>
            <button
              type="button"
              className={`mode-toggle__btn ${isHistorical ? 'mode-toggle__btn--active' : ''}`}
              aria-pressed={isHistorical}
              onClick={() => handleModeChange('historical')}
            >
              {IS_DEMO_MODE ? 'Historical Shots (Local)' : 'Historical Shots'}
            </button>
            <button
              type="button"
              className={`mode-toggle__btn ${isEvaluation ? 'mode-toggle__btn--active' : ''}`}
              aria-pressed={isEvaluation}
              onClick={() => handleModeChange('evaluation')}
            >
              Model Evaluation
            </button>
          </div>
          <div
            className={`status-pill status-pill--${health}`}
            role="status"
            aria-live="polite"
          >
            <span className="status-pill__dot" aria-hidden="true" />
            {health === 'online'
              ? 'API Online'
              : health === 'offline'
                ? 'API Unreachable'
                : 'Checking API…'}
          </div>
        </div>
      </header>

      {isEvaluation ? (
        <ModelEvaluation />
      ) : isHistorical ? (
        <HistoricalExplorer />
      ) : isCompare ? (
        <main className="workspace workspace--compare">
          <div className="workspace__rink workspace__rink--compare">
            <div className="compare-toolbar" aria-label="Compare shot actions">
              <div
                className="slot-selector"
                role="group"
                aria-label="Active shot to edit"
              >
                <button
                  type="button"
                  className={`slot-btn slot-btn--a ${activeSlot === 'A' ? 'slot-btn--active' : ''}`}
                  aria-pressed={activeSlot === 'A'}
                  onClick={() => handleSelectSlot('A')}
                >
                  <span className="slot-swatch slot-swatch--a" aria-hidden="true" />
                  Shot A
                </button>
                <button
                  type="button"
                  className={`slot-btn slot-btn--b ${activeSlot === 'B' ? 'slot-btn--active' : ''}`}
                  aria-pressed={activeSlot === 'B'}
                  onClick={() => handleSelectSlot('B')}
                >
                  <span className="slot-swatch slot-swatch--b" aria-hidden="true" />
                  Shot B
                </button>
              </div>
              <div className="compare-toolbar__actions">
                <button
                  type="button"
                  className="btn-secondary compare-action-btn"
                  onClick={handleSwap}
                >
                  Swap A ↔ B
                </button>
                <button
                  type="button"
                  className="btn-secondary compare-action-btn"
                  onClick={handleReset}
                >
                  Reset
                </button>
              </div>
            </div>

            <OffensiveZoneRink
              point={activeShot.point}
              geometry={activePred.geometry}
              onSelectPoint={handleSelectPoint}
              selectionVersion={selectionVersion}
              compare={{
                activeSlot,
                shotA: { point: shotA.point, geometry: predA.geometry },
                shotB: { point: shotB.point, geometry: predB.geometry },
              }}
            />
          </div>

          <aside
            className="workspace__sidebar workspace__sidebar--compare"
            aria-label="Shot comparison predictions and controls"
          >
            <ComparisonSummary predA={predA} predB={predB} />

            <div className="compare-cards">
              <PredictionCard
                slot="A"
                isActive={activeSlot === 'A'}
                onSelectSlot={() => handleSelectSlot('A')}
                xg={predA.xg}
                loading={predA.loading}
                error={predA.error}
                point={shotA.point}
                geometry={predA.geometry}
                context={shotA.context}
                onRetry={() => handleRetry('A')}
              />
              <PredictionCard
                slot="B"
                isActive={activeSlot === 'B'}
                onSelectSlot={() => handleSelectSlot('B')}
                xg={predB.xg}
                loading={predB.loading}
                error={predB.error}
                point={shotB.point}
                geometry={predB.geometry}
                context={shotB.context}
                onRetry={() => handleRetry('B')}
              />
            </div>

            <ShotControls
              slot={activeSlot}
              coordFormKey={coordFormKey}
              point={activeShot.point}
              context={activeShot.context}
              onSelectPoint={handleSelectPoint}
              onChangeContext={handleChangeContext}
            />
          </aside>
        </main>
      ) : (
        <main className="workspace">
          <div className="workspace__rink">
            <OffensiveZoneRink
              point={shotA.point}
              geometry={predA.geometry}
              onSelectPoint={handleSelectPoint}
              selectionVersion={selectionVersion}
            />
          </div>

          <aside
            className="workspace__sidebar"
            aria-label="Prediction and shot controls"
          >
            <PredictionCard
              xg={predA.xg}
              loading={predA.loading}
              error={predA.error}
              point={shotA.point}
              geometry={predA.geometry}
              context={shotA.context}
              onRetry={() => handleRetry('A')}
            />
            <ShotControls
              coordFormKey={coordFormKey}
              point={shotA.point}
              context={shotA.context}
              onSelectPoint={handleSelectPoint}
              onChangeContext={handleChangeContext}
            />
          </aside>
        </main>
      )}

      <Footer mode={mode} />
    </div>
  )
}

export default App
