import { clamp01, lerp, smoothstep, vec3 } from '../../core/math'
import { noise2 } from '../../core/noise'
import { between, type Random } from '../../core/random'
import type { FallenWood } from '../layout'
import { placeIn, TOWER, type Place } from '../site'
import { SITE_LEVEL, terrainHeight } from '../terrain'
import { archCurtain, overgrow, type Growth } from './growth'
import { mergeIvy, type Patch } from './ivy'
import { boxIn, facing, pointIn, rolled, stairSlope, type Board, type Solid, type Stone } from './blocks'
import { wallSolids, wallStones, type Wall } from './masonry'

export interface Building { readonly solids: readonly Solid[]; readonly stones: readonly Stone[]; readonly boards: readonly Board[]; readonly wood: readonly FallenWood[]; readonly growth: Growth }

const GROUND = SITE_LEVEL
const { inner: IN, wall: THICK, stairs: STAIRS } = TOWER
const [, FIRST, SECOND] = TOWER.floors
const MIDDLE = IN + THICK / 2
const OUT = IN + THICK
/** The walls stand deeper than the ground, which is not quite level around them. */
const FOOTING = 0.5

/** Outline of the broken walls: heights above the ground at places along each wall, with straight lines in between. */
const outline = (points: readonly (readonly [along: number, height: number])[], seed: number, rough = 0.16) => (along: number): number => {
  const next = points.findIndex(([at]) => at >= along)
  const [a, b] = [points[Math.max(0, next - 1)]!, points[next < 0 ? points.length - 1 : next]!]
  const t = b[0] > a[0] ? clamp01((along - a[0]) / (b[0] - a[0])) : 1
  return GROUND + lerp(a[1], b[1], t) + noise2(along * 1.9, seed) * rough
}

/** Side walls stand between the front and the back wall. */
const WALLS: readonly Wall[] = [
  // Front, from left to right: the door, and a window above it. Beside the last landing it is low: there one sees the stream.
  {
    frame: TOWER, from: [-OUT, -MIDDLE], to: [OUT, -MIDDLE], thickness: THICK, base: GROUND - FOOTING,
    top: outline([[0, 3.9], [0.9, 4.7], [1.8, 5.6], [2.5, 6.4], [3.1, 6.6], [3.5, 6.2], [3.7, 5.84], [5.35, 5.84], [5.6, 6.3], [6.3, 6.6]], 3, 0.05),
    openings: [
      { at: OUT + TOWER.door, width: 1.2, bottom: GROUND - FOOTING, spring: GROUND + 1.55, arched: true },
      { at: OUT - 0.1, width: 0.8, bottom: GROUND + FIRST + 0.75, spring: GROUND + FIRST + 1.5, arched: true },
    ],
  },
  // Right, from front to back. Its gap at the top is low enough to look downstream, to the pond.
  {
    frame: TOWER, from: [MIDDLE, -IN], to: [MIDDLE, IN], thickness: THICK, base: GROUND - FOOTING,
    top: outline([[0, 6.7], [0.3, 6.3], [0.55, 5.86], [1.75, 5.86], [1.95, 6.4], [2.3, 6.7], [2.6, 7.3], [3.1, 7.2], [3.5, 6.8], [4.1, 6.9], [4.8, 6.4]], 11, 0.04),
    openings: [{ at: 2.9, width: 0.26, bottom: GROUND + 1, spring: GROUND + 1.9, arched: false }],
  },
  // Back, from left to right: hardly anything is left of its left end.
  {
    frame: TOWER, from: [-OUT, MIDDLE], to: [OUT, MIDDLE], thickness: THICK, base: GROUND - FOOTING,
    top: outline([[0, 2.5], [1, 3.1], [1.8, 3.5], [2.6, 4.6], [3.6, 5.1], [4.6, 6.2], [6.3, 6.4]], 23),
    openings: [{ at: 4.4, width: 0.26, bottom: GROUND + FIRST + 0.7, spring: GROUND + FIRST + 1.6, arched: false }],
  },
  // Left, from front to back. A tree fell on it and broke its far end.
  {
    frame: TOWER, from: [-MIDDLE, -IN], to: [-MIDDLE, IN], thickness: THICK, base: GROUND - FOOTING,
    top: outline([[0, 4], [1, 4.5], [1.7, 3.9], [2.4, 3.5], [2.9, 2.62], [3.9, 2.55], [4.8, 2.5]], 37, 0.06),
    openings: [{ at: 1.7, width: 0.26, bottom: GROUND + 1, spring: GROUND + 1.9, arched: false }],
  },
]

