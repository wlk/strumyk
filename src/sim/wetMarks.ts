import type { EnvironmentState } from '../config/environment'
import { between, type Random } from '../core/random'

/** A round film of water on dry ground. Radius in metres, `film` is its thickness in the middle in millimetres. */
export interface Stain { readonly x: number; readonly z: number; readonly radius: number; readonly film: number }

export interface WetMark extends Stain {
  /** Reading of `WetMarks.dried` at which the last of it is gone. */
  readonly until: number
  /** Marks are numbered in the order in which they landed. */
  readonly n: number
}

/**
 * A drop bursts into a stain `spread` times as wide as itself. The film is a dome: twice the mean thickness in the
 * middle, nothing at the rim. More than `deepest` millimetres does not stay in one place: a lump of water runs
 * apart until it is that thin, so it wets a patch much wider than `spread`.
 */
const STAIN = { spread: 4.5, deepest: 0.8 } as const

/** What a drop of the given radius leaves where it lands. */
export const stainOf = (dropRadius: number): { readonly radius: number; readonly film: number } => {
  const volume = (4 / 3) * Math.PI * dropRadius ** 3
  const film = (radius: number): number => ((2 * volume) / (Math.PI * radius * radius)) * 1000
  const burst = dropRadius * STAIN.spread
  return film(burst) <= STAIN.deepest ? { radius: burst, film: film(burst) } : { radius: Math.sqrt((2000 * volume) / (Math.PI * STAIN.deepest)), film: STAIN.deepest }
}

/**
 * A drop does not come down as one round stain: part of it skips on and lands as specks ahead of it. Big drops
 * throw more of them, `perMetre` of their radius and never more than `most`; each is `small` of the drop, and lies
 * up to `far` radii of the stain ahead and `aside` radians off the way of the drop.
 */
const SPECKS = { perMetre: 500, most: 7, small: [0.25, 0.5], far: [1.1, 3], aside: 0.6 } as const

/** All that a drop leaves at (x, z). `heading` is the way it flew, seen from above: radians from +x toward +z. */
export const splatter = (x: number, z: number, dropRadius: number, heading: number, random: Random): readonly Stain[] => {
  const stain = stainOf(dropRadius)
  const specks = Array.from({ length: Math.min(SPECKS.most, Math.round(dropRadius * SPECKS.perMetre * 2 * random())) }, () => {
    const [way, far] = [heading + between(random, -SPECKS.aside, SPECKS.aside), stain.radius * between(random, ...SPECKS.far)]
    return { x: x + Math.cos(way) * far, z: z + Math.sin(way) * far, ...stainOf(dropRadius * between(random, ...SPECKS.small)) }
  })
  return [{ x, z, ...stain }, ...specks]
}

/**
 * Millimetres of film that go per second. `still` is dry, still air without sun. Damp air takes less, wind and sun
 * take more, cold takes less. Time is short here: a real film of this thickness would lie for an hour in the mist.
 * In rain and snowfall the ground around a mark soon looks like the mark itself.
 */
const DRYING = { still: 0.004, damp: 0.7, wind: 1.5, sun: 0.25, cold: 0.4, rain: 0.05, snowfall: 0.012 } as const

type Weather = Pick<EnvironmentState, 'wetness' | 'wind' | 'sunIntensity' | 'snowCover' | 'rainRate' | 'snowRate'>

export const dryingRate = ({ wetness, wind, sunIntensity, snowCover, rainRate, snowRate }: Weather): number =>
  DRYING.still * (1 - DRYING.damp * wetness) * (1 + DRYING.wind * wind) * (1 + DRYING.sun * sunIntensity) * (1 - DRYING.cold * snowCover)
    + DRYING.rain * rainRate + DRYING.snowfall * snowRate

/** A strong splash leaves some two hundred marks; these are the splashes of a few minutes. */
export const MARKS_KEPT = 2048
const TIDY_SECONDS = 1

interface Falling { readonly stain: Stain; readonly at: number }

/**
 * Water that splashed onto dry ground and dries there. All marks dry at the same pace, so nothing is changed mark by
 * mark: `dried` counts the millimetres that went since the start, and each mark knows the reading at which it is gone.
 * A film that is thinnest at the rim therefore shrinks from the rim.
 */
export class WetMarks {
  private marks: readonly WetMark[] = []
  private falling: readonly Falling[] = []
  private gone = 0
  private clock = 0
  private count = 0
  private taken = 0
  private untilTidy = TIDY_SECONDS

  /** The marks that are still wet, the oldest first. */
  get all(): readonly WetMark[] { return this.marks }
  /** Millimetres of film that have dried since the start. */
  get dried(): number { return this.gone }
  /** Marks that have landed since the start. */
  get landed(): number { return this.count }
  /**
   * Grows when marks are taken away before they have dried. Those that dry by themselves need no word, and neither
   * do the oldest when they make room: the picture lets them dry where they are instead of drawing everything again.
   */
  get erasures(): number { return this.taken }

  /** Water lands here, at once or after `delay` seconds in the air. */
  add(stain: Stain, delay = 0): void {
    if (delay > 0) this.falling = [...this.falling, { stain, at: this.clock + delay }]
    else this.land([stain])
  }

  private land(stains: readonly Stain[]): void {
    const marks = [...this.marks, ...stains.map((stain, i) => ({ ...stain, until: this.gone + stain.film, n: this.count + i }))]
    this.count += stains.length
    this.marks = marks.slice(-MARKS_KEPT)
  }

  /** The ground was turned over here. */
  erase(x: number, z: number, radius: number): void {
    const left = this.marks.filter((mark) => Math.hypot(mark.x - x, mark.z - z) >= radius + mark.radius)
    if (left.length === this.marks.length) return
    this.marks = left
    this.taken++
  }

  update(weather: Weather, dt: number): void {
    this.clock += dt
    this.gone += dryingRate(weather) * dt
    if (this.falling.length > 0 && this.falling.some(({ at }) => at <= this.clock)) {
      this.land(this.falling.filter(({ at }) => at <= this.clock).sort((a, b) => a.at - b.at).map(({ stain }) => stain))
      this.falling = this.falling.filter(({ at }) => at > this.clock)
    }
    this.untilTidy -= dt
    if (this.untilTidy > 0) return
    this.untilTidy = TIDY_SECONDS
    if (this.marks.some(({ until }) => until <= this.gone)) this.marks = this.marks.filter(({ until }) => until > this.gone)
  }

  /** Millimetres of water on the ground at one place. */
  filmAt(x: number, z: number): number {
    let most = 0
    for (const mark of this.marks) most = Math.max(most, filmOf(mark, this.gone, (mark.x - x) ** 2 + (mark.z - z) ** 2))
    return most
  }
}

/** Thickness of one mark at a squared distance from its middle, at a reading of `dried`. */
export const filmOf = ({ film, radius, until }: WetMark, dried: number, distanceSquared: number): number =>
  Math.max(0, until - dried - (film * distanceSquared) / (radius * radius))
