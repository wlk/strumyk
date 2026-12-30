import { WORLD } from '../../world/stream'
import { AnimalRenderer } from '../animals/animalRenderer'
import { drawnHeightAt } from '../frogs/drawnGround'
import type { Frame, Studio, ViewPart } from './studio'

export class AnimalsPart implements ViewPart {
  readonly objects
  readonly hiddenInCube
  private readonly animals: AnimalRenderer

  constructor(private readonly studio: Studio) {
    const { preset, sim: { ground } } = studio
    const drawn = { cell: preset.terrainCell, heightAt: (x: number, z: number) => ground.heightAt(x, z) }
    // Beside the valley the ground is made of the very triangles that are drawn.
    const isInValley = (z: number): boolean => Math.abs(z) < WORLD.halfZ - preset.terrainCell
    this.animals = new AnimalRenderer(preset.furLayers, (x, z) => (isInValley(z) ? drawnHeightAt(drawn, x, z) : ground.heightAt(x, z)))
    this.objects = this.hiddenInCube = [this.animals.group]
  }

  update({ alpha, dt, pose }: Frame): void { this.animals.update(this.studio.sim.wildlife.animals, alpha, dt, pose.eye) }
  dispose(): void { this.animals.dispose() }
}
