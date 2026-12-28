import { isTimeOf, type FrogLife } from '../../config/frogs'
import { ease, lerp, smoothstep, turnBetween } from '../../core/math'
import { between, type Random } from '../../core/random'
import { isHushed, isScared, type Walker } from './alarm'
import type { Creature, FrogDoing } from './frog'
import { heightIn, leapOver, pitchIn } from './leap'
import type { Seat, Shore } from './shore'

/** What a frog lets others hear: its voice, or how it went into the water, with its speed and the depth there. */
export type FrogNews =
  | { readonly type: 'call'; readonly x: number; readonly y: number; readonly z: number }
  | { readonly type: 'plop'; readonly x: number; readonly y: number; readonly z: number; readonly vx: number; readonly vy: number; readonly vz: number; readonly depth: number }

/** Who is there, as far as one frog has to know. */
export interface Neighbours {
  /** Null while it is not the time of frogs. */
  readonly life: FrogLife | null
  /** Whether another one sits there already. */
  isTaken(seat: Seat, except: Creature): boolean
  tell(news: FrogNews): void
}

/** A place is safe from somebody who gets this many times as near as one that takes flight. */
export const SAFE = 1.6
/** Water in which a frog swims, and in which its head can come up from the mud, metres. In less than `AGROUND` one that floated lies on the bed. */
const AFLOAT = 0.03
const AGROUND = 0.015
const TO_RISE = 0.06
/** Whoever hides lies so far below the bed of the water that no picture of the ground is coarse enough to show it, metres. */
const BURIED = 0.1
/** The slope of the ground is that between two points so far from the middle of a frog, metres. */
const HALF = 0.04

/** Seconds until it takes flight: from somebody near, from a noise, and because its season is over. */
const FLINCH = { scared: [0.03, 0.28], startled: [0.05, 0.5], leaving: [0.3, 5] } as const
/** Directions compared to the straight way into the water, radians, and distances that a leap can have, metres. */
const LEAP = { turns: [0, -0.45, 0.45, -0.9, 0.9], metres: [0.45, 0.65, 0.85, 1.05], onLand: [0.22, 0.4] } as const
/** What makes a good place to land, in metres of water: so much for every metre away from somebody, and luck. */
const LANDING = { deepest: 0.35, away: 0.12, enough: 4, luck: 0.12 } as const
/** Under water: how far and how long it swims, when it is down at the bed and when it begins to dig itself in, in parts of its way. */
const DIVE = { metres: [0.6, 1.15], little: 0.45, seconds: [1.2, 1.8], down: 0.4, digs: 0.7, over: 0.012, ahead: 0.1, luck: 0.03, steep: 0.6 } as const
/** Seconds in the mud, and how long it stays there at least after a noise. It comes up so many metres from where it went down. */
const HIDES = { usual: [18, 55], wary: [7, 16], tries: 8, metres: [0.3, 2.4] } as const
const RISES = { seconds: [1.6, 2.6], steep: 0.8 } as const
/** Seconds that it only looks out of the water, how long it then tries to find a place on land, and how far from here along the stream. */
const FLOATS = { seconds: [10, 40], seeks: 9, every: 0.5, along: 1.5 } as const
/** Metres per second, seconds of one stroke, how much it slows down between two of them, 0..1, and the longest way to a seat, metres. */
export const SWIM = { speed: 0.24, stroke: 0.85, glide: 0.8, furthest: 3.5 } as const
/** Out of the water it climbs over the edge in one small leap: metres before the edge, and its angle. */
const CLIMB = { before: 0.1, angle: 0.95 } as const
/** Seconds between two small turns of one that sits, how far off the way to the water it looks, radians, and how fast it turns. */
const TURNS = { every: [5, 24], first: [1.5, 6], most: 0.95, rate: 9 } as const
const CALL_SECONDS = 1.6
/** Around the usual time between two calls. */
const RHYTHM = [0.6, 1.4] as const

type Walkers = readonly Walker[]

/** What frogs do, one step after the other. */
export class Habits {
  constructor(private readonly shore: Shore, private readonly random: Random, private readonly others: Neighbours) {}

  live(frog: Creature, dt: number, walkers: Walkers): void {
    frog.before.x = frog.x
    frog.before.y = frog.y
    frog.before.z = frog.z
    frog.since += dt
    frog.calling = Math.max(0, frog.calling - dt / CALL_SECONDS)
    frog.yaw += turnBetween(frog.yaw, frog.wantedYaw) * ease(TURNS.rate, dt)
    this.ways[frog.doing](frog, dt, walkers)
  }

  /** A noise in the water beside it. */
  startle(frog: Creature): void {
    frog.calm = 0
    frog.flinch = Math.min(frog.flinch, between(this.random, ...FLINCH.startled))
    frog.untilUp = Math.max(frog.untilUp, between(this.random, ...HIDES.wary))
  }

