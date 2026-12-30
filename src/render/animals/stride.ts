import { clamp, clamp01, ease, fraction, smoothstep } from '../../core/math'
import type { Animal } from '../../sim/fauna/route'
import type { Floor, Lie } from './footing'

/** One way of putting four feet down. Feet are always named in this order: front right, front left, hind right, hind left. */
export interface Pattern {
  /** When each foot touches the ground, in parts of a cycle. */
  readonly starts: readonly [number, number, number, number]
  /** Share of a cycle that a foot stays on the ground. */
  readonly down: number
  /** Furthest that a leg swings ahead of its joint and behind it, radians. */
  readonly sweep: number
  /** How high feet are lifted, in parts of the leg. */
  readonly lift: number
  /** How much lower the body is carried than at rest, in parts of the leg: only a bent leg can give and push. */
  readonly crouch: number
  /** Rise of shoulders or hips over a foot on the ground, in parts of the leg: above 0 they vault over it as in walking, below 0 they sink onto it as in running. */
  readonly spring: number
}

/** One foot after the other, three on the ground most of the time: hind right, front right, hind left, front left. */
const WALK: Pattern = { starts: [0.25, 0.75, 0, 0.5], down: 0.64, sweep: 0.36, lift: 0.11, crouch: 0.03, spring: 0.012 }
/** Two feet across the body at once, and a moment in the air between them. */
const TROT: Pattern = { starts: [0, 0.5, 0.5, 0], down: 0.45, sweep: 0.46, lift: 0.2, crouch: 0.05, spring: -0.03 }
/**
 * Hind feet push together, front feet land together. `apart`: the feet of a pair land so long after each other;
 * `flight`: front feet land so long after hind feet. Both in parts of a cycle.
 */
export const leaping = (apart: number, flight: number): Pattern => ({ starts: [flight, flight + apart, 0, apart], down: 0.3, sweep: 0.62, lift: 0.3, crouch: 0.08, spring: -0.045 })

const WAYS = ['walk', 'trot', 'leap'] as const
type Way = (typeof WAYS)[number]
const FEET = [0, 1, 2, 3] as const
/** What is mixed while one way of going becomes another. */
const MIXED = ['down', 'sweep', 'lift', 'crouch', 'spring'] as const

/** What the stride has to know about a body. Lengths in the units of the body. */
export interface Build {
  /** Height of the hips. */
  readonly leg: number
  /** Where the soles are when it stands: ahead of the middle and to its right. */
  readonly homes: readonly (readonly [x: number, z: number])[]
  /** The top joint of every leg: how far ahead of the sole and how high above the lowest joint it is at rest, how far the leg reaches, and the share of the way to its foot that the joint glides along. */
  readonly tops: readonly { readonly ahead: number; readonly high: number; readonly reach: number; readonly glides: number }[]
  /** Length of its strides compared to others with legs like these. */
  readonly stride: number
  /** How it runs; who cannot leap trots. */
  readonly leap: Pattern | null
  /** 0..1: keeps those of a herd out of step. */
  readonly seed: number
}

export interface Motion {
  /** Seconds since the last time. */
  dt: number
  action: Animal['action']
  /** Metres per second. */
  speed: number
  /** Height of its hips in metres: long legs take long steps. */
  height: number
  /** Where the body went since the last time: ahead, to its right and up in its own units, and radians turned to the left. */
  along: number
  aside: number
  rise: number
  turn: number
  floor: Floor
}

export interface Foot {
  /** Where its sole is, seen from the body: ahead, above the ground and to the right. */
  x: number
  y: number
  z: number
  /** 0 on the ground; in the air the part of its way that is done. */
  air: number
  /** In the air: where it left the ground and where it will meet it again, and how high the ground is there. */
  fromX: number
  fromY: number
  fromZ: number
  toX: number
  toY: number
  toZ: number
}
interface Step extends Foot { /** Parts of a cycle that the way through the air takes. */ span: number; /** Back to where it stands at rest, in so many seconds. */ home: number }

