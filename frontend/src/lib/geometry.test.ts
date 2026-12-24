import { describe, expect, it } from 'vitest'
import {
  ERROR_OUTSIDE_BOARDS,
  ERROR_OUT_OF_ZONE,
  ERROR_TOO_CLOSE,
  GeometryError,
  isInsideRinkBoards,
  rinkToSvg,
  shotGeometry,
  svgToRink,
  tryInteractiveShotGeometry,
} from './geometry.ts'
import { SHOT_PRESETS } from '../types/shot.ts'

describe('shotGeometry (parity with nhl_shot_quality.geometry)', () => {
  it('computes straight-ahead shot from (69, 0) as 20 ft, 0 deg', () => {
    const result = shotGeometry(69, 0)
    expect(result.distance).toBeCloseTo(20, 6)
    expect(result.angle).toBeCloseTo(0, 6)
  })

  it('increases distance and angle when moving off-center', () => {
    const center = shotGeometry(69, 0)
    const angled = shotGeometry(69, 20)
    expect(angled.distance).toBeGreaterThan(center.distance)
    expect(angled.angle).toBeGreaterThan(center.angle)
    expect(angled.angle).toBeCloseTo(45, 6)
  })

  it('is symmetric across left and right sides of the ice', () => {
    expect(shotGeometry(65, 15)).toEqual(shotGeometry(65, -15))
  })

  it('accepts boundary points inside the builder domain', () => {
    expect(shotGeometry(25, 0)).toEqual({ distance: 64, angle: 0 })
    const corner = shotGeometry(25, 42.5)
    expect(corner.distance).toBeCloseTo(Math.hypot(64, 42.5), 6)
    expect(shotGeometry(88, 0)).toEqual({ distance: 1, angle: 0 })
    expect(shotGeometry(89, 1)).toEqual({ distance: 1, angle: 90 })
    expect(shotGeometry(89, -1)).toEqual({ distance: 1, angle: 90 })
  })

  it.each([
    [90, 0, ERROR_OUT_OF_ZONE],
    [15, 0, ERROR_OUT_OF_ZONE],
    [24.9, 0, ERROR_OUT_OF_ZONE],
    [80, 43, ERROR_OUT_OF_ZONE],
    [80, -43, ERROR_OUT_OF_ZONE],
    [89, 0, ERROR_TOO_CLOSE],
    [89, 0.5, ERROR_TOO_CLOSE],
    [Number.NaN, 0, ERROR_OUT_OF_ZONE],
    [69, Number.POSITIVE_INFINITY, ERROR_OUT_OF_ZONE],
  ])('rejects invalid point (%s, %s)', (x, y, expectedMessage) => {
    expect(() => shotGeometry(x, y)).toThrowError(GeometryError)
    expect(() => shotGeometry(x, y)).toThrowError(expectedMessage)
  })

  it('round-trips rink and SVG coordinate transforms', () => {
    const point = { x: 69, y: 22 }
    const svg = rinkToSvg(point)
    expect(svg).toEqual({ svgX: 69, svgY: -22 })
    expect(svgToRink(svg.svgX, svg.svgY)).toEqual(point)
  })
})

describe('tryInteractiveShotGeometry (drawn rounded end-board boundary)', () => {
  it('keeps rectangular shotGeometry parity even in rounded corner cutouts', () => {
    expect(shotGeometry(86.2, 40.9).distance).toBeCloseTo(
      Math.hypot(89 - 86.2, 40.9),
      6,
    )
    expect(shotGeometry(86.2, -40.9)).toEqual(shotGeometry(86.2, 40.9))
  })

  it.each([
    [86.2, 40.9],
    [86.2, -40.9],
    [89, 36.8],
    [89, -36.8],
    [72.1, 42.5],
    [72.1, -42.5],
  ])('rejects outside-boards corner point (%s, %s)', (x, y) => {
    expect(isInsideRinkBoards(x, y)).toBe(false)
    expect(tryInteractiveShotGeometry(x, y)).toEqual({
      ok: false,
      error: ERROR_OUTSIDE_BOARDS,
    })
  })

  it.each([
    [72, 42.5],
    [72, -42.5],
    [89, 14.5],
    [89, -14.5],
    [89, 36.7],
    [89, -36.7],
    [88.8, 36.9],
    [88.8, -36.9],
    [88.5, 36.7],
    [88.5, -36.7],
    [84, 24],
  ])('accepts valid boundary and sharp-angle point (%s, %s)', (x, y) => {
    expect(isInsideRinkBoards(x, y)).toBe(true)
    const result = tryInteractiveShotGeometry(x, y)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.geometry).toEqual(shotGeometry(x, y))
    }
  })

  it('keeps all current presets inside the drawn rink', () => {
    for (const preset of SHOT_PRESETS) {
      expect(
        tryInteractiveShotGeometry(preset.point.x, preset.point.y).ok,
      ).toBe(true)
    }
  })
})
