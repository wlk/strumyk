import { Rainwater } from '../../game/systems/rainwater'
import { WaterSurface } from '../waterSurface'
import type { Frame, Studio, ViewPart } from './studio'

/** The surface of the stream with its ice, its mud, its rings and what it mirrors. */
export class WaterPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  readonly surface: WaterSurface
  private readonly rain: Rainwater

  constructor(private readonly studio: Studio) {
    const { sim, preset } = studio
    this.rain = sim.get(Rainwater)
    this.surface = new WaterSurface(sim.water.sim, sim.ground, sim.ice, sim.silt, this.rain.pools, preset)
    this.objects = this.hiddenInMirror = [this.surface.mesh]
  }

  update({ dt, sight, env, pose }: Frame): void {
    this.surface.apply(env)
    this.surface.runoff = this.rain.runoff
    this.surface.update(dt, sight.x, pose.apart ? -Math.sin(sight.yaw) : 0, this.studio.camera)
  }

  dispose(): void { this.surface.dispose() }
}
