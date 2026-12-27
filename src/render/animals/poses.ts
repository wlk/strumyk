import { clamp } from '../../core/math'
import { noise2 } from '../../core/noise'
import type { Animal } from '../../sim/fauna/route'
import { legJoints, LEGS, TAIL } from './quadruped'
import type { Puppet } from './puppet'

/** An animal at one moment. Seconds since it came; `seed` keeps those of a herd out of step; `carriage` is how much higher it carries its head, radians. */
export interface Moment extends Pick<Animal, 'action' | 'speed' | 'travelled'> { readonly time: number; readonly seed: number; readonly carriage: number; /** Where the player is: radians to the left of straight ahead. */ readonly toward: number }

export interface MammalShape {
  /** Height of the hips, metres. Everything else is in parts of it. */
  readonly leg: number
  /** Way of one full cycle of the legs. */
  readonly walk: number
  readonly run: number
  /** Both hind legs push at once, as squirrels, hares and fleeing deer do. How high it leaps. */
  readonly leap: number
  /** Radians by which chest, neck, throat and head go down to feed. */
  readonly feed: readonly [chest: number, neck: number, throat: number, head: number]
  readonly sits: 'upright' | 'low' | 'rolled up'
  /** Carries its tail: angle at its root, and how much it swings. */
  readonly tail: readonly [angle: number, swing: number]
}

type Bends = readonly [number, number, number, number]
interface Sitting { /** Pitch of the trunk. */ readonly rise: number; /** How far the rump sinks, in parts of the leg. */ readonly drop: number; readonly head: readonly [neck: number, head: number]; readonly hind: Bends; readonly front: Bends }
/** The squirrel on its hind legs with its hands free, the hare on its haunches with the front paws on the ground. */
const SITTING: Readonly<Record<'upright' | 'low', Sitting>> = {
  upright: { rise: 0.95, drop: 0.3, head: [-0.35, -0.4], hind: [0.25, -0.5, -0.7, 0], front: [-0.1, 1.15, 0.35, -0.5] },
  low: { rise: 0.4, drop: 0.53, head: [0.05, -0.32], hind: [0.31, -0.46, 0.17, 0], front: [-0.36, -0.04, 0, 0] },
}

const TURN = Math.PI * 2
const part = (value: number): number => value - Math.floor(value)
const breathOf = (time: number, seed: number): number => Math.sin(time * 2.1 + seed * 9)

/** Of one cycle: when each foot touches the ground, how long it stays there, how far legs reach and how much they fold, radians. */
interface Gait { readonly starts: readonly [number, number, number, number]; readonly down: number; readonly reach: number; readonly fold: number }
const WALK: Gait = { starts: [0.25, 0.75, 0, 0.5], down: 0.62, reach: 0.42, fold: 0.62 }
const TROT: Gait = { starts: [0, 0.5, 0.5, 0], down: 0.46, reach: 0.52, fold: 0.95 }
const LEAP: Gait = { starts: [0.46, 0.54, 0, 0.06], down: 0.3, reach: 0.78, fold: 1.25 }

const stepLegs = (puppet: Puppet, { starts, down, reach, fold }: Gait, cycle: number, much = 1): void => LEGS.forEach((leg, n) => {
  const [upper, middle, lower, foot] = legJoints(leg)
  const p = part(cycle + starts[n]!)
  const inAir = Math.max(0, (p - down) / (1 - down))
  const swing = (p < down ? 1 - (2 * p) / down : -Math.cos(Math.PI * inAir)) * reach * much
  const bent = Math.sin(Math.PI * inAir) * fold * much
  puppet.bend(upper, swing)
  // Elbow and knee bend in opposite directions.
  puppet.bend(middle, n < 2 ? bent * 0.55 : -bent * 0.75)
  puppet.bend(lower, n < 2 ? -bent * 1.3 : bent * 0.8)
  // The foot hangs down while it is in the air.
  puppet.bend(foot, -bent * 0.9)
})

