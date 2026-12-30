import type { EnvironmentState } from '../config/environment'
import { clamp, dot, lerp, quatInverse, rotate, smoothstep, vec3, type Vec3 } from '../core/math'
import { createRandom } from '../core/random'
import { CROWN } from '../world/branches'
import type { TreePlacement } from '../world/layout'
import { leavesLeft } from '../world/leavesLeft'
import { SPECIES } from '../world/treeSkeleton'
import { TREE_SHAPES, treeRotation } from '../world/treeShapes'
import type { TreeIndex } from '../world/woods'
import { refillRate, type TreeLoad } from './treeLoad'

export type TwigWeather = Pick<EnvironmentState, 'rainRate' | 'foliage' | 'understorey'>
/** `eyes` is how high they are above the feet, metres. */
export interface Body { readonly feet: Vec3; readonly eyes: number }
/** Drops that let go of one twig in one step. */
export interface Sprinkle { readonly position: Vec3; readonly drops: number }
/** What a body goes through in one step, wet or dry. */
export interface Brushed {
  readonly sprinkles: readonly Sprinkle[]
  /** How far it moved along twigs with leaves and along bare ones, metres, all of them added up. */
  readonly leaves: number
  readonly twigs: number
  /** A twig that touches the face: how many of its leaves it has and how much snow lies on it, 0..1. */
  readonly face: { readonly position: Vec3; readonly leaves: number; readonly snow: number } | null
}
const NOTHING: Brushed = { sprinkles: [], leaves: 0, twigs: 0, face: null }

/** What a body touches: twigs this far from its middle, from the shins to a little above the eyes, metres. A spray of leaves is half as wide. */
const TOUCH = { around: 0.42, above: 0.25, overhead: 0.1 } as const
/** A twig that comes so close to the eyes brushes the face, metres. */
const FACE = 0.4
/**
 * A twig takes the others beside it along, up to this far from the body, metres, and less the further away they are. Without
 * them all drops would fall behind somebody who walks, where they never see them.
 */
const SHAKES = 1.15
/** Drops on a soaked twig full of leaves, and the share that hangs on a bare one. */
const HOLDS = { drops: 16, bare: 0.22 } as const
/** A twig loses most of its water while a body moves so far along it, metres. Whoever stands still shakes nothing off. */
const LETS_GO = 0.2
/** Less in one step is standing, metres: the body of somebody who stands still creeps by a hair, and would drip for ever. */
const STANDS = 0.002
/** Further in one step nobody goes: they were put somewhere else, metres. */
const JUMP = 1
/** The twigs around a walker are looked for again after this way, and up to this far beyond it, metres. */
const LOOK = { again: 1, beyond: 0.2 } as const
/** Twigs so high above the feet are out of reach until the next look, also from a trunk or in a jump, metres. */
const HIGHEST = 4
/** A twig that misses less of its water than this is as wet as its tree. */
const FULL = 0.02
/** No tree has more twigs than this: one number for tree and twig. */
const PER_TREE = 4096
const SEED = 6151

interface Twig { readonly key: number; readonly tree: TreePlacement; readonly position: Vec3 }
/** Share of the water that somebody took off a twig, and how much had come down on all twigs by then. */
interface Emptied { readonly missing: number; readonly at: number }
/** Where somebody was in the last step, and the twigs around the place where they were looked for. */
interface Walker { readonly feet: Vec3; readonly lookedAt: Vec3; readonly twigs: readonly Twig[] }

const wayBetween = (a: Vec3, b: Vec3): number => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)

/**
 * The water on the twigs that a body can touch. What a whole tree carries is known to the forest; here is which of its
 * twigs somebody has emptied. Rain and mist fill them again as they fill a shaken tree.
 */
export class WetTwigs {
  private readonly random = createRandom(SEED)
  /** Updated in place: a walk through a thicket empties dozens of twigs in a second. */
  private readonly emptied = new Map<number, Emptied>()
  private readonly walkers = new Map<number, Walker>()
  /** What has come down since the start. A twig is filled by the difference, so nobody has to go through all of them. */
  private fallen = 0

  constructor(private readonly trees: TreeIndex, private readonly loadOf: (treeId: number) => TreeLoad) {}

  step(dt: number, weather: TwigWeather): void { this.fallen += refillRate(weather) * dt }

