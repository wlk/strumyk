import { vec3 } from '../../core/math'
import { between, type Random } from '../../core/random'
import type { Frame, Place } from '../site'
import { facing, pointIn, rolled, type Solid, type Stone } from './blocks'

/** Door or window. It ends in half a circle when it is arched. */
export interface Opening { readonly at: number; readonly width: number; readonly bottom: number; /** Where the arch begins. */ readonly spring: number; readonly arched: boolean }

/** A straight wall. Places along it are metres from its start; heights are heights in the world. */
export interface Wall {
  readonly frame: Frame
  readonly from: Place
  readonly to: Place
  readonly thickness: number
  readonly base: number
  readonly top: (along: number) => number
  readonly openings?: readonly Opening[]
}

type Range = readonly [from: number, to: number]

const COLUMN = 0.35
/** Beside and above openings the columns are narrower, to follow the arch. */
const FINE_COLUMN = 0.12
const BRICK = { along: 0.055, out: 0.125, gap: 0.018 } as const
/** Mortar lies this far behind the faces of the stones. */
const RECESS = 0.02
/** The same at the ends of a wall and beside its openings, where corners of the stones are worn. */
const END_RECESS = 0.05
const COURSE = [0.2, 0.33] as const
const STONE = [0.26, 0.66] as const
const LEAST_STONE = 0.13
const JOINT = 0.004
/** The uppermost course of a broken wall lies loose. */
const LOOSE_COURSE = 0.16

export const lengthOf = ({ from, to }: Wall): number => Math.hypot(to[0] - from[0], to[1] - from[1])
export const turnOf = ({ from, to }: Wall): number => Math.atan2(to[1] - from[1], to[0] - from[0])
/** A place in the wall: metres along it, and out of its middle plane. */
export const placeOn = (wall: Wall, along: number, out = 0): Place => {
  const length = lengthOf(wall)
  const [u, v] = [(wall.to[0] - wall.from[0]) / length, (wall.to[1] - wall.from[1]) / length]
  return [wall.from[0] + u * along - v * out, wall.from[1] + v * along + u * out]
}

/** Upper edge of an opening at a place along the wall, or null beside it. `margin` makes the arch wider, for its bricks. */
const ceilingOf = ({ at, width, spring, arched }: Opening, along: number, margin = 0): number | null => {
  const [r, off] = [width / 2 + margin, Math.abs(along - at)]
  if (off >= r) return null
  return arched ? spring + Math.sqrt(r * r - off * off) : off < width / 2 ? spring : null
}

/** Free width of an opening at some height. */
const gapAt = (opening: Opening, y: number): Range | null => {
  const { at, width, bottom, spring, arched } = opening
  const ring = arched ? BRICK.out * 2 : 0
  if (y < bottom || y > spring + (arched ? width / 2 + ring : 0)) return null
  if (y <= spring) return [at - width / 2, at + width / 2]
  const r = width / 2 + ring
  const half = Math.sqrt(r * r - (y - spring) ** 2)
  return [at - half, at + half]
}

/** What is left of a range without the gaps. */
const without = (range: Range, gaps: readonly Range[]): readonly Range[] =>
  gaps.reduce<readonly Range[]>((left, [lo, hi]) => left.flatMap(([a, b]): readonly Range[] =>
    hi <= a || lo >= b ? [[a, b]] : [[a, lo] as const, [hi, b] as const].filter(([p, q]) => q - p > 1e-6)), [range])

/** Cuts a range into equal pieces that are not wider than asked. */
const divide = ([from, to]: Range, widest: number): readonly Range[] => {
  const count = Math.max(1, Math.ceil((to - from) / widest))
  return Array.from({ length: count }, (_, n): Range => [from + ((to - from) * n) / count, from + ((to - from) * (n + 1)) / count])
}

interface Column { readonly along: Range; readonly heights: readonly Range[] }

/** The wall as upright pieces, without its openings. */
const columnsOf = (wall: Wall): readonly Column[] => {
  const openings = wall.openings ?? []
  const wide = openings.map(({ at, width }): Range => [at - width / 2, at + width / 2])
  const pieces = [...without([0, lengthOf(wall)], wide).flatMap((range) => divide(range, COLUMN)), ...wide.flatMap((range) => divide(range, FINE_COLUMN))]
  return pieces.map((along) => {
    const middle = (along[0] + along[1]) / 2
    const gaps = openings.flatMap((opening): readonly Range[] => {
      const nearest = Math.min(along[1], Math.max(along[0], opening.at))
      const ceiling = middle > opening.at - opening.width / 2 && middle < opening.at + opening.width / 2 ? ceilingOf(opening, nearest) : null
      return ceiling === null ? [] : [[opening.bottom, ceiling]]
    })
    return { along, heights: without([wall.base, Math.max(wall.base + 0.02, wall.top(middle))], gaps) }
  })
}

/** What stops the player and thrown things. */
export const wallSolids = (wall: Wall): readonly Solid[] => columnsOf(wall).flatMap(({ along: [s0, s1], heights }) => heights.map(([y0, y1]): Solid => ({
  part: 'wall', material: 'stone', center: pointIn(wall.frame, placeOn(wall, (s0 + s1) / 2), (y0 + y1) / 2),
  half: vec3((s1 - s0) / 2, (y1 - y0) / 2, wall.thickness / 2), rotation: facing(wall.frame, turnOf(wall)),
})))

