import { useState } from 'react'
import {
  BLUE_LINE_X,
  GOAL_X,
  HALF_WIDTH,
  roundCoord,
  tryInteractiveShotGeometry,
} from '../lib/geometry.ts'
import {
  SHOT_PRESETS,
  SHOT_TYPE_OPTIONS,
} from '../types/shot.ts'
import type { ShotContext, ShotPoint, ShotSlot, ShotType } from '../types/shot.ts'

interface ShotControlsProps {
  point: ShotPoint
  context: ShotContext
  onSelectPoint: (point: ShotPoint) => void
  onChangeContext: (next: ShotContext) => void
  slot?: ShotSlot
  coordFormKey?: string
}

interface CoordFormProps {
  point: ShotPoint
  onSelectPoint: (point: ShotPoint) => void
}

function CoordForm({ point, onSelectPoint }: CoordFormProps) {
  const [xInput, setXInput] = useState(point.x.toFixed(1))
  const [yInput, setYInput] = useState(point.y.toFixed(1))
  const [coordError, setCoordError] = useState<string | null>(null)

  const commitCoordinates = (rawX: string, rawY: string) => {
    const parsedX = Number(rawX)
    const parsedY = Number(rawY)
    if (
      rawX.trim() === '' ||
      rawY.trim() === '' ||
      Number.isNaN(parsedX) ||
      Number.isNaN(parsedY)
    ) {
      setCoordError('Enter valid numeric coordinates for x and y.')
      return
    }
    const candidate = {
      x: roundCoord(parsedX, 1),
      y: roundCoord(parsedY, 1),
    }
    const result = tryInteractiveShotGeometry(candidate.x, candidate.y)
    if (!result.ok) {
      setCoordError(result.error)
      return
    }
    setCoordError(null)
    onSelectPoint(candidate)
  }

  return (
    <>
      <form
        className="coord-form"
        onSubmit={(event) => {
          event.preventDefault()
          commitCoordinates(xInput, yInput)
        }}
        noValidate
      >
        <label className="coord-field">
          <span>
            X ({BLUE_LINE_X}–{GOAL_X})
          </span>
          <input
            type="number"
            step="0.5"
            min={BLUE_LINE_X}
            max={GOAL_X}
            value={xInput}
            aria-label="Shot X coordinate in feet"
            onChange={(event) => setXInput(event.target.value)}
          />
        </label>
        <label className="coord-field">
          <span>
            Y (−{HALF_WIDTH}–{HALF_WIDTH})
          </span>
          <input
            type="number"
            step="0.5"
            min={-HALF_WIDTH}
            max={HALF_WIDTH}
            value={yInput}
            aria-label="Shot Y coordinate in feet"
            onChange={(event) => setYInput(event.target.value)}
          />
        </label>
        <button type="submit" className="btn-secondary">
          Apply
        </button>
      </form>
      {coordError && (
        <p className="inline-error" role="alert">
          {coordError}
        </p>
      )}
    </>
  )
}

export function ShotControls({
  point,
  context,
  onSelectPoint,
  onChangeContext,
  slot,
  coordFormKey,
}: ShotControlsProps) {
  const [presetError, setPresetError] = useState<string | null>(null)
  const isCompare = slot !== undefined

  return (
    <section
      className={`panel${
        isCompare ? ` controls-panel--slot-${slot.toLowerCase()}` : ''
      }`}
      aria-labelledby="controls-heading"
    >
      <div className="panel__header">
        {isCompare ? (
          <div className="compare-card-title">
            <span
              className={`slot-swatch slot-swatch--${slot.toLowerCase()}`}
              aria-hidden="true"
            />
            <h2 id="controls-heading" className="section-title">
              Shot {slot} Controls
            </h2>
          </div>
        ) : (
          <h2 id="controls-heading" className="section-title">
            Shot Context
          </h2>
        )}
        <span className="panel__subtitle">
          {isCompare ? `Editing Shot ${slot}` : 'Model inputs'}
        </span>
      </div>

      <div className="control-group">
        <label htmlFor="shot-type-select" className="control-label">
          Shot Type
        </label>
        <select
          id="shot-type-select"
          className="select-input"
          value={context.shotType}
          onChange={(event) =>
            onChangeContext({
              ...context,
              shotType: event.target.value as ShotType,
            })
          }
        >
          {SHOT_TYPE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label} ({option.value})
              {option.optional ? ' — optional' : ''}
            </option>
          ))}
        </select>
      </div>

      <div className="toggle-grid">
        <button
          type="button"
          role="switch"
          aria-checked={context.rebound}
          className={`toggle-card ${context.rebound ? 'toggle-card--active' : ''}`}
          onClick={() =>
            onChangeContext({ ...context, rebound: !context.rebound })
          }
        >
          <span className="toggle-card__text">
            <span className="toggle-card__title">Rebound</span>
            <span className="toggle-card__desc">Follow-up attempt</span>
          </span>
          <span className="switch-track" aria-hidden="true">
            <span className="switch-thumb" />
          </span>
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={context.rush}
          className={`toggle-card ${context.rush ? 'toggle-card--active' : ''}`}
          onClick={() => onChangeContext({ ...context, rush: !context.rush })}
        >
          <span className="toggle-card__text">
            <span className="toggle-card__title">Off the Rush</span>
            <span className="toggle-card__desc">Transition shot</span>
          </span>
          <span className="switch-track" aria-hidden="true">
            <span className="switch-thumb" />
          </span>
        </button>
      </div>

      <div className="control-group">
        <div className="control-label-row">
          <span className="control-label">Coordinates (feet)</span>
          <span className="control-meta">Goal at (89, 0)</span>
        </div>
        <CoordForm
          key={coordFormKey ?? `${point.x}-${point.y}`}
          point={point}
          onSelectPoint={onSelectPoint}
        />
      </div>

      <div className="control-group">
        <span className="control-label">Quick Locations</span>
        <div className="preset-grid" role="group" aria-label="Shot location presets">
          {SHOT_PRESETS.map((preset) => {
            const isActive =
              Math.abs(point.x - preset.point.x) < 0.05 &&
              Math.abs(point.y - preset.point.y) < 0.05
            return (
              <button
                key={preset.id}
                type="button"
                className={`preset-btn ${isActive ? 'preset-btn--active' : ''}`}
                aria-pressed={isActive}
                onClick={() => {
                  const result = tryInteractiveShotGeometry(
                    preset.point.x,
                    preset.point.y,
                  )
                  if (!result.ok) {
                    setPresetError(result.error)
                    return
                  }
                  setPresetError(null)
                  onSelectPoint(preset.point)
                }}
              >
                <span>{preset.label}</span>
                <span className="preset-btn__coords">
                  ({preset.point.x}, {preset.point.y})
                </span>
              </button>
            )
          })}
        </div>
        {presetError && (
          <p className="inline-error" role="alert" data-testid="preset-error">
            {presetError}
          </p>
        )}
      </div>
    </section>
  )
}
