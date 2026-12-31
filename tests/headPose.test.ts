import { describe, expect, it } from 'vitest'
import { add, distance, dot, length, lerp3, quatFromAxis, quatFromYaw, quatInverse, quatMultiply, rotate, scale, sub, vec3, type Quat, type Vec3 } from '../src/core/math'
import { STEP } from '../src/physics/physicsWorld'
import { aheadOf, eyesAt, rightOf } from '../src/player/head'
import { HeadMotion, type Looking } from '../src/player/headPose'
import { BODY, EYE, SIDES, type Bone, type BonePose } from '../src/player/skeleton'

const STILL: Quat = { x: 0, y: 0, z: 0, w: 1 }
const level = vec3(4, 1.64, -2)
const looking: Looking = { level, yaw: 0, pitch: 0 }
const chest: BonePose = { position: vec3(4, BODY.waist, -1.96), rotation: STILL }
/** The chest of somebody who looks that way with the whole body. */
const chestOf = ({ yaw }: Looking): BonePose => ({ position: sub(vec3(4, BODY.waist, -2), scale(aheadOf(yaw), 0.04)), rotation: quatFromYaw(yaw) })

type HeadPose = ReadonlyMap<Bone, BonePose>
/** Poses of a head, one for each step, while it looks where `at` says. */
const film = (seconds: number, at: (time: number) => Looking, head = new HeadMotion(7)): readonly HeadPose[] =>
  Array.from({ length: Math.round(seconds / STEP) }, (_, n) => new Map(head.update(at(n * STEP), chestOf(at(n * STEP)), STEP)))
const resting = (posture: Looking, seconds = 1): HeadPose => film(seconds, () => posture).at(-1)!
/** Direction of the view of somebody, and of one eye. */
const viewOf = ({ yaw, pitch }: Looking): Vec3 => add(scale(aheadOf(yaw), Math.cos(pitch)), vec3(0, Math.sin(pitch), 0))
const gazeOf = (pose: HeadPose, side: (typeof SIDES)[number]): Vec3 => rotate(pose.get(`${side}:eye`)!.rotation, vec3(0, 0, -1))
const angleBetween = (a: Vec3, b: Vec3): number => Math.acos(Math.min(1, dot(a, b) / (length(a) * length(b))))
/** How far something is turned up around the axis through both eyes, seen from the head: radians. */
const upFrom = (pose: HeadPose, bone: Bone): number => {
  const { y, z } = rotate(quatMultiply(quatInverse(pose.get('head')!.rotation), pose.get(bone)!.rotation), vec3(0, 0, -1))
  return Math.atan2(y, -z)
}
/** By how much one bone is turned against another, or against itself a moment ago: radians. */
const turnBetweenBones = (from: Quat, to: Quat): number => {
  const { x, y, z, w } = quatMultiply(quatInverse(from), to)
  return 2 * Math.atan2(Math.hypot(x, y, z), Math.abs(w))
}
const nodOf = (pose: HeadPose): number => Math.asin(rotate(pose.get('head')!.rotation, vec3(0, 0, -1)).y)
/** 0 with open eyes, 1 with closed ones. */
const closedOf = (pose: HeadPose, side: (typeof SIDES)[number]): number => Math.max(0, upFrom(pose, `${side}:eye`) - upFrom(pose, `${side}:lid`)) / 0.6

