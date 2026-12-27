import { cross, lerp, normalize, smoothstep, sub, vec3 } from '../../core/math'
import { EYE } from './coat'
import { ball, mirrored, type Body, type Joint, type Measure, type Paint, type Point, type Rib, type Sheet, type Tube } from './shells'

/** [x, y, half width, half height above, half height below, narrower at the top 0..1] */
export type Section = readonly [x: number, y: number, wide: number, high: number, low: number, ridge?: number]
/** [x, y, half length from front to back, half width, distance from the middle of the body] */
export type LegRing = readonly [x: number, y: number, fore: number, wide: number, out: number]
type LegSpec = { readonly rings: readonly LegRing[]; /** Shoulder or hip, elbow or knee, wrist or heel, fetlock or toes. */ readonly joints: readonly [Point, Point, Point, Point] }
interface Lump { readonly at: Point; readonly radius: number; readonly stretch?: readonly [number, number, number]; readonly joint: string }

export interface Quadruped {
  /** From the rump to the nose. */
  readonly spine: readonly Section[]
  readonly joints: Readonly<Record<'rump' | 'chest' | 'neck' | 'throat' | 'head', Point>>
  readonly front: LegSpec
  readonly hind: LegSpec
  readonly paint: Paint
  readonly legPaint: Paint
  readonly hair: Measure
  readonly legHair?: Measure
  /** Hairs side by side on a metre. */
  readonly grain: number
  /** Middle of the right eye and its radius. */
  readonly eye: { readonly at: Point; readonly radius: number }
  /** `open` is where the hollow of the right ear looks. */
  readonly ear: { readonly root: Point; readonly tip: Point; readonly wide: number; readonly hollow: number; readonly open: Point; readonly back: Paint; readonly inside: Paint; readonly pointed?: number }
  readonly tail: { readonly points: readonly Point[]; readonly radii: readonly number[]; readonly paint: Paint; readonly hair: Measure; readonly flat?: number }
  /** Cheeks, brows and other swellings, on both sides if they are not in the middle. */
  readonly lumps?: readonly Lump[]
  readonly extra?: readonly Tube[]
  /** Where antlers grow; tubes on the joint `crown` have their own size. */
  readonly crown?: Point
  readonly sides?: number
  /** Width of the seam between legs and trunk. */
  readonly melt: number
}

export const LEGS = ['frontRight', 'frontLeft', 'hindRight', 'hindLeft'] as const
export type LegName = (typeof LEGS)[number]
/** Joints of a leg from top to bottom. */
export const legJoints = (leg: LegName): readonly [string, string, string, string] => [`${leg}1`, `${leg}2`, `${leg}3`, `${leg}4`]
export const TAIL = ['tail1', 'tail2', 'tail3'] as const
const SPINE = ['rump', 'chest', 'neck', 'throat', 'head'] as const
const SIDES = ['Right', 'Left'] as const

const onSide = (point: Point, isLeft: boolean): Point => (isLeft ? mirrored(point) : point)
const isLeftLeg = (leg: LegName): boolean => leg.endsWith('Left')

const jointsOf = ({ joints, front, hind, tail, ear, crown }: Quadruped): readonly Joint[] => [
  { name: 'root', parent: null, at: joints.rump },
  ...SPINE.map((name, n) => ({ name, parent: n === 0 ? 'root' : SPINE[n - 1]!, at: joints[name] })),
  ...LEGS.flatMap((leg) => {
    const isFront = leg.startsWith('front')
    return legJoints(leg).map((name, n, all) => ({ name, parent: n === 0 ? (isFront ? 'chest' : 'rump') : all[n - 1]!, at: onSide((isFront ? front : hind).joints[n]!, isLeftLeg(leg)) }))
  }),
  ...TAIL.map((name, n) => ({ name, parent: n === 0 ? 'rump' : TAIL[n - 1]!, at: tailPoint(tail.points, n) })),
  ...SIDES.map((side) => ({ name: `ear${side}`, parent: 'head', at: onSide(ear.root, side === 'Left') })),
  ...(crown ? [{ name: 'crown', parent: 'head', at: crown }] : []),
]

const tailPoint = (points: readonly Point[], n: number): Point => points[Math.floor((n * (points.length - 1)) / 3)]!