  /** It is there already, and looks at the water. */
  sit(frog: Creature, { x, z, toX, toZ }: Seat): void {
    frog.put(x, this.shore.heightAt(x, z), z)
    frog.way.x = toX
    frog.way.z = toZ
    this.look(frog)
    frog.yaw = frog.wantedYaw
    this.settle(frog)
  }

  /** It lies in the mud for so many seconds. */
  hide(frog: Creature, seconds: number): void {
    frog.begin('hides')
    frog.untilUp = seconds
  }

  /** Where one hides that belongs to a seat. */
  hideAt(frog: Creature, { x, z, toX, toZ }: Seat, seconds: number): void {
    const [px, pz] = [x + toX * DIVE.metres[1], z + toZ * DIVE.metres[1]]
    frog.put(px, this.shore.heightAt(px, pz) - BURIED, pz)
    this.hide(frog, seconds)
  }

  private readonly ways: Readonly<Record<FrogDoing, (frog: Creature, dt: number, walkers: Walkers) => void>> = {
    sits: (frog, dt, walkers) => {
      if (this.takesFlight(frog, dt, walkers)) return this.leap(frog, walkers)
      this.sing(frog, dt, walkers)
      frog.untilTurn -= dt
      if (frog.untilTurn > 0) return
      frog.untilTurn = between(this.random, ...TURNS.every)
      this.look(frog)
      // Somebody may have dug here, or a dam has raised the water.
      this.rest(frog)
      if (this.shore.depthAt(frog.x, frog.z) > AFLOAT) this.float(frog)
    },
    leaps: (frog) => {
      this.fly(frog)
      if (frog.share < 1) return
      const depth = this.shore.depthAt(frog.x, frog.z)
      if (depth <= AFLOAT) return this.settle(frog)
      this.plop(frog, depth)
      this.dive(frog)
    },
    dives: (frog) => {
      const { share, from, to } = frog
      const along = 1 - (1 - share) ** 2
      frog.x = lerp(from.x, to.x, along)
      frog.z = lerp(from.z, to.z, along)
      const deep = Math.min(from.y, this.shore.heightAt(frog.x, frog.z) + DIVE.over)
      const down = smoothstep(0, DIVE.down, share)
      frog.y = lerp(from.y, deep, down) - (BURIED + DIVE.over) * smoothstep(DIVE.digs, 1, share)
      frog.pitch = -DIVE.steep * (1 - down)
      if (share === 1) this.hide(frog, between(this.random, ...HIDES.usual))
    },
    hides: (frog, dt, walkers) => {
      if (isHushed(walkers, frog.x, frog.z) || isScared(walkers, frog.x, frog.z, SAFE)) frog.untilUp = Math.max(frog.untilUp, HIDES.wary[0])
      frog.untilUp -= dt
      if (frog.untilUp <= 0) this.rise(frog, walkers)
    },
    rises: (frog, dt, walkers) => {
      if (this.takesFlight(frog, dt, walkers)) return this.dive(frog)
      frog.y = lerp(this.shore.heightAt(frog.x, frog.z) - BURIED, this.shore.levelAt(frog.x, frog.z), smoothstep(0, 1, frog.share))
      frog.pitch = RISES.steep * (1 - smoothstep(0.5, 1, frog.share))
      if (frog.share === 1) this.float(frog)
    },
    floats: (frog, dt, walkers) => {
      if (this.takesFlight(frog, dt, walkers)) return this.dive(frog)
      // Somebody has opened a dam or dug a trench.
      if (this.shore.depthAt(frog.x, frog.z) < AGROUND) return this.settle(frog)
      frog.y = this.shore.levelAt(frog.x, frog.z)
      this.sing(frog, dt, walkers)
      if (frog.share < 1) return
      frog.untilTurn -= dt
      if (frog.untilTurn > 0) return
      frog.untilTurn = FLOATS.every
      if (!this.setOut(frog, walkers) && frog.since > frog.lasts + FLOATS.seeks) this.dive(frog)
    },
    swims: (frog, dt, walkers) => {
      if (this.takesFlight(frog, dt, walkers)) return this.dive(frog)
      // Every stroke pushes it ahead, then it glides.
      const glide = (SWIM.glide * SWIM.stroke * Math.sin((2 * Math.PI * frog.since) / SWIM.stroke)) / (2 * Math.PI)
      const along = Math.min(1, (frog.since - glide) / frog.lasts)
      frog.x = lerp(frog.from.x, frog.to.x, along)
      frog.z = lerp(frog.from.z, frog.to.z, along)
      frog.y = this.shore.levelAt(frog.x, frog.z)
      if (frog.share < 1) return
      if (frog.goal) this.leapTo(frog, 'climbs', frog.goal.x, frog.goal.z, CLIMB.angle)
      else this.float(frog)
    },
    climbs: (frog) => {
      this.fly(frog)
      if (frog.share === 1) this.settle(frog)
    },
  }

