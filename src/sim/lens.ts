import { clamp, lerp, smoothstep } from '../core/math'
import { between, createRandom, type Random } from '../core/random'

/** What can stick to the lens through which the player sees the forest. */
export type MarkKind = 'water' | 'mud' | 'snow' | 'leaf' | 'twig'

/** One of them, as it is in this picture. */
export interface Mark {
  readonly kind: MarkKind
  /** Place in the picture: 0 is its middle, 1 the right and the upper edge. */
  readonly x: number
  readonly y: number
  /** Radius, as a share of half the height of the picture. */
  readonly size: number
  /** Radians. */
  readonly turn: number
  /** Its own shape and colour, 0..1. */
  readonly seed: number
  /** How well it can be seen, 0..1. */
  readonly shows: number
  /** The share of a flake that has turned into water. */
  readonly melted: number
}

/** What comes down on the lens, 0..1 each and nothing below a roof, and how far it looks up, radians. */
export interface Sky { readonly rain: number; readonly snow: number; readonly pitch: number }
/** Where something hits the lens: -1..1 to the right and up. */
export interface Spot { readonly right: number; readonly up: number }

/** More would be a dirty window. The oldest goes first. */
export const MOST_MARKS = 14
/** The middle of the picture stays free up to here, as a share of the way to its edges: there the player aims. */
export const CLEAR = 0.36
const EDGE = 0.97

/** Marks per second in full rain and in dense snow for somebody who looks ahead. */
const FALLING = { rain: 1.2, snow: 1.2 } as const
/** How much more the lens catches while it looks up, and how much less while it looks down, for each radian. */
const TILT = { up: 1.3, down: 1.15 } as const

/** Radii as shares of half the height of the picture, and seconds that they stay. */
interface Look { readonly size: readonly [number, number]; readonly lasts: readonly [number, number] }
const LOOKS: Readonly<Record<MarkKind, Look>> = {
  water: { size: [0.024, 0.066], lasts: [1.6, 4.2] },
  mud: { size: [0.015, 0.042], lasts: [4.5, 9] },
  snow: { size: [0.024, 0.052], lasts: [1.4, 2.8] },
  leaf: { size: [0.055, 0.085], lasts: [0.9, 2.2] },
  twig: { size: [0.045, 0.08], lasts: [0.7, 1.6] },
}
/** The time in which one appears, and the last share of its time in which it fades. */
const APPEARS = 0.07
const FADES = 0.45
/** The share of its time after which a flake has melted. */
const MELTS = 0.7
/**
 * How they run down, in heights of half a picture per second. Small drops hang where they are and big ones run, but only after a moment.
 * Leaves let go in the end, and fall faster and faster.
 */
const RUNS = { water: [0.004, 0.075], snow: [0, 0.03], after: 0.25, slips: 0.9, slipsFrom: 0.55 } as const

const SEED = 9049

/** Something on the lens, or still on its way there: then its age is below 0, seconds. */
interface Stuck { readonly kind: MarkKind; readonly x: number; readonly y: number; readonly size: number; readonly turn: number; readonly seed: number; readonly age: number; readonly lasts: number }

const speedOf = ({ kind, age, lasts, seed }: Stuck): number => {
  const share = age / lasts
  if (kind === 'mud') return 0
  if (kind === 'leaf' || kind === 'twig') return RUNS.slips * Math.max(0, share - RUNS.slipsFrom) ** 2
  const [slowest, fastest] = RUNS[kind]
  return lerp(slowest, fastest, seed * seed) * smoothstep(0, RUNS.after, share)
}

const goOn = (stuck: Stuck, dt: number): Stuck => ({ ...stuck, age: stuck.age + dt, y: stuck.age > 0 ? stuck.y - speedOf(stuck) * dt : stuck.y })

const lookOf = ({ kind, x, y, size, turn, seed, age, lasts }: Stuck): Mark => ({
  kind, x, y, size, turn, seed,
  shows: smoothstep(0, APPEARS, age) * (1 - smoothstep(1 - FADES, 1, age / lasts)),
  melted: kind === 'snow' ? clamp(age / lasts / MELTS, 0, 1) : 0,
})

/**
 * What sticks to the lens: drops of rain and of splashes, specks of mud, flakes that melt, a bit of a leaf that the face has brushed.
 * All of it is small, keeps out of the middle and is gone after a few seconds. It is only there for the eyes: it belongs to the picture
 * and not to the walk, so nobody saves it or tells others of it.
 */
export class Lens {
  private stuck: readonly Stuck[] = []

  constructor(private readonly random: Random = createRandom(SEED)) {}

  get marks(): readonly Mark[] { return this.stuck.filter(({ age }) => age > 0).map(lookOf) }

  step(dt: number, { rain, snow, pitch }: Sky): void {
    this.stuck = this.stuck.map((one) => goOn(one, dt)).filter(({ age, lasts, y }) => age < lasts && y > -1.1)
    const open = Math.max(0, 1 + pitch * (pitch > 0 ? TILT.up : TILT.down)) * dt
    if (this.random() < rain * FALLING.rain * open) this.catch('water')
    if (this.random() < snow * FALLING.snow * open) this.catch('snow')
  }

  /** Something lands on it `after` so many seconds, about at the given spot, or anywhere. */
  catch(kind: MarkKind, spot?: Spot, after = 0): void {
    const { random } = this
    const { size, lasts } = LOOKS[kind]
    const place = this.placeNear(spot ?? { right: between(random, -1, 1), up: between(random, -1, 1) })
    const one: Stuck = { kind, ...place, size: lerp(...size, random() ** 2), turn: random() * Math.PI * 2, seed: random(), age: -after, lasts: between(random, ...lasts) }
    this.stuck = [...this.stuck, one].slice(-MOST_MARKS)
  }

  /** As many as that on average: one of three times one, if it is a third. They are not there all at once. */
  some(kind: MarkKind, expected: number, spot?: () => Spot, after: readonly [number, number] = [0, 0]): void {
    for (let n = Math.floor(expected + this.random()); n > 0; n--) this.catch(kind, spot?.(), between(this.random, ...after))
  }

  /** Another camera has another lens. */
  wipe(): void { this.stuck = [] }

  /** Out of the middle, and not over the edge. */
  private placeNear({ right, up }: Spot): { readonly x: number; readonly y: number } {
    const [x, y] = [right + between(this.random, -0.12, 0.12), up + between(this.random, -0.12, 0.12)]
    const far = Math.hypot(x, y)
    // What runs down must not get into the middle either, so nothing lands right above it.
    const least = CLEAR + (y > 0 ? 0.12 : 0)
    const out = far < least ? least / Math.max(far, 1e-3) : 1
    return { x: clamp(x * out, -EDGE, EDGE), y: clamp(y * out, -EDGE, EDGE) }
  }
}
