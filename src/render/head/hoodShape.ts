import { lerp, smoothstep } from '../../core/math'
import { noise2 } from '../../core/noise'
import { EYE } from '../../player/skeleton'
import { CLOTH, make, type Part, type Parts } from '../bodyShape'
import { cut, egg, limb, union, type Point } from '../shapes'
import type { Box, Shape, Surface } from '../surfaceNets'
import { bare, hat, onHead, scarf } from './headShape'

/**
 * The hood of the jacket. It is sewn to the collar, so a scarf is wound around its lower end. Like everything on a head it is
 * described as seen from the point between the eyes: to the side, up, and ahead from the middle of the neck. Metres.
 */
const CELL = { up: 0.0082, hem: 0.0058, cord: 0.0022, down: 0.0072, crude: 0.02 } as const

type Row = readonly number[]
/** A column of a table at some place, with smooth values between the rows. The first column says where each row belongs, from small to large. */
const at = (rows: readonly Row[], place: number, column: number): number => {
  let next = 0
  while (next < rows.length && rows[next]![0]! < place) next++
  const [a, b] = [rows[Math.max(0, next - 1)]!, rows[Math.min(rows.length - 1, next)]!]
  return a === b ? a[column]! : lerp(a[column]!, b[column]!, smoothstep(a[0]!, b[0]!, place))
}
const length = (a: number, b: number): number => Math.sqrt(a * a + b * b)

/** Over the hat it is a dome, from the ears down a sleeve that a scarf gathers and that ends in the jacket: height, half its width, half its depth, and how far ahead its middle is. */
const EARS = 0.035
const dome = egg([0, EARS, -0.008], [0.106, 0.127, 0.136])
const SLEEVE: readonly Row[] = [[-0.222, 0.07, 0.06, -0.01], [-0.17, 0.08, 0.086, -0.018], [-0.12, 0.092, 0.101, -0.018], [-0.07, 0.103, 0.117, -0.017], [-0.02, 0.107, 0.13, -0.012], [EARS, 0.106, 0.136, -0.008]]
/**
 * The opening for the face, seen from the middle of the head: how far from straight ahead the cloth begins, in every direction from
 * straight up (0) over the side to straight down (π). Radians. So its edge runs across the cloth everywhere, and never along it.
 */
const MIDDLE = { up: -0.02, ahead: -0.01 } as const
const OPENING: readonly Row[] = [[0, 0.63], [0.6, 0.65], [1.3, 0.72], [1.95, 0.88], [2.44, 1.06], [2.76, 1.33], [Math.PI, 1.42]]
/** How far a place on the hood is behind the edge around the face, metres. Negative in the opening. */
const behindEdge: Shape = (x, up, ahead) => {
  const [rise, forth, side] = [up - MIDDLE.up, ahead - MIDDLE.ahead, Math.abs(x)]
  const across = length(side, rise)
  return (Math.atan2(across, forth) - at(OPENING, Math.atan2(side, rise), 1)) * length(across, forth)
}

