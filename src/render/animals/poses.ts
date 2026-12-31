import { clamp, fraction, lerp } from '../../core/math'
import { noise2 } from '../../core/noise'
import { TRAY } from '../../world/feeder/place'
import type { Animal } from '../../sim/fauna/route'
import type { Floor } from './footing'
import type { Gait } from './gait'
import type { Posture } from './posture'
import type { Puppet } from './puppet'
import { legJoints, LEGS, TAIL } from './quadruped'

/** Where a body went since the last picture, in its own directions: metres ahead, to its right and up, and radians turned to the left. */
export interface Step { readonly along: number; readonly aside: number; readonly rise: number; readonly turn: number }

/** An animal at one moment. Seconds since it came; `seed` keeps those of a herd out of step; `carriage` is how much higher it carries its head, radians. */
export interface Moment extends Pick<Animal, 'action' | 'speed' | 'travelled' | 'tracks'> {
  readonly time: number
  readonly seed: number
  readonly carriage: number
  /** Where the player is: radians to the left of straight ahead. */
  readonly toward: number
  /** Seconds since the last picture. */
  readonly dt: number
  readonly step: Step
  /** Metres that one unit of its body is long, tall and wide. */
  readonly size: readonly [long: number, tall: number, wide: number]
  /** The ground below it and around. */
  readonly floor: Floor
}

export interface MammalShape {
  /** Height of the hips, metres. Everything else is in parts of it. */
  readonly leg: number
  /** Length of its strides, compared to other animals with legs of this length. */
  readonly stride: number
  /** Running, both hind legs push at once, as squirrels, hares and fleeing deer do: how high it leaps then. 0 for those that never do more than trot. */
  readonly leap: number
  /** In a leap: how long after each other the two feet of a pair land, and the front feet after the hind feet, in parts of a cycle. */
  readonly bound: readonly [apart: number, flight: number]
  /** How much the back arches in a leap: radians for one length of the leg that hind and front feet come together. */
  readonly spine: number
  /** Radians by which chest, neck, throat and head go down to feed. */
  readonly feed: readonly [chest: number, neck: number, throat: number, head: number]
  /** The same with the nose at the ground, to smell and to drink. Not every neck is long enough for that: the whole body is tipped forward, by the first number. */
  readonly nose: readonly [body: number, chest: number, neck: number, throat: number, head: number]
  /** Of those that eat out of the feeder: height of the muzzle at rest, and how far it sinks when they feed from the ground, metres of the body. */
  readonly muzzle?: readonly [height: number, sinks: number]
  readonly sits: 'upright' | 'low' | 'rolled up'
  /** Carries its tail: angle at its root, and how much it swings. */
  readonly tail: readonly [angle: number, swing: number]
}

type Bends = readonly [number, number, number, number]
interface Sitting { /** Pitch of the trunk. */ readonly rise: number; /** How far the rump sinks, in parts of the leg. */ readonly drop: number; readonly head: readonly [neck: number, head: number]; readonly hind: Bends; readonly front: Bends }
type Haunches = Exclude<MammalShape['sits'], 'rolled up'>
/** The squirrel on its hind legs with its hands free, the hare on its haunches with the front paws on the ground. */
const SITTING: Readonly<Record<Haunches, Sitting>> = {
  upright: { rise: 0.95, drop: 0.3, head: [-0.35, -0.4], hind: [0.25, -0.5, -0.7, 0], front: [-0.1, 1.15, 0.35, -0.5] },
  low: { rise: 0.4, drop: 0.53, head: [0.05, -0.32], hind: [0.31, -0.46, 0.17, 0], front: [-0.36, -0.04, 0, 0] },
}
/** Sitting up with the face between the paws. `stroke`: how much the arms bend to go from the nose to the brow and back. */
const WASHING: Readonly<Record<Haunches, Sitting & { readonly stroke: Bends }>> = {
  upright: { ...SITTING.upright, head: [-1.1, -0.9], front: [-0.43, 0.53, -0.22, 0], stroke: [0.17, 0.03, 0, 0] },
  low: { rise: 0.8, drop: 0.5, head: [-1.1, -0.9], hind: [-0.09, -0.46, 0.17, 0], front: [-0.02, 0.85, -0.1, 0.1], stroke: [0.05, 0.28, 0, 0] },
}

