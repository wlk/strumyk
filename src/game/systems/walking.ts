import { normalize, vec3, type Vec3 } from '../../core/math'
import { STEP } from '../../physics/physicsWorld'
import { BACKPACK, weightOf } from '../../player/backpack'
import { Legs } from '../../player/legs'
import { Player, SPEED, type MoveIntent } from '../../player/player'
import { START } from '../../world/places'
import { zAt } from '../../world/stream'
import { Handiwork } from './handiwork'
import { Pushing } from './pushing'
import type { Moment, Stage, System } from './stage'
import { Treading } from './treading'

/** How much a full backpack slows the player down. */
const PACK_LOAD = 0.22
/** The feet sink in a little before they count as dry. */
const WET_FEET = 0.12

/** Level direction in which somebody wants to walk. */
const wayOf = ({ forward, right, yaw }: MoveIntent): Vec3 =>
  normalize(vec3(-Math.sin(yaw) * forward + Math.cos(yaw) * right, 0, -Math.cos(yaw) * forward - Math.sin(yaw) * right))

/** The body of the player goes as fast as water, load and a kicking leg allow, and pushes aside what lies in its way. */
export class Walking implements System {
  readonly player: Player
  private readonly legs: Legs
  /** How much what the legs push slows them down: 1 is not at all. */
  private legLoad = 1
  private depth = 0

  constructor(private readonly stage: Stage) {
    const { physics, ground } = stage
    // The ice is made after the player, and nobody asks for it before the first step.
    this.player = new Player(physics, START.x, zAt(START.x, START.distance), (x, z) => ground.heightAt(x, z),
      (x, z, onIt) => stage.get(Treading).footwork.carrying(x, z, onIt))
    this.legs = new Legs(physics)
  }

  /** Water around the feet before the last movement, metres. */
  get waterDepth(): number { return this.depth }

  step({ intent: wanted }: Moment): void {
    const { stage, player } = this
    const pushing = stage.get(Pushing)
    const intent = pushing.steered(wanted)
    const [{ gear }, { footwork }] = [stage.get(Handiwork), stage.get(Treading)]
    this.depth = this.waterAround(player.feet)
    player.step(intent, STEP, {
      waterDepth: this.depth, most: footwork.speedLimit(wayOf(intent)),
      // The feet of somebody who pushes go exactly as fast as the rock.
      load: pushing.isPushing ? 1 : this.legLoad * gear.hands.slowdown(wayOf(intent), SPEED[player.pace]) * (1 - PACK_LOAD * weightOf(gear.backpack) / BACKPACK.maxWeight),
    })
    this.legLoad = this.legs.step(player, pushing.effort?.item?.id ?? gear.hands.item?.id ?? null, STEP)
    footwork.swing()
  }

  /** On a trunk above the stream the feet stay dry, and on ice that carries. */
  private waterAround({ x, y, z }: Vec3): number {
    const { sim } = this.stage.water
    if (this.player.standsOnIce) return 0
    return Math.max(0, Math.min(sim.depthAt(x, z), (sim.surfaceAt(x, z) ?? y) - y + WET_FEET))
  }
}
