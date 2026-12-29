import { clamp, clamp01, lerp, smoothstep } from '../core/math'
import { bedHeight, halfWidth, islandHeight, SOURCE_X, streamDistance } from './stream'
import { terrainHeight } from './terrain'

/** Part of the ground as seen from above: columns run along +x, rows along +z. */
export interface ReliefArea {
  readonly minX: number
  readonly minZ: number
  readonly columns: number
  readonly rows: number
  readonly cell: number
}

type Colour = readonly [number, number, number]
const LOW: Colour = [74, 69, 56]
const HIGH: Colour = [150, 138, 112]
/** Not lighter than this: a slope in the full light would lose its lines. */
const PEAK: Colour = [174, 167, 148]
const WATER: Colour = [104, 146, 158]
const LINE: Colour = [34, 30, 24]
/** Metres above the stream bed at which the slopes of the valley and the top of the mountain have their lightest colour. */
const TOP = { valley: 9, mountain: 31 } as const
const colourOf = (height: number): Colour => mix(mix(LOW, HIGH, clamp01(height / TOP.valley)), PEAK, clamp01((height - TOP.valley) / (TOP.mountain - TOP.valley)))
/** Height between two lines, metres, and how strongly they show. */
const CONTOUR = { every: 1, strength: 0.42, width: 0.8 } as const
/** The light comes from the north-west, as on printed maps. */
const LIGHT = { slope: 0.95, darkest: 0.5, brightest: 1.45 } as const

const shade = ([r, g, b]: Colour, light: number): Colour => [r * light, g * light, b * light]
const mix = (a: Colour, b: Colour, t: number): Colour => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]

/** 1 on a line of equal height, 0 between two. `rise` is the change of height within one cell. */
const contour = (height: number, rise: number): number => {
  const level = height / CONTOUR.every
  const off = Math.abs(level - Math.round(level)) * CONTOUR.every
  return 1 - clamp01(off / Math.max(rise * CONTOUR.width, 1e-6))
}

/** How much of a pixel is water: a shore without steps, and islands stay dry. */
const waterAt = (x: number, z: number, width: number, cell: number): number => {
  const distance = streamDistance(x, z)
  const between = x < SOURCE_X ? 0 : clamp01((width - Math.abs(distance)) / cell + 0.5)
  return between > 0 ? between * (1 - smoothstep(0.12, 0.3, islandHeight(x, distance))) : 0
}

/** The bare land: slopes, lines of equal height and the stream. RGBA, row by row. */
export const paintRelief = ({ minX, minZ, columns, rows, cell }: ReliefArea, heightAt = terrainHeight): Uint8ClampedArray<ArrayBuffer> => {
  // One more sample on every side for the slopes.
  const stride = columns + 2
  const heights = Float32Array.from({ length: stride * (rows + 2) }, (_, i) =>
    heightAt(minX + ((i % stride) - 0.5) * cell, minZ + (Math.floor(i / stride) - 0.5) * cell))
  const pixels = new Uint8ClampedArray(columns * rows * 4)
  for (let column = 0; column < columns; column++) {
    const x = minX + (column + 0.5) * cell
    const [bed, width] = [bedHeight(x), halfWidth(x)]
    for (let row = 0; row < rows; row++) {
      const i = (row + 1) * stride + column + 1
      const height = heights[i]!
      const east = (heights[i + 1]! - heights[i - 1]!) / (2 * cell)
      const south = (heights[i + stride]! - heights[i - stride]!) / (2 * cell)
      const wet = waterAt(x, minZ + (row + 0.5) * cell, width, cell)
      const light = clamp(1 + (east + south) * LIGHT.slope, LIGHT.darkest, LIGHT.brightest)
      const land = shade(colourOf(height - bed), light)
      const colour = mix(mix(land, LINE, contour(height, Math.hypot(east, south) * cell) * CONTOUR.strength), WATER, wet)
      pixels.set([...colour, 255], (row * columns + column) * 4)
    }
  }
  return pixels
}
