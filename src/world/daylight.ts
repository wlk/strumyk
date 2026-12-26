import { lerp, smoothstep, type Vec3 } from '../core/math'
import { localOf, TOWER } from './site'
import { SITE_LEVEL } from './terrain'

/** How much of the light of the sky gets into the tower. The shaders use the same numbers: see render/daylightShader.ts. */
export const LIGHT = {
  /** Under the first floor, under the open stairwell, and between the walls above. */
  hall: 0.36, well: 0.62, upper: 0.85,
} as const

/** Further away than this along the stream nothing is in the tower, metres. */
export const NEAR = 5

/** Rain and snow fall where it is lighter than this. */
export const SHELTERED = 0.58

/** Light in the tower: a, b and the height above its ground. */
const inTower = (a: number, b: number, y: number): number => {
  const inside = 1 - smoothstep(TOWER.inner + 0.1, TOWER.inner + 0.5, Math.max(Math.abs(a), Math.abs(b)))
  if (inside === 0) return 1
  const [, first, second] = TOWER.floors
  const hall = lerp(LIGHT.hall, LIGHT.well, smoothstep(1.2, 1.9, b))
  const above = lerp(LIGHT.upper, 1, smoothstep(first + 1, second + 0.4, y))
  return lerp(1, lerp(hall, above, smoothstep(first - 0.15, first + 0.25, y)), inside)
}

/** 1 under the open sky, less between the walls and under the first floor. */
export const daylightAt = ({ x, y, z }: Vec3): number =>
  Math.abs(x - TOWER.x) > NEAR ? 1 : inTower(...localOf(TOWER, x, z), y - SITE_LEVEL)

/** Whether a roof keeps rain and snow away. */
export const isSheltered = (place: Vec3): boolean => daylightAt(place) < SHELTERED