/** Now and then to another side, and still in between. */
const glance = (time: number, seed: number, seconds: number, much: number): number => {
  const now = time / seconds + seed * 17
  const [n, t] = [Math.floor(now), part(now)]
  const [a, b] = [noise2(n * 7.7 + 0.5, seed * 31) * 1.6, noise2(n * 7.7 + 8.2, seed * 31) * 1.6]
  const k = Math.min(1, t * 6)
  return (a + (b - a) * k * k * (3 - 2 * k)) * much
}

const MOVING = new Set<Animal['action']>(['walk', 'trot', 'run', 'hop', 'climb'])

/** Hind legs push together, front legs land together, the back bends in between. */
const leapAlong = (puppet: Puppet, { action, travelled, seed }: Moment, { leg, run, leap }: MammalShape): void => {
  const isFast = action === 'run'
  const cycle = travelled / (leg * run * (isFast ? 1 : 0.62)) + seed
  const flight = Math.sin(TURN * (cycle - 0.02))
  stepLegs(puppet, LEAP, cycle, isFast ? 1 : 0.75)
  puppet.lift = action === 'climb' ? 0 : leg * leap * Math.max(0, flight) * (isFast ? 1 : 0.6)
  puppet.bend('rump', 0.2 * Math.sin(TURN * (cycle + 0.12)))
  puppet.bend('chest', -0.3 * Math.sin(TURN * (cycle + 0.05)))
  puppet.bend('neck', 0.12 - 0.1 * flight)
  puppet.bend(TAIL[1], 0.22 * Math.sin(TURN * (cycle - 0.2)))
  puppet.bend(TAIL[2], 0.25 * Math.sin(TURN * (cycle - 0.35)))
}

const stepAlong = (puppet: Puppet, { action, travelled, time, seed, carriage }: Moment, { leg, walk }: MammalShape): void => {
  const isWalk = action === 'walk'
  const cycle = travelled / (leg * walk * (isWalk ? 1 : 1.6)) + seed
  stepLegs(puppet, isWalk ? WALK : TROT, cycle)
  puppet.lift = leg * (isWalk ? 0.012 : 0.05) * Math.cos(TURN * 2 * cycle)
  // The head nods against the steps.
  puppet.bend('neck', -0.1 + carriage + 0.05 * Math.sin(TURN * 2 * cycle))
  puppet.bend('head', 0.06 - carriage * 0.7, glance(time, seed, 2.6, 0.2))
}

const feedOn = (puppet: Puppet, { time, seed }: Moment, { feed }: MammalShape): void => {
  const nibble = 0.05 * Math.sin(time * 7 + seed) * (Math.sin(time * 0.9 + seed * 5) > -0.2 ? 1 : 0)
  puppet.bend('chest', feed[0])
  puppet.bend('neck', feed[1], glance(time, seed, 3.4, 0.12))
  puppet.bend('throat', feed[2])
  puppet.bend('head', feed[3] + nibble)
  // One foot in front: both legs side by side look like a toy.
  puppet.bend('frontRight1', 0.24)
  puppet.bend('frontLeft1', -0.16)
  puppet.bend('hindLeft1', 0.12)
}

/** Only spines are left to be seen. */
const rollUp = (puppet: Puppet, leg: number): void => {
  puppet.lift = -leg * 0.35
  puppet.bend('neck', -0.9)
  puppet.resize('neck', 0.2)
  for (const name of LEGS) puppet.resize(legJoints(name)[0], 0.3)
}

const sitDown = (puppet: Puppet, { time, seed }: Moment, leg: number, how: keyof typeof SITTING): void => {
  const { rise, drop, head, hind, front } = SITTING[how]
  const isUpright = how === 'upright'
  // The upright one holds something to nibble at.
  const nibble = isUpright ? Math.sin(time * 19) : 0
  puppet.lift = -leg * drop
  puppet.bend('root', rise)
  puppet.bend('neck', head[0])
  puppet.bend('head', head[1] + 0.05 * nibble, glance(time, seed, 1.6, 0.3))
  LEGS.forEach((name, n) => {
    const isFront = n < 2
    const bends = isFront ? front : hind
    legJoints(name).forEach((joint, j) => puppet.bend(joint, bends[j]! + (isFront && j === 1 ? 0.06 * nibble : 0)))
  })
  if (!isUpright) return
  puppet.bend(TAIL[0], -1.5)
  puppet.bend(TAIL[1], -0.35 + 0.05 * breathOf(time, seed))
  puppet.bend(TAIL[2], 0.6)
}

