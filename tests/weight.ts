import { add, lerp3, rotate, scale, vec3, type Vec3 } from '../src/core/math'
import { SIDES, type Bone, type FigurePose } from '../src/player/skeleton'

/** A person of this weight is drawn, kilograms. */
const PERSON = 75
/** How far a boot goes behind the ankle and ahead of it, metres. */
const BOOT = { heel: 0.07, toes: 0.19 } as const

export const place = (pose: FigurePose, bone: Bone): Vec3 => pose.get(bone)!.position

/**
 * Centre of mass of the body: shares of its weight in trunk, head, thighs, lower legs and arms, each in the middle of its part.
 * Rounded from the usual tables of body segments.
 */
export const centreOf = (pose: FigurePose): Vec3 => {
  const between = (a: Bone, b: Bone): Vec3 => lerp3(place(pose, a), place(pose, b), 0.5)
  const up = rotate(pose.get('chest')!.rotation, vec3(0, 1, 0))
  const parts: readonly (readonly [share: number, at: Vec3])[] = [
    [0.5, add(place(pose, 'chest'), scale(up, 0.05))], [0.08, add(place(pose, 'chest'), scale(up, 0.45))],
    ...SIDES.flatMap((side) => [
      [0.1, between(`${side}:thigh`, `${side}:shin`)], [0.06, between(`${side}:shin`, `${side}:foot`)], [0.05, place(pose, `${side}:foreArm`)],
    ] as const),
  ]
  return parts.reduce((sum, [share, at]) => add(sum, scale(at, share)), vec3(0, 0, 0))
}

/** Something in the hands, with the part of its weight that the ground does not carry, kilograms. */
export interface Load { readonly mass: number; readonly at: Vec3 }

/**
 * Room between the weight of a player who looks along -z, with everything in their hands, and the ends of the feet, metres: from
 * the heels to the toes. Below 0 they fall over.
 */
export const balanceOf = (pose: FigurePose, load: Load = { mass: 0, at: vec3(0, 0, 0) }): number => {
  const z = (centreOf(pose).z * PERSON + load.at.z * load.mass) / (PERSON + load.mass)
  const ankles = SIDES.map((side) => place(pose, `${side}:foot`).z)
  const [heel, toes] = [Math.max(...ankles) + BOOT.heel, Math.min(...ankles) - BOOT.toes]
  return Math.min(heel - z, z - toes)
}
