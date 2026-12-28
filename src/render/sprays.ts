import * as THREE from 'three'
import { LEAF_ATLAS } from '../config/leafAtlas'
import { between, createRandom, pick, type Random } from '../core/random'

/** Which photo leaves go on twigs: hanging beech leaves, not the grey ones from the ground. */
const SPRAY_LEAVES = [0, 1, 2, 4, 5] as const
const { cell: CELL, columns: COLUMNS } = LEAF_ATLAS
/** Different leaves, each with a number of its own in green. */
const TONES = 12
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
const PLANS = [CROWN, CROWN, YOUNG, YOUNG] as const
export const SPRAYS = { all: PLANS.length, crown: [0, 1], young: [2, 3] } as const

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

/** Twigs with leaves for the trees. */
export const makeSprays = (leaves: ImageBitmap): THREE.Texture => {
  const canvas = new OffscreenCanvas(SIZE * PLANS.length, SIZE)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('2D canvas is not available')
  const [random, tones] = [createRandom(5), makeTones(leaves)]
  PLANS.forEach((plan, n) => {
    context.save()
    context.beginPath()
    context.rect(n * SIZE, 0, SIZE, SIZE)
    context.clip()
    context.translate(n * SIZE + SIZE / 2, SIZE)
    drawSpray(context, tones, plan, random)
    context.restore()
  })
  const texture = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement)
  texture.colorSpace = THREE.NoColorSpace
  texture.anisotropy = 4
  return texture
}
