import * as THREE from 'three'
import type { Point } from '../animals/shells'
import { ARM, LEG } from './frogBody'

/** How a frog holds itself. Directions are those of the body: +x ahead, +y up, +z to its right. The left side is the same mirrored. */
interface FrogPose {
  /** Height of the hips above the ground, or above the surface of the water, metres of a frog of usual size. */
  readonly lift: number
  /** Radians: how far the hips point up, and how far chest and head are bent up from there. */
  readonly hips: number
  readonly chest: number
  readonly head: number
  /** Where thigh, shank, tarsus and foot point, from the trunk outward. */
  readonly leg: readonly [Point, Point, Point, Point]
  /** The same for upper arm, forearm and hand. */
  readonly arm: readonly [Point, Point, Point]
}

const POSES = {
  /** Upright on straight arms, legs folded beside the body, with the hump in the back that all frogs have. */
  sit: {
    lift: 0.0137, hips: 0.84, chest: -0.38, head: -0.17,
    leg: [[0.7, 0.36, 0.62], [-0.846, -0.44, -0.298], [0.8, -0.03, 0.6], [0.8, -0.03, 0.6]], arm: [[-0.25, -0.66, 0.7], [0.5, -0.78, -0.37], [0.9, -0.06, -0.42]],
  },
  /** The same, pressed to the ground, as they bask. */
  crouch: {
    lift: 0.0118, hips: 0.6, chest: -0.33, head: -0.12,
    leg: [[0.66, 0.3, 0.69], [-0.84, -0.4, -0.36], [0.76, -0.03, 0.65], [0.76, -0.03, 0.65]], arm: [[-0.4, -0.4, 0.82], [0.62, -0.68, -0.39], [0.85, -0.06, -0.52]],
  },
  /** Stretched out in the air. */
  leap: {
    lift: 0.012, hips: 0.06, chest: -0.04, head: 0.02,
    leg: [[-0.96, -0.12, 0.25], [-0.98, -0.06, 0.12], [-0.97, 0.05, 0.16], [-0.96, 0.18, 0.16]], arm: [[-0.72, -0.5, 0.48], [-0.86, -0.42, 0.1], [-0.9, -0.3, 0.05]],
  },
  /** Just before it comes down on land: arms ahead, legs drawn in. */
  land: {
    lift: 0.013, hips: 0.25, chest: -0.1, head: 0.05,
    leg: [[0.3, 0.2, 0.93], [-0.86, -0.4, -0.3], [0.5, -0.35, 0.8], [0.35, -0.5, 0.8]], arm: [[0.4, -0.6, 0.68], [0.7, -0.7, -0.1], [0.85, -0.5, -0.1]],
  },
  /** The legs of a swimmer: drawn in, spread, and closed behind it. */
  drawn: {
    lift: -0.0062, hips: 0.12, chest: -0.05, head: -0.05,
    leg: [[0.3, -0.12, 0.95], [-0.6, -0.1, -0.79], [0.2, -0.12, 0.97], [-0.45, -0.12, 0.88]], arm: [[-0.3, -0.5, 0.8], [0.6, -0.55, 0.55], [0.6, -0.4, 0.68]],
  },
  spread: {
    lift: -0.0062, hips: 0.08, chest: -0.03, head: -0.04,
    leg: [[-0.5, -0.12, 0.86], [-0.76, -0.1, 0.64], [-0.4, -0.1, 0.9], [-0.7, -0.1, 0.7]], arm: [[-0.6, -0.45, 0.65], [-0.5, -0.5, 0.7], [-0.6, -0.4, 0.7]],
  },
  closed: {
    lift: -0.0062, hips: 0.04, chest: -0.02, head: -0.02,
    leg: [[-0.95, -0.14, 0.28], [-0.98, -0.1, 0.12], [-0.98, -0.05, 0.12], [-0.97, 0.05, 0.1]], arm: [[-0.8, -0.35, 0.45], [-0.93, -0.3, 0.1], [-0.95, -0.2, 0.05]],
  },
  /** Only eyes and nostrils are out of the water; the rest hangs below. */
  float: {
    lift: -0.0127, hips: 0.42, chest: -0.05, head: -0.25,
    leg: [[-0.1, -0.35, 0.93], [-0.72, -0.35, 0.6], [0, -0.55, 0.84], [-0.5, -0.5, 0.7]], arm: [[-0.1, -0.45, 0.89], [0.5, -0.7, 0.5], [0.5, -0.5, 0.7]],
  },
} as const satisfies Readonly<Record<string, FrogPose>>
export type PoseName = keyof typeof POSES

/** A pose as the figure takes it: how high and how bent the trunk is, and how every piece of arms and legs is turned from its place in the stretched body. */
export interface Stance { readonly trunk: readonly [lift: number, hips: number, chest: number, head: number]; readonly limbs: readonly THREE.Quaternion[] }
export const PIECES = (LEG.pieces.length + ARM.pieces.length) * 2

const UP = new THREE.Vector3(0, 1, 0)
/** From straight back into a direction, with the upper side still up. */
const turnTo = ([x, y, z = 0]: Point, s: number): THREE.Quaternion => {
  const back = new THREE.Vector3(-x, -y, -z * s).normalize()
  const up = UP.clone().addScaledVector(back, -back.y).normalize()
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(back, up, back.clone().cross(up)))
}
const stanceOf = ({ lift, hips, chest, head, leg, arm }: FrogPose): Stance => ({ trunk: [lift, hips, chest, head], limbs: [1, -1].flatMap((s) => [...leg, ...arm].map((way) => turnTo(way, s))) })

export const STANCES = Object.fromEntries(Object.entries(POSES).map(([name, pose]) => [name, stanceOf(pose)])) as Readonly<Record<PoseName, Stance>>
