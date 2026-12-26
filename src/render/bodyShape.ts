import { clamp01, lerp, smoothstep, type Vec3 } from '../core/math'
import { noise2 } from '../core/noise'
import { BODY, fingerBone, HAND, PHALANGES, type Bone, type Side } from '../player/skeleton'
import { surfaceNet, type Box, type Shape, type Surface } from './surfaceNets'

/** Which cloth covers a part; the shader knows them by number. */
export const CLOTH = { jacket: 0, trousers: 1, boots: 2, gloves: 3, straps: 4 } as const
export type Cloth = (typeof CLOTH)[keyof typeof CLOTH]
/** A corner follows up to two bones; the second one with the given share. */
export type Follow = readonly [bone: Bone, next: Bone, share: number]
export interface Part { readonly surface: Surface; readonly cloth: Cloth; readonly follow: (x: number, y: number, z: number) => Follow }

const [HIP, ARM] = [BODY.hip.x, BODY.shoulder.x]
/** Sizes of the cells: hands are close to the eyes. Metres. */
const CELL = { glove: 0.0044, sleeve: 0.011, boot: 0.011, straps: 0.0085, large: 0.018 } as const

const union = (a: number, b: number, soft: number): number => {
  const h = Math.max(soft - Math.abs(a - b), 0) / soft
  return Math.min(a, b) - h * h * soft * 0.25
}
const cut = (a: number, b: number, soft: number): number => -union(-a, -b, soft)

type Point = readonly [number, number, number]
/** A limb with round ends whose thickness changes from one end to the other. */
const limb = ([ax, ay, az]: Point, ra: number, [bx, by, bz]: Point, rb: number): Shape => {
  const [dx, dy, dz] = [bx - ax, by - ay, bz - az]
  const square = dx * dx + dy * dy + dz * dz
  return (x, y, z) => {
    const [px, py, pz] = [x - ax, y - ay, z - az]
    const t = clamp01((px * dx + py * dy + pz * dz) / square)
    return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - lerp(ra, rb, t)
  }
}

/** Creases of thick cloth: across the limb, strongest around a joint. */
const creases = (x: number, y: number, z: number, joint: number, depth: number): number =>
  noise2(y * 34 + z * 17, x * 11 + z * 9 + 3.7) * depth * (0.35 + 0.65 * Math.exp(-(((y - joint) / 0.09) ** 2)))

/** Share of the lower one of two bones that meet at a height. */
const below = (y: number, joint: number, width: number): number => smoothstep(joint + width, joint - width, y)

const sleeve = (): Part => {
  const upper = limb([ARM, BODY.shoulder.y, 0], 0.064, [ARM, BODY.elbow, 0], 0.05)
  const lower = limb([ARM, BODY.elbow, 0], 0.05, [ARM, BODY.wrist, 0], 0.04)
  const end = BODY.wrist + 0.012
  const shape: Shape = (x, y, z) => {
    const cuff = 0.0035 * smoothstep(end + 0.034, end + 0.028, y)
    return cut(union(upper(x, y, z), lower(x, y, z), 0.02) + creases(x, y, z, BODY.elbow, 0.0075) - cuff, end - y, 0.008)
  }
  return {
    surface: surfaceNet(shape, { min: [ARM - 0.09, end - 0.02, -0.09], max: [ARM + 0.09, BODY.shoulder.y + 0.09, 0.09] }, CELL.sleeve),
    cloth: CLOTH.jacket, follow: (_, y) => ['right:upperArm', 'right:foreArm', below(y, BODY.elbow, 0.055)],
  }
}

