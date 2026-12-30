import { clamp01, lerp, smoothstep } from '../core/math'
import { fbm2, noise2 } from '../core/noise'
import { remembered } from '../core/remembered'
import {
  bankHeight, barHeight, BED_HOLLOW, bedHeight, gorgeWeight, halfWidth, islandHeight, openWeight, outerBank, pondWeight, ravineWeight, SOURCE_X, streamDistance, valleyHeight, wornDown,
} from './stream'

/** Zero before the start, then bends smoothly into a straight slope. */
const ramp = (t: number, softness: number): number => (t <= 0 ? 0 : (t * t) / (t + softness))
/** Straight slope that rounds off into a hill top. */
const crest = (rise: number, top: number): number => top * (1 - Math.exp(-rise / top))

/** What the slopes are like so far down the stream. */
interface Slopes { readonly wide: number; readonly pond: number; readonly gorge: number; readonly left: number; readonly right: number }
const slopesAt = (x: number): Slopes => ({ wide: openWeight(x) * 15, pond: pondWeight(x) * 3, gorge: gorgeWeight(x), left: noise2(x * 0.07, 60), right: noise2(x * 0.07, 3) })

/** How the slopes rise from the bank on. `distance` is that from the stream, + on the right bank. */
export const hillside = (x: number, distance: number, ravine: number, slopes = slopesAt(x)): number => {
  const a = Math.abs(distance)
  const { wide } = slopes
  if (distance > 0) {
    const wobble = slopes.right
    // Location 1: steep leaf-covered slope right behind the bank. Location 2: open floodplain.
    const steep = crest(ramp(a - 1.9 - wobble * 0.7, 1.6) * 0.5, 8.5)
    const open = crest(ramp(a - 13 - wide - wobble * 3, 6) * 0.16, 5)
    return lerp(open, steep, ravine)
  }
  const wobble = slopes.left
  const terrace = crest(ramp(a - 5.2 - wobble * 1.8, 3) * 0.36, 7.5)
  const hill = crest(ramp(a - 9.2 - slopes.pond - wide - wobble * 1.4, 2.4) * 0.5, 7)
  // The gorge closes in from the left as well.
  const wall = crest(ramp(a - 2.4 - wobble * 0.8, 1.8) * 0.52, 8)
  return lerp(lerp(hill, terrace, ravine), wall, slopes.gorge)
}

/** The valley ends in a rocky slope above the source. */
export const headwall = (x: number, z: number): number => (x > SOURCE_X + 0.1 ? 0 : crest(ramp(SOURCE_X - 0.7 - x + noise2(z * 0.35, 5) * 0.8, 1.1) * 0.72, 10))

/** Heights of the bed and of the valley beside it. */
interface Bed { readonly bed: (x: number) => number; readonly valley: (x: number) => number }
const NOW: Bed = { bed: bedHeight, valley: valleyHeight }
const AT_FIRST: Bed = { bed: (x) => bedHeight(x) + wornDown.bed(x), valley: (x) => valleyHeight(x) + wornDown.valley(x) }

/** The ground before anybody built on it, dug in it or walked a path into it. */
export const naturalHeight = (x: number, z: number): number => groundOver(NOW, x, z)
/** The same before the stream wore some of its steps down. */
export const firstHeight = (x: number, z: number): number => groundOver(AT_FIRST, x, z)

/** The stream and its banks, so far down. */
interface Stretch {
  readonly ravine: number
  readonly width: number
  /** How high the banks are, and 0 where there is no stream yet. */
  readonly banks: number
  readonly channel: number
  readonly outer: readonly [left: number, right: number]
  readonly slopes: Slopes
}
const stretchAt = remembered((x): Stretch => {
  const channel = smoothstep(SOURCE_X - 0.9, SOURCE_X - 0.1, x)
  return { ravine: ravineWeight(x), width: halfWidth(x), channel, banks: bankHeight(x) * channel, outer: [outerBank(x, -1), outerBank(x, 1)], slopes: slopesAt(x) }
})

const groundOver = ({ bed, valley }: Bed, x: number, z: number): number => {
  const { ravine, width, channel, banks, outer: [left, right], slopes } = stretchAt(x)
  const raw = streamDistance(x, z)
  const side = raw >= 0 ? 1 : -1
  // Crumbled, irregular bank line.
  const crumble = (noise2(x * 1.7, z * 1.7) * 0.13 + noise2(x * 5, z * 5) * 0.04) * lerp(0.5, 1, ravine)
  const a = Math.max(0, Math.abs(raw) + crumble * smoothstep(width * 0.6, width * 1.4, Math.abs(raw)))
  const outer = side > 0 ? right : left
  const bankRun = lerp(lerp(1.5, 0.5, outer), lerp(2.6, 0.34, smoothstep(0.1, 0.75, outer)), ravine)
  const t = clamp01((a - width) / bankRun)
  const bank = banks * lerp(t * t * (3 - 2 * t), 1 - (1 - t) ** 1.7, outer * ravine)
  const dish = a < width ? -BED_HOLLOW * channel * (1 - (a / width) ** 2) : 0
  // Steps in the bed fade out beside the water; dams reach from bank to bank.
  const beside = smoothstep(width + 0.1, width + 2.2, a)
  const base = lerp(bed(x) - barHeight(x, 0), valley(x), beside) + barHeight(x, side * a)
  const away = smoothstep(width + 0.2, width + 2.4, a)
  const floor = away === 0 ? 0 : fbm2(x * 0.13, z * 0.13, 3) * 0.5 * away * lerp(0.35, 1, ravine) + fbm2(x * 0.8, z * 0.8, 3) * 0.11 * away
  const rough = noise2(x * 3.1, z * 3.1) * 0.018 * (0.35 + away)
  return base + dish + bank + islandHeight(x, side * a) + headwall(x, z) + ramp(a - width - bankRun, 0.5) * 0.045 + hillside(x, side * a, ravine, slopes) + floor + rough
}
