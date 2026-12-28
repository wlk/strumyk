import * as THREE from 'three'
import { add, clamp01, cross, dot, length, lerp, normalize, scale, smoothstep, sub, vec3, type Vec3 } from '../../core/math'

/*
 * Animals look along +x, y is up, +z is their right side. Bodies are tubes and thin sheets around joints, in metres.
 * Tubes run smoothly through their rings and melt into each other where they meet, as muscles do under a skin.
 */

export type Point = readonly [x: number, y: number, z?: number]
/** `gloss` 0..1; below 0 the coat consists of spines. */
export type Colour = readonly [r: number, g: number, b: number, gloss?: number]
/** Colour of a place on the resting body; `out` is where the surface looks. */
export type Paint = (at: Vec3, out: Vec3) => Colour
export type Measure = (at: Vec3, out: Vec3) => number

export interface Joint { readonly name: string; readonly parent: string | null; readonly at: Point }

/** Cross section of a tube: half width across, half height above the middle and below it. */
export interface Ring {
  readonly at: Point
  readonly wide: number
  readonly high: number
  readonly low?: number
  /** Narrower towards the top, 0..1, like a back along the spine. */
  readonly ridge?: number
}
/** From `at` on, the joint moves the tube. */
export interface Link { readonly joint: string; readonly at: Point }

interface Surface {
  readonly paint: Paint
  /** One joint, or several one after the other. */
  readonly skin: string | readonly Link[]
  /** How gradually one joint takes over from another, 0..0.5. */
  readonly soft?: number
}
export interface Tube extends Surface {
  readonly rings: readonly Ring[]
  readonly sides: number
  /** Direction of `wide`. */
  readonly across?: Point
  /** Rings to be filled in between two given ones. */
  readonly fine?: number
  /** Width of the seam where it melts into others, metres. Those with the same `part` stay apart. */
  readonly melt?: number
  readonly part?: string
  /** Length of the hair, metres. */
  readonly hair?: Measure
}

/** A row of a thin sheet from its front to its back edge, for wings, tails and ears. */
export interface Rib { readonly front: Point; readonly back: Point; /** Camber: rise in the middle. */ readonly rise?: number }
export interface Sheet extends Surface {
  readonly ribs: readonly Rib[]
  readonly columns: number
  /** Direction of `rise`; up if missing. */
  readonly bulge?: Point
  /** Counts feathers, so that the shader can draw the edges between them. */
  readonly feathers?: Measure
}

export interface Body {
  readonly joints: readonly Joint[]
  readonly tubes: readonly Tube[]
  readonly sheets?: readonly Sheet[]
  /** Hairs side by side on a metre. */
  readonly grain?: number
}

const toVec = ([x, y, z = 0]: Point): Vec3 => vec3(x, y, z)
const along = (a: Vec3, b: Vec3, t: number): Vec3 => vec3(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t))
const move = (from: Vec3, a: Vec3, much: number, b: Vec3, more: number): Vec3 =>
  vec3(from.x + a.x * much + b.x * more, from.y + a.y * much + b.y * more, from.z + a.z * much + b.z * more)

/** Smooth curve through four values, between the second and the third. */
const curve = (a: number, b: number, c: number, d: number, t: number): number =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))

interface FineRing { readonly centre: Vec3; readonly wide: number; readonly high: number; readonly low: number; readonly ridge: number; readonly wideAxis: Vec3; readonly highAxis: Vec3; /** Its largest radius. */ readonly reach: number }

const refine = ({ rings, across = [0, 0, 1], fine = 3 }: Tube): readonly FineRing[] => {
  const values = rings.map(({ at: [x, y, z = 0], wide, high, low = high, ridge = 0 }) => [x, y, z, wide, high, low, ridge] as const)
  const at = (n: number): (typeof values)[number] => values[Math.min(values.length - 1, Math.max(0, n))]!
  const rows = Array.from({ length: (rings.length - 1) * fine + 1 }, (_, i) => {
    const n = Math.min(rings.length - 2, Math.floor(i / fine))
    const t = i / fine - n
    return at(n).map((_, v) => curve(at(n - 1)[v]!, at(n)[v]!, at(n + 1)[v]!, at(n + 2)[v]!, t))
  })
  const centres = rows.map(([x, y, z]) => vec3(x!, y!, z!))
  const wanted = toVec(across)
  return rows.map(([, , , wide, high, low, ridge], n) => {
    const ahead = normalize(sub(centres[Math.min(rows.length - 1, n + 1)]!, centres[Math.max(0, n - 1)]!))
    const wideAxis = normalize(sub(wanted, scale(ahead, dot(wanted, ahead))))
    const least = 2e-4
    // For a body that points forward the high axis looks up.
    return { centre: centres[n]!, reach: Math.max(wide!, high!, low!), wide: Math.max(least, wide!), high: Math.max(least, high!), low: Math.max(least, low!), ridge: ridge!, wideAxis, highAxis: cross(wideAxis, ahead) }
  })
}

