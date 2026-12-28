import { Rainwater } from '../../game/systems/rainwater'
import { WaterSurface } from '../waterSurface'
import type { Frame, Studio, ViewPart } from './studio'

/** The surface of the stream with its ice, its mud, its rings and what it mirrors. */
export class WaterPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  readonly surface: WaterSurface

  constructor({ sim, preset }: Studio) {
    this.surface = new WaterSurface(sim.water.sim, sim.ground, sim.ice, sim.silt, sim.get(Rainwater).pools, preset.reflectionSize)
    this.objects = this.hiddenInMirror = [this.surface.mesh]
  }

  update({ dt, sight, env }: Frame): void {
    this.surface.apply(env)
    this.surface.update(dt, sight.x)
  }

  dispose(): void { this.surface.dispose() }
}
