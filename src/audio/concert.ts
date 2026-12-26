import { singerOf, type Choir, type Voice } from '../config/fauna'
import { between, type Random } from '../core/random'

/** Somebody sings somewhere in the forest. */
export interface Song { readonly voice: Voice; /** Direction in the world, radians. */ readonly angle: number; /** Metres. */ readonly distance: number }
interface Singer extends Song { /** Songs until it flies on. */ readonly left: number }

/** Songs from one perch. */
const SONGS = [3, 9] as const
const DISTANCE = [9, 55] as const
/** Grasshoppers sit in the grass nearby. */
const NEARBY: ReadonlySet<Voice> = new Set(['grasshopper'])
const NEAR = [2, 8] as const
/** Mostly those who sing already go on, so directions stay. */
const FAITHFUL = 0.8
/** So many sing by turns. */
const SINGERS = 4
/** Shortest pause between two songs, in parts of the usual one. */
const LEAST_PAUSE = 0.25

/** Decides who sings when. */
export class Concert {
  private singers: readonly Singer[] = []
  private due: number | null = null

  constructor(private readonly random: Random) {}

  /** Call often. Returns a song when one begins. Time in seconds. */
  next(now: number, choir: Choir): Song | null {
    if (choir.perMinute <= 0) return null
    this.due ??= now + this.pause(choir) * this.random()
    if (now < this.due) return null
    this.due = now + this.pause(choir)
    const known = this.singers.filter(({ voice, left }) => left > 0 && choir.voices.some(([name]) => name === voice))
    const goesOn = known.length > 0 && (known.length >= SINGERS || this.random() < FAITHFUL)
    const singer = goesOn ? known[Math.floor(this.random() * known.length)]! : this.arrive(choir)
    this.singers = [...known.filter((other) => other !== singer), { ...singer, left: singer.left - 1 }]
    const { voice, angle, distance } = singer
    return { voice, angle, distance }
  }

  /** Random pauses, but never everybody at once. */
  private pause({ perMinute }: Choir): number {
    return (60 / perMinute) * (LEAST_PAUSE + (1 - LEAST_PAUSE) * -Math.log(1 - this.random()))
  }

  private arrive(choir: Choir): Singer {
    const voice = singerOf(choir, this.random())
    const [least, most] = NEARBY.has(voice) ? NEAR : DISTANCE
    return { voice, angle: this.random() * 2 * Math.PI, distance: between(this.random, least, most), left: Math.round(between(this.random, ...SONGS)) }
  }
}
