import { add, length, quatFromYaw, quatInverse, rotate, scale, sub, vec3, type Vec3 } from '../src/core/math'
import type { GameEvent, Simulation } from '../src/game/simulation'
import { STEP, type Item } from '../src/physics/physicsWorld'
import { aheadOf, rightOf } from '../src/player/head'
import { KICK, kickTimes } from '../src/player/kick'
import type { Swing } from '../src/player/kickPose'
import { IDLE, type MoveIntent } from '../src/player/player'
import { SIDES, TOES, type FigurePose, type Side } from '../src/player/skeleton'
import { streamDistance, WORLD, zAt } from '../src/world/stream'
import { drawnPlayer } from './drawnPlayer'
import { startSession } from './session'
import { solePoints } from './walkScene'

let sim: Simulation
/** Call it before all tests of a file. */
export const growForest = async (): Promise<Simulation> => {
  ({ sim } = await startSession({}))
  return sim
}

/** Everybody here looks along -x. */
export const YAW = Math.PI / 2
export const PITCH = -0.7
/** Tip of the toe cap, seen from the joint of the toes, metres. */
const TIP = vec3(0, 0.02, 0.05 - TOES.ahead)

/** A level piece of ground without things, trees and trunks: so much is free ahead of the player, and around them. Metres. */
const FREE = { ahead: 6, around: 1.6 } as const
const isFree = (x: number, z: number): boolean => {
  const near = (at: { readonly x: number; readonly z: number }): boolean => at.x > x - FREE.ahead && at.x < x + FREE.around && Math.abs(at.z - z) < FREE.around
  const heights = [-2, -1, -0.5, 0, 0.5].map((dx) => sim.ground.heightAt(x + dx, z))
  const slopes = heights.slice(1).map((height, i) => Math.abs(height - heights[i]!))
  return Math.max(...slopes) < 0.04 && ![...sim.physics.items.values()].some(({ body }) => near(body.translation())) && !sim.physics.castRay(vec3(x, heights[3]! + 0.3, z), vec3(-1, 0, 0), FREE.ahead)
}
export const openPlace = (): Vec3 => {
  for (let x = 52; x < 112; x += 0.7) for (const side of [-1, 1]) for (let d = 3.5; d < 9; d += 0.5) {
    const z = zAt(x, side * d)
    if (isFree(x, z)) return vec3(x, sim.ground.heightAt(x, z), z)
  }
  throw new Error('No level place without anything on it')
}

const FAR_AWAY = 6
/** Until the kick the ground holds a thing where it was put: which ones would roll away changes with every change of the forest. 1/s. */
const HELD = 30
/** A kick that nothing stops takes so long. */
export const SECONDS = kickTimes(1).seconds

/** Only what lies along the stream: other shapes and sizes of the same mass are kicked a little further or less far. */
const alongStream = (): readonly Item[] => [...sim.physics.items.values()].filter(({ id }) => {
  const spawn = sim.layout.items[id]
  return spawn !== undefined && Math.abs(streamDistance(spawn.x, spawn.z)) < WORLD.valley
})
/** The stone, or other thing, whose mass is closest to this one, kilograms. */
export const stoneOf = (mass: number, wanted: Item['kind'] = 'rock'): Item => alongStream().filter(({ kind }) => kind === wanted).reduce((best, now) => (Math.abs(now.mass - mass) < Math.abs(best.mass - mass) ? now : best))

/** The log of this shape that is closest to its usual size. */
export const logOf = (variant: number): Item => alongStream().filter((item) => item.kind === 'log' && item.variant === variant).reduce((best, now) => (Math.abs(now.scale - 1) < Math.abs(best.scale - 1) ? now : best))

/** One picture after a step. `lying`: where the thing was before the kick could move it in this step. */
interface Motion { readonly speed: Vec3; readonly turning: Vec3 }
export interface Moment { readonly motion: Motion | null; readonly time: number; readonly feet: Vec3; readonly swing: Swing | null; readonly pose: FigurePose; readonly lying: { readonly at: Vec3; readonly rotation: ReturnType<Item['body']['rotation']> } | null; readonly events: readonly GameEvent[]; readonly pace: number }
interface Scene { /** Any loose thing. `turned`: how it lies, radians. `after`: how long to look at it when the leg is back, seconds. */ readonly stone?: Item; readonly turned?: number; readonly after?: number; readonly ahead?: number; readonly aside?: number; readonly walk?: Partial<MoveIntent>; readonly before?: number }

