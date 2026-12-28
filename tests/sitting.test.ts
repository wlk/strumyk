import { beforeAll, describe, expect, it } from 'vitest'
import { add, dot, length, lerp3, rotate, scale, sub, turnBetween, vec3, type Vec3 } from '../src/core/math'
import { loadRapier, STEP } from '../src/physics/physicsWorld'
import { aheadOf } from '../src/player/head'
import { IDLE } from '../src/player/player'
import { BODY, SIDES, type Bone, type FigurePose } from '../src/player/skeleton'
import { sitScene, START, type Log, type SitScene } from './sitScene'
import { solePoints, type Moment } from './walkScene'

beforeAll(loadRapier)

const LOGS: readonly (readonly [string, Log])[] = [
  ['a thin trunk', { top: 0.42, radius: 0.1 }], ['a trunk', { top: 0.48, radius: 0.2 }], ['a low log', { top: 0.28, radius: 0.14 }], ['a trunk at an angle', { top: 0.42, radius: 0.16, askew: 0.6 }],
  ['a trunk behind the back', { top: 0.45, radius: 0.18, away: -0.3 }],
]
const HIGH: readonly [string, Log] = ['a thick trunk', { top: 0.7, radius: 0.35 }]
const place = (pose: FigurePose, bone: Bone): Vec3 => pose.get(bone)!.position
/** Points of a leg from the middle of the thigh down to the ankle. */
const legOf = (pose: FigurePose, side: 'left' | 'right'): readonly Vec3[] => {
  const [hip, knee, ankle] = [place(pose, `${side}:thigh`), place(pose, `${side}:shin`), place(pose, `${side}:foot`)]
  return [lerp3(hip, knee, 0.6), knee, lerp3(knee, ankle, 0.35), lerp3(knee, ankle, 0.7), ankle]
}
/** What the upper body turns by, seen from above. */
const facing = (pose: FigurePose, bone: Bone): number => { const { x, z } = rotate(pose.get(bone)!.rotation, vec3(0, 0, -1)); return Math.atan2(-x, -z) }

describe.each([...LOGS, HIGH])('on %s', (_, log) => {
  const settled = (): { scene: SitScene; moment: Moment; ahead: Vec3; at: Vec3 } => {
    const scene = sitScene(log)
    const seat = scene.sit(3)
    return { scene, moment: scene.go(0.1), ahead: aheadOf(seat.yaw), at: seat.top }
  }

  it('the hips are on the wood and the eyes at the height of a sitter, above the hips', () => {
    const { scene, moment: { pose, eye }, at } = settled()
    const hips = place(pose, 'pelvis')
    expect(scene.toBark(hips)).toBeGreaterThan(0.08)
    expect(scene.toBark(hips)).toBeLessThan(0.14)
    expect(eye.y - at.y).toBeGreaterThan(0.76)
    expect(eye.y - at.y).toBeLessThan(0.88)
    expect(Math.hypot(eye.x - hips.x, eye.z - hips.z)).toBeLessThan(0.16)
  })

  it('the knees are bent ahead, and no leg is in the wood', () => {
    const { scene, moment: { pose }, ahead } = settled()
    const hips = place(pose, 'pelvis')
    for (const side of SIDES) {
      const [knee, ankle] = [place(pose, `${side}:shin`), place(pose, `${side}:foot`)]
      expect(dot(sub(knee, hips), ahead), side).toBeGreaterThan(0.3)
      // Shins stand, and thighs lie.
      expect(knee.y - ankle.y, side).toBeGreaterThan(0.33)
      expect(Math.abs(knee.y - hips.y), side).toBeLessThan(0.24)
      for (const point of legOf(pose, side)) expect(scene.toBark(point), side).toBeGreaterThan(0.05)
      // The front of a thigh looks up, also with the knee above the hip.
      expect(rotate(pose.get(`${side}:thigh`)!.rotation, vec3(0, 0, -1)).y, side).toBeGreaterThan(0.8)
      for (const point of solePoints({ pose }, side)) expect(scene.toBark(point), side).toBeGreaterThan(0)
    }
  })

  it('the hands rest on the thighs', () => {
    const { moment: { pose } } = settled()
    for (const side of SIDES) {
      const [hip, knee, wrist, middle] = [place(pose, `${side}:thigh`), place(pose, `${side}:shin`), place(pose, `${side}:hand`), place(pose, `${side}:finger20`)]
      const along = sub(knee, hip)
      const off = (point: Vec3): number => length(sub(point, add(hip, scale(along, dot(sub(point, hip), along) / dot(along, along)))))
      for (const [name, point] of [['wrist', wrist], ['fingers', middle]] as const) {
        expect(point.y, `${side} ${name}`).toBeGreaterThan(Math.min(hip.y, knee.y))
        expect(off(point), `${side} ${name}`).toBeGreaterThan(0.07)
        expect(off(point), `${side} ${name}`).toBeLessThan(0.16)
      }
    }
  })
})

