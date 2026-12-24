export const SHOT_TYPES = [
  'WRIST',
  'SLAP',
  'SNAP',
  'BACK',
  'TIP',
  'DEFL',
  'WRAP',
  'UNKNOWN',
] as const

export type ShotType = (typeof SHOT_TYPES)[number]

export const SHOT_TYPE_LABELS: Record<ShotType, string> = {
  WRIST: 'Wrist Shot',
  SLAP: 'Slap Shot',
  SNAP: 'Snap Shot',
  BACK: 'Backhand',
  TIP: 'Tip-In',
  DEFL: 'Deflection',
  WRAP: 'Wraparound',
  UNKNOWN: 'Unknown / Unrecorded',
}

export const SHOT_TYPE_OPTIONS: ReadonlyArray<{
  value: ShotType
  label: string
  optional?: boolean
}> = SHOT_TYPES.map((value) => ({
  value,
  label: SHOT_TYPE_LABELS[value],
  optional: value === 'UNKNOWN',
}))

export interface ShotPoint {
  x: number
  y: number
}

export interface ShotGeometry {
  distance: number
  angle: number
}

export interface ShotContext {
  shotType: ShotType
  rebound: boolean
  rush: boolean
}

export interface PredictRequest {
  shotDistance: number
  shotAngle: number
  shotRebound: 0 | 1
  shotRush: 0 | 1
  shotType: ShotType
}

export interface PredictResponse {
  xg: number
}

export type HealthState = 'checking' | 'online' | 'offline'

export type AppMode = 'single' | 'compare' | 'historical' | 'evaluation'
export type ShotSlot = 'A' | 'B'

export interface ShotConfig {
  point: ShotPoint
  context: ShotContext
}

export interface ShotPreset {
  id: string
  label: string
  point: ShotPoint
}

export const SHOT_PRESETS: ReadonlyArray<ShotPreset> = [
  { id: 'high-slot', label: 'High Slot', point: { x: 69, y: 0 } },
  { id: 'low-slot', label: 'Low Slot', point: { x: 79, y: 0 } },
  { id: 'left-dot', label: 'Left Dot', point: { x: 69, y: 22 } },
  { id: 'right-dot', label: 'Right Dot', point: { x: 69, y: -22 } },
  { id: 'point', label: 'Point', point: { x: 34, y: 0 } },
  { id: 'low-wing', label: 'Low Wing', point: { x: 84, y: 24 } },
]

export const DEFAULT_SHOT_POINT: ShotPoint = { x: 69, y: 0 }

export const DEFAULT_SHOT_CONTEXT: ShotContext = {
  shotType: 'WRIST',
  rebound: false,
  rush: false,
}

export const DEFAULT_COMPARE_SHOT_B_POINT: ShotPoint = { x: 79, y: 0 }

export const DEFAULT_COMPARE_SHOT_B_CONTEXT: ShotContext = {
  shotType: 'WRIST',
  rebound: false,
  rush: false,
}
