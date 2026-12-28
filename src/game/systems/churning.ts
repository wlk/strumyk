import { lerp, type Vec3 } from '../../core/math'
import type { Pace } from '../../player/player'
import type { SoilAction } from '../gear'
import { SHALLOW_MUD, terrainMasks } from '../../world/terrain'
import type { Stage } from './stage'
import { Stream } from './stream'

/**
 * What a boot churns up from the bed: a cloud of this radius, metres, and how muddy its middle gets, 0..1, over clean sand
 * and over deep silt. That is for somebody who walks: careful feet stir up less, and those of a runner more.
 */
const BOOT = { around: 0.45, sand: 0.25, silt: 0.65 } as const
const BY_PACE: Readonly<Record<Pace, number>> = { quiet: 0.5, walk: 1, run: 1.5 }
/**
 * The shovel turns the bed over, and a load of soil falls through the water: brown in either case, whatever the bed is made of. Of what
 * is thrown on wood and stones the water gets only a part, but all of what comes off them.
 */
const SHOVEL: { readonly around: number; readonly amount: Readonly<Record<SoilAction, number>> } =
  { around: 0.65, amount: { dig: 0.95, heap: 0.95, crumble: 0.95, daub: 0.5, scrape: 0.95 } }
/** Soil this far above the water is on something that stands in it, metres. What breaks off there falls in. */
const ABOVE = 0.1

/** Feet and shovels churn up the bed of the stream, those of all players. The stream takes the mud along, and it sinks again. */
export class Churning {
  constructor(private readonly stage: Stage) {
    stage.events.on('step', ({ surface, pace, position }) => { if (surface === 'water') this.wade(position, pace) })
    stage.events.on('soil', ({ action, position }) => this.turnOver(action, position))
  }

  private wade({ x, z }: Vec3, pace: Pace): void {
    const silt = Math.min(1, terrainMasks(x, z).mud / SHALLOW_MUD)
    this.stage.get(Stream).silt.stir(x, z, BOOT.around, lerp(BOOT.sand, BOOT.silt, silt) * BY_PACE[pace])
  }

  private turnOver(action: SoilAction, { x, y, z }: Vec3): void {
    const surface = this.stage.water.sim.surfaceAt(x, z)
    if (surface === null || (action !== 'crumble' && y - surface > ABOVE)) return
    this.stage.get(Stream).silt.stir(x, z, SHOVEL.around, SHOVEL.amount[action])
  }
}
