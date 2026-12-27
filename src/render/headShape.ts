import { lerp, smoothstep } from '../core/math'
import { noise2 } from '../core/noise'
import { EYE } from '../player/skeleton'
import { CLOTH, make, type Part } from './bodyShape'
import { eyeball, LID, lids } from './eyeShape'
import { cut, egg, limb, union } from './shapes'
import type { Shape } from './surfaceNets'

/**
 * The head of a walker who is seen by others: nobody in particular, with a woollen hat and a scarf. It is described as seen
 * from the point between the eyes: x to the side, up, and ahead from the middle of the neck. Metres.
 */
const onHead = (shape: Shape): Shape => (x, y, z) => shape(x, y - EYE.y, -z)

/** Sizes of the cells: a face is looked at from close by. Metres. */
const CELL = { face: 0.0031, hair: 0.0042, hat: 0.0052, scarf: 0.0062, crude: 0.02 } as const

const cranium = egg([0, 0.036, 0.006], [0.0755, 0.082, 0.0965])
const face = egg([0, -0.026, 0.0435], [0.0615, 0.077, 0.0555])
const neck = limb([0, -0.06, 0.002], 0.052, [0, -0.21, -0.022], 0.054)
const jaw = limb([0.0445, -0.056, 0.02], 0.0135, [0.0105, -0.0965, 0.0775], 0.014)
const chin = egg([0, -0.0975, 0.083], [0.0185, 0.0155, 0.0175])
const cheek = egg([0.0315, -0.044, 0.0635], [0.0235, 0.028, 0.0235])
const cheekbone = egg([0.0435, -0.0215, 0.0655], [0.021, 0.0165, 0.0205])
const brow = limb([0.008, 0.0165, 0.0965], 0.0068, [0.046, 0.0195, 0.0785], 0.0058)
/** Around the eye: the hollow that it lies in, its inner corner, the soft part below it, and the ball itself. */
const hollow = egg([0.033, 0.0016, 0.1152], [0.0205, 0.0112, 0.0172])
const corner = egg([0.0165, -0.001, 0.103], [0.0065, 0.0085, 0.0105])
const below = egg([0.0325, -0.0165, 0.0815], [0.0185, 0.0095, 0.0138])
const ball = egg([EYE.x, 0, EYE.ahead], [LID.r - 0.0004, LID.r - 0.0004, LID.r - 0.0004])
const bridge = limb([0, 0.012, 0.0975], 0.0056, [0, -0.03, 0.1155], 0.0072)
const tip = egg([0, -0.0335, 0.1172], [0.0088, 0.008, 0.0088])
const wing = egg([0.0102, -0.0378, 0.1055], [0.0058, 0.0062, 0.0092])
const nostril = egg([0.006, -0.0455, 0.1105], [0.003, 0.004, 0.0048])
const muzzle = egg([0, -0.063, 0.0745], [0.033, 0.028, 0.0215])
const upperLip = limb([0, -0.0625, 0.0982], 0.006, [0.0225, -0.0655, 0.0877], 0.0036)
const lowerLip = limb([0, -0.0738, 0.0962], 0.0068, [0.019, -0.0692, 0.0888], 0.0038)

/** An ear lies askew: turned out by the first angle, leaning back by the second one, radians. */
const EAR = { x: 0.0755, up: -0.0115, ahead: -0.002, cosOut: Math.cos(0.34), sinOut: Math.sin(0.34), cosBack: Math.cos(0.14), sinBack: Math.sin(0.14) } as const
const shell = egg([0, 0, 0], [0.0068, 0.029, 0.0172])
const inside = egg([0.0066, -0.0015, 0.001], [0.0068, 0.0195, 0.0108])
const ridge = limb([0.0035, 0.012, -0.003], 0.0022, [0.0035, -0.011, -0.0035], 0.0026)
const lobe = egg([-0.001, -0.0235, 0.005], [0.0052, 0.009, 0.008])
const ear: Shape = (x, up, ahead) => {
  const px = x - EAR.x, py = up - EAR.up, pz = ahead - EAR.ahead
  const side = px * EAR.cosOut + pz * EAR.sinOut, along = -px * EAR.sinOut + pz * EAR.cosOut
  const y = py * EAR.cosBack + along * EAR.sinBack, z = -py * EAR.sinBack + along * EAR.cosBack
  return union(union(cut(shell(side, y, z), -inside(side, y, z), 0.003), ridge(side, y, z), 0.003), lobe(side, y, z), 0.006)
}

/** Head and neck without anything that sticks out. */
const bare: Shape = (x, up, ahead) => {
  const head = union(cranium(x, up, ahead), face(x, up, ahead), 0.03)
  return up < 0.03 ? union(head, neck(x, up, ahead), 0.03) : head
}
const features = (d: number, x: number, up: number, ahead: number): number => {
  let near = union(d, cheekbone(x, up, ahead), 0.028)
  near = union(near, cheek(x, up, ahead), 0.024)
  near = union(near, brow(x, up, ahead), 0.018)
  near = union(near, muzzle(x, up, ahead), 0.018)
  near = union(near, below(x, up, ahead), 0.012)
  near = cut(near, -hollow(x, up, ahead), 0.01)
  near = cut(near, -corner(x, up, ahead), 0.008)
  near = union(near, union(bridge(x, up, ahead), union(tip(x, up, ahead), wing(x, up, ahead), 0.0065), 0.008), 0.013)
  near = cut(near, -nostril(x, up, ahead), 0.003)
  near = union(near, union(upperLip(x, up, ahead), lowerLip(x, up, ahead), 0.0012), 0.005)
  return cut(near, -ball(x, up, ahead), 0.0015)
}
/** Both halves are the same. What is far from a feature does not ask for it: this is by far the most expensive shape. */
const skin: Shape = (side, up, ahead) => {
  const x = Math.abs(side)
  let d = union(cranium(x, up, ahead), face(x, up, ahead), 0.03)
  if (up < 0.02) d = union(d, union(jaw(x, up, ahead), chin(x, up, ahead), 0.02), 0.03)
  if (ahead > 0.005 && up < 0.06 && up > -0.14) d = features(d, x, up, ahead)
  if (up < 0.03) d = union(d, neck(x, up, ahead), 0.03)
  return x > 0.045 && up < 0.045 && up > -0.07 ? union(d, ear(x, up, ahead), 0.005) : d
}
/** Deep inside of the scarf the neck ends. */
const NECK_ENDS = -0.188

