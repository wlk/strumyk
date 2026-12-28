import { clamp01, lerp } from '../core/math'

/** Share of the usual speed that somebody has left in water that is so deep, metres: `[depth, share]`, one after the other. */
type Curve = readonly (readonly [depth: number, share: number])[]
/** On gravel, with a current around the legs: only the water has to be pushed aside. */
const FIRM: Curve = [[0.05, 1], [0.15, 0.84], [0.3, 0.6], [0.5, 0.44], [1, 0.3]]
/** In a puddle, a pond or the lake the boots sink into the mud below the water, and every step has to be pulled out again. */
const SOFT: Curve = [[0, 1], [0.04, 0.66], [0.12, 0.46], [0.3, 0.32], [0.5, 0.23], [1, 0.15]]
/** Whoever is held takes longer until they get going: so much is left of their quickness where hardly any speed is left. */
const SLUGGISH = 0.3

const along = (curve: Curve, depth: number): number => {
  const next = curve.findIndex(([at]) => at >= depth)
  if (next < 0) return curve.at(-1)![1]
  if (next === 0) return curve[0]![1]
  const [[from, a], [to, b]] = [curve[next - 1]!, curve[next]!]
  return lerp(a, b, (depth - from) / (to - from))
}

/** What is left of the usual speed: 1 on dry ground. `depth`: of the water around the feet, metres. `soft`: 0 for gravel, 1 for mud. */
export const wadingPace = (depth: number, soft: number): number => lerp(along(FIRM, depth), along(SOFT, depth), clamp01(soft))
/** What is left of the usual quickness when somebody begins to walk, or turns around. */
export const wadingStart = (pace: number): number => lerp(SLUGGISH, 1, pace)
