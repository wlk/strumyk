import { clamp01, lerp, smoothstep } from '../../core/math'
import { EYE, shade } from './coat'
import { ball, mirrored, type Body, type Colour, type Joint, type Measure, type Paint, type Point, type Rib, type Sheet, type Tube } from './shells'

export type BirdSection = readonly [x: number, y: number, wide: number, high: number, low: number]
/** Colour of a feather: `out` from the shoulder to the tip, `back` from the front edge to the rear one, 0..1. */
export type Pattern = (out: number, back: number) => Colour
export type FoldedPattern = (along: number, height: number) => Colour

/** All lengths in metres. y = 0 is where the feet stand. */
export interface Bird {
  /** From the vent to the forehead. */
  readonly spine: readonly BirdSection[]
  readonly joints: Readonly<Record<'body' | 'neck' | 'head', Point>>
  readonly paint: Paint
  readonly beak: { readonly from: Point; readonly to: Point; /** Half height and half width at the root and at the tip. */ readonly root: readonly [number, number]; readonly tip: readonly [number, number]; readonly hook?: number; readonly paint: Paint }
  readonly eye: { readonly at: Point; readonly radius: number }
  readonly wing: {
    readonly root: Point
    /** Length of one wing, its width, and how far the wrist lies in front of the shoulder. */
    readonly length: number
    readonly chord: number
    readonly wrist: number
    /** Separate feathers at the tip, for those that soar. */
    readonly fingers: number
    readonly pattern: Pattern
  }
  /** The folded wing: from the shoulder to its tip, and half of its height. `pattern` gets the way along it, 0..1, and the height on it, -1..1. */
  readonly folded: { readonly from: Point; readonly to: Point; readonly high: number; readonly pattern?: FoldedPattern }
  readonly tail: { readonly from: Point; readonly length: number; readonly narrow: number; readonly wide: number; readonly pattern: Pattern; /** Middle feathers shorter, 0..1. */ readonly fork?: number; /** How far its end rises. */ readonly up?: number }
  readonly legs: { readonly at: Point; readonly radius: number; readonly colour: Colour; readonly webbed?: boolean }
  readonly extra?: readonly Tube[]
}

export const WINGS = ['Right', 'Left'] as const
/** Tells the shader what covers a surface: below 0 there is no down. Under -1 the rest counts flight feathers. */
const COVERTS = -0.5
const coverts: Measure = () => COVERTS
/** Length of the soft feathers on the body, in parts of its half width. */
const DOWN = 0.11
/** Strands of them side by side on the half width of the body. */
const STRANDS = 34

/** The wrist is this far out. */
const WRIST = 0.42
const FLIGHT_FEATHERS = 18
const RIBS_PER_FEATHER = 4
const TAIL_FEATHERS = 12
/** Feathers end round: that much is missing between two of them, in parts of their length. */
const NOTCH = 0.055

const onSide = (point: Point, isLeft: boolean): Point => (isLeft ? mirrored(point) : point)
const roundTip = (feather: number): number => 1 - NOTCH * (1 - Math.sin(Math.PI * (feather - Math.floor(feather))))

