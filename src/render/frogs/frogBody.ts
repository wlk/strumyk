import type { FrogLook } from '../../config/frogs'
import { lerp, smoothstep } from '../../core/math'
import { mix, patchy, shade } from '../animals/coat'
import { ball, type Body, type Colour, type Joint, type Paint, type Point, type Sheet, type Tube } from '../animals/shells'

/*
 * One body for all frogs, as large as a moor frog: 62 mm from the snout to the end of the back. It looks along +x and lies
 * stretched out, with arms and legs straight back. Every piece of a limb hangs on a joint of its own, because frogs fold them
 * further than a soft skin could follow.
 */

/** What the shader has to know of a place: it draws eyes, spots and bars by itself. */
export const REGION = { trunk: 0, leg: 1, arm: 2, eye: 3, throat: 4, web: 5 } as const
export const LOOK_CODE: Readonly<Record<FrogLook, number>> = { moorFrog: 0, moorFrogBlue: 1, waterFrog: 2 }
/** Times 62 mm. Large ones of their kind, because a frog is hard enough to see; green frogs grow larger than brown ones. */
export const SIZE: Readonly<Record<FrogLook, number>> = { moorFrog: 1.12, moorFrogBlue: 1.08, waterFrog: 1.4 }

/** Middle of the right eye, and its radius, metres. */
export const EYE = { at: [0.0188, 0.0057, 0.0078], radius: 0.0031 } as const

/** Where the trunk bends. */
export const TRUNK = { hips: [-0.014, 0, 0], chest: [-0.0085, 0.001, 0], head: [0.0115, 0.0005, 0], throat: [0.0145, -0.0032, 0], sac: [0.0122, -0.0022, 0.0098] } as const
/** Pieces of a leg and of an arm from the trunk on, each as long as `long`, metres. The first one begins at `root` on the right side. */
export const LEG = { root: [-0.0245, -0.0005, 0.0055], pieces: [['thigh', 0.03], ['shank', 0.0305], ['tarsus', 0.0155], ['foot', 0.03]] } as const
export const ARM = { root: [0.0075, -0.003, 0.0095], pieces: [['upperArm', 0.0145], ['forearm', 0.0135], ['hand', 0.0115]] } as const
export const SIDES = [['Right', 1], ['Left', -1]] as const

type Limb = typeof LEG | typeof ARM
/** Where every piece begins in the stretched body, one behind the other. */
const jointsOf = ({ root: [x, y, z], pieces }: Limb, [side, s]: (typeof SIDES)[number]): readonly Joint[] => {
  let from: number = x
  return pieces.map(([name, long]) => {
    const at: Point = [from, y, z * s]
    from -= long
    return { name: `${name}${side}`, parent: null, at }
  })
}
/** In this order the bones are placed: first the trunk, then the right leg, the right arm, and the same on the left. */
export const JOINTS: readonly Joint[] = [
  { name: 'hips', parent: null, at: TRUNK.hips }, { name: 'chest', parent: null, at: TRUNK.chest }, { name: 'head', parent: null, at: TRUNK.head }, { name: 'throat', parent: null, at: TRUNK.throat },
  { name: 'sacRight', parent: null, at: TRUNK.sac }, { name: 'sacLeft', parent: null, at: [TRUNK.sac[0], TRUNK.sac[1], -TRUNK.sac[2]] },
  ...SIDES.flatMap((side) => [...jointsOf(LEG, side), ...jointsOf(ARM, side)]),
]
const placeOf = (name: string): Point => JOINTS.find((joint) => joint.name === name)!.at

interface Skin { readonly back: Colour; readonly side: Colour; readonly belly: Colour; readonly limb: Colour; readonly web: Colour; readonly throat: Colour }
const SKINS: Readonly<Record<FrogLook, Skin>> = {
  moorFrog: { back: [0.225, 0.143, 0.07], side: [0.32, 0.22, 0.12], belly: [0.62, 0.55, 0.42], limb: [0.25, 0.162, 0.082], web: [0.24, 0.165, 0.095], throat: [0.56, 0.48, 0.37] },
  moorFrogBlue: { back: [0.165, 0.24, 0.41], side: [0.235, 0.32, 0.5], belly: [0.5, 0.53, 0.6], limb: [0.17, 0.215, 0.33], web: [0.2, 0.22, 0.29], throat: [0.42, 0.48, 0.6] },
  waterFrog: { back: [0.125, 0.168, 0.03], side: [0.18, 0.19, 0.065], belly: [0.6, 0.58, 0.45], limb: [0.13, 0.15, 0.052], web: [0.17, 0.16, 0.08], throat: [0.6, 0.59, 0.46] },
}
const PALE_SAC: Colour = [0.4, 0.4, 0.37]

