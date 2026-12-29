import type { Vec3 } from '../../core/math'
import { STEP } from '../../physics/physicsWorld'
import { WetTwigs, type Body, type Brushed } from '../../sim/wetTwigs'
import { Environment } from './environment'
import type { Stage, System } from './stage'
import { Woods } from './woods'

/** Somebody moves through twigs: where they are, how fast they go, m/s, what they touch and which twigs let go of how many drops. `face` is always that of this player. */
export interface BrushEvent extends Brushed { readonly type: 'brush'; readonly position: Vec3; readonly motion: Vec3 }

/** The player among the walkers: the others have numbers from 0 on. */
const SELF = -1
/** Nobody sees drops that fall further away from the player than this, metres. */
const SEEN = 20

/**
 * Twigs rustle where somebody moves through them, and let go of their water. Nothing of it is told in a room: everybody knows where the
 * others are, and lets the drops fall in the moment in which they see them there.
 */
export class Brushing implements System {
  private readonly twigs: WetTwigs

  constructor(private readonly stage: Stage) {
    this.twigs = new WetTwigs(stage.trees, (id) => stage.get(Woods).forest.load(id))
  }

  step(): void {
    const { player, companions } = this.stage
    const { feet } = player
    this.twigs.step(STEP, this.stage.get(Environment).now)
    this.brush(SELF, { feet, eyes: player.eye(1).y - feet.y }, player.motion)
    for (const { id, now } of companions.all) {
      if (Math.hypot(now.feet.x - feet.x, now.feet.z - feet.z) < SEEN) this.brush(id, { feet: now.feet, eyes: now.eyes.y }, now.motion)
    }
  }

  private brush(walker: number, body: Body, motion: Vec3): void {
    const { stage } = this
    const brushed = this.twigs.brushedBy(walker, body, stage.get(Environment).now)
    if (brushed.leaves + brushed.twigs === 0) return
    const isOwn = walker === SELF
    stage.events.add({ type: 'brush', position: body.feet, motion, ...brushed, face: isOwn ? brushed.face : null }, isOwn)
  }
}