/** Standing or holding on to a trunk: it looks around. */
const lookAround = (puppet: Puppet, { action, time, seed, carriage }: Moment): void => {
  const alert = action === 'cling' ? 0.3 : 0.12
  puppet.bend('neck', alert + carriage + 0.02 * breathOf(time, seed), glance(time, seed, 2.2, 0.35))
  puppet.bend('head', -alert * 0.6 - carriage * 0.7, glance(time, seed + 1, 1.7, 0.45))
  puppet.bend('hindLeft1', 0.1)
  puppet.bend('frontRight1', -0.06)
  if (action === 'cling') puppet.bend(TAIL[1], 0.35 * Math.max(0, Math.sin(time * 9)) * (Math.sin(time * 1.1 + seed) > 0.3 ? 1 : 0))
}

/** Shares of the turn to the player that neck, throat and head take on, and the most of all three, radians: over the shoulder, but not all the way back. */
const WATCH = { neck: 0.3, throat: 0.3, head: 0.4, most: 2.1, rise: 0.2 } as const

/** Still, with the head up, eyes and ears on the player. Only the ears twitch. */
const watchPlayer = (puppet: Puppet, { toward, time, seed, carriage }: Moment): void => {
  const turn = clamp(toward, -WATCH.most, WATCH.most)
  puppet.bend('neck', WATCH.rise + carriage + 0.015 * breathOf(time, seed), turn * WATCH.neck)
  puppet.bend('throat', 0, turn * WATCH.throat)
  puppet.bend('head', -WATCH.rise * 0.8 - carriage * 0.7, turn * WATCH.head)
  puppet.bend('earRight', 0, glance(time, seed + 3, 1.3, 0.12))
  puppet.bend('earLeft', 0, glance(time, seed + 5, 1.7, 0.12))
  puppet.bend('hindLeft1', 0.1)
  puppet.bend('frontRight1', -0.06)
}

export const poseMammal = (puppet: Puppet, moment: Moment, shape: MammalShape): void => {
  const { action, time, seed } = moment
  const { leg, leap, sits, tail: [tailAngle, tailSwing] } = shape
  puppet.bend('earRight', 0, glance(time, seed + 3, 1.3, 0.5))
  puppet.bend('earLeft', 0, glance(time, seed + 5, 1.7, 0.5))
  puppet.bend(TAIL[0], tailAngle, tailSwing * Math.sin(time * 1.3 + seed))
  if (MOVING.has(action)) {
    if (leap > 0 && action !== 'walk' && action !== 'trot') leapAlong(puppet, moment, shape)
    else stepAlong(puppet, moment, shape)
    return
  }
  puppet.bend('chest', 0.008 * breathOf(time, seed))
  if (action === 'graze') feedOn(puppet, moment, shape)
  else if (action === 'watch') watchPlayer(puppet, moment)
  else if (action !== 'sit') lookAround(puppet, moment)
  else if (sits === 'rolled up') rollUp(puppet, leg)
  else sitDown(puppet, moment, leg, sits)
}

export interface BirdShape {
  /** Beats per second, and how far the wings go up and down, radians. */
  readonly beats: number
  readonly reach: number
  /** Beats in bursts and shoots along with closed wings in between. */
  readonly bursts: boolean
  /** How upright it sits, radians. */
  readonly upright: number
  /** Metres from the feet to the waterline of those that swim. */
  readonly draught: number
  /** Legs are stretched out behind the tail in flight; short ones disappear in the feathers. */
  readonly longLegs: boolean
}

const BURST = { cycle: 0.62, beating: 0.66 } as const
export const isWing = (joint: string): boolean => joint.startsWith('wing')