/** Up from the lower edge of the hat, which sits lower at the back. */
const fromEdge = (up: number, ahead: number): number => up - (0.031 + 0.3 * (ahead - 0.1))
const crown = egg([0, 0.045, 0.002], [0.084, 0.0925, 0.1045])
const band = egg([0, 0.04, 0.0035], [0.0885, 0.1, 0.1105])
const hat: Shape = (x, up, ahead) => {
  const height = fromEdge(up, ahead)
  const slack = noise2(x * 21 + up * 9, ahead * 19 - up * 12) * 0.0028 * smoothstep(0.05, 0.1, height)
  const top = cut(crown(x, up, ahead) + slack, 0.012 - height, 0.006)
  const fold = cut(cut(band(x, up, ahead), 0.0005 - height, 0.007), height - 0.052, 0.007)
  return union(top, fold, 0.004)
}

/** What the hat leaves of it: at the nape, and in front of the ears. */
const hair: Shape = (x, up, ahead) => {
  const strands = noise2(x * 160 + ahead * 170, up * 26) * 0.0016
  const [nape, temple] = [-0.066 + 0.02 * smoothstep(0.03, 0.065, Math.abs(x)), -0.012 - 0.02 * smoothstep(0.02, 0.04, ahead)]
  const within = Math.min(up - lerp(nape, temple, smoothstep(-0.024, -0.004, ahead)), 0.05 - ahead, 0.03 - fromEdge(up, ahead))
  return cut(bare(x, up, ahead) - 0.0052 - strands, -within * 0.7, 0.006)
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
const scarf: Shape = (x, up, ahead) => union(lowerTurn(x, up, ahead), upperTurn(x, up, ahead), 0.006)

const withHead: Part['follow'] = () => ['head', 'head', 0]
/** The neck bends above the scarf. The chin hangs lower than that, but belongs to the head. */
const skinFollows: Part['follow'] = (_, y, z) => ['neck', 'head', smoothstep(1.47, 1.545, y + 0.5 * Math.max(0, -z - 0.01))]
const scarfFollows: Part['follow'] = (_, y) => ['chest', 'neck', smoothstep(1.41, 1.5, y)]

/** So deep below something else nobody sees the skin any more, metres: nets cut the edges of a shape a little short. */
const COVERED = 0.0035
const [skinHere, hatHere, hairHere, scarfHere] = [skin, hat, hair, scarf].map(onHead) as [Shape, Shape, Shape, Shape]

/** All that others see of a head, and the player never. */
export const headParts = (): readonly Part[] => [
  make({
    shape: onHead((x, up, ahead) => cut(skin(x, up, ahead), NECK_ENDS - up, 0.004)), beside: (x, y, z) => Math.min(hatHere(x, y, z), hairHere(x, y, z), scarfHere(x, y, z)), cloth: CLOTH.skin, cell: CELL.face, follow: skinFollows,
    cover: (x, y, z) => Math.min(hatHere(x, y, z), hairHere(x, y, z)) + COVERED, box: { min: [-0.105, 1.44, -0.135], max: [0.105, 1.77, 0.115] },
  }),
  make({ shape: hatHere, beside: skinHere, cloth: CLOTH.hat, cell: CELL.hat, follow: withHead, box: { min: [-0.105, 1.59, -0.13], max: [0.105, 1.8, 0.13] } }),
  make({ shape: hairHere, beside: (x, y, z) => Math.min(hatHere(x, y, z), skinHere(x, y, z)), cloth: CLOTH.hair, cell: CELL.hair, follow: withHead, cover: (x, y, z) => hatHere(x, y, z) + COVERED, box: { min: [-0.1, 1.55, -0.07], max: [0.1, 1.7, 0.115] } }),
  make({ shape: scarfHere, beside: skinHere, cloth: CLOTH.scarf, cell: CELL.scarf, follow: scarfFollows, box: { min: [-0.135, 1.37, -0.13], max: [0.135, 1.55, 0.16] } }),
  ...lids(skinHere), eyeball('left'), eyeball('right'),
]

/** So far below its surface lies the simple head that throws the shadow, metres: a face must not lie in the shadow of its own head. Its neck reaches into the jacket. */
const [SMALLER, SHADOW_ENDS] = [0.012, -0.235]
/** Hat, head and neck as their shadow shows them. */
export const crudeHead = (): Part => make({
  shape: onHead((x, up, ahead) => union(cut(bare(x, up, ahead), SHADOW_ENDS - up, 0.01), hat(x, up, ahead), 0.01) + SMALLER), cloth: CLOTH.jacket, cell: CELL.crude, follow: skinFollows,
  box: { min: [-0.13, 1.37, -0.15], max: [0.13, 1.83, 0.15] },
})
