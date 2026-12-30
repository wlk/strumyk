import * as THREE from 'three'
import { add, clamp, cross, lerp, normalize, quatFromYaw, quatMultiply, rotate, scale, smoothstep, vec3, type Quat, type Vec3 } from '../core/math'
import { between, createRandom, type Random } from '../core/random'
import { FEEDER, TRAY } from '../world/feeder'
import { placeIn } from '../world/site'
import { terrainHeight } from '../world/terrain'
import { geometryOf } from './geometry'
import { float } from './glsl'
import { GLSL_NOISE, patchMaterial } from './shaderKit'

/**
 * What lies in the tray of the feeder: hay, and maize cobs at one end of it. Only a picture. Hay is a heap of single stalks over a dark core: the
 * core alone looks like a loaf of bread, and stalks alone like a bird's nest. Metres in the axes of the feeder, colours are linear.
 */
const HEAP = { low: 0.09, high: 0.27, lumps: 0.05, edge: 0.03 } as const
/** Corners of the core along and across the tray. */
const CORE = { along: 26, across: 12 } as const
const STALK = { parts: 6, long: [0.14, 0.42], wide: 0.0028, bends: { heap: 4, ground: 1.6 }, lift: [0.002, 0.035], arch: 0.035 } as const
/** In the tray, and how many of them fell to the ground around it, up to so far away. */
const STALKS = { heap: 1700, ground: 260, around: 0.75 } as const
/** With fewer stalks than this share of them the core shows. */
const FEWEST = 0.3
const COB = { long: [0.15, 0.2], r: 0.023, rings: 9, around: 10, husks: 4 } as const
/** Where the cobs lie, from the middle of the tray toward one end, and how many of them fell out. */
const COBS = { heap: 15, from: 0.18, to: 0.72, across: 0.26, ground: 4 } as const
const COLOURS = { straw: [[0.44, 0.35, 0.17], [0.31, 0.265, 0.125], [0.36, 0.265, 0.135], [0.215, 0.21, 0.095]], core: [0.085, 0.066, 0.03], maize: [0.78, 0.53, 0.075], husk: [0.46, 0.39, 0.22] } as const
type Colour = readonly [number, number, number]

/** What a corner belongs to, for the shader. Outside of the roof there is snow and rain. */
const KIND = { hay: 0, cob: 1, hayOutside: 2, cobOutside: 3 } as const

interface Corner { readonly at: Vec3; readonly normal: Vec3; readonly colour: Colour; readonly kind: number; readonly u: number; readonly v: number; /** How much of the sky it sees, 0..1. */ readonly open: number }

/** Collects strips and sheets of corners for one mesh. */
class Sheets {
  private readonly position: number[] = []
  private readonly normal: number[] = []
  private readonly tint: number[] = []
  private readonly feed: number[] = []
  private readonly index: number[] = []

  /** Rows of equally many corners, joined to each other. */
  add(rows: readonly (readonly Corner[])[]): void {
    const [first, wide] = [this.position.length / 3, rows[0]!.length]
    for (const { at, normal, colour, kind, u, v, open } of rows.flat()) {
      this.position.push(at.x, at.y, at.z)
      this.normal.push(normal.x, normal.y, normal.z)
      this.tint.push(...colour)
      this.feed.push(kind, u, v, open)
    }
    for (let i = 1; i < rows.length; i++) for (let k = 1; k < wide; k++) {
      const [a, b, c, d] = [first + (i - 1) * wide + k - 1, first + (i - 1) * wide + k, first + i * wide + k - 1, first + i * wide + k]
      this.index.push(a, c, b, b, c, d)
    }
  }

  get geometry(): THREE.BufferGeometry { return geometryOf({ position: [this.position, 3], normal: [this.normal, 3], aTint: [this.tint, 3], aFeed: [this.feed, 4] }, this.index) }
}

/** Lumps of the heap: smooth, and different at every place. */
const lumpsAt = (a: number, b: number): number => Math.sin(a * 7.3 + 1.1) * Math.cos(b * 9.1 + a * 2.7) * 0.6 + Math.sin(a * 15.7 + b * 12.3) * 0.4

