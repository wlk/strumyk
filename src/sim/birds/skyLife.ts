import type { Voice } from '../../config/fauna'
import { HABITS, paceOf, trafficIn, type Manner, type Passing, type SkyBird, type SkyTraffic } from '../../config/skyBirds'
import type { Settings } from '../../config/settings'
import { levelDistance, type Vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { Habitat } from '../fauna/habitat'
import { Pace } from '../fauna/pace'
import { Airspace } from './airspace'
import { birdAt, birdSpot, isOver, type Passage } from './flight'
import { flockOf, type Member } from './flocks'
import { huntOver, HUNTING_GROUNDS, type HuntingGround } from './hunting'
import { planWay, widthOf, type SkyWatcher } from './passages'
import type { Way } from './track'

type Span = readonly [least: number, most: number]
/** Somebody on foot, or a camera that flies through the forest. */
type Who = 'walker' | 'camera'
/** Seconds from one passage to the next on a fine day. */
const EVERY: Readonly<Record<Who, Span>> = { walker: [36, 66], camera: [4, 8] }
/** The first one after a walk begins, or after a jump to another place, seconds. */
const FIRST: Readonly<Record<Who, Span>> = { walker: [8, 20], camera: [0.5, 2] }
/** And after nobody has found a way there, as between trunks that stand close to each other. A camera is soon somewhere else, seconds. */
const AGAIN: Readonly<Record<Who, Span>> = { walker: [3, 6], camera: [0.6, 1.5] }
/** No more flocks than these at a time. */
const MOST: Readonly<Record<Who, number>> = { walker: 2, camera: 6 }
const whoIs = ({ isCamera }: Pick<SkyWatcher, 'isCamera'>): Who => (isCamera ? 'camera' : 'walker')
/** A way between the trunks is looked for so many times. */
const TRIES = 16
const SUMMONS = 80
/** Birds hunt over water that is no further away than this, metres along the stream, and are left behind a little later. */
const AT_HOME = { from: 125, until: 150 } as const
/** Looking who is missing there takes place this often, seconds. */
const COUNTS = 0.25
/** Whoever turns up this far away has jumped, metres. */
const JUMP = 40
/** Calls are heard up to this far away, metres, and come again after so many seconds: from a flock, and from birds that stay. */
const HEARD = 85
const CALLS: Readonly<Record<'passing' | 'hunting', Span>> = { passing: [2.2, 5.5], hunting: [6, 15] }
/** Looking who calls takes place this often, seconds. */
const LISTENS = 0.25

export interface SkyCall { readonly voice: Voice; readonly position: Vec3 }
/** Birds that stay over some water. */
interface Resident extends Passage { readonly ground: HuntingGround }
/** A bird that is missing over some water. */
type Missing = Pick<Resident, 'ground' | 'bird'>
type Flight = Passage | Resident
const isResident = (flight: Flight): flight is Resident => 'ground' in flight

/** A camera flies below the crowns and hardly looks up. Whoever is seen from there passes more often, compared to a walk. */
const FROM_BELOW: Readonly<Record<Manner, number>> = { along: 2, through: 1.8, over: 0.5, circles: 1, journey: 1 }
/** Cranes and geese on their journey visit walkers as animals do, see `config/fauna.ts`. */
const suited = (passing: readonly Passing[], isCamera: boolean): readonly Passing[] =>
  (isCamera ? passing.map(([bird, manner, share]): Passing => [bird, manner, share * FROM_BELOW[manner]]) : passing.filter(([, manner]) => manner !== 'journey'))

const NOBODY: SkyTraffic = { passing: [], bustle: 0, hunting: {} }

/** One of them, by how often they come. */
const chosen = (passing: readonly Passing[], roll: number): Passing | null => {
  let left = roll * passing.reduce((sum, [, , share]) => sum + share, 0)
  return passing.find(([, , share]) => (left -= share) <= 0) ?? passing.at(-1) ?? null
}

/**
 * Birds in the air over the forest. They come from where nobody sees them, pass, and are gone; over open water some stay for as
 * long as it is their season. Nothing in the game depends on them, and everybody in a room sees birds of their own.
 */
export class SkyLife {
  private now = 0
  private flights: readonly Flight[] = []
  private traffic = NOBODY
  /** Seconds until somebody passes. */
  private due: number | null = null
  /** Who that is going to be, and how often a way for them is still looked for before others get their turn. */
  private next: { readonly passing: Passing | null; readonly tries: number } | null = null
  /** The way over the water that somebody is looking for, a little of it in every step. Then it is the turn of the next one. */
  private search: (Missing & { readonly work: Generator<void, Way | null> }) | null = null
  private turns = 0
  private untilCounted = 0
  private untilHeard = 0
  private lastId = 0
  /** When each of them calls next. */
  private voices: ReadonlyMap<number, number> = new Map()
  private before: Pick<SkyWatcher, 'x' | 'z' | 'isCamera'> | null = null
  private readonly pace = new Pace()
  private readonly air: Airspace

  constructor(habitat: Habitat, private readonly random: Random) { this.air = new Airspace(habitat) }

  /** Seconds since the walk began. */
  get time(): number { return this.now }
  get passages(): readonly Passage[] { return this.flights }

  configure(climate: Pick<Settings, 'season' | 'weather'>): void {
    this.traffic = trafficIn(climate)
    this.next = this.search = null
    this.untilCounted = 0
  }

  /** `at` is who looks at the sky, and from where. Returns the calls to be heard. */
  step(dt: number, at: Omit<SkyWatcher, 'speedX' | 'speedZ'>): readonly SkyCall[] {
    this.now += dt
    this.arrive(at)
    const watcher: SkyWatcher = { ...at, ...this.pace.follow(at, dt) }
    this.flights = this.flights.filter((flight) => !isOver(flight, this.now) && !(isResident(flight) && !this.isNear(flight.ground, watcher, AT_HOME.until)))
    this.pass(watcher, dt)
    this.settle(watcher, dt)
    this.untilHeard -= dt
    if (this.untilHeard > 0) return []
    this.untilHeard = LISTENS
    return this.listen(watcher)
  }

  /** After a jump to another place nobody knows who was in the air there. */
  private arrive(at: Pick<SkyWatcher, 'x' | 'z' | 'isCamera'>): void {
    const { before } = this
    this.before = { x: at.x, z: at.z, isCamera: at.isCamera }
    if (before && before.isCamera === at.isCamera && levelDistance(at, before) < JUMP) return
    this.flights = []
    this.search = null
    this.due = between(this.random, ...FIRST[whoIs(at)])
  }

  private isNear({ from, to }: HuntingGround, { x }: Pick<SkyWatcher, 'x'>, reach: number): boolean { return x > from - reach && x < to + reach }

  /** Somebody passes from time to time. At most one way is looked for in a step: that takes a moment, and often there is none between the trunks. */
  private pass(watcher: SkyWatcher, dt: number): void {
    const { traffic: { passing, bustle }, random } = this
    const who = whoIs(watcher)
    this.due = (this.due ?? 0) - dt * bustle
    if (this.due > 0 || this.flights.filter((flight) => !isResident(flight)).length >= MOST[who]) return
    this.next ??= { passing: chosen(suited(passing, watcher.isCamera), random()), tries: TRIES }
    const { passing: next, tries } = this.next
    const way = next && planWay({ air: this.air, random, watcher }, next[0], next[1])
    this.next = way || tries <= 1 ? null : { passing: next, tries: tries - 1 }
    if (!way) {
      if (!this.next) this.due = between(random, ...AGAIN[who])
      return
    }
    this.add({ bird: next[0], track: way.track, speed: paceOf(next[0], next[1]), members: flockOf(random, HABITS[next[0]], widthOf(next[1]), way.beside) })
    this.due = between(random, ...EVERY[who])
  }

  /** Somebody passes right now, if there is a way for them. For tests and pictures. */
  summon(bird: SkyBird, manner: Manner, at: Omit<SkyWatcher, 'speedX' | 'speedZ'>): boolean {
    const { air, random } = this
    const scene = { air, random, watcher: { ...at, speedX: 0, speedZ: 0 } }
    for (let n = 0; n < SUMMONS; n++) {
      const way = planWay(scene, bird, manner)
      if (!way) continue
      this.add({ bird, track: way.track, speed: paceOf(bird, manner), members: flockOf(random, HABITS[bird], widthOf(manner), way.beside) })
      return true
    }
    return false
  }

  /** Over open water nearby there are as many as belong to the season. */
  private settle(watcher: SkyWatcher, dt: number): void {
    const { search, random } = this
    if (search) {
      const { ground, bird, work } = search
      const { done, value: way } = work.next()
      if (!done) return
      this.search = null
      this.untilCounted = 0
      if (way) this.add({ bird, track: way.track, speed: HABITS[bird].speed, ground, members: this.alone(bird, way) })
      return
    }
    this.untilCounted -= dt
    if (this.untilCounted > 0) return
    this.untilCounted = COUNTS
    const missing = this.count(watcher)
    if (missing.length === 0) return
    const { ground, bird } = missing[this.turns++ % missing.length]!
    this.search = { ground, bird, work: huntOver(this.air, random, ground, bird) }
  }

  /** One bird somewhere on its round. */
  private alone(bird: SkyBird, { track, beside }: Way): readonly Member[] {
    return flockOf(this.random, { ...HABITS[bird], flock: [1, 1] }, 1, beside).map((member) => ({ ...member, behind: this.random() * track.length, above: 0 }))
  }

  /** Who is missing there. Those who are too many since season or weather have changed leave. */
  private count(watcher: SkyWatcher): readonly Missing[] {
    const { hunting } = this.traffic
    const [missing, leaving]: [Missing[], Set<Flight>] = [[], new Set()]
    for (const ground of HUNTING_GROUNDS) for (const [bird, usual] of Object.entries(ground.birds) as [SkyBird, number][]) {
      const there = this.flights.filter((flight) => isResident(flight) && flight.ended === null && flight.ground === ground && flight.bird === bird)
      const wanted = Math.round(usual * (hunting[bird] ?? 0))
      for (const flight of there.slice(wanted)) leaving.add(flight)
      if (there.length < wanted && this.isNear(ground, watcher, AT_HOME.from)) missing.push({ ground, bird })
    }
    if (leaving.size > 0) this.flights = this.flights.map((flight) => (leaving.has(flight) ? { ...flight, ended: this.now } : flight))
    return missing
  }

  private add(flight: Pick<Flight, 'bird' | 'track' | 'speed' | 'members'> & { readonly ground?: HuntingGround }): void {
    this.flights = [...this.flights, { ...flight, id: ++this.lastId, began: this.now, ended: null }]
  }

  /** Who is near enough lets be heard who is there, now and then. */
  private listen({ x, z }: SkyWatcher): readonly SkyCall[] {
    const calls: SkyCall[] = []
    const spot = birdSpot()
    this.voices = new Map(this.flights.flatMap((flight): readonly (readonly [number, number])[] => {
      const { voice } = HABITS[flight.bird]
      if (!voice) return []
      const seconds = isResident(flight) ? CALLS.hunting : CALLS.passing
      const next = this.voices.get(flight.id) ?? this.now + between(this.random, 0, seconds[1])
      const isHeard = next <= this.now && birdAt(flight, flight.members[0]!, this.now, null, spot) && Math.hypot(spot.x - x, spot.z - z) < HEARD
      if (isHeard) calls.push({ voice, position: { x: spot.x, y: spot.y, z: spot.z } })
      return [[flight.id, isHeard ? this.now + between(this.random, ...seconds) : next]]
    }))
    return calls
  }
}
