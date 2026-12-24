import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { OffensiveZoneRink } from './OffensiveZoneRink.tsx'
import {
  ERROR_OUTSIDE_BOARDS,
  ERROR_OUT_OF_ZONE,
  ERROR_TOO_CLOSE,
  shotGeometry,
} from '../lib/geometry.ts'

function stubSvgCtm(svg: SVGSVGElement) {
  const createSVGPoint = () => ({
    x: 0,
    y: 0,
    matrixTransform(this: { x: number; y: number }) {
      return { x: this.x, y: this.y }
    },
  })
  const getScreenCTM = () => ({
    inverse: () => ({}),
  })
  Object.defineProperty(svg, 'createSVGPoint', {
    configurable: true,
    value: createSVGPoint,
  })
  Object.defineProperty(svg, 'getScreenCTM', {
    configurable: true,
    value: getScreenCTM,
  })
}

describe('OffensiveZoneRink', () => {
  it('renders shot marker at the SVG-mapped coordinates', () => {
    const point = { x: 69, y: 22 }
    render(
      <OffensiveZoneRink
        point={point}
        geometry={shotGeometry(point.x, point.y)}
        onSelectPoint={vi.fn()}
      />,
    )
    const marker = screen.getByTestId('shot-marker')
    expect(marker).toHaveAttribute('transform', 'translate(69 -22)')
  })

  it('maps valid SVG clicks to rink coordinates and calls onSelectPoint', () => {
    const onSelectPoint = vi.fn()
    render(
      <OffensiveZoneRink
        point={{ x: 69, y: 0 }}
        geometry={shotGeometry(69, 0)}
        onSelectPoint={onSelectPoint}
      />,
    )
    const svg = screen.getByTestId('offensive-zone-rink') as unknown as SVGSVGElement
    stubSvgCtm(svg)

    fireEvent.click(svg, { clientX: 60, clientY: -15 })
    expect(onSelectPoint).toHaveBeenCalledWith({ x: 60, y: 15 })
    expect(screen.queryByTestId('rink-error')).not.toBeInTheDocument()
  })

  it('rejects clicks behind goal line or inside 1 ft goal exclusion', () => {
    const onSelectPoint = vi.fn()
    render(
      <OffensiveZoneRink
        point={{ x: 69, y: 0 }}
        geometry={shotGeometry(69, 0)}
        onSelectPoint={onSelectPoint}
      />,
    )
    const svg = screen.getByTestId('offensive-zone-rink') as unknown as SVGSVGElement
    stubSvgCtm(svg)

    // Behind goal line (x = 92 > 89)
    fireEvent.click(svg, { clientX: 92, clientY: 0 })
    expect(onSelectPoint).not.toHaveBeenCalled()
    expect(screen.getByTestId('rink-error')).toHaveTextContent(ERROR_OUT_OF_ZONE)

    // Inside 1 ft radius of goal center (89, 0)
    fireEvent.click(svg, { clientX: 88.8, clientY: 0.2 })
    expect(onSelectPoint).not.toHaveBeenCalled()
    expect(screen.getByTestId('rink-error')).toHaveTextContent(ERROR_TOO_CLOSE)
  })

  it('supports arrow-key nudging by 1 ft and Shift+Arrow by 5 ft', () => {
    const onSelectPoint = vi.fn()
    render(
      <OffensiveZoneRink
        point={{ x: 69, y: 0 }}
        geometry={shotGeometry(69, 0)}
        onSelectPoint={onSelectPoint}
      />,
    )
    const svg = screen.getByTestId('offensive-zone-rink')

    fireEvent.keyDown(svg, { key: 'ArrowRight' })
    expect(onSelectPoint).toHaveBeenLastCalledWith({ x: 70, y: 0 })

    fireEvent.keyDown(svg, { key: 'ArrowUp', shiftKey: true })
    expect(onSelectPoint).toHaveBeenLastCalledWith({ x: 69, y: 5 })
  })

  it('clips the dashed selection rectangle to iceClip', () => {
    render(
      <OffensiveZoneRink
        point={{ x: 69, y: 0 }}
        geometry={shotGeometry(69, 0)}
        onSelectPoint={vi.fn()}
      />,
    )
    const rect = screen.getByTestId('selection-domain-rect')
    expect(rect.parentElement).toHaveAttribute('clip-path', 'url(#iceClip)')
  })

  it('rejects clicks and hover previews outside both rounded end-board corners', () => {
    const onSelectPoint = vi.fn()
    render(
      <OffensiveZoneRink
        point={{ x: 69, y: 0 }}
        geometry={shotGeometry(69, 0)}
        onSelectPoint={onSelectPoint}
      />,
    )
    const svg = screen.getByTestId('offensive-zone-rink') as unknown as SVGSVGElement
    stubSvgCtm(svg)

    // Upper corner (rink x=86.2, y=40.9 -> svgY=-40.9)
    fireEvent.mouseMove(svg, { clientX: 86.2, clientY: -40.9 })
    expect(screen.getByText('Selected')).toBeInTheDocument()
    expect(screen.queryByText('Cursor')).not.toBeInTheDocument()
    fireEvent.click(svg, { clientX: 86.2, clientY: -40.9 })
    expect(onSelectPoint).not.toHaveBeenCalled()
    expect(screen.getByTestId('rink-error')).toHaveTextContent(ERROR_OUTSIDE_BOARDS)

    // Lower corner (rink x=86.2, y=-40.9 -> svgY=40.9)
    fireEvent.mouseMove(svg, { clientX: 86.2, clientY: 40.9 })
    expect(screen.getByText('Selected')).toBeInTheDocument()
    expect(screen.queryByText('Cursor')).not.toBeInTheDocument()
    fireEvent.click(svg, { clientX: 86.2, clientY: 40.9 })
    expect(onSelectPoint).not.toHaveBeenCalled()
    expect(screen.getByTestId('rink-error')).toHaveTextContent(ERROR_OUTSIDE_BOARDS)

    // Valid sharp angle on goal line inside rounded arc clears error
    fireEvent.click(svg, { clientX: 89, clientY: -36.7 })
    expect(onSelectPoint).toHaveBeenCalledWith({ x: 89, y: 36.7 })
    expect(screen.queryByTestId('rink-error')).not.toBeInTheDocument()
  })

  it('rejects keyboard nudges that step outside the rounded end boards', () => {
    const onSelectPoint = vi.fn()
    const { rerender } = render(
      <OffensiveZoneRink
        point={{ x: 86, y: 38 }}
        geometry={shotGeometry(86, 38)}
        onSelectPoint={onSelectPoint}
      />,
    )
    const svg = screen.getByTestId('offensive-zone-rink')

    // Shift+ArrowRight clamps to (89, 38), outside the rounded corner
    fireEvent.keyDown(svg, { key: 'ArrowRight', shiftKey: true })
    expect(onSelectPoint).not.toHaveBeenCalled()
    expect(screen.getByTestId('rink-error')).toHaveTextContent(ERROR_OUTSIDE_BOARDS)

    // Lower corner: ArrowDown from (80, -41) -> (80, -42), outside the rounded corner
    rerender(
      <OffensiveZoneRink
        point={{ x: 80, y: -41 }}
        geometry={shotGeometry(80, -41)}
        onSelectPoint={onSelectPoint}
      />,
    )
    fireEvent.keyDown(svg, { key: 'ArrowDown' })
    expect(onSelectPoint).not.toHaveBeenCalled()
    expect(screen.getByTestId('rink-error')).toHaveTextContent(ERROR_OUTSIDE_BOARDS)
  })

  it('clears a stale rink error when selectionVersion increments and does not resurrect it', () => {
    const onSelectPoint = vi.fn()
    const { rerender } = render(
      <OffensiveZoneRink
        point={{ x: 69, y: 0 }}
        geometry={shotGeometry(69, 0)}
        onSelectPoint={onSelectPoint}
        selectionVersion={0}
      />,
    )
    const svg = screen.getByTestId('offensive-zone-rink') as unknown as SVGSVGElement
    stubSvgCtm(svg)

    fireEvent.click(svg, { clientX: 86.2, clientY: -40.9 })
    expect(screen.getByTestId('rink-error')).toHaveTextContent(ERROR_OUTSIDE_BOARDS)

    // External valid selection to a different point clears error
    rerender(
      <OffensiveZoneRink
        point={{ x: 79, y: 0 }}
        geometry={shotGeometry(79, 0)}
        onSelectPoint={onSelectPoint}
        selectionVersion={1}
      />,
    )
    expect(screen.queryByTestId('rink-error')).not.toBeInTheDocument()

    // Returning to the original point does not resurrect the old error
    rerender(
      <OffensiveZoneRink
        point={{ x: 69, y: 0 }}
        geometry={shotGeometry(69, 0)}
        onSelectPoint={onSelectPoint}
        selectionVersion={2}
      />,
    )
    expect(screen.queryByTestId('rink-error')).not.toBeInTheDocument()

    // Same-coordinate re-selection also clears error
    fireEvent.click(svg, { clientX: 86.2, clientY: -40.9 })
    expect(screen.getByTestId('rink-error')).toHaveTextContent(ERROR_OUTSIDE_BOARDS)
    rerender(
      <OffensiveZoneRink
        point={{ x: 69, y: 0 }}
        geometry={shotGeometry(69, 0)}
        onSelectPoint={onSelectPoint}
        selectionVersion={3}
      />,
    )
    expect(screen.queryByTestId('rink-error')).not.toBeInTheDocument()
  })

  it('renders both labeled A and B markers with distinct encoding in compare mode', () => {
    const pointA = { x: 69, y: 12 }
    const pointB = { x: 79, y: -8 }
    render(
      <OffensiveZoneRink
        point={pointA}
        geometry={shotGeometry(pointA.x, pointA.y)}
        onSelectPoint={vi.fn()}
        compare={{
          activeSlot: 'A',
          shotA: { point: pointA, geometry: shotGeometry(pointA.x, pointA.y) },
          shotB: { point: pointB, geometry: shotGeometry(pointB.x, pointB.y) },
        }}
      />,
    )

    const markerA = screen.getByTestId('shot-marker-a')
    const markerB = screen.getByTestId('shot-marker-b')
    expect(markerA).toHaveAttribute('transform', 'translate(69 -12)')
    expect(markerB).toHaveAttribute('transform', 'translate(79 8)')
    expect(markerA).toHaveAttribute('data-active', 'true')
    expect(markerB).toHaveAttribute('data-active', 'false')
    expect(screen.getByTestId('shot-marker-a-badge')).toHaveTextContent('A')
    expect(screen.getByTestId('shot-marker-b-badge')).toHaveTextContent('B')
    expect(screen.queryByTestId('shot-marker')).not.toBeInTheDocument()
    expect(screen.queryByTestId('coincident-indicator')).not.toBeInTheDocument()

    // Shot A uses circle puck, Shot B uses rotated diamond
    expect(markerA.querySelector('circle[fill="#38bdf8"]')).toBeInTheDocument()
    expect(markerB.querySelector('rect[fill="#fbbf24"]')).toBeInTheDocument()

    // Distance lines: solid for A, dashed for B
    const svg = screen.getByTestId('offensive-zone-rink')
    expect(svg.querySelector('line[stroke="#d97706"]')).toHaveAttribute(
      'stroke-dasharray',
      '2.2 1.4',
    )
    expect(svg.querySelector('line[stroke="#0369a1"]')).not.toHaveAttribute(
      'stroke-dasharray',
    )
  })

  it('moves only the active shot on clicks (including clicking the inactive marker) and keyboard arrows', () => {
    const onSelectPoint = vi.fn()
    const pointA = { x: 69, y: 0 }
    const pointB = { x: 79, y: 0 }
    render(
      <OffensiveZoneRink
        point={pointB}
        geometry={shotGeometry(pointB.x, pointB.y)}
        onSelectPoint={onSelectPoint}
        compare={{
          activeSlot: 'B',
          shotA: { point: pointA, geometry: shotGeometry(pointA.x, pointA.y) },
          shotB: { point: pointB, geometry: shotGeometry(pointB.x, pointB.y) },
        }}
      />,
    )

    const svg = screen.getByTestId('offensive-zone-rink') as unknown as SVGSVGElement
    stubSvgCtm(svg)

    // Clicking directly on Shot A's position repositions active Shot B there
    fireEvent.click(svg, { clientX: 69, clientY: 0 })
    expect(onSelectPoint).toHaveBeenLastCalledWith({ x: 69, y: 0 })

    // Keyboard arrow nudges Shot B (79, 0) -> (74, 0), not Shot A
    fireEvent.keyDown(svg, { key: 'ArrowLeft', shiftKey: true })
    expect(onSelectPoint).toHaveBeenLastCalledWith({ x: 74, y: 0 })

    // Validation still rejects invalid clicks for active Shot B
    fireEvent.click(svg, { clientX: 86.2, clientY: -40.9 })
    expect(screen.getByTestId('rink-error')).toHaveTextContent(ERROR_OUTSIDE_BOARDS)
    expect(onSelectPoint).toHaveBeenCalledTimes(2)
  })

  it('keeps true marker coordinates, offsets badges, and announces coincident shots', () => {
    const shared = { x: 69, y: 0 }
    render(
      <OffensiveZoneRink
        point={shared}
        geometry={shotGeometry(shared.x, shared.y)}
        onSelectPoint={vi.fn()}
        compare={{
          activeSlot: 'A',
          shotA: { point: shared, geometry: shotGeometry(shared.x, shared.y) },
          shotB: { point: shared, geometry: shotGeometry(shared.x, shared.y) },
        }}
      />,
    )

    const markerA = screen.getByTestId('shot-marker-a')
    const markerB = screen.getByTestId('shot-marker-b')
    expect(markerA).toHaveAttribute('transform', 'translate(69 0)')
    expect(markerB).toHaveAttribute('transform', 'translate(69 0)')

    const badgeA = screen.getByTestId('shot-marker-a-badge')
    const badgeB = screen.getByTestId('shot-marker-b-badge')
    expect(badgeA.getAttribute('transform')).not.toBe(
      badgeB.getAttribute('transform'),
    )
    expect(screen.getByTestId('coincident-indicator')).toHaveTextContent(
      /A & B coincident/i,
    )
    expect(screen.getByTestId('offensive-zone-rink')).toHaveAttribute(
      'aria-label',
      expect.stringMatching(/same position/i),
    )
  })

  it('clamps coincident badge offsets inside the SVG viewBox near rink edges', () => {
    const edgePoint = { x: 25, y: 42.5 }
    render(
      <OffensiveZoneRink
        point={edgePoint}
        geometry={shotGeometry(edgePoint.x, edgePoint.y)}
        onSelectPoint={vi.fn()}
        compare={{
          activeSlot: 'A',
          shotA: {
            point: edgePoint,
            geometry: shotGeometry(edgePoint.x, edgePoint.y),
          },
          shotB: {
            point: edgePoint,
            geometry: shotGeometry(edgePoint.x, edgePoint.y),
          },
        }}
      />,
    )

    const badgeATransform = screen
      .getByTestId('shot-marker-a-badge')
      .getAttribute('transform')
    const match = badgeATransform?.match(/translate\(([-0-9.]+)\s+([-0-9.]+)\)/)
    expect(match).not.toBeNull()
    const badgeWorldX = 25 + Number(match?.[1])
    const badgeWorldY = -42.5 + Number(match?.[2])
    expect(badgeWorldX).toBeGreaterThanOrEqual(23.2)
    expect(badgeWorldY).toBeGreaterThanOrEqual(-43.5)
  })
})
