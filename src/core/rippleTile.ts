/** How many waves run over the tile, and how often at most, on each of its sides. */
const WAVES = 46
const MOST_TURNS = 13
/** How the slopes and the height are written, so that the shader of the water can use them as they are. */
const WRITTEN = { slope: 0.06, height: 0.25, level: 0.5 } as const

/** Runs over the tile `fx` and `fz` times: whole numbers, or there would be a seam. */
export interface Wave { readonly fx: number; readonly fz: number; readonly phase: number; readonly amplitude: number }

/** A few dozen small waves in random directions, the shorter the lower. */
export const wavesOf = (): readonly Wave[] => {
  let seed = 9
  const random = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const turns = (): number => Math.round((random() - 0.5) * 2 * MOST_TURNS)
  return Array.from({ length: WAVES }, () => {
    const [fx, fz] = [turns(), turns()]
    return { fx, fz, phase: random() * 6.28, amplitude: 1 / Math.max(1, Math.hypot(fx, fz)) ** 0.9 }
  })
}

/**
 * Small waves on a square of `size` × `size` texels, a power of two, that repeats without a seam. Four numbers for each: slope to both
 * sides, height, and 1. A wave only goes through `size` different angles there. These are worked out beforehand, which is ten times faster.
 */
export const rippleTile = (size: number): Float32Array<ArrayBuffer> => {
  const waves = wavesOf()
  const angles = waves.map(({ phase }) => Float64Array.from({ length: size }, (_, n) => (n / size) * Math.PI * 2 + phase))
  const heights = angles.map((angle, w) => angle.map((a) => Math.sin(a) * waves[w]!.amplitude))
  const slopes = angles.map((angle, w) => angle.map((a) => Math.cos(a) * waves[w]!.amplitude))
  const out = new Float32Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let [slopeX, slopeZ, height] = [0, 0, 0]
    for (let w = 0; w < WAVES; w++) {
      const { fx, fz } = waves[w]!
      const n = (fx * x + fz * y) & (size - 1)
      const slope = slopes[w]![n]!
      height += heights[w]![n]!
      slopeX += slope * fx
      slopeZ += slope * fz
    }
    const at = (y * size + x) * 4
    out[at] = slopeX * WRITTEN.slope
    out[at + 1] = slopeZ * WRITTEN.slope
    out[at + 2] = height * WRITTEN.height + WRITTEN.level
    out[at + 3] = 1
  }
  return out
}
