import { fraction, lerp, smoothstep } from '../core/math'
import { noise2 } from '../core/noise'
import { BODY } from '../player/skeleton'
import { alongSpine, below, bothSides, CLOTH, folds, HEM, make, TOP, trunk, type Part } from './bodyShape'
import { gloveShape } from './handShape'
import { cut, limb, union } from './shapes'
import type { Box, Shape } from './surfaceNets'

/** What covers chest and arms: the jacket, a quilted one, and a shirt with short sleeves. Each with the straps of the backpack on it. */
const ARM = BODY.shoulder.x
/** Sizes of the cells, metres. */
const CELL = { sleeve: 0.0075, straps: 0.0085, jacket: 0.018, down: 0.0122, shirt: 0.0145, shortSleeve: 0.0085, collar: 0.0044, shirtCollar: 0.0031 } as const
const SLEEVE_END = BODY.wrist + 0.012
const AROUND_TRUNK: Box = { min: [-0.27, HEM - 0.03, -0.18], max: [0.27, TOP + 0.04, 0.18] }
const AROUND_SLEEVE: Box = { min: [ARM - 0.09, SLEEVE_END - 0.02, -0.09], max: [ARM + 0.09, BODY.shoulder.y + 0.09, 0.09] }

/** Cut off flat at the hem and at the neck. */
const ended = (cloth: number, y: number): number => cut(cut(cloth, HEM - y, 0.012), y - TOP, 0.012)

/** The straps of the backpack, over the right shoulder and down to the ribs. */
const besideStrap = (x: number, y: number): number => Math.abs(x - 0.112 - 0.03 * smoothstep(1.3, 1.08, y))
const strapOn = (chest: Shape): Shape => (x, y, z) => cut(cut(Math.abs(chest(x, y, z) - 0.0065) - 0.0075, besideStrap(x, y) - 0.021, 0.005), 1.09 - y, 0.005)
const strap = (shape: Shape): Part => make({ shape, cloth: CLOTH.straps, cell: CELL.straps, follow: alongSpine, box: { min: [0.05, 1.05, -0.17], max: [0.2, 1.5, 0.17] } })

const upperSleeve = limb([ARM, BODY.shoulder.y, 0], 0.066, [ARM, BODY.elbow, 0], 0.053)
const lowerSleeve = limb([ARM, BODY.elbow, 0], 0.053, [ARM, BODY.wrist, 0], 0.041)
const bends: Part['follow'] = (_, y) => ['right:upperArm', 'right:foreArm', below(y, BODY.elbow, 0.055)]
const handBeside: Shape = (x, y, z) => gloveShape(x - ARM, y - BODY.wrist, z)

export const sleeveShape: Shape = (x, y, z) => {
  const cuff = 0.003 * smoothstep(SLEEVE_END + 0.034, SLEEVE_END + 0.03, y)
  const loose = smoothstep(SLEEVE_END + 0.02, SLEEVE_END + 0.05, y)
  const cloth = union(upperSleeve(x, y, z), lowerSleeve(x, y, z), 0.02) + folds(x, y, z, [BODY.elbow, SLEEVE_END + 0.075], 0.0095) * loose - cuff
  return cut(cloth, SLEEVE_END - y, 0.007)
}
const jacketShape: Shape = (x, y, z) => ended(trunk(x, y, z) + folds(x, y, z, [1.02, 0.86], 0.011), y)
const jacketStrap = strapOn(trunk)
/** Waxed cotton, or thin coated cloth: the shaders know which. */
export const jacketParts = (): readonly Part[] => [
  make({ shape: jacketShape, beside: jacketStrap, cloth: CLOTH.jacket, cell: CELL.jacket, follow: alongSpine, box: AROUND_TRUNK }),
  ...bothSides([make({ shape: sleeveShape, beside: handBeside, cloth: CLOTH.jacket, cell: CELL.sleeve, follow: bends, box: AROUND_SLEEVE }), strap(jacketStrap)]),
]