/** From the belly over the flanks to the back. The fourth number says how far to the side a place is: 0 in the middle of the back, 1 where it is widest. */
const hide = ({ back, side, belly }: Skin): Paint => ({ x, y, z }, out) => {
  const [r, g, b] = shade(mix(mix(belly, side, smoothstep(-0.62, -0.05, out.y)), back, smoothstep(0.05, 0.65, out.y)), patchy(x, y, z, 26, 0.12))
  return [r, g, b, Math.abs(z) / Math.max(1e-4, halfWidthAt(x))]
}
/** Share of the pale belly on the lower side of arms and legs. */
const PALE_BELOW = 0.45
/** The skin around the eyes is never pale, not even below them. */
const brow = ({ back, side }: Skin): Paint => (_at, out) => mix(side, back, smoothstep(-0.3, 0.4, out.y))
const limbHide = ({ limb, belly }: Skin): Paint => ({ x, y, z }, out) => shade(mix(limb, belly, PALE_BELOW * smoothstep(-0.4, -1, out.y)), patchy(x, y, z, 26, 0.12))

const isPart = (region: number) => () => region

/** Half width, and half height above and below the middle, at places from the end of the back to the snout, metres. */
const PROFILE: readonly (readonly [x: number, y: number, wide: number, high: number, low: number])[] = [
  [-0.031, -0.001, 0.0024, 0.0022, 0.002], [-0.0272, -0.0006, 0.0066, 0.0052, 0.005], [-0.02, 0, 0.0104, 0.0074, 0.0077], [-0.011, 0.0004, 0.013, 0.0088, 0.0097], [-0.002, 0.0003, 0.0137, 0.0085, 0.0103],
  [0.006, 0.0002, 0.0126, 0.0079, 0.0086], [0.012, 0, 0.0116, 0.0073, 0.0062], [0.018, -0.0001, 0.0104, 0.0064, 0.0049], [0.024, -0.0005, 0.008, 0.005, 0.0039], [0.0278, -0.001, 0.0054, 0.0035, 0.003], [0.0303, -0.0014, 0.0026, 0.0018, 0.0017],
]

const halfWidthAt = (x: number): number => {
  const n = PROFILE.findIndex(([at]) => at > x)
  if (n <= 0) return 0
  const [a, b] = [PROFILE[n - 1]!, PROFILE[n]!]
  return lerp(a[2], b[2], (x - a[0]) / (b[0] - a[0]))
}

const trunk = (skin: Skin): Tube => ({
  sides: 24, fine: 3, melt: 0.0045, paint: hide(skin), hair: isPart(REGION.trunk),
  skin: [{ joint: 'hips', at: [-0.031, 0] }, { joint: 'chest', at: [-0.009, 0] }, { joint: 'head', at: [0.0112, 0] }],
  rings: PROFILE.map(([x, y, wide, high, low]) => ({ at: [x, y] as const, wide, high, low, ridge: 0.12 })),
})

/** Thickness along a piece of a limb: share of its length, half width and half height. */
type Thickness = readonly (readonly [share: number, wide: number, high: number])[]
const THICK: Readonly<Record<string, Thickness>> = {
  thigh: [[-0.12, 0.0026, 0.003], [0, 0.005, 0.0058], [0.25, 0.006, 0.007], [0.55, 0.005, 0.0057], [0.85, 0.0034, 0.0037], [1, 0.003, 0.003], [1.08, 0.0014, 0.0014]],
  shank: [[-0.08, 0.0014, 0.0014], [0, 0.0029, 0.0029], [0.22, 0.0036, 0.0039], [0.45, 0.0037, 0.0041], [0.78, 0.0026, 0.0027], [1, 0.0021, 0.0021], [1.07, 0.001, 0.001]],
  tarsus: [[-0.12, 0.001, 0.001], [0, 0.0021, 0.002], [0.5, 0.0018, 0.0016], [1, 0.0024, 0.0016], [1.12, 0.0013, 0.0008]],
  upperArm: [[-0.12, 0.0016, 0.0016], [0, 0.0033, 0.0033], [0.5, 0.0027, 0.0028], [1, 0.0023, 0.0023], [1.12, 0.001, 0.001]],
  forearm: [[-0.12, 0.001, 0.001], [0, 0.0023, 0.0023], [0.35, 0.0029, 0.0029], [1, 0.0017, 0.0017], [1.1, 0.0008, 0.0008]],
}
const limbPiece = (name: string, long: number, side: string, paint: Paint, region: number): Tube => {
  const [x, y, z = 0] = placeOf(`${name}${side}`)
  return { sides: 10, fine: 2, paint, hair: isPart(region), skin: `${name}${side}`, rings: THICK[name]!.map(([share, wide, high]) => ({ at: [x - share * long, y, z] as const, wide, high })) }
}