const GRAVITY = 9.81
/** Stride length over height of the hips is 2.3 times (v² / g h) to the power of 0.3, from mice to horses (Alexander 1984). */
const STRIDES = { factor: 2.3, power: 0.3, shortest: 0.45 } as const
/** How fast one way of going becomes another, and how fast the body takes up and gives up its gait, per second. */
const CHANGE = { way: 5, go: 7, rest: 4 } as const
/** A foot is not lifted for less than this part of its time in the air: it waits for the next cycle. */
const WORTH = 0.35
/** Left behind further than this, in parts of half a step, a foot is lifted at once. So is one that is out of reach by this part of the leg. */
const OVERDUE = { steps: 1.35, reach: 0.03 } as const
/** Seconds: no foot hangs in the air longer than this, and one of somebody who has stopped comes down in this time. */
const AIRBORNE = { longest: 0.55, stopping: 0.26 } as const
/** At rest a foot further from its place than this, in parts of the leg, is put there in so many seconds, half as high as in a step, and the next one waits. */
const TIDY = { far: 0.2, seconds: 0.34, pause: 0.22, lift: 0.5 } as const
/** Feet do not stand side by side like those of a toy: each a little before or behind, in parts of the leg. */
const STANCE = [0.07, -0.05, -0.04, 0.06] as const
/** How much of the speed of the ground a foot still has when it has left it. All of it would make a leg trail far behind, stiff as a stick. */
const LEAVING = 0.45
/** Most that a step is turned to where the way bends, radians. */
const BEND = 0.5
/**
 * Further than this in one go is no step but another place: so many lengths of the leg, and so many times the way that
 * its speed allows. The speed has to count: a squirrel in flight covers three of its legs between two slow pictures.
 */
const JUMP = { steps: 3, speeds: 3 } as const
/**
 * No step is longer than the leg: at its ends the body may sink by this part of the leg, less where it is steep, the leg is used up to
 * this share of its reach, and a step is never shorter than this part of the leg.
 */
const WITHIN = { give: 0.04, reach: 0.97, least: 0.12 } as const
/** Just off the ground. */
const LIFTED = 1e-4
/** On a slope a foot that steps up is raised in the first part of its way through the air, and one that steps down goes down in the last: neither meets an edge. */
const LEDGE = 0.7
/** Steps get shorter by this share where it is as steep as anybody walks. */
const STEEP = 0.5

const wayOf = (action: Animal['action'], leaps: boolean): Way | null =>
  action === 'walk' ? 'walk' : action === 'trot' ? 'trot' : action === 'run' || action === 'hop' || action === 'climb' ? (leaps ? 'leap' : 'trot') : null

/**
 * Four feet under a body that moves. A foot on the ground stays where it stands while the body goes on above it; when
 * its time comes it is lifted and put down ahead, where the body will be above it in the middle of the next step.
 * How long steps are follows from the speed, and when feet come down from the way of going.
 */
export class Stride {
  readonly feet: readonly Foot[]
  /** How much the body is carried by its gait, 0..1. */
  go = 0
  /** From walking to leaping, 0..1. */
  haste = 0
  /** How far hips and shoulders are from their height at rest. */
  hip = 0
  shoulder = 0
  /** Hind feet ahead and front feet behind: the back is bent. Stretched out below 0. In parts of the leg. */
  gather = 0
  /** All four feet are in the air, 0..1. */
  flight = 0
  /** How far the way turns to the left during half a step, radians. */
  bend = 0
  private readonly steps: readonly Step[]
  private readonly patterns: readonly Pattern[]
  /** How much of each way of going there is in the steps of the moment. */
  private readonly shares: number[] = WAYS.map((way) => (way === 'walk' ? 1 : 0))
  /** For every foot: half the way that it stands, how far ahead of its place at rest the middle of that way is, and the part of a cycle that it takes. */
  private readonly halves = [0, 0, 0, 0]
  private readonly leans = [0, 0, 0, 0]
  /** How far behind its place at rest a foot may be left. */
  private readonly latest = [0, 0, 0, 0]
  /** How fast the body goes ahead, in its own units per second. */
  private pace = 0
  private readonly duties = [0, 0, 0, 0]
  /** The ways of going, mixed as they are in the steps of the moment. */
  private readonly now = { starts: [0, 0, 0, 0], down: 0, sweep: 0, lift: 0, crouch: 0, spring: 0 }
  /** On a slope the back is tipped, and its joints are not above the same places as on a meadow: so much further ahead the feet belong. */
  readonly shifts = [0, 0, 0, 0]
  private phase: number
  /** Length of a stride. */
  private length = 1
  private pause = 0
  private floor: Floor = () => 0

