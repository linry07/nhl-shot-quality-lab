import {
  BLUE_LINE_X,
  CORNER_RADIUS,
  END_BOARD_X,
  GOAL_X,
  HALF_WIDTH,
} from '../../lib/geometry.ts'

const HALF_RINK_ICE_PATH = [
  `M 0 ${-HALF_WIDTH}`,
  `L ${END_BOARD_X - CORNER_RADIUS} ${-HALF_WIDTH}`,
  `A ${CORNER_RADIUS} ${CORNER_RADIUS} 0 0 1 ${END_BOARD_X} ${-HALF_WIDTH + CORNER_RADIUS}`,
  `L ${END_BOARD_X} ${HALF_WIDTH - CORNER_RADIUS}`,
  `A ${CORNER_RADIUS} ${CORNER_RADIUS} 0 0 1 ${END_BOARD_X - CORNER_RADIUS} ${HALF_WIDTH}`,
  `L 0 ${HALF_WIDTH}`,
  'Z',
].join(' ')

const CREASE_SIDE_X = GOAL_X - Math.sqrt(6 ** 2 - 4 ** 2)
const CREASE_PATH = [
  `M ${GOAL_X} -4`,
  `L ${CREASE_SIDE_X.toFixed(3)} -4`,
  `A 6 6 0 0 0 ${CREASE_SIDE_X.toFixed(3)} 4`,
  `L ${GOAL_X} 4`,
  'Z',
].join(' ')

const TRAPEZOID_PATH = [
  `M ${GOAL_X} -11`,
  `L ${END_BOARD_X} -14`,
  `L ${END_BOARD_X} 14`,
  `L ${GOAL_X} 11`,
  'Z',
].join(' ')

const DISTANCE_ARCS = [15, 30, 45, 60]

interface HalfRinkMarkingsProps {
  hatchId: string
  compact?: boolean
}

/**
 * Shared normalized half-rink SVG markings (goal at (89, 0), blue line x=25,
 * end boards x=100, width y in [-42.5, +42.5], +y up / SVG y inverted).
 * Reuses constants from frontend/src/lib/geometry.ts with zero clamping.
 */
export function HalfRinkMarkings({
  hatchId,
  compact = false,
}: HalfRinkMarkingsProps) {
  return (
    <>
      <defs>
        <pattern
          id={hatchId}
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
            stroke="#94a3b8"
            strokeWidth="0.7"
            strokeOpacity="0.22"
          />
        </pattern>
      </defs>

      {/* Outside-board guide rectangle */}
      <rect
        x={0}
        y={-HALF_WIDTH}
        width={END_BOARD_X}
        height={HALF_WIDTH * 2}
        fill="rgba(15, 23, 42, 0.35)"
        stroke="rgba(148, 163, 184, 0.2)"
        strokeDasharray="1.5 1.5"
        strokeWidth="0.3"
        aria-hidden="true"
      />

      {/* Main half-ice surface (x: 0..100, 28 ft rounded end corners) */}
      <path
        d={HALF_RINK_ICE_PATH}
        fill="#0f1f36"
        stroke="#64748b"
        strokeWidth="0.7"
      />

      {/* Neutral / outside-OZ tint (x < 25) */}
      <rect
        x={0}
        y={-HALF_WIDTH}
        width={BLUE_LINE_X}
        height={HALF_WIDTH * 2}
        fill="rgba(148, 163, 184, 0.08)"
        aria-hidden="true"
      />
      {!compact && (
        <text
          x={12.5}
          y={-39}
          textAnchor="middle"
          fontSize="2.2"
          fill="#94a3b8"
          fontWeight="600"
          aria-hidden="true"
        >
          x &lt; 25 (Outside OZ)
        </text>
      )}

      {/* Behind-goal hatched region (x > 89) */}
      <rect
        x={GOAL_X}
        y={-HALF_WIDTH}
        width={END_BOARD_X - GOAL_X}
        height={HALF_WIDTH * 2}
        fill={`url(#${hatchId})`}
        aria-hidden="true"
      />
      <text
        x={95.5}
        y={0}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={compact ? '2.0' : '2.1'}
        fontWeight="600"
        fill="#cbd5e1"
        fillOpacity="0.65"
        transform="rotate(-90 95.5 0)"
        aria-hidden="true"
      >
        Behind goal (x &gt; 89)
      </text>

      {/* Distance reference arcs */}
      {DISTANCE_ARCS.map((r) => (
        <circle
          key={r}
          cx={GOAL_X}
          cy={0}
          r={r}
          fill="none"
          stroke="#64748b"
          strokeWidth="0.22"
          strokeDasharray="1.2 1.8"
          strokeOpacity="0.35"
          aria-hidden="true"
        />
      ))}

      {/* Center red line, blue line, goal line */}
      <line
        x1={0}
        y1={-HALF_WIDTH}
        x2={0}
        y2={HALF_WIDTH}
        stroke="#ef4444"
        strokeWidth="0.6"
        strokeOpacity="0.7"
        aria-hidden="true"
      />
      <rect
        x={BLUE_LINE_X - 0.5}
        y={-HALF_WIDTH}
        width={1}
        height={HALF_WIDTH * 2}
        fill="#2563eb"
        fillOpacity="0.85"
        aria-hidden="true"
      />
      <line
        x1={GOAL_X}
        y1={-HALF_WIDTH}
        x2={GOAL_X}
        y2={HALF_WIDTH}
        stroke="#ef4444"
        strokeWidth="0.55"
        aria-hidden="true"
      />

      {/* Trapezoid, faceoff circles, crease, net */}
      <path
        d={TRAPEZOID_PATH}
        fill="none"
        stroke="#ef4444"
        strokeWidth="0.32"
        strokeOpacity="0.55"
        aria-hidden="true"
      />
      {[-22, 22].map((cy) => (
        <circle
          key={cy}
          cx={69}
          cy={cy}
          r={15}
          fill="none"
          stroke="#ef4444"
          strokeWidth="0.36"
          strokeOpacity="0.55"
          aria-hidden="true"
        />
      ))}
      <path
        d={CREASE_PATH}
        fill="rgba(56, 189, 248, 0.28)"
        stroke="#ef4444"
        strokeWidth="0.32"
        aria-hidden="true"
      />
      <path
        d={`M ${GOAL_X} -3 L ${GOAL_X + 2.6} -2.8 Q ${GOAL_X + 3.4} -2.7 ${GOAL_X + 3.4} 0 Q ${GOAL_X + 3.4} 2.7 ${GOAL_X + 2.6} 2.8 L ${GOAL_X} 3`}
        fill="rgba(148, 163, 184, 0.16)"
        stroke="#cbd5e1"
        strokeWidth="0.4"
        aria-hidden="true"
      />

      {/* Wing / boards labels */}
      <text
        x={50}
        y={-44.1}
        textAnchor="middle"
        fontSize={compact ? '1.85' : '1.9'}
        fill="#64748b"
        aria-hidden="true"
      >
        +y (Left Wing) · Boards y = +42.5 ft
      </text>
      <text
        x={50}
        y={45.2}
        textAnchor="middle"
        fontSize={compact ? '1.85' : '1.9'}
        fill="#64748b"
        aria-hidden="true"
      >
        −y (Right Wing) · Boards y = −42.5 ft
      </text>
    </>
  )
}