  /** It takes a moment until a frog has noticed somebody, so they do not all leave at once. */
  private takesFlight(frog: Creature, dt: number, walkers: Walkers): boolean {
    if (frog.flinch === Infinity) {
      if (isScared(walkers, frog.x, frog.z, frog.self.shyness)) frog.flinch = between(this.random, ...FLINCH.scared)
      else if (!isTimeOf(frog, this.others.life)) frog.flinch = between(this.random, ...FLINCH.leaving)
    }
    frog.flinch -= dt
    return frog.flinch <= 0
  }

  // ---- on land and through the air ----

  private settle(frog: Creature): void {
    frog.begin('sits')
    this.rest(frog)
    frog.untilTurn = between(this.random, ...TURNS.first)
  }

  private rest(frog: Creature): void {
    const { x, z, slope } = frog
    const { shore } = this
    frog.y = shore.heightAt(x, z)
    slope.x = (shore.heightAt(x + HALF, z) - shore.heightAt(x - HALF, z)) / (2 * HALF)
    slope.z = (shore.heightAt(x, z + HALF) - shore.heightAt(x, z - HALF)) / (2 * HALF)
  }

  /** About toward the water, now a little more to one side and now to the other. */
  private look(frog: Creature): void {
    frog.face(frog.way.x, frog.way.z)
    frog.wantedYaw += between(this.random, -TURNS.most, TURNS.most)
  }

  private leap(frog: Creature, walkers: Walkers): void {
    const { x, z } = this.landingOf(frog, walkers)
    this.leapTo(frog, 'leaps', x, z)
  }

  private leapTo(frog: Creature, doing: 'leaps' | 'climbs', x: number, z: number, angle?: number): void {
    const y = this.shore.levelAt(x, z)
    frog.flight = leapOver(Math.max(0.05, Math.hypot(x - frog.x, z - frog.z)), y - frog.y, angle)
    frog.begin(doing, frog.flight.seconds)
    frog.to.x = x
    frog.to.y = y
    frog.to.z = z
    frog.face(x - frog.x, z - frog.z)
  }

  private fly(frog: Creature): void {
    const { share, lasts, from, to, flight } = frog
    frog.x = lerp(from.x, to.x, share)
    frog.z = lerp(from.z, to.z, share)
    frog.y = share === 1 ? to.y : from.y + heightIn(flight, share * lasts)
    frog.pitch = pitchIn(flight, share * lasts)
  }

  /** Into deep water, and away from whoever is near. */
  private landingOf(frog: Creature, walkers: Walkers): { readonly x: number; readonly z: number } {
    const { shore, random } = this
    const { x, z, way } = frog
    const straight = Math.atan2(way.z, way.x)
    let [best, goal] = [-Infinity, { x, z }]
    for (const turn of LEAP.turns) for (const metres of LEAP.metres) {
      const [px, pz] = [x + Math.cos(straight + turn) * metres, z + Math.sin(straight + turn) * metres]
      const depth = shore.depthAt(px, pz)
      if (depth <= AFLOAT || !shore.isFree(px, pz)) continue
      const good = Math.min(LANDING.deepest, depth) + LANDING.away * Math.min(LANDING.enough, distanceTo(nearestOf(walkers, px, pz), px, pz)) + LANDING.luck * random()
      if (good > best) [best, goal] = [good, { x: px, z: pz }]
    }
    return best > -Infinity ? goal : this.awayOnLand(frog, walkers)
  }

  /** There is no water any more: away in smaller leaps. */
  private awayOnLand({ x, z, way }: Creature, walkers: Walkers): { readonly x: number; readonly z: number } {
    const from = nearestOf(walkers, x, z)
    const angle = (from ? Math.atan2(z - from.z, x - from.x) : Math.atan2(way.z, way.x)) + between(this.random, -0.5, 0.5)
    const metres = between(this.random, ...LEAP.onLand)
    return { x: x + Math.cos(angle) * metres, z: z + Math.sin(angle) * metres }
  }

  private plop({ x, y, z, from, to, flight }: Creature, depth: number): void {
    const metres = Math.hypot(to.x - from.x, to.z - from.z)
    // It comes down as fast as it would after a rise to the highest point of its way.
    const vy = (2 * (to.y - from.y)) / flight.seconds - flight.up
    this.others.tell({ type: 'plop', x, y, z, vx: (flight.ahead * (to.x - from.x)) / metres, vy, vz: (flight.ahead * (to.z - from.z)) / metres, depth })
  }

  // ---- in the water ----

