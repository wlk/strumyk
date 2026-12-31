import { add, clamp, distance, length, levelDistance, pulled, quatFromYaw, quatInverse, quatMultiply, rotate, scale, sub, turnBetween, vec3, type Moving, type Quat, type Vec3 } from '../src/core/math'
import { Gear, type GearEvent } from '../src/game/gear'
import { NO_WORKS, type Works } from '../src/game/mudWork'
import { PhysicsWorld, STEP, type Item } from '../src/physics/physicsWorld'
import { Figure } from '../src/player/figure'
import { handlingOf, type Handling } from '../src/player/handling'
import type { View } from '../src/player/hands'
import { eyesAt } from '../src/player/head'
import { SIDES, type BonePose, type FigurePose, type Side } from '../src/player/skeleton'
import { Ground } from '../src/world/ground'
import type { ItemKind } from '../src/world/layout'
import { zAt } from '../src/world/stream'
import { EYES, LOW_EYES } from './handScene'
import { addEditableGround } from './streamScene'
import { walkerFrom } from './walkOn'

const HOME = { x: 58, z: zAt(58, -5) }
/** A quick hand on the mouse, radians per second. */
const TURNING = 7
/** For something this close to straight below the eyes nobody turns round, metres. The eyes move with every turn, so it would lie on the other side after each. */
const BELOW = 0.2
/** How fast the eyes of somebody go down who crouches, per second. */
const GOING_DOWN = 15

/** What is to be seen after a step, and what the player feels: how far the head is from where it is without bending. */
export interface Moment { readonly pose: FigurePose; readonly handling: Handling; readonly bend: Vec3; readonly eye: Vec3 }

/** A player with hands, backpack and shovel on ground that can be dug up: the whole gear, but no stream and no picture. `worksOf`: what soil sticks to. */
export const gearScene = (worksOf: (world: PhysicsWorld, ground: Ground) => Works = () => NO_WORKS) => {
  const [world, ground] = [new PhysicsWorld(), new Ground({ minX: 50, maxX: 66 })]
  addEditableGround(world, ground)
  const events: GearEvent[] = []
  const gear = new Gear(world, ground, () => null, (event) => events.push(event), undefined, worksOf(world, ground))
  const figure = new Figure()
  // Whoever moves the player makes them walk. Toward `looksAt` the view turns by itself, as fast as people do that.
  const player: { x: number; z: number; yaw: number; pitch: number; looksAt: Vec3 | null; crouches: boolean } = { x: HOME.x, z: HOME.z, yaw: 0, pitch: -0.7, looksAt: null, crouches: false }
  let eyes: Moving = { at: EYES, speed: 0 }
  const heightAt = (x: number, z: number): number => ground.heightAt(x, z)
  const feet = (): Vec3 => vec3(player.x, heightAt(player.x, player.z), player.z)
  const level = (): Vec3 => add(feet(), vec3(0, eyes.at, 0))
  const view = (): View => {
    const cos = Math.cos(player.pitch)
    return { eye: eyesAt(level(), player.yaw, player.pitch), direction: vec3(-Math.sin(player.yaw) * cos, Math.sin(player.pitch), -Math.cos(player.yaw) * cos) }
  }
  const walkOn = walkerFrom(feet())
  const poseOf = ({ body }: Item): BonePose => ({ position: body.translation(), rotation: body.rotation() })
  const lookAt = (point: Vec3): void => {
    const way = sub(point, view().eye)
    player.yaw = Math.atan2(-way.x, -way.z)
    player.pitch = Math.atan2(way.y, Math.hypot(way.x, way.z))
  }
  const turnTo = (point: Vec3): void => {
    const { yaw, pitch } = player
    const { eye } = view()
    const most = levelDistance(point, eye) < BELOW ? 0 : TURNING * STEP
    lookAt(point)
    player.yaw = yaw + clamp(turnBetween(yaw, player.yaw), -most, most)
    player.pitch = pitch + clamp(player.pitch - pitch, -TURNING * STEP, TURNING * STEP)
  }
  const step = (): Moment => {
    if (player.looksAt) turnTo(player.looksAt)
    eyes = pulled(eyes, player.crouches ? LOW_EYES : EYES, GOING_DOWN, STEP)
    gear.step(view(), STEP, player.crouches)
    world.step()
    const { hands } = gear
    const [bend, now] = [hands.bendAt(), view()]
    const handling = handlingOf(hands, { eye: add(now.eye, bend), direction: now.direction }, poseOf, 0)
    const pose = figure.update({
      ...walkOn(feet(), player.yaw), level: add(level(), bend), crouch: (EYES - eyes.at) / (EYES - LOW_EYES), yaw: player.yaw, pitch: player.pitch, grounded: true, footing: heightAt, kick: null, free: 2, touched: () => null,
      lunge: hands.lunge, twist: hands.twistAt(), drawn: hands.drawn, stoop: hands.stoop, load: hands.load, ...handling,
    }, STEP)
    return { pose, handling, bend, eye: add(level(), bend) }
  }
  const go = (seconds: number, seen?: (moment: Moment) => void): Moment => {
    let moment = step()
    seen?.(moment)
    for (let t = STEP; t < seconds - 1e-9; t += STEP) { moment = step(); seen?.(moment) }
    return moment
  }
  /** A place on the ground, seen from where the player stood at the beginning, who looked toward −z. */
  const placed = (ahead: number, aside: number, above = 0): Vec3 => {
    const [x, z] = [HOME.x + aside, HOME.z - ahead]
    return vec3(x, heightAt(x, z) + above, z)
  }
  const put = (id: number, kind: ItemKind, ahead: number, aside = 0, size = kind === 'rock' ? 0.7 : 1, yaw = 0): Item =>
    world.addItem({ id, kind, variant: 0, scale: size }, placed(ahead, aside, 0.15), quatFromYaw(yaw))
  const addTree = (id: number, ahead: number, aside = 0, radius = 0.12): void =>
    void world.addCapsule(placed(ahead, aside, -0.5), placed(ahead, aside, 5), radius, { type: 'tree', id })
  return { world, ground, gear, events, player, view, step, go, placed, put, addTree, lookAt, lookAtItem: (id: number): void => lookAt(world.items.get(id)!.body.translation()) }
}
export type GearScene = ReturnType<typeof gearScene>

