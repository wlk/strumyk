/** How many waves run over the tile, and how often the longest and the shortest do. */
const WAVES = 46
const TURNS = { least: 2, most: 13 } as const
/** How steep all of them together are, and with which power of its number of turns the slope of a wave falls: long waves bend the picture in the water, short ones only blur it. */
const STEEP = { mean: 4.2, falls: 0.35 } as const
/** The most even steps around a circle. */
const GOLDEN = 0.618034
/** How the slopes and the height are written, so that the shader of the water can use them as they are. */
const WRITTEN = { slope: 0.06, height: 0.2, level: 0.5 } as const

/** Runs over the tile `fx` and `fz` times: whole numbers, or there would be a seam. */
export interface Wave { readonly fx: number; readonly fz: number; readonly phase: number; readonly amplitude: number }

/** A few dozen small waves, the shorter the lower. As many go one way as any other, or the water would look as if it was painted with a brush. */
export const wavesOf = (): readonly Wave[] => {
  let seed = 9
  const random = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const waves = Array.from({ length: WAVES }, (_, n): Wave => {
    const [angle, turns] = [Math.PI * n * GOLDEN, TURNS.least * (TURNS.most / TURNS.least) ** ((n + random()) / WAVES)]
    const [fx, fz] = [Math.round(Math.cos(angle) * turns), Math.round(Math.sin(angle) * turns)]
    return { fx, fz, phase: random() * 6.28, amplitude: Math.hypot(fx, fz) ** (-1 - STEEP.falls) }
  })
  const slope = Math.sqrt(waves.reduce((sum, { fx, fz, amplitude }) => sum + (Math.hypot(fx, fz) * amplitude) ** 2 / 4, 0))
  return waves.map((wave) => ({ ...wave, amplitude: (wave.amplitude * STEEP.mean) / slope }))
}

/**
 * Small waves on a square of `size` × `size` texels, a power of two, that repeats without a seam. Four numbers for each: slope to both
 * sides, height, and the square of the slope: where many texels become one pixel the slopes cancel out, but not their squares, and so the water
 * still knows how rough it is. A wave only goes through `size` different angles there. These are worked out beforehand, which is ten times faster.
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
    out[at + 3] = out[at]! ** 2 + out[at + 1]! ** 2
  }
  return out
}