  /** `lie`: how the ground is below the body. */
  constructor(private readonly build: Build, private readonly lie: Pick<Lie, 'ahead' | 'right' | 'steep' | 'over'>) {
    this.patterns = [WALK, TROT, build.leap ?? TROT]
    this.phase = build.seed
    this.steps = build.homes.map(([x, z]) => ({ x, y: 0, z, air: 0, fromX: x, fromY: 0, fromZ: z, toX: x, toY: 0, toZ: z, span: 1, home: 0 }))
    this.feet = this.steps
  }

  /** Everybody back to where they stand: after sitting or lying, feet are wherever they were put. `floor`: the ground there. */
  stand(floor: Floor): void {
    this.steps.forEach((step, n) => {
      step.x = this.homeOf(n) + STANCE[n]! * this.build.leg
      step.z = this.build.homes[n]![1]
      step.y = floor(step.x, step.z)
      step.air = step.home = 0
    })
  }

  /** Where the sole of a foot belongs below its shoulder or hip: ahead of the middle. */
  private homeOf(n: number): number { return this.build.homes[n]![0] + this.shifts[n]! }

  /** Put somewhere else: further than a step, and further than its speed could have brought it. */
  isElsewhere({ dt, speed, height, along, aside }: Readonly<Motion>): boolean {
    const { leg } = this.build
    return Math.hypot(along, aside) > Math.max(JUMP.steps * leg, (JUMP.speeds * speed * dt * leg) / height)
  }

  advance({ dt, action, speed, height, along, aside, rise, turn, floor }: Readonly<Motion>): void {
    this.floor = floor
    const way = wayOf(action, this.build.leap !== null)
    const gone = Math.hypot(along, aside)
    if (way) for (let n = 0; n < WAYS.length; n++) this.shares[n]! += ((WAYS[n] === way ? 1 : 0) - this.shares[n]!) * ease(CHANGE.way, dt)
    this.go += ((way ? 1 : 0) - this.go) * ease(way ? CHANGE.go : CHANGE.rest, dt)
    this.haste = this.shares[2]! + this.shares[1]! * 0.5
    this.mix()
    const swing = this.measure(speed, height)
    const cycles = gone / this.length
    this.phase += cycles
    if (gone > 1e-6) this.bend += (clamp((turn / gone) * swing, -BEND, BEND) - this.bend) * ease(CHANGE.way, dt)
    this.pace = way && dt > 0 ? along / dt : 0
    this.pause -= dt
    let isWaiting = !way
    for (const { air } of this.steps) isWaiting &&= air === 0
    const sin = Math.sin(turn)
    const cos = Math.cos(turn)
    for (const n of FEET) {
      if (this.steps[n]!.air === 0) this.standOn(n, dt, along, aside, rise, sin, cos, cycles, way !== null)
      else this.swing(n, dt, along, aside, rise, cycles, way !== null)
    }
    if (isWaiting) this.tidy(action)
    this.carry()
  }

  private mix(): void {
    const { now, patterns, shares } = this
    for (const value of MIXED) now[value] = 0
    now.starts.fill(0)
    for (let n = 0; n < patterns.length; n++) {
      const pattern = patterns[n]!
      const share = shares[n]!
      for (const value of MIXED) now[value] += pattern[value] * share
      for (const foot of FEET) now.starts[foot]! += pattern.starts[foot] * share
    }
  }