/** Somebody stands, or has walked for some time, and kicks. `during` may change what they do after so many seconds. */
export const kicked = ({ stone, turned = 0, after = 0.2, ahead = 0.6, aside = 0.08, walk = {}, before = 0.4 }: Scene, during: (time: number) => Partial<MoveIntent> = () => walk): readonly Moment[] => {
  const spot = openPlace()
  // Feet that are close to where they were go on with their last step. From further away they begin anew, like those of the figure.
  sim.teleport(spot.x + FAR_AWAY, spot.z)
  sim.step(IDLE, 0)
  sim.teleport(spot.x, spot.z)
  const draw = drawnPlayer(sim)
  const step = (time: number, intent: Partial<MoveIntent>): Moment => {
    const lying = stone ? { at: stone.body.translation(), rotation: stone.body.rotation() } : null
    sim.step({ ...IDLE, yaw: YAW, ...intent }, PITCH)
    const motion = stone ? { speed: stone.body.linvel(), turning: stone.body.angvel() } : null
    return { motion, time, feet: sim.player.feet, swing: sim.footwork.swingAt(), pose: draw(intent.yaw ?? YAW, PITCH), lying, events: sim.takeEvents(), pace: sim.player.speed }
  }
  const usual = stone && { linear: stone.body.linearDamping(), angular: stone.body.angularDamping() }
  if (stone) {
    const { x, z } = add(spot, add(scale(aheadOf(YAW), ahead), scale(rightOf(YAW), aside)))
    stone.body.setTranslation({ x, y: sim.ground.heightAt(x, z) + 0.15, z }, true)
    // Not as it happened to lie in the forest: from some sides it rolls out of reach.
    stone.body.setRotation(quatFromYaw(turned), true)
    stone.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    stone.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    stone.body.setLinearDamping(HELD)
    stone.body.setAngularDamping(HELD)
    for (let time = 0; time < 1; time += STEP) step(time, {})
  }
  for (let time = 0; time < before; time += STEP) step(time, walk)
  if (stone && usual) {
    stone.body.setLinearDamping(usual.linear)
    stone.body.setAngularDamping(usual.angular)
  }
  sim.footwork.kick()
  const moments: Moment[] = []
  for (let time = STEP; time < SECONDS + after; time += STEP) moments.push(step(time, during(time)))
  return moments
}
export const landing = (moments: readonly Moment[]): Moment => moments.find(({ swing }) => swing && swing.time >= KICK.lands)!
export const tipOf = (pose: FigurePose, side: Side): Vec3 => { const { position, rotation } = pose.get(`${side}:toes`)!; return add(position, rotate(rotation, TIP)) }
/** How far the toe cap is from the stone where it lay, metres: less than nothing if it is inside. */
export const gapTo = (stone: Item, { pose, lying }: Moment, side: Side): number => {
  const inIts = rotate(quatInverse(lying!.rotation), sub(tipOf(pose, side), lying!.at))
  const now = add(stone.body.translation(), rotate(stone.body.rotation(), inIts))
  const { point, isInside } = stone.body.collider(0).projectPoint(now, false)!
  return (isInside ? -1 : 1) * length(sub(point, now))
}

export const PACES = [['slowly', { forward: 1, slow: true }], ['at the usual pace', { forward: 1 }], ['running', { forward: 1, run: true }]] as const
/** Whoever walks may finish a step before the leg swings forward: seconds. */
export const LAST_STEP = 0.19
export const otherThan = (side: Side): Side => SIDES.find((each) => each !== side)!
/** Speed of a sole where it is slowest, m/s: it rolls from the heel to the toes while the body goes on, so not all of a foot that stands stays where it is. */
export const slidingOf = (moments: readonly Moment[], side: Side): readonly { readonly time: number; readonly speed: number }[] =>
  moments.slice(1).map((now, i) => {
    const old = solePoints(moments[i]!, side)
    return { time: now.time, speed: Math.min(...solePoints(now, side).map((point, n) => length(sub(point, old[n]!)))) / STEP }
  })