/** Share of every joint for each ring of a tube or rib of a sheet. */
type Shares = readonly (readonly [joint: number, share: number])[]
const sharesOf = (middles: readonly Vec3[], { skin, soft = 0.45 }: Surface, numberOf: (name: string) => number): readonly Shares[] => {
  if (typeof skin === 'string') return middles.map(() => [[numberOf(skin), 1]])
  const lengths = middles.reduce<readonly number[]>((sum, at, n) => (n === 0 ? [0] : [...sum, sum[n - 1]! + length(sub(at, middles[n - 1]!))]), [])
  const starts = skin.map(({ at }) => {
    const distances = middles.map((middle) => length(sub(middle, toVec(at))))
    return lengths[distances.indexOf(Math.min(...distances))]!
  })
  const end = lengths.at(-1)!
  const taken = (n: number, s: number): number => {
    if (n === 0) return 1
    if (n >= starts.length) return 0
    const band = Math.max(1e-5, soft * Math.min(starts[n]! - starts[n - 1]!, (starts[n + 1] ?? end) - starts[n]!))
    return smoothstep(starts[n]! - band, starts[n]! + band, s)
  }
  return lengths.map((s) => skin.map(({ joint }, n) => [numberOf(joint), taken(n, s) - taken(n + 1, s)] as const).filter(([, share]) => share > 1e-3)
    .sort((a, b) => b[1] - a[1]).slice(0, 4))
}

/** Grows while the parts are added; only this file sees it. */
class Skin {
  readonly position: number[] = []
  readonly out: number[] = []
  readonly coat: number[] = []
  readonly fur: number[] = []
  readonly joints: number[] = []
  readonly weights: number[] = []
  readonly index: number[] = []

  constructor(private readonly grain: number) {}

  get count(): number { return this.position.length / 3 }

  add(at: Vec3, facing: Vec3, [r, g, b, gloss = 0]: Colour, hair: number, shares: Shares): number {
    this.position.push(at.x, at.y, at.z)
    this.out.push(facing.x, facing.y, facing.z)
    this.coat.push(r, g, b, gloss)
    this.fur.push(hair, this.grain)
    for (let n = 0; n < 4; n++) {
      this.joints.push(shares[n]?.[0] ?? 0)
      this.weights.push(shares[n]?.[1] ?? 0)
    }
    return this.count - 1
  }
}

interface Grown { readonly rings: readonly FineRing[]; readonly melt: number; readonly part: string; readonly from: number; readonly to: number; readonly least: Vec3; readonly most: Vec3 }

const addTube = (tube: Tube, skin: Skin, numberOf: (name: string) => number): Grown => {
  const { sides, paint, hair = () => 0, melt = 0, part = '' } = tube
  const [rings, from] = [refine(tube), skin.count]
  const shares = sharesOf(rings.map(({ centre }) => centre), tube, numberOf)
  const put = (at: Vec3, facing: Vec3, n: number): number => skin.add(at, facing, paint(at, facing), hair(at, facing), shares[n]!)
  rings.forEach(({ centre, wide, high, low, ridge, wideAxis, highAxis }, n) => {
    for (let s = 0; s < sides; s++) {
      const angle = (s / sides) * Math.PI * 2
      const [c, h] = [Math.cos(angle), Math.sin(angle)]
      const [u, v] = [c * wide * (1 - ridge * Math.max(0, h)), h * (h > 0 ? high : low)]
      put(move(centre, wideAxis, u, highAxis, v), normalize(move(vec3(0, 0, 0), wideAxis, c / wide, highAxis, h / (h > 0 ? high : low))), n)
    }
  })
  for (let n = 1; n < rings.length; n++) for (let s = 0; s < sides; s++) {
    const [a, b, t] = [from + (n - 1) * sides, from + n * sides, (s + 1) % sides]
    skin.index.push(a + s, b + s, a + t, a + t, b + s, b + t)
  }
  const last = rings.length - 1
  for (const [n, next, start] of [[0, 1, from], [last, last - 1, from + last * sides]] as const) {
    const pole = put(rings[n]!.centre, normalize(sub(rings[n]!.centre, rings[next]!.centre)), n)
    for (let s = 0; s < sides; s++) skin.index.push(...(n === last ? [start + ((s + 1) % sides), start + s, pole] : [start + s, start + ((s + 1) % sides), pole]))
  }
  const bound = (pick: (...values: number[]) => number, sign: number): Vec3 => {
    const reach = ({ wide, high, low }: FineRing): number => sign * Math.max(wide, high, low)
    return vec3(pick(...rings.map((r) => r.centre.x + reach(r))), pick(...rings.map((r) => r.centre.y + reach(r))), pick(...rings.map((r) => r.centre.z + reach(r))))
  }
  return { rings, melt, part, from, to: skin.count, least: bound(Math.min, -1), most: bound(Math.max, 1) }
}

