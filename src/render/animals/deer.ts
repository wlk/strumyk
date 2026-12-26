import { smoothstep } from '../../core/math'
import { band, mix, NOSE, patchy, shade } from './coat'
import { horn, quadruped, type LegRing, type Section } from './quadruped'
import { mirrored, type Body, type Colour, type Paint, type Point, type Tube } from './shells'

/** European roe deer, 68 cm at the shoulder: rump a little higher than the withers, slim upright neck, short face, large ears. */
const SPINE: readonly Section[] = [
  [-0.485, 0.7, 0.03, 0.03, 0.045], [-0.47, 0.692, 0.066, 0.068, 0.1], [-0.42, 0.672, 0.098, 0.103, 0.14, 0.25], [-0.34, 0.66, 0.108, 0.118, 0.14, 0.35], [-0.23, 0.648, 0.103, 0.116, 0.118, 0.35],
  [-0.1, 0.64, 0.114, 0.114, 0.145, 0.35], [0.03, 0.636, 0.122, 0.115, 0.178, 0.35], [0.14, 0.642, 0.113, 0.124, 0.19, 0.45], [0.23, 0.662, 0.088, 0.112, 0.165, 0.4],
  [0.3, 0.705, 0.064, 0.088, 0.122, 0.25], [0.352, 0.768, 0.049, 0.066, 0.082], [0.393, 0.835, 0.041, 0.051, 0.057], [0.427, 0.9, 0.037, 0.045, 0.047], [0.46, 0.955, 0.037, 0.043, 0.047],
  [0.503, 0.993, 0.043, 0.043, 0.053], [0.55, 0.999, 0.046, 0.041, 0.058], [0.598, 0.981, 0.04, 0.036, 0.05], [0.642, 0.957, 0.029, 0.028, 0.035], [0.684, 0.934, 0.0235, 0.0225, 0.026], [0.713, 0.918, 0.0225, 0.021, 0.022], [0.728, 0.911, 0.015, 0.014, 0.014],
]
const FRONT: readonly LegRing[] = [
  [0.165, 0.7, 0.06, 0.024, 0.055], [0.19, 0.62, 0.078, 0.04, 0.07], [0.19, 0.54, 0.064, 0.038, 0.078], [0.178, 0.47, 0.046, 0.031, 0.076], [0.188, 0.4, 0.032, 0.024, 0.072], [0.198, 0.32, 0.0215, 0.0185, 0.068],
  [0.203, 0.278, 0.0215, 0.019, 0.066], [0.2, 0.24, 0.0155, 0.015, 0.066], [0.198, 0.16, 0.0125, 0.0115, 0.066], [0.198, 0.095, 0.013, 0.012, 0.066], [0.2, 0.07, 0.0165, 0.0155, 0.066], [0.211, 0.045, 0.0125, 0.0125, 0.066],
  [0.22, 0.03, 0.016, 0.0155, 0.066], [0.232, 0.002, 0.0225, 0.0175, 0.066],
]
const HIND: readonly LegRing[] = [
  [-0.36, 0.73, 0.075, 0.03, 0.05], [-0.35, 0.65, 0.112, 0.045, 0.064], [-0.33, 0.565, 0.105, 0.047, 0.075], [-0.305, 0.49, 0.077, 0.04, 0.08], [-0.325, 0.42, 0.05, 0.03, 0.078], [-0.37, 0.35, 0.03, 0.02, 0.074],
  [-0.41, 0.3, 0.0225, 0.0165, 0.07], [-0.42, 0.272, 0.024, 0.018, 0.069], [-0.412, 0.22, 0.0165, 0.0145, 0.068], [-0.404, 0.15, 0.0135, 0.012, 0.068], [-0.397, 0.09, 0.0145, 0.0125, 0.068], [-0.394, 0.068, 0.0165, 0.0155, 0.068],
  [-0.382, 0.044, 0.0125, 0.0125, 0.068], [-0.372, 0.029, 0.016, 0.0155, 0.068], [-0.36, 0.002, 0.0225, 0.0175, 0.068],
]
const HORN: Colour = [0.17, 0.115, 0.07, 0.25]