const STEPS = 13
/** Stairs leave this much of the corners free: the landings. */
const LANDING = IN - STAIRS + 0.05
const RUN = (2 * LANDING) / (STEPS - 1)
const RISE = FIRST / STEPS
const NOSE = 0.03
/** The slope for the player begins this much of a step before the first one: it runs through the middle of the steps. */
const FOOT = 0.7

interface Flight { readonly at: (along: number, across: number) => Place; readonly floor: number; readonly massive: boolean }
/** Along: from the first step to the landing. Across: 0 at the open side, 1 at the wall. */
const FLIGHTS: readonly Flight[] = [
  { at: (along, across) => [-LANDING + along, IN - STAIRS * (1 - across)], floor: 0, massive: true },
  { at: (along, across) => [IN - STAIRS * (1 - across), LANDING - along], floor: FIRST, massive: false },
]

const makeFlight = ({ at, floor, massive }: Flight, random: Random): Pick<Building, 'solids' | 'stones'> => {
  const treads = Array.from({ length: STEPS - 1 }, (_, n) => {
    const top = GROUND + floor + RISE * (n + 1)
    const [near, far] = [at(n * RUN, 0), at((n + 1) * RUN, 1)]
    const bottom = massive ? GROUND - 0.1 : top - 0.3
    const solid: Solid = { ...boxIn(TOWER, [near[0], bottom, near[1]], [far[0], top, far[1]]), part: 'stairs', material: 'stone', only: 'things' }
    // Steps reach a little over the one below, and into the wall.
    const [a, b] = [at(n * RUN - NOSE, -0.02), at((n + 1) * RUN + 0.02, 1.08)]
    const stone: Stone = { ...boxIn(TOWER, [a[0], top - (massive ? RISE + 0.03 : 0.2), a[1]], [b[0], top, b[1]]), kind: 'slab', seed: random() }
    return { solid, stone }
  })
  const slope = stairSlope(TOWER, at(-FOOT * RUN, 0.5), GROUND + floor, at(2 * LANDING, 0.5), GROUND + floor + FIRST, STAIRS)
  // The masonry below stops the player too, but it stays under the slope.
  const core = massive ? treads.slice(2).map(({ solid }): Solid => ({ ...solid, center: { ...solid.center, y: solid.center.y - RISE }, only: 'player' })) : []
  return { solids: [slope, ...core, ...treads.map(({ solid }) => solid)], stones: treads.map(({ stone }) => stone) }
}

/** Masonry under the first flight, seen from the room. */
const cheek: Wall = {
  frame: TOWER, from: [-LANDING, IN - STAIRS + 0.14], to: [IN, IN - STAIRS + 0.14], thickness: 0.28, base: GROUND - 0.1,
  top: (along) => GROUND + Math.min(STEPS - 1, Math.floor(along / RUN)) * RISE + 0.06,
}

/** Big flat stones in the corners where a flight ends. */
const LANDINGS = [
  { from: [LANDING, IN - STAIRS], to: [IN, IN], y: FIRST, part: 'stairs' },
  { from: [IN - STAIRS, -IN], to: [IN, -LANDING], y: SECOND, part: 'topFloor' },
] as const

const makeLanding = ({ from, to, y, part }: (typeof LANDINGS)[number], random: Random): { readonly solid: Solid; readonly stone: Stone } => {
  const [low, high] = [GROUND + y - 0.24, GROUND + y]
  return {
    solid: { ...boxIn(TOWER, [from[0], low, from[1]], [to[0], high, to[1]]), part, material: 'stone' },
    stone: { ...boxIn(TOWER, [from[0] - 0.02, low, from[1] - 0.02], [to[0] + 0.08, high, to[1] + 0.02]), kind: 'slab', seed: random() },
  }
}

const PLANK = { width: 0.23, gap: 0.014, thick: 0.055 } as const
/** Colliders of planks are thicker, so that nothing falls through. */
const PLANK_SOLID = 0.12

