import { STEP } from '../../physics/physicsWorld'
import { branchOnRay, CROWN } from '../../world/branches'
import { Gear, type GearEvent } from '../gear'
import { Digging } from './digging'
import { Gaze, viewDirection } from './gaze'
import { Sitting } from './sitting'
import type { Moment, Stage, System } from './stage'
import { Woods } from './woods'

/** How hard two hands shake a trunk, 0..1. */
const HAND_SHAKE = 0.85

/** What the player does with the hands: with the things of the forest, with soil, and with trees. */
export class Handiwork implements System {
  readonly gear: Gear

  constructor(private readonly stage: Stage) {
    const { physics, ground, trees } = stage
    this.gear = new Gear(physics, ground, (x, z) => stage.get(Digging).obstacleAt(x, z), (event) => this.hear(event),
      ({ eye, direction }, reach) => branchOnRay(trees.between(eye.x - CROWN, eye.x + CROWN), eye, direction, reach))
  }

  step({ intent: { yaw }, pitch }: Moment): void {
    const { eye } = this.stage.get(Gaze).view
    this.gear.step({ eye, direction: viewDirection(this.stage.get(Sitting).yawOfHands(yaw), pitch) }, STEP, this.stage.player.isCrouching)
  }

  private hear(event: GearEvent): void {
    if (event.type !== 'shakeTree') return this.stage.events.add(event)
    const { x, z } = this.stage.get(Gaze).view.direction
    this.stage.get(Woods).shakeTree(event.treeId, HAND_SHAKE, x, z)
  }
}