/** Round ridges with sharp valleys between them, 0..1: so cloth folds, not in waves. */
const crease = (noise: number): number => (1 - Math.abs(noise)) ** 3
/** Cloth gathers where the scarf holds it, sinks in behind the head, hangs in folds beside the face and has soft dents above. */
const drape = (x: number, up: number, ahead: number): number => {
  const around = Math.atan2(x, -ahead - 0.018)
  const gathered = smoothstep(-0.02, -0.13, up) * (0.004 * Math.sin(around * 11 + 2.5 * noise2(around * 1.7, up * 9)) + 0.003 * noise2(around * 9, up * 14 + 4))
  const sunk = 0.009 * Math.exp(-(((up + 0.06 + 0.02 * noise2(x * 14, 3)) / 0.018) ** 2)) * smoothstep(-0.02, -0.09, ahead)
  const hanging = 0.006 * crease(noise2(around * 4.2 + up * 5, up * 3.5 + 7)) * smoothstep(0.07, -0.01, up)
  return gathered + sunk + hanging + 0.006 * noise2(x * 13 + up * 7, ahead * 12 - up * 9) + 0.002 * noise2(x * 34 - ahead * 11, up * 31 + ahead * 17)
}
/** The hood without a fold. */
const smooth: Shape = (x, up, ahead) => {
  if (up > EARS) return dome(x, up, ahead)
  const [wide, deep, middle] = [at(SLEEVE, up, 1), at(SLEEVE, up, 2), at(SLEEVE, up, 3)]
  return (length(x / wide, (ahead - middle) / deep) - 1) * Math.min(wide, deep)
}
/** Further away than this no fold matters, metres: they take most of the time. */
const FOLDS_REACH = 0.035
/** All that is under the hood. */
const inside: Shape = (x, up, ahead) => {
  const off = smooth(x, up, ahead)
  return Math.abs(off) > FOLDS_REACH ? off : off + drape(x, up, ahead)
}
/** Where the hood ends: inside of the top of the jacket, because it is sewn to it and there is not always a scarf that would hide a gap. */
const ENDS = -0.218
/** Along the face the edge is turned in twice, with a cord inside. */
const HEM = 0.0066
const hem: Shape = (x, up, ahead) => {
  const behind = behindEdge(x, up, ahead)
  return Math.abs(behind) > FOLDS_REACH ? Math.abs(behind) - HEM : cut(length(inside(x, up, ahead) + 0.003, behind) - HEM, ENDS - up, 0.004)
}
/** The cloth itself begins a little behind the edge: nets have ragged ends, which the hem hides. Metres. */
const RAGGED = 0.004

/** Both ends of the cord come out beside the chin and hang over the scarf, each with a toggle. */
const [string, longer, toggle] = [
  limb([0.066, -0.098, 0.055], 0.0021, [0.0665, -0.135, 0.069], 0.0021), limb([0.0665, -0.135, 0.069], 0.0021, [0.068, -0.2, 0.0815], 0.0021), limb([0.067, -0.158, 0.0755], 0.0048, [0.0674, -0.172, 0.078], 0.0048),
]
const cord: Shape = (x, up, ahead) => Math.min(string(Math.abs(x), up, ahead), longer(Math.abs(x), up, ahead), toggle(Math.abs(x), up, ahead))

/** Let down it lies between neck and backpack: a fold comes out from under the scarf, and the rest hangs over behind it, with the opening on top. */
const pouch = egg([0, -0.174, -0.166], [0.112, 0.036, 0.068])
const opening = egg([0, -0.128, -0.15], [0.08, 0.022, 0.024])
/** Beside the throat it is under the scarf: nothing of it is further ahead than this. */
const SHOULDERS = 0.02
const letDown: Shape = (x, up, ahead) => {
  const around = Math.atan2(x, -ahead - 0.018)
  // 1 behind the neck, 0 where it ends on the shoulders, below the scarf.
  const back = smoothstep(1.9, 0.4, Math.abs(around))
  const [out, rise] = [length(x, ahead + 0.018) - lerp(0.112, 0.128, back), (up - lerp(-0.225, -0.164, back)) * 0.9]
  const fold = length(out, rise) - lerp(0.008, 0.027, back)
  // It hangs from both shoulders, so its folds run along it. They are counted around it, from the side that the scarf hides.
  const turn = Math.atan2(rise, out)
  const folds = 0.0075 * crease(noise2(around * 0.8 + 1.3, turn * 1.3)) + 0.0045 * crease(noise2(around * 1.7 - 4, turn * 2.9 + 5)) + 0.0018 * noise2(x * 30, ahead * 34 + up * 20) - 0.005
  return cut(cut(union(fold, pouch(x, up, ahead), 0.024), -opening(x, up, ahead), 0.018) + folds * back, ahead - SHOULDERS, 0.012)
}

