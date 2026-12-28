import { InsectRenderer } from '../animals/insectRenderer'
import { SMOOTHEST, type Frame, type Studio, type ViewPart } from './studio'

/** Butterflies, demoiselles and bumblebees. */
export class InsectsPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  private readonly insects: InsectRenderer

  constructor(private readonly studio: Studio) {
    const { water, ground } = studio.sim
    this.insects = new InsectRenderer((x, z) => Math.max(water.sim.surfaceAt(x, z) ?? -Infinity, ground.heightAt(x, z)))
    this.objects = this.hiddenInMirror = [this.insects.group]
  }

  /** How many are in the picture. */
  get count(): number { return this.insects.count }
  update({ dt, pose }: Frame): void { this.insects.update(Math.min(dt, SMOOTHEST), pose.eye, this.studio.sim.insects) }
}