const spread = (puppet: Puppet, open: number, inner: number, outer: number): void => {
  for (const [side, sign] of [['Right', -1], ['Left', 1]] as const) {
    puppet.bend(`wing${side}1`, 0, 0, sign * inner)
    puppet.bend(`wing${side}2`, 0, 0, sign * outer)
    puppet.resize(`wing${side}1`, open)
    puppet.resize(`fold${side}`, 1 - open)
  }
}

export const poseBird = (puppet: Puppet, { action, speed, travelled, time, seed, carriage }: Moment, { beats, reach, bursts, upright: usual, draught, longLegs }: BirdShape): void => {
  const upright = usual + carriage
  spread(puppet, 0, 0, 0)
  if (action === 'fly' || action === 'glide') {
    const isBeating = action === 'fly' && (!bursts || part(time / BURST.cycle + seed) < BURST.beating)
    const beat = TURN * (time * beats + seed)
    if (action === 'glide') spread(puppet, 1, 0.13 + 0.03 * Math.sin(time * 0.9 + seed), 0.06)
    else if (isBeating) spread(puppet, 1, 0.12 + reach * Math.sin(beat), 0.7 * reach * Math.sin(beat - 1.1))
    if (isBeating && !bursts) puppet.lift = -0.02 * Math.sin(beat)
    for (const side of ['Right', 'Left'] as const) {
      puppet.bend(`leg${side}`, -1.52)
      puppet.resize(`leg${side}`, longLegs ? 1 : 0.35)
    }
    return
  }
  if (action === 'swim' || action === 'float') {
    puppet.lift = -draught + 0.004 * Math.sin(time * 1.9 + seed * 7)
    puppet.bend('body', 0.02 * Math.sin(time * 1.4 + seed * 3))
    // Dabbling with the head under water now and then.
    const dips = action === 'float' && Math.sin(time * 0.55 + seed * 11) > 0.55
    puppet.bend('neck', dips ? -1.5 : 0.04 * Math.sin(time * 5) * Math.min(1, speed * 3), dips ? 0 : glance(time, seed, 2.4, 0.3))
    puppet.bend('head', dips ? -0.5 : 0, dips ? 0 : glance(time, seed + 1, 1.9, 0.4))
    for (const side of ['Right', 'Left'] as const) puppet.resize(`leg${side}`, 0.4)
    return
  }
  // On feet: quick turns of the head, a flick of the tail.
  const looks = glance(time, seed, 0.9, 0.85)
  const flick = part(time * 0.45 + seed) < 0.09 ? 0.3 : 0
  puppet.bend('body', upright)
  puppet.bend('head', -upright * 0.75, looks)
  puppet.bend('tail', -flick)
  if (action === 'hop') {
    puppet.lift = 0.028 * Math.abs(Math.sin((travelled / 0.17) * Math.PI))
    puppet.bend('body', upright * 0.5)
  } else if (action === 'peck' && part(time * 0.7 + seed) < 0.55) {
    puppet.bend('body', upright - 0.95)
    puppet.bend('neck', -0.35 + 0.18 * Math.sin(time * 16))
    puppet.bend('head', -0.25)
  } else if (action === 'climb') puppet.lift = 0.006 * Math.abs(Math.sin(travelled * 40))
}

/** On the bark: braced on the tail, hammering in bursts. */
export const poseWoodpecker = (puppet: Puppet, moment: Moment, shape: BirdShape): void => {
  const { action, time, seed } = moment
  if (action === 'fly' || action === 'glide') { poseBird(puppet, moment, shape); return }
  spread(puppet, 0, 0, 0)
  const hammers = action === 'peck' && part(time * 0.75 + seed) < 0.5
  // It points up the trunk. Leaning back brings the beak away from the bark, the hammering back to it.
  puppet.bend('body', 0.28)
  puppet.bend('tail', 0.12)
  puppet.bend('neck', hammers ? -0.5 + 0.35 * Math.sin(time * 85) : 0.05)
  puppet.bend('head', hammers ? -0.75 : -0.3, hammers ? 0 : glance(time, seed, 1.1, 0.7))
}
