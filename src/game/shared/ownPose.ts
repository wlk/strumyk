import { sub } from '../../core/math'
import { poseOf } from '../../physics/touching'
import { handlingOf, type Handling } from '../../player/handling'
import { seenFrom } from '../../player/handPose'
import type { Side } from '../../player/skeleton'
import { gazeOf, viewOfHands } from '../ownPosture'
import type { Simulation } from '../simulation'
import { Boots } from '../systems/boots'
import type { HandDoing, WalkerPose } from '../walkerPose'

/** Tells what this player looks like at the moment, for the others to see. */
export class OwnPose {
  /** Numbers of what the hands were on. The others only have to know whether it is still the same. */
  private readonly numbers = new WeakMap<object, number>()
  private known = 0

  constructor(private readonly sim: Simulation) {}

  now(yaw: number, pitch: number): WalkerPose {
    const { player, hands, footwork, gear, stride } = this.sim
    const [{ feet }, climb] = [player, player.climbAt()]
    // What the hands do depends on where the eyes really are, with all that the steps do to them.
    const { eye } = gazeOf(this.sim, yaw, pitch)
    const handling = handlingOf(hands, viewOfHands(this.sim, eye, yaw, pitch), poseOf, 0, climb)
    const held = hands.carrying.map((item) => ({ id: item.id, ...poseOf(item) }))
    return {
      feet, yaw, pitch, eyes: sub(this.sim.eyeAt(1), feet), motion: player.motion, grounded: player.isGrounded, stride, pace: player.pace,
      body: { crouch: player.crouchAt(), twist: hands.twistAt(), drawn: hands.drawn, stoop: hands.stoop, load: hands.load, onBlade: hands.soilOnBlade },
      lunge: hands.lunge, climb: climb && { from: climb.from, to: climb.to, yaw: climb.yaw, wood: climb.wood, time: climb.time }, kick: footwork.swingAt(),
      hands: { left: this.hand('left', handling), right: this.hand('right', handling) },
      held, soil: gear.backpack.soil, dirt: this.sim.get(Boots).dirt, seat: player.seatAt(),
    }
  }

  private hand(side: Side, { grips, things, reaching }: Handling): HandDoing | null {
    const [grip, thing] = [grips[side], things[side]]
    return grip && thing && { on: thing.id, what: this.numberOf(thing.what), grip: seenFrom(thing.at.position, thing.at.rotation, grip), reach: reaching[side] }
  }

  private numberOf(what: object | number): number {
    if (typeof what === 'number') return what
    const number = this.numbers.get(what) ?? ++this.known
    this.numbers.set(what, number)
    return number
  }
}
