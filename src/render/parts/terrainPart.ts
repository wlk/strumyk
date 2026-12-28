import { DugMap } from '../dugMap'
import { Terrain } from '../terrainMesh'
import type { Frame, Studio, ViewPart } from './studio'

/** The ground, with what was dug out and heaped up. */
export class TerrainPart implements ViewPart {
  readonly objects
  readonly rows
  private readonly terrain: Terrain
  private readonly dug: DugMap

  constructor({ sim, preset }: Studio) {
    this.dug = new DugMap(sim.ground)
    this.terrain = new Terrain(sim.trees, preset.terrainCell)
    this.objects = [this.terrain.group]
    this.rows = this.terrain.rows
  }

  update({ sight, dt, unseen }: Frame): void {
    this.dug.follow(sight.x)
    this.dug.update(unseen ? Infinity : dt)
    this.terrain.update()
  }

  dispose(): void {
    this.terrain.dispose()
    this.dug.dispose()
  }
}