/** Toes and fingers: how far they point to the side, radians, toward the middle of the body when it sits, and how long they are, metres. */
const TOES = [[0.62, 0.012], [0.36, 0.0185], [0.13, 0.0245], [-0.08, 0.031], [-0.3, 0.0235]] as const
const FINGERS = [[0.75, 0.0085], [0.28, 0.0095], [-0.12, 0.0115], [-0.55, 0.009]] as const
/** Share of the toes that the skin between them reaches. */
const WEBBED = 0.6
const TOE = { root: 0.0013, middle: 0.00095, tip: 0.0007 } as const
type Digits = readonly (readonly [turn: number, long: number])[]

const digits = (joint: string, s: number, list: Digits, thin: number, paint: Paint, region: number): readonly Tube[] => {
  const [x, y, z = 0] = placeOf(joint)
  return list.map(([turn, long]) => {
    const [dx, dz] = [-Math.cos(turn), Math.sin(turn) * s]
    // The joints of a toe stand up a little.
    const at = (share: number, up: number): Point => [x + dx * long * share, y - 0.0006 + up, z + dz * long * share]
    return {
      sides: 6, fine: 1, paint, hair: isPart(region), skin: joint,
      rings: [{ at: at(-0.02, 0), wide: TOE.root * thin, high: TOE.root * thin }, { at: at(0.35, 0.0007), wide: TOE.middle * thin, high: TOE.middle * thin }, { at: at(0.7, 0.0004), wide: TOE.middle * thin, high: TOE.tip * thin }, { at: at(0.97, 0), wide: TOE.tip * 1.25 * thin, high: TOE.tip * thin }, { at: at(1, 0), wide: 0.0002, high: 0.0002 }],
    }
  })
}

const web = (joint: string, s: number, paint: Paint): readonly Sheet[] => {
  const [x, y, z = 0] = placeOf(joint)
  const on = ([turn, long]: Digits[number], share: number): Point => [x - Math.cos(turn) * long * share, y - 0.0006, z + Math.sin(turn) * long * share * s]
  return TOES.slice(1).map((next, n) => ({
    columns: 2, paint, skin: joint, feathers: () => -1 - REGION.web,
    // The edge between two toes hangs back.
    ribs: [0.05, 0.3, 0.6, 1].map((share) => ({ front: on(TOES[n]!, share * WEBBED), back: on(next, share * WEBBED) })),
  }))
}

const headParts = (skin: Skin, look: FrogLook): readonly Tube[] => {
  const [x, y, z] = EYE.at
  const swollen: Paint = () => (look === 'waterFrog' ? PALE_SAC : skin.throat)
  return [
    ball([TRUNK.throat[0], TRUNK.throat[1]], 0.0062, 'throat', (_at, out) => mix(skin.throat, skin.side, smoothstep(0.1, 0.7, out.y)), { sides: 16, stretch: [1.25, 0.5, 1.1], melt: 0.0045, hair: isPart(REGION.throat) }),
    ...SIDES.flatMap(([side, s]) => [
      // The eye sits in a bulge of the skin, which covers it from above and behind.
      ball([x - 0.0007, y - 0.0006, (z - 0.0013) * s], EYE.radius * 1.17, 'head', brow(skin), { sides: 14, stretch: [1.18, 1, 0.92], melt: 0.0018, hair: isPart(REGION.trunk) }),
      ball([x, y, z * s], EYE.radius, 'head', () => [0.2, 0.14, 0.04, 1], { sides: 14, hair: isPart(REGION.eye) }),
      ball([TRUNK.sac[0], TRUNK.sac[1], TRUNK.sac[2] * s], 0.005, `sac${side}`, swollen, { sides: 12, hair: isPart(REGION.throat) }),
    ]),
  ]
}

/** `aFur` holds the region and the look instead of hair. */
export const frogBody = (look: FrogLook): Body => {
  const skin = SKINS[look]
  const [limb, toe]: readonly [Paint, Paint] = [limbHide(skin), () => skin.web]
  return {
    joints: JOINTS, grain: LOOK_CODE[look],
    tubes: [
      trunk(skin), ...headParts(skin, look),
      ...SIDES.flatMap(([side, s]) => [
        ...LEG.pieces.slice(0, 3).map(([name, long]) => limbPiece(name, long, side, limb, REGION.leg)), ...digits(`foot${side}`, s, TOES, 1, limb, REGION.web),
        ...ARM.pieces.slice(0, 2).map(([name, long]) => limbPiece(name, long, side, limb, REGION.arm)), ...digits(`hand${side}`, s, FINGERS, 1.05, limb, REGION.arm),
      ]),
    ],
    sheets: SIDES.flatMap(([side, s]) => web(`foot${side}`, s, toe)),
  }
}

