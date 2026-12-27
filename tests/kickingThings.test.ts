import { beforeAll, describe, expect, it } from 'vitest'
import { add, dot, length, quatInverse, rotate, scale, sub, vec3, type Vec3 } from '../src/core/math'
import type { GameEvent, Simulation } from '../src/game/simulation'
import { STEP, type Item } from '../src/physics/physicsWorld'
import { aheadOf, rightOf } from '../src/player/head'
import { KICK } from '../src/player/kick'
import type { Swing } from '../src/player/kickPose'
import { IDLE, type MoveIntent } from '../src/player/player'
import { SIDES, TOES, type FigurePose, type Side } from '../src/player/skeleton'
import { zAt } from '../src/world/stream'
import { drawnPlayer } from './drawnPlayer'
import { ofType, startSession } from './session'
import { LEVEL } from './streamScene'
import { solePoints } from './walkScene'
import { place } from './weight'

let sim: Simulation
beforeAll(async () => { ({ sim } = await startSession({})) }, 60_000)

/** Everybody here looks along -x. */
const YAW = Math.PI / 2
const PITCH = -0.7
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
const openPlace = (): Vec3 => {
  for (let x = 52; x < 112; x += 0.7) for (const side of [-1, 1]) for (let d = 3.5; d < 9; d += 0.5) {
    const z = zAt(x, side * d)
    if (isFree(x, z)) return vec3(x, sim.ground.heightAt(x, z), z)
  }
  throw new Error('No level place without anything on it')
}

const FAR_AWAY = 6

/** The stone whose mass is closest to this one, kilograms. */
const stoneOf = (mass: number): Item => [...sim.physics.items.values()].filter(({ kind }) => kind === 'rock').reduce((best, now) => (Math.abs(now.mass - mass) < Math.abs(best.mass - mass) ? now : best))

/** One picture after a step. `lying`: where the thing was before the kick could move it in this step. */
interface Moment { readonly time: number; readonly feet: Vec3; readonly swing: Swing | null; readonly pose: FigurePose; readonly lying: { readonly at: Vec3; readonly rotation: ReturnType<Item['body']['rotation']> } | null; readonly events: readonly GameEvent[]; readonly pace: number }
interface Scene { readonly stone?: Item; readonly ahead?: number; readonly aside?: number; readonly walk?: Partial<MoveIntent>; readonly before?: number }

/** Somebody stands, or has walked for some time, and kicks. `during` may change what they do after so many seconds. */
const kicked = ({ stone, ahead = 0.6, aside = 0.08, walk = {}, before = 0.4 }: Scene, during: (time: number) => Partial<MoveIntent> = () => walk): readonly Moment[] => {
  const spot = openPlace()
  // Feet that are close to where they were go on with their last step. From further away they begin anew, like those of the figure.
  sim.teleport(spot.x + FAR_AWAY, spot.z)
  sim.step(IDLE, 0)
  sim.teleport(spot.x, spot.z)
  const draw = drawnPlayer(sim)
  const step = (time: number, intent: Partial<MoveIntent>): Moment => {
    const lying = stone ? { at: stone.body.translation(), rotation: stone.body.rotation() } : null
    sim.step({ ...IDLE, yaw: YAW, ...intent }, PITCH)
    return { time, feet: sim.player.feet, swing: sim.footwork.swingAt(), pose: draw(intent.yaw ?? YAW, PITCH), lying, events: sim.takeEvents(), pace: sim.player.speed }
  }
  if (stone) {
    const { x, z } = add(spot, add(scale(aheadOf(YAW), ahead), scale(rightOf(YAW), aside)))
    stone.body.setTranslation({ x, y: sim.ground.heightAt(x, z) + 0.15, z }, true)
    // Not as it happened to lie in the forest: from some sides it rolls out of reach.
    stone.body.setRotation(LEVEL, true)
    stone.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    stone.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    for (let time = 0; time < 1; time += STEP) step(time, {})
  }
  for (let time = 0; time < before; time += STEP) step(time, walk)
  sim.footwork.kick()
  const moments: Moment[] = []
  for (let time = STEP; time < KICK.seconds + 0.2; time += STEP) moments.push(step(time, during(time)))
  return moments
}
const otherThan = (side: Side): Side => SIDES.find((each) => each !== side)!
const landing = (moments: readonly Moment[]): Moment => moments.find(({ swing }) => swing && swing.time >= KICK.lands)!
const tipOf = (pose: FigurePose, side: Side): Vec3 => { const { position, rotation } = pose.get(`${side}:toes`)!; return add(position, rotate(rotation, TIP)) }
/** How far the toe cap is from the stone where it lay, metres: less than nothing if it is inside. */
const gapTo = (stone: Item, { pose, lying }: Moment, side: Side): number => {
  const inIts = rotate(quatInverse(lying!.rotation), sub(tipOf(pose, side), lying!.at))
  const now = add(stone.body.translation(), rotate(stone.body.rotation(), inIts))
  const { point, isInside } = stone.body.collider(0).projectPoint(now, false)!
  return (isInside ? -1 : 1) * length(sub(point, now))
}
/** How far the boot goes on after it has landed, metres. */
const furtherOf = (moments: readonly Moment[]): number => {
  const { pose, swing } = landing(moments)
  const { side } = swing!
  return Math.max(...moments.filter((now) => now.swing && now.swing.time > KICK.lands).map((now) => dot(sub(tipOf(now.pose, side), tipOf(pose, side)), aheadOf(YAW))))
}
/** Speed of a sole where it is slowest, m/s: it rolls from the heel to the toes while the body goes on, so not all of a foot that stands stays where it is. */
const slidingOf = (moments: readonly Moment[], side: Side): readonly { readonly time: number; readonly speed: number }[] =>
  moments.slice(1).map((now, i) => {
    const old = solePoints(moments[i]!, side)
    return { time: now.time, speed: Math.min(...solePoints(now, side).map((point, n) => length(sub(point, old[n]!)))) / STEP }
  })
