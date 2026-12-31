import { smoothstep } from '../../core/math'
import { openCrowns } from '../crownGap'
import { TreeRenderer } from '../treeRenderer'
import type { Frame, Studio, ViewPart } from './studio'

/** Strength of the sun from which on trees are drawn as finely as their shadows need it, and at which all of them are: there the shadows begin. */
const SUN = { from: 0.1, all: 0.4 } as const

/** Trees sway, carry water and snow, and have as many leaves as the season leaves them. */
export class TreesPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  private readonly trees: TreeRenderer

  constructor(private readonly studio: Studio) {
    const { layout, sim, textures, preset } = studio
    this.trees = new TreeRenderer(layout.trees, sim.trees, textures.sprays, preset.nearTrees)
    this.objects = [this.trees.group]
    this.hiddenInMirror = [this.trees.unmirrored]
  }

  update({ pose, env }: Frame): void {
    const { sim: { forest }, camera } = this.studio
    openCrowns(pose.eye, pose.above)
    this.trees.assign(camera, smoothstep(SUN.from, SUN.all, env.sunIntensity))
    this.trees.update((id) => forest.motion(id), (id) => forest.load(id), env)
  }
}