interface Coat { readonly back: Colour; readonly belly: Colour; readonly face: Colour; readonly rump: Colour; /** Pale patches on the throat, 0..1. */ readonly throat: number; readonly hair: number; readonly antlers: boolean; /** Rows of white spots. */ readonly spots?: boolean }

const bodyPaint = ({ back, belly, face, rump, throat, spots = false }: Coat): Paint => ({ x, y, z }, out) => {
  const [side, alongFace] = [Math.abs(z), x - 0.5]
  if (y > 0.86 && x > 0.5) {
    // Black nose with a pale spot behind it, white chin, a dark band across the muzzle, pale rings around the eyes.
    if (x > 0.712 && out.y > -0.55) return NOSE
    const chin = smoothstep(-0.2, -0.6, out.y) * smoothstep(0.62, 0.66, x)
    const spot = band(0.685, 0.708, 0.006, x) * smoothstep(0.006, 0.014, side) * smoothstep(-0.3, 0.1, out.y) * 0.75
    const ring = smoothstep(0.034, 0.018, Math.hypot(x - 0.572, y - 1.004)) * smoothstep(0.02, 0.034, side)
    const muzzle = band(0.632, 0.7, 0.014, x) * 0.62
    const coat = mix(mix(face, shade(back, 0.55), smoothstep(0.4, 0.95, out.y) * smoothstep(0.19, 0.05, alongFace) * 0.6), [0.05, 0.036, 0.028], muzzle)
    return shade(mix(mix(coat, shade(belly, 1.1), ring * 0.55), [0.62, 0.57, 0.5], Math.max(chin, spot)), patchy(x, y, z, 2))
  }
  const mirror = smoothstep(-0.44, -0.465, x - Math.abs(y - 0.66) * 0.18)
  const under = smoothstep(-0.5, -0.92, out.y) * smoothstep(0.3, 0.12, x)
  const patch = throat * smoothstep(0.1, 0.5, out.x - side * 6) * (band(0.74, 0.79, 0.015, y) + band(0.85, 0.89, 0.012, y)) * smoothstep(0.24, 0.3, x)
  const dark = smoothstep(0.55, 1, out.y) * 0.3
  const spotted = spots ? smoothstep(0.36, 0.55, Math.sin(x * 78 + Math.floor((y + side * 0.6) * 21) * 2.1) * Math.abs(Math.sin((y + side * 0.6) * 21 * Math.PI))) * smoothstep(-0.35, 0, out.y) * smoothstep(0.27, 0.2, x) : 0
  return shade(mix(mix(mix(mix(mix(back, shade(back, 0.6), dark), belly, under), [0.62, 0.53, 0.4], spotted), [0.55, 0.5, 0.43], patch), rump, mirror), patchy(x, y, z, 0.8, 0.1))
}

const antler = (isLeft: boolean): readonly Tube[] => {
  const place = (points: readonly Point[]): readonly Point[] => (isLeft ? points.map(mirrored) : points)
  // Pearls along the beam, bright tips.
  const paint: Paint = ({ x, y, z }) => shade(mix(HORN, [0.55, 0.47, 0.36, 0.4], smoothstep(1.2, 1.255, y)), 0.8 + 0.4 * Math.abs(Math.sin(y * 260 + x * 140) * Math.sin(z * 300)))
  const make = (points: readonly Point[], radii: readonly number[]): Tube => horn(place(points), radii, 'crown', paint, { melt: 0.008 })
  return [
    make([[0.52, 1.03, 0.022], [0.517, 1.045, 0.026], [0.508, 1.1, 0.041], [0.512, 1.16, 0.055], [0.508, 1.21, 0.06], [0.488, 1.255, 0.056]], [0.0165, 0.0165, 0.0115, 0.0105, 0.008, 0.0015]),
    make([[0.51, 1.125, 0.046], [0.538, 1.16, 0.053], [0.562, 1.196, 0.053]], [0.009, 0.007, 0.0015]),
    make([[0.51, 1.185, 0.058], [0.482, 1.2, 0.064], [0.458, 1.218, 0.066]], [0.008, 0.006, 0.0015]),
  ]
}

