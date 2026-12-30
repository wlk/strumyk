import { Cliffs } from '../cliffs'
import type { Studio, ViewPart } from './studio'

/** The rock on both sides of the canyon. */
export class CliffsPart implements ViewPart {
  readonly objects
  readonly rows
  private readonly cliffs: Cliffs

  constructor({ preset }: Studio) {
    this.cliffs = new Cliffs(preset.terrainCell)
    this.objects = [this.cliffs.group]
    this.rows = this.cliffs.rows
  }

  update(): void { this.cliffs.update() }
  dispose(): void { this.cliffs.dispose() }
}
