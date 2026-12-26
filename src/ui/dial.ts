import { clamp01 } from '../core/math'

/** Metres from the middle of the round map; x to the right, y down. */
export interface DialPoint { readonly x: number; readonly y: number }

export interface DialMark extends DialPoint {
  /** The place lies beyond the edge: the sign only shows the way. */
  readonly onRim: boolean
  /** 1 on the map, less the further the place lies beyond the edge. */
  readonly strength: number
}

export interface Range {
  /** Metres from the middle of the map to its edge. */
  readonly radius: number
  /** Places further away are not shown at all. */
  readonly far: number
}

const DIRECTIONS = ['north', 'north-west', 'west', 'south-west', 'south', 'south-east', 'east', 'north-east'] as const
const FAINTEST = 0.35

/** North is -z and east is +x: the stream runs to the east. What lies ahead of the player is at the top. */
export const onDial = (dx: number, dz: number, yaw: number): DialPoint => {
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)]
  return { x: dx * cos - dz * sin, y: dx * sin + dz * cos }
}

/** Where the sign for a place goes that lies dx, dz away from the player. */
export const placeMark = (dx: number, dz: number, yaw: number, { radius, far }: Range): DialMark | null => {
  const distance = Math.hypot(dx, dz)
  if (distance > far) return null
  const point = onDial(dx, dz, yaw)
  if (distance <= radius) return { ...point, onRim: false, strength: 1 }
  const beyond = clamp01((distance - radius) / (far - radius))
  return { x: (point.x * radius) / distance, y: (point.y * radius) / distance, onRim: true, strength: 1 - beyond * (1 - FAINTEST) }
}

interface Place { readonly x: number; readonly z: number }
export interface Walker extends Place { readonly yaw: number }
export interface PlacedMark<T> { readonly place: T; readonly at: DialMark }

/**
 * The signs to draw, the nearest one last and so on top. The stream is long and narrow: on the rim most
 * places lie in the same two directions, there only the nearest within `apart` metres of the rim is shown.
 */
export const placeMarks = <T extends Place>(places: readonly T[], { x, z, yaw }: Walker, range: Range, apart: number): readonly PlacedMark<T>[] =>
  [...places]
    .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))
    .reduce<readonly PlacedMark<T>[]>((shown, place) => {
      const at = placeMark(place.x - x, place.z - z, yaw, range)
      const covered = at?.onRim && shown.some((other) => other.at.onRim && Math.hypot(other.at.x - at.x, other.at.y - at.y) < apart)
      return at && !covered ? [{ place, at }, ...shown] : shown
    }, [])

export const facing = (yaw: number): string => {
  const eighth = Math.round(yaw / (Math.PI / 4))
  return DIRECTIONS[((eighth % 8) + 8) % 8]!
}
