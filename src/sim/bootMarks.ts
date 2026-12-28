import type { EnvironmentState } from '../config/environment'
import { lerp, smoothstep, vec3, type Vec3 } from '../core/math'
import type { Side } from '../player/skeleton'
import { isSheltered } from '../world/daylight'

/** Sole of a boot, and the rim that it pushes up around itself, metres. */
export const BOOT = { length: 0.3, width: 0.11, rim: 0.05 } as const

/** The middle of one sole. Yaw 0 points toward -z, like the view. */
export interface Footfall {
  readonly x: number
  readonly z: number
  readonly yaw: number
  readonly side: Side
  /** How high the thing is that it stands on, a trunk, a stone or a floor, metres. Null on the ground. */
  readonly on: number | null
}
/** How deep the boot went into each of the three, and how much mud it left there, 0..1. */
export interface Imprint { readonly snow: number; readonly earth: number; readonly leaves: number; readonly mud: number }
export interface BootMark extends Footfall, Imprint {}

/** What a boot steps on. */
export interface Underfoot {
  /** Sand or earth without leaves on it, 0..1. */
  readonly bare: number
  /** Rise per run. */
  readonly steepness: number
  /** Water above it, metres. */
  readonly depth: number
  readonly snowCover: number
  readonly wetness: number
  /** What sticks to the boot and stays there, 0..1. */
  readonly mud: number
}

export const FLOODED = 0.01
const FAINT = 0.05
/** Nobody stands on walls steeper than this. */
const STEEPEST = 1.3
/** What gives way when it is dry and when it is wet. */
const SOFT = { earth: [0.4, 1], leaves: [0.4, 0.9] } as const

/** Snow takes every print, sand and bare earth do when they are soft, leaves are only pressed flat. Water closes over everything. */
export const imprint = ({ bare, steepness, depth, snowCover, wetness, mud }: Underfoot): Imprint | null => {
  if (depth > FLOODED || steepness > STEEPEST) return null
  const snow = smoothstep(0.1, 0.5, snowCover)
  // Where leaves and earth meet both are marked: the picture shows each of them only where it really lies.
  const [earth, leaves] = [smoothstep(0.1, 0.3, bare), 1 - smoothstep(0.7, 0.9, bare)]
  return lasting({ snow, earth: earth * lerp(...SOFT.earth, wetness) * (1 - snow), leaves: leaves * lerp(...SOFT.leaves, wetness) * (1 - snow), mud })
}
/** On wood and stone nothing gives way: only mud is left there. */
export const stain = (mud: number): Imprint | null => lasting({ snow: 0, earth: 0, leaves: 0, mud })

/** Null for what nobody could see. */
const lasting = <T extends Imprint>(mark: T): T | null => (Math.max(mark.snow, mark.earth, mark.leaves, mark.mud) > FAINT ? mark : null)

/** More than a kilometre of steps. */
export const MARKS_KEPT = 2048
/** What is lost per second: to thick snowfall, to heavy rain, under water, and by leaves that spring back. */
const FADING = { snowfall: 0.008, rain: 0.006, stream: 1.5, leaves: 0.016 } as const
const UPDATE_SECONDS = 1

/** The trail of the player. The oldest marks make room for new ones. */
export class BootMarks {
  private marks: readonly (BootMark | null)[] = Array.from({ length: MARKS_KEPT }, () => null)
  private count = 0
  private changes = 0
  private pending = 0

  /** Mark number n is in slot n % MARKS_KEPT; null where it is gone. */
  get slots(): readonly (BootMark | null)[] { return this.marks }
  /** Marks made since the start. */
  get total(): number { return this.count }
  /** Grows with every change. */
  get version(): number { return this.changes }

  add({ x, z, yaw, side, on }: Footfall, { snow, earth, leaves, mud }: Imprint): void {
    this.marks = this.marks.with(this.count % MARKS_KEPT, { x, z, yaw, side, on, snow, earth, leaves, mud })
    this.count++
    this.changes++
  }

  /** The ground was turned over here. */
  erase(x: number, z: number, radius: number): void {
    this.replace((mark) => (mark.on === null && Math.hypot(mark.x - x, mark.z - z) < radius ? null : mark))
  }

  /** `depthAt`: water above the ground there, or above a thing that is so high. `keepsDry`: whether rain does not get to a place. */
  update(
    { snowCover, snowRate, rainRate }: Pick<EnvironmentState, 'snowCover' | 'snowRate' | 'rainRate'>, depthAt: (x: number, z: number, on: number | null) => number, dt: number,
    keepsDry: (place: Vec3) => boolean = isSheltered,
  ): void {
    this.pending += dt
    if (this.pending < UPDATE_SECONDS) return
    const seconds = this.pending
    this.pending = 0
    const lying = smoothstep(0.02, 0.3, snowCover)
    this.replace((mark) => {
      const { x, z, on } = mark
      const left = depthAt(x, z, on) > FLOODED ? Math.exp(-FADING.stream * seconds) : 1
      // Under a roof prints stay for good.
      const open = keepsDry(vec3(x, on ?? -Infinity, z)) ? 0 : seconds
      const snow = Math.max(0, Math.min(lying, mark.snow - snowRate * FADING.snowfall * open) * left)
      const earth = Math.max(0, (mark.earth - rainRate * FADING.rain * open) * left)
      const leaves = Math.max(0, (mark.leaves - FADING.leaves * seconds) * left)
      const mud = Math.max(0, (mark.mud - (rainRate * FADING.rain + snowRate * FADING.snowfall) * open) * left)
      if (snow === mark.snow && earth === mark.earth && leaves === mark.leaves && mud === mark.mud) return mark
      return lasting({ ...mark, snow, earth, leaves, mud })
    })
  }

  private replace(next: (mark: BootMark) => BootMark | null): void {
    const marks = this.marks.map((mark) => mark && next(mark))
    if (marks.every((mark, i) => mark === this.marks[i])) return
    this.marks = marks
    this.changes++
  }
}
