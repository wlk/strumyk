import { openCrowns } from '../crownGap'
import { TreeRenderer } from '../treeRenderer'
import type { Frame, Studio, ViewPart } from './studio'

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

  update({ pose, env, sunny }: Frame): void {
    const { forest } = this.studio.sim
    openCrowns(pose.eye, pose.above)
    this.trees.assign(pose.eye, pose.yaw, sunny)
    this.trees.update((id) => forest.motion(id), (id) => forest.load(id), env)
  }
}
