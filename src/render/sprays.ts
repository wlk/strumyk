import * as THREE from 'three'
import { LEAF_ATLAS } from '../config/leafAtlas'
import { between, createRandom, pick, type Random } from '../core/random'

/** Which photo leaves go on twigs: hanging beech leaves, not the grey ones from the ground. */
const SPRAY_LEAVES = [0, 1, 2, 4, 5] as const
const { cell: CELL, columns: COLUMNS } = LEAF_ATLAS
/** Different leaves, each with a number of its own in green. */
export const TONES = 12
/** Pixels of one picture. */
const SIZE = 512

/**
 * What a twig with leaves looks like, in shares of the picture. Leaves of beech, hornbeam, hazel and lime sit left and right of the
 * twig in turns, and so do the side twigs: all of them lie in one plane, and hardly any leaf covers another one.
 */
interface SprayPlan {
  readonly sides: number
  /** Length of the lowest side twigs. */
  readonly reach: number
  readonly leaf: readonly [number, number]
  /** Way from one leaf to the next. */
  readonly every: number
}
const CROWN: SprayPlan = { sides: 9, reach: 0.44, leaf: [0.105, 0.145], every: 0.066 }
/** Young trees and bushes are close to the eyes: these pictures show a smaller piece of twig, so the leaves are larger in them. */
const YOUNG: SprayPlan = { sides: 4, reach: 0.34, leaf: [0.17, 0.225], every: 0.115 }
type Draw = (context: OffscreenCanvasRenderingContext2D, tones: readonly OffscreenCanvas[], random: Random) => void
const spray = (plan: SprayPlan): Draw => (context, tones, random) => drawSpray(context, tones, plan, random)
/** One picture beside the other. New ones go to the end: they share one sequence of random numbers. */
const PICTURES: readonly Draw[] = [spray(CROWN), spray(CROWN), spray(YOUNG), spray(YOUNG), (...on) => drawNeedles(...on), (...on) => drawTrefoils(...on)]
export const SPRAYS = { all: PICTURES.length, crown: [0, 1], young: [2, 3], needles: [4], trefoils: [5] } as const

/** Red holds the brightness of the photographed leaf and green its number: the shader adds the colour of the season. */
const makeTones = (leaves: ImageBitmap): readonly OffscreenCanvas[] => Array.from({ length: TONES }, (_, n) => {
  const tile = new OffscreenCanvas(CELL, CELL)
  const c = tile.getContext('2d', { willReadFrequently: true })
  if (!c) throw new Error('2D canvas is not available')
  const cell = SPRAY_LEAVES[n % SPRAY_LEAVES.length]!
  c.drawImage(leaves, (cell % COLUMNS) * CELL, Math.floor(cell / COLUMNS) * CELL, CELL, CELL, 0, 0, CELL, CELL)
  const image = c.getImageData(0, 0, CELL, CELL)
  const d = image.data
  const brightness = (i: number): number => d[i]! * 0.4 + d[i + 1]! * 0.5 + d[i + 2]! * 0.1
  let mean = 0
  for (let i = 0; i < d.length; i += 4) mean += brightness(i)
  mean /= d.length / 4
  for (let i = 0; i < d.length; i += 4) {
    const [x, y] = [((i / 4) % CELL) / CELL, ((i / 4 / CELL) | 0) / CELL]
    const vein = Math.abs(x - 0.5) < 0.012 ? -20 : Math.sin((y * 1.4 + Math.abs(x - 0.5)) * 60) * 7
    d[i] = 128 + (brightness(i) - mean) * 0.9 + vein
    d[i + 1] = Math.floor((n / (TONES - 1)) * 255)
    d[i + 2] = 0
  }
  c.putImageData(image, 0, 0)
  return tile
})

type Point = readonly [x: number, y: number]
interface Shoot { readonly from: Point; /** Clockwise from straight up, radians. */ readonly angle: number; readonly length: number; readonly bend: number }

const along = ({ from: [x, y], angle, length, bend }: Shoot, t: number): { readonly at: Point; readonly angle: number } => {
  const middle = angle + bend * t * 0.5
  return { at: [x + Math.sin(middle) * length * t, y - Math.cos(middle) * length * t], angle: angle + bend * t }
}

const drawShoot = (context: OffscreenCanvasRenderingContext2D, shoot: Shoot, width: number): void => {
  // Blue marks wood.
  context.strokeStyle = 'rgb(46,20,255)'
  context.lineCap = 'round'
  const steps = 10
  for (let i = 0; i < steps; i++) {
    context.lineWidth = width * (1 - (0.65 * i) / steps)
    context.beginPath()
    context.moveTo(...along(shoot, i / steps).at)
    context.lineTo(...along(shoot, (i + 1) / steps).at)
    context.stroke()
  }
}

const drawLeaf = (context: OffscreenCanvasRenderingContext2D, tones: readonly OffscreenCanvas[], [x, y]: Point, angle: number, length: number, random: Random): void => {
  context.save()
  context.translate(x, y)
  context.rotate(angle)
  context.drawImage(pick(random, tones), -length * 0.33, -length, length * 0.66, length)
  context.restore()
}

