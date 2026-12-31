import { add, distance, dot, rotate, vec3, type Vec3 } from '../src/core/math'
import { FILTER, PhysicsWorld, STEP } from '../src/physics/physicsWorld'
import { Figure } from '../src/player/figure'
import type { Manner } from '../src/player/armPose'
import { footingAround, touchedIn } from '../src/player/footing'
import { handlingOf } from '../src/player/handling'
import { Hands, type View } from '../src/player/hands'
import { aheadOf, eyesAt, rightOf } from '../src/player/head'
import { IDLE, Player, type MoveIntent } from '../src/player/player'
import { BODY, TOES, type FigurePose, type Side } from '../src/player/skeleton'
import { Steps } from '../src/player/steps'
import { centerZ } from '../src/world/stream'

/** Where the player begins, on a line that nobody is kept away from. They look along +x. */
export const START = vec3(66, 0, centerZ(66))
export const EAST = -Math.PI / 2
/** How far the small world reaches in all directions, metres. The longest walks are more than 12 m long. */
const SIZE = 20
/** Soles that are a little deeper than the surface still stand on it, metres. */
const INSIDE = 0.05

export interface Surroundings {
  /** Height of the ground, `ahead` of the place where the player begins. */
  readonly groundAt?: (ahead: number) => number
  /** Puts things into the world. */
  readonly build?: (world: PhysicsWorld) => void
  /** Pictures per second. The simulation always makes its 60 steps, and the pictures show what is between two of them. */
  readonly rate?: number
  /** How arms hang that have nothing to do: those of others, or those of the player. */
  readonly manner?: Manner
}
/** What is to be seen after a step. `share` of a climb, or null before and after it. */
export interface Moment { readonly pose: FigurePose; readonly eye: Vec3; readonly share: number | null; readonly time: number }

/** Points of a sole, seen from its joints: back edge of the heel, ball of the foot and tip of the toes. */
export const solePoints = ({ pose }: Pick<Moment, 'pose'>, side: Side): readonly [heel: Vec3, ball: Vec3, tip: Vec3] => {
  const [foot, toes] = [pose.get(`${side}:foot`)!, pose.get(`${side}:toes`)!]
  const on = ({ position, rotation }: typeof foot, at: Vec3): Vec3 => add(position, rotate(rotation, at))
  return [on(foot, vec3(0, -BODY.ankle, 0.05)), on(foot, vec3(0, -BODY.ankle, -TOES.ahead)), on(toes, vec3(0, -TOES.up, -0.06))]
}

/** Somebody who walks through a small world: the whole body, with whatever is in the hands. */
export const walkScene = ({ groundAt = () => 0, build = () => {}, rate = 1 / STEP, manner = 'carried' }: Surroundings = {}) => {
  const world = new PhysicsWorld()
  const heightAt = (x: number): number => groundAt(x - START.x)
  world.addGround(heightAt, { minX: START.x - SIZE, maxX: START.x + SIZE, minZ: START.z - SIZE, maxZ: START.z + SIZE }, 0.5)
  build(world)
  world.step()
  const [player, hands, figure] = [new Player(world, START.x, START.z, heightAt), new Hands(world), new Figure(0, manner)]
  const look = { yaw: EAST, pitch: -0.6 }
  const steps = new Steps(1)
  const viewFrom = (level: Vec3): View => {
    const cos = Math.cos(look.pitch)
    return { eye: eyesAt(level, look.yaw, look.pitch), direction: vec3(-Math.sin(look.yaw) * cos, Math.sin(look.pitch), -Math.cos(look.yaw) * cos) }
  }
  const step = (intent: Partial<MoveIntent>): void => {
    player.step({ ...IDLE, yaw: look.yaw, ...intent }, STEP)
    const { motion, speed, distanceWalked: distance, isGrounded: grounded } = player
    steps.update({ distance, speed, forward: speed > 0.01 ? dot(motion, aheadOf(look.yaw)) / speed : 1, aside: speed > 0.01 ? dot(motion, rightOf(look.yaw)) / speed : 0, grounded }, null, STEP)
    hands.step(viewFrom(player.eye()), STEP, 0)
    world.step()
  }
  /** `alpha`: how much of the time since the step before the last one has gone by. */
  const draw = (alpha: number, dt: number, time: number): Moment => {
    if (Math.abs(player.feet.x - START.x) > SIZE) throw new Error('This walk leads out of the small world')
    const [feet, level, climb] = [player.feetAt(alpha), add(player.eye(alpha), hands.bendAt(alpha)), player.climbAt(alpha)]
    const pose = figure.update({
      feet, level, ...look, motion: player.motion, grounded: player.isGrounded, climb, seat: player.seatAt(alpha), crouch: player.crouchAt(alpha), stride: steps.strideAt(alpha),
      footing: footingAround(world, feet), kick: null, free: 2, touched: touchedIn(world), lunge: hands.lunge, twist: hands.twistAt(alpha), drawn: hands.drawn, stoop: hands.stoop, load: hands.load,
      ...handlingOf(hands, viewFrom(level), ({ body }) => ({ position: body.translation(), rotation: body.rotation() }), (1 - alpha) * STEP, climb),
    }, dt)
    return { pose, eye: level, share: climb && climb.time / climb.seconds, time }
  }
  /** Time that has passed for the pictures, but not yet for the simulation. */
  let left = 0
  const picture = (intent: Partial<MoveIntent>, time: number): Moment => {
    left += 1 / rate
    // Sixty times a sixtieth is not exactly one.
    for (; left > STEP - 1e-9; left -= STEP) step(intent)
    left = Math.max(0, left)
    return draw(left < 1e-9 && rate * STEP <= 1 + 1e-9 ? 1 : left / STEP, 1 / rate, time)
  }
  const go = (seconds: number, intent: Partial<MoveIntent> = {}, seen?: (moment: Moment) => void): Moment => {
    let moment = picture(intent, 0)
    seen?.(moment)
    for (let time = 1 / rate; time < seconds - 1e-9; time += 1 / rate) { moment = picture(intent, time); seen?.(moment) }
    return moment
  }
  /** How deep a point is in the ground or in anything else that is solid and to be seen, metres; 0 outside. */
  const depthOf = (point: Vec3): number => {
    let deepest = Math.max(0, heightAt(point.x) - point.y)
    world.rapier.intersectionsWithPoint(point, (collider) => {
      const out = world.ownerOf(collider.handle).type === 'ground' ? null : collider.projectPoint(point, false)
      if (out) deepest = Math.max(deepest, distance(out.point, point))
      return true
    }, undefined, FILTER.solid)
    return deepest
  }
  /** Room between a point and what is solid and to be seen below it, metres; 0 for a point that is up to 5 cm inside. */
  const gapBelow = (point: Vec3): number => Math.max(0, (world.castRay(add(point, vec3(0, INSIDE, 0)), vec3(0, -1, 0), 2, FILTER.solid)?.distance ?? 2) - INSIDE)
  go(0.3)
  return { world, player, hands, figure, look, go, depthOf, gapBelow, heightAt }
}
export type WalkScene = ReturnType<typeof walkScene>
