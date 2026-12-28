import { ClodsView } from '../clods/clodsView'
import type { Frame, Studio, ViewPart } from './studio'

/** Clods and crumbs that lie where somebody has dug. */
export class ClodsPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  readonly view: ClodsView

  constructor({ sim, preset }: Studio) {
    this.view = new ClodsView(sim.ground, preset.particles, preset.terrainCell)
    this.objects = this.hiddenInMirror = [this.view.group]
  }

  update({ sight }: Frame): void { this.view.update(sight) }
  dispose(): void { this.view.dispose() }
}
