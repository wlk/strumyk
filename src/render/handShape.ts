import { cross, lerp, smoothstep, vec3, type Vec3 } from '../core/math'
import { noise2 } from '../core/noise'
import { BODY, fingerBone, HAND, PHALANGES, square } from '../player/skeleton'
import { CLOTH, make, moved, type Joint, type Part } from './bodyShape'
import { cut, egg, limb, union } from './shapes'
import type { Box, Shape } from './surfaceNets'

/** Hands, in gloves and without, and bare arms. All of them are the right one, and seen from its wrist. */
const ARM = BODY.shoulder.x
/** Sizes of the cells: hands are close to the eyes. Metres. */
const CELL = { hand: 0.0034, arm: 0.006 } as const

/** Distance along a finger and beside it. */
const besideFinger = ({ base, direction }: { readonly base: Vec3; readonly direction: Vec3 }, x: number, y: number, z: number): readonly [number, number] => {
  const [px, py, pz] = [x - base.x, y - base.y, z - base.z]
  const along = px * direction.x + py * direction.y + pz * direction.z
  return [along, Math.hypot(px - direction.x * along, py - direction.y * along, pz - direction.z * along)]
}
const total = (lengths: readonly number[]): number => lengths.reduce((sum, l) => sum + l, 0)

/**
 * What fingers are like. `base` and `tip`: how wide, as shares of the radius of the finger; `square`: 2 is round. The rest is what
 * covers a joint, metres. On the back it is tight over the bone, inside it is pressed into a fold with a cushion on each side:
 * `knuckle`, `fold` and `cushion` are how far it goes out or in, `wide`, `sharp` and `apart` how far along the finger.
 */
interface Fingers {
  readonly base: number; readonly tip: number; readonly square: number
  readonly knuckle: number; readonly wide: number; readonly fold: number; readonly sharp: number; readonly cushion: number; readonly apart: number
}
/** Fingers of gloves are sewn from strips: they are wider than what is in them, a little square, and blunt. */
const SEWN: Fingers = { base: 1.16, tip: 0.99, square: 2.7, knuckle: 0.0011, wide: 0.0075, fold: 0.0021, sharp: 0.0026, cushion: 0.0012, apart: 0.0085 }
const NAKED: Fingers = { base: 0.98, tip: 0.82, square: 2.15, knuckle: 0.0009, wide: 0.0085, fold: 0.0011, sharp: 0.0022, cushion: 0.0008, apart: 0.009 }
const bump = (d: number, wide: number): number => Math.exp(-((d / wide) ** 2))
const fingerOf = (n: number, like: Fingers): Shape => {
  const { base, direction, lengths, radius } = HAND[n]!
  const l = total(lengths) - radius * 0.72
  const joints = [lengths[0], lengths[0] + lengths[1]]
  const back = square(vec3(1, 0, 0), direction)
  return (x, y, z) => {
    const px = x - base.x, py = y - base.y, pz = z - base.z
    const along = px * direction.x + py * direction.y + pz * direction.z
    const t = Math.min(l, Math.max(0, along))
    const qx = px - direction.x * t, qy = py - direction.y * t, qz = pz - direction.z * t
    const round = Math.sqrt(qx * qx + qy * qy + qz * qz)
    if (round > 0.03) return round - radius
    const up = qx * back.x + qy * back.y + qz * back.z
    const beside = Math.sqrt(Math.max(0, round * round - up * up))
    const far = (Math.abs(up) ** like.square + beside ** like.square) ** (1 / like.square)
    const inner = smoothstep(0.35, -0.45, up / radius)
    let covered = 0
    for (const joint of joints) {
      const d = along - joint
      covered += (1 - inner) * like.knuckle * bump(d, like.wide) + inner * (like.cushion * (bump(d - like.apart, 0.005) + bump(d + like.apart, 0.005)) - like.fold * bump(d, like.sharp))
    }
    return far - radius * lerp(like.base, like.tip, t / l) - covered
  }
}
const [gloveFingers, bareFingers] = [HAND.map((_, n) => fingerOf(n, SEWN)), HAND.map((_, n) => fingerOf(n, NAKED))]
const palmParts = HAND.slice(1).map(({ base }) => limb([0.001, -0.022, base.z * 0.62], 0.0155, [base.x + 0.001, base.y + 0.004, base.z], 0.0128))
/** The four knuckles, on the back of the hand. */
const knuckles = HAND.slice(1).map(({ base }) => limb([0.0065, base.y + 0.009, base.z], 0.0092, [0.0045, base.y + 0.022, base.z * 0.9], 0.0075))
/** The two cushions of the palm. */
const cushions = [limb([-0.006, -0.02, -0.014], 0.0155, [-0.0125, -0.05, -0.0275], 0.014), limb([-0.006, -0.03, 0.017], 0.012, [-0.006, -0.066, 0.024], 0.0105)]
const withPalm = (arm: number, x: number, y: number, z: number): number => {
  const palm = palmParts.reduce((d, part) => union(d, part(x, y, z), 0.014), arm)
  const back = knuckles.reduce((d, part) => union(d, part(x, y, z), 0.008), palm)
  return cushions.reduce((d, part) => union(d, part(x, y, z), 0.013), back)
}
/** Fingers join the hand softly, but not each other. */
const withFingers = (fingers: readonly Shape[], hand: number, x: number, y: number, z: number): number =>
  fingers.reduce((d, part, n) => Math.min(d, union(hand, part(x, y, z), n === 0 ? 0.017 : 0.008)), hand)