const TURN = Math.PI * 2
const breathOf = (time: number, seed: number): number => Math.sin(time * 2.1 + seed * 9)

/** Now and then to another side, and still in between. */
export const glance = (time: number, seed: number, seconds: number, much: number): number => {
  const now = time / seconds + seed * 17
  const [n, t] = [Math.floor(now), fraction(now)]
  const [a, b] = [noise2(n * 7.7 + 0.5, seed * 31) * 1.6, noise2(n * 7.7 + 8.2, seed * 31) * 1.6]
  const k = Math.min(1, t * 6)
  return (a + (b - a) * k * k * (3 - 2 * k)) * much
}

const MOVING = new Set<Animal['action']>(['walk', 'trot', 'run', 'hop', 'climb'])

/** How the head is carried on the way, radians: low and loose at a walk, up when leaping. Neck and head take back this much of what the body tips. */
const HEAD = { walking: -0.1, leaping: 0.14, level: 0.06, steady: [0.55, 0.35], looks: 0.2, leads: [0.7, 0.5] } as const
/** With the nose at a scent it is carried this much of the way down, and swings from side to side: radians and times per second. */
const SCENT = { low: 0.9, swings: 0.13, often: 0.7 } as const

const ALONG = ['neck', 'throat', 'head', TAIL[1], TAIL[2]] as const
/** Head and tail of somebody on its way: the legs work, the head stays calm above them and turns first into a bend, the tail comes after. */
const goAlong = (puppet: Puppet, { time, seed, carriage }: Moment, { nose }: MammalShape, { go, haste, front, bend, tail }: Gait, scent: number): void => {
  if (go < 1e-3) return
  const swing = scent * SCENT.swings * Math.sin(TURN * SCENT.often * time + seed * 9)
  const low = scent * SCENT.low
  puppet.mix('neck', go, lerp(lerp(HEAD.walking, HEAD.leaping, haste) + carriage, nose[2], low) - front * HEAD.steady[0], bend * HEAD.leads[0] + swing)
  puppet.mix('throat', go, nose[3] * low)
  // Who walks looks around, who flees looks ahead.
  puppet.mix('head', go, lerp(HEAD.level - carriage * 0.7, nose[4], low) - front * HEAD.steady[1], bend * HEAD.leads[1] + swing + (1 - scent) * glance(time, seed, 2.6, HEAD.looks * (1 - haste)))
  puppet.mix(TAIL[1], go, tail[0])
  puppet.mix(TAIL[2], go, tail[1])
  // All of them answer the body, which does not follow softly while it goes.
  for (const joint of ALONG) puppet.keepUp(joint, go)
}

/** `share`: how far the head goes down, 1 to the ground. */
const feedOn = (puppet: Puppet, { time, seed }: Moment, { feed }: MammalShape, share = 1): void => {
  puppet.bend('chest', feed[0] * share)
  puppet.bend('neck', feed[1] * share, glance(time, seed, 3.4, 0.12))
  puppet.bend('throat', feed[2] * share)
  puppet.bend('head', feed[3] * share)
}

/** What is done with the nose at the ground: how much further than for smelling the body is tipped forward, and what neck and head make of it, radians. */
const NOSE_DOWN = {
  sniff: [0, 0, 0],
  drink: [-0.02, 0, 0],
  // Over the hole, with the shoulders between the elbows.
  dig: [-0.1, 0.32, -0.27],
  // The snout goes into the soil.
  root: [-0.07, 0, 0.05],
} as const
type NoseDown = keyof typeof NOSE_DOWN
const isNoseDown = (action: Animal['action']): action is NoseDown => action in NOSE_DOWN

const lowerNose = (puppet: Puppet, action: NoseDown, { nose }: MammalShape): void => {
  const [body, neck, head] = NOSE_DOWN[action]
  puppet.bend('root', nose[0] + body)
  puppet.bend('chest', nose[1])
  puppet.bend('neck', nose[2] + neck)
  puppet.bend('throat', nose[3])
  puppet.bend('head', nose[4] + head)
}

