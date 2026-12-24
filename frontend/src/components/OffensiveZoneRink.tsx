import { useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent } from 'react'
import {
  BLUE_LINE_X,
  CORNER_RADIUS,
  END_BOARD_X,
  GOAL_X,
  HALF_WIDTH,
  MIN_DISTANCE,
  clampToOffensiveBounds,
  rinkToSvg,
  roundCoord,
  svgToRink,
  tryInteractiveShotGeometry,
} from '../lib/geometry.ts'
import type { ShotGeometry, ShotPoint, ShotSlot } from '../types/shot.ts'

export interface CompareRinkProps {
  activeSlot: ShotSlot
  shotA: { point: ShotPoint; geometry: ShotGeometry }
  shotB: { point: ShotPoint; geometry: ShotGeometry }
}

interface OffensiveZoneRinkProps {
  point: ShotPoint
  geometry: ShotGeometry
  onSelectPoint: (point: ShotPoint) => void
  onValidationError?: (message: string | null) => void
  selectionVersion?: number
  disabled?: boolean
  compare?: CompareRinkProps
}

const VIEW_BOX = '19 -47.5 85 95'
const BADGE_MIN_X = 23.2
const BADGE_MAX_X = 99.6
const BADGE_MIN_Y = -43.5
const BADGE_MAX_Y = 41.2
const CLOSE_SEPARATION_FT = 3.5
const COINCIDENT_SEPARATION_FT = 0.05

function clampBadgeOffset(
  markerSvgX: number,
  markerSvgY: number,
  dx: number,
  dy: number,
): { ox: number; oy: number } {
  const targetX = Math.min(BADGE_MAX_X, Math.max(BADGE_MIN_X, markerSvgX + dx))
  const targetY = Math.min(BADGE_MAX_Y, Math.max(BADGE_MIN_Y, markerSvgY + dy))
  return { ox: targetX - markerSvgX, oy: targetY - markerSvgY }
}
const FACEOFF_X = 69
const FACEOFF_Y = 22
const FACEOFF_RADIUS = 15
const DISTANCE_ARCS = [15, 30, 45, 60]

const ICE_PATH = [
  `M ${BLUE_LINE_X} ${-HALF_WIDTH}`,
  `L ${END_BOARD_X - CORNER_RADIUS} ${-HALF_WIDTH}`,
  `A ${CORNER_RADIUS} ${CORNER_RADIUS} 0 0 1 ${END_BOARD_X} ${-HALF_WIDTH + CORNER_RADIUS}`,
  `L ${END_BOARD_X} ${HALF_WIDTH - CORNER_RADIUS}`,
  `A ${CORNER_RADIUS} ${CORNER_RADIUS} 0 0 1 ${END_BOARD_X - CORNER_RADIUS} ${HALF_WIDTH}`,
  `L ${BLUE_LINE_X} ${HALF_WIDTH}`,
  'Z',
].join(' ')

// Crease: 6 ft radius centered at (89, 0) clipped at y = ±4 ft
const CREASE_SIDE_X = GOAL_X - Math.sqrt(6 ** 2 - 4 ** 2)
const CREASE_PATH = [
  `M ${GOAL_X} -4`,
  `L ${CREASE_SIDE_X.toFixed(3)} -4`,
  `A 6 6 0 0 0 ${CREASE_SIDE_X.toFixed(3)} 4`,
  `L ${GOAL_X} 4`,
  'Z',
].join(' ')

// Goalie trapezoid behind goal line (89, ±11) -> (100, ±14)
const TRAPEZOID_PATH = [
  `M ${GOAL_X} -11`,
  `L ${END_BOARD_X} -14`,
  `L ${END_BOARD_X} 14`,
  `L ${GOAL_X} 11`,
  'Z',
].join(' ')

function getSvgRinkPoint(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
): ShotPoint | null {
  const ctm = svg.getScreenCTM()
  if (!ctm) return null
  const pt = svg.createSVGPoint()
  pt.x = clientX
  pt.y = clientY
  const transformed = pt.matrixTransform(ctm.inverse())
  return svgToRink(transformed.x, transformed.y)
}