/** Roughly how far a place is from the surface between two rings; below 0 inside. Called a million times, so it creates nothing. */
const distanceBetween = (a: FineRing, b: FineRing, x: number, y: number, z: number, limit: number): number => {
  const ca = a.centre, cb = b.centre, wa = a.wideAxis, wb = b.wideAxis, ha = a.highAxis, hb = b.highAxis
  const wx = cb.x - ca.x, wy = cb.y - ca.y, wz = cb.z - ca.z, px = x - ca.x, py = y - ca.y, pz = z - ca.z
  const t = clamp01((px * wx + py * wy + pz * wz) / Math.max(1e-9, wx * wx + wy * wy + wz * wz))
  const ox = px - wx * t, oy = py - wy * t, oz = pz - wz * t
  const far = ox * ox + oy * oy + oz * oz
  // Too far away to be the nearest: skip the exact part.
  if (Math.sqrt(far) - Math.max(a.reach, b.reach) > limit) return Infinity
  const u = ox * lerp(wa.x, wb.x, t) + oy * lerp(wa.y, wb.y, t) + oz * lerp(wa.z, wb.z, t)
  const v = ox * lerp(ha.x, hb.x, t) + oy * lerp(ha.y, hb.y, t) + oz * lerp(ha.z, hb.z, t)
  const wide = lerp(a.wide, b.wide, t), high = v > 0 ? lerp(a.high, b.high, t) : lerp(a.low, b.low, t), small = Math.min(wide, high)
  const size = Math.sqrt((u / wide) ** 2 + (v / high) ** 2 + Math.max(0, far - u * u - v * v) / (small * small))
  return size < 1e-3 ? -small : ((size - 1) * Math.sqrt(far)) / size
}

/** The ring behind the nearest piece of a tube, or 0 if all of it is further away than `limit`. */
const nearestPiece = (rings: readonly FineRing[], { x, y, z }: Vec3, limit: number): number => {
  let [nearest, piece] = [limit, 0]
  for (let n = 1; n < rings.length; n++) {
    const d = distanceBetween(rings[n - 1]!, rings[n]!, x, y, z, nearest)
    if (d < nearest) [nearest, piece] = [d, n]
  }
  return piece
}

const PROBE = 1e-3
/** Bodies as small as those of frogs have finer creases: at most this part of the seam. */
const PROBE_SHARE = 0.25
/** Fills the crease between two tubes: near it, both surfaces move out to a common one. */
const melt = (grown: readonly Grown[], { position, out }: Skin): void => {
  const isNear = ({ least, most }: Grown, { x, y, z }: Vec3, k: number): boolean =>
    x > least.x - k && x < most.x + k && y > least.y - k && y < most.y + k && z > least.z - k && z < most.z + k
  const moved = grown.flatMap((own) => Array.from({ length: own.to - own.from }, (_, n) => {
    const i = (own.from + n) * 3
    const [at, facing] = [vec3(position[i]!, position[i + 1]!, position[i + 2]!), vec3(out[i]!, out[i + 1]!, out[i + 2]!)]
    return grown.reduce((sum, other) => {
      const k = Math.min(own.melt, other.melt)
      if (k <= 0 || other === own || (own.part !== '' && other.part === own.part) || !isNear(other, at, k)) return sum
      const piece = nearestPiece(other.rings, at, k)
      if (piece === 0) return sum
      const distance = (x: number, y: number, z: number): number => {
        let least = Infinity
        for (let n = Math.max(1, piece - 1); n <= Math.min(other.rings.length - 1, piece + 1); n++) least = Math.min(least, distanceBetween(other.rings[n - 1]!, other.rings[n]!, x, y, z, least))
        return least
      }
      const d = distance(at.x, at.y, at.z)
      if (Math.abs(d) >= k) return sum
      const probe = Math.min(PROBE, k * PROBE_SHARE)
      const slope = (x: number, y: number, z: number): number => (distance(at.x + x, at.y + y, at.z + z) - d) / probe
      const h = 0.5 + (0.5 * d) / k
      const way = along(vec3(slope(probe, 0, 0), slope(0, probe, 0), slope(0, 0, probe)), facing, h)
      const steep = Math.max(0.35, length(way))
      return add(sum, scale(way, (k * h * (1 - h)) / (steep * steep)))
    }, at)
  }))
  // Tubes come first, so the places are in the same order.
  moved.forEach(({ x, y, z }, n) => { [position[n * 3], position[n * 3 + 1], position[n * 3 + 2]] = [x, y, z] })
}