/** The surface of the hay above the floor of the tray. It is highest in the middle, and somebody has been eating at one side. */
const heapAt = (a: number, b: number): number => {
  const [along, across] = [clamp(Math.abs(a) / TRAY.halfA, 0, 1), clamp(Math.abs(b) / TRAY.halfB, 0, 1)]
  const share = (1 - along ** 2.8) * (1 - across ** 2.4)
  const eaten = 0.45 * Math.exp(-(((a + 0.34) / 0.22) ** 2) - ((b - 0.3) / 0.2) ** 2)
  return HEAP.low + HEAP.high * share * (1 - eaten) + HEAP.lumps * lumpsAt(a, b) * Math.min(1, share * 3)
}

const LEVEL = terrainHeight(FEEDER.x, FEEDER.z)
/** From the axes of the feeder, `up` metres above the ground in its middle, to the world. */
const inWorld = (a: number, b: number, up: number): Vec3 => { const [x, z] = placeIn(FEEDER, a, b); return vec3(x, LEVEL + up, z) }
const turnedToWorld = (a: number, up: number, b: number): Vec3 => { const [x, z] = placeIn({ x: 0, z: 0, yaw: FEEDER.yaw }, a, b); return vec3(x, up, z) }
const slopeOfHeap = (a: number, b: number): Vec3 => {
  const reach = 0.03
  return normalize(turnedToWorld((heapAt(a - reach, b) - heapAt(a + reach, b)) / (2 * reach), 1, (heapAt(a, b - reach) - heapAt(a, b + reach)) / (2 * reach)))
}

const core = (): readonly (readonly Corner[])[] => Array.from({ length: CORE.along + 1 }, (_, i) => Array.from({ length: CORE.across + 1 }, (__, k) => {
  const [a, b] = [((i / CORE.along) * 2 - 1) * (TRAY.halfA - HEAP.edge), ((k / CORE.across) * 2 - 1) * (TRAY.halfB - HEAP.edge)]
  return { at: inWorld(a, b, TRAY.floor + heapAt(a, b) - 0.012), normal: slopeOfHeap(a, b), colour: COLOURS.core, kind: KIND.hay, u: a * 9, v: b * 9, open: 0.5 }
}))

/** Where a stalk goes on: over the heap, over the rim, and from there it hangs down. */
const surfaceAt = (a: number, b: number): number => {
  const inside = Math.abs(a) < TRAY.halfA - HEAP.edge && Math.abs(b) < TRAY.halfB - HEAP.edge
  return inside ? TRAY.floor + heapAt(a, b) : TRAY.rim + 0.006
}
const OUTER = { a: TRAY.halfA + 0.07, b: TRAY.halfB + 0.08 } as const

interface Stalk { readonly points: readonly Vec3[]; readonly up: readonly Vec3[]; readonly isOutside: boolean }

const stalkOnHeap = (random: Random): Stalk => {
  const [long, turn, lift, arch] = [between(random, ...STALK.long), between(random, -STALK.bends.heap, STALK.bends.heap), between(random, ...STALK.lift), random() * STALK.arch]
  let [a, b, yaw, up] = [between(random, -0.96, 0.96) * TRAY.halfA, between(random, -0.96, 0.96) * TRAY.halfB, random() * Math.PI * 2, 0]
  let isHanging = false
  const [points, normals]: [Vec3[], Vec3[]] = [[], []]
  for (let n = 0; n <= STALK.parts; n++) {
    if (!isHanging) up = surfaceAt(a, b) + lift + arch * Math.sin((n / STALK.parts) * Math.PI)
    points.push(inWorld(a, b, up))
    normals.push(isHanging ? turnedToWorld(a / OUTER.a, 0.5, b / OUTER.b) : slopeOfHeap(a, b))
    const step = long / STALK.parts
    yaw += turn * step
    isHanging = isHanging || Math.abs(a) > OUTER.a || Math.abs(b) > OUTER.b
    if (isHanging) up -= step * 0.96
    a += Math.cos(yaw) * step * (isHanging ? 0.12 : 1)
    b += Math.sin(yaw) * step * (isHanging ? 0.12 : 1)
  }
  return { points, up: normals, isOutside: false }
}

/** A place on the ground around the tray, closer to it more often than further away. */
const besideTray = (random: Random): readonly [a: number, b: number] => {
  const [angle, out] = [random() * Math.PI * 2, 0.1 + random() ** 1.6 * STALKS.around]
  return [Math.cos(angle) * (TRAY.halfA + out), Math.sin(angle) * (TRAY.halfB + out)]
}

