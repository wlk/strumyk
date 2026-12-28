import { clamp } from '../../core/math'
import { createRandom } from '../../core/random'
import { DriftingLeaves } from '../../sim/drift'
import { centerZ, halfWidth, WORLD } from '../../world/stream'
import { FloatingLeaves } from '../floatingLeaves'
import { SMOOTHEST, type Frame, type Studio, type ViewPart } from './studio'

const COUNT = 300
/** Up to this far up and down the stream, metres, and a little further before they come back. */
const REACH = 45
const BEYOND = 3
/** They keep away from the ends of the stream, metres. */
const EDGE = 6
const SEED = 12

/** Leaves on the water. */
export class DriftPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  private readonly drift: DriftingLeaves
  private readonly floating: FloatingLeaves

  constructor(private readonly studio: Studio) {
    const random = createRandom(SEED)
    this.drift = new DriftingLeaves(COUNT, () => {
      const x = clamp(studio.camera.position.x + (random() * 2 - 1) * REACH, WORLD.minX + EDGE, WORLD.maxX - EDGE)
      return { x, z: centerZ(x) + (random() - 0.5) * halfWidth(x) }
    }, random)
    this.floating = new FloatingLeaves(studio.textures.leaves, this.drift.poses)
    this.objects = this.hiddenInMirror = [this.floating.mesh]
  }

  update({ dt, sight, env }: Frame): void {
    this.drift.update(Math.min(dt, SMOOTHEST), this.studio.sim.water.sim, sight.x, REACH + BEYOND)
    this.floating.update(0.35 + env.understorey * 0.25 + env.foliage * 0.4 - env.snowCover * 0.25 - env.ice * 0.6)
  }
}