describe('boots', () => {
  it.each(LOGS)('stand on the ground in front of %s', (_, log) => {
    const scene = sitScene(log)
    scene.sit(3)
    const { pose } = scene.go(0.1)
    for (const side of SIDES) for (const point of solePoints({ pose }, side)) {
      expect(scene.gapBelow(point), side).toBeLessThan(0.02)
      expect(scene.depthOf(point), side).toBeLessThan(0.02)
    }
  })
  it('hang from a high seat, above the ground', () => {
    const scene = sitScene(HIGH[1])
    scene.sit(3)
    const { pose } = scene.go(0.1)
    for (const side of SIDES) for (const point of solePoints({ pose }, side)) expect(point.y, side).toBeGreaterThan(0.08)
    // Nobody who hangs there leaves prints.
    expect(scene.player.isGrounded).toBe(true)
  })
})

describe('the way down and up again', () => {
  it('takes about a second each', () => {
    const { player, sit, go } = sitScene({ top: 0.45, away: -0.3 })
    sit(1)
    expect(player.seatAt()!.share).toBeGreaterThan(0.9)
    go(0.6)
    expect(player.seatAt()!.share).toBe(1)
    player.standUp()
    go(0.5)
    expect(player.isSitting).toBe(true)
    go(0.5)
    expect(player.isSitting).toBe(false)
  })

  it.each([...LOGS, HIGH])('leads back from %s to exactly where they stood', (_, log) => {
    const { player, sit, go } = sitScene(log)
    const before = player.feet
    sit(2)
    player.standUp()
    let last = go(STEP)
    go(1.5, {}, (moment) => { last = moment })
    expect(player.isSitting).toBe(false)
    expect(length(sub(player.feet, before))).toBeLessThan(0.002)
    expect(last.eye.y).toBeCloseTo(1.64, 1)
  })

  it.each([['a step', { forward: 1 }], ['a step back', { forward: -0.5 }], ['a jump', { jump: true }], ['crouching', { crouch: true }]] as const)('%s makes them stand up, and walk on from there', (_, intent) => {
    const { player, sit, go, look } = sitScene({ top: 0.45, away: -0.3 })
    sit(2)
    go(0.2, intent)
    go(0.9)
    expect(player.isSitting).toBe(false)
    go(0.8, { forward: 1, yaw: look.yaw })
    expect(player.feet.x).toBeGreaterThan(START.x + 0.8)
  })

  it('a stick that is not quite in the middle is no step', () => {
    const { player, sit, go } = sitScene({ top: 0.45 })
    sit(2)
    go(1, { forward: 0.08, right: 0.05 })
    expect(player.seatAt()!.share).toBe(1)
  })

  it.each([...LOGS, HIGH])('goes smoothly for %s, for the eyes as well as for the body', (_, log) => {
    const scene = sitScene(log)
    const smooth = (name: string) => {
      let [before, speed, last]: [Vec3 | null, Vec3 | null, FigurePose | null] = [null, null, null]
      return ({ eye, pose, time }: Moment): void => {
        if (before) {
          const now = scale(sub(eye, before), 1 / STEP)
          expect(length(now), `eyes ${name} at ${time.toFixed(2)}`).toBeLessThan(2)
          if (speed) expect(length(sub(now, speed)), `eyes ${name} at ${time.toFixed(2)}`).toBeLessThan(0.45)
          speed = now
        }
        for (const [bone, most] of [['pelvis', 2.2], ['chest', 2.2], ['left:shin', 5], ['right:shin', 5], ['left:foot', 5], ['right:foot', 5], ['left:hand', 6], ['right:hand', 6]] as const) {
          if (last) expect(length(sub(place(pose, bone), place(last, bone))) / STEP, `${bone} ${name} at ${time.toFixed(2)}`).toBeLessThan(most)
        }
        before = eye
        last = pose
      }
    }
    const down = smooth('down')
    scene.sit(2, down)
    scene.player.standUp()
    scene.go(1.6, {}, down)
  })

  it('may be broken off halfway, without a jerk', () => {
    for (const after of [0.1, 0.35, 0.6]) {
      const { player, sit, go } = sitScene({ top: 0.45, away: -0.3 })
      let [before, speed]: [Vec3 | null, number | null] = [null, null]
      const watch = ({ eye }: Moment): void => {
        const now = before ? (eye.y - before.y) / STEP : null
        if (now !== null && speed !== null) expect(Math.abs(now - speed), `after ${after} s`).toBeLessThan(0.3)
        before = eye
        speed = now
      }
      sit(after, watch)
      player.standUp()
      go(1.4, {}, watch)
      expect(player.isSitting).toBe(false)
    }
  })

  it.each([...LOGS, HIGH])('never leads through %s', (_, log) => {
    const scene = sitScene(log)
    const outside = ({ pose, eye, time }: Moment): void => {
      expect(scene.toBark(eye), `eyes at ${time.toFixed(2)}`).toBeGreaterThan(0.4)
      expect(scene.toBark(place(pose, 'pelvis')), `hips at ${time.toFixed(2)}`).toBeGreaterThan(0.07)
      for (const side of SIDES) for (const bone of ['shin', 'foot'] as const) expect(scene.toBark(place(pose, `${side}:${bone}`)), `${side} ${bone} at ${time.toFixed(2)}`).toBeGreaterThan(0)
    }
    scene.sit(2, outside)
    scene.player.standUp()
    scene.go(1.6, {}, outside)
  })

  it('is over at once for whoever is put somewhere else', () => {
    const { player, sit } = sitScene({ top: 0.45 })
    sit(2)
    player.teleport(START.x - 4, START.z)
    expect(player.isSitting).toBe(false)
    expect(player.eye().y).toBeGreaterThan(1.5)
    player.step(IDLE, STEP)
    expect(player.feet.y).toBeLessThan(0.1)
  })
})

