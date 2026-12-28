import { lerp, type Vec3 } from '../../core/math'
import type { Pace } from '../../player/player'
import { SHALLOW_MUD, terrainMasks } from '../../world/terrain'
import type { Stage } from './stage'
import { Stream } from './stream'

/**
 * What a boot churns up from the bed: a cloud of this radius, metres, and how muddy its middle gets, 0..1, over clean sand
 * and over deep silt. That is for somebody who walks: careful feet stir up less, and those of a runner more.
 */
const BOOT = { around: 0.45, sand: 0.25, silt: 0.65 } as const
const BY_PACE: Readonly<Record<Pace, number>> = { quiet: 0.5, walk: 1, run: 1.5 }
/** The shovel turns the bed over, and a load of soil falls through the water: brown in either case, whatever the bed is made of. */
const SHOVEL = { around: 0.65, amount: 0.95 } as const
/** Soil this far above the ground lies on something and never reached the water, metres. */
const ABOVE = 0.3

/** Feet and shovels churn up the bed of the stream, those of all players. The stream takes the mud along, and it sinks again. */
export class Churning {
  constructor(private readonly stage: Stage) {
    stage.events.on('step', ({ surface, pace, position }) => { if (surface === 'water') this.wade(position, pace) })
    stage.events.on('soil', ({ position }) => this.turnOver(position))
  }

  private wade({ x, z }: Vec3, pace: Pace): void {
    const silt = Math.min(1, terrainMasks(x, z).mud / SHALLOW_MUD)
    this.stage.get(Stream).silt.stir(x, z, BOOT.around, lerp(BOOT.sand, BOOT.silt, silt) * BY_PACE[pace])
  }

  private turnOver({ x, y, z }: Vec3): void {
    if (y - this.stage.ground.heightAt(x, z) > ABOVE) return
    this.stage.get(Stream).silt.stir(x, z, SHOVEL.around, SHOVEL.amount)
  }
}
