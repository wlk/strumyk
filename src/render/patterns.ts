import type { Vec3 } from '../core/math'
import { BODY, BONES, EYE, fingerBone, FINGERS, HAND, PHALANGES, signOf, SIDES, TOES, type Bone } from '../player/skeleton'
import { ARM_JOINTS, backpack, bothSides, legParts, type Joint, type Part, type Parts } from './bodyShape'
import { bareArm, bareHand, glove, hangingArm } from './handShape'
import { CAP, crudeHead, EYES, HAT, SCARF } from './head/headShape'
import { crudeHood, HOOD_DOWN, HOOD_UP, NAPE } from './head/hoodShape'
import { downParts, jacketParts, shirtCollar, shirtParts, shortSleeveShape, sleeveShape, standingCollar } from './topShape'

/**
 * How everything is made that walkers can wear, as numbers for the graphics card. Nothing in here knows three.js or the page:
 * it also runs in a worker.
 */
export const JOINTS: readonly Joint[] = [...BONES, 'hood', ...SIDES.flatMap((side) => ARM_JOINTS.map((joint): Joint => `${side}:${joint}`))]
/** Places of the joints of the upright person that the shape was made for. */
export const jointPlaces = (): ReadonlyMap<Joint, Vec3> => new Map<Joint, Vec3>([
  ['pelvis', { x: 0, y: BODY.hip.y, z: 0 }], ['chest', { x: 0, y: BODY.waist, z: 0 }], ['neck', { x: 0, y: BODY.throat, z: 0 }], ['head', { x: 0, y: BODY.head, z: 0 }], ['hood', { x: 0, ...NAPE }],
  ...SIDES.flatMap((side): (readonly [Joint, Vec3])[] => {
    const sign = signOf(side)
    const [arm, leg] = [sign * BODY.shoulder.x, sign * BODY.hip.x]
    const eye: Vec3 = { x: sign * EYE.x, y: EYE.y, z: -EYE.ahead }
    const elbow: Vec3 = { x: arm, y: BODY.elbow, z: 0 }
    const fingers = Array.from({ length: FINGERS * PHALANGES }, (_, i): readonly [Bone, Vec3] => {
      const [n, joint] = [Math.floor(i / PHALANGES), i % PHALANGES]
      const { base, direction, lengths } = HAND[n]!
      const along = lengths.slice(0, joint).reduce((sum, l) => sum + l, 0)
      return [fingerBone(side, n, joint), { x: arm + sign * (base.x + direction.x * along), y: BODY.wrist + base.y + direction.y * along, z: base.z + direction.z * along }]
    })
    return [
      [`${side}:eye`, eye], [`${side}:lid`, eye],
      [`${side}:upperArm`, { x: arm, y: BODY.shoulder.y, z: 0 }], [`${side}:foreArm`, elbow], [`${side}:hand`, { x: arm, y: BODY.wrist, z: 0 }],
      ...ARM_JOINTS.map((joint): readonly [Joint, Vec3] => [`${side}:${joint}`, elbow]),
      [`${side}:thigh`, { x: leg, y: BODY.hip.y, z: 0 }], [`${side}:shin`, { x: leg, y: BODY.knee, z: 0 }], [`${side}:foot`, { x: leg, y: BODY.ankle, z: 0 }],
      [`${side}:toes`, { x: leg, y: TOES.up, z: -TOES.ahead }],
      ...fingers,
    ]
  }),
])


const PATTERNS = {
  legs: [legParts], pack: [() => [backpack()]], eyes: [EYES],
  shirt: [() => shirtParts(hangingArm)], jacket: [jacketParts], down: [downParts],
  gloves: [() => bothSides([glove(sleeveShape)])], bareHands: [() => bothSides([bareHand(sleeveShape)])],
  bareArms: [() => bothSides([bareHand(shortSleeveShape), bareArm(shortSleeveShape)])],
  hat: [HAT], cap: [CAP], scarf: [SCARF], collar: [() => [standingCollar()]], shirtCollar: [() => [shirtCollar()]],
  hoodUp: HOOD_UP, hoodDown: HOOD_DOWN,
  /** Only their shadows are seen. A simple head throws nearly the same one as the real head, for a fraction of the triangles. */
  hatShadow: [() => [crudeHead('wool')]], capShadow: [() => [crudeHead('cap')]], hoodShadow: [() => [crudeHood()]],
} as const satisfies Readonly<Record<string, readonly Parts[]>>
export type Garment = keyof typeof PATTERNS
export const GARMENTS = Object.keys(PATTERNS) as readonly Garment[]

/** A net with everything that shaders want to know of each corner. */
export interface Numbers {
  readonly position: Float32Array; readonly normal: Float32Array; readonly cloth: Float32Array; readonly open: Float32Array
  /** Null if no part has any. */
  readonly detail: Float32Array | null
  readonly bones: Uint16Array; readonly shares: Float32Array
  readonly index: Uint32Array
}
const numbersOf = (parts: readonly Part[]): Numbers => {
  const count = parts.reduce((sum, { surface }) => sum + surface.position.length / 3, 0)
  const [position, normal, cloth] = [new Float32Array(count * 3), new Float32Array(count * 3), new Float32Array(count)]
  const [bones, shares] = [new Uint16Array(count * 4), new Float32Array(count * 4)]
  const [open, detail] = [new Float32Array(count), parts.some((part) => part.detail) ? new Float32Array(count * 4) : null]
  const index = new Uint32Array(parts.reduce((sum, { surface }) => sum + surface.index.length, 0))
  const numberOf = new Map(JOINTS.map((bone, i) => [bone, i]))
  let [corner, triangle] = [0, 0]
  for (const { surface, cloth: kind, follow, detail: detailAt, open: openAt } of parts) {
    const { position: p } = surface
    position.set(p, corner * 3)
    normal.set(surface.normal, corner * 3)
    open.set(openAt, corner)
    index.set(surface.index.map((i) => i + corner), triangle)
    for (let i = 0; i < p.length / 3; i++) {
      const [bone, next, share] = follow(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!)
      bones.set([numberOf.get(bone)!, numberOf.get(next)!], (corner + i) * 4)
      shares.set([1 - share, share], (corner + i) * 4)
      if (detailAt) detail?.set(detailAt(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!), (corner + i) * 4)
    }
    cloth.fill(kind, corner, corner + p.length / 3)
    corner += p.length / 3
    triangle += surface.index.length
  }
  return { position, normal, cloth, open, detail, bones, shares, index }
}
/** Takes up to a tenth of a second, and several times that on a phone. */
export const sew = (garment: Garment): Numbers => numbersOf(PATTERNS[garment].flatMap((parts: Parts) => parts()))