/** The muzzle is in the hay above the rim of the tray, metres. Small ones stretch instead of bending down, but only so far. */
const HAY = { above: 0.05, stretch: -0.6 } as const
/** How far the head goes down to eat from the tray, whatever the size of the animal. */
const downToTray = ({ size: [, tall] }: Moment, { muzzle }: MammalShape): number =>
  muzzle ? clamp((muzzle[0] - (TRAY.rim + HAY.above) / tall) / muzzle[1], HAY.stretch, 1) : 1

/** Only spines are left to be seen. */
const rollUp = (puppet: Puppet, leg: number): void => {
  puppet.lift = -leg * 0.35
  puppet.bend('neck', -0.9)
  puppet.resize('neck', 0.2)
  for (const name of LEGS) puppet.resize(legJoints(name)[0], 0.3)
}

const sitDown = (puppet: Puppet, { action, time, seed }: Moment, leg: number, how: Haunches): void => {
  const washes = action === 'groom'
  const { rise, drop, head, hind, front } = (washes ? WASHING : SITTING)[how]
  puppet.lift = -leg * drop
  puppet.bend('root', rise)
  puppet.bend('neck', head[0])
  puppet.bend('head', head[1], washes ? 0 : glance(time, seed, 1.6, 0.3))
  LEGS.forEach((name, n) => legJoints(name).forEach((joint, j) => puppet.bend(joint, (n < 2 ? front : hind)[j]!)))
  if (how === 'low') return
  puppet.bend(TAIL[0], -1.5)
  puppet.bend(TAIL[1], -0.35 + 0.05 * breathOf(time, seed))
  puppet.bend(TAIL[2], 0.6)
}

/** Standing or holding on to a trunk: it looks around. */
const lookAround = (puppet: Puppet, { action, time, seed, carriage }: Moment): void => {
  const alert = action === 'cling' ? 0.3 : 0.12
  puppet.bend('neck', alert + carriage + 0.02 * breathOf(time, seed), glance(time, seed, 2.2, 0.35))
  puppet.bend('head', -alert * 0.6 - carriage * 0.7, glance(time, seed + 1, 1.7, 0.45))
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
}

/** Somebody small is quick in everything: how often it nibbles and sniffs, compared to a deer. */
const quickness = (leg: number): number => (DEER_LEG / leg) ** 0.3
const DEER_LEG = 0.62
/** For a while, and then a pause: 0 or 1. `share` of the time it is busy. */
const inBouts = (time: number, seed: number, seconds: number, share: number): number => (fraction(time / seconds + seed * 7) < share ? 1 : 0)

/** Sniffing: the nose goes to and fro over what it smells, radians and times per second, and twitches with every breath. */
const SNIFF = { swings: 0.13, often: 0.45, breaths: 5, twitches: 0.03 } as const
/** Rooting: the snout is pushed into the soil and heaved up again so many times a second, radians of the whole body, the neck and the head. */
const ROOT = { often: 1.1, body: 0.025, neck: 0.08, head: 0.2, aside: 0.12 } as const
/** Washing: strokes per second, for as large a share of the time. */
const WASH = { often: 2.2, busy: 0.75, seconds: 2.6, nods: 0.12 } as const

