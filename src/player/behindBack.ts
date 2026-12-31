import { lerp3, normalize, quatInverse, rotate, smoothstep, vec3, type Quat, type Vec3 } from '../core/math'
import { signOf, type Side } from './skeleton'

/**
 * A hand behind the back, as it packs something: below an elbow that hangs down the forearm would point backwards, which no shoulder can do. So the
 * elbow goes out and back as well. Hands at the height of the shoulder, or above it, are drawn back for a throw: there the elbow stays ahead of the hand.
 * `behind` and `below` the shoulder, metres: where that begins, and from where on it is done. `elbow`: seen from the chest.
 */
const BEHIND_BACK = { behind: { from: 0, to: 0.1 }, below: { from: 0.05, to: 0.15 }, elbow: vec3(0.8, 0.2, 0.4) } as const

/** Where the elbow of an arm points that would point to `pole` in front of the body. `way`: from the shoulder to the hand. */
export const elbowBehindBack = (side: Side, chest: Quat, way: Vec3, pole: Vec3): Vec3 => {
  const { behind, below, elbow } = BEHIND_BACK
  const seen = rotate(quatInverse(chest), way)
  const share = smoothstep(behind.from, behind.to, seen.z) * smoothstep(below.from, below.to, -seen.y)
  return share > 0 ? lerp3(normalize(pole), normalize(rotate(chest, vec3(elbow.x * signOf(side), elbow.y, elbow.z))), share) : pole
}
