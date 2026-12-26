import { vec3, type Vec3 } from '../../core/math'
import { fbm2 } from '../../core/noise'
import { between, type Random } from '../../core/random'
import { distanceToWalls, localOf, onTrail, placeIn, TOWER, type Frame, type Place } from '../site'
import { SITE_LEVEL, terrainHeight } from '../terrain'
import { pointIn, type Stone } from './blocks'
import { climbingIvy, hangingStrand, ivyCarpet, ivyMound, mergeIvy, type Ivy, type IvyLeaf, type Patch } from './ivy'
import { lengthOf, placeOn, type Wall } from './masonry'

export interface Plant { readonly kind: 'fern' | 'grass'; readonly position: Vec3; readonly scale: number; readonly yaw: number }
/** What has taken over the ruins. */
export interface Growth extends Ivy { readonly plants: readonly Plant[] }

/** A wall together with the stones that are drawn. */
export interface BuiltWall {
  readonly wall: Wall
  readonly stones: readonly Stone[]
  readonly ivy: readonly Patch[]
  /** Strands per metre of its broken edge. */
  readonly strands: number
  /** Places along the edge with a cushion of ivy, and its radius. */
  readonly mounds?: readonly (readonly [along: number, radius: number])[]
}

const TOP = { plant: 0.8, grass: 0.68 } as const

/** Stones of the broken edge: nothing lies on them. */
const edgeOf = ({ wall, stones }: BuiltWall): readonly Stone[] => {
  const [a0, b0] = wall.from
  const long = lengthOf(wall)
  const [ua, ub] = [(wall.to[0] - a0) / long, (wall.to[1] - b0) / long]
  return stones.filter(({ kind, center, half }) => {
    if (kind !== 'stone') return false
    const [a, b] = localOf(wall.frame, center.x, center.z)
    return center.y + half.y > wall.top((a - a0) * ua + (b - b0) * ub) - 0.13
  })
}

const onEdge = (wall: BuiltWall, random: Random): readonly Plant[] => edgeOf(wall).filter(() => random() < TOP.plant).map(({ center, half }) => {
  const kind = random() < TOP.grass ? 'grass' : 'fern'
  return {
    kind, position: vec3(center.x + between(random, -0.08, 0.08), center.y + half.y - 0.02, center.z + between(random, -0.08, 0.08)), yaw: random() * 6.28,
    scale: kind === 'fern' ? between(random, 0.55, 1.15) : between(random, 0.9, 1.8),
  }
})

const overEdge = ({ wall, strands }: BuiltWall, random: Random): readonly Ivy[] => Array.from({ length: Math.round(strands * lengthOf(wall)) }, () => {
  const [along, side] = [between(random, 0.1, lengthOf(wall) - 0.1), random() < 0.6 ? -1 : 1]
  const at = (lift: number): Vec3 => pointIn(wall.frame, placeOn(wall, along, side * (wall.thickness / 2 + lift)), wall.top(along) + 0.05)
  const [edge, beyond] = [at(0.04), at(1.04)]
  return hangingStrand(edge, vec3(beyond.x - edge.x, 0, beyond.z - edge.z), between(random, 0.35, 1.5), random)
})

const cushions = ({ wall, mounds = [] }: BuiltWall, random: Random): readonly IvyLeaf[] => mounds.flatMap(([along, radius]) =>
  ivyMound(pointIn(wall.frame, placeOn(wall, along, between(random, -0.12, 0.12)), wall.top(along) - 0.06), radius, random))

/** Strands around the outside of an arch: they frame it like a curtain and leave the middle free. */
export const archCurtain = (frame: Frame, middle: Place, width: number, crown: number, random: Random): readonly Ivy[] => {
  const out = (() => { const [near, far] = [pointIn(frame, middle, 0), pointIn(frame, [middle[0], middle[1] - 1], 0)]; return vec3(far.x - near.x, 0, far.z - near.z) })()
  return Array.from({ length: 15 }, (_, n) => {
    const across = (n / 14) * 2 - 1
    const long = 0.14 + 0.75 * Math.abs(across) ** 2.4 + random() * 0.1
    return hangingStrand(pointIn(frame, [middle[0] + (across * width) / 2, middle[1] - 0.04], crown - 0.12 * across * across), out, long, random)
  })
}

/** Plants are scattered this far from the middle of the tower, more of them close to the walls. */
const AROUND = { reach: 5, count: 900 } as const
const around = (random: Random): readonly Plant[] => Array.from({ length: AROUND.count }, (): Plant | null => {
  const [x, z] = placeIn(TOWER, between(random, -AROUND.reach, AROUND.reach), between(random, -AROUND.reach, AROUND.reach))
  const [kind, keep, scale, yaw] = [random() < 0.42 ? 'fern' as const : 'grass' as const, random(), between(random, 0.9, 2), random() * 6.28]
  const away = distanceToWalls(x, z)
  // They grow in groups.
  const often = 0.75 - away * 0.4 + fbm2(x * 0.6, z * 0.6, 3) * 1.3
  return away > 0.05 && onTrail(x, z) < 0.25 && keep < often ? { kind, position: vec3(x, terrainHeight(x, z) - 0.01, z), scale, yaw } : null
}).filter((plant): plant is Plant => plant !== null)

/** Corners of the hall where light falls in through the breach, the door and the hole. */
const HALL: readonly Place[] = [[-2.1, -2.05], [-2.2, 1.2], [-1.1, -0.45], [-0.45, 0.25], [-1.15, 0.35], [-2.15, -1.1], [2.1, -2.1], [0.3, -2.15], [-0.6, -0.75], [1.1, 1.25]]
const inHall = (random: Random): readonly Plant[] => HALL.flatMap(([a, b], n) => [0, 1].map((k): Plant => {
  const [x, z] = placeIn(TOWER, a + between(random, -0.12, 0.12), b + between(random, -0.12, 0.12))
  return { kind: (n + k) % 2 === 0 ? 'fern' : 'grass', position: vec3(x, SITE_LEVEL - 0.01, z), scale: between(random, 0.6, 1), yaw: random() * 6.28 }
}))

/** `low` is where the ivy of the walls has its roots. */
export const overgrow = (walls: readonly BuiltWall[], low: number, random: Random): Growth => ({
  ...mergeIvy(walls.flatMap((built) => [
    ...built.ivy.map((patch) => climbingIvy(built.wall, patch, low, random)), ...overEdge(built, random),
    { vines: [], leaves: [...built.ivy.flatMap((patch) => ivyCarpet(built.wall, patch, low, random)), ...cushions(built, random)] },
  ])),
  plants: walls.flatMap((built) => onEdge(built, random)),
})

export const growAround = (random: Random): readonly Plant[] => [...around(random), ...inHall(random)]