  /** How far the ground will carry a foot back in so many seconds, before it is lifted. */
  willTrail(n: number, seconds: number): number {
    const at = fraction(this.phase - this.now.starts[n]!)
    const duty = this.duties[n]!
    // One that was not lifted when its time came stays until it is far behind.
    const due = at < duty ? (duty - at) * this.length : Infinity
    return Math.max(0, Math.min(this.pace * seconds, due, this.steps[n]!.x - this.homeOf(n) - this.latest[n]!))
  }

  /** How long strides and steps are at this speed. Returns how far a leg swings to each side. */
  private measure(speed: number, height: number): number {
    const { homes, leg, tops, stride } = this.build
    const { ahead: rise, steep } = this.lie
    this.length = Math.max(STRIDES.shortest, STRIDES.factor * ((speed * speed) / (GRAVITY * height)) ** STRIDES.power * stride) * leg * (1 - STEEP * steep)
    // Faster means longer strides, but a leg only swings and reaches so far: the rest of the way is flown.
    const swing = Math.min((this.now.down * this.length) / 2, leg * Math.sin(this.now.sweep))
    const sunk = (this.now.crouch + WITHIN.give * (1 - steep)) * leg
    for (const n of FEET) {
      const { ahead, high, reach, glides } = tops[n]!
      const above = high - sunk + this.lie.over(homes[n]![0], homes[n]![1])
      const follows = (1 - glides) ** 2
      const flat = follows + rise * rise
      const room = Math.sqrt(Math.max(0, flat * (reach * WITHIN.reach) ** 2 - follows * above * above)) / flat
      const half = Math.min(swing, Math.max(room - Math.abs(ahead), WITHIN.least * leg))
      // The ground comes toward a foot uphill and goes away from one downhill: there it would be out of reach, and the body would dive after it at every step.
      const middle = (above * rise) / flat + ahead
      this.halves[n] = half
      this.leans[n] = clamp(0, Math.min(middle, middle - room + half), Math.max(middle, middle + room - half))
      this.latest[n] = Math.max(this.leans[n]! - half * OVERDUE.steps, middle - room - OVERDUE.reach * leg)
      this.duties[n] = (2 * half) / this.length
    }
    return swing
  }

  /** The ground carries a foot back while the body goes on and turns, until it is time to lift it. `sin`, `cos`: of the turn. */
  private standOn(n: number, dt: number, along: number, aside: number, rise: number, sin: number, cos: number, cycles: number, isGoing: boolean): void {
    const step = this.steps[n]!
    const { x, z } = step
    step.x = x * cos - z * sin - along
    step.z = x * sin + z * cos - aside
    // It stands where it stood, while the body goes up or down above it.
    step.y -= rise
    if (!isGoing) return
    const duty = this.duties[n]!
    const at = fraction(this.phase - this.now.starts[n]!)
    const isDue = at >= duty && 1 - at > WORTH * (1 - duty)
    const late = this.homeOf(n) + this.latest[n]! - step.x
    if (!isDue && late <= 0) return
    // It left the ground between two pictures. One that is carried on until the picture comes would pull the whole body down, the more the faster it goes.
    const since = clamp01(isDue ? (at - duty) / Math.max(cycles, 1e-9) : late / Math.max(along, 1e-9))
    this.leave(step, 1 - duty, 0)
    step.fromX += along * since
    step.fromY += rise * since
    step.fromZ += aside * since
    this.swing(n, dt * since, along * since, aside * since, rise * since, cycles * since, isGoing)
  }

  private leave(step: Step, span: number, home: number): void {
    step.air = LIFTED
    step.fromX = step.x
    step.fromY = step.y
    step.fromZ = step.z
    step.span = span
    step.home = home
  }

