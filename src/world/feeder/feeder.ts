import { vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { FallenWood } from '../layout'
import { facing, rolled, type Board, type Solid } from '../ruins/blocks'
import type { Place } from '../site'
import { cutOf, pole, type CutFace } from '../spots/timber'
import { FEEDER, TRAY } from './place'
import { crookedPole, pitched, type Built } from './poles'

/**
 * A feeder as foresters build them: four posts, a tray between them, and a small gable roof that keeps the hay dry. Everything is round wood of
 * the forest, only the roof is made of split boards. All numbers are metres in its own axes, heights are above the ground in its middle.
 *
 * No pole that can be reached from above is as thick as a seat, or people would sit down in the hay.
 */
const POST = { a: 0.7, b: 0.29, foot: -0.45, r: [0.06, 0.052] } as const
/** What carries the floor: beams from post to post, and three poles on them. The thick one in the middle is what animals walk around. */
const CARRIES = { beam: { a: 0.6, up: 0.19, half: 0.37, r: 0.045 }, middle: { up: 0.235, r: 0.085 }, side: { b: 0.19, up: 0.275, r: 0.045 }, half: 0.84 } as const
/** Sticks across the tray, so close to each other that nothing falls through. */
const FLOOR = { sticks: 21, r: 0.04, half: 0.36 } as const
const RIM = { r: 0.05, half: 0.93, inside: 0.33 } as const
/** The roof. Its lower edges are high enough for antlers. */
const ROOF = { plate: 1.8, half: 0.93, ridge: 2.1, eaves: 0.6, pole: 0.045, rafter: 0.032, rafters: [-0.88, -0.3, 0.3, 0.88], tie: 0.034 } as const
/** How steep it is, radians. */
const PITCH = Math.atan2(ROOF.ridge - (ROOF.plate + ROOF.pole + ROOF.rafter), POST.b)
/**
 * Split boards that lie on each other like scales, from the ridge down: how many on each side, half of their length, width and thickness, how
 * far the next one is lower down the slope, how far they lie above the middle of the rafters, and how much flatter than the roof, radians.
 */
const BOARD = { count: 6, half: 0.98, wide: 0.075, thick: 0.0105, apart: 0.118, first: 0.07, above: 0.046, flatter: 0.18 } as const
/** The two boards that cover the ridge. */
const CAP = { wide: 0.07, down: 0.055, above: 0.074 } as const
/** One slab on each side stops things and people instead of the single boards. */
const SLAB = { above: 0.046, thick: 0.03 } as const
/** Nobody hews two boards alike: metres and radians. */
const UNEVEN = { along: 0.025, long: 0.03, up: 0.003, roll: 0.006, turn: 0.012 } as const
const SIDES = [-1, 1] as const

/** A place on one side of the roof: so far down from the ridge, and so far above the middle of the rafters. */
const onRoof = (side: number, down: number, above: number): readonly [b: number, up: number] =>
  [side * (down * Math.cos(PITCH) + above * Math.sin(PITCH)), ROOF.ridge - down * Math.sin(PITCH) + above * Math.cos(PITCH)]

const posts = (at: Built, random: Random): readonly FallenWood[] => SIDES.flatMap((a) => SIDES.map((b) => {
  const place: Place = [a * POST.a, b * POST.b]
  return crookedPole(at(place, POST.foot), at(place, ROOF.plate), POST.r, 0.008, random, { skin: 'bare', moss: between(random, 0.25, 0.5) })
}))

const tray = (at: Built, random: Random): { readonly wood: readonly FallenWood[]; readonly sawn: readonly FallenWood[] } => {
  const { beam, middle, side, half } = CARRIES
  const long = (b: number, up: number, r: number): FallenWood => pole(at([-half, b], up), at([half, b], up), r, r * 0.94, { moss: 0.4 })
  const sticks = Array.from({ length: FLOOR.sticks }, (_, n) => {
    const a = (n / (FLOOR.sticks - 1) - 0.5) * 2 * (TRAY.halfA - FLOOR.r)
    return pole(at([a, -FLOOR.half - random() * 0.03], TRAY.floor - FLOOR.r), at([a, FLOOR.half + random() * 0.03], TRAY.floor - FLOOR.r), FLOOR.r, FLOOR.r, { moss: random() * 0.4 })
  })
  const up = TRAY.rim - RIM.r
  const rims = SIDES.map((b) => crookedPole(at([-RIM.half, b * (TRAY.halfB + 0.02)], up), at([RIM.half, b * (TRAY.halfB + 0.02)], up), [RIM.r, RIM.r * 0.92], 0.005, random, { moss: 0.3 }))
  const ends = SIDES.map((a) => pole(at([a * (TRAY.halfA + 0.01), -RIM.inside], up), at([a * (TRAY.halfA + 0.01), RIM.inside], up), RIM.r, RIM.r * 0.95, { moss: 0.3 }))
  return {
    wood: [
      ...SIDES.map((a) => pole(at([a * beam.a, -beam.half], beam.up), at([a * beam.a, beam.half], beam.up), beam.r, beam.r, { skin: 'bare' })),
      long(0, middle.up, middle.r), ...SIDES.map((b) => long(b * side.b, side.up, side.r)), ...ends,
    ],
    sawn: [...sticks, ...rims],
  }
}

/** What the boards lie on: plates over the posts, ties between them, and rafters that meet at the ridge. */
const truss = (at: Built, random: Random): readonly FallenWood[] => {
  const { plate, half, ridge, pole: r, rafter, eaves, tie } = ROOF
  const along = (b: number, up: number): FallenWood => crookedPole(at([-half, b], up), at([half, b], up), [r, r * 0.85], 0.006, random, { moss: 0.2 })
  const [down, tied, top] = [eaves / Math.cos(PITCH), plate + r + tie, ridge - (r + rafter) / Math.cos(PITCH)]
  return [
    ...SIDES.map((b) => along(b * POST.b, plate)), along(0, top),
    ...SIDES.flatMap((a) => [
      pole(at([a * POST.a, -POST.b - 0.08], tied), at([a * POST.a, POST.b + 0.08], tied), tie, tie * 0.9, { skin: 'bare' }),
      pole(at([a * POST.a, 0], tied), at([a * POST.a, 0], top), tie * 0.9, tie * 0.8, { skin: 'bare' }),
    ]),
    ...ROOF.rafters.flatMap((a) => SIDES.map((side) => {
      const [[b0, y0], [b1, y1]] = [onRoof(side, -0.02, 0), onRoof(side, down, 0)]
      return pole(at([a, b0], y0), at([a, b1], y1), rafter, rafter * 0.85, { moss: 0.15 })
    })),
  ]
}

const boards = (at: Built, random: Random): readonly Board[] => SIDES.flatMap((side) => {
  const board = (down: number, above: number, wide: number, flatter: number): Board => {
    const uneven = (by: number): number => between(random, -by, by)
    const [b, up] = onRoof(side, down, above + uneven(UNEVEN.up))
    const turned = facing(FEEDER, uneven(UNEVEN.turn))
    return {
      center: at([uneven(UNEVEN.along), b], up), half: vec3(BOARD.half + uneven(UNEVEN.long), BOARD.thick * between(random, 0.85, 1.2), wide),
      rotation: rolled(pitched(turned, side * (PITCH - flatter)), uneven(UNEVEN.roll)), seed: random(),
    }
  }
  return [
    ...Array.from({ length: BOARD.count }, (_, n) => board(BOARD.first + n * BOARD.apart, BOARD.above, BOARD.wide, BOARD.flatter)),
    board(CAP.down, CAP.above, CAP.wide, 0),
  ]
})

/** What stops whoever walks into the roof, and carries what is thrown onto it. */
const slabs = (at: Built): readonly Solid[] => SIDES.map((side) => {
  const long = BOARD.first + (BOARD.count - 1) * BOARD.apart + BOARD.wide
  const [b, up] = onRoof(side, long / 2, SLAB.above)
  return { center: at([0, b], up), half: vec3(BOARD.half, SLAB.thick / 2, long / 2), rotation: pitched(facing(FEEDER), side * PITCH), part: 'thing', material: 'planks' }
})

export interface Shed { readonly wood: readonly FallenWood[]; readonly boards: readonly Board[]; readonly solids: readonly Solid[]; readonly cuts: readonly CutFace[] }

export const buildShed = (at: Built, random: Random): Shed => {
  const { wood, sawn } = tray(at, random)
  return {
    wood: [...posts(at, random), ...wood, ...sawn, ...truss(at, random)], boards: boards(at, random), solids: slabs(at),
    cuts: sawn.flatMap((piece) => [cutOf(piece, 'first', between(random, 0.5, 1)), cutOf(piece, 'last', between(random, 0.5, 1))]),
  }
}
