import { levelDistance } from '../core/math'
import { placeAt, type PlaceName } from '../world/places'
import { TOWER } from '../world/site'
import { zAt } from '../world/stream'
import { MILL } from '../world/structures'

/** Kinds of land that sound different, in the music and around the walker. */
export const REGIONS = ['fen', 'forest', 'lake', 'oldForest', 'open', 'rock', 'ruins'] as const
export type Region = (typeof REGIONS)[number]

const REGION_OF: Readonly<Record<PlaceName, Region>> = {
  spring: 'rock', brook: 'fen', canyon: 'rock', cascades: 'rock', beaverPond: 'fen', footbridge: 'forest', gorge: 'rock', ravine: 'forest', floodplain: 'forest', pond: 'fen', outlet: 'forest',
  meadow: 'open', mill: 'forest', boulders: 'rock', islands: 'fen', oldForest: 'oldForest', lake: 'lake', end: 'lake',
}
interface Spot { readonly x: number; readonly z: number }
/** What people built and left stands in the forest: it counts from so far away, metres. The walls of the mill can be seen from further. */
const RUINS: readonly (Spot & { readonly reach: number })[] = [
  { x: TOWER.x, z: TOWER.z, reach: 12 },
  { x: (MILL.from + MILL.to) / 2, z: zAt((MILL.from + MILL.to) / 2, 4), reach: 24 },
]

export const regionAt = (x: number, z: number): Region =>
  RUINS.some((ruin) => Math.hypot(x - ruin.x, z - ruin.z) < ruin.reach) ? 'ruins' : REGION_OF[placeAt(x)]

/**
 * A new region counts so far from where it was entered, metres, and not before so many seconds in it: whoever goes to and fro over a
 * border has not left. Whoever only stands there has, after `stays` seconds.
 */
const SETTLED = { metres: 7, seconds: 6, stays: 30 } as const
/** No region gives way to the next one sooner than this, seconds: a camera flies over a whole one in ten. */
const LEAST = 45
/** Nobody walks this far between two looks, metres: they are somewhere else now. */
const JUMP = 30
/** A page that slept comes back with minutes at once, seconds. */
const LONGEST = 1

/** The kind of land that somebody has around them. It changes slowly, so that nothing flickers that follows it. */
export class Whereabouts {
  private region: Region | null = null
  private since = 0
  private last: Spot | null = null
  /** Another region that was entered, where, and seconds ago. */
  private next: { readonly region: Region; readonly at: Spot; readonly seconds: number } | null = null

  get now(): Region | null { return this.region }

  /** Ask often: `here` is the region right around the place, `seconds` have passed since the last time. */
  update(at: Spot, here: Region, seconds: number): Region {
    const { last } = this
    const passed = Math.min(LONGEST, seconds)
    this.last = at
    this.since += passed
    if (this.region === null || (last && levelDistance(at, last) > JUMP)) return this.enter(here)
    if (here === this.region) this.next = null
    else {
      const known = this.next?.region === here ? this.next : { region: here, at, seconds: 0 }
      this.next = { ...known, seconds: known.seconds + passed }
      if (this.since >= LEAST && this.isSettled(at, this.next)) return this.enter(here)
    }
    return this.region
  }

  private isSettled(here: Spot, { at, seconds }: NonNullable<Whereabouts['next']>): boolean {
    return seconds >= SETTLED.stays || (seconds >= SETTLED.seconds && levelDistance(here, at) >= SETTLED.metres)
  }

  private enter(region: Region): Region {
    this.region = region
    this.since = 0
    this.next = null
    return region
  }
}