/** Half the width and half the depth of the jacket at some heights, metres. */
const JACKET: readonly (readonly [y: number, width: number, depth: number])[] = [
  [0.78, 0.178, 0.116], [0.94, 0.166, 0.106], [1.08, 0.154, 0.098], [1.26, 0.166, 0.104], [1.37, 0.145, 0.09], [1.44, 0.082, 0.074], [1.5, 0.074, 0.07],
]
const jacketAt = (y: number): readonly [number, number] => {
  const above = JACKET.findIndex(([height]) => height > y)
  const next = above < 0 ? JACKET.length - 1 : Math.max(1, above)
  const [a, b] = [JACKET[next - 1]!, JACKET[next]!]
  const t = smoothstep(a[0], b[0], y)
  return [lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
}
const shoulderLine = limb([-0.165, 1.385, 0], 0.062, [0.165, 1.385, 0], 0.062)
const trunk: Shape = (x, y, z) => {
  const [width, depth] = jacketAt(y)
  return union((Math.hypot(x / width, z / depth) - 1) * depth, shoulderLine(x, y, z), 0.05)
}
const alongSpine: Part['follow'] = (_, y) => ['chest', 'pelvis', below(y, BODY.waist - 0.02, 0.12)]
const TOP = 1.455

const jacket = (): Part => {
  const hem = 0.8
  const shape: Shape = (x, y, z) => cut(cut(trunk(x, y, z) + creases(x, y, z, 1.02, 0.008), hem - y, 0.012), y - TOP, 0.012)
  return { surface: surfaceNet(shape, { min: [-0.27, hem - 0.03, -0.18], max: [0.27, TOP + 0.04, 0.18] }, CELL.large), cloth: CLOTH.jacket, follow: alongSpine }
}

/** The straps of the backpack, over the right shoulder and down to the ribs. */
const strap = (): Part => {
  const shape: Shape = (x, y, z) => {
    const middle = 0.112 + 0.03 * smoothstep(1.3, 1.08, y)
    return cut(cut(Math.abs(trunk(x, y, z) - 0.0065) - 0.0075, Math.abs(x - middle) - 0.021, 0.005), 1.09 - y, 0.005)
  }
  return { surface: surfaceNet(shape, { min: [0.05, 1.05, -0.17], max: [0.2, 1.5, 0.17] }, CELL.straps), cloth: CLOTH.straps, follow: alongSpine }
}

const trouserLeg = (): Part => {
  const upper = limb([HIP, 0.92, 0], 0.09, [HIP, BODY.knee, 0], 0.064)
  const lower = limb([HIP, BODY.knee, 0], 0.064, [HIP, 0.28, 0.004], 0.052)
  const shape: Shape = (x, y, z) => union(upper(x, y, z), lower(x, y, z), 0.03) + creases(x, y, z, BODY.knee, 0.01)
  return {
    surface: surfaceNet(shape, { min: [HIP - 0.12, 0.2, -0.12], max: [HIP + 0.12, 1.04, 0.12] }, CELL.large), cloth: CLOTH.trousers,
    follow: (_, y) => (y > 0.75 ? ['pelvis', 'right:thigh', below(y, 0.93, 0.07)] : ['right:thigh', 'right:shin', below(y, BODY.knee, 0.07)]),
  }
}

/** Rubber boots: the right thing to wear in a stream. */
const boot = (): Part => {
  const top = 0.37
  const shaft = limb([HIP, 0.42, 0.006], 0.072, [HIP, 0.13, 0.004], 0.052)
  const heel = limb([HIP, 0.12, 0.004], 0.05, [HIP, 0.045, 0.032], 0.046)
  const instep = limb([HIP, 0.1, 0], 0.047, [HIP + 0.004, 0.048, -0.105], 0.046)
  const toes = limb([HIP - 0.008, 0.046, -0.11], 0.044, [HIP + 0.008, 0.042, -0.148], 0.043)
  const shape: Shape = (x, y, z) => {
    const rim = 0.0035 * smoothstep(top - 0.026, top - 0.02, y) + 0.004 * smoothstep(0.026, 0.02, y)
    const body = union(union(shaft(x, y, z), heel(x, y, z), 0.05), union(instep(x, y, z), toes(x, y, z), 0.03), 0.045)
    return cut(cut(body - rim + creases(x, y, z, 0.15, 0.004), y - top, 0.008), 0.002 - y, 0.008)
  }
  return {
    surface: surfaceNet(shape, { min: [HIP - 0.1, -0.02, -0.22], max: [HIP + 0.1, top + 0.03, 0.11] }, CELL.boot), cloth: CLOTH.boots,
    follow: (_, y) => ['right:shin', 'right:foot', below(y, 0.125, 0.045)],
  }
}

/** Distance along a finger and beside it. */
const besideFinger = ({ base, direction }: { readonly base: Vec3; readonly direction: Vec3 }, x: number, y: number, z: number): readonly [number, number] => {
  const [px, py, pz] = [x - base.x, y - base.y, z - base.z]
  const along = px * direction.x + py * direction.y + pz * direction.z
  return [along, Math.hypot(px - direction.x * along, py - direction.y * along, pz - direction.z * along)]
}
const total = (lengths: readonly number[]): number => lengths.reduce((sum, l) => sum + l, 0)

/** A work glove. Around the wrist, with the hand hanging down. */
const glove = (): Part => {
  const fingers = HAND.map(({ base, direction, lengths, radius }) => {
    const l = total(lengths) - radius * 0.8
    return limb([base.x, base.y, base.z], radius * 1.12, [base.x + direction.x * l, base.y + direction.y * l, base.z + direction.z * l], radius * 0.88)
  })
  const palm = HAND.slice(1).map(({ base }) => limb([0.001, -0.022, base.z * 0.62], 0.0165, [base.x + 0.001, base.y + 0.004, base.z], 0.0135))
  const ball = limb([-0.006, -0.02, -0.014], 0.016, [-0.013, -0.05, -0.028], 0.0145)
  const wrist = limb([0, 0.05, 0], 0.03, [0, -0.02, 0], 0.0235)
  const shape: Shape = (x, y, z) => {
    let hand = palm.reduce((d, part) => union(d, part(x, y, z), 0.014), wrist(x, y * 1, z * 0.86))
    hand = union(hand, ball(x, y, z), 0.016)
    const cloth = noise2(y * 90 + z * 40, x * 60 + z * 50) * 0.0008
    // Fingers join the hand softly, but not each other.
    return fingers.reduce((d, part, n) => Math.min(d, union(hand, part(x, y, z), n === 0 ? 0.016 : 0.009)), hand) + cloth
  }
  const net = surfaceNet(shape, { min: [-0.075, -0.215, -0.11], max: [0.045, 0.085, 0.085] }, CELL.glove)
  const follow: Part['follow'] = (x, y, z) => {
    const [n, along] = HAND.reduce<readonly [number, number, number]>((best, one, i) => {
      const [distance, aside] = besideFinger(one, x, y, z)
      const off = Math.hypot(aside, Math.min(0, distance), Math.max(0, distance - total(one.lengths))) - one.radius
      return off < best[2] ? [i, distance, off] : best
    }, [1, 0, Infinity])
    if (y > -0.012) return ['right:hand', 'right:foreArm', smoothstep(-0.012, 0.03, y)]
    const { lengths } = HAND[n]!
    const width = 0.008
    if (along < lengths[0] / 2) return ['right:hand', fingerBone('right', n, 0), smoothstep(-width, width, along)]
    const joint = along < lengths[0] + lengths[1] / 2 ? 1 : PHALANGES - 1
    const place = joint === 1 ? lengths[0] : lengths[0] + lengths[1]
    return [fingerBone('right', n, joint - 1), fingerBone('right', n, joint), smoothstep(place - width, place + width, along)]
  }
  return { surface: moved(net, [ARM, BODY.wrist, 0]), cloth: CLOTH.gloves, follow: (x, y, z) => follow(x - ARM, y - BODY.wrist, z) }
}

const moved = (surface: Surface, by: Point): Surface => ({ ...surface, position: surface.position.map((v, i) => v + by[i % 3]!) })

const otherSide = (bone: Bone): Bone => bone.replace(/^right:/, 'left:' satisfies `${Side}:`) as Bone
/** The left half of the body is the mirror image of the right one. */
const mirrored = ({ surface, cloth, follow }: Part): Part => {
  const flip = (v: number, i: number): number => (i % 3 === 0 ? -v : v)
  return {
    cloth, surface: { position: surface.position.map(flip), normal: surface.normal.map(flip), index: surface.index.map((_, i, all) => all[i % 3 === 0 ? i : i % 3 === 1 ? i + 1 : i - 1]!) },
    follow: (x, y, z) => { const [a, b, share] = follow(-x, y, z); return [otherSide(a), otherSide(b), share] },
  }
}

/** Everything the player can see of their own body. */
export const bodyParts = (): readonly Part[] => [jacket(), ...[sleeve(), glove(), strap(), trouserLeg(), boot()].flatMap((part) => [part, mirrored(part)])]

/** Head with a woollen hat, and the backpack: only their shadows are ever seen. */
export const shadowParts = (): readonly Part[] => {
  const head = limb([0, 1.5, 0], 0.07, [0, 1.655, -0.015], 0.115)
  const pack: Shape = (x, y, z) => Math.hypot(Math.max(0, Math.abs(x) - 0.1), Math.max(0, Math.abs(y - 1.2) - 0.18), Math.max(0, Math.abs(z - 0.2) - 0.04)) - 0.055
  const box: Box = { min: [-0.22, 0.9, -0.2], max: [0.22, 1.84, 0.36] }
  return [{ surface: surfaceNet((x, y, z) => Math.min(head(x, y, z), pack(x, y, z)), box, 0.03), cloth: CLOTH.jacket, follow: () => ['chest', 'chest', 0] }]
}
