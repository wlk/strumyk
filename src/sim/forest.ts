import type { TreePlacement } from '../world/layout'
import { SPECIES } from '../world/treeSkeleton'
import { DRY, shakeLoad, updateLoad, type LoadClimate, type TreeLoad } from './treeLoad'

export interface TreeMotion { readonly swayX: number; readonly swayZ: number; readonly jitter: number }
const STILL: TreeMotion = Object.freeze({ swayX: 0, swayZ: 0, jitter: 0 })

interface Swing { readonly x: number; readonly z: number; readonly age: number; readonly rate: number; readonly fade: number; readonly jitter: number }

const LOAD_SECONDS = 0.1
const FORGET = 0.0015
const ALIKE = 0.005

/** The changing state of every tree, keyed by tree id: what it carries and how it moves. */
export class Forest {
  /** What every tree carries that nobody has shaken lately, and the others. */
  private common = DRY
  private shaken: ReadonlyMap<number, TreeLoad> = new Map()
  private swings: ReadonlyMap<number, Swing> = new Map()
  private pending = 0

  constructor(private readonly trees: readonly TreePlacement[]) {}

  load(id: number): TreeLoad { return this.shaken.get(id) ?? this.common }
  /** What a tree carries that nobody has shaken lately. */
  get usual(): TreeLoad { return this.common }

  motion(id: number): TreeMotion {
    const s = this.swings.get(id)
    if (!s) return STILL
    const size = Math.exp(-s.age * s.fade)
    const wave = Math.sin(s.age * s.rate) * size
    return { swayX: s.x * wave, swayZ: s.z * wave, jitter: s.jitter * size }
  }

  /** Push a tree in the direction (x, z). Returns what falls off, each 0..1. */
  shake(id: number, strength: number, x: number, z: number): { readonly drops: number; readonly snow: number } {
    const tree = this.trees[id]
    if (!tree) return { drops: 0, snow: 0 }
    const species = SPECIES[tree.species]!
    // Thick trunks hardly bend; the twigs still tremble.
    const give = Math.min(0.55, 0.035 / (species.radius * tree.scale)) * strength
    const old = this.swings.get(id)
    const kept = old ? Math.exp(-old.age * old.fade) : 0
    this.swings = new Map(this.swings).set(id, {
      x: x * give + (old?.x ?? 0) * kept * 0.4, z: z * give + (old?.z ?? 0) * kept * 0.4, age: 0,
      rate: 6 + 18 / (2 + species.height * tree.scale), fade: 1.15, jitter: Math.min(1, strength + kept * 0.4),
    })
    const result = shakeLoad(this.load(id), strength)
    this.shaken = new Map(this.shaken).set(id, result.load)
    return { drops: result.drops, snow: result.snow }
  }

  update(dt: number, climate: LoadClimate): void {
    if (this.swings.size > 0) {
      this.swings = new Map([...this.swings]
        .map(([id, s]) => [id, { ...s, age: s.age + dt }] as const)
        .filter(([, s]) => Math.exp(-s.age * s.fade) > FORGET))
    }
    this.pending += dt
    if (this.pending < LOAD_SECONDS) return
    const next = updateLoad(this.common, climate, this.pending)
    this.common = next
    if (this.shaken.size > 0) {
      this.shaken = new Map([...this.shaken]
        .map(([id, load]) => [id, updateLoad(load, climate, this.pending)] as const)
        .filter(([, load]) => Math.abs(load.wet - next.wet) + Math.abs(load.snow - next.snow) > ALIKE))
    }
    this.pending = 0
  }
}
