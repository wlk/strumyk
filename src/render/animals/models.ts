import type { Look } from '../../config/fauna'
import { boar, boarYoung, piglet } from './boars'
import { fawn, roeBuck, roeDoe, roeWinter } from './deer'
import { buzzard, buzzardPale, crane, craneYoung, drake, duck, goose } from './largeBirds'
import { fox, hare, hedgehog, squirrel, squirrelDark, squirrelWinter } from './smallMammals'
import { isWing, poseBird, poseMammal, poseWoodpecker, type BirdShape, type MammalShape, type Moment } from './poses'
import type { Puppet } from './puppet'
import type { Body } from './shells'
import { blackbird, blackbirdHen, blueTit, bullfinch, bullfinchHen, greatTit, jay, kingfisher, woodpecker, woodpeckerHen } from './songbirds'

export interface Model {
  readonly body: () => Body
  readonly pose: (puppet: Puppet, moment: Moment) => void
  readonly isQuick: (joint: string) => boolean
  /** Joints with larger or smaller parts than the body was made with. */
  readonly sizes?: Readonly<Record<string, number>>
}

const never = (): boolean => false
const mammal = (body: () => Body, shape: MammalShape): Model => ({ body, isQuick: never, pose: (puppet, moment) => poseMammal(puppet, moment, shape) })
const bird = (body: () => Body, shape: Partial<BirdShape>, pose = poseBird): Model => {
  const full: BirdShape = { beats: 13, reach: 0.95, bursts: true, upright: 0.55, draught: 0, longLegs: false, ...shape }
  return { body, isQuick: isWing, pose: (puppet, moment) => pose(puppet, moment, full) }
}

const DEER: MammalShape = { leg: 0.62, walk: 1.4, run: 4.6, leap: 0.55, feed: [-0.1, -1.05, -1, 0.95], sits: 'low', tail: [0, 0] }
const BOAR: MammalShape = { leg: 0.5, walk: 1.5, run: 4, leap: 0.16, feed: [-0.06, -0.24, -0.22, -0.22], sits: 'low', tail: [0, 0.35] }
const SQUIRREL: MammalShape = { leg: 0.056, walk: 2.4, run: 9, leap: 1.15, feed: [-0.15, -0.45, -0.35, 0.1], sits: 'upright', tail: [-0.12, 0.04] }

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
  fawn: { ...mammal(fawn, DEER), sizes: { head: 1.18, earRight: 1.12, earLeft: 1.12 } },
  boar: mammal(boar, BOAR),
  boarYoung: { ...mammal(boarYoung, BOAR), sizes: { earRight: 1.15, earLeft: 1.15 } },
  piglet: mammal(piglet, { ...BOAR, leg: 0.2, walk: 1.9 }),
  fox: mammal(fox, { leg: 0.33, walk: 1.7, run: 4.6, leap: 0.3, feed: [-0.12, -0.75, -0.6, 0.35], sits: 'low', tail: [0.1, 0.12] }),
  hare: mammal(hare, { leg: 0.19, walk: 2, run: 9, leap: 0.95, feed: [-0.12, -0.4, -0.3, 0], sits: 'low', tail: [0, 0] }),
  hedgehog: mammal(hedgehog, { leg: 0.042, walk: 1.5, run: 3, leap: 0, feed: [0, -0.15, -0.15, -0.1], sits: 'rolled up', tail: [0, 0] }),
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