const addSheet = (sheet: Sheet, skin: Skin, numberOf: (name: string) => number): void => {
  const { ribs, columns, paint, bulge = [0, 1, 0], feathers } = sheet
  const [from, rise] = [skin.count, toVec(bulge)]
  const shares = sharesOf(ribs.map(({ front, back }) => along(toVec(front), toVec(back), 0.5)), sheet, numberOf)
  ribs.forEach((rib, n) => {
    for (let c = 0; c <= columns; c++) {
      const t = c / columns
      const at = add(along(toVec(rib.front), toVec(rib.back), t), scale(rise, (rib.rise ?? 0) * Math.sin(Math.PI * t)))
      // Feathers have no hair: below 0 the number tells the shader where between two of them this is.
      skin.add(at, rise, paint(at, rise), feathers ? -1 - feathers(at, rise) : 0, shares[n]!)
    }
  })
  for (let n = 1; n < ribs.length; n++) for (let c = 0; c < columns; c++) {
    const [a, b] = [from + (n - 1) * (columns + 1) + c, from + n * (columns + 1) + c]
    skin.index.push(a, a + 1, b, a + 1, b + 1, b)
  }
}

/** Geometry with joints; `aCoat` has the colours, `aFur` the length of the hair and how fine it is. Every instance is one layer of fur. */
export const buildBody = ({ joints, tubes, sheets = [], grain = 400 }: Body): THREE.InstancedBufferGeometry => {
  const numbers = new Map(joints.map(({ name }, n) => [name, n]))
  const numberOf = (name: string): number => {
    const n = numbers.get(name)
    if (n === undefined) throw new Error(`Unknown joint: ${name}`)
    return n
  }
  const skin = new Skin(grain)
  melt(tubes.map((tube) => addTube(tube, skin, numberOf)), skin)
  for (const sheet of sheets) addSheet(sheet, skin, numberOf)
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.instanceCount = 1
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(skin.position, 3))
  geometry.setAttribute('aCoat', new THREE.Float32BufferAttribute(skin.coat, 4))
  geometry.setAttribute('aFur', new THREE.Float32BufferAttribute(skin.fur, 2))
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skin.joints, 4))
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skin.weights, 4))
  geometry.setIndex(skin.index)
  geometry.computeVertexNormals()
  return geometry
}

/** The same thing on the other side. */
export const mirrored = (point: Point): Point => [point[0], point[1], -(point[2] ?? 0)]

/** Something round: eyes, noses; with `melt` also cheeks and brows. `stretch` makes it longer along x, higher and wider. */
export const ball = (at: Point, radius: number, joint: string, paint: Paint, { sides = 10, stretch = [1, 1, 1], ...more }: { readonly sides?: number; readonly stretch?: readonly [number, number, number] } & Partial<Pick<Tube, 'melt' | 'part' | 'hair'>> = {}): Tube => ({
  sides, paint, skin: joint, fine: 2, ...more,
  rings: [-0.98, -0.75, -0.35, 0.15, 0.6, 0.88, 0.99].map((t) => ({
    at: [at[0] + t * radius * stretch[0], at[1], at[2] ?? 0] as const, wide: radius * stretch[2] * Math.sqrt(1 - t * t), high: radius * stretch[1] * Math.sqrt(1 - t * t),
  })),
})
