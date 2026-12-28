import { between, type Random } from '../../core/random'
import { PLACED_STUB, UPROOTED } from '../uprooted'
import { FRAMES } from './places'
import { rootPlate } from './rootPlate'
import type { Scene } from './scene'
import { makeShelter, type Shelter } from './shelter'
import { brush, cutOf, lying, stump } from './timber'

const { clearing: C, pile: P } = FRAMES

/** Location 3: the shelter, a sawn stump in bare sand, a small tree that was torn out and cut off, and what fell from the old beech. */
export const makeClearing = (random: Random): Scene & { readonly shelter: Shelter } => {
  const shelter = makeShelter(C, [-6, 2.6], [-3.1, 3.3], random)
  const sawn = stump(C, [-2, -2.2], 0.19, 0.3, { moss: 0.75 })
  const stub = lying(C, { ...PLACED_STUB, r: [0.2, 0.185], lift: [0.36, 0.2], parts: 4, moss: 0.7 })
  const slabs = [
    lying(C, { from: [-0.4, 4], to: [0.5, 4.3], r: [0.24, 0.2], parts: 4, broken: [true, true], moss: 0.5, skin: 'rotten', rough: 0.3 }),
    lying(C, { from: [3.2, 4.1], to: [3.9, 3.7], r: [0.19, 0.22], parts: 4, broken: [true, true], moss: 0.3, skin: 'rotten', rough: 0.35 }),
    lying(C, { from: [0.9, 3.4], to: [1.5, 3.1], r: [0.16, 0.13], parts: 4, broken: [true, false], moss: 0.5, skin: 'rotten', rough: 0.3 }),
    lying(C, { from: [3.9, 5.2], to: [5.9, 5.8], r: [0.13, 0.11], moss: 0.6 }),
  ]
  return {
    shelter,
    wood: [
      ...shelter.wood, sawn, stub, ...rootPlate(stub.nodes[0]!, stub.nodes[1]!, { tree: UPROOTED.placedStub, ring: 0.62, earth: 'earth', lumps: 6, arms: 12, threads: 60 }, random), ...slabs,
      ...brush(C, [5.4, 1.8], 9, 0.9, random),
    ],
    cuts: [cutOf(sawn, 'last', 0.85), cutOf(stub, 'last', 0)],
    brackets: [],
  }
}

/** Poles beside each other in every layer, how far apart they lie, and how much higher the next layer begins, metres. */
const LAYERS = [8, 6, 4] as const
const STACK = { apart: 0.23, layer: 0.17, rest: 0.4 } as const

/** Locations 4 and 5: old poles, thrown on a stump years ago, and beside them a stump that wears a cap of moss. */
export const makePile = (random: Random): Scene => {
  const under = stump(P, [-1.3, 0], 0.24, 0.32, { moss: 0.3 })
  const capped = stump(P, [-4.4, -2.3], 0.2, 0.36, { moss: 1, skin: 'turf', rough: 0.12 })
  const poles = LAYERS.flatMap((count, layer) => Array.from({ length: count }, (_, n) => {
    const b = (n - (count - 1) / 2) * STACK.apart + between(random, -0.05, 0.05)
    const [long, turn] = [between(random, 2.2, 4), between(random, -0.13, 0.13)]
    const start = -1.75 + between(random, -0.35, 0.3)
    const r = between(random, 0.05, 0.1)
    return lying(P, {
      from: [start, b - turn * 0.5 * long], to: [start + long, b + turn * 0.5 * long], r: [r, r * 0.72], lift: [STACK.rest + layer * STACK.layer, layer * STACK.layer * 0.8], bow: between(random, -0.1, 0.1), parts: 5, moss: between(random, 0.05, 0.45),
    })
  }))
  const across = lying(P, { from: [-2, 1.5], to: [1.9, -1.6], r: [0.085, 0.03], lift: [0.5, 0.45], bow: 0.4, parts: 9, moss: 1 })
  return { wood: [under, capped, ...poles, across], cuts: [cutOf(under, 'last', 0.6), ...poles.slice(0, 7).map((log) => cutOf(log, 'first', 1))], brackets: [] }
}
