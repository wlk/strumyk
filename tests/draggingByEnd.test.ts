import { beforeAll, describe, expect, it } from 'vitest'
import { add, distance, dot, length, normalize, quatFromYaw, rotate, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { SIDES } from '../src/player/skeleton'
import { ITEM_SHAPES } from '../src/world/itemShapes'
import { handScene } from './handScene'

beforeAll(loadRapier)

/** It points away from the player, who stands at one of its ends, or it lies across and they stand beside that end. */
type Way = 'away' | 'across'
interface Taken { readonly variant: number; readonly size?: number; readonly way?: Way; /** From its middle, 1 is the very end. */ readonly share?: number }
const DEGREES = 180 / Math.PI
/** How fast people walk with it if nothing holds them back, m/s. */
const WALKS = 1.2

const byItsEnd = ({ variant, size = 1, way = 'away', share = 0.85 }: Taken) => {
  const shape = ITEM_SHAPES.log[variant]!
  if (shape.kind === 'rock') throw new Error('not a log')
  const nodes = shape.limbs[0]!
  const half = ((nodes.at(-1)!.x - nodes[0]!.x) * size) / 2
  const along = way === 'away' ? vec3(0, 0, -1) : vec3(1, 0, 0)
  const scene = handScene({ kind: 'log', size, variant, at: add(vec3(0, 0.25, -0.75), scale(along, half * share)), turn: quatFromYaw(way === 'away' ? Math.PI / 2 : 0) })
  const { body, mass } = scene.item
  const seen = (x: number, y: number, z: number): Vec3 => add(body.translation(), rotate(body.rotation(), scale(vec3(x, y, z), size)))
  const place = ({ x, y, z }: Vec3): Vec3 => seen(x, y, z)
  scene.hands.take(1, sub(body.worldCom(), scale(along, half * share)))
  return {
    ...scene, name: `log ${variant}, ${mass.toFixed(0)} kg, ${way}`,
    /** From the hands to the other end: it points down by so many degrees. */
    tilt: (): number => -Math.asin(normalize(sub(place(nodes.at(-1)!), place(nodes[0]!))).y) * DEGREES,
    /** Bark of the other end above the ground, metres. */
    farEnd: (): number => place(nodes.at(-1)!).y - nodes.at(-1)!.r * size,
    otherEnd: (): Vec3 => place(nodes.at(-1)!),
    pointing: (): Vec3 => { const { x, z } = sub(place(nodes.at(-1)!), place(nodes[0]!)); return normalize(vec3(x, 0, z)) },
    walk: (seconds: number, to: Vec3, each: () => void = () => {}): void => {
      scene.go(seconds, () => {
        scene.player.feet = add(scene.player.feet, scale(to, WALKS * scene.hands.slowdown(to, WALKS) * STEP))
        each()
      })
    },
  }
}
const BACK = vec3(0, 0, 1)

describe('a log that is dragged by its end', () => {
  it.each([2, 3, 4, 5, 8])('log %i: this end comes up, the other one stays on the ground, also on the way', (variant) => {
    for (const way of ['away', 'across'] as const) {
      const log = byItsEnd({ variant, way })
      log.go(2.5)
      expect(log.tilt(), log.name).toBeGreaterThan(9)
      expect(log.farEnd(), log.name).toBeLessThan(0.05)
      const from = log.player.feet.z
      let [least, highest] = [Infinity, 0]
      log.walk(4, BACK, () => { least = Math.min(least, log.tilt()); highest = Math.max(highest, log.farEnd()) })
      expect(log.hands.state.mode, log.name).toBe('dragging')
      expect(log.player.feet.z - from, log.name).toBeGreaterThan(0.8)
      expect(least, log.name).toBeGreaterThan(5)
      expect(highest, log.name).toBeLessThan(0.12)
    }
  })

  it('short ones hang down to the ground, too, instead of floating level in front of the body', () => {
    for (const size of [0.9, 1, 1.12]) for (const way of ['away', 'across'] as const) {
      const log = byItsEnd({ variant: 1, size, way })
      log.go(2.5)
      log.walk(2, BACK)
      expect(log.tilt(), log.name).toBeGreaterThan(20)
      expect(log.tilt(), log.name).toBeLessThan(60)
      expect(log.farEnd(), log.name).toBeLessThan(0.1)
    }
  })

  it('the heavier it is, the less it comes up, and one of 250 kg stays where it is', () => {
    const [medium, heavy, heaviest] = [{ variant: 4 }, { variant: 5 }, { variant: 5, size: 1.2 }].map((taken) => {
      const log = byItsEnd(taken)
      log.go(3)
      return log
    })
    expect(medium!.tilt()).toBeGreaterThan(25)
    expect(heavy!.tilt()).toBeLessThan(medium!.tilt())
    expect(heaviest!.tilt()).toBeLessThan(heavy!.tilt() - 5)
    const from = heaviest!.item.body.worldCom().z
    heaviest!.walk(4, BACK)
    expect(heaviest!.item.body.worldCom().z - from).toBeLessThan(0.3)
  })

  it('the heaviest that lie around in the forest come along, at more than half of the usual pace', () => {
    for (const [variant, size] of [[4, 1], [5, 1], [5, 1.1]] as const) {
      const log = byItsEnd({ variant, size })
      log.go(3)
      const from = log.item.body.worldCom().z
      log.walk(4, BACK)
      expect(log.item.body.worldCom().z - from, log.name).toBeGreaterThan(4 * WALKS * 0.5)
    }
  })

  it('swings around behind whoever pulls it, because the ground holds its other end back', () => {
    for (const variant of [1, 2, 3, 4]) {
      const log = byItsEnd({ variant, way: 'across' })
      log.go(2.5)
      const before = dot(log.pointing(), BACK)
      expect(Math.abs(before), log.name).toBeLessThan(0.5)
      log.walk(6, BACK)
      // It points back to where they come from.
      expect(dot(log.pointing(), BACK), log.name).toBeLessThan(-0.7)
    }
  })

  it('comes along straight behind somebody who turns around and walks on, and its other end does not slip sideways', () => {
    for (const variant of [1, 2, 4, 5]) {
      const log = byItsEnd({ variant })
      const { player, hands, go } = log
      go(2.5)
      const onward = (seconds: number, turning: number, each: (way: Vec3) => void = () => {}): void => {
        go(seconds, () => {
          player.yaw += turning * STEP
          const way = rotate(quatFromYaw(player.yaw), vec3(0, 0, -1))
          player.feet = add(player.feet, scale(way, WALKS * hands.slowdown(way, WALKS) * STEP))
          each(way)
        })
      }
      onward(1.5, Math.PI / 1.5)
      onward(4, 0)
      let [askew, slipped, end] = [0, 0, log.otherEnd()]
      onward(2, 0, (way) => {
        const [pointing, now] = [log.pointing(), log.otherEnd()]
        askew = Math.max(askew, Math.acos(Math.min(1, -dot(pointing, way))) * DEGREES)
        slipped += Math.abs(dot(sub(now, end), vec3(pointing.z, 0, -pointing.x)))
        end = now
      })
      expect(hands.state.mode, log.name).toBe('dragging')
      expect(askew, log.name).toBeLessThan(9)
      expect(slipped, log.name).toBeLessThan(0.3)
    }
  })

  it('hands stay on it, and nothing trembles once it is up', () => {
    for (const variant of [1, 2, 4, 5]) {
      const log = byItsEnd({ variant })
      log.go(3)
      let fastest = 0
      log.go(1.5, ({ pose, handling }) => {
        fastest = Math.max(fastest, length(log.item.body.angvel()))
        for (const side of SIDES) expect(distance(pose.get(`${side}:hand`)!.position, handling.grips[side]!.position), `${log.name}, ${side}`).toBeLessThan(0.03)
      })
      expect(fastest, log.name).toBeLessThan(0.12)
    }
  })

  it('hands lie still on it once it is up, however hard it is to hold', () => {
    for (const [variant, beside] of [[1, -0.5], [2, 0.5], [4, 0.5]] as const) for (let yaw = 0; yaw < Math.PI * 2; yaw += 0.8) {
      const { item, hands, go } = handScene({ kind: 'log', size: 1, variant, at: vec3(0, 0.2, -0.9), turn: quatFromYaw(yaw) })
      hands.take(1, add(item.body.worldCom(), rotate(item.body.rotation(), vec3(beside, 0, 0))))
      let before = go(4).pose
      let shaken = 0
      go(1, ({ pose }) => {
        const turned = Math.max(...SIDES.map((side) => {
          const [a, b] = [before.get(`${side}:hand`)!.rotation, pose.get(`${side}:hand`)!.rotation]
          return 2 * Math.acos(Math.min(1, Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w))) * DEGREES
        }))
        if (turned > 1) shaken++
        before = pose
      })
      // Now and then a palm slides on to a better place, which takes a few steps.
      expect(shaken, `log ${variant}, turned ${yaw.toFixed(1)}: steps of 60 with a hand that jerks`).toBeLessThan(20)
    }
  })

  it('a trunk that is grabbed at its middle does not pull the player far to the side', () => {
    for (const variant of [4, 5]) {
      const { item, hands, go } = handScene({ kind: 'log', size: 1, variant, at: vec3(0, 0.25, -0.9) })
      hands.take(1, item.body.worldCom())
      let aside = 0
      go(3, () => { aside = Math.max(aside, Math.abs(hands.bendAt(1).x)) })
      expect(aside, `log ${variant}`).toBeLessThan(0.3)
    }
  })

  it('does not spin around itself while it is turned past the body', () => {
    for (const variant of [1, 3, 8]) {
      const log = byItsEnd({ variant, way: 'across' })
      log.go(2.5)
      let fastest = 0
      const watch = (): void => { fastest = Math.max(fastest, length(log.item.body.angvel())) }
      log.walk(3, BACK, watch)
      log.walk(3, vec3(0, 0, -1), watch)
      expect(fastest, log.name).toBeLessThan(6)
    }
  })

  it('a branch that is held close to its balance keeps both hands on top of it, where the player sees them', () => {
    // The branch and the way it lies are those of the browser test in e2e/body.spec.ts.
    const { item, hands, go } = handScene({ kind: 'branch', size: 0.8645, variant: 2, at: vec3(0, 0.6, -1.3), turn: quatFromYaw(4.048) })
    hands.take(1, item.body.translation())
    const { pose } = go(3)
    const middle = add(item.body.translation(), rotate(item.body.rotation(), hands.work.dragging!.pull.middle))
    for (const side of SIDES) expect(pose.get(`${side}:hand`)!.position.y - middle.y, side).toBeGreaterThan(-0.05)
  })

  it('falls flat when it is let go', () => {
    for (const variant of [2, 4]) {
      const log = byItsEnd({ variant })
      log.go(2.5)
      log.hands.drop(log.view())
      log.go(2)
      expect(Math.abs(log.tilt()), log.name).toBeLessThan(4)
    }
  })
})