describe('whoever sits', () => {
  it('may look all around: the hips stay, the chest follows part of the way', () => {
    const { player, sit, go, look } = sitScene({ top: 0.45 })
    const { yaw } = sit(2.5)
    const { eye, pose } = go(0.1)
    let most = 0
    let last = facing(pose, 'chest')
    go(6, {}, (moment) => {
      look.yaw += 2.5 * STEP
      const chest = facing(moment.pose, 'chest')
      most = Math.max(most, Math.abs(turnBetween(yaw, chest)))
      expect(Math.abs(turnBetween(last, chest))).toBeLessThan(0.2)
      last = chest
      expect(length(sub(moment.eye, eye))).toBeLessThan(0.01)
      expect(length(sub(place(moment.pose, 'pelvis'), place(pose, 'pelvis')))).toBeLessThan(0.02)
      expect(Math.abs(turnBetween(yaw, facing(moment.pose, 'head')))).toBeLessThan(2)
    })
    expect(most).toBeGreaterThan(0.5)
    expect(most).toBeLessThan(0.85)
    expect(player.seatAt()!.share).toBe(1)
  })

  it('cannot begin to sit in the air, on the way up a trunk, or while crouching', () => {
    const { player, seat, go } = sitScene({ top: 0.45 })
    const found = seat()
    go(0.05, { jump: true })
    go(0.1)
    expect(player.sitDown(found, 0)).toBe(false)
    go(1)
    go(0.5, { crouch: true })
    expect(player.sitDown(found, 0)).toBe(false)
    go(1)
    expect(player.sitDown(found, 0)).toBe(true)
    expect(player.sitDown(found, 0)).toBe(false)
  })

  it('stands on their feet again with the ankles where they belong', () => {
    const { player, sit, go } = sitScene({ top: 0.45, away: -0.3 })
    sit(2)
    player.standUp()
    const { pose } = go(2)
    for (const side of SIDES) {
      const ankle = place(pose, `${side}:foot`)
      expect(ankle.y).toBeCloseTo(BODY.ankle, 1)
      expect(Math.hypot(ankle.x - player.feet.x, ankle.z - player.feet.z)).toBeLessThan(0.25)
    }
  })
})
