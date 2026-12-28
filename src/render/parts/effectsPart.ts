import type { GameEvent } from '../../game/events'
import { Building } from '../../game/systems/building'
import type { TreePlacement } from '../../world/layout'
import { Effects, treesNear } from '../effects'
import { fogOn } from '../fogOn'
import { Particles } from '../particles'
import { LeafFallPart } from './leafFallPart'
import { SMOOTHEST, type Frame, type Studio, type ViewPart } from './studio'
import { WaterPart } from './waterPart'

/** With the setting that draws all of them. */
const MOST = 5000
/** Pictures after which the trees close by are looked up again. */
const LOOK_EVERY = 20

/** Drops, snow, earth and splinters that fall or fly. */
export class EffectsPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  readonly particles: Particles
  private readonly effects: Effects
  private near: readonly TreePlacement[] = []
  private pictures = 0

  constructor(private readonly studio: Studio) {
    const { sim, layout, preset } = studio
    this.particles = new Particles(Math.floor(MOST * preset.particles))
    this.effects = new Effects(layout.trees, this.particles, studio.get(LeafFallPart).view.fall, sim.water.sim, sim.ground, studio.get(WaterPart).surface, preset.particles, sim.get(Building).roof)
    this.objects = this.hiddenInMirror = [this.particles.mesh]
  }

  handle(event: GameEvent): void { this.effects.handle(event, this.studio.sim.environment) }

  update({ dt, env, sight: { x, z } }: Frame): void {
    const { trees, forest } = this.studio.sim
    if (this.pictures++ % LOOK_EVERY === 0) this.near = treesNear(trees, x, z)
    this.effects.update(Math.min(dt, SMOOTHEST), env, forest, this.near)
    fogOn(this.particles.mesh, env)
  }
}