const drawSpray = (context: OffscreenCanvasRenderingContext2D, tones: readonly OffscreenCanvas[], { sides, reach, leaf, every }: SprayPlan, random: Random): void => {
  const stem: Shoot = { from: [0, 0], angle: between(random, -0.05, 0.05), length: SIZE * 0.86, bend: between(random, -0.2, 0.2) }
  const shoots = Array.from({ length: sides }, (_, n): Shoot => {
    const t = 0.1 + (0.78 * (n + random() * 0.5)) / sides
    const { at, angle } = along(stem, t)
    const side = n % 2 ? 1 : -1
    return { from: at, angle: angle + side * between(random, 0.72, 0.98), length: SIZE * reach * (1.05 - t * 0.72) * between(random, 0.8, 1.05), bend: -side * between(random, 0.15, 0.5) }
  })
  drawShoot(context, stem, 7)
  for (const shoot of shoots) drawShoot(context, shoot, 4)
  for (const shoot of [...shoots, stem]) {
    const count = Math.max(2, Math.round(shoot.length / (SIZE * every)))
    for (let n = 1; n <= count; n++) {
      const { at, angle } = along(shoot, n / count)
      // The last leaf goes on in the direction of the twig.
      const away = n === count ? between(random, -0.15, 0.15) : (n % 2 ? 1 : -1) * between(random, 0.7, 1.05)
      drawLeaf(context, tones, at, angle + away, SIZE * between(random, ...leaf) * (n === count ? 1.05 : 1), random)
    }
  }
}

/** Juniper, in shares of the picture: many short twigs that all point forward, and needles that stand off from them. */
const NEEDLES = { shoots: 11, reach: [0.16, 0.34], every: 0.012, long: [0.03, 0.05], thick: [1.6, 2.8], core: 0.016 } as const

/** Needles are leaves for the shader, so they have a brightness in red and a number in green. */
const drawNeedles: Draw = (context, _, random) => {
  const stem: Shoot = { from: [0, 0], angle: between(random, -0.04, 0.04), length: SIZE * 0.84, bend: between(random, -0.12, 0.12) }
  const shoots = Array.from({ length: NEEDLES.shoots }, (__, n): Shoot => {
    const t = 0.06 + (0.84 * (n + random() * 0.6)) / NEEDLES.shoots
    const { at, angle } = along(stem, t)
    const side = n % 2 ? 1 : -1
    return { from: at, angle: angle + side * between(random, 0.5, 0.85), length: SIZE * between(random, ...NEEDLES.reach) * (1.15 - t * 0.6), bend: -side * between(random, 0.15, 0.5) }
  })
  const line = (from: Point, to: Point, width: number, red: number, green: number): void => {
    context.strokeStyle = `rgb(${Math.floor(red)},${Math.floor(green)},0)`
    context.lineWidth = width
    context.beginPath()
    context.moveTo(...from)
    context.lineTo(...to)
    context.stroke()
  }
  context.lineCap = 'round'
  for (const shoot of [...shoots, stem]) {
    // One number for each twig: they differ in colour, and not every needle from the next one.
    const green = random() * 255
    for (let i = 0; i < 8; i++) line(along(shoot, i / 8).at, along(shoot, (i + 1) / 8).at, SIZE * NEEDLES.core, between(random, 20, 50), green)
    for (let t = 0; t <= 1; t += (SIZE * NEEDLES.every) / shoot.length) for (const side of [-1, 1]) {
      const { at: [x, y], angle } = along(shoot, t)
      const [way, long] = [angle + side * between(random, 0.35, 1), SIZE * between(random, ...NEEDLES.long)]
      line([x, y], [x + Math.sin(way) * long, y - Math.cos(way) * long], between(random, ...NEEDLES.thick), between(random, 60, 235), green)
    }
  }
}

/** Bramble: leaves on stalks along a piece of a cane, each of three leaflets. In shares of the picture. */
const TREFOILS = { leaves: 5, stalk: [0.13, 0.2], leaflet: [0.17, 0.22], side: 0.8 } as const
const drawTrefoils: Draw = (context, tones, random) => {
  const stem: Shoot = { from: [0, 0], angle: between(random, -0.05, 0.05), length: SIZE * 0.78, bend: between(random, -0.3, 0.3) }
  drawShoot(context, stem, 8)
  for (let n = 0; n < TREFOILS.leaves; n++) {
    const last = n === TREFOILS.leaves - 1
    const { at, angle } = along(stem, last ? 1 : 0.1 + (0.8 * n) / (TREFOILS.leaves - 1))
    const stalk: Shoot = { from: at, angle: angle + (last ? 0 : (n % 2 ? 1 : -1) * between(random, 0.75, 1.15)), length: SIZE * between(random, ...TREFOILS.stalk) * (last ? 0.4 : 1), bend: 0 }
    drawShoot(context, stalk, 4)
    const [end, long] = [along(stalk, 1), SIZE * between(random, ...TREFOILS.leaflet)]
    // The three belong together: they have one colour, and fall together.
    const own = [pick(random, tones)]
    for (const turn of [-1.25, 1.25, 0]) drawLeaf(context, own, end.at, end.angle + turn + between(random, -0.12, 0.12), long * (turn === 0 ? 1 : TREFOILS.side), random)
  }
}

/** Twigs with leaves for the trees. */
export const makeSprays = (leaves: ImageBitmap): THREE.Texture => {
  const canvas = new OffscreenCanvas(SIZE * PICTURES.length, SIZE)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('2D canvas is not available')
  const [random, tones] = [createRandom(5), makeTones(leaves)]
  PICTURES.forEach((draw, n) => {
    context.save()
    context.beginPath()
    context.rect(n * SIZE, 0, SIZE, SIZE)
    context.clip()
    context.translate(n * SIZE + SIZE / 2, SIZE)
    draw(context, tones, random)
    context.restore()
  })
  const texture = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement)
  texture.colorSpace = THREE.NoColorSpace
  texture.anisotropy = 4
  return texture
}