/** A wrist is so much wider than it is thick, as a share. */
const FLAT = 0.84
const wrist = limb([0, 0.05, 0], 0.029, [0, -0.02, 0], 0.0215)
/** Seen from the wrist the leather ends here, and a knitted cuff goes on into the sleeve. It is so much thinner, metres. */
export const GLOVE_HEM = -0.014
const KNIT = 0.0024

/** A work glove. Around the wrist, with the hand hanging down. */
export const gloveShape: Shape = (x, y, z) => {
  // Far from the hand nobody asks for the exact distance.
  if (y > 0.12 || y < -0.24) return 0.03
  const hand = withPalm(wrist(x, y, z * FLAT), x, y, z)
  // Loose leather lies in folds across the heel of the hand and around the ball of the thumb, and hardly any over the knuckles.
  const loose = smoothstep(-0.075, -0.03, y)
  const folded = (1 - Math.abs(noise2(y * 95 + z * 26 + x * 20, z * 21 + x * 34 + 5.1))) ** 3
  const leather = noise2(y * 85 + z * 38, x * 60 + z * 47) * 0.0008 - folded * 0.0021 * loose
  const isLeather = smoothstep(GLOVE_HEM + 0.0018, GLOVE_HEM - 0.0018, y)
  const hem = 0.0007 * bump(y - GLOVE_HEM + 0.0045, 0.005)
  return withFingers(gloveFingers, hand, x, y, z) + lerp(KNIT, leather - hem, isLeather)
}

/** How far a place is outside of a finger, or of its bones, and how far along it that is. */
const offFinger = (n: number, x: number, y: number, z: number): readonly [off: number, along: number] => {
  const [along, aside] = besideFinger(HAND[n]!, x, y, z)
  return [Math.hypot(aside, Math.min(0, along), Math.max(0, along - total(HAND[n]!.lengths))) - HAND[n]!.radius, along]
}
/** The finger that a place on the glove belongs to, and how far along it that is. */
const fingerAt = (x: number, y: number, z: number): readonly [finger: number, along: number] => {
  const [n, along] = HAND.reduce<readonly [number, number, number]>((best, _, i) => {
    const [off, far] = offFinger(i, x, y, z)
    return off < best[2] ? [i, far, off] : best
  }, [1, 0, Infinity])
  return [n, along]
}
/** Over this distance from the border between the thumb and the hand both stop being fingers, or a jagged line would show there. Metres. */
const THUMB_BORDER = 0.011
/**
 * The back of the thumb looks another way than the back of the hand. Along the thumb one becomes the other from here to there: a
 * step between them was a jagged line on bare skin, where the pale palm begins, and a break in the seam of a glove. Metres.
 */
