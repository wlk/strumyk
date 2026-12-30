import * as THREE from 'three'
import { clamp, lerp } from '../../core/math'
import type { Colour } from '../animals/shells'
import type { Figure, Rib, Ring, WingPaint } from './figures'

/** Sides of a body, and places from the front to the back edge of a wing. */
const SIDES = 8
const CHORD = [0, 0.25, 0.5, 0.75, 1] as const
/** Where the wing ends and its long feathers begin to stand apart, as a share of the way to the tip. */
const SPLIT = 0.72
/** Long feathers: how far they are spread, radians ahead of the wing and behind it, their length and how much of the gap they fill. */
const FINGERS = { ahead: 0.4, behind: -0.7, length: 0.29, fills: 0.8, knee: 0.7, tip: 0.4 } as const
/** Wings and tail begin so high above the middle of the body, in parts of its radius. */
const SHOULDER = 0.45
const LEGS = { radius: 0.013, sides: 3 } as const

interface Corner { readonly x: number; readonly y: number; readonly z: number; readonly normal: readonly [number, number, number]; readonly wing: number; readonly top: Colour; readonly below: Colour }

/** Collects triangles. It belongs to one geometry and is thrown away with it. */
class Sheets {
  private readonly corners: Corner[] = []

  triangle(a: Corner, b: Corner, c: Corner): void { this.corners.push(a, b, c) }
  /** Between two edges: a next to c, b next to d. */
  quad(a: Corner, b: Corner, c: Corner, d: Corner): void {
    this.triangle(a, b, d)
    this.triangle(a, d, c)
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry()
    const attribute = (name: string, size: number, of: (corner: Corner) => Colour | readonly number[]): void => {
      // A colour may have a fourth number, its gloss, which nobody sees in the sky.
      geometry.setAttribute(name, new THREE.Float32BufferAttribute(this.corners.flatMap((corner) => of(corner).slice(0, size) as number[]), size))
    }
    attribute('position', 3, ({ x, y, z }) => [x, y, z])
    attribute('normal', 3, ({ normal }) => normal)
    attribute('aWing', 1, ({ wing }) => [wing])
    attribute('aTop', 3, ({ top }) => top)
    attribute('aBelow', 3, ({ below }) => below)
    return geometry
  }
}

/** A round body from ring to ring. It looks along -z. */
const tube = (sheets: Sheets, rings: readonly Ring[], coat: Figure['coat'], sides: number): void => {
  const cornerAt = (n: number, side: number): Corner => {
    const [ahead, radius, up = 0] = rings[n]!
    const [before, after] = [rings[Math.max(0, n - 1)]!, rings[Math.min(rings.length - 1, n + 1)]!]
    const angle = (side / sides) * 2 * Math.PI
    const [across, high] = [Math.cos(angle), Math.sin(angle)]
    const slope = clamp((after[1] - before[1]) / Math.max(1e-4, after[0] - before[0]), -3, 3)
    const length = Math.hypot(1, slope)
    const colour = coat(ahead, high)
    return { x: across * radius, y: up + high * radius, z: -ahead, normal: [across / length, high / length, slope / length], wing: 0, top: colour, below: colour }
  }
  for (let n = 0; n < rings.length - 1; n++) for (let side = 0; side < sides; side++) sheets.quad(cornerAt(n, side), cornerAt(n + 1, side), cornerAt(n, side + 1), cornerAt(n + 1, side + 1))
}

