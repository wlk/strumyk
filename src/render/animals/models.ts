import type { Look } from '../../config/fauna'
import { boar, boarYoung, piglet } from './boars'
import { fawn, roeBuck, roeDoe, roeWinter } from './deer'
import { buzzard, buzzardPale, crane, craneYoung, drake, duck, goose } from './largeBirds'
import { fox, hare, hedgehog, squirrel, squirrelDark, squirrelWinter } from './smallMammals'
import { Gait } from './gait'
import { isWing, poseBird, poseWoodpecker, type BirdShape } from './birdPoses'
import { poseMammal, type MammalShape, type Moment } from './poses'
import { Posture } from './posture'
import type { Puppet } from './puppet'
import type { Body, Joint } from './shells'
import { blackbird, blackbirdHen, blueTit, bullfinch, bullfinchHen, greatTit, jay, kingfisher, woodpecker, woodpeckerHen } from './songbirds'

export type Pose = (puppet: Puppet, moment: Moment) => void

export interface Model {
  readonly body: () => Body
  /** The way one animal with these joints moves. It may remember where it stands: every animal needs its own. */
  readonly actor: (joints: readonly Joint[], seed: number) => Pose
  readonly isQuick: (joint: string) => boolean
  /** Joints with larger or smaller parts than the body was made with. */
  readonly sizes?: Readonly<Record<string, number>>
}

const never = (): boolean => false
const mammal = (body: () => Body, shape: MammalShape): Model => ({
  body, isQuick: never,
  actor: (joints, seed) => {
    const gait = new Gait(joints, shape, seed)
    const posture = new Posture(shape.leg)
    return (puppet, moment) => poseMammal(puppet, moment, shape, gait, posture)
  },
})
const bird = (body: () => Body, shape: Partial<BirdShape>, pose = poseBird): Model => {
  const full: BirdShape = { beats: 13, reach: 0.95, bursts: true, upright: 0.55, draught: 0, longLegs: false, ...shape }
  return { body, isQuick: isWing, actor: () => (puppet, moment) => pose(puppet, moment, full) }
}

/** A gallop: the feet of a pair land one after the other. Those who bound put them down side by side and fly further. */
const GALLOP = [0.08, 0.5] as const
const BOUND = [0.03, 0.56] as const

const DEER: MammalShape = { leg: 0.62, stride: 1, leap: 0.2, bound: GALLOP, spine: 0.28, feed: [-0.1, -1.05, -1, 0.95], nose: [-0.14, -0.1, -1.05, -1, 1.1], muzzle: [0.92, 0.77], sits: 'low', tail: [0, 0] }
const BOAR: MammalShape = { leg: 0.5, stride: 1, leap: 0.06, bound: GALLOP, spine: 0.3, feed: [-0.06, -0.24, -0.22, -0.22], nose: [-0.07, -0.06, -0.24, -0.22, -0.2], muzzle: [0.43, 0.33], sits: 'low', tail: [0, 0.35] }
const SQUIRREL: MammalShape = { leg: 0.056, stride: 1.5, leap: 0.5, bound: BOUND, spine: 0.9, feed: [-0.15, -0.45, -0.35, 0.1], nose: [0, -0.16, -0.47, -0.36, 0.1], sits: 'upright', tail: [-0.12, 0.04] }

const CRANE: Partial<BirdShape> = { beats: 2.3, bursts: false, upright: 0.3, longLegs: true, reach: 0.5 }
const BUZZARD: Partial<BirdShape> = { beats: 2.6, bursts: false, upright: 0.8, reach: 0.5 }

/** What every look consists of and how it moves. */
export const MODELS: Readonly<Record<Look, Model>> = {
  squirrel: mammal(squirrel, SQUIRREL),
  squirrelDark: mammal(squirrelDark, SQUIRREL),
  squirrelWinter: mammal(squirrelWinter, SQUIRREL),
  roeBuck: mammal(roeBuck, DEER),
  roeDoe: mammal(roeDoe, DEER),
  roeWinter: mammal(roeWinter, DEER),
  // Young ones are all head, ears and legs.
  fawn: { ...mammal(fawn, { ...DEER, nose: [-0.09, -0.1, -1.05, -1, 1.1] }), sizes: { head: 1.18, earRight: 1.12, earLeft: 1.12 } },
  boar: mammal(boar, BOAR),
  boarYoung: { ...mammal(boarYoung, BOAR), sizes: { earRight: 1.15, earLeft: 1.15 } },
  piglet: mammal(piglet, { ...BOAR, leg: 0.2, stride: 1.2, nose: [-0.14, -0.06, -0.24, -0.22, -0.2] }),
  fox: mammal(fox, { leg: 0.33, stride: 1, leap: 0.12, bound: GALLOP, spine: 0.6, feed: [-0.12, -0.75, -0.6, 0.35], nose: [-0.07, -0.11, -0.68, -0.54, 0.3], sits: 'low', tail: [0.1, 0.12] }),
  hare: mammal(hare, { leg: 0.19, stride: 1.4, leap: 0.35, bound: BOUND, spine: 0.9, feed: [-0.12, -0.4, -0.3, 0], nose: [-0.12, -0.11, -0.36, -0.27, -0.2], sits: 'low', tail: [0, 0] }),
  hedgehog: mammal(hedgehog, { leg: 0.042, stride: 1.3, leap: 0, bound: GALLOP, spine: 0, feed: [0, -0.15, -0.15, -0.1], nose: [0, 0, -0.13, -0.13, -0.2], sits: 'rolled up', tail: [0, 0] }),
  greatTit: bird(greatTit, { beats: 15 }),
  blueTit: bird(blueTit, { beats: 17, upright: 0.5 }),
  bullfinch: bird(bullfinch, { beats: 13, upright: 0.7 }),
  bullfinchHen: bird(bullfinchHen, { beats: 13, upright: 0.7 }),
  blackbird: bird(blackbird, { beats: 9, upright: 0.4 }),
  blackbirdHen: bird(blackbirdHen, { beats: 9, upright: 0.4 }),
  jay: bird(jay, { beats: 5, bursts: false, upright: 0.45, reach: 0.85 }),
  woodpecker: bird(woodpecker, { beats: 9 }, poseWoodpecker),
  woodpeckerHen: bird(woodpeckerHen, { beats: 9 }, poseWoodpecker),
  kingfisher: bird(kingfisher, { beats: 14, bursts: false, reach: 0.8 }),
  drake: bird(drake, { beats: 6.5, bursts: false, upright: 0.1, draught: 0.068, reach: 0.8 }),
  duck: bird(duck, { beats: 6.5, bursts: false, upright: 0.1, draught: 0.068, reach: 0.8 }),
  crane: bird(crane, CRANE),
  craneYoung: bird(craneYoung, CRANE),
  goose: bird(goose, { beats: 3.6, bursts: false, upright: 0.2, reach: 0.55 }),
  buzzard: bird(buzzard, BUZZARD),
  buzzardPale: bird(buzzardPale, BUZZARD),
}
