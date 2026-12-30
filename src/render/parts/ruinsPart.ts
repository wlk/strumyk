import { clamp } from '../../core/math'
import { STEP } from '../../physics/physicsWorld'
import { RuinsView } from '../ruins'
import type { Frame, Studio, ViewPart } from './studio'

/** Leaves per metre of the setting that draws all of the ivy. */
const LUSH = 30
/** With fewer leaves than this share the ivy looks like large paper stars. */
const SPARSE = 0.55

/** Tower and cottage, with what grows on them and the jackdaws. */
export class RuinsPart implements ViewPart {
  readonly objects
  readonly hiddenInMirror
  private readonly ruins: RuinsView

  constructor(private readonly studio: Studio) {
    this.ruins = new RuinsView(studio.layout.ruins, clamp(studio.preset.leavesPerMetre / LUSH, SPARSE, 1))
    this.objects = [this.ruins.group]
    this.hiddenInMirror = [this.ruins.details]
  }

  update({ pose, env, alpha }: Frame): void {
    const { birdsUp, time } = this.studio.sim
    this.ruins.update(pose.eye, env, birdsUp === null ? null : time + alpha * STEP - birdsUp)
  }
}