function buildAngleArcPath(
  point: ShotPoint,
  geometry: ShotGeometry,
): { path: string; labelX: number; labelY: number } | null {
  if (geometry.angle < 1 || geometry.distance <= 0) return null
  const r = Math.min(11, Math.max(4, geometry.distance * 0.4))
  const ux = (point.x - GOAL_X) / geometry.distance
  const uy = -point.y / geometry.distance
  const startX = GOAL_X - r
  const startY = 0
  const endX = GOAL_X + ux * r
  const endY = uy * r
  const sweepFlag = point.y >= 0 ? 1 : 0
  const path = `M ${startX.toFixed(2)} ${startY} A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 ${sweepFlag} ${endX.toFixed(2)} ${endY.toFixed(2)}`

  const halfAngleRad = ((geometry.angle / 2) * Math.PI) / 180
  const labelRadius = r + 3.4
  const labelX = GOAL_X - Math.cos(halfAngleRad) * labelRadius
  const labelY = (point.y >= 0 ? -1 : 1) * Math.sin(halfAngleRad) * labelRadius

  return { path, labelX, labelY }
}

function FaceoffCircle({ cx, cy }: { cx: number; cy: number }) {
  const tickOffsets = [-4, 4]
  return (
    <g aria-hidden="true">
      <circle
        cx={cx}
        cy={cy}
        r={FACEOFF_RADIUS}
        fill="none"
        stroke="#c92a2a"
        strokeWidth="0.45"
        strokeOpacity="0.82"
      />
      {/* Exterior hash marks */}
      {tickOffsets.map((dx) => (
        <g key={dx}>
          <line
            x1={cx + dx}
            y1={cy - FACEOFF_RADIUS}
            x2={cx + dx}
            y2={cy - FACEOFF_RADIUS - 2}
            stroke="#c92a2a"
            strokeWidth="0.45"
            strokeOpacity="0.82"
          />
          <line
            x1={cx + dx}
            y1={cy + FACEOFF_RADIUS}
            x2={cx + dx}
            y2={cy + FACEOFF_RADIUS + 2}
            stroke="#c92a2a"
            strokeWidth="0.45"
            strokeOpacity="0.82"
          />
        </g>
      ))}
      {/* Dot restraint L-marks */}
      {[
        { sx: -1, sy: -1 },
        { sx: 1, sy: -1 },
        { sx: -1, sy: 1 },
        { sx: 1, sy: 1 },
      ].map(({ sx, sy }) => (
        <path
          key={`${sx}-${sy}`}
          d={`M ${cx + sx * 2} ${cy + sy * 4.5} L ${cx + sx * 2} ${cy + sy * 1.6} L ${cx + sx * 5} ${cy + sy * 1.6}`}
          fill="none"
          stroke="#c92a2a"
          strokeWidth="0.38"
          strokeOpacity="0.82"
        />
      ))}
      <circle cx={cx} cy={cy} r={1.05} fill="#c92a2a" fillOpacity="0.9" />
    </g>
  )
}