/** Small quick movements on top of a posture. All of them begin and end softly, whatever comes before and after. */
const stir = (puppet: Puppet, { time, seed }: Moment, { leg, sits }: MammalShape, posture: Posture): void => {
  const quick = quickness(leg)
  const wave = (often: number, late = 0): number => Math.sin(TURN * (often * time + seed) - late)
  const eats = posture.of('graze') + posture.of('feed')
  if (eats > STILL) puppet.add('head', eats * 0.05 * Math.sin(time * 7 * Math.sqrt(quick) + seed) * inBouts(time, seed, 7, 0.56), 0)
  const smells = posture.of('sniff')
  if (smells > STILL) {
    const swing = smells * SNIFF.swings * wave(SNIFF.often * quick)
    puppet.add('neck', 0.03 * smells * wave(SNIFF.often * quick * 0.7), 0, swing)
    puppet.add('head', smells * SNIFF.twitches * wave(SNIFF.breaths * Math.sqrt(quick)), 0, swing + smells * 0.08 * wave(SNIFF.often * quick * 1.7))
  }
  const digs = posture.of('dig')
  // The head follows the paws a little.
  if (digs > STILL) puppet.add('head', digs * 0.03 * wave(1.6 * quick), 0, digs * 0.06 * wave(0.4 * quick))
  const roots = posture.of('root')
  if (roots > STILL) {
    const often = ROOT.often * Math.sqrt(quick)
    puppet.add('root', roots * ROOT.body * wave(often), 0)
    puppet.add('neck', roots * ROOT.neck * wave(often, 0.5), 0, roots * ROOT.aside * wave(often * 0.31))
    puppet.add('head', roots * ROOT.head * wave(often, 1), 0, roots * ROOT.aside * wave(often * 0.31, 0.6))
  }
  const drinks = posture.of('drink')
  if (drinks > STILL) puppet.add('throat', drinks * 0.02 * wave(1.7 * Math.sqrt(quick)), 0)
  const washes = posture.of('groom')
  if (washes > STILL && sits !== 'rolled up') {
    const stroke = washes * wave(WASH.often * Math.sqrt(quick)) * inBouts(time, seed, WASH.seconds, WASH.busy)
    for (const name of ARMS) legJoints(name).forEach((joint, j) => puppet.add(joint, WASHING[sits].stroke[j]! * stroke, 0))
    puppet.add('head', -WASH.nods * stroke, 0)
  }
  const sitsUp = sits === 'upright' ? posture.of('sit') : 0
  if (sitsUp > STILL) {
    // It holds something to nibble at.
    const nibble = sitsUp * Math.sin(time * 19)
    puppet.add('head', 0.05 * nibble, 0)
    for (const name of ARMS) puppet.add(legJoints(name)[1], 0.06 * nibble, 0)
  }
}
/** Less of a movement than this is not worth its time. */
const STILL = 0.01
const ARMS = LEGS.slice(0, 2)

const rest = (puppet: Puppet, moment: Moment, shape: MammalShape): void => {
  const { action, time, seed } = moment
  const { sits, leg } = shape
  puppet.bend('chest', 0.008 * breathOf(time, seed))
  if (action === 'graze') feedOn(puppet, moment, shape)
  else if (action === 'feed') feedOn(puppet, moment, shape, downToTray(moment, shape))
  else if (action === 'watch') watchPlayer(puppet, moment)
  else if (isNoseDown(action)) lowerNose(puppet, action, shape)
  else if (action !== 'sit' && action !== 'groom') lookAround(puppet, moment)
  else if (sits === 'rolled up') rollUp(puppet, leg)
  else sitDown(puppet, moment, leg, sits)
}

/** `gait` and `posture` belong to this one animal: they know where its feet stand, and how it held itself a moment ago. */
export const poseMammal = (puppet: Puppet, moment: Moment, shape: MammalShape, gait: Gait, posture: Posture): void => {
  const { action, tracks, time, seed, dt } = moment
  const [tailAngle, tailSwing] = shape.tail
  const isMoving = MOVING.has(action)
  puppet.bend('earRight', 0, glance(time, seed + 3, 1.3, 0.5))
  puppet.bend('earLeft', 0, glance(time, seed + 5, 1.7, 0.5))
  puppet.bend(TAIL[0], tailAngle, tailSwing * Math.sin(time * 1.3 + seed))
  if (!isMoving) rest(puppet, moment, shape)
  posture.settle(puppet, action, isMoving && tracks, dt)
  stir(puppet, moment, shape, posture)
  // The gait goes on for a moment after the last step and takes over before the first one, so nothing jumps.
  gait.carry(puppet, moment)
  gait.plant(puppet, moment)
  goAlong(puppet, moment, shape, gait, posture.of('tracks'))
  gait.level(puppet)
}