const speedsOf = (moments: readonly Moment[], bone: Parameters<FigurePose['get']>[0]) =>
  moments.slice(1).map(({ time, swing, pose }, i) => ({ time, swing, speed: length(sub(place(pose, bone), place(moments[i]!.pose, bone))) / STEP }))

describe('kicks in the forest', () => {
  it.each([3, 10, 35])('the toe cap meets a stone of %i kg when it begins to move', (mass) => {
    const stone = stoneOf(mass)
    const moments = kicked({ stone })
    const moment = landing(moments)
    expect(ofType(moment.events, 'strike')[0]).toMatchObject({ target: { type: 'item', id: stone.id } })
    // It depends a little on which stone of the forest weighs so much.
    expect(Math.abs(gapTo(stone, moment, moment.swing!.side))).toBeLessThan(0.055)
  })

  it('a heavy stone stops the boot, a light one does not', () => {
    expect(furtherOf(kicked({ stone: stoneOf(3) }))).toBeGreaterThan(0.08)
    expect(furtherOf(kicked({ stone: stoneOf(35) }))).toBeLessThan(0.03)
  })

  it('a heavy stone stops the boot of somebody who turns to it after the key was pressed, too', () => {
    const stone = stoneOf(35)
    const moments = kicked({ stone, walk: { yaw: YAW + 1.2 } }, (time) => ({ yaw: time < 0.05 ? YAW + 1.2 : YAW }))
    expect(moments.flatMap(({ events }) => ofType(events, 'strike'))).toHaveLength(1)
    expect(furtherOf(moments)).toBeLessThan(0.03)
  })

  it('takes the leg on the side of the thing', () => {
    const sideFor = (aside: number): Side => landing(kicked({ stone: stoneOf(4), aside })).swing!.side
    expect([sideFor(0.2), sideFor(0), sideFor(-0.2)]).toEqual(['right', 'right', 'left'])
  })

  const PACES = [['slowly', { forward: 1, slow: true }], ['at the usual pace', { forward: 1 }], ['running', { forward: 1, run: true }]] as const
  /** They may finish a step before the leg swings forward, and until then that leg is behind the other one: seconds. */
  const [LAST_STEP, BEHIND] = [0.19, 0.15]
  /** So far at least, metres: the end of a slow step brings the feet as close together as 10 cm. */
  const APART = 0.05
  /** No foot changes its speed by more than this from one step to the next, m/s. That of a runner who lands does it by 4.6. */
  const SUDDEN = 5
  /** At different moments of a step, seconds after they set off. */
  const BEFORE = Array.from({ length: 8 }, (_, i) => 0.8 + i * 0.07)
  /** Kicks at all these moments. Several tests look at the same ones. */
  const known = new Map<Partial<MoveIntent>, readonly (readonly Moment[])[]>()
  const kicksOf = (walk: Partial<MoveIntent>): readonly { readonly before: string; readonly moments: readonly Moment[] }[] => {
    const all = known.get(walk) ?? BEFORE.map((before) => kicked({ walk, before }))
    known.set(walk, all)
    return all.map((moments, i) => ({ before: BEFORE[i]!.toFixed(2), moments }))
  }

  it.each(PACES)('whoever walks %s goes slowly and stands on one foot, ahead of the other, until the leg is back', (_, walk) => {
    const sides = kicksOf(walk).map(({ before, moments }) => {
      const { side } = moments[0]!.swing!
      const other = otherThan(side)
      const swinging = moments.filter(({ swing }) => swing && swing.time > LAST_STEP)
      const { pose } = moments.find(({ time }) => time >= BEHIND)!
      const ahead = (each: Side): number => dot(place(pose, `${each}:foot`), aheadOf(YAW))
      expect(ahead(side), `after ${before} s`).toBeLessThan(ahead(other) - APART)
      for (const { time, speed } of slidingOf(swinging, other)) expect(speed, `after ${before} s, ${time.toFixed(2)} s into the kick`).toBeLessThan(0.1)
      // Runners need a moment to slow down.
      expect(landing(moments).pace).toBeLessThan(1)
      expect(moments.at(-1)!.pace).toBeGreaterThan(landing(moments).pace + 0.1)
      return side
    })
    expect(new Set(sides).size).toBe(2)
  })

  it.each(PACES)('somebody who walks %s and has to make one more step pushes off from the ground for it', (_, walk) => {
    const pushed = kicksOf(walk).map(({ before, moments }) => {
      const [{ pose, feet, swing }] = moments as [Moment]
      const { side, onto } = swing!
      const lowest = Math.min(...solePoints({ pose }, side).map(({ x, y, z }) => y - sim.ground.heightAt(x, z)))
      // A foot that is far behind has done that already.
      if (!onto || lowest > 0.02 || dot(sub(feet, place(pose, `${side}:foot`)), aheadOf(YAW)) > 0.25) return false
      for (const { time, speed } of slidingOf(moments.slice(0, 3), side)) expect(speed, `after ${before} s, ${time.toFixed(2)} s into the kick`).toBeLessThan(0.3)
      return true
    })
    expect(pushed).toContain(true)
  })

  it.each(PACES)('the feet of somebody who walks %s and kicks go from one movement into the next', (_, walk) => {
    for (const { before, moments } of kicksOf(walk)) {
      for (const side of SIDES) {
        const speeds = moments.slice(1).map((now, i) => ({
          time: now.time, speed: scale(sub(sub(place(now.pose, `${side}:foot`), now.feet), sub(place(moments[i]!.pose, `${side}:foot`), moments[i]!.feet)), 1 / STEP),
        }))
        speeds.slice(1).forEach(({ time, speed }, i) => {
          expect(length(sub(speed, speeds[i]!.speed)), `${side} foot after ${before} s, ${time.toFixed(2)} s into the kick`).toBeLessThan(SUDDEN)
        })
      }
    }
  })

  it.each([['stands', {}, 0.4], ...PACES.map(([name, walk]) => [`walks ${name}`, walk, 1] as const)] as const)('somebody who %s is only heard when a foot comes down', (_, walk, before) => {
    // Everybody goes on from there.
    const moments = kicked({ walk, before }, () => ({ forward: 1 }))
    const heard = moments.flatMap(({ events, time }) => ofType(events, 'step').map(() => time))
    const [last] = heard.filter((time) => time > LAST_STEP)
    expect(last).toBeGreaterThan(KICK.seconds - 2 * STEP)
    expect(last).toBeLessThan(KICK.seconds + 2 * STEP)
    expect(heard.filter((time) => time <= LAST_STEP).length).toBeLessThanOrEqual(1)
    // Then the other leg takes the next step.
    const { side } = moments[0]!.swing!
    const height = (each: Side): number => place(moments.at(-1)!.pose, `${each}:foot`).y
    expect(height(otherThan(side))).toBeGreaterThan(height(side) + 0.03)
  })

  const [SLOWLY, WALK, RUN] = PACES.map(([, walk]) => walk) as [Partial<MoveIntent>, Partial<MoveIntent>, Partial<MoveIntent>]
  it.each([
    ['stands and walks on', {}, 0.4, WALK], ['stands and runs', {}, 0.4, RUN], ['has just set off', WALK, 0.08, WALK], ['sneaks and then runs', SLOWLY, 1, RUN],
    ['walks and then runs', WALK, 1, RUN], ['walks and stops', WALK, 1, {}], ['runs and turns back', RUN, 1.1, { forward: -1 }], ['stands and goes back', {}, 0.4, { forward: -1 }],
    ['stands and goes to the side', {}, 0.4, { right: 1 }], ['walks and goes to the side', WALK, 1, { right: -1 }],
  ] as const)('one foot stays below the body of somebody who %s meanwhile', (_, walk, before, then) => {
    const moments = kicked({ walk, before }, () => then)
    const other = otherThan(moments[0]!.swing!.side)
    const swinging = moments.filter(({ swing }) => swing && swing.time > LAST_STEP)
    for (const { time, speed } of slidingOf(swinging, other)) expect(speed, `after ${time.toFixed(2)} s`).toBeLessThan(0.1)
    for (const { time, feet, pose } of swinging) {
      const { x, z } = place(pose, `${other}:foot`)
      expect(Math.hypot(x - feet.x, z - feet.z), `after ${time.toFixed(2)} s`).toBeLessThan(0.45)
    }
  })

  it('ends without a jump and hits nothing when the player crouches in the middle of it', () => {
    const stone = stoneOf(4)
    for (const from of [0.05, 0.15, 0.25]) {
      const moments = kicked({ stone }, (time) => ({ crouch: time > from }))
      expect(moments.flatMap(({ events }) => ofType(events, 'strike'))).toHaveLength(0)
      expect(moments.find(({ time }) => time > from + 0.2)!.swing).toBeNull()
      // Those who crouch without a kick go down as fast as this.
      const limits = [['right:foot', 9], ['left:foot', 2.5], ['pelvis', 5]] as const
      for (const [bone, most] of limits) for (const { time, speed } of speedsOf(moments, bone)) expect(speed, `${bone} after ${time.toFixed(2)} s`).toBeLessThan(most)
    }
  })
})