const [headHere, hatHere, scarfHere, insideHere, downHere] = [bare, hat, scarf, inside, letDown].map(onHead) as [Shape, Shape, Shape, Shape, Shape]
const worn: Shape = (x, y, z) => Math.min(headHere(x, y, z), hatHere(x, y, z))
/** On its way over the head the hood turns around the nape, where the scarf holds it. Above that it goes along with the head. */
export const NAPE = { y: EYE.y - 0.13, z: 0.1 } as const
const upFollows: Part['follow'] = (_, y) => ['neck', 'hood', smoothstep(EYE.y - 0.16, EYE.y - 0.05, y)]
const edgeHere = onHead(behindEdge)
/** So close to a scarf it takes light away from the hood, metres. */
const SCARF_SHADES = 0.015
/** How much light a scarf would leave, 0..1. It is not a part of the shape, because the same hood is worn without one. */
const besideScarf = (x: number, y: number, z: number): number => smoothstep(-0.004, SCARF_SHADES, scarfHere(x, y, z))
/** The stitches along the hem count from there. */
const fromEdge: NonNullable<Part['detail']> = (x, y, z) => [edgeHere(x, y, z), besideScarf(x, y, z), 0, 0]

/** So far inside of the cloth is its lining, metres, and so far behind the edge no light gets any more. */
const [LINING, DARK] = [0.005, 0.11]
/** The same net seen from the other side. */
const turnedIn = ({ position, normal, index }: Surface): Surface => ({
  position: position.map((v, i) => v - normal[i]! * LINING), normal: normal.map((v) => -v), index: index.map((_, i, all) => all[i - (i % 3) + 2 - (i % 3)]!),
})

/** Boxes in which nets are looked for. Every cell of them costs time while others are waited for, so they are not larger than needed. */
const AROUND_HEAD: Box = { min: [-0.125, 1.41, -0.15], max: [0.125, 1.815, 0.16] }
const AROUND_FACE: Box = { min: [-0.1, 1.41, -0.137], max: [0.1, 1.735, -0.008] }
const clothAndLining = (): readonly Part[] => {
  // Nets are closed: what lies in the opening and below the lower end is taken away again.
  const cloth = make({
    shape: insideHere, cloth: CLOTH.hood, cell: CELL.up, follow: upFollows, detail: fromEdge, box: AROUND_HEAD,
    cover: (x, y, z) => Math.min(edgeHere(x, y, z) - RAGGED, y - EYE.y - ENDS),
  })
  const lining = turnedIn(cloth.surface)
  return [
    cloth,
    { ...cloth, surface: lining, detail: () => [1, 1, 0, 0], open: Float32Array.from({ length: lining.position.length / 3 }, (_, i) => 0.7 * smoothstep(DARK, 0, edgeHere(...(lining.position.subarray(i * 3, i * 3 + 3) as unknown as Point)))) },
  ]
}
/** The hood over the head: cloth and lining, the edge around the face, and the cord. */
export const HOOD_UP: readonly Parts[] = [
  clothAndLining,
  () => [make({ shape: onHead(hem), beside: worn, cloth: CLOTH.hood, cell: CELL.hem, follow: upFollows, detail: fromEdge, box: AROUND_FACE })],
  () => [make({ shape: onHead(cord), cloth: CLOTH.straps, cell: CELL.cord, follow: upFollows, box: { min: [-0.078, 1.43, -0.1], max: [0.078, 1.55, -0.055] } })],
]
/** So far below its surface lies the simple hood that throws the shadow, metres: cloth must not lie in its own shadow. */
const SMALLER = 0.012
export const crudeHood = (): Part => make({
  shape: onHead((x, up, ahead) => smooth(x, up, ahead) + SMALLER), cloth: CLOTH.hood, cell: CELL.crude, follow: upFollows,
  cover: (x, y, z) => Math.min(edgeHere(x, y, z) - RAGGED, y - EYE.y - ENDS), box: { min: [-0.13, 1.44, -0.15], max: [0.13, 1.83, 0.17] },
})
export const HOOD_DOWN: readonly Parts[] = [
  () => [make({ shape: downHere, cloth: CLOTH.hood, cell: CELL.down, follow: () => ['chest', 'neck', 0.25], detail: (x, y, z) => [1, besideScarf(x, y, z), 0, 0], box: { min: [-0.145, 1.39, -0.035], max: [0.145, 1.525, 0.25] } })],
]
