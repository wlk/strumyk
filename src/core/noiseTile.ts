import { createRandom } from './random'

/** Random numbers in [0, 1) for the corners of value noise, size x size. */
export const valueTile = (size: number, seed = 1): Float32Array => {
  const random = createRandom(seed)
  const tile = new Float32Array(size * size)
  for (let i = 0; i < tile.length; i++) tile[i] = random()
  return tile
}

const smooth = (t: number): number => t * t * (3 - 2 * t)

/** One layer of value noise with `cells` corners per side, added to `out`. */
const addLayer = (out: Float32Array, size: number, cells: number, weight: number, seed: number): void => {
  const corners = valueTile(cells, seed)
  const step = cells / size
  const at = Array.from({ length: size }, (_, i) => {
    const low = Math.floor(i * step)
    return { low, high: (low + 1) % cells, t: smooth(i * step - low) }
  })
  for (let y = 0; y < size; y++) {
    const { low: y0, high: y1, t: v } = at[y]!
    for (let x = 0; x < size; x++) {
      const { low: x0, high: x1, t: u } = at[x]!
      const a = corners[y0 * cells + x0]!, b = corners[y0 * cells + x1]!, c = corners[y1 * cells + x0]!, d = corners[y1 * cells + x1]!
      out[y * size + x]! += weight * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v)
    }
  }
}

/**
 * Four layers of value noise, each twice as fine and half as strong as the one before, that repeat
 * seamlessly: the picture's shaders read this instead of computing it for every pixel.
 * `units` is the number of coarse cells per side.
 */
export const fbmTile = (size: number, units: number): Float32Array => {
  if (size % (units * 8) !== 0) throw new Error(`The size of a noise tile must be a multiple of ${units * 8}, got ${size}`)
  const out = new Float32Array(size * size)
  for (let layer = 0; layer < 4; layer++) addLayer(out, size, units * 2 ** layer, 0.5 ** (layer + 1), 11 + layer)
  return out
}
