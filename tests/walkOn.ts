import { dot, length, scale, sub, vec3, type Vec3 } from '../src/core/math'
import { STEP } from '../src/physics/physicsWorld'
import { aheadOf, rightOf } from '../src/player/head'
import { Steps } from '../src/player/steps'
import type { Stride } from '../src/player/sway'

const STILL = vec3(0, 0, 0)
/** Whoever is faster than this has jumped to another place, m/s. */
const JUMPED = 9

export interface Walk { readonly feet: Vec3; readonly motion: Vec3; readonly stride: Stride }

/** For players without physics: whoever moves their feet makes them walk, with steps like those in the game. To be called once for every step of the simulation. */
export const walkerFrom = (from: Vec3): ((feet: Vec3, yaw: number) => Walk) => {
  const steps = new Steps(1)
  let [distance, before] = [0, from]
  return (feet, yaw) => {
    const way = { ...sub(feet, before), y: 0 }
    const motion = length(way) > JUMPED * STEP ? STILL : scale(way, 1 / STEP)
    const speed = length(motion)
    before = feet
    distance += speed * STEP
    steps.update({ distance, speed, forward: speed > 0.01 ? dot(motion, aheadOf(yaw)) / speed : 1, aside: speed > 0.01 ? dot(motion, rightOf(yaw)) / speed : 0, grounded: true }, null, STEP)
    return { feet, motion, stride: steps.stride }
  }
}