/** Planks side by side from a0 to a1. `reach` tells where the pieces of the plank at a begin and end. */
const makePlanks = (a0: number, a1: number, y: number, part: 'floor' | 'topFloor', reach: (a: number) => readonly Place[], random: Random): Pick<Building, 'solids' | 'boards'> => {
  const pitch = PLANK.width + PLANK.gap
  const pieces = Array.from({ length: Math.floor((a1 - a0) / pitch + 1e-6) }, (_, n) => a0 + (n + 0.5) * pitch)
    .flatMap((a) => reach(a).map(([b0, b1]) => ({ a, b0, b1 }))).filter(({ b0, b1 }) => b1 - b0 > 0.25)
  const top = GROUND + y
  return {
    solids: pieces.map(({ a, b0, b1 }): Solid => ({ ...boxIn(TOWER, [a - pitch / 2, top - PLANK_SOLID, b0], [a + pitch / 2, top, b1]), part, material: 'planks' })),
    boards: pieces.map(({ a, b0, b1 }): Board => {
      const lift = between(random, -0.012, 0.004)
      const flat = boxIn(TOWER, [a - PLANK.width / 2, top - PLANK.thick + lift, b0], [a + PLANK.width / 2, top + lift, b1])
      return { ...flat, rotation: rolled(flat.rotation, between(random, -0.012, 0.012)), seed: random() }
    }),
  }
}

/** The first floor leaves the stairwell open and has a hole where the roof came down. */
const HOLE = { a: [-1.35, -0.25], b: [-0.95, 0.75] } as const
const firstFloor = (random: Random) => makePlanks(-IN, IN, FIRST, 'floor', (a) => {
  const whole: Place = [-IN, IN - STAIRS - between(random, 0, 0.03)]
  if (a < HOLE.a[0] || a > HOLE.a[1]) return [whole]
  return [[whole[0], HOLE.b[0] + between(random, -0.3, 0.12)], [HOLE.b[1] + between(random, -0.12, 0.25), whole[1]]]
}, random)

/** All that is left up there: a few planks beside the last landing, shorter and shorter. */
const TOP_FLOOR_FROM = 0.25
const topFloor = (random: Random) => makePlanks(TOP_FLOOR_FROM, IN - STAIRS, SECOND, 'topFloor', (a) =>
  [[-IN, lerp(-1.62, -1, smoothstep(TOP_FLOOR_FROM, 1.2, a)) + between(random, -0.12, 0.12)]], random)

/** Round beam. Broken ones end in a point. */
const beam = (from: Place, to: Place, y0: number, y1: number, r: number, moss: number, broken = false): FallenWood => {
  const [a, b] = [pointIn(TOWER, from, GROUND + y0), pointIn(TOWER, to, GROUND + y1)]
  const taper = (t: number): number => (broken ? 1 - 0.25 * smoothstep(0.86, 1, t) : 1 - 0.08 * t)
  return { moss, solid: true, nodes: [0, 0.3, 0.6, 0.86, 1].map((t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t), r: r * taper(t) })) }
}