/** The broken edge beside a column: mortar must not stand up alone where the stones next to it are gone. */
const NEIGHBOURS = 0.3
const lowestTop = (wall: Wall, s0: number, s1: number): number =>
  Math.min(...[s0 - NEIGHBOURS, s0, s1, s1 + NEIGHBOURS].map((along) => wall.top(Math.min(lengthOf(wall), Math.max(0, along)))))

/** The mortar between the stones: the same columns, a little smaller. */
const mortarOf = (wall: Wall): readonly Stone[] => columnsOf(wall).flatMap(({ along: [s0, s1], heights }) => heights.flatMap(([y0, y1]): readonly Stone[] => {
  const openings = wall.openings ?? []
  const [lefts, rights] = [openings.map(({ at, width }) => at - width / 2), openings.map(({ at, width }) => at + width / 2)]
  const isAt = (along: number, places: readonly number[]): boolean => places.some((place) => Math.abs(place - along) < 1e-6)
  // What is above or below an opening reaches over the gap that this leaves.
  const a = isAt(s0, [0, ...rights]) ? s0 + END_RECESS : isAt(s0, lefts) ? s0 - END_RECESS : s0
  const b = isAt(s1, [lengthOf(wall), ...lefts]) ? s1 - END_RECESS : isAt(s1, rights) ? s1 + END_RECESS : s1
  const top = Math.min(y1, lowestTop(wall, s0, s1)) - LOOSE_COURSE
  if (top - y0 < 0.04) return []
  return [{
    kind: 'mortar', seed: 0.5, center: pointIn(wall.frame, placeOn(wall, (a + b) / 2), (y0 + top) / 2),
    half: vec3((b - a) / 2, (top - y0) / 2, wall.thickness / 2 - RECESS), rotation: facing(wall.frame, turnOf(wall)),
  }]
}))

/** Bricks that stand around the arch of a door or window. */
const archOf = (wall: Wall, { at, width, spring }: Opening, random: Random): readonly Stone[] => {
  const middle = width / 2 + BRICK.out
  const count = Math.round((Math.PI * middle) / (BRICK.along * 2 + BRICK.gap))
  return Array.from({ length: count }, (_, n): Stone => {
    const angle = (Math.PI * (n + 0.5)) / count
    return {
      kind: 'brick', seed: random(), center: pointIn(wall.frame, placeOn(wall, at + Math.cos(angle) * middle, between(random, -0.012, 0.012)), spring + Math.sin(angle) * middle),
      half: vec3(BRICK.out, BRICK.along, wall.thickness / 2 + 0.015), rotation: rolled(facing(wall.frame, turnOf(wall)), angle),
    }
  })
}

/** Widths of the stones in one course: together exactly as long as the range. */
const cut = ([from, to]: Range, random: Random): readonly Range[] => {
  const cuts = [from]
  while (to - cuts.at(-1)! > STONE[1]) cuts.push(cuts.at(-1)! + between(random, ...STONE))
  if (cuts.length > 1 && to - cuts.at(-1)! < LEAST_STONE) cuts.pop()
  return cuts.map((start, n): Range => [start, cuts[n + 1] ?? to])
}

/** Fieldstones in uneven courses, one leaf on each face of the wall. */
const courseStones = (wall: Wall, random: Random): readonly Stone[] => {
  const length = lengthOf(wall)
  const rotation = facing(wall.frame, turnOf(wall))
  const highest = Math.max(...Array.from({ length: 24 }, (_, n) => wall.top((length * n) / 23)))
  const stones: Stone[] = []
  for (let y = wall.base; y < highest;) {
    const height = between(random, ...COURSE)
    const middle = y + height / 2
    const gaps = (wall.openings ?? []).flatMap((opening): readonly Range[] => { const gap = gapAt(opening, middle); return gap ? [gap] : [] })
    for (const side of [-1, 1]) for (const range of without([0, length], gaps)) for (const [s0, s1] of cut(range, random)) {
      const along = (s0 + s1) / 2
      const [proud, seed] = [between(random, -0.004, 0.024), random()]
      if (s1 - s0 < 0.05 || y + height * 0.55 > wall.top(along)) continue
      const deep = wall.thickness / 4 + proud / 2
      stones.push({
        kind: 'stone', seed, center: pointIn(wall.frame, placeOn(wall, along, side * deep), middle),
        half: vec3((s1 - s0) / 2 - JOINT, height / 2 - JOINT, deep), rotation: rolled(rotation, between(random, -0.025, 0.025)),
      })
    }
    y += height
  }
  return stones
}

/** One long stone across a narrow window. */
const lintelOf = (wall: Wall, { at, width, spring }: Opening, random: Random): Stone => ({
  kind: 'slab', seed: random(), center: pointIn(wall.frame, placeOn(wall, at), spring + 0.09),
  half: vec3(width / 2 + 0.16, 0.09, wall.thickness / 2 + 0.035), rotation: facing(wall.frame, turnOf(wall)),
})

export const wallStones = (wall: Wall, random: Random): readonly Stone[] => [
  ...mortarOf(wall), ...courseStones(wall, random),
  ...(wall.openings ?? []).flatMap((opening) => (opening.arched ? archOf(wall, opening, random) : [lintelOf(wall, opening, random)])),
]
