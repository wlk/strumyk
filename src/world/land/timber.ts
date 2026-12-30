import { lerp } from '../../core/math'
import { between, pick, type Random } from '../../core/random'
import { layTrunk, stumpAt, type TrunkSpec } from '../deadwood'
import type { FallenWood, WoodSkin } from '../layout'
import type { Spot } from '../site'
import type { Occupies } from '../spots'
import { WORLD } from '../stream'
import { terrainHeight } from '../terrain'
import type { TreeIndex } from '../woods'
import { isBlocked, randomOf, walkedAt } from './room'

/** In every stretch of the land, metres, on both sides of the valley: how many trunks and stumps on average. */
const STRETCH = 16
const PER_STRETCH = { trunks: 0.62, stumps: 0.5 } as const
/** Metres. Every sixth trunk or so came down with its roots. */
const TRUNK = { long: [4, 9.5], thick: [0.1, 0.25], taper: [0.45, 0.75], uprooted: 0.16, apart: 0.5 } as const
/**
 * The wall of earth between the roots, as shares of the trunk's radius. No hollow lies behind it: the net of the land is too
 * coarse for one, and where a trunk lies depends on the slope there.
 */
const ROOTS = { radius: 4, thickness: 2.2 } as const
/** On a slope such a wall sinks in until its lower side touches the ground, but by no more than this share of the trunk's radius: steeper places do not suit it. */
const SINKS = { most: 1.3, around: 12 } as const
const STUMP = { thick: [0.14, 0.42], high: [0.3, 0.7], snag: 0.3, broken: [2, 5.5] } as const
const SKINS: readonly (WoodSkin | undefined)[] = [undefined, undefined, 'flaked', 'smooth', 'bare', 'rotten']
/** Trees that fall on a slope end up lying across it, give or take this angle, radians. */
const ASTRAY = 0.7
const TRIES = 24

/** The direction across the slope, radians. */
const acrossSlope = (x: number, z: number): number =>
  Math.atan2(terrainHeight(x + 1, z) - terrainHeight(x - 1, z), terrainHeight(x, z - 1) - terrainHeight(x, z + 1))

/** How much lower than at a place the ground gets around it, metres. */
const fallAround = ([x, z]: Spot, radius: number): number =>
  terrainHeight(x, z) - Math.min(...Array.from({ length: SINKS.around }, (_, n) => (n / SINKS.around) * Math.PI * 2).map((angle) => terrainHeight(x + Math.cos(angle) * radius, z + Math.sin(angle) * radius)))

const trunkSomewhere = (begin: number, side: number, random: Random): TrunkSpec => {
  const x = begin + random() * STRETCH
  const z = side * between(random, ...walkedAt(x, side))
  const [turn, half] = [acrossSlope(x, z) + between(random, -ASTRAY, ASTRAY) + (random() < 0.5 ? Math.PI : 0), between(random, ...TRUNK.long) / 2]
  const [dx, dz, thick, skin] = [Math.cos(turn) * half, Math.sin(turn) * half, between(random, ...TRUNK.thick), pick(random, SKINS)]
  const isUprooted = random() < TRUNK.uprooted
  const [from, to]: readonly [Spot, Spot] = [[x - dx, z - dz], [x + dx, z + dz]]
  const sinks = isUprooted ? Math.max(0, fallAround(from, thick * ROOTS.radius)) : 0
  return {
    from, to, r: [thick, thick * between(random, ...TRUNK.taper)], moss: random(), bow: 0.03,
    lift: isUprooted ? [thick * 2 - sinks, thick * 0.4] : [0, random() * 0.12], ...(skin ? { skin } : {}),
    ...(isUprooted ? { bridge: true, uprooted: { foot: from, crown: to, radius: thick * ROOTS.radius, thickness: thick * ROOTS.thickness, deep: 0 } } : {}),
  }
}

/** Wood that lies on the land beside the valley, and what is left of the trees that stood there. */
export const layTimber = (trees: TreeIndex, isTaken: Occupies, seed: number): readonly FallenWood[] => {
  const isFree = (x: number, z: number, size: number): boolean => !isBlocked(x, z, size, isTaken) && trees.isFree(x, z, size + TRUNK.apart)
  const fits = (trunk: TrunkSpec): boolean => {
    const { from, to, r: [thick], uprooted } = trunk
    return (!uprooted || fallAround(from, uprooted.radius) < thick * SINKS.most) && [0, 0.2, 0.4, 0.6, 0.8, 1].every((t) => isFree(lerp(from[0], to[0], t), lerp(from[1], to[1], t), thick))
  }
  const wood: FallenWood[] = []
  for (let n = 0; WORLD.playMinX + (n + 1) * STRETCH < WORLD.playMaxX; n++) for (const side of [-1, 1]) {
    const [from, random] = [WORLD.playMinX + n * STRETCH, randomOf(seed, n, side)]
    if (random() < PER_STRETCH.trunks) {
      const trunk = Array.from({ length: TRIES }, () => trunkSomewhere(from, side, random)).find(fits)
      if (trunk) wood.push(...layTrunk(trunk, random))
    }
    if (random() < PER_STRETCH.stumps) {
      const x = from + random() * STRETCH
      const [z, thick, isSnag] = [side * between(random, ...walkedAt(x, side)), between(random, ...STUMP.thick), random() < STUMP.snag]
      if (isFree(x, z, thick * 1.5)) wood.push(stumpAt([x, z], isSnag ? thick * 0.6 : thick, between(random, ...(isSnag ? STUMP.broken : STUMP.high) as readonly [number, number]), random(), between(random, -0.05, 0.05)))
    }
  }
  return wood
}