/** A beech fell against the tower and broke the wall. Its trunk leads from the ground to the first floor. */
export const FALLEN_TREE: { readonly root: Place; readonly tip: Place } = { root: [-8.4, -2.3], tip: [-2.75, 1] }
const TRUNK = { foot: 0.25, end: 0.17, over: 3.02 } as const
const fallenTree = (random: Random): readonly FallenWood[] => {
  const { root, tip } = FALLEN_TREE
  const [x, z] = placeIn(TOWER, ...root)
  const low = terrainHeight(x, z) - GROUND + 0.12
  const at = (t: number): Place => [lerp(root[0], tip[0], t), lerp(root[1], tip[1], t)]
  const height = (t: number): number => lerp(low, TRUNK.over - TRUNK.end, t)
  const spot = (t: number, r: number) => ({ ...pointIn(TOWER, at(t), GROUND + height(t) + Math.sin(t * 7) * 0.015), r })
  const trunk: FallenWood = { moss: 0.95, solid: true, nodes: [-0.04, 0.15, 0.35, 0.55, 0.75, 0.92, 1.05, 1.1].map((t) => spot(t, lerp(TRUNK.foot, TRUNK.end, Math.max(0, t)) * (t > 1.08 ? 0.8 : 1))) }
  const foot = spot(-0.04, 0)
  // The roots came out of the ground with it.
  const roots = Array.from({ length: 11 }, (_, n): FallenWood => {
    const [angle, long, r] = [(n / 11) * Math.PI * 2 + between(random, -0.2, 0.2), between(random, 0.55, 1.15), between(random, 0.035, 0.075)]
    const [side, up, back] = [Math.cos(angle) * long, Math.sin(angle) * long, between(random, 0.05, 0.4)]
    const [c, s] = [Math.cos(TOWER.yaw + 0.53), Math.sin(TOWER.yaw + 0.53)]
    return { moss: 0.7, solid: false, nodes: [0, 0.4, 0.75, 1].map((t) => ({ x: foot.x - s * side * t - c * back * t * t, y: foot.y + up * t - 0.12 * t * t, z: foot.z + c * side * t - s * back * t * t, r: r * (1.1 - t * 0.85) })) }
  })
  // Stubs of branches, out of the way of the feet.
  const stubs = [[0.42, -1], [0.6, 1], [0.72, -1]].map(([t, side]): FallenWood => {
    const from = spot(t!, 0)
    const [c, s] = [Math.cos(TOWER.yaw + 0.53), Math.sin(TOWER.yaw + 0.53)]
    return { moss: 0.6, solid: false, nodes: [0, 0.5, 1].map((u) => ({ x: from.x + (-s * side! * 0.8 + c * 0.35) * u, y: from.y - 0.08 * u, z: from.z + (c * side! * 0.8 + s * 0.35) * u, r: 0.05 * (1 - 0.55 * u) })) }
  })
  return [trunk, ...roots, ...stubs]
}

const BEAM = 0.11
const beams = (): readonly FallenWood[] => {
  const [low, high] = [FIRST - PLANK.thick - BEAM, SECOND - PLANK.thick - BEAM]
  return [
    ...[-1.95, -1.1, 0.95].map((b) => beam([-IN - 0.2, b], [IN + 0.2, b], low, low, BEAM, 0.3)),
    // The beam at the hole broke.
    beam([-IN - 0.2, -0.1], [-1.2, -0.06], low, low - 0.03, BEAM, 0.4, true), beam([IN + 0.2, -0.1], [-0.3, -0.14], low, low - 0.06, BEAM, 0.3, true),
    ...[-2.15, -1.62].map((b) => beam([IN + 0.2, b], [TOP_FLOOR_FROM - 0.35 - (b + 2.15) * 0.5, b], high, high - 0.02, BEAM, 0.4, true)),
    beam([1.25, IN + 0.2], [1.27, IN - 0.75], high, high - 0.04, BEAM, 0.6, true),
    // What fell down lies along the right wall and outside.
    beam([2.12, -1.5], [2.0, 1.2], 0.3, 0.1, BEAM, 0.7, true), beam([1.72, -1.9], [2.1, 0.8], 0.12, 0.12, 0.09, 0.8, true),
    beam([-5.6, 1.1], [-3.5, 2.7], 0.02, 0.85, 0.12, 0.9, true),
  ]
}

/** Stones that fell from the walls, most of them below the gap in the back left corner. */
const HEAPS: readonly { readonly at: Place; readonly spread: number; readonly count: number }[] = [
  { at: [-3.9, 3.9], spread: 1.5, count: 34 }, { at: [1.9, -1.9], spread: 0.45, count: 9 }, { at: [4, 3.7], spread: 0.9, count: 8 }, { at: [-4, -3.4], spread: 0.8, count: 7 },
]
const BIG_STONE = 0.13
const makeRubble = (random: Random): Pick<Building, 'solids' | 'stones'> => {
  const stones = HEAPS.flatMap(({ at, spread, count }) => Array.from({ length: count }, (): Stone => {
    const [angle, out] = [random() * Math.PI * 2, spread * Math.sqrt(random())]
    const [x, z] = placeIn(TOWER, at[0] + Math.cos(angle) * out, at[1] + Math.sin(angle) * out)
    const size = between(random, 0.07, 0.2)
    const half = vec3(size * between(random, 0.9, 1.5), size * between(random, 0.6, 0.9), size)
    // They pile up in the middle.
    const y = terrainHeight(x, z) + half.y * 0.55 + Math.max(0, 0.45 - out / spread) * 0.5 * random()
    return { kind: 'stone', seed: random(), center: vec3(x, y, z), half, rotation: rolled(facing(TOWER, random() * 6.28), between(random, -0.35, 0.35)) }
  }))
  return { stones, solids: stones.filter(({ half }) => half.x > BIG_STONE).map((stone): Solid => ({ ...stone, part: 'thing', material: 'stone' })) }
}

