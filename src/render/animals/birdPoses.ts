import { fraction } from '../../core/math'
import { glance, type Moment } from './poses'
import type { Puppet } from './puppet'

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

const TURN = Math.PI * 2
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