const ribAt = (ribs: readonly Rib[], out: number): Rib => {
  const n = Math.max(1, ribs.findIndex(([at]) => at >= out))
  const [a, b] = [ribs[n - 1]!, ribs[n]!]
  const t = clamp((out - a[0]) / (b[0] - a[0]), 0, 1)
  return [out, lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
}

/** One wing, spread out flat: the shader bends it. `half`: from the middle of the body to the tip. */
const wing = (sheets: Sheets, { wing: ribs, fingers, wings }: Figure, half: number, side: 1 | -1, y: number): void => {
  const corner = (out: number, ahead: number, back: number): Corner => {
    const colours = (paint: WingPaint): Colour => paint(out, back)
    return { x: side * out * half, y, z: -ahead, normal: [0, 1, 0], wing: side * out, top: colours(wings.top), below: colours(wings.below) }
  }
  /** The upper side is the front of every sheet, on both sides of the body. */
  const sheet = (a: Corner, b: Corner, c: Corner, d: Corner): void => (side > 0 ? sheets.quad(a, c, b, d) : sheets.quad(a, b, c, d))
  const rows = fingers === 0 ? ribs : [...ribs.filter(([out]) => out < SPLIT), ribAt(ribs, SPLIT)]
  rows.slice(1).forEach((far, n) => {
    const near = rows[n]!
    const at = ([out, front, back]: Rib, k: number): Corner => corner(out, lerp(front, back, CHORD[k]!), CHORD[k]!)
    for (let k = 0; k < CHORD.length - 1; k++) sheet(at(near, k), at(far, k), at(near, k + 1), at(far, k + 1))
  })
  const [, front, back] = rows.at(-1)!
  for (let n = 0; n < fingers; n++) {
    const share = n / (fingers - 1)
    const angle = lerp(FINGERS.ahead, FINGERS.behind, share)
    const [middle, width] = [lerp(front, back, (n + 0.5) / fingers), ((front - back) / fingers) * FINGERS.fills]
    // The ones in the middle are the longest.
    const length = FINGERS.length * half * (1 - 0.35 * Math.abs(share - 0.3))
    const edge = (along: number, wide: number, to: 1 | -1): Corner => {
      const [outward, ahead] = [Math.cos(angle) * along * length, Math.sin(angle) * along * length]
      return corner(SPLIT + outward / half, middle + ahead + (to * width * wide) / 2, share)
    }
    sheet(edge(-0.05, 1.25, 1), edge(FINGERS.knee, 1, 1), edge(-0.05, 1.25, -1), edge(FINGERS.knee, 1, -1))
    sheet(edge(FINGERS.knee, 1, 1), edge(1, FINGERS.tip, 1), edge(FINGERS.knee, 1, -1), edge(1, FINGERS.tip, -1))
  }
}

/** The tail lies flat. Its outline may have a fork. */
const tail = (sheets: Sheets, { tail: outline, tails, body }: Figure, y: number): void => {
  const root = body[1]![0]
  for (const side of [1, -1] as const) {
    const contour = [new THREE.Vector2(0, 0), ...outline.map(([behind, aside]) => new THREE.Vector2(aside, behind))]
    const corners = contour.map(({ x: aside, y: behind }): Corner => {
      const colour = tails(behind)
      return { x: side * aside, y, z: behind - root, normal: [0, 1, 0], wing: 0, top: colour, below: colour }
    })
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, []) as [number, number, number][]) sheets.triangle(corners[a]!, corners[b]!, corners[c]!)
  }
}

/** The body, the tail and the wings of a bird, spread out flat. `span`: from tip to tip, metres. */
export const figureGeometry = (figure: Figure, span: number): THREE.BufferGeometry => {
  const sheets = new Sheets()
  const { body, coat, legs } = figure
  tube(sheets, body, coat, SIDES)
  const shoulder = SHOULDER * Math.max(...body.map(([, radius]) => radius))
  for (const side of [1, -1] as const) wing(sheets, figure, span / 2, side, shoulder)
  tail(sheets, figure, shoulder * 0.4)
  if (legs) tube(sheets, [[legs.to, 0.002], [legs.to + 0.08, LEGS.radius * 1.3], [legs.to + 0.1, LEGS.radius], [legs.from, LEGS.radius]], () => legs.colour, LEGS.sides)
  return sheets.build()
}
