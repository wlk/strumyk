import { visitsIn, type AnimalKind, type Voice } from '../../config/fauna'
import type { Season, Settings } from '../../config/settings'
import { levelDistance, type Vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { TreePlacement } from '../../world/layout'
import { alarmAt, lookBeforeFlight } from './alarm'
import { alongTheWay, headsFor, isTurning, whoIsMet } from './alongTheWay'
import { climbAway, escapeUpTree, isBehindTrunk } from './climbing'
import { appetite, Guests } from './feeding'
import { flyAway } from './flying'
import type { Habitat } from './habitat'
import { individual } from './individual'
import { opening } from './opening'
import { Pace } from './pace'
import { PLANS, type Member } from './plans'
import { advance, lookUp, restOfWay, setOut, stay, turnBack, watching, type Animal, type Leg } from './route'
import { eagerness } from './trust'
import { runAway, WALKERS, type Runner, type Scene } from './walking'
import { canSee, type Standpoint, type Watcher } from './watcher'

interface Visitor {
  readonly kind: AnimalKind
  readonly animal: Animal
  /** Seconds until it sets out. */
  readonly wait: number
  /** It has noticed the player and is on its way out. */
  readonly isLeaving: boolean
  /** It looks at the player and runs away after so many seconds. Null for one that is not frightened. */
  readonly alert: number | null
  /** It has found no way out. Seconds until it looks for one again, or goes on if nobody is there any more. */
  readonly cornered: number
  /** Nobody has seen or heard it yet. */
  readonly isNew: boolean
  /** The trees it climbs. */
  readonly trunks?: readonly TreePlacement[]
  /** It was there first and is more curious than afraid. */
  readonly isCurious: boolean
}
export interface Call { readonly voice: Voice; readonly position: Vec3 }

/** Somebody who moves faster than this is seen, m/s. */
const NOTICED = 0.5
const HIGH_IN_THE_SKY: ReadonlySet<AnimalKind> = new Set(['cranes', 'geese', 'buzzard'])
const BIRDS: ReadonlySet<AnimalKind> = new Set(['tits', 'blackbird', 'jay', 'woodpecker', 'bullfinches', 'kingfisher', 'mallards'])
const FLIGHT_SPEED = 9
/** Who does this is as fast as it can be already, or curled up. */
const FLIGHTS: ReadonlySet<Animal['action']> = new Set(['run', 'fly', 'climb', 'sit'])
/** The way it was on is only forgotten when it runs: until then it goes on looking, seconds. */
const BEWARE = 0.5
/** Looking for a way out takes a moment: who has found none waits so long before the next try, seconds. */
const TRIES_AGAIN = 1.2
const CURLED_UP = 7
/** Left behind this far away, metres. */
const LOST = 95
/** Somebody small may disappear in the undergrowth here, metres. */
const TOO_FAR_TO_TELL = 32
/** Seconds between two attempts to find a place for somebody, and the part of the usual time until the first visits. */
const RETRY = 0.5
const FIRST = [0.15, 0.9] as const
/** Around the usual time between two visits. */
const SPREAD = [0.67, 1.33] as const
/** With so many around, others wait. */
const CROWD = 14
/**
 * A camera on its flight meets somebody every so many seconds. They stand this far ahead of it, metres, and are forgotten so far behind
 * it. Where it turns round they are nearer: it looks the other way when they turn up.
 */
const MEETS = { every: [5, 9], ahead: [80, 92], turning: [20, 65], passed: 30 } as const
/** Those that it meets first after a jump, metres ahead. */
const MET_FIRST = [[18, 40], [42, 64], [66, 88]] as const
/** Slowest and fastest groups, in parts of the usual speed. */
const PACE = [0.86, 1.16] as const

/** Whether a camera on its flight has left somebody behind. It does not turn round for them. */
const hasPassed = (watcher: Watcher, at: Vec3): boolean => watcher.isCamera === true && (at.x - watcher.x) * headsFor(watcher) < -MEETS.passed && !canSee(watcher, at)

/**
 * Animals that live their own life around the player: they come from out of sight, follow a way that is planned
 * when they come, and leave again. Nothing in the game depends on them.
 */
export class Wildlife {
  private visitors: readonly Visitor[] = []
  private due: ReadonlyMap<AnimalKind, number> = new Map()
  private usual: ReadonlyMap<AnimalKind, number> = new Map()
  private climate: Pick<Settings, 'season' | 'weather'> | null = null
  private untilRetry = 0
  /** Seconds until a camera meets somebody again. */
  private untilMet = 0
  private lastId = 0
  private readonly pace = new Pace()
  private readonly guests = new Guests()

  constructor(private readonly habitat: Habitat, private readonly random: Random) {}

  get animals(): readonly Animal[] { return this.visitors.filter(({ wait }) => wait <= 0).map(({ animal }) => animal) }
  get kinds(): readonly AnimalKind[] { return [...new Set(this.visitors.map(({ kind }) => kind))] }

  configure({ season, weather }: Pick<Settings, 'season' | 'weather'>): void {
    if (this.climate?.season === season && this.climate.weather === weather) return
    this.climate = { season, weather }
    this.usual = visitsIn(this.climate)
    this.due = new Map([...this.usual].map(([kind, seconds]) => [kind, Math.min(this.due.get(kind) ?? Infinity, seconds * between(this.random, ...FIRST))]))
  }

  /** `at` is where the player stands and looks. Returns the calls to be heard. */
  step(dt: number, at: Standpoint, isFrozen = false): readonly Call[] {
    const scene: Scene = { habitat: this.habitat, random: this.random, isFrozen, watcher: { ...at, ...this.pace.follow(at, dt) } }
    const calls: Call[] = []
    this.visitors = this.visitors.flatMap((visitor) => {
      const next = this.live(visitor, scene, dt)
      const leg = next?.animal.legs[0]
      if (next && leg?.voice && next.wait <= 0 && (leg !== visitor.animal.legs[0] || visitor.isNew)) calls.push({ voice: leg.voice, position: next.animal.position })
      return next ? [{ ...next, isNew: next.wait > 0 }] : []
    })
    this.invite(scene, dt)
    if (scene.watcher.isCamera) this.accompany(scene, dt)
    return calls
  }

  /** Somebody comes right now if there is a place for them. */
  summon(kind: AnimalKind, season: Season, scene: Scene): boolean {
    const isHere = this.bring(kind, this.guests.plan(kind, scene, season) ?? PLANS[kind](scene, season))
    if (isHere) this.guests.came(kind)
    return isHere
  }

  /**
   * Somebody is there already when the walk begins, if there is a good place in view. Only before the first picture:
   * everybody else comes from out of sight.
   */
  open(season: Season, scene: Scene): boolean { return this.bring('roeDeer', opening(scene, season), true) }

  /** A camera has jumped to another part of the forest, and the picture is dark: whom it meets first is there already. */
  populate(season: Season, scene: Scene): void {
    for (const ahead of MET_FIRST) this.meet(season, scene, ahead, true)
    this.untilMet = between(this.random, ...MEETS.every)
  }

  private meet(season: Season, scene: Scene, ahead: readonly [near: number, far: number], isDark = false): boolean {
    const kind = whoIsMet(this.random, (one) => this.usual.has(one))
    return kind !== null && this.bring(kind, alongTheWay({ ...scene, isDark }, kind, season, ahead))
  }

  /** A camera is past every place after a few seconds. So that it sees somebody at all, they are there before it comes. */
  private accompany(scene: Scene, dt: number): void {
    this.untilMet -= dt
    if (this.untilMet > 0 || !this.climate) return
    const isCrowded = this.visitors.filter(({ kind }) => !HIGH_IN_THE_SKY.has(kind)).length > CROWD
    const isMet = !isCrowded && this.meet(this.climate.season, scene, isTurning(scene.watcher) ? MEETS.turning : MEETS.ahead)
    this.untilMet = isMet ? between(this.random, ...MEETS.every) : RETRY
  }

  private bring(kind: AnimalKind, members: readonly Member[] | null, isCurious = false): boolean {
    if (!members) return false
    // Those who come together keep together.
    const pace = between(this.random, ...PACE)
    this.visitors = [...this.visitors, ...members.filter(({ legs }) => legs.some(({ type }) => type === 'move')).map((member) => this.enter(kind, member, pace, isCurious))]
    return true
  }

  /** The scene for `summon` and `open`, for a player who stands still. */
  sceneAt(at: Standpoint, isFrozen = false): Scene {
    return { habitat: this.habitat, random: this.random, isFrozen, watcher: { ...at, speedX: 0, speedZ: 0 } }
  }

  private enter(kind: AnimalKind, { look, scale, legs, wait, trunks }: Member, pace: number, isCurious: boolean): Visitor {
    const self = individual(this.random, look)
    return { kind, wait, isCurious, isLeaving: false, alert: null, cornered: 0, isNew: true, animal: setOut({ id: ++this.lastId, look, scale: scale * self.size, self, legs, pace }), ...(trunks && { trunks }) }
  }

  private invite(scene: Scene, dt: number): void {
    this.untilRetry -= dt
    if (this.untilRetry > 0) return
    this.untilRetry += RETRY
    const passed = RETRY * eagerness(scene.watcher)
    this.due = new Map([...this.due].map(([kind, seconds]) => [kind, seconds - passed * appetite(kind, scene.watcher)]))
    if (this.visitors.length > CROWD) return
    const here = new Set(this.visitors.map(({ kind }) => kind))
    // At most one plan at a time: looking for a way takes a moment. Who waits longest comes first.
    const next = [...this.due].filter(([kind, seconds]) => seconds <= 0 && !here.has(kind)).toSorted(([, a], [, b]) => a - b)[0]
    if (!next || !this.climate) return
    const [kind] = next
    if (this.summon(kind, this.climate.season, scene)) this.due = new Map([...this.due, [kind, this.usual.get(kind)! * between(this.random, ...SPREAD)]])
    // Nobody must keep the others waiting because the place does not suit it.
    else this.due = new Map([...this.due, [kind, between(this.random, 0, 2)]])
  }

  private live(visitor: Visitor, scene: Scene, dt: number): Visitor | null {
    if (visitor.wait > 0) return { ...visitor, wait: visitor.wait - dt }
    const { kind } = visitor
    const { watcher } = scene
    const isMoving = !watcher.isCamera && Math.hypot(watcher.speedX, watcher.speedZ) > NOTICED
    const animal = advance(isMoving ? lookUp(visitor.animal) : visitor.animal, dt)
    if (HIGH_IN_THE_SKY.has(kind)) return animal.legs.length > 0 ? { ...visitor, animal } : null
    const distance = levelDistance(watcher, animal.position)
    if (distance > LOST || hasPassed(watcher, animal.position)) return null
    if (animal.legs.length === 0) return this.isGone(animal, scene, distance) ? null : this.leave({ ...visitor, animal }, scene)
    if (!visitor.isLeaving && this.isOver(kind, scene)) return this.leave({ ...visitor, animal }, scene)
    return this.beware({ ...visitor, animal }, scene, distance, dt)
  }

  /** It runs away from somebody who comes too close, and again from somebody who goes after it. Most look at them for a moment first. */
  private beware(visitor: Visitor, scene: Scene, distance: number, dt: number): Visitor {
    const { kind, animal, alert, isLeaving, isCurious } = visitor
    if (isLeaving && FLIGHTS.has(animal.action)) return visitor
    if (visitor.cornered > 0) return { ...visitor, cornered: visitor.cornered - dt }
    const shy = { kind, isCurious, shyness: animal.self.shyness }
    const alarm = alarmAt(shy, scene.watcher, animal.position)
    if (alert !== null && alert > 0) return { ...visitor, alert: alert - dt }
    if (alert === null && distance > alarm) return visitor
    const looks = alert === null && !isLeaving ? lookBeforeFlight(shy, distance, alarm) : null
    if (!looks) return this.startle({ ...visitor, alert: null }, scene)
    const seconds = between(this.random, ...looks)
    return { ...visitor, alert: seconds, animal: watching(animal, seconds + BEWARE) }
  }

  /** Nowhere to go: it looks at whoever is there. */
  private corner(visitor: Visitor): Visitor {
    return { ...visitor, cornered: TRIES_AGAIN, animal: watching(visitor.animal, TRIES_AGAIN + BEWARE) }
  }

  /** The season or the ice drives it away. */
  private isOver(kind: AnimalKind, { isFrozen }: Scene): boolean {
    return (this.climate !== null && !this.usual.has(kind)) || (isFrozen && kind === 'mallards')
  }

  private isGone({ position, up }: Animal, { watcher }: Scene, distance: number): boolean {
    return !canSee(watcher, position) || distance > TOO_FAR_TO_TELL || isBehindTrunk(watcher, position, up)
  }

  /** The player came too close. */
  private startle(visitor: Visitor, scene: Scene): Visitor {
    const { kind, animal } = visitor
    if (kind === 'hedgehog') return this.follow(visitor, [stay('sit', CURLED_UP), ...restOfWay(animal)])
    if (BIRDS.has(kind)) return animal.action === 'fly' ? visitor : this.follow(visitor, [flyAway(scene, animal.position, { speed: FLIGHT_SPEED, bounces: kind !== 'mallards' })])
    if (kind === 'squirrel') return this.startleSquirrel(visitor, scene)
    const { flight } = WALKERS[kind as Runner]
    const leg = runAway(scene, WALKERS[kind as Runner], animal.position, flight)
    return leg ? this.follow(visitor, [leg]) : this.corner(visitor)
  }

  private startleSquirrel(visitor: Visitor, scene: Scene): Visitor {
    const { animal } = visitor
    const isOnTrunk = Math.abs(animal.up.y) < 0.5
    if (isOnTrunk) {
      const back = animal.forward.y < 0 ? turnBack(animal, 'climb', 2.6) : null
      return back ? this.follow(visitor, [back]) : visitor
    }
    const escape = escapeUpTree(scene, animal.position)
    if (escape) return { ...this.follow(visitor, escape.legs), trunks: escape.trunks }
    const leg = runAway(scene, WALKERS.squirrel, animal.position, WALKERS.squirrel.flight)
    return leg ? this.follow(visitor, [leg]) : this.corner(visitor)
  }

  private follow(visitor: Visitor, legs: readonly Leg[]): Visitor { return { ...visitor, isLeaving: true, animal: { ...visitor.animal, legs, progress: 0 } } }

  /** At the end of its way, but still in view: it goes on until it is not. */
  private leave(visitor: Visitor, scene: Scene): Visitor | null {
    const { kind, animal, trunks = [] } = visitor
    const { position, up } = animal
    const [trunk] = trunks.toSorted((a, b) => levelDistance(position, a) - levelDistance(position, b))
    if (trunk && Math.abs(up.y) < 0.5) return this.follow(visitor, [climbAway(scene, trunk, position.y - trunk.y, Math.atan2(up.z, up.x))])
    if (BIRDS.has(kind)) return this.follow(visitor, [flyAway(scene, position, { speed: FLIGHT_SPEED, bounces: kind !== 'mallards' })])
    const walker = WALKERS[kind as Runner]
    const leg = runAway(scene, walker, position, walker.quick)
    // Nowhere to go: rest a little and try again.
    return this.follow(visitor, [leg ?? stay('stand', 3)])
  }
}