const stalkOnGround = (random: Random): Stalk => {
  const [long, turn, start] = [between(random, ...STALK.long), between(random, -STALK.bends.ground, STALK.bends.ground), random() * Math.PI * 2]
  let [[a, b], yaw] = [besideTray(random), start]
  const points = Array.from({ length: STALK.parts + 1 }, (_, n) => {
    const { x, z } = inWorld(a, b, 0)
    yaw += (turn * long) / STALK.parts
    a += (Math.cos(yaw) * long) / STALK.parts
    b += (Math.sin(yaw) * long) / STALK.parts
    return vec3(x, terrainHeight(x, z) + 0.012 + 0.012 * Math.sin((n / STALK.parts) * Math.PI), z)
  })
  return { points, up: points.map(() => vec3(0, 1, 0)), isOutside: true }
}

const stripOf = ({ points, up, isOutside }: Stalk, wide: number, random: Random): readonly (readonly Corner[])[] => {
  const straw = COLOURS.straw[Math.floor(random() * COLOURS.straw.length)]!
  const [bright, tilt, open] = [between(random, 0.75, 1.25), vec3(between(random, -0.5, 0.5), 0, between(random, -0.5, 0.5)), between(random, 0.7, 1)]
  const colour: Colour = [straw[0] * bright, straw[1] * bright, straw[2] * bright]
  return points.map((at, n) => {
    const t = n / (points.length - 1)
    const [before, after] = [points[Math.max(0, n - 1)]!, points[Math.min(points.length - 1, n + 1)]!]
    const along = normalize(vec3(after.x - before.x, after.y - before.y, after.z - before.z))
    const normal = normalize(add(up[n]!, tilt))
    const side = scale(normalize(cross(along, normal)), wide * (1 - 0.75 * Math.abs(2 * t - 1) ** 3))
    return [-1, 1].map((s) => ({ at: add(at, scale(side, s)), normal, colour, kind: isOutside ? KIND.hayOutside : KIND.hay, u: s, v: t * 9, open }))
  })
}

/** A cob lies along its own x axis, with the husks bent back at its thicker end. */
const addCob = (sheets: Sheets, at: Vec3, turn: Quat, kind: number, open: number, random: Random): void => {
  const [long, bright] = [between(random, ...COB.long), between(random, 0.8, 1.15)]
  const maize = COLOURS.maize.map((v, n) => v * bright * (n === 2 ? between(random, 0.6, 1.6) : 1)) as unknown as Colour
  const placed = (x: number, y: number, z: number): Vec3 => add(at, rotate(turn, vec3(x, y, z)))
  sheets.add(Array.from({ length: COB.rings + 1 }, (_, i) => {
    const t = i / COB.rings
    const r = COB.r * lerp(0.55, 1, smoothstep(0, 0.14, t)) * (1 - 0.82 * Math.max(0, (t - 0.5) / 0.5) ** 2.4)
    return Array.from({ length: COB.around + 1 }, (__, k): Corner => {
      const angle = (k / COB.around) * Math.PI * 2
      const out = vec3(0, Math.cos(angle), Math.sin(angle))
      return { at: placed((t - 0.45) * long, out.y * r, out.z * r), normal: rotate(turn, out), colour: maize, kind, u: k / COB.around, v: t, open: open * lerp(0.55, 1, 0.5 + 0.5 * out.y) }
    })
  }))
  for (let n = 0; n < COB.husks; n++) {
    const [angle, back, spread] = [(n / COB.husks) * Math.PI * 2 + random(), between(random, 0.07, 0.13), between(random, 0.03, 0.075)]
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    sheets.add([0, 0.35, 0.7, 1].map((t) => {
      const [x, out, half] = [-0.42 * long - back * t, COB.r * 0.55 + spread * Math.sin(t * 1.8), 0.013 * Math.sin(Math.PI * (0.25 + 0.72 * t))]
      return [-1, 1].map((side): Corner => ({
        at: placed(x, Math.max(-COB.r, cos * out) - side * sin * half, sin * out + side * cos * half), normal: rotate(turn, vec3(0.2, Math.abs(cos) + 0.4, sin)), colour: COLOURS.husk, kind: kind - KIND.cob, u: side, v: t * 4, open,
      }))
    }))
  }
}