export function OffensiveZoneRink({
  point,
  geometry,
  onSelectPoint,
  onValidationError,
  selectionVersion = 0,
  disabled = false,
  compare,
}: OffensiveZoneRinkProps) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const [hoverPoint, setHoverPoint] = useState<ShotPoint | null>(null)
  const [errorState, setErrorState] = useState<{
    message: string
    version: number
  } | null>(null)

  const activeSlot: ShotSlot | null = compare ? compare.activeSlot : null
  const activePoint = compare
    ? compare.activeSlot === 'A'
      ? compare.shotA.point
      : compare.shotB.point
    : point
  const activeGeometry = compare
    ? compare.activeSlot === 'A'
      ? compare.shotA.geometry
      : compare.shotB.geometry
    : geometry

  const localError =
    errorState && errorState.version === selectionVersion
      ? errorState.message
      : null

  const reportError = (message: string | null) => {
    setErrorState(message ? { message, version: selectionVersion } : null)
    onValidationError?.(message)
  }

  const handleMouseMove = (event: MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current) return
    const raw = getSvgRinkPoint(svgRef.current, event.clientX, event.clientY)
    if (!raw) return
    const rounded = { x: roundCoord(raw.x, 1), y: roundCoord(raw.y, 1) }
    const result = tryInteractiveShotGeometry(rounded.x, rounded.y)
    setHoverPoint(result.ok ? rounded : null)
  }

  const handleMouseLeave = () => {
    setHoverPoint(null)
  }

  const handleClick = (event: MouseEvent<SVGSVGElement>) => {
    if (disabled || !svgRef.current) return
    const raw = getSvgRinkPoint(svgRef.current, event.clientX, event.clientY)
    if (!raw) return
    const candidate = { x: roundCoord(raw.x, 1), y: roundCoord(raw.y, 1) }
    const result = tryInteractiveShotGeometry(candidate.x, candidate.y)
    if (!result.ok) {
      reportError(result.error)
      return
    }
    reportError(null)
    onSelectPoint(candidate)
  }

  const handleKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    if (disabled) return
    const step = event.shiftKey ? 5 : 1
    let nextX = activePoint.x
    let nextY = activePoint.y
    switch (event.key) {
      case 'ArrowRight':
        nextX += step
        break
      case 'ArrowLeft':
        nextX -= step
        break
      case 'ArrowUp':
        nextY += step
        break
      case 'ArrowDown':
        nextY -= step
        break
      default:
        return
    }
    event.preventDefault()
    const clamped = clampToOffensiveBounds(
      roundCoord(nextX, 1),
      roundCoord(nextY, 1),
    )
    const result = tryInteractiveShotGeometry(clamped.x, clamped.y)
    if (!result.ok) {
      reportError(result.error)
      return
    }
    reportError(null)
    onSelectPoint(clamped)
  }

  const hoverSvg = hoverPoint ? rinkToSvg(hoverPoint) : null
  const hoverGeom = hoverPoint
    ? tryInteractiveShotGeometry(hoverPoint.x, hoverPoint.y)
    : null
  const hoverColor = activeSlot === 'B' ? '#d97706' : '#0284c7'

  // Single shot derived SVG values
  const shotSvg = rinkToSvg(point)
  const angleArc = !compare ? buildAngleArcPath(point, geometry) : null

  // Compare mode derived SVG values
  const shotASvg = compare ? rinkToSvg(compare.shotA.point) : null
  const shotBSvg = compare ? rinkToSvg(compare.shotB.point) : null
  const separation = compare
    ? Math.hypot(
        compare.shotA.point.x - compare.shotB.point.x,
        compare.shotA.point.y - compare.shotB.point.y,
      )
    : Infinity
  const isClose = compare ? separation < CLOSE_SEPARATION_FT : false
  const isCoincident = compare ? separation < COINCIDENT_SEPARATION_FT : false

  const angleArcA = compare
    ? buildAngleArcPath(compare.shotA.point, compare.shotA.geometry)
    : null
  const angleArcB = compare
    ? buildAngleArcPath(compare.shotB.point, compare.shotB.geometry)
    : null

  const badgeOffsetA =
    compare && shotASvg
      ? isClose
        ? clampBadgeOffset(shotASvg.svgX, shotASvg.svgY, -4.4, -4.0)
        : clampBadgeOffset(
            shotASvg.svgX,
            shotASvg.svgY,
            0,
            shotASvg.svgY < -38.5 ? 4.4 : -4.4,
          )
      : { ox: 0, oy: 0 }

  const badgeOffsetB =
    compare && shotBSvg
      ? isClose
        ? clampBadgeOffset(shotBSvg.svgX, shotBSvg.svgY, 4.4, 4.0)
        : clampBadgeOffset(
            shotBSvg.svgX,
            shotBSvg.svgY,
            0,
            shotBSvg.svgY < -38.5 ? 4.4 : -4.4,
          )
      : { ox: 0, oy: 0 }

  const svgAriaLabel = compare
    ? `Interactive NHL offensive zone rink in compare mode. Shot A at x ${compare.shotA.point.x.toFixed(1)} feet, y ${compare.shotA.point.y.toFixed(1)} feet, ${compare.shotA.geometry.distance.toFixed(1)} feet from goal at ${compare.shotA.geometry.angle.toFixed(1)} degrees. Shot B at x ${compare.shotB.point.x.toFixed(1)} feet, y ${compare.shotB.point.y.toFixed(1)} feet, ${compare.shotB.geometry.distance.toFixed(1)} feet from goal at ${compare.shotB.geometry.angle.toFixed(1)} degrees.${isCoincident ? ' Shot A and Shot B are at the same position.' : ''} Currently editing Shot ${compare.activeSlot}. Click or use arrow keys to move Shot ${compare.activeSlot}.`
    : `Interactive NHL offensive zone rink. Selected shot at x ${point.x.toFixed(1)} feet, y ${point.y.toFixed(1)} feet, ${geometry.distance.toFixed(1)} feet from goal at ${geometry.angle.toFixed(1)} degrees. Click or use arrow keys to move the shot.`

  const renderMarkerA = () => {
    if (!compare || !shotASvg) return null
    const isActiveA = compare.activeSlot === 'A'
    return (
      <g
        key="marker-a"
        transform={`translate(${shotASvg.svgX} ${shotASvg.svgY})`}
        data-testid="shot-marker-a"
        data-active={isActiveA ? 'true' : 'false'}
        aria-hidden="true"
      >
        {isCoincident && !isActiveA && (
          <circle
            r={3.2}
            fill="none"
            stroke="#38bdf8"
            strokeWidth="0.6"
            strokeDasharray="1.1 0.8"
          />
        )}
        {isActiveA && (
          <circle
            r={3.1}
            className="shot-marker__pulse"
            fill="rgba(14, 165, 233, 0.32)"
          />
        )}
        <circle
          r={1.9}
          fill="#0f172a"
          stroke="#ffffff"
          strokeWidth={isActiveA ? 0.65 : 0.5}
          filter={isActiveA ? 'url(#shotGlow)' : undefined}
        />
        <circle r={0.85} fill="#38bdf8" />
        <g
          transform={`translate(${badgeOffsetA.ox.toFixed(2)} ${badgeOffsetA.oy.toFixed(2)})`}
          data-testid="shot-marker-a-badge"
        >
          <rect
            x={-2.2}
            y={-2.1}
            width={4.4}
            height={4.2}
            rx={1.2}
            fill="#0284c7"
            stroke="#f8fafc"
            strokeWidth="0.4"
          />
          <text
            x={0}
            y={0.2}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize="2.7"
            fontWeight="800"
            fill="#ffffff"
            fontFamily="Inter, ui-sans-serif, system-ui, sans-serif"
          >
            A
          </text>
        </g>
      </g>
    )
  }

  const renderMarkerB = () => {
    if (!compare || !shotBSvg) return null
    const isActiveB = compare.activeSlot === 'B'
    return (
      <g
        key="marker-b"
        transform={`translate(${shotBSvg.svgX} ${shotBSvg.svgY})`}
        data-testid="shot-marker-b"
        data-active={isActiveB ? 'true' : 'false'}
        aria-hidden="true"
      >
        {isCoincident && !isActiveB && (
          <rect
            x={-2.5}
            y={-2.5}
            width={5}
            height={5}
            rx={0.6}
            transform="rotate(45)"
            fill="none"
            stroke="#fbbf24"
            strokeWidth="0.6"
            strokeDasharray="1.1 0.8"
          />
        )}
        {isActiveB && (
          <circle
            r={3.2}
            className="shot-marker__pulse"
            fill="rgba(245, 158, 11, 0.34)"
          />
        )}
        <rect
          x={-1.6}
          y={-1.6}
          width={3.2}
          height={3.2}
          rx={0.35}
          transform="rotate(45)"
          fill="#451a03"
          stroke="#ffffff"
          strokeWidth={isActiveB ? 0.65 : 0.5}
          filter={isActiveB ? 'url(#shotGlowAmber)' : undefined}
        />
        <rect
          x={-0.68}
          y={-0.68}
          width={1.36}
          height={1.36}
          rx={0.15}
          transform="rotate(45)"
          fill="#fbbf24"
        />
        <g
          transform={`translate(${badgeOffsetB.ox.toFixed(2)} ${badgeOffsetB.oy.toFixed(2)})`}
          data-testid="shot-marker-b-badge"
        >
          <rect
            x={-2.2}
            y={-2.1}
            width={4.4}
            height={4.2}
            rx={1.2}
            fill="#d97706"
            stroke="#f8fafc"
            strokeWidth="0.4"
          />
          <text
            x={0}
            y={0.2}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize="2.7"
            fontWeight="800"
            fill="#ffffff"
            fontFamily="Inter, ui-sans-serif, system-ui, sans-serif"
          >
            B
          </text>
        </g>
      </g>
    )
  }

  return (
    <section className="rink-card" aria-labelledby="rink-heading">
      <div className="rink-card__header">
        <div>
          <h2 id="rink-heading" className="section-title">
            Offensive Zone Rink
          </h2>
          <p className="rink-card__hint">
            {compare
              ? `Clicking or using arrow keys moves Shot ${compare.activeSlot} only (x: 25–89 ft, y: −42.5–42.5 ft inside the 28 ft rounded corners).`
              : 'Click anywhere on the drawn ice in front of the goal line (x: 25–89 ft, y: −42.5–42.5 ft inside the 28 ft rounded corners; geometry formula uses the full rectangle). Use arrow keys to nudge when focused.'}
          </p>
        </div>
        <div className="rink-badge-group">
          {isCoincident && (
            <span
              className="coincident-pill"
              data-testid="coincident-indicator"
            >
              A &amp; B coincident
            </span>
          )}
          <div className="rink-badge" aria-live="polite">
            {hoverPoint && hoverGeom && hoverGeom.ok ? (
              <>
                <span className="rink-badge__label">
                  {compare ? `Moving ${compare.activeSlot}` : 'Cursor'}
                </span>
                <span className="rink-badge__value">
                  ({hoverPoint.x.toFixed(1)}, {hoverPoint.y.toFixed(1)}) ft ·{' '}
                  {hoverGeom.geometry.distance.toFixed(1)} ft ·{' '}
                  {hoverGeom.geometry.angle.toFixed(1)}°
                </span>
              </>
            ) : (
              <>
                <span className="rink-badge__label">
                  {compare ? `Selected ${compare.activeSlot}` : 'Selected'}
                </span>
                <span className="rink-badge__value">
                  ({activePoint.x.toFixed(1)}, {activePoint.y.toFixed(1)}) ft
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="rink-stage">
        <svg
          ref={svgRef}
          viewBox={VIEW_BOX}
          className="rink-svg"
          role="application"
          tabIndex={0}
          aria-label={svgAriaLabel}
          data-testid="offensive-zone-rink"
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          onClick={handleClick}
          onKeyDown={handleKeyDown}
        >
          <defs>
            <linearGradient id="iceSurface" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#e8f2fa" />
              <stop offset="55%" stopColor="#f3f8fc" />
              <stop offset="100%" stopColor="#e5f0f9" />
            </linearGradient>
            <clipPath id="iceClip">
              <path d={ICE_PATH} />
            </clipPath>
            <pattern
              id="behindGoalHatch"
              width="3"
              height="3"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="3"
                stroke="#475569"
                strokeWidth="0.9"
                strokeOpacity="0.22"
              />
            </pattern>
            <pattern
              id="netMesh"
              width="0.9"
              height="0.9"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 0.9 0 L 0 0 0 0.9"
                fill="none"
                stroke="#475569"
                strokeWidth="0.16"
                strokeOpacity="0.55"
              />
            </pattern>
            <filter id="shotGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="1.1" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter id="shotGlowAmber" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="1.1" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Main ice surface */}
          <path d={ICE_PATH} fill="url(#iceSurface)" />

          {/* Ice-clipped markings */}
          <g clipPath="url(#iceClip)">
            {/* Selection boundary clipped to the drawn rounded rink */}
            <rect
              x={BLUE_LINE_X}
              y={-HALF_WIDTH}
              width={GOAL_X - BLUE_LINE_X}
              height={HALF_WIDTH * 2}
              fill="rgba(56, 189, 248, 0.04)"
              stroke="#38bdf8"
              strokeWidth="0.3"
              strokeDasharray="1.4 1.2"
              strokeOpacity="0.45"
              data-testid="selection-domain-rect"
            />

            {/* Subtle distance reference arcs from goal center (89, 0) */}
            {DISTANCE_ARCS.map((r) => (
              <g key={r} aria-hidden="true">
                <circle
                  cx={GOAL_X}
                  cy={0}
                  r={r}
                  fill="none"
                  stroke="#64748b"
                  strokeWidth="0.22"
                  strokeDasharray="1.2 1.6"
                  strokeOpacity="0.32"
                />
                <text
                  x={GOAL_X - r + 0.8}
                  y={-0.9}
                  fontSize="2.2"
                  fill="#64748b"
                  fillOpacity="0.7"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {r} ft
                </text>
              </g>
            ))}

            {/* Shaded behind-goal-line region (disabled) */}
            <rect
              x={GOAL_X}
              y={-HALF_WIDTH}
              width={END_BOARD_X - GOAL_X}
              height={HALF_WIDTH * 2}
              fill="url(#behindGoalHatch)"
              aria-hidden="true"
            />
            <rect
              x={GOAL_X}
              y={-HALF_WIDTH}
              width={END_BOARD_X - GOAL_X}
              height={HALF_WIDTH * 2}
              fill="rgba(15, 23, 42, 0.14)"
              aria-hidden="true"
            />

            {/* Goalie trapezoid */}
            <path
              d={TRAPEZOID_PATH}
              fill="none"
              stroke="#c92a2a"
              strokeWidth="0.38"
              strokeOpacity="0.75"
              aria-hidden="true"
            />

            {/* Blue line at x = 25 */}
            <rect
              x={BLUE_LINE_X - 0.5}
              y={-HALF_WIDTH}
              width={1}
              height={HALF_WIDTH * 2}
              fill="#1d4ed8"
              fillOpacity="0.9"
              aria-hidden="true"
            />

            {/* Goal line at x = 89 */}
            <line
              x1={GOAL_X}
              y1={-HALF_WIDTH}
              x2={GOAL_X}
              y2={HALF_WIDTH}
              stroke="#dc2626"
              strokeWidth="0.55"
              aria-hidden="true"
            />

            {/* Faceoff circles */}
            <FaceoffCircle cx={FACEOFF_X} cy={-FACEOFF_Y} />
            <FaceoffCircle cx={FACEOFF_X} cy={FACEOFF_Y} />

            {/* Goal crease */}
            <path
              d={CREASE_PATH}
              fill="#7dd3fc"
              fillOpacity="0.65"
              stroke="#dc2626"
              strokeWidth="0.38"
              aria-hidden="true"
            />

            {/* Excluded 1 ft radius around goal center (89, 0) */}
            <circle
              cx={GOAL_X}
              cy={0}
              r={MIN_DISTANCE}
              fill="rgba(220, 38, 38, 0.18)"
              stroke="#991b1b"
              strokeWidth="0.25"
              strokeDasharray="0.45 0.35"
              aria-hidden="true"
            />

            {/* Goal net behind x = 89 */}
            <path
              d={`M ${GOAL_X} -3 L ${GOAL_X + 2.6} -2.8 Q ${GOAL_X + 3.4} -2.7 ${GOAL_X + 3.4} 0 Q ${GOAL_X + 3.4} 2.7 ${GOAL_X + 2.6} 2.8 L ${GOAL_X} 3`}
              fill="url(#netMesh)"
              stroke="#334155"
              strokeWidth="0.48"
              aria-hidden="true"
            />
            {/* Goal posts */}
            <circle cx={GOAL_X} cy={-3} r={0.45} fill="#dc2626" />
            <circle cx={GOAL_X} cy={3} r={0.45} fill="#dc2626" />

            {/* Subtle behind-goal label */}
            <text
              x={95.5}
              y={0}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize="2.1"
              fontWeight="600"
              fill="#475569"
              fillOpacity="0.82"
              transform="rotate(-90 95.5 0)"
              aria-hidden="true"
            >
              Behind goal line (disabled)
            </text>
          </g>

          {/* Outer boards border */}
          <path
            d={ICE_PATH}
            fill="none"
            stroke="#334155"
            strokeWidth="0.85"
            aria-hidden="true"
          />

          {/* Center-line reference from shot x to goal */}
          <line
            x1={
              compare
                ? Math.min(compare.shotA.point.x, compare.shotB.point.x)
                : activePoint.x
            }
            y1={0}
            x2={GOAL_X}
            y2={0}
            stroke="#0f172a"
            strokeWidth="0.34"
            strokeDasharray="1.2 1.2"
            strokeOpacity="0.38"
            aria-hidden="true"
          />

          {/* Angle arc(s) at goal */}
          {compare ? (
            <>
              {angleArcA && (
                <g aria-hidden="true">
                  <path
                    d={angleArcA.path}
                    fill="none"
                    stroke="#0284c7"
                    strokeWidth="0.52"
                    strokeOpacity={compare.activeSlot === 'A' ? 0.95 : 0.65}
                  />
                  {(!isCoincident || compare.activeSlot === 'A') && (
                    <text
                      x={angleArcA.labelX}
                      y={
                        isClose && !isCoincident
                          ? angleArcA.labelY - 1.6
                          : angleArcA.labelY
                      }
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize="2.35"
                      fontWeight="700"
                      fill="#0c4a6e"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {compare.shotA.geometry.angle.toFixed(1)}°
                    </text>
                  )}
                </g>
              )}
              {angleArcB && (
                <g aria-hidden="true">
                  <path
                    d={angleArcB.path}
                    fill="none"
                    stroke="#d97706"
                    strokeWidth="0.52"
                    strokeDasharray="1.6 1.0"
                    strokeOpacity={compare.activeSlot === 'B' ? 0.95 : 0.72}
                  />
                  {(!isCoincident || compare.activeSlot === 'B') && (
                    <text
                      x={angleArcB.labelX}
                      y={
                        isClose && !isCoincident
                          ? angleArcB.labelY + 1.6
                          : angleArcB.labelY
                      }
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize="2.35"
                      fontWeight="700"
                      fill="#92400e"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {compare.shotB.geometry.angle.toFixed(1)}°
                    </text>
                  )}
                </g>
              )}
            </>
          ) : (
            angleArc && (
              <g aria-hidden="true">
                <path
                  d={angleArc.path}
                  fill="none"
                  stroke="#0284c7"
                  strokeWidth="0.52"
                  strokeOpacity="0.92"
                />
                <text
                  x={angleArc.labelX}
                  y={angleArc.labelY}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize="2.45"
                  fontWeight="700"
                  fill="#0c4a6e"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {activeGeometry.angle.toFixed(1)}°
                </text>
              </g>
            )
          )}

          {/* Hover preview */}
          {hoverSvg && (
            <g pointerEvents="none" aria-hidden="true">
              <line
                x1={hoverSvg.svgX}
                y1={hoverSvg.svgY}
                x2={GOAL_X}
                y2={0}
                stroke={hoverColor}
                strokeWidth="0.35"
                strokeDasharray="1 1"
                strokeOpacity="0.55"
              />
              <circle
                cx={hoverSvg.svgX}
                cy={hoverSvg.svgY}
                r={1.35}
                fill="none"
                stroke={hoverColor}
                strokeWidth="0.4"
                strokeOpacity="0.7"
              />
            </g>
          )}

          {/* Shot vector line(s) and marker(s) */}
          {compare && shotASvg && shotBSvg ? (
            <>
              <line
                x1={shotASvg.svgX}
                y1={shotASvg.svgY}
                x2={GOAL_X}
                y2={0}
                stroke="#0369a1"
                strokeWidth="0.72"
                strokeLinecap="round"
                strokeOpacity={compare.activeSlot === 'A' ? 0.96 : 0.68}
                aria-hidden="true"
              />
              <line
                x1={shotBSvg.svgX}
                y1={shotBSvg.svgY}
                x2={GOAL_X}
                y2={0}
                stroke="#d97706"
                strokeWidth="0.68"
                strokeDasharray="2.2 1.4"
                strokeLinecap="round"
                strokeOpacity={compare.activeSlot === 'B' ? 0.96 : 0.8}
                aria-hidden="true"
              />
              {compare.activeSlot === 'A'
                ? [renderMarkerB(), renderMarkerA()]
                : [renderMarkerA(), renderMarkerB()]}
            </>
          ) : (
            <>
              {/* Shot vector line */}
              <line
                x1={shotSvg.svgX}
                y1={shotSvg.svgY}
                x2={GOAL_X}
                y2={0}
                stroke="#0369a1"
                strokeWidth="0.68"
                strokeLinecap="round"
                aria-hidden="true"
              />

              {/* Placed shot puck marker */}
              <g
                transform={`translate(${shotSvg.svgX} ${shotSvg.svgY})`}
                data-testid="shot-marker"
                filter="url(#shotGlow)"
                aria-hidden="true"
              >
                <circle
                  r={2.9}
                  className="shot-marker__pulse"
                  fill="rgba(14, 165, 233, 0.25)"
                />
                <circle r={1.85} fill="#0f172a" stroke="#ffffff" strokeWidth="0.6" />
                <circle r={0.72} fill="#38bdf8" />
              </g>
            </>
          )}

          {/* Axis labels */}
          <g
            fill="#94a3b8"
            fontSize="2.35"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            aria-hidden="true"
          >
            <text x={BLUE_LINE_X} y={HALF_WIDTH + 3.4} textAnchor="middle">
              x=25 (blue)
            </text>
            <text x={57} y={HALF_WIDTH + 3.4} textAnchor="middle">
              Attack →
            </text>
            <text x={GOAL_X} y={HALF_WIDTH + 3.4} textAnchor="middle">
              x=89 (goal)
            </text>
            <text x={BLUE_LINE_X - 1.5} y={-HALF_WIDTH + 2} textAnchor="end">
              +42.5
            </text>
            <text x={BLUE_LINE_X - 1.5} y={0.8} textAnchor="end">
              y=0
            </text>
            <text x={BLUE_LINE_X - 1.5} y={HALF_WIDTH - 0.5} textAnchor="end">
              −42.5
            </text>
          </g>
        </svg>
      </div>

      <div className="rink-footer">
        <div className="rink-legend">
          {compare ? (
            <>
              <span className="legend-item">
                <span className="legend-dot legend-dot--shot-a" /> Shot A (circle,
                solid)
              </span>
              <span className="legend-item">
                <span className="legend-dot legend-dot--shot-b" /> Shot B
                (diamond, dashed)
              </span>
              <span className="legend-item">
                <span className="legend-dot legend-dot--excluded" /> 1 ft goal
                exclusion
              </span>
            </>
          ) : (
            <>
              <span className="legend-item">
                <span className="legend-dot legend-dot--shot" /> Shot position
              </span>
              <span className="legend-item">
                <span className="legend-line" /> Distance line to (89, 0)
              </span>
              <span className="legend-item">
                <span className="legend-dot legend-dot--excluded" /> 1 ft goal
                exclusion
              </span>
            </>
          )}
        </div>
        {localError && (
          <p className="inline-error" role="alert" data-testid="rink-error">
            {localError}
          </p>
        )}
      </div>
    </section>
  )
}
