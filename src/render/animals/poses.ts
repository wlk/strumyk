import { clamp, fraction, lerp } from '../../core/math'
import { noise2 } from '../../core/noise'
import { TRAY } from '../../world/feeder/place'
import type { Animal } from '../../sim/fauna/route'
import type { Floor } from './footing'
import type { Gait } from './gait'
import { legJoints, LEGS, TAIL } from './quadruped'
import type { Puppet } from './puppet'

/** Where a body went since the last picture, in its own directions: metres ahead, to its right and up, and radians turned to the left. */
export interface Step { readonly along: number; readonly aside: number; readonly rise: number; readonly turn: number }

/** An animal at one moment. Seconds since it came; `seed` keeps those of a herd out of step; `carriage` is how much higher it carries its head, radians. */
export interface Moment extends Pick<Animal, 'action' | 'speed' | 'travelled'> {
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
  /** Of those that eat out of the feeder: height of the muzzle at rest, and how far it sinks when they feed from the ground, metres of the body. */
  readonly muzzle?: readonly [height: number, sinks: number]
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
const breathOf = (time: number, seed: number): number => Math.sin(time * 2.1 + seed * 9)

/** Now and then to another side, and still in between. */
const glance = (time: number, seed: number, seconds: number, much: number): number => {
  const now = time / seconds + seed * 17
  const [n, t] = [Math.floor(now), fraction(now)]
  const [a, b] = [noise2(n * 7.7 + 0.5, seed * 31) * 1.6, noise2(n * 7.7 + 8.2, seed * 31) * 1.6]
  const k = Math.min(1, t * 6)
  return (a + (b - a) * k * k * (3 - 2 * k)) * much
}

const MOVING = new Set<Animal['action']>(['walk', 'trot', 'run', 'hop', 'climb'])

/** How the head is carried on the way, radians: low and loose at a walk, up when leaping. Neck and head take back this much of what the body tips. */
const HEAD = { walking: -0.1, leaping: 0.14, level: 0.06, steady: [0.55, 0.35], looks: 0.2, leads: [0.7, 0.5] } as const

const ALONG = ['neck', 'head', TAIL[1], TAIL[2]] as const
/** Head and tail of somebody on its way: the legs work, the head stays calm above them and turns first into a bend, the tail comes after. */
const goAlong = (puppet: Puppet, { time, seed, carriage }: Moment, { go, haste, front, bend, tail }: Gait): void => {
  if (go < 1e-3) return
  puppet.mix('neck', go, lerp(HEAD.walking, HEAD.leaping, haste) + carriage - front * HEAD.steady[0], bend * HEAD.leads[0])
  // Who walks looks around, who flees looks ahead.
  puppet.mix('head', go, HEAD.level - carriage * 0.7 - front * HEAD.steady[1], bend * HEAD.leads[1] + glance(time, seed, 2.6, HEAD.looks * (1 - haste)))
  puppet.mix(TAIL[1], go, tail[0])
  puppet.mix(TAIL[2], go, tail[1])
  // All of them answer the body, which does not follow softly while it goes.
  for (const joint of ALONG) puppet.keepUp(joint, go)
}

/** `share`: how far the head goes down, 1 to the ground. */
const feedOn = (puppet: Puppet, { time, seed }: Moment, { feed }: MammalShape, share = 1): void => {
  const nibble = 0.05 * Math.sin(time * 7 + seed) * (Math.sin(time * 0.9 + seed * 5) > -0.2 ? 1 : 0)
  puppet.bend('chest', feed[0] * share)
  puppet.bend('neck', feed[1] * share, glance(time, seed, 3.4, 0.12))
  puppet.bend('throat', feed[2] * share)
  puppet.bend('head', feed[3] * share + nibble)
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

/** `gait` belongs to this one animal: it knows where its feet stand. */
export const poseMammal = (puppet: Puppet, moment: Moment, shape: MammalShape, gait: Gait): void => {
  const { action, time, seed } = moment
  const { leg, sits, tail: [tailAngle, tailSwing] } = shape
  puppet.bend('earRight', 0, glance(time, seed + 3, 1.3, 0.5))
  puppet.bend('earLeft', 0, glance(time, seed + 5, 1.7, 0.5))
  puppet.bend(TAIL[0], tailAngle, tailSwing * Math.sin(time * 1.3 + seed))
  if (!MOVING.has(action)) {
    puppet.bend('chest', 0.008 * breathOf(time, seed))
    if (action === 'graze') feedOn(puppet, moment, shape)
    else if (action === 'feed') feedOn(puppet, moment, shape, downToTray(moment, shape))
    else if (action === 'watch') watchPlayer(puppet, moment)
    else if (action !== 'sit') lookAround(puppet, moment)
    else if (sits === 'rolled up') rollUp(puppet, leg)
    else sitDown(puppet, moment, leg, sits)
  }
  // The gait goes on for a moment after the last step and takes over before the first one, so nothing jumps.
  gait.carry(puppet, moment)
  gait.plant(puppet, moment)
  goAlong(puppet, moment, gait)
  gait.level(puppet)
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
    const isBeating = action === 'fly' && (!bursts || fraction(time / BURST.cycle + seed) < BURST.beating)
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
  const flick = fraction(time * 0.45 + seed) < 0.09 ? 0.3 : 0
  puppet.bend('body', upright)
  puppet.bend('head', -upright * 0.75, looks)
  puppet.bend('tail', -flick)
  if (action === 'hop') {
    puppet.lift = 0.028 * Math.abs(Math.sin((travelled / 0.17) * Math.PI))
    puppet.bend('body', upright * 0.5)
  } else if (action === 'peck' && fraction(time * 0.7 + seed) < 0.55) {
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
  const hammers = action === 'peck' && fraction(time * 0.75 + seed) < 0.5
  // It points up the trunk. Leaning back brings the beak away from the bark, the hammering back to it.
  puppet.bend('body', 0.28)
  puppet.bend('tail', 0.12)
  puppet.bend('neck', hammers ? -0.5 + 0.35 * Math.sin(time * 85) : 0.05)
  puppet.bend('head', hammers ? -0.75 : -0.3, hammers ? 0 : glance(time, seed, 1.1, 0.7))
}