  /** Through the air to where the body will be above the foot in the middle of the next step, also when the way bends. */
  private swing(n: number, dt: number, along: number, aside: number, rise: number, cycles: number, isGoing: boolean): void {
    const { leg, homes } = this.build
    const step = this.steps[n]!
    const side = homes[n]![1]
    const isHoming = step.home > 0
    step.air += isHoming ? dt / step.home : Math.max(cycles / step.span, dt / (isGoing ? AIRBORNE.longest : AIRBORNE.stopping))
    const ahead = this.homeOf(n) + (isHoming ? STANCE[n]! * leg : this.leans[n]! + this.halves[n]!)
    const bend = isHoming ? 0 : this.bend
    step.toX = ahead * Math.cos(bend) + side * Math.sin(bend)
    step.toZ = -ahead * Math.sin(bend) + side * Math.cos(bend)
    step.toY = this.floor(step.toX, step.toZ)
    // The place it left goes along with the body, over ground that rises as it does here.
    step.fromY += this.lie.ahead * along + this.lie.right * aside - rise
    if (step.air >= 1) {
      // It touched the ground between two pictures: since then the ground has carried it back.
      const since = isHoming || cycles < 1e-9 ? 0 : Math.min(1, ((step.air - 1) * step.span) / cycles)
      step.x = step.toX - along * since
      step.z = step.toZ - aside * since
      step.y = since > 0 ? this.floor(step.x, step.z) : step.toY
      step.air = step.home = 0
      return
    }
    const u = step.air
    const smooth = u * u * (3 - 2 * u)
    // It meets the ground at the speed of the ground, so it does not scrape, and leaves it with a part of that speed.
    const carried = isGoing && !isHoming ? -step.span * this.length * u * (1 - u) * (LEAVING * (1 - u) - u) : 0
    step.x = step.fromX + (step.toX - step.fromX) * smooth + carried
    step.z = step.fromZ + (step.toZ - step.fromZ) * smooth
    const climb = step.toY - step.fromY
    const line = step.fromY + climb * smoothstep(climb > 0 ? 0 : 1 - LEDGE, climb > 0 ? LEDGE : 1, u)
    step.y = Math.max(line, this.floor(step.x, step.z)) + this.now.lift * leg * Math.sin(Math.PI * u) * (isHoming ? TIDY.lift : 1)
  }

  /** Whoever has stopped with a foot far from its place brings it there, one at a time, as animals do before they settle. */
  private tidy(action: Animal['action']): void {
    if (action === 'sit' || this.pause > 0) return
    const { leg, homes } = this.build
    let worst = 0
    let furthest = 0
    for (const n of FEET) {
      const away = Math.hypot(this.steps[n]!.x - this.homeOf(n) - STANCE[n]! * leg, this.steps[n]!.z - homes[n]![1])
      if (away <= furthest) continue
      worst = n
      furthest = away
    }
    if (furthest < TIDY.far * leg) return
    this.leave(this.steps[worst]!, 1, TIDY.seconds)
    this.pause = TIDY.seconds + TIDY.pause
  }

  /** How much of the body rests on a foot: nothing in the air and at the ends of a step, all of it in the middle. */
  private weightOn(n: number): number {
    const step = this.steps[n]!
    const half = this.halves[n]!
    return step.air > 0 ? 0 : Math.sin(Math.PI * clamp01((this.homeOf(n) + this.leans[n]! + half - step.x) / (2 * half))) ** 2
  }

  private aheadOf(n: number): number {
    return this.steps[n]!.x - this.homeOf(n)
  }

  /** What the feet mean for the body above them. */
  private carry(): void {
    const { leg } = this.build
    const { down, crouch, spring } = this.now
    this.shoulder = leg * (spring * (this.weightOn(0) + this.weightOn(1) - down) - crouch)
    this.hip = leg * (spring * (this.weightOn(2) + this.weightOn(3) - down) - crouch)
    this.gather = (this.aheadOf(2) + this.aheadOf(3) - this.aheadOf(0) - this.aheadOf(1)) / (2 * leg)
    let flown = 1
    for (const { air } of this.steps) flown *= air > 0 ? Math.sin(Math.PI * air) : 0
    this.flight = Math.sqrt(flown)
  }
}