const wingSheets = ({ root, length, chord, wrist, fingers, pattern }: Bird['wing'], isLeft: boolean): readonly Sheet[] => {
  const [first, second] = isLeft ? ['wingLeft1', 'wingLeft2'] : ['wingRight1', 'wingRight2']
  const reach = fingers > 0 ? 0.76 : 1
  const z = root[2] ?? 0
  const front = (t: number): number => root[0] + wrist * Math.sin(Math.min(1, t / WRIST) * Math.PI * 0.5) - Math.max(0, t - WRIST) ** 2 * chord * (fingers > 0 ? 0.5 : 2.2)
  const width = (t: number): number => chord * (fingers > 0 ? 1 - 0.16 * t : 1 - 0.9 * Math.max(0, t - 0.3) ** 2 * 1.85) * (fingers > 0 ? 1 : 1 - 0.7 * smoothstep(0.96, 1, t))
  const outOf = (at: { readonly z: number }): number => clamp01((Math.abs(at.z) - z) / length)
  const skin = [{ joint: first, at: onSide(root, isLeft) }, { joint: second, at: onSide([root[0], root[1], z + length * WRIST], isLeft) }]
  const count = Math.round(FLIGHT_FEATHERS * reach)
  const vane: Sheet = {
    columns: 8, skin, soft: 0.25,
    paint: (at) => { const t = outOf(at); return pattern(t, clamp01((front(t) - at.x) / Math.max(1e-4, width(t)))) },
    // Coverts hide the roots of the flight feathers.
    feathers: (at) => (outOf(at) / reach) * count,
    ribs: Array.from({ length: count * RIBS_PER_FEATHER + 1 }, (_, n): Rib => {
      const feather = n / RIBS_PER_FEATHER
      const t = (feather / count) * reach
      const at = z + t * length
      return { front: onSide([front(t), root[1], at], isLeft), back: onSide([front(t) - width(t) * roundTip(feather), root[1], at], isLeft), rise: chord * 0.09 * (1 - t) }
    }),
  }
  const separate = Array.from({ length: fingers }, (_, n): Sheet => {
    const k = fingers === 1 ? 0 : n / (fingers - 1)
    const base = front(reach) - width(reach) * (k * 0.82 + 0.06)
    const thick = (width(reach) / fingers) * 0.62
    // Spread like a hand: the first one points out and a little ahead, the last one half back.
    const [ahead, out] = [chord * (0.24 - k * 0.52), length * (1 - reach + 0.04 - 0.02 * (1 - k) - 0.13 * k * k)]
    const long = Math.hypot(ahead, out)
    return {
      columns: 2, skin: second, paint: () => shade(pattern(0.97, 0.3 + k * 0.4), 1 - n * 0.02), feathers: () => 0.5,
      ribs: [0, 0.2, 0.4, 0.6, 0.78, 0.9, 0.97, 1].map((t): Rib => {
        const [x, side] = [base + ahead * t + chord * 0.04 * Math.sin(Math.PI * t), z + length * (reach - 0.04) + out * t]
        const half = thick * (1 - 0.28 * smoothstep(0.25, 0.5, t)) * Math.sqrt(Math.max(0.01, 1 - t ** 6))
        const y = root[1] + 0.02 * length * t * t
        const across = (by: number): Point => onSide([x + (out / long) * by, y, side - (ahead / long) * by], isLeft)
        return { front: across(half * 0.6), back: across(-half) }
      }),
    }
  })
  return [vane, ...separate]
}

/** Bones and muscles along the front edge give the wing a body. */
const wingArm = ({ root, length, chord, wrist, pattern }: Bird['wing'], isLeft: boolean, melt: number): Tube => {
  const z = root[2] ?? 0
  const place = (t: number): Point => onSide([root[0] + wrist * Math.sin(Math.min(1, t / WRIST) * Math.PI * 0.5) - chord * 0.12, root[1], z + t * length], isLeft)
  const [first, second] = isLeft ? ['wingLeft1', 'wingLeft2'] : ['wingRight1', 'wingRight2']
  return {
    sides: 8, across: [1, 0, 0], melt, hair: coverts, paint: () => pattern(0.1, 0.1), soft: 0.25,
    rings: ([[0, 0.17], [0.12, 0.15], [0.28, 0.12], [WRIST, 0.095], [0.55, 0.04]] as const).map(([t, r]) => ({ at: place(t), wide: chord * r, high: chord * r * 0.42 })),
    skin: [{ joint: first, at: place(0) }, { joint: second, at: place(WRIST) }],
  }
}

