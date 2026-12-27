import { describe, expect, it } from 'vitest'
import { add, length, quatFromAxis, quatFromYaw, quatMultiply, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../src/core/math'
import { STEP } from '../src/physics/physicsWorld'
import { HandMotion, type HandGoal } from '../src/player/handMotion'
import { HALF_CLOSED, type HandPose } from '../src/player/handPose'
import type { Thing } from '../src/player/reach'
import type { BonePose } from '../src/player/skeleton'

const UPRIGHT = quatFromYaw(0)
const handAt = (position: Vec3): HandPose => ({ position, rotation: UPRIGHT, fingers: HALF_CLOSED })
/** Seen from the eyes: hanging beside the hip, at the backpack, and on a stone in front of the feet. */
const [HANGING, AT_PACK, ON_STONE] = [handAt(vec3(-0.25, -0.8, 0)), handAt(vec3(-0.2, -0.5, 0.05)), handAt(vec3(-0.1, -0.7, -0.7))]
const somewhere: BonePose = { position: vec3(0, 0, 0), rotation: UPRIGHT }
const [PACK, STONE]: readonly Thing[] = [{ what: {}, at: somewhere, id: 1 }, { what: {}, at: somewhere, id: 2 }]

/** What the left hand has to do at a time. */
type Task = Pick<HandGoal, 'grip' | 'thing' | 'reach'>
const NOTHING: Task = { grip: null, thing: null, reach: 1 }
/** Metres per second in every step. */
const speedsOf = (seconds: number, taskAt: (time: number) => Task): readonly Vec3[] => {
  const motion = new HandMotion()
  const way = Array.from({ length: Math.round(seconds / STEP) }, (_, n) =>
    motion.update({ side: 'left', free: HANGING, alone: false, eyes: vec3(0, 0, 0), camera: UPRIGHT, ...taskAt(n * STEP) }, STEP).hand.position)
  return way.slice(1).map((now, n) => scale(sub(now, way[n]!), 1 / STEP))
}
const angleBetween = (a: Quat, b: Quat): number => 2 * Math.acos(Math.min(1, Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w)))
const suddenness = (speeds: readonly Vec3[]): number => Math.max(...speeds.slice(1).map((now, n) => length(sub(now, speeds[n]!))))