/** Seams run around a down jacket, one above the other: so far apart, counted from `from`, metres. Between them the down stands out by `puff`. */
export const QUILT = { from: HEM + 0.028, each: 0.058, puff: 0.0165, sleeve: 0.0135 } as const
/** 0 on a seam, 1 between two of them. Cloth full of down is round there, and pulled in sharply where it is sewn. */
const puffed = (y: number): number => {
  const place = (y - QUILT.from) / QUILT.each
  const off = Math.abs(fraction(place) - 0.5) * 2
  return Math.sqrt(Math.max(0, 1 - off ** 3))
}
/** Small wrinkles run away from the seams. */
const pulledIn = (x: number, y: number, z: number): number => (1 - Math.abs(noise2(x * 42 + z * 31, y * 9 + z * 17 - x * 12))) ** 3 * 0.0042
const downTrunk: Shape = (x, y, z) => {
  // An elastic band holds the hem, the straps press the down together, and at the neck there is less of it.
  const full = smoothstep(HEM, QUILT.from, y) * smoothstep(1.47, 1.4, y) * lerp(0.35, 1, smoothstep(0.018, 0.05, besideStrap(Math.abs(x), y) + 0.05 * smoothstep(1.12, 1.07, y)))
  return trunk(x, y, z) - full * (QUILT.puff * puffed(y) - pulledIn(x, y, z))
}
const downShape: Shape = (x, y, z) => ended(downTrunk(x, y, z), y)
const [upperDown, lowerDown] = [limb([ARM, BODY.shoulder.y, 0], 0.062, [ARM, BODY.elbow, 0], 0.05), limb([ARM, BODY.elbow, 0], 0.05, [ARM, BODY.wrist, 0], 0.0385)]
/** Above the middle of this chamber a sleeve has no more seams: one that ran around the very top of the shoulder made a pit there. */
export const CAP_FROM = QUILT.from + (Math.floor((BODY.shoulder.y - QUILT.from) / QUILT.each) + 0.5) * QUILT.each
export const downSleeveShape: Shape = (x, y, z) => {
  const full = smoothstep(SLEEVE_END + 0.012, SLEEVE_END + 0.045, y)
  return cut(union(upperDown(x, y, z), lowerDown(x, y, z), 0.02) - full * (QUILT.sleeve * puffed(Math.min(y, CAP_FROM)) - pulledIn(x, y, z)), SLEEVE_END - y, 0.007)
}
const downStrap = strapOn(downTrunk)
export const downParts = (): readonly Part[] => [
  make({ shape: downShape, beside: downStrap, cloth: CLOTH.down, cell: CELL.down, follow: alongSpine, box: AROUND_TRUNK }),
  ...bothSides([make({ shape: downSleeveShape, beside: handBeside, cloth: CLOTH.down, cell: CELL.sleeve, follow: bends, detail: () => [1, 0, 0, 0], box: AROUND_SLEEVE }), strap(downStrap)]),
]

/** Above the waist a shirt is so much narrower than a jacket, metres. Its sleeves end above the elbow and stand off the arm. */
export const SHIRT_CUT = { slim: 0.009, sleeveEnd: 1.185 } as const
const slimTrunk: Shape = (x, y, z) => trunk(x, y, z) + SHIRT_CUT.slim * smoothstep(0.96, 1.1, y)
/** The chest of a shirt ends inside of the sleeves, this far from the middle: thin sleeves do not hide round shoulders. Metres. */
const ARMHOLE = ARM - 0.016
const shirtTrunk: Shape = (x, y, z) => cut(slimTrunk(x, y, z), (Math.abs(x) - ARMHOLE) * smoothstep(1.25, 1.33, y) - 0.05 * smoothstep(1.33, 1.25, y), 0.016)
const shirtShape: Shape = (x, y, z) => ended(shirtTrunk(x, y, z) + folds(x, y, z, [1.0, 0.88], 0.0095), y)
const shortSleeve = limb([ARM - 0.01, BODY.shoulder.y - 0.011, 0], 0.0565, [ARM, SHIRT_CUT.sleeveEnd, 0], 0.0595)
export const shortSleeveShape: Shape = (x, y, z) =>
  cut(shortSleeve(x, y, z) + folds(x, y, z, [1.29], 0.008) * smoothstep(SHIRT_CUT.sleeveEnd + 0.012, SHIRT_CUT.sleeveEnd + 0.045, y), SHIRT_CUT.sleeveEnd - y, 0.005)