/** So deep are stalks and cobs on the ground below the snow of the winter, metres. */
const BURIED = 0.07
/** What fell to the ground sinks in when it snows, and its shadow with it. */
const SINK = `transformed.y -= ${float(BURIED)} * step(1.5, aFeed.x) * smoothstep(0.3, 0.7, uSnow);`

const createMaterial = (): THREE.MeshStandardMaterial => patchMaterial(new THREE.MeshStandardMaterial({ metalness: 0, side: THREE.DoubleSide }), 'fodder', {
  vertexHead: 'attribute vec3 aTint; attribute vec4 aFeed; varying vec3 vTint; varying vec4 vFeed; uniform float uSnow;',
  vertexLocal: `vTint = aTint; vFeed = aFeed; ${SINK}`,
  fragmentHead: `varying vec3 vTint; varying vec4 vFeed; uniform float uWet, uSnow;\n${GLSL_NOISE}`,
  // vFeed: what it is, across and along it, and how much of the sky it sees.
  surface: /* glsl */ `
    float outside = step(1.5, vFeed.x), isCob = step(0.5, vFeed.x - 2.0 * outside);
    vec3 color = vTint * (0.72 + 0.56 * vnoise(vFeed.yz * vec2(1.7, 2.3) + vTint.xy * 90.0));
    // Sixteen rows of grains, which cannot be told apart from further away.
    vec2 q = vec2(vFeed.y * 16.0, vFeed.z * 34.0);
    vec2 grain = abs(fract(q) - 0.5);
    float seams = smoothstep(0.28, 0.5, max(grain.x, grain.y)) * (1.0 - smoothstep(0.3, 0.9, max(fwidth(q.x), fwidth(q.y))));
    color = mix(color, vTint * (0.85 + 0.3 * hash12(floor(q))) * (1.0 - 0.62 * seams), isCob);
    float snow = outside * smoothstep(0.25, 0.6, uSnow + (vnoise(vWorldPos.xz * 30.0) - 0.5) * 0.3);
    color *= 1.0 - 0.35 * uWet * outside;
    sAlbedo = mix(color, vec3(0.83, 0.86, 0.91), snow);
    sRough = mix(0.9, 0.45, isCob);
    // Stalks have no lower side: whichever is seen gets the light of the heap.
    sNormal = normalize(vWorldN) * mix(1.0, gl_FrontFacing ? 1.0 : -1.0, isCob);
    sOcclusion = vFeed.w;`,
})

const createDepthMaterial = (): THREE.MeshDepthMaterial =>
  patchMaterial(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), 'fodder-depth', { vertexHead: 'attribute vec4 aFeed; uniform float uSnow;', vertexLocal: SINK })

/** `lush`: the share of the stalks that is drawn, 0..1. Fewer of them are wider. */
export const createFodder = (lush: number, seed = 71): THREE.Mesh => {
  const [random, sheets, share] = [createRandom(seed), new Sheets(), clamp(lush, FEWEST, 1)]
  const wide = (): number => (STALK.wide * between(random, 0.7, 1.4)) / Math.sqrt(share)
  sheets.add(core())
  for (let n = 0; n < STALKS.heap * share; n++) sheets.add(stripOf(stalkOnHeap(random), wide(), random))
  for (let n = 0; n < STALKS.ground * share; n++) sheets.add(stripOf(stalkOnGround(random), wide(), random))
  for (let n = 0; n < COBS.heap; n++) {
    const [a, b] = [between(random, COBS.from, COBS.to), between(random, -COBS.across, COBS.across)]
    const lean: Quat = { x: 0, y: 0, z: Math.sin(between(random, -0.2, 0.2)), w: 1 }
    addCob(sheets, inWorld(a, b, TRAY.floor + heapAt(a, b) + COB.r * between(random, 0.2, 1.5)), quatMultiply(quatFromYaw(random() * Math.PI * 2), lean), KIND.cob, 0.9, random)
  }
  for (let n = 0; n < COBS.ground; n++) {
    const { x, z } = inWorld(...besideTray(random), 0)
    addCob(sheets, vec3(x, terrainHeight(x, z) + COB.r, z), quatFromYaw(random() * Math.PI * 2), KIND.cobOutside, 1, random)
  }
  const mesh = new THREE.Mesh(sheets.geometry, createMaterial())
  mesh.customDepthMaterial = createDepthMaterial()
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}