/** Where the ivy grows, wall by wall in the order of WALLS: outside first. */
const IVY: readonly (readonly Patch[])[] = [
  [{ side: -1, from: 0.1, to: 1.2, count: 9, height: 5.6, cover: 0.75 }, { side: -1, from: 2.95, to: 3.4, count: 4, height: 4.2 }, { side: -1, from: 4.4, to: 6.2, count: 9, height: 6, cover: 1 }, { side: 1, from: 3.4, to: 5.2, count: 3, height: 3.4 }],
  [{ side: -1, from: 0.1, to: 2.2, count: 8, height: 6.4, cover: 0.9 }, { side: -1, from: 3.6, to: 4.7, count: 5, height: 6.4, cover: 0.6 }, { side: 1, from: 0.2, to: 1.6, count: 3, height: 5.4 }],
  [{ side: 1, from: 0.4, to: 3.4, count: 9, height: 4.6, cover: 0.85 }, { side: 1, from: 4.6, to: 6.1, count: 6, height: 6.2, cover: 0.95 }, { side: -1, from: 0.9, to: 2.2, count: 4, height: 3.6, cover: 0.35 }],
  [{ side: 1, from: 0.1, to: 2.1, count: 8, height: 4.6, cover: 1 }, { side: 1, from: 3.6, to: 4.7, count: 5, height: 2.7, cover: 0.6 }, { side: -1, from: 0.2, to: 1.8, count: 6, height: 3.8, cover: 0.45 }],
]
/** Cushions on the broken edges. The gaps toward the stream and the pond stay free, and so does the end of the fallen tree. */
const MOUNDS: readonly (readonly (readonly [along: number, radius: number])[])[] = [
  [[0.35, 0.5], [1.1, 0.34], [2.5, 0.36], [3.05, 0.28], [6.05, 0.4]], [[0.1, 0.3], [2.5, 0.42], [3.15, 0.3], [4.3, 0.44]],
  [[0.5, 0.42], [1.5, 0.5], [2.6, 0.3], [3.8, 0.44], [4.9, 0.32], [5.9, 0.42]], [[0.4, 0.46], [1.2, 0.4], [2, 0.34], [4.4, 0.36]],
]
const STRANDS = 4

const growOnWalls = (stones: readonly (readonly Stone[])[], random: Random): Growth => {
  const growth = overgrow(WALLS.map((wall, n) => ({ wall, stones: stones[n]!, ivy: IVY[n]!, strands: STRANDS, mounds: MOUNDS[n]! })), GROUND + 0.05, random)
  const door = archCurtain(TOWER, [TOWER.door, -OUT], 1.5, GROUND + 2.42, random)
  return { ...growth, ...mergeIvy([growth, ...door]) }
}

export const makeTower = (random: Random): Building => {
  const masonry = WALLS.map((wall) => wallStones(wall, random))
  const flights = FLIGHTS.map((flight) => makeFlight(flight, random))
  const landings = LANDINGS.map((landing) => makeLanding(landing, random))
  const [first, top, rubble] = [firstFloor(random), topFloor(random), makeRubble(random)]
  return {
    solids: [
      ...WALLS.flatMap(wallSolids), ...flights.flatMap(({ solids }) => solids), ...landings.map(({ solid }) => solid), ...first.solids, ...top.solids, ...rubble.solids,
    ],
    stones: [...masonry.flat(), ...wallStones(cheek, random), ...flights.flatMap(({ stones }) => stones), ...landings.map(({ stone }) => stone), ...rubble.stones],
    boards: [...first.boards, ...top.boards],
    wood: [...beams(), ...fallenTree(random)],
    growth: growOnWalls(masonry, random),
  }
}
