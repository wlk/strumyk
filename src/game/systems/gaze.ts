import { add, vec3, type Vec3 } from '../../core/math'
import type { View } from '../../player/hands'
import { eyesAt } from '../../player/head'
import type { Moment, Stage, System } from './stage'
import { Treading } from './treading'

export const viewDirection = (yaw: number, pitch: number): Vec3 =>
  vec3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))

/** From where the player looks, and where to. */
export class Gaze implements System {
  private current: View = { eye: vec3(0, 0, 0), direction: vec3(0, 0, -1) }

  constructor(private readonly stage: Stage) {}

  get view(): View { return this.current }

  /** The body has moved already, and a kick bends it. */
  step({ intent: { yaw }, pitch }: Moment): void {
    const lean = this.stage.get(Treading).footwork.leanAt()
    this.current = { eye: eyesAt(add(this.stage.player.eye(1), lean), yaw, pitch), direction: viewDirection(yaw, pitch) }
  }
}
