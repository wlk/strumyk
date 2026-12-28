import type { EnvironmentState } from '../../config/environment'
import { smoothstep } from '../../core/math'
import { STEP } from '../../physics/physicsWorld'
import type { Hollow } from '../../sim/hollows'
import { rainAfter, usualRain } from '../../sim/rainfall'
import { RainPools } from '../../sim/rainPools'
import { streamBedOf } from '../../sim/streamBed'
import { isIndoors } from '../../world/site'
import { Environment } from './environment'
import type { Stage, System } from './stage'
import { Watching } from './watching'

/** Hollows that hold rain: metres deep and square metres large. Leaves cover all smaller ones. Whoever digs a hole sees it fill, however small. */
const NATURAL = { depth: 0.045, area: 0.3 } as const
const DUG = { depth: 0.03, area: 0.04 } as const
/** Weather never changes more than this in one step, unless it jumps: shares of 1, and for the season metres of rain. */
const JUMP = { weather: 0.05, season: 0.001 } as const
/** Rain runs off when more of it has fallen than the ground takes up, metres: from the first of these on some of it, from the second on much. */
const RUNS_OFF = [0.015, 0.1] as const
/** The ground freezes between these amounts of ice on the stream, 0..1. */
const FREEZES = [0.1, 0.4] as const

/** Rain stands in the hollows of the ground and in holes that somebody dug, until it has seeped away. */
export class Rainwater implements System {
  readonly pools: RainPools
  private metres: number
  /** The weather in the last step. */
  private before: EnvironmentState

  constructor(private readonly stage: Stage) {
    const { water: { sim }, ground, saved } = stage
    this.before = stage.get(Environment).now
    this.metres = saved?.rain ?? usualRain(this.before)
    this.pools = new RainPools(sim, { isOutlet: streamBedOf(sim), gathers: (hollow) => this.gathers(hollow), isDug: (hollow) => this.isDug(hollow) })
    // The water has heard of it before: it is older.
    ground.onChange((area) => this.pools.reshape(area))
    // Before the first picture: leaves are laid out where no water stands.
    this.pools.update(STEP, saved?.player.x ?? stage.get(Watching).x, this.metres, this.frost)
  }

  /** How much rain stands on the ground, metres. All puddles follow from it. */
  get gathered(): number { return this.metres }

  /** How much of it still runs down the slopes into the stream, 0..1. A shower makes the stream brown for as long as that. */
  get runoff(): number { return smoothstep(...RUNS_OFF, this.metres - this.before.standingRain) }

  /** Somebody who was here before knows how much rain has gathered. */
  stands(metres: number): void {
    this.metres = metres
    this.before = this.stage.get(Environment).now
    this.pools.atOnce()
  }

  step(): void {
    const { now } = this.stage.get(Environment)
    const hasJumped = this.hasJumped(now)
    if (hasJumped) this.pools.atOnce()
    this.metres = hasJumped ? usualRain(now) : rainAfter(this.metres, now, STEP)
    this.before = now
    this.pools.update(STEP, this.stage.get(Watching).x, this.metres, this.frost)
  }

  /** How hard the ground is frozen, 0..1. */
  private get frost(): number { return smoothstep(...FREEZES, this.before.ice) }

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
    const [i, k] = [Math.floor(lowest / ground.nz), lowest % ground.nz]
    return !isIndoors(ground.minX + (i + 0.5) * ground.cell, ground.minZ + (k + 0.5) * ground.cell)
  }
}