const shirtStrap = strapOn(shirtTrunk)
/** `arm`: what is seen below the sleeve, and keeps the light out of it. */
export const shirtParts = (arm: Shape): readonly Part[] => [
  make({ shape: shirtShape, beside: shirtStrap, cloth: CLOTH.shirt, cell: CELL.shirt, follow: alongSpine, detail: () => [0, 0, 0, 0], box: AROUND_TRUNK }),
  ...bothSides([
    make({
      shape: shortSleeveShape, beside: arm, cloth: CLOTH.shirt, cell: CELL.shortSleeve, follow: () => ['right:upperArm', 'right:upperArm', 0], detail: () => [1, 0, 0, 0],
      box: { min: [ARM - 0.08, SHIRT_CUT.sleeveEnd - 0.02, -0.08], max: [ARM + 0.08, BODY.shoulder.y + 0.08, 0.08] },
    }),
    strap(shirtStrap),
  ]),
]

/** The middle of the neck where it comes out of the clothes, metres behind the middle of the body. */
const NECK_AT = 0.016
/**
 * A collar around the neck, which is closed at the back and open in front. `at` and `up` are heights. `wide` is its radius at the
 * lower edge, and it gets wider by `leans` up to the upper one. `thick` is half of how thick it is, `gap` half the opening in front,
 * which gets wider by `opens` for each metre of height. Metres. `from`: solid from this radius outward.
 */
interface Collar {
  readonly at: number; readonly up: number; readonly wide: number; readonly leans: number; readonly thick: number; readonly gap: number; readonly opens: number
  readonly from?: number
}
const ring = ({ at, up, wide, leans, thick, gap, opens, from }: Collar): Shape => (x, y, z) => {
  const share = (y - at) / (up - at)
  const away = Math.hypot(x, (z - NECK_AT) * 1.04)
  const off = away - wide - leans * share + 0.0012 * noise2(x * 27 + y * 14, z * 27)
  const cloth = from === undefined ? Math.abs(off) - thick : Math.max(off - thick, from - away)
  // It is higher at the back than in front of the throat.
  const top = up + 0.16 * (z - NECK_AT)
  const open = gap + opens * Math.max(0, y - at) - Math.abs(x)
  return cut(cut(cut(cloth, y - top, 0.005), at - y, 0.004), z < NECK_AT ? open : -0.02, 0.005)
}
const standing = ring({ at: 1.43, up: 1.501, wide: 0.0735, leans: 0.002, thick: 0.0042, gap: 0.002, opens: 0.42 })
/** The collar of a shirt goes up around the neck and is folded down again. There is no room between both: a net that fine would be full of holes. */
const [stand, fall] = [
  ring({ at: 1.43, up: 1.482, wide: 0.0675, leans: -0.001, thick: 0.0029, gap: 0.006, opens: 0.45 }),
  ring({ at: 1.437, up: 1.486, wide: 0.0955, leans: -0.0265, thick: 0.0029, gap: 0.034, opens: -0.25, from: 0.0665 }),
]
const withNeck: Part['follow'] = (_, y) => ['chest', 'neck', 0.4 * smoothstep(1.45, 1.5, y)]
const AROUND_NECK: Box = { min: [-0.104, 1.425, -0.092], max: [0.104, 1.526, 0.122] }
/** Under a scarf nobody sees a collar. It keeps the end of the neck out of sight when there is none. */
export const standingCollar = (): Part => make({ shape: standing, cloth: CLOTH.jacket, cell: CELL.collar, follow: withNeck, box: AROUND_NECK })
export const shirtCollar = (): Part =>
  make({ shape: (x, y, z) => union(stand(x, y, z), fall(x, y, z), 0.004), cloth: CLOTH.shirt, cell: CELL.shirtCollar, follow: withNeck, detail: () => [2, 0, 0, 0], box: AROUND_NECK })
