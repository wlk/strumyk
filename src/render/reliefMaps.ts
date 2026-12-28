/** What is stored for no slope at all. */
export const FLAT = 128
const STEEPEST = 127

/**
 * How a surface leans at every pixel, two bytes each: along u and along v, away from what is higher. `heights` go from 0 to
 * 255, `depth` is what that means, as a share of the width of the picture. The picture repeats, so its edges are neighbours.
 * The game works this out itself: heights are half as large to download as slopes, and small pictures of slopes get too flat.
 */
export const slopesOf = (heights: ArrayLike<number>, size: number, depth: number): Uint8Array => {
  const slopes = new Uint8Array(size * size * 2)
  // Between the two neighbours lie two pixels.
  const scale = (depth * size) / 2 / 255
  for (let y = 0, i = 0; y < size; y++) {
    const [above, below] = [((y + size - 1) % size) * size, ((y + 1) % size) * size]
    const row = y * size
    for (let x = 0; x < size; x++, i += 2) {
      const du = (heights[row + (x + 1 === size ? 0 : x + 1)]! - heights[row + (x === 0 ? size - 1 : x - 1)]!) * scale
      const dv = (heights[below + x]! - heights[above + x]!) * scale
      const length = Math.sqrt(du * du + dv * dv + 1)
      slopes[i] = Math.round(FLAT - (du / length) * STEEPEST)
      slopes[i + 1] = Math.round(FLAT - (dv / length) * STEEPEST)
    }
  }
  return slopes
}

// Plain loops from here on: `map` and `from` call a function for each of 30 million pixels, and the page stood still for a second.

/** A picture in shades of grey as one number for a pixel. */
export const greysOf = (colors: Uint8ClampedArray): Uint8ClampedArray => {
  const greys = new Uint8ClampedArray(colors.length / 4)
  for (let i = 0; i < greys.length; i++) greys[i] = colors[i * 4]!
  return greys
}

/** Colours with the heights in the place of their transparency. */
export const withHeights = (colors: Uint8ClampedArray, heights: ArrayLike<number>): Uint8ClampedArray => {
  const both = colors.slice()
  for (let i = 0; i < heights.length; i++) both[i * 4 + 3] = heights[i]!
  return both
}
