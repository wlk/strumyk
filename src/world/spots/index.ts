import { createRandom } from '../../core/random'
import type { FallenWood, TreePlacement } from '../layout'
import type { Bracket } from './brackets'
import { makeClearing, makePile } from './clearing'
import { makeGiant } from './giant'
import { makeBowl, makeHollow } from './hollows'
import { roomFor, type Occupies } from './room'
import type { Shelter } from './shelter'
import type { CutFace } from './timber'
import { SPOT_TREES } from './trees'
import { makeBank, makeConfluence, makeSlope } from './valley'

export type { Bracket, BracketKind } from './brackets'
export type { Occupies } from './room'
export type { CutFace } from './timber'

/** What the places of the photos 3 to 11 have besides wood and trees. */
export interface Spots {
  /** Their pieces of `Layout.wood`: what grows on them is known from the photos. */
  readonly wood: readonly FallenWood[]
  readonly brackets: readonly Bracket[]
  readonly cuts: readonly CutFace[]
  /** The door and the inside of the shelter of sticks. */
  readonly shelter: Pick<Shelter, 'door' | 'middle'>
}

/** Every place has numbers of its own: a change in one of them leaves the others as they are. */
export const createSpots = (seed = 311): { readonly spots: Spots; readonly wood: readonly FallenWood[]; readonly isTaken: Occupies } => {
  const own = (n: number) => createRandom(seed + n * 101)
  const clearing = makeClearing(own(0))
  const scenes = [clearing, makePile(own(1)), makeHollow(own(2)), makeBowl(own(3)), makeGiant(own(4)), makeBank(own(5)), makeConfluence(own(6)), makeSlope(own(7))]
  const wood = scenes.flatMap((scene) => scene.wood)
  const { door, middle } = clearing.shelter
  return {
    wood, isTaken: roomFor(wood),
    spots: { wood, brackets: scenes.flatMap(({ brackets }) => brackets), cuts: scenes.flatMap(({ cuts }) => cuts), shelter: { door, middle } },
  }
}

/** The trees of these places. Their numbers go on from `firstId`. */
export const plantSpots = (firstId: number): readonly TreePlacement[] => SPOT_TREES.map((tree, n) => ({ ...tree, id: firstId + n }))