const legTube = ({ front, hind, legPaint, legHair, melt }: Quadruped, leg: LegName): Tube => {
  const { rings, joints } = leg.startsWith('front') ? front : hind
  return {
    sides: 12, paint: legPaint, melt, part: 'legs', soft: 0.24, across: [0, 0, 1], ...(legHair && { hair: legHair }),
    rings: rings.map(([x, y, fore, wide, out]) => ({ at: onSide([x, y, out], isLeftLeg(leg)), wide, high: fore })),
    skin: legJoints(leg).map((joint, n) => ({ joint, at: onSide(joints[n]!, isLeftLeg(leg)) })),
  }
}

/** Two leaves, one inside the other: the hollow has another colour than the back. */
const earSheets = ({ root, tip, wide, hollow, open, back, inside, pointed = 1 }: Quadruped['ear'], isLeft: boolean): readonly Sheet[] => {
  const vec = (p: Point) => vec3(p[0], p[1], p[2] ?? 0)
  const up = normalize(sub(vec(tip), vec(root)))
  const side = normalize(cross(up, normalize(vec(open))))
  const facing = cross(side, up)
  const rows = Array.from({ length: 11 }, (_, n) => n / 10)
  const leaf = (paint: Paint, lift: number, size: number): Sheet => ({
    columns: 6, paint, skin: isLeft ? 'earLeft' : 'earRight', bulge: onSide([-facing.x, -facing.y, -facing.z], isLeft),
    ribs: rows.map((t): Rib => {
      const half = wide * size * (0.42 + 0.58 * smoothstep(0, 0.35, t)) * (1 - smoothstep(0.4, 1.02, t) ** pointed)
      const base = [lerp(root[0], tip[0], t) + facing.x * lift, lerp(root[1], tip[1], t) + facing.y * lift, lerp(root[2] ?? 0, tip[2] ?? 0, t) + facing.z * lift] as const
      const edge = (k: number): Point => onSide([base[0] + side.x * half * k, base[1] + side.y * half * k, base[2] + side.z * half * k], isLeft)
      return { front: edge(1), back: edge(-1), rise: half * hollow }
    }),
  })
  return [leaf(back, 0, 1), leaf(inside, wide * 0.06, 0.93)]
}

const tailTube = ({ points, radii, paint, hair, flat = 1 }: Quadruped['tail'], melt: number): Tube => ({
  sides: 12, paint, hair, melt: melt * 0.5, soft: 0.45,
  rings: points.map((at, n) => ({ at, wide: radii[n]! * flat, high: radii[n]! })),
  skin: TAIL.map((joint, n) => ({ joint, at: tailPoint(points, n) })),
})

const lumpTubes = ({ lumps = [], paint, hair, melt }: Quadruped): readonly Tube[] => lumps.flatMap(({ at, radius, stretch, joint }) =>
  ((at[2] ?? 0) === 0 ? [at] : [at, mirrored(at)]).map((place) => ball(place, radius, joint, paint, { melt: Math.min(melt, radius * 0.9), hair, ...(stretch && { stretch }) })))

const eyeTubes = ({ at, radius }: Quadruped['eye']): readonly Tube[] => [at, mirrored(at)].map((place) => ball(place, radius, 'head', () => EYE))

export const quadruped = (spec: Quadruped): Body => {
  const { spine, joints, paint, grain, eye, ear, tail, extra = [], sides = 28, melt } = spec
  // Around the eyes the hair is short, or they would disappear in it.
  const hair: Measure = (at, out) => {
    const away = Math.hypot(at.x - eye.at[0], at.y - eye.at[1], Math.abs(at.z) - (eye.at[2] ?? 0))
    return spec.hair(at, out) * smoothstep(eye.radius * 1.4, eye.radius * 4, away)
  }
  const trunk: Tube = {
    sides, paint, hair, melt, soft: 0.42,
    rings: spine.map(([x, y, wide, high, low, ridge = 0]) => ({ at: [x, y], wide, high, low, ridge })),
    skin: SPINE.map((joint) => ({ joint, at: joints[joint] })),
  }
  return {
    grain, joints: jointsOf(spec),
    tubes: [trunk, ...LEGS.map((leg) => legTube(spec, leg)), tailTube(tail, melt), ...lumpTubes({ ...spec, hair }), ...eyeTubes(eye), ...extra],
    sheets: [...earSheets(ear, false), ...earSheets(ear, true)],
  }
}

/** A tube through some points that gets thinner: antlers, tusks, tufts. */
export const horn = (points: readonly Point[], radii: readonly number[], joint: string, paint: Paint, more: Partial<Tube> = {}): Tube =>
  ({ sides: 8, paint, skin: joint, rings: points.map((at, n) => ({ at, wide: radii[n]!, high: radii[n]! })), ...more })
