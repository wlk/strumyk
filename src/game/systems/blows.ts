import { scale, vec3 } from '../../core/math'
import type { Strike } from '../gear'
import { Gaze } from './gaze'
import { Splashes } from './splashes'
import type { Stage } from './stage'
import { Treading } from './treading'
import { Woods } from './woods'

/** A blow in the terms of an impact: change of speed for a light and a heavy tool, m/s. */
const BLOW = { light: 3, perKilogram: 1.4, most: 8, shake: 0.35, shakePerKilogram: 0.16 } as const
/** Ice under a blow with something in the hand, per m/s. */
const ICE_BLOW = { radius: 0.25, force: 0.22 } as const
/** Share of the speed of a blow that is left when it reaches the bed of the stream. */
const BLOW_PLUNGE = 0.5

/** What a blow with a stick, a rock or a boot does to the forest. */
export class Blows {
  constructor(private readonly stage: Stage) { stage.events.on('strike', (event) => this.land(event)) }

  private land({ target, position, tool, mass }: Strike): void {
    const { events, water: { sim } } = this.stage
    const { direction } = this.stage.get(Gaze).view
    const strength = Math.min(BLOW.most, BLOW.light + mass * BLOW.perKilogram)
    const surface = sim.surfaceAt(position.x, position.z)
    const underWater = surface !== null && surface > position.y + 0.01
    const size = tool === 'rock' ? 0.12 : 0.06
    // Whatever was hit below the water, the ice above it was in the way.
    if (underWater) this.stage.get(Treading).footwork.breakIce(position.x, position.z, ICE_BLOW.radius + size, strength * ICE_BLOW.force)
    if (target.type === 'ground' && underWater) {
      this.stage.get(Splashes).splash({ itemId: null, position: vec3(position.x, surface, position.z), velocity: scale(direction, strength * BLOW_PLUNGE), size, strength: Math.min(1, strength / 9) })
      sim.disturb(position.x, position.z, 0.12 + size, strength * 0.004)
      return
    }
    events.add({ type: 'impact', surface: target.type === 'ground' || target.type === 'mud' || (target.type === 'stone' && tool === 'boot') ? 'ground' : target.type === 'stone' && tool === 'rock' ? 'stone' : 'wood', position, strength })
    if (target.type === 'tree') this.stage.get(Woods).shakeTree(target.id, Math.min(0.9, BLOW.shake + mass * BLOW.shakePerKilogram), direction.x, direction.z)
  }
}
