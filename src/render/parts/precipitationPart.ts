import { fogOn } from '../fogOn'
import { Precipitation } from '../precipitation'
import type { Frame, Studio, ViewPart } from './studio'

/** Rain and falling snow. */
export class PrecipitationPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  private readonly weather: Precipitation

  constructor({ preset }: Studio) {
    this.weather = new Precipitation(preset.particles)
    this.objects = this.hiddenInMirror = [this.weather.rain, this.weather.snow]
  }

  update({ env }: Frame): void {
    this.weather.update(env.rainRate, env.snowRate)
    for (const mesh of this.objects) fogOn(mesh, env)
  }
}