const THUMB_TURNS = { from: 0.004, to: 0.026 } as const
const thumbBegins = (x: number, y: number, z: number): number => {
  const others = Math.min(...HAND.slice(1).map((_, i) => offFinger(i + 1, x, y, z)[0]))
  return smoothstep(0, THUMB_BORDER, Math.abs(offFinger(0, x, y, z)[0] - others))
}

const followHand: Part['follow'] = (x, y, z) => {
  const [n, along] = fingerAt(x, y, z)
  if (y > -0.012) return ['right:hand', 'right:foreArm', smoothstep(-0.012, 0.03, y)]
  const { lengths } = HAND[n]!
  const width = 0.008
  if (along < lengths[0] / 2) return ['right:hand', fingerBone('right', n, 0), smoothstep(-width, width, along)]
  const joint = along < lengths[0] + lengths[1] / 2 ? 1 : PHALANGES - 1
  const place = joint === 1 ? lengths[0] : lengths[0] + lengths[1]
  return [fingerBone('right', n, joint - 1), fingerBone('right', n, joint), smoothstep(place - width, place + width, along)]
}

const gloveDetail: Part['detail'] = (x, y, z) => {
  const [n, along] = fingerAt(x, y, z)
  const { base, direction, lengths } = HAND[n]!
  // The seams run along the sides. Those of the thumb begin where it leaves the hand.
  const back = square(vec3(1, 0, 0), direction)
  const ofThumb = n > 0 ? 0 : smoothstep(THUMB_TURNS.from, THUMB_TURNS.to, along)
  const aside = lerp(x, (x - base.x) * back.x + (y - base.y) * back.y + (z - base.z) * back.z, ofThumb)
  // Only where the thumb leaves the hand: the fingers have gaps between them.
  const begins = n === 0 || along < lengths[0] / 2 ? thumbBegins(x, y, z) : 1
  return [along * begins, lengths[0], lengths[0] + lengths[1], aside]
}

/** From around the wrist to where the hand of the upright body hangs. */
const atWrist = (part: Part): Part => ({
  ...part, surface: moved(part.surface, [ARM, BODY.wrist, 0]), follow: (x, y, z) => part.follow(x - ARM, y - BODY.wrist, z),
  ...(part.detail && { detail: (x, y, z) => part.detail!(x - ARM, y - BODY.wrist, z) }),
})
/** The same shape, asked for with places around the wrist. */
const seenFromWrist = (shape: Shape): Shape => (x, y, z) => shape(x + ARM, y + BODY.wrist, z)
const HAND_BOX: Box = { min: [-0.075, -0.215, -0.11], max: [0.045, 0.085, 0.085] }

/** `sleeve`: what the cuff of the glove goes into. */
export const glove = (sleeve: Shape): Part =>
  atWrist(make({ shape: gloveShape, beside: seenFromWrist(sleeve), cloth: CLOTH.gloves, cell: CELL.hand, follow: followHand, detail: gloveDetail, box: HAND_BOX }))

