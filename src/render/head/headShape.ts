import { smoothstep } from '../../core/math'
import { noise2 } from '../../core/noise'
import { EYE } from '../../player/skeleton'
import { CLOTH, make, type Part, type Parts } from '../bodyShape'
import { cut, egg, limb, union } from '../shapes'
import type { Shape } from '../surfaceNets'
import { eyeball } from './eyeShape'
import { HAT_EDGE } from './faceShader'

/** What is worn on a head is described as seen from the point between the eyes: x to the side, up, and ahead from the middle of the neck. Metres. */
export const onHead = (shape: Shape): Shape => (x, y, z) => shape(x, y - EYE.y, -z)

/** Sizes of the cells, metres. */
const CELL = { hat: 0.0052, scarf: 0.0062, crude: 0.02 } as const

/** The head itself, only roughly: it throws the shadow, and keeps light away from the inner sides of hat and scarf. */
const cranium = egg([0, 0.036, 0.006], [0.0755, 0.082, 0.0965])
const face = egg([0, -0.026, 0.0435], [0.0615, 0.077, 0.0555])
const neck = limb([0, -0.06, 0.002], 0.052, [0, -0.21, -0.022], 0.054)
/** Head and neck without anything that sticks out. */
export const bare: Shape = (x, up, ahead) => {
  const head = union(cranium(x, up, ahead), face(x, up, ahead), 0.03)
  return up < 0.03 ? union(head, neck(x, up, ahead), 0.03) : head
}
/** Up from the lower edge of the hat, which sits lower at the back. */
const fromEdge = (up: number, ahead: number): number => up - (HAT_EDGE.up + HAT_EDGE.lean * (ahead - HAT_EDGE.ahead))
const crown = egg([0, 0.045, 0.002], [0.084, 0.0925, 0.1045])
const band = egg([0, 0.04, 0.0035], [0.0885, 0.1, 0.1105])
export const hat: Shape = (x, up, ahead) => {
  const height = fromEdge(up, ahead)
  const slack = noise2(x * 21 + up * 9, ahead * 19 - up * 12) * 0.0028 * smoothstep(0.05, 0.1, height)
  const top = cut(crown(x, up, ahead) + slack, 0.012 - height, 0.006)
  const fold = cut(cut(band(x, up, ahead), 0.0005 - height, 0.007), height - 0.052, 0.007)
  return union(top, fold, 0.004)
}

/** One turn of the scarf around the neck. `lean`: how much higher it lies at the back. */
interface Turn { readonly up: number; readonly lean: number; readonly wide: number; readonly deep: number; readonly thick: number; readonly begins: number }
const turnOf = ({ up: middle, lean, wide, deep, thick, begins }: Turn): Shape => (x, up, ahead) => {
  const [across, along] = [x / wide, (ahead + 0.018) / deep]
  const around = Math.atan2(across, along)
  const aside = (Math.sqrt(across * across + along * along) - 1) * Math.min(wide, deep)
  const height = up - middle + lean * (ahead + 0.018) - 0.006 * Math.sin(around * 2 + begins)
  const [px, pz] = [Math.cos(around), Math.sin(around)]
  const folds = Math.cos(height * 190 + 2.4 * noise2(px * 1.9 + begins, pz * 1.9)) * 0.0021 + noise2(px * 5 + height * 30, pz * 5 + begins) * 0.002
  return Math.sqrt((aside * 1.05) ** 2 + (height * 0.82) ** 2) - thick + folds
}
const lowerTurn = turnOf({ up: -0.182, lean: 0.2, wide: 0.094, deep: 0.088, thick: 0.025, begins: 0.4 })
const upperTurn = turnOf({ up: -0.155, lean: 0.32, wide: 0.087, deep: 0.082, thick: 0.021, begins: 2.1 })
export const scarf: Shape = (x, up, ahead) => union(lowerTurn(x, up, ahead), upperTurn(x, up, ahead), 0.006)

/** How far the neck has given way to the head at a place of the upright body, 0..1. It bends above the scarf; the chin hangs lower than that, but belongs to the head. */
export const neckShare = (y: number, z: number): number => smoothstep(1.47, 1.545, y + 0.5 * Math.max(0, -z - 0.01))

const withHead: Part['follow'] = () => ['head', 'head', 0]
const scarfFollows: Part['follow'] = (_, y) => ['chest', 'neck', smoothstep(1.41, 1.5, y)]
const [bareHere, hatHere, scarfHere] = [bare, hat, scarf].map(onHead) as [Shape, Shape, Shape]

/** All that others see of a head besides its skin, and the player never. In pieces: together they would stop the picture. */
export const HEAD_PARTS: readonly Parts[] = [
  () => [make({ shape: hatHere, beside: bareHere, cloth: CLOTH.hat, cell: CELL.hat, follow: withHead, box: { min: [-0.098, 1.608, -0.124], max: [0.098, 1.786, 0.113] } })],
  () => [make({ shape: scarfHere, beside: bareHere, cloth: CLOTH.scarf, cell: CELL.scarf, follow: scarfFollows, box: { min: [-0.131, 1.394, -0.107], max: [0.131, 1.557, 0.139] } })],
  () => [eyeball('left'), eyeball('right')],
]

/** So far below its surface lies the simple head that throws the shadow, metres: a face must not lie in the shadow of its own head. Its neck reaches into the jacket. */
const [SMALLER, SHADOW_ENDS] = [0.012, -0.235]
/** Hat, head and neck as their shadow shows them. */
export const crudeHead = (): Part => make({
  shape: onHead((x, up, ahead) => union(cut(bare(x, up, ahead), SHADOW_ENDS - up, 0.01), hat(x, up, ahead), 0.01) + SMALLER), cloth: CLOTH.jacket, cell: CELL.crude, follow: (_, y, z) => ['neck', 'head', neckShare(y, z)],
  box: { min: [-0.13, 1.37, -0.15], max: [0.13, 1.83, 0.15] },
})
