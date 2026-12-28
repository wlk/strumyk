import type { FrogKind, FrogLife } from '../../config/frogs'
import { lerp } from '../../core/math'
import { between, type Random } from '../../core/random'
import { extentOf, type PlaceName } from '../../world/places'
import { halfWidth, zAt } from '../../world/stream'
import { isHushed, type Walker } from './alarm'

/** Somebody who is only heard. */
export interface Singer { readonly x: number; readonly z: number }

/** How many sing where. Brown frogs also spawn in the wet moss of the fen, green ones want wide water. */
const SINGERS: Readonly<Record<FrogKind, Readonly<Partial<Record<PlaceName, number>>>>> = {
  moorFrog: { brook: 6, beaverPond: 7, pond: 6, lake: 7 },
  waterFrog: { beaverPond: 6, pond: 5, lake: 8 },
}
/** So far from the water in the middle of the stream, metres. */
const SHORE = [0.1, 1.2] as const
/** Beyond this nobody hears them, metres. Nearer than `seen` one would have to be there: those that are call for themselves. */
const HEARD = { most: 70, seen: 4 } as const
/** Seconds that a chorus lasts, and how long all of them are silent after it. */
const BOUT = { sings: [16, 42], rests: [6, 20] } as const
/** The share of the time in which they sing. */
const BUSY = (BOUT.sings[0] + BOUT.sings[1]) / (BOUT.sings[0] + BOUT.sings[1] + BOUT.rests[0] + BOUT.rests[1])
/** One begins, the others join within so many seconds. */
const JOIN = 7
/** Around the usual time between two calls. */
const RHYTHM = [0.6, 1.4] as const
/** Seconds of quiet until one begins again after somebody has walked by. */
const PATIENCE = [14, 60] as const
/** Seconds between two looks for somebody who walks by. */
const LISTEN_EVERY = 0.25

/** Changed in place, sixty times a second. */
interface Voice extends Singer { readonly patience: number; /** Seconds that nobody disturbed it. */ calm: number; untilCall: number }
interface Group { readonly voices: readonly Voice[]; isSinging: boolean; left: number }

const NOBODY: readonly Singer[] = []

/**
 * The frogs that are heard from afar. They sit in places of their own, sing together for a while and pause, fall silent when
 * somebody walks or splashes nearby, and begin again one by one.
 */
export class FrogChorus {
  private groups: readonly Group[] = []
  private kind: FrogKind | null = null
  /** Mean seconds between two calls of one of them while they sing. */
  private rest = Infinity
  private untilListen = 0

  constructor(private readonly random: Random) {}

  get singers(): readonly Singer[] { return this.groups.flatMap(({ voices }) => voices) }

  configure(life: FrogLife | null): void {
    const kind = life !== null && life.calls > 0 ? life.kind : null
    if (life) this.rest = (60 / life.calls) * BUSY
    if (kind === this.kind) return
    this.kind = kind
    this.groups = kind ? Object.entries(SINGERS[kind]).map(([place, count]) => this.gather(place as PlaceName, count)) : []
  }

  private gather(place: PlaceName, count: number): Group {
    const { random } = this
    const [from, to] = extentOf(place)
    const voices = Array.from({ length: count }, (_, n): Voice => {
      const x = lerp(from, to, (n + random()) / count)
      const patience = between(random, ...PATIENCE)
      return { x, z: zAt(x, (n % 2 === 0 ? 1 : -1) * (halfWidth(x) + between(random, ...SHORE))), patience, calm: patience, untilCall: between(random, 0, JOIN) }
    })
    return { voices, isSinging: random() < BUSY, left: between(random, ...BOUT.rests) }
  }

  /** Something falls into the water. `reach` in metres. */
  startle(x: number, z: number, reach: number): void {
    for (const { voices } of this.groups) for (const voice of voices) if (Math.hypot(voice.x - x, voice.z - z) < reach) voice.calm = 0
  }

  /** Returns those who call now, as somebody at `ear` hears them. */
  step(dt: number, ear: Singer, walkers: readonly Walker[]): readonly Singer[] {
    this.untilListen -= dt
    const listens = this.untilListen <= 0
    if (listens) this.untilListen += LISTEN_EVERY
    let calling = NOBODY
    for (const group of this.groups) {
      this.breathe(group, dt)
      for (const voice of group.voices) {
        voice.untilCall -= dt
        if (listens) voice.calm = isHushed(walkers, voice.x, voice.z) ? 0 : voice.calm + LISTEN_EVERY
        if (!group.isSinging || voice.untilCall > 0 || voice.calm < voice.patience) continue
        voice.untilCall = this.rest * between(this.random, ...RHYTHM)
        const metres = Math.hypot(voice.x - ear.x, voice.z - ear.z)
        if (metres < HEARD.most && metres > HEARD.seen) calling = [...calling, voice]
      }
    }
    return calling
  }

  private breathe(group: Group, dt: number): void {
    group.left -= dt
    if (group.left > 0) return
    group.isSinging = !group.isSinging
    group.left = group.isSinging ? between(this.random, ...BOUT.sings) : between(this.random, ...BOUT.rests)
    if (group.isSinging) for (const voice of group.voices) voice.untilCall = between(this.random, 0, JOIN)
  }
}