const roe = (coat: Coat): Body => quadruped({
  spine: SPINE, grain: 700, melt: 0.05,
  joints: { rump: [-0.33, 0.655], chest: [-0.02, 0.63], neck: [0.27, 0.68], throat: [0.4, 0.85], head: [0.475, 0.97] },
  front: { rings: FRONT, joints: [[0.185, 0.64, 0.068], [0.176, 0.475, 0.076], [0.203, 0.28, 0.066], [0.2, 0.07, 0.066]] },
  hind: { rings: HIND, joints: [[-0.35, 0.67, 0.06], [-0.285, 0.475, 0.08], [-0.42, 0.28, 0.069], [-0.394, 0.07, 0.068]] },
  paint: bodyPaint(coat),
  legPaint: ({ x, y, z }) => (y < 0.031 ? [0.02, 0.017, 0.015, 0.45] : shade(mix(mix(coat.back, coat.belly, 0.25), coat.back, smoothstep(0.12, 0.5, y)), (0.88 + 0.12 * smoothstep(0.1, 0.4, y)) * patchy(x, y, z, 1))),
  hair: ({ x, y }) => coat.hair * (y > 0.9 && x > 0.48 ? 0.35 * smoothstep(0.66, 0.56, x) : x < -0.44 ? 1.7 : 1),
  legHair: ({ y }) => coat.hair * smoothstep(0.3, 0.55, y),
  eye: { at: [0.573, 1.004, 0.0385], radius: 0.0132 },
  ear: {
    root: [0.49, 1.018, 0.03], tip: [0.442, 1.128, 0.098], wide: 0.034, hollow: 0.75, open: [0.75, -0.05, 0.62],
    back: ({ y }) => mix(coat.face, NOSE, smoothstep(1.095, 1.125, y) * 0.8), inside: ({ y }, ) => mix([0.42, 0.37, 0.31], shade(coat.face, 0.7), smoothstep(1.09, 1.125, y)),
  },
  tail: { points: [[-0.475, 0.725], [-0.488, 0.712], [-0.494, 0.698], [-0.496, 0.688]], radii: [0.014, 0.012, 0.009, 0.004], paint: () => coat.rump, hair: () => 0.006 },
  lumps: [{ at: [0.558, 1.016, 0.026], radius: 0.021, joint: 'head', stretch: [1.2, 0.8, 0.8] }, { at: [0.57, 0.965, 0.018], radius: 0.026, joint: 'head', stretch: [1.4, 1, 0.8] }],
  ...(coat.antlers && { extra: [...antler(false), ...antler(true)], crown: [0.518, 1.03] as const }),
})

const SUMMER = { back: [0.27, 0.112, 0.043], belly: [0.4, 0.255, 0.14], face: [0.25, 0.125, 0.06], rump: [0.55, 0.42, 0.27], throat: 0, hair: 0.007 } as const
const WINTER = { back: [0.135, 0.108, 0.083], belly: [0.26, 0.215, 0.17], face: [0.165, 0.13, 0.098], rump: [0.78, 0.76, 0.72], throat: 0.7, hair: 0.017 } as const
export const roeBuck = (): Body => roe({ ...SUMMER, antlers: true })
export const roeDoe = (): Body => roe({ ...SUMMER, antlers: false })
/** A few weeks old: drawn at half the size, so head and legs are made larger where it is shown. */
export const fawn = (): Body => roe({ ...SUMMER, back: [0.22, 0.095, 0.042], antlers: false, spots: true, hair: 0.012 })
export const roeWinter = (): Body => roe({ ...WINTER, antlers: false })