describe('a hand', () => {
  it('does not jump to a thing that the other hand has nearly reached, or holds already', () => {
    for (const reach of [0.1, 0.3, 0.5, 0.7, 0.9, 0.98, 1]) {
      const speeds = speedsOf(1.2, (time) => (time < 0.5 ? { grip: AT_PACK, thing: PACK, reach: 1 } : { grip: ON_STONE, thing: STONE, reach }))
      expect(suddenness(speeds), `joins at ${reach}`).toBeLessThan(3)
    }
  })

  it('takes longer to something far away, but not long to something that is right there', () => {
    const task = (grip: HandPose) => (time: number): Task => (time < 0.5 ? { grip: AT_PACK, thing: PACK, reach: 1 } : { grip, thing: STONE, reach: 1 })
    const [near, far] = [handAt(add(AT_PACK.position, vec3(0.1, 0.05, -0.1))), handAt(vec3(0.05, -0.25, -0.75))]
    const begins = Math.round(0.5 / STEP) - 2
    const secondsTo = (grip: HandPose): number => speedsOf(1.5, task(grip)).slice(begins).filter((speed) => length(speed) > 0.01).length * STEP
    expect(secondsTo(near)).toBeLessThan(0.3)
    // Nobody moves a hand faster than this just to help the other one.
    expect(Math.max(...speedsOf(1.5, task(far)).map(length))).toBeLessThan(4)
    expect(secondsTo(far)).toBeLessThan(0.6)
  })

  it('does not jump when it is called back, wherever it is on its way', () => {
    for (let until = 0.1; until < 0.7; until += 0.05) {
      const speeds = speedsOf(1.2, (time) => (time < until ? { grip: ON_STONE, thing: STONE, reach: Math.min(1, time / 0.5) } : NOTHING))
      expect(suddenness(speeds), `after ${until.toFixed(2)} s`).toBeLessThan(6)
    }
  })

  it('takes the same thing in another way without a jump', () => {
    const motion = new HandMotion()
    const other: HandPose = { ...ON_STONE, position: add(ON_STONE.position, vec3(0.1, -0.05, 0)), rotation: quatFromAxis(vec3(0, 0, 1), 2.5) }
    const at = (time: number): HandPose =>
      motion.update({ side: 'left', free: HANGING, alone: false, eyes: vec3(0, 0, 0), camera: UPRIGHT, thing: STONE!, reach: 1, grip: time < 0.5 ? ON_STONE : other }, STEP).hand
    const hands = Array.from({ length: Math.round(1 / STEP) }, (_, n) => at(n * STEP))
    // Half a turn in a fifth of a second is quick, but no jump.
    for (const [n, hand] of hands.slice(1).entries()) expect(angleBetween(hand.rotation, hands[n]!.rotation), `step ${n}`).toBeLessThan(0.5)
    expect(angleBetween(hands.at(-1)!.rotation, other.rotation)).toBeLessThan(1e-3)
    expect(length(sub(hands.at(-1)!.position, other.position))).toBeLessThan(1e-3)
  })

  it('goes along with a thing that it takes in another way', () => {
    const [motion, what] = [new HandMotion(), {}]
    const turned = quatFromAxis(vec3(0, 0, 1), 2.5)
    let before: { readonly hand: Vec3; readonly speed: Vec3 } | null = null
    for (let t = 0; t < 1; t += STEP) {
      const thing = vec3(-0.3 + 1.5 * t, -0.6, -0.9 + 1.5 * t)
      const grip: HandPose = t < 0.5 ? handAt(add(thing, vec3(0, 0.05, 0))) : { ...handAt(add(thing, vec3(0, -0.1, 0))), rotation: turned }
      const { hand } = motion.update({ side: 'left', free: HANGING, alone: true, eyes: vec3(0, 0, 0), camera: UPRIGHT, thing: { what, at: { position: thing, rotation: UPRIGHT }, id: 1 }, reach: 1, grip }, STEP)
      const speed: Vec3 = scale(sub(hand.position, before?.hand ?? hand.position), 1 / STEP)
      if (before && t > 0.45) {
        expect(length(sub(hand.position, thing)), `after ${t.toFixed(2)} s`).toBeLessThan(0.11)
        expect(length(sub(speed, before.speed)), `after ${t.toFixed(2)} s`).toBeLessThan(0.6)
      }
      before = { hand: hand.position, speed }
    }
  })

  it('goes on after a throw, but not when the body rises away from a trunk that stays where it is', () => {
    // Up with 2 m/s, seen from the eyes the hand goes down as fast. It holds a trunk, or throws something down.
    const lowest = (thingAt: (time: number) => Vec3, eyesAt: (time: number) => Vec3): number => {
      const [motion, what] = [new HandMotion(), {}]
      const heights = Array.from({ length: Math.round(1 / STEP) }, (_, n) => {
        const [time, eyes] = [n * STEP, eyesAt(n * STEP)]
        const at = thingAt(time)
        const holds = time < 0.4
        const { hand } = motion.update({
          side: 'left', alone: false, eyes, camera: UPRIGHT, reach: 1, free: { ...HANGING, position: add(eyes, vec3(-0.2, -0.3, -0.3)) },
          grip: holds ? handAt(at) : null, thing: holds ? { what, at: { position: at, rotation: UPRIGHT }, id: 1 } : null,
        }, STEP)
        return holds ? Infinity : hand.position.y - eyes.y
      })
      return Math.min(...heights)
    }
    const [low, down] = [-0.7, (time: number): Vec3 => vec3(-0.2, -0.7 - 2 * Math.min(0.4, time) + 0.8, -0.3)]
    const last = low - 2 * STEP
    expect(lowest(() => vec3(-0.2, 0, -0.3), (time) => vec3(0, 0.7 + 2 * Math.min(time, 0.4) - 0.8, 0))).toBeGreaterThan(last - 0.02)
    expect(lowest(down, () => vec3(0, 0, 0))).toBeLessThan(last - 0.05)
  })

  it('stays on a thing that is swung around, however fast', () => {
    const motion = new HandMotion()
    for (let t = 0; t < 1; t += STEP) {
      const turn = quatFromAxis(vec3(1, 0, 0), t < 0.6 ? 0 : (t - 0.6) * 45)
      const thing: Thing = { ...STONE!, at: { position: vec3(0, -0.3, -0.4), rotation: turn } }
      const grip = { ...ON_STONE, position: add(thing.at.position, rotate(turn, vec3(0.05, 0.1, 0.3))), rotation: quatMultiply(turn, ON_STONE.rotation) }
      const { hand } = motion.update({ side: 'right', free: HANGING, alone: true, eyes: vec3(0, 0, 0), camera: UPRIGHT, thing, reach: 1, grip }, STEP)
      if (t > 0.55) expect(length(sub(hand.position, grip.position)), t.toFixed(2)).toBeLessThan(1e-9)
    }
  })
})
