import { beforeAll, describe, expect, it } from 'vitest'
import { add, quatFromYaw, quatInverse, quatMultiply, vec3, type Quat } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import type { ItemKind } from '../src/world/layout'
import { gearScene, handWatch, headWatch, palmTo, trunkWatch, turningBetween, type GearScene } from './gearScene'

beforeAll(loadRapier)

/** Seconds between the key and the turn. */
const AFTER = [0.05, 0.25, 0.45] as const
/** Metres per second. Nobody walks that fast while bending down. */
const WALKING = 2.1
const walkOn = ({ player, gear: { hands } }: GearScene): void => { player.z -= WALKING * hands.slowdown(vec3(0, 0, -1)) * STEP }
/** For this long, seconds. */
const OVER_IT = 0.45
/**
 * Speed of the hips, seen from the head, m/s, and of the chest that turns, radians per second. The view alone turns with 7, and hips that have
 * waited for a foot take the chest along with 12, while it still turns away from the thing.
 */
const MOST = { hips: 5, chest: 21 } as const
const THINGS: readonly (readonly [ItemKind, number])[] = [['rock', 0.7], ['rock', 1.3], ['stick', 1]]

const turnBy = ({ player, view }: GearScene, angle: number): void => {
  player.looksAt = add(view().eye, vec3(-Math.sin(angle) * 3, -1, -Math.cos(angle) * 3))
}

/** Somebody presses the key in front of a thing, and turns while the hand is on its way. Returns how often a hand took it. */
const takeAndTurn = ([kind, size]: (typeof THINGS)[number], ahead: number, angles: readonly number[], walks = false): number =>
  angles.flatMap((angle) => AFTER.map((after) => ({ angle, after }))).filter(({ angle, after }) => {
    const scene = gearScene()
    const { player, gear, world } = scene
    scene.put(1, kind, ahead, 0.1, size)
    scene.go(1.2)
    scene.lookAtItem(1)
    scene.go(0.1)
    gear.use()
    scene.go(after)
    turnBy(scene, angle)
    const [head, hands, trunk, { body }] = [headWatch(), handWatch(scene), trunkWatch(), world.items.get(1)!]
    const seenRotation = (): Quat => quatMultiply(quatInverse(quatFromYaw(player.yaw)), body.rotation())
    const name = `turned by ${angle} after ${after} s`
    let before = seenRotation()
    for (let t = 0; t < 2.5; t += STEP) {
      if (walks && t < OVER_IT) walkOn(scene)
      const moment = scene.go(STEP)
      head.seen(moment)
      hands.seen(moment)
      trunk.seen(moment)
      const now = seenRotation()
      if (body.isKinematic()) expect(turningBetween(before, now), name).toBeLessThan(16)
      before = now
    }
    expect(head.most.speed, name).toBeLessThan(4.5)
    expect(Math.max(hands.most.left, hands.most.right), name).toBeLessThan(9)
    expect(trunk.most.hips, name).toBeLessThan(MOST.hips)
    expect(trunk.most.chest, name).toBeLessThan(MOST.chest)
    return gear.hands.isReady
  }).length

describe('neither head nor hands nor hips jump, and nothing flips over in the hand', () => {
  it.each(THINGS)('of somebody who takes a thing and turns away at once: %s, size %d', (...thing) => {
    expect(takeAndTurn(thing, 0.95, [-3, -1.7, 1, 2.4])).toBeGreaterThan(0)
  })

  it.each(THINGS)('of somebody who walks over it and turns round: %s, size %d', (...thing) => {
    expect(takeAndTurn(thing, 0.45, [-3.1, -2.6, 2.6, 3.1], true)).toBeGreaterThan(0)
  })
})

describe('wood that somebody grabs who walks over it and turns', () => {
  it.each(['branch', 'log'] as const)('comes up with the hands, not before them, and the hands do not jump: %s', (kind) => {
    for (const lies of [0.8, 1.57, 2.4]) for (const [angle, after] of [[-1.7, 0.05], [-2.4, 0.25], [1.7, 0.45]] as const) {
      const scene = gearScene()
      const item = scene.put(1, kind, 0.7, 0.1, 1, lies)
      scene.go(1.5)
      scene.lookAtItem(1)
      scene.go(0.1)
      scene.gear.use()
      scene.go(after)
      turnBy(scene, angle)
      const [head, hands, start] = [headWatch(), handWatch(scene), item.body.translation().y]
      const name = `lies ${lies}, turned by ${angle} after ${after} s`
      let isUp = false
      for (let t = 0; t < 1.6; t += STEP) {
        if (t < OVER_IT) walkOn(scene)
        const moment = scene.go(STEP)
        head.seen(moment)
        hands.seen(moment)
        if (isUp || item.body.translation().y < start + 0.02) continue
        isUp = true
        expect(palmTo(item, moment), name).toBeLessThan(0.1)
      }
      expect(isUp, name).toBe(true)
      expect(Math.max(hands.most.left, hands.most.right), name).toBeLessThan(9)
      // The walk is part of it.
      expect(head.most.speed, name).toBeLessThan(5.5)
    }
  })
})
