import { AnimalRenderer } from '../animals/animalRenderer'
import type { Frame, Studio, ViewPart } from './studio'

export class AnimalsPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  private readonly animals: AnimalRenderer

  constructor(private readonly studio: Studio) {
    this.animals = new AnimalRenderer(studio.preset.furLayers)
    this.objects = this.hiddenInMirror = [this.animals.group]
  }

  update({ alpha, dt, pose }: Frame): void { this.animals.update(this.studio.sim.wildlife.animals, alpha, dt, pose.eye) }
  dispose(): void { this.animals.dispose() }
}