/** The elbow, seen from the wrist. */
const ELBOW = BODY.elbow - BODY.wrist
/** The arm is round below the elbow and gets flat toward the wrist, metres above it. */
const FLATTENS = { from: 0.16, to: 0.02 } as const
const [foreArm, muscle, upperArm] = [
  limb([0, 0.1, 0], 0.0285, [0, -0.02, 0], 0.0208), limb([0.001, 0.212, -0.003], 0.0405, [0, 0.1, 0], 0.0285), limb([0, 0.45, 0], 0.049, [0, ELBOW + 0.02, 0.003], 0.0395),
]
/** What an elbow rests on. */
const elbowTip = egg([0.002, ELBOW + 0.002, 0.018], [0.026, 0.032, 0.0275])
/** A bare arm around the wrist, without the hand. */
const armShape: Shape = (x, y, z) => {
  const flat = z * lerp(FLAT, 1, smoothstep(FLATTENS.to, FLATTENS.from, y))
  return union(union(union(foreArm(x, y, flat), muscle(x, y, flat), 0.02), upperArm(x, y, z), 0.03), elbowTip(x, y, z), 0.018)
}
/** So high above the wrist the net of the hand ends, inside of a sleeve or of the net of the arm. */
const HAND_ENDS = 0.078
/** The palm is the one that gloves are made around: without them it is thinner, metres. */
const LEATHER = 0.0013
const bareHandShape: Shape = (x, y, z) => {
  if (y > 0.12 || y < -0.24) return 0.03
  const hand = withPalm(armShape(x, y, z), x, y, z) + LEATHER * smoothstep(0.01, -0.03, y)
  return cut(withFingers(bareFingers, hand, x, y, z), y - HAND_ENDS, 0.004)
}

/**
 * Seen from the wrist: where the skin of an arm bends and turns. A hand turns on a forearm that is twisted along all of its length.
 * If only the wrist gave way, it would look like the end of a sweet in its paper.
 */
const TURNS: readonly (readonly [from: number, to: number, bone: Joint, next: Joint])[] = [
  [ELBOW + 0.05, ELBOW, 'right:upperArm', 'right:elbow'], [ELBOW, ELBOW - 0.05, 'right:elbow', 'right:foreArm'],
  [0.2, 0.12, 'right:foreArm', 'right:midArm'], [0.12, 0.04, 'right:midArm', 'right:lowArm'], [0.03, -0.012, 'right:lowArm', 'right:hand'],
]
const followArm: Part['follow'] = (x, y, z) => {
  if (y < -0.012) return followHand(x, y, z)
  const [from, to, bone, next] = TURNS.find(([, end]) => y >= end) ?? TURNS.at(-1)!
  return [bone, next, smoothstep(from, to, y)]
}
/** `along` counts joints, so that wrinkles and nails are in the same place on every finger. */
const skinDetail: Part['detail'] = (x, y, z) => {
  const [along, middle, outer, aside] = gloveDetail(x, y, z)
  const { base, direction, lengths, radius } = HAND[fingerAt(x, y, z)[0]]!
  const across = cross(direction, square(vec3(1, 0, 0), direction))
  const joints = along < middle ? along / middle : along < outer ? 1 + (along - middle) / (outer - middle) : 2 + (along - outer) / lengths[2]
  return [joints, ((x - base.x) * across.x + (y - base.y) * across.y + (z - base.z) * across.z) / radius, aside, 0]
}
/** A bare hand with its wrist. `sleeve`: what it comes out of. */
export const bareHand = (sleeve: Shape): Part =>
  atWrist(make({ shape: bareHandShape, beside: seenFromWrist(sleeve), cloth: CLOTH.skin, cell: CELL.hand, follow: followArm, detail: skinDetail, box: HAND_BOX }))

/** The net of the arm begins inside of that of the hand, where both have the same surface, and ends in the sleeve. Metres above the wrist. */
const ARM_NET = { from: 0.066, to: 0.43 } as const
/** The same where it hangs from the shoulder. */
export const hangingArm: Shape = (x, y, z) => armShape(x - ARM, y - BODY.wrist, z)
/** All that a short sleeve leaves bare, but for the hand. */
export const bareArm = (sleeve: Shape): Part => atWrist(make({
  shape: (x, y, z) => cut(cut(armShape(x, y, z), ARM_NET.from - y, 0.002), y - ARM_NET.to, 0.004), beside: seenFromWrist(sleeve), cloth: CLOTH.skin, cell: CELL.arm,
  follow: followArm, detail: () => [0, 0, 0, 0], box: { min: [-0.065, ARM_NET.from - 0.015, -0.065], max: [0.065, ARM_NET.to + 0.015, 0.065] },
}))
