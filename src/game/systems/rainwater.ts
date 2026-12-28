import type { EnvironmentState } from '../../config/environment'
import { smoothstep, vec3, type Vec3 } from '../../core/math'
import { STEP } from '../../physics/physicsWorld'
import type { Hollow } from '../../sim/hollows'
import { rainAfter, usualRain } from '../../sim/rainfall'
import { RainPools } from '../../sim/rainPools'
import { streamBedOf } from '../../sim/streamBed'
import { sizeOf, type Lump } from '../../world/daub'
import type { Area } from '../../world/ground'
import { isIndoors } from '../../world/site'
import { Building } from './building'
import { Environment } from './environment'
import type { Stage, System } from './stage'
import { Watching } from './watching'

/** Hollows that hold rain: metres deep and square metres large. Leaves cover all smaller ones. Whoever digs a hole sees it fill, however small. */
const NATURAL = { depth: 0.045, area: 0.3 } as const
const DUG = { depth: 0.03, area: 0.04 } as const
/** So many places in a hollow are looked at to see how much of it lies below a roof of mud. */
const LOOKS = 60
/** Weather never changes more than this in one step, unless it jumps: shares of 1, and for the season metres of rain. */
const JUMP = { weather: 0.05, season: 0.001 } as const
/** Rain runs off when more of it has fallen than the ground takes up, metres: from the first of these on some of it, from the second on much. */
const RUNS_OFF = [0.015, 0.1] as const
/** Weather that was missed is worked out in portions of so many seconds, and nobody misses more than an hour of it: by then all is as it always is in this weather. */
const MISSED = { portion: 5, most: 3600 } as const
/** The ground freezes between these amounts of ice on the stream, 0..1. */
const FREEZES = [0.1, 0.4] as const

/** Rain stands in the hollows of the ground and in holes that somebody dug, until it has seeped away. */
export class Rainwater implements System {
  readonly pools: RainPools
  private metres: number
  /** The weather in the last step. */
  private before: EnvironmentState
  /** A flight showed other weather in the last step. */
  private wasGuided = false

  constructor(private readonly stage: Stage) {
    const { water: { sim }, ground, saved } = stage
    this.before = stage.get(Environment).own
    this.metres = saved?.rain ?? usualRain(this.before)
    this.pools = new RainPools(sim, { isOutlet: streamBedOf(sim), catches: (hollow) => (this.gathers(hollow) ? this.openShare(hollow) : 0), isDug: (hollow) => this.isDug(hollow) })
    // The water has heard of it before: it is older.
    ground.onChange((area) => this.pools.reshape(area))
    stage.get(Building).daub.onChange((edits) => { for (const { before, after } of edits) this.pools.judge(this.below((after ?? before)!)) })
    // Before the first picture: leaves are laid out where no water stands.
    this.pools.update(STEP, saved?.player.x ?? stage.get(Watching).x, this.metres, this.frost)
  }

  /** How much rain stands on the ground, metres. All puddles follow from it. */
  get gathered(): number { return this.metres }

  /** How much of it still runs down the slopes into the stream, 0..1. A shower makes the stream brown for as long as that. */
  get runoff(): number { return this.wasGuided ? 0 : smoothstep(...RUNS_OFF, this.metres - this.before.standingRain) }

  /** Somebody who was here before knows how much rain has gathered. */
  stands(metres: number): void {
    this.metres = metres
    this.before = this.stage.get(Environment).own
    this.pools.atOnce()
  }

  /** So many seconds have passed for everybody else, but nothing moved here: sky and rain go on to where they are for the others. */
  passes(seconds: number): void {
    const sky = this.stage.get(Environment)
    for (let left = Math.min(seconds, MISSED.most); left > 0; left -= MISSED.portion) {
      const portion = Math.min(left, MISSED.portion)
      sky.passes(portion)
      this.metres = rainAfter(this.metres, sky.own, portion)
    }
    this.before = sky.own
    this.pools.atOnce()
  }

  step(): void {
    const { own, now, isGuided } = this.stage.get(Environment)
    const hasJumped = this.hasJumped(own)
    if (hasJumped || isGuided !== this.wasGuided) this.pools.atOnce()
    this.metres = hasJumped ? usualRain(own) : rainAfter(this.metres, own, STEP)
    this.before = own
    this.wasGuided = isGuided
    // A flight shows the puddles of its own weather. What has gathered for the walk goes on below, and may be saved meanwhile.
    this.pools.update(STEP, this.stage.get(Watching).x, isGuided ? usualRain(now) : this.metres, this.frost)
  }

  /** How hard the ground is frozen, 0..1. */
  private get frost(): number { return smoothstep(...FREEZES, this.stage.get(Environment).now.ice) }

  /** Whoever comes into another weather finds the forest as if it had been like that for long. */
  private hasJumped({ rainRate, wetness, standingRain }: EnvironmentState): boolean {
    const { before } = this
    return Math.max(Math.abs(rainRate - before.rainRate), Math.abs(wetness - before.wetness)) > JUMP.weather || Math.abs(standingRain - before.standingRain) > JUMP.season
  }

  private isDug({ cells }: Hollow): boolean { return cells.some((c) => this.stage.ground.change[c] !== 0) }

  private gathers(hollow: Hollow): boolean {
    const { ground } = this.stage
    const { cells, brim, area } = hollow
    const lowest = cells[0]!
    const least = this.isDug(hollow) ? DUG : NATURAL
    if (brim - ground.cellHeight(lowest) < least.depth || area < least.area) return false
    const { x, z } = this.placeOf(lowest)
    return !isIndoors(x, z)
  }

  /** How much of a hollow has no roof of mud above it. What falls beside a roof still runs down to what is below it. */
  private openShare({ cells }: Hollow): number {
    const { roof, daub } = this.stage.get(Building)
    if (daub.count === 0) return 1
    const places = cells.filter((_, n) => n % Math.ceil(cells.length / LOOKS) === 0)
    return places.filter((c) => !roof.covers(this.placeOf(c))).length / places.length
  }

  private placeOf(c: number): Vec3 {
    const { ground } = this.stage
    return vec3(ground.minX + (Math.floor(c / ground.nz) + 0.5) * ground.cell, ground.cellHeight(c), ground.minZ + ((c % ground.nz) + 0.5) * ground.cell)
  }

  /** The ground below a lump of mud. */
  private below(lump: Lump): Area {
    const { minX, minZ, cell } = this.stage.ground
    const [{ x, z }, { wide }] = [lump.at, sizeOf(lump)]
    return { i0: Math.floor((x - wide - minX) / cell), i1: Math.ceil((x + wide - minX) / cell), k0: Math.floor((z - wide - minZ) / cell), k1: Math.ceil((z + wide - minZ) / cell) }
  }
}