describe('the head of a walker', () => {
  it('has its eyes where the player sees from, one on each side of the nose', () => {
    for (const yaw of [0, 2, -1.3]) {
      const pose = resting({ ...looking, yaw })
      const [left, right] = SIDES.map((side) => pose.get(`${side}:eye`)!.position) as [Vec3, Vec3]
      // An eye turns around its middle, and sees with its front.
      expect(distance(add(lerp3(left, right, 0.5), scale(aheadOf(yaw), 0.1 - EYE.ahead)), eyesAt(level, yaw, 0))).toBeLessThan(0.002)
      expect(dot(sub(right, left), rightOf(yaw))).toBeCloseTo(2 * EYE.x, 3)
    }
  })

  it('looks where the player looks, as far as a neck bends and eyes turn', () => {
    for (let pitch = -1.45; pitch <= 1.3; pitch += 0.11) for (const yaw of [0, 2.5]) {
      const posture = { ...looking, yaw, pitch }
      const pose = resting(posture)
      for (const side of SIDES) expect(angleBetween(gazeOf(pose, side), viewOf(posture)), `pitch ${pitch.toFixed(2)}`).toBeLessThan(0.2)
      expect(nodOf(pose), `pitch ${pitch.toFixed(2)}`).toBeGreaterThan(-1.05)
      expect(nodOf(pose), `pitch ${pitch.toFixed(2)}`).toBeLessThan(0.85)
      expect(Math.abs(upFrom(pose, 'left:eye'))).toBeLessThan(0.65)
    }
  })

  it('nods with neck and eyes: most of it with the neck', () => {
    const nod = nodOf(resting({ ...looking, pitch: -0.8 }))
    expect(nod).toBeLessThan(-0.45)
    expect(nod).toBeGreaterThan(-0.7)
  })

  it('turns the eyes first and the head a moment later', () => {
    const steps = film(0.5, (time) => ({ ...looking, pitch: time < 0.2 ? 0 : -0.7 }))
    const soon = steps[Math.round(0.26 / STEP)]!
    expect(angleBetween(gazeOf(soon, 'left'), viewOf({ ...looking, pitch: -0.7 }))).toBeLessThan(0.25)
    expect(nodOf(soon)).toBeGreaterThan(-0.35)
    expect(nodOf(steps.at(-1)!)).toBeLessThan(-0.42)
    // Whoever turns to the left looks there before the face does.
    const turning = film(1, (time) => ({ ...looking, yaw: time * 1.5 })).at(-1)!
    const side = dot(rotate(quatInverse(turning.get('head')!.rotation), gazeOf(turning, 'right')), vec3(-1, 0, 0))
    expect(side).toBeGreaterThan(0.04)
    expect(side).toBeLessThan(0.4)
  })

  it('has lids that go down with the eyes, and never up into the forehead', () => {
    const [up, ahead, down] = [0.9, 0, -1.2].map((pitch) => resting({ ...looking, pitch })) as [HeadPose, HeadPose, HeadPose]
    expect(upFrom(down, 'left:lid')).toBeLessThan(upFrom(ahead, 'left:lid') - 0.15)
    expect(upFrom(up, 'left:lid')).toBeGreaterThan(upFrom(ahead, 'left:lid') + 0.05)
    expect(upFrom(up, 'left:lid')).toBeLessThan(0.3)
  })

  it('blinks every few seconds with both eyes, and only for a moment', () => {
    const steps = film(120, () => looking)
    const closed = steps.map((pose) => closedOf(pose, 'left') > 0.9)
    const begins = closed.flatMap((now, n) => (now && !closed[n - 1] ? [n * STEP] : []))
    expect(begins.length).toBeGreaterThan(120 / 7)
    expect(begins.length).toBeLessThan(120 / 2)
    expect(closed.filter(Boolean).length * STEP / begins.length).toBeLessThan(0.15)
    begins.slice(1).forEach((begin, n) => expect(begin - begins[n]!).toBeGreaterThan(1))
    for (const pose of steps) expect(closedOf(pose, 'left')).toBeCloseTo(closedOf(pose, 'right'), 5)
  })

  it('has eyes that jump from place to place now and then, but not far', () => {
    const steps = film(20, () => looking)
    const off = steps.map((pose) => angleBetween(gazeOf(pose, 'left'), viewOf(looking)))
    expect(Math.max(...off)).toBeGreaterThan(0.03)
    expect(Math.max(...off)).toBeLessThan(0.2)
    const moved = steps.slice(1).map((pose, n) => angleBetween(gazeOf(pose, 'left'), gazeOf(steps[n]!, 'left')))
    // Still most of the time: they do not drift.
    expect(moved.filter((angle) => angle > 1e-3).length / moved.length).toBeLessThan(0.15)
    for (const pose of steps) expect(distance(gazeOf(pose, 'left'), gazeOf(pose, 'right'))).toBeLessThan(1e-6)
  })

  it('blinks and glances at other moments than somebody else', () => {
    const lids = (seed: number) => film(30, () => looking, new HeadMotion(seed)).map((pose) => closedOf(pose, 'left') > 0.5)
    const [a, b] = [lids(1), lids(2)]
    expect(a.some((closed, n) => closed && !b[n])).toBe(true)
    expect(lids(1)).toEqual(a)
  })

  it('turns no further than a neck can, and never flips from one shoulder to the other, wherever the chest looks', () => {
    for (const bent of [0, 0.7, 1.3]) for (const pitch of [0.5, 0, -0.9]) {
      // Somebody takes something, looks away from it, and the chest goes once all around below the view.
      const turned = (time: number): BonePose => ({ ...chest, rotation: quatMultiply(quatFromAxis(vec3(0, 1, 0), time * 2), quatFromAxis(vec3(1, 0, 0), -bent)) })
      const head = new HeadMotion(7)
      let last: HeadPose | null = null
      for (let time = 0; time < Math.PI; time += STEP) {
        const pose: HeadPose = new Map(head.update({ ...looking, pitch }, turned(time), STEP))
        const what = `bent ${bent}, pitch ${pitch}, turned ${(time * 2).toFixed(2)}`
        expect(turnBetweenBones(turned(time).rotation, pose.get('head')!.rotation), what).toBeLessThan(1.55)
        // The chest turns by 2 radians in a second.
        for (const bone of ['head', 'neck'] as const) if (last) expect(turnBetweenBones(last.get(bone)!.rotation, pose.get(bone)!.rotation) / STEP, `${bone}, ${what}`).toBeLessThan(8)
        last = pose
      }
    }
  })

  it('sits on a neck that ends between chest and head, however they are turned', () => {
    for (const [yaw, pitch, lean] of [[0, 0, 0], [0.5, -1.4, 0.4], [-0.6, 1.2, 1.2]] as const) {
      const bent: BonePose = { position: add(chest.position, vec3(0, -0.1, 0.3 * lean)), rotation: quatFromAxis(vec3(1, 0, 0), -lean) }
      const pose = new Map(new HeadMotion(1).update({ ...looking, yaw, pitch }, bent, STEP))
      const at = ({ position, rotation }: BonePose, rest: Vec3, place: Vec3): Vec3 => add(position, rotate(rotation, sub(place, rest)))
      const joint = vec3(0, BODY.throat, 0)
      const [below, above] = [at(bent, vec3(0, BODY.waist, 0), joint), at(pose.get('head')!, vec3(0, BODY.head, 0), joint)]
      const { position } = pose.get('neck')!
      expect(distance(position, below)).toBeCloseTo(distance(position, above), 5)
      expect(distance(position, below)).toBeLessThan(distance(above, below))
    }
  })
})
