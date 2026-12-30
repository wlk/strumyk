import { GroundCover } from '../groundCover'
import type { Frame, Studio, ViewPart } from './studio'

/** Leaves that lie too far away to be moved, grass, ferns and herbs. */
export class GroundCoverPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  readonly hiddenInCube
  readonly rows
  private readonly cover: GroundCover

  constructor({ textures, preset }: Studio) {
    this.cover = new GroundCover(textures.leaves, preset.leavesPerMetre, preset.litter.reach)
    const { inland, waterside } = this.cover
    this.objects = [inland, waterside]
    this.hiddenInMirror = [inland]
    this.hiddenInCube = [waterside]
    this.rows = this.cover.rows
  }

  update({ env }: Frame): void { this.cover.update(env) }
  dispose(): void { this.cover.dispose() }
}