  /** Down to the bed and on toward deeper water, mostly straight ahead, and into the mud. */
  private dive(frog: Creature): void {
    const { shore, random } = this
    const heading = -frog.wantedYaw
    let [best, x, z, metres] = [-Infinity, 0, 0, 0]
    for (let n = 0; n < 8; n++) {
      const angle = heading + (n * Math.PI) / 4
      const [dx, dz] = [Math.cos(angle), Math.sin(angle)]
      const [near, far] = [shore.depthAt(frog.x + dx * DIVE.little, frog.z + dz * DIVE.little), shore.depthAt(frog.x + dx * DIVE.metres[1], frog.z + dz * DIVE.metres[1])]
      if (near <= AFLOAT) continue
      const good = near + far + DIVE.ahead * Math.cos(angle - heading) + DIVE.luck * random()
      if (good > best) [best, x, z, metres] = [good, dx, dz, far > AFLOAT ? between(random, ...DIVE.metres) : DIVE.little]
    }
    frog.begin('dives', between(random, ...DIVE.seconds))
    frog.to.x = frog.x + x * metres
    frog.to.z = frog.z + z * metres
    if (metres > 0) frog.face(x, z)
  }

  /** Up again, somewhere around the place where it went down. */
  private rise(frog: Creature, walkers: Walkers): void {
    const { shore, random } = this
    for (let n = 0; n < HIDES.tries; n++) {
      const [angle, metres] = [random() * 2 * Math.PI, between(random, ...HIDES.metres)]
      const [x, z] = [frog.x + Math.cos(angle) * metres, frog.z + Math.sin(angle) * metres]
      if (shore.depthAt(x, z) < TO_RISE || !shore.isStill(x, z) || !shore.isFree(x, z) || isScared(walkers, x, z, SAFE)) continue
      frog.put(x, shore.heightAt(x, z) - BURIED, z)
      frog.yaw = frog.wantedYaw = random() * 2 * Math.PI
      return frog.begin('rises', between(random, ...RISES.seconds))
    }
    frog.untilUp = HIDES.wary[0]
  }

  private float(frog: Creature): void {
    frog.begin('floats', between(this.random, ...FLOATS.seconds))
    frog.untilTurn = 0
  }

  /** Looks for a place on land and swims there. */
  private setOut(frog: Creature, walkers: Walkers): boolean {
    const { shore, random } = this
    const seat = shore.seatFrom(frog.x + between(random, -FLOATS.along, FLOATS.along), frog.z, random() < 0.5 ? 1 : -1, random)
    if (!seat || isScared(walkers, seat.x, seat.z, SAFE) || this.others.isTaken(seat, frog)) return false
    const back = CLIMB.before + this.toWater(seat)
    const [x, z] = [seat.x + seat.toX * back, seat.z + seat.toZ * back]
    const metres = Math.hypot(x - frog.x, z - frog.z)
    if (metres > SWIM.furthest || !this.isOpen(frog, x, z)) return false
    frog.begin('swims', Math.max(1, Math.round(metres / SWIM.speed / SWIM.stroke)) * SWIM.stroke)
    frog.to.x = x
    frog.to.z = z
    frog.way.x = seat.toX
    frog.way.z = seat.toZ
    frog.goal = seat
    frog.face(x - frog.x, z - frog.z)
    return true
  }

  /** Metres from a seat to water in which it can swim. */
  private toWater({ x, z, toX, toZ }: Seat): number {
    let metres = 0
    while (metres < 0.4 && this.shore.depthAt(x + toX * metres, z + toZ * metres) <= AFLOAT) metres += 0.03
    return metres
  }

  private isOpen({ x, z }: Creature, toX: number, toZ: number): boolean {
    for (const share of [0.25, 0.5, 0.75, 1]) if (this.shore.depthAt(lerp(x, toX, share), lerp(z, toZ, share)) <= AFLOAT / 2) return false
    return true
  }

  // ---- voices ----

  private sing(frog: Creature, dt: number, walkers: Walkers): void {
    const { life } = this.others
    if (!life || life.calls === 0 || !frog.isMale) return
    frog.calm = isHushed(walkers, frog.x, frog.z) ? 0 : frog.calm + dt
    frog.untilCall -= dt
    if (frog.calm < frog.self.patience || frog.untilCall > 0) return
    frog.untilCall = (60 / life.calls) * between(this.random, ...RHYTHM)
    frog.calling = 1
    this.others.tell({ type: 'call', x: frog.x, y: frog.y, z: frog.z })
  }
}

const distanceTo = (walker: Walker | null, x: number, z: number): number => (walker ? Math.hypot(walker.x - x, walker.z - z) : Infinity)
const nearestOf = (walkers: Walkers, x: number, z: number): Walker | null => {
  let nearest: Walker | null = null
  for (const walker of walkers) if (distanceTo(walker, x, z) < distanceTo(nearest, x, z)) nearest = walker
  return nearest
}