const foldedWing = ({ from, to, high, pattern: own }: Bird['folded'], pattern: Pattern, isLeft: boolean): Tube => {
  const length = from[0] - to[0]
  const place = (t: number): Point => onSide([lerp(from[0], to[0], t), lerp(from[1], to[1], t), lerp(from[2]!, to[2]!, t) + high * 0.1 * Math.sin(Math.PI * Math.min(1, t * 1.4))], isLeft)
  const heightOf = (x: number, y: number): readonly [t: number, v: number] => { const t = clamp01((from[0] - x) / length); return [t, (y - lerp(from[1], to[1], t)) / high] }
  return {
    sides: 20, skin: isLeft ? 'foldLeft' : 'foldRight', fine: 4,
    paint: ({ x, y }) => {
      const [t, v] = heightOf(x, y)
      if (own) return own(t, v)
      // The front edge and the flight feathers lie below, their tips reach furthest back.
      return pattern(clamp01(0.1 + 0.85 * t * clamp01(0.62 - v * 0.5 + t * 0.4)), clamp01(0.2 + v * 0.62 + t * 0.12))
    },
    // Stacked feathers: their edges run along the wing, over them lie the small ones of the shoulder.
    hair: ({ x, y }) => { const [t, v] = heightOf(x, y); return t < 0.3 ? COVERTS : -1 - Math.max(0, (v + 1.2 + t * 0.5) * 4) },
    rings: ([[0, 0.3], [0.08, 0.66], [0.22, 0.95], [0.4, 1], [0.58, 0.82], [0.75, 0.55], [0.9, 0.3], [1, 0.07]] as const).map(([t, h]) => ({ at: place(t), wide: high * (0.1 + 0.14 * h), high: high * h })),
  }
}

const tailSheet = ({ from: [x, y], length, narrow, wide, pattern, fork = 0, up = 0 }: Bird['tail']): Sheet => {
  const columns = TAIL_FEATHERS * RIBS_PER_FEATHER
  const halfAt = (t: number): number => lerp(narrow, wide, t)
  // Rows run across: from the outermost feather on one side to that on the other.
  return {
    columns: 8, skin: 'tail', paint: (at) => { const t = clamp01((x - at.x) / length); return pattern(t, clamp01(Math.abs(at.z) / halfAt(t))) },
    feathers: (at) => (0.5 + at.z / halfAt(clamp01((x - at.x) / length)) / 2) * TAIL_FEATHERS,
    ribs: Array.from({ length: columns + 1 }, (_, n): Rib => {
      const k = (n / columns) * 2 - 1
      const reach = length * roundTip(n / RIBS_PER_FEATHER) * (1 - fork * (1 - Math.abs(k)) * 0.35 - (1 - fork) * 0.12 * k * k)
      const roof = narrow * 0.35 * (1 - k * k)
      return { front: [x, y + roof, narrow * k], back: [x - reach, y + roof * 0.6 + up, wide * k * 0.97] }
    }),
  }
}

const legTubes = ({ legs: { at: [x, , z = 0], radius: r, colour, webbed = false }, joints: { body } }: Bird, melt: number, paint: Paint, hair: Measure, isLeft: boolean): readonly Tube[] => {
  const skin = isLeft ? 'legLeft' : 'legRight'
  const [top, toe] = [body[1], Math.max(r * 9, body[1] * 0.17)]
  // Scales catch the light in rings.
  const scales: Paint = ({ x: along, y }) => shade(colour, 0.85 + 0.25 * Math.abs(Math.sin((y + along) * (2.4 / r))))
  const tube = (points: readonly Point[], radii: readonly number[], flat = 1): Tube => ({ sides: 7, paint: scales, skin, rings: points.map((p, n) => ({ at: onSide(p, isLeft), wide: radii[n]! * flat, high: radii[n]! })) })
  const toes = [[1, -0.42], [1.12, 0.06], [0.95, 0.52], [-0.72, -0.05]].map(([ahead, out]) =>
    tube([[x, r * 1.1, z], [x + toe * 0.55 * ahead!, r * 1.15, z + toe * 0.55 * out!], [x + toe * ahead!, r * 0.5, z + toe * out!]], [r * 0.95, r * 0.8, r * 0.3], webbed ? 2.2 : 1))
  const thigh: Tube = {
    sides: 10, paint, hair, skin, melt,
    rings: ([[0.92, 4.4], [0.72, 4], [0.52, 2.4], [0.42, 1.25]] as const).map(([h, k]) => ({ at: onSide([x - toe * 0.12, top * h, z], isLeft), wide: r * k, high: r * k * 1.15 })),
  }
  return [thigh, tube([[x - toe * 0.12, top * 0.55, z], [x - toe * 0.2, top * 0.36, z], [x, r, z]], [r * 1.15, r * 1.25, r]), ...toes]
}

