import { lerp, smoothstep } from '../core/math'
import { mireAt, softBed } from './mires'
import { terrainMasks } from './terrain'

/** How much firmer bare earth and mud hold what lies on them than leaves and grass do, which count as 1. */
export const FIRMER = { earth: 1.5, mud: 2.6 } as const
/** Bare earth begins to be mud at the first wetness of the ground, and is nothing else from the second one on, 0..1. */
const WET = [0.25, 0.8] as const

export interface Soil {
  /** 0..1, as in `EnvironmentState`. */
  readonly wetness: number
  /** Somebody has dug there or heaped soil up. */
  readonly isTurned: boolean
  /** Water stands or runs over it. */
  readonly isFlooded: boolean
}

/** How firmly the ground at a place holds what lies there: things sink into earth, and mud sucks at them. */
export const firmnessAt = (x: number, z: number, { wetness, isTurned, isFlooded }: Soil): number => {
  if (isFlooded) return lerp(1, FIRMER.mud, softBed(x, z))
  const soil = isTurned ? 1 : terrainMasks(x, z).soil
  const mud = Math.max(mireAt(x, z), soil * smoothstep(...WET, wetness))
  return Math.max(lerp(1, FIRMER.earth, soil), lerp(1, FIRMER.mud, mud))
}
