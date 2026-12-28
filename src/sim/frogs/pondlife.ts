import { isTimeOf, type FrogLife } from '../../config/frogs'
import { between, type Random } from '../../core/random'
import { canSee, type Watcher } from '../fauna/watcher'
import { isScared, type Walker } from './alarm'
import { Creature, traitsOf, type Frog } from './frog'
import { Habits, SAFE, type FrogNews, type Neighbours } from './habits'
import type { Seat, Shore } from './shore'

export type { Frog, FrogDoing } from './frog'
export type { FrogNews } from './habits'

/** Who could see a frog appear. Yaw 0 looks toward -z. */
export type Eyes = Pick<Watcher, 'x' | 'z' | 'yaw'>

/** Nobody can tell a frog from a leaf further away than this, metres. */
export const FROGS_SEEN_FROM = 16
/** Around the eyes, metres: where frogs are looked for, how far those keep apart, and where they are given up. Who hides is given up sooner. */
const AROUND = { reach: 21, nearest: 4, apart: 2.5, lost: 25, lostHiding: 15 } as const
/** Seconds between two looks for a place for somebody. */
const LOOK_EVERY = 0.12
/** Seconds until one comes up that hides in the water already, and until the first call of a new one. */
const FIRST = { up: [2, 40], call: [0, 6] } as const

const NOTHING: readonly FrogNews[] = []

/**
 * The frogs around one player. They live at the edge of still water, leap into it when somebody comes near and come back
 * after a while of quiet. Nobody appears where somebody looks: new ones are there already, or come up out of the mud.
 * Nothing in the forest changes because of them.
 */
export class Pondlife implements Neighbours {
  /** Changed in place. */
  private readonly all: Creature[] = []
  private readonly habits: Habits
  private season: FrogLife | null = null
  private news = NOTHING
  /** Seconds until the next one may come, and until a place is looked for again. */
  private due = 0
  private untilLook = 0
  private lastId = 0

  constructor(private readonly shore: Shore, private readonly random: Random) { this.habits = new Habits(shore, random, this) }

  /** Also those who hide. */
  get frogs(): readonly Frog[] { return this.all }
  get life(): FrogLife | null { return this.season }

  /** Null: it is not the time of frogs. Also called when other settings have changed: then nobody comes any sooner. */
  configure(life: FrogLife | null): void {
    const { season: before } = this
    this.season = life
    if (life && (life.kind !== before?.kind || life.every !== before.every)) this.due = this.waitIn(life)
  }

  /** Returns what is to be heard of them. */
  step(dt: number, eyes: Eyes, walkers: readonly Walker[]): readonly FrogNews[] {
    this.news = NOTHING
    if (this.season === null && this.all.length === 0) return NOTHING
    for (const frog of this.all) this.habits.live(frog, dt, walkers)
    this.forget(eyes)
    if (this.season) this.invite(this.season, dt, eyes, walkers)
    return this.news
  }

  /** A noise: a stone falls into the water. `reach` in metres. */
  startle(x: number, z: number, reach: number): void {
    for (const frog of this.all) if (Math.hypot(frog.x - x, frog.z - z) < reach) this.habits.startle(frog)
  }

  isTaken({ x, z }: Seat, except: Creature | null = null): boolean {
    for (const frog of this.all) if (frog !== except && Math.hypot(frog.x - x, frog.z - z) < AROUND.apart) return true
    return false
  }
  tell(news: FrogNews): void { this.news = [...this.news, news] }

  /** Exponential: another one comes at any moment, however long ago the last one came. */
  private waitIn({ every }: FrogLife): number { return -Math.log(1 - this.random()) * every }

  /** Those who are left behind, and as soon as nobody sees them those whose season is over and those who are too many for this one. */
  private forget(eyes: Eyes): void {
    const most = this.season?.most ?? 0
    for (let n = this.all.length - 1; n >= 0; n--) {
      const frog = this.all[n]!
      const hides = frog.doing === 'hides'
      const isLost = Math.hypot(frog.x - eyes.x, frog.z - eyes.z) > (hides ? AROUND.lostHiding : AROUND.lost)
      const isOver = this.all.length > most || !isTimeOf(frog, this.season)
      if (isLost || (isOver && (hides || !this.isSeen(eyes, frog)))) this.all.splice(n, 1)
    }
  }

  private isSeen(eyes: Eyes, at: { readonly x: number; readonly z: number }): boolean { return canSee({ ...eyes, range: FROGS_SEEN_FROM }, at) }

  /** Looks for a place for one more, now and then. */
  private invite(life: FrogLife, dt: number, eyes: Eyes, walkers: readonly Walker[]): void {
    this.due -= dt
    this.untilLook -= dt
    if (this.due > 0 || this.untilLook > 0 || this.all.length >= life.most) return
    this.untilLook = LOOK_EVERY
    const { random } = this
    const [x, z] = [eyes.x + between(random, -1, 1) * AROUND.reach, eyes.z + between(random, -1, 1) * AROUND.reach]
    const seat = this.shore.seatFrom(x, z, random() < 0.5 ? 1 : -1, random)
    if (!seat || this.isTaken(seat) || isScared(walkers, seat.x, seat.z, SAFE)) return
    const metres = Math.hypot(seat.x - eyes.x, seat.z - eyes.z)
    if (metres > AROUND.reach) return
    this.due = this.waitIn(life)
    this.bring(life, seat, metres < AROUND.nearest || this.isSeen(eyes, seat))
  }

  /** In sight nobody may simply be there: such a one hides in the water and comes up later. */
  private bring({ kind, males, blue }: FrogLife, seat: Seat, isSeen: boolean): void {
    const { random, habits } = this
    const isMale = random() < males
    const frog = new Creature(++this.lastId, kind, isMale && random() < blue ? 'moorFrogBlue' : kind, isMale, traitsOf(random, isMale))
    frog.untilCall = between(random, ...FIRST.call)
    if (isSeen) habits.hideAt(frog, seat, between(random, ...FIRST.up))
    else habits.sit(frog, seat)
    this.all.push(frog)
  }
}