  /** Which twigs a walker has moved through since the last call, and what falls from them. */
  brushedBy(walker: number, { feet, eyes }: Body, weather: TwigWeather): Brushed {
    const known = this.walkers.get(walker)
    const way = known ? wayBetween(known.feet, feet) : Infinity
    const isNear = known !== undefined && wayBetween(known.lookedAt, feet) < LOOK.again
    const { lookedAt, twigs } = isNear ? known : { lookedAt: feet, twigs: this.twigsAround(feet) }
    this.walkers.set(walker, { feet, lookedAt, twigs })
    if (way < STANDS || way > JUMP) return NOTHING
    const distanceTo = ({ position: { x, y, z } }: Twig): number =>
      Math.hypot(x - feet.x, y - clamp(y, feet.y + TOUCH.above, feet.y + eyes + TOUCH.overhead), z - feet.z)
    const touched = twigs.filter((twig) => distanceTo(twig) < TOUCH.around)
    if (touched.length === 0) return NOTHING
    const trees = new Set(touched.map(({ tree }) => tree.id))
    const leaves = touched.reduce((sum, { tree }) => sum + leavesLeft(SPECIES[tree.species]!, weather), 0)
    const atFace = touched.find(({ position: { x, y, z } }) => Math.hypot(x - feet.x, y - feet.y - eyes, z - feet.z) < FACE)
    return {
      leaves: way * leaves, twigs: way * (touched.length - leaves),
      face: atFace ? { position: atFace.position, leaves: leavesLeft(SPECIES[atFace.tree.species]!, weather), snow: this.loadOf(atFace.tree.id).snow } : null,
      sprinkles: twigs.flatMap((twig) => {
        const strength = trees.has(twig.tree.id) ? 1 - smoothstep(TOUCH.around, SHAKES, distanceTo(twig)) : 0
        if (strength === 0) return []
        const drops = this.take(twig, 1 - Math.exp((-way * strength) / LETS_GO), weather)
        return drops > 0 ? [{ position: twig.position, drops }] : []
      }),
    }
  }

  /** Whole drops: what is left over decides how likely one more is. */
  private take({ key, tree }: Twig, share: number, weather: TwigWeather): number {
    const { wet, snow } = this.loadOf(tree.id)
    // Under snow there are no drops to be seen either.
    const water = wet * (1 - snow)
    if (water <= 0) return 0
    const left = 1 - this.missingFrom(key)
    this.emptied.set(key, { missing: 1 - left * (1 - share), at: this.fallen })
    const leaves = Math.sqrt(leavesLeft(SPECIES[tree.species]!, weather))
    return Math.floor(HOLDS.drops * lerp(HOLDS.bare, 1, leaves) * water * left * share + this.random())
  }

  private missingFrom(key: number): number {
    const emptied = this.emptied.get(key)
    return emptied ? emptied.missing * Math.exp(emptied.at - this.fallen) : 0
  }

  private twigsAround(feet: Vec3): readonly Twig[] {
    for (const key of this.emptied.keys()) if (this.missingFrom(key) < FULL) this.emptied.delete(key)
    const reach = SHAKES + LOOK.again + LOOK.beyond
    return this.trees.between(feet.x - CROWN, feet.x + CROWN).flatMap((tree) => {
      if (Math.abs(tree.x - feet.x) > CROWN || Math.abs(tree.z - feet.z) > CROWN) return []
      const turn = treeRotation(tree)
      const up = rotate(quatInverse(turn), vec3(0, tree.scale, 0))
      return TREE_SHAPES[tree.species]![tree.shape]!.tips.flatMap(({ position: tip }, n): readonly Twig[] => {
        // Most twigs are far above: only the others are worth turning. Trees lean, so the height along the trunk is not enough.
        if (tree.y + dot(tip, up) > feet.y + HIGHEST) return []
        const at = rotate(turn, { x: tip.x * tree.scale, y: tip.y * tree.scale, z: tip.z * tree.scale })
        const position = { x: tree.x + at.x, y: tree.y + at.y, z: tree.z + at.z }
        return Math.hypot(position.x - feet.x, position.z - feet.z) < reach ? [{ key: tree.id * PER_TREE + n, tree, position }] : []
      })
    })
  }
}
