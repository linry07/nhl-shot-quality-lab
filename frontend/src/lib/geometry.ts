import type { ShotGeometry, ShotPoint } from '../types/shot.ts'

/**
 * Exact TypeScript mirror of src/nhl_shot_quality/geometry.py.
 *
 * Attack-normalized NHL rink coordinates in feet (200 x 85 ft total):
 * - Offensive blue line at x = 25
 * - Goal center at x = 89, y = 0
 * - Side boards at y = -42.5 and y = +42.5
 * - Valid shot domain: 25 <= x <= 89, -42.5 <= y <= 42.5, distance >= 1.0
 */
export const BLUE_LINE_X = 25.0
export const GOAL_X = 89.0
export const END_BOARD_X = 100.0
export const HALF_WIDTH = 42.5
export const MIN_DISTANCE = 1.0
export const CORNER_RADIUS = 28.0
export const CORNER_CENTER_X = END_BOARD_X - CORNER_RADIUS
export const CORNER_CENTER_ABS_Y = HALF_WIDTH - CORNER_RADIUS

export const ERROR_OUT_OF_ZONE =
  'Select a point in the offensive zone, in front of the goal line'
export const ERROR_TOO_CLOSE =
  'Select a shot point at least 1 foot from the center of the goal'
export const ERROR_OUTSIDE_BOARDS =
  'Select a point inside the rounded rink boards'

export class GeometryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GeometryError'
  }
}

export function shotGeometry(x: number, y: number): ShotGeometry {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    x < BLUE_LINE_X ||
    x > GOAL_X ||
    y < -HALF_WIDTH ||
    y > HALF_WIDTH
  ) {
    throw new GeometryError(ERROR_OUT_OF_ZONE)
  }

  const distance = Math.hypot(GOAL_X - x, y)
  if (distance < MIN_DISTANCE) {
    throw new GeometryError(ERROR_TOO_CLOSE)
  }

  const angle = (Math.atan2(Math.abs(y), GOAL_X - x) * 180) / Math.PI
  return { distance, angle }
}

export function tryShotGeometry(
  x: number,
  y: number,
): { ok: true; geometry: ShotGeometry } | { ok: false; error: string } {
  try {
    return { ok: true, geometry: shotGeometry(x, y) }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : ERROR_OUT_OF_ZONE,
    }
  }
}

export function isValidShotPoint(x: number, y: number): boolean {
  return tryShotGeometry(x, y).ok
}

/**
 * Checks whether a point lies inside (or on) the drawn rounded-end rink boards.
 * Matches ICE_PATH in OffensiveZoneRink.tsx (corner radius 28 ft centered at
 * x = 72, |y| = 14.5). UI-only check; shotGeometry() remains an exact mirror
 * of src/nhl_shot_quality/geometry.py.
 */
export function isInsideRinkBoards(x: number, y: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false
  if (x < BLUE_LINE_X || x > END_BOARD_X || Math.abs(y) > HALF_WIDTH) {
    return false
  }
  const absY = Math.abs(y)
  if (x > CORNER_CENTER_X && absY > CORNER_CENTER_ABS_Y) {
    return (
      Math.hypot(x - CORNER_CENTER_X, absY - CORNER_CENTER_ABS_Y) <=
      CORNER_RADIUS
    )
  }
  return true
}

export function tryInteractiveShotGeometry(
  x: number,
  y: number,
): { ok: true; geometry: ShotGeometry } | { ok: false; error: string } {
  const result = tryShotGeometry(x, y)
  if (!result.ok) {
    return result
  }
  if (!isInsideRinkBoards(x, y)) {
    return { ok: false, error: ERROR_OUTSIDE_BOARDS }
  }
  return result
}

export function roundCoord(value: number, decimals = 1): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

/**
 * SVG orientation: attack right (+x goes right), +y goes up (left wing
 * when facing the net), so svgX = x and svgY = -y.
 */
export function rinkToSvg(point: ShotPoint): { svgX: number; svgY: number } {
  return { svgX: point.x, svgY: -point.y }
}

export function svgToRink(svgX: number, svgY: number): ShotPoint {
  return { x: svgX, y: svgY === 0 ? 0 : -svgY }
}

export function clampToOffensiveBounds(x: number, y: number): ShotPoint {
  return {
    x: Math.min(GOAL_X, Math.max(BLUE_LINE_X, x)),
    y: Math.min(HALF_WIDTH, Math.max(-HALF_WIDTH, y)),
  }
}