const beakTubes = ({ from, to, root, tip, hook = 0, paint }: Bird['beak']): readonly Tube[] => {
  // Two halves with a dark line between them.
  const half = (sign: 1 | -1): Tube => ({
    sides: 10, paint, skin: 'head', across: [0, 0, 1],
    rings: [0, 0.3, 0.6, 0.85, 1].map((t) => {
      const [high, wide] = [lerp(root[0], tip[0], t ** 1.3), lerp(root[1], tip[1], t ** 1.2)]
      const drop = sign === 1 ? hook * t ** 4 : 0
      const long = sign === 1 ? t : t * 0.95
      return { at: [lerp(from[0], to[0], long), lerp(from[1], to[1], long) + sign * high * 0.46 - drop] as const, wide, high: high * (sign === 1 ? 0.62 : 0.4), low: high * (sign === 1 ? 0.4 : 0.55) }
    }),
  })
  return [half(1), half(-1)]
}

const jointsOf = ({ joints, tail, wing, folded, legs }: Bird): readonly Joint[] => [
  { name: 'root', parent: null, at: joints.body }, { name: 'body', parent: 'root', at: joints.body }, { name: 'neck', parent: 'body', at: joints.neck }, { name: 'head', parent: 'neck', at: joints.head },
  { name: 'tail', parent: 'body', at: tail.from },
  ...WINGS.flatMap((side): readonly Joint[] => {
    const place = (p: Point): Point => onSide(p, side === 'Left')
    return [
      { name: `wing${side}1`, parent: 'body', at: place(wing.root) }, { name: `wing${side}2`, parent: `wing${side}1`, at: place([wing.root[0], wing.root[1], (wing.root[2] ?? 0) + wing.length * WRIST]) },
      { name: `fold${side}`, parent: 'body', at: place(folded.from) }, { name: `leg${side}`, parent: 'root', at: place([legs.at[0], joints.body[1], legs.at[2] ?? 0]) },
    ]
  }),
]

export const bird = (spec: Bird): Body => {
  const { spine, joints, paint, beak, eye, wing, folded, tail, extra = [] } = spec
  const width = Math.max(...spine.map(([, , wide]) => wide))
  const melt = width * 0.3
  const down: Measure = (at) => {
    const away = Math.hypot(at.x - eye.at[0], at.y - eye.at[1], Math.abs(at.z) - (eye.at[2] ?? 0))
    return width * DOWN * smoothstep(eye.radius, eye.radius * 4, away) * smoothstep(beak.from[0] + beak.root[0], beak.from[0] - beak.root[0] * 3, at.x)
  }
  const trunk: Tube = {
    sides: 28, fine: 4, paint, melt, hair: down, soft: 0.4,
    rings: spine.map(([x, y, wide, high, low]) => ({ at: [x, y], wide, high, low })), skin: (['body', 'neck', 'head'] as const).map((joint) => ({ joint, at: joints[joint] })),
  }
  return {
    grain: STRANDS / width, joints: jointsOf(spec),
    tubes: [
      trunk, ...[false, true].flatMap((isLeft) => [wingArm(wing, isLeft, melt * 0.6), foldedWing(folded, wing.pattern, isLeft), ...legTubes(spec, melt * 0.7, paint, down, isLeft)]),
      ...beakTubes(beak), ...[eye.at, mirrored(eye.at)].map((at) => ball(at, eye.radius, 'head', () => EYE, { sides: 8 })), ...extra,
    ],
    sheets: [tailSheet(tail), ...wingSheets(wing, false), ...wingSheets(wing, true)],
  }
}
