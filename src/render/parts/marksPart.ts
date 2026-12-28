import { BootMarkMap } from '../bootMarkMap'
import { WetMap } from '../wetMap'
import type { Frame, Studio, ViewPart } from './studio'

/** Marks of boots and of splashes. The ground draws them, from these maps. */
export class MarksPart implements ViewPart {
  private readonly boots: BootMarkMap
  private readonly wet: WetMap

  constructor({ sim }: Studio) {
    this.boots = new BootMarkMap(sim.marks)
    this.wet = new WetMap(sim.wetMarks)
  }

  update({ dt, sight: { x, z } }: Frame): void {
    this.boots.update(x)
    this.wet.update(x, z, dt)
  }

  dispose(): void {
    this.boots.dispose()
    this.wet.dispose()
  }
}