/** Metres between both palms and the surface of a thing. */
export const palmsTo = ({ body }: Item, { pose }: Moment): readonly number[] => SIDES.map((side) => {
  const hand = pose.get(`${side}:hand`)!
  const palm = add(hand.position, rotate(hand.rotation, vec3(0, -0.08, 0)))
  return Math.min(...Array.from({ length: body.numColliders() }, (_, n) => distance(body.collider(n).projectPoint(palm, true)?.point ?? vec3(Infinity, 0, 0), palm)))
})
/** That of the closer one. */
export const palmTo = (item: Item, moment: Moment): number => Math.min(...palmsTo(item, moment))

/** Follows the head: how fast it gets, and how suddenly it changes its speed from one step to the next, m/s. */
export const headWatch = () => {
  let last: { readonly eye: Vec3; readonly speed: Vec3 | null } | null = null
  const most = { speed: 0, jerk: 0 }
  return {
    most,
    seen: ({ eye }: Moment): void => {
      const speed = last && scale(sub(eye, last.eye), 1 / STEP)
      if (speed) most.speed = Math.max(most.speed, length(speed))
      if (speed && last?.speed) most.jerk = Math.max(most.jerk, distance(speed, last.speed))
      last = { eye, speed }
    },
  }
}

/** Follows both hands, seen from the chest: how suddenly they change their speed from one step to the next, m/s. */
export const handWatch = ({ player }: GearScene) => {
  let last: { readonly at: Readonly<Record<Side, Vec3>>; readonly speed: Readonly<Record<Side, Vec3>> | null } | null = null
  const most = { left: 0, right: 0 }
  const seenFromChest = ({ pose }: Moment, side: Side): Vec3 => rotate(quatFromYaw(-player.yaw), sub(pose.get(`${side}:hand`)!.position, pose.get('chest')!.position))
  return {
    most,
    seen: (moment: Moment): void => {
      const at = { left: seenFromChest(moment, 'left'), right: seenFromChest(moment, 'right') }
      const before = last
      const speedOf = (side: Side): Vec3 => scale(sub(at[side], before!.at[side]), 1 / STEP)
      const speed = before && { left: speedOf('left'), right: speedOf('right') }
      for (const side of SIDES) if (speed && before.speed) most[side] = Math.max(most[side], distance(speed[side], before.speed[side]))
      last = { at, speed }
    },
  }
}

/** Follows the trunk: how fast the hips move, seen from the head, m/s, and how fast the chest turns, radians per second. */
export const trunkWatch = () => {
  let last: { readonly hips: Vec3; readonly chest: Quat } | null = null
  const most = { hips: 0, chest: 0 }
  return {
    most,
    seen: ({ pose, eye }: Moment): void => {
      const [hips, chest] = [sub(pose.get('pelvis')!.position, eye), pose.get('chest')!.rotation]
      if (last) {
        most.hips = Math.max(most.hips, distance(hips, last.hips) / STEP)
        most.chest = Math.max(most.chest, turningBetween(last.chest, chest))
      }
      last = { hips, chest }
    },
  }
}
/** How fast something turns from one step to the next, radians per second. */
export const turningBetween = (before: Quat, now: Quat): number => {
  const { x, y, z } = quatMultiply(quatInverse(before), now)
  return (2 * Math.asin(Math.min(1, Math.hypot(x, y, z)))) / STEP
}
