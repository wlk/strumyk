import { between, createRandom } from '../core/random'
import { rotate, type Vec3 } from '../core/math'
import type { EnvironmentState } from '../config/environment'
import type { GameEvent } from '../game/simulation'
import type { Pace } from '../player/player'
import type { WaterSim } from '../sim/waterSim'
import type { Forest } from '../sim/forest'
import type { TreePlacement } from '../world/layout'
import type { TreeIndex } from '../world/woods'
import type { Ground } from '../world/ground'
import { shelterHeight } from '../world/ruins'
import { SPECIES } from '../world/treeSkeleton'
import { TREE_SHAPES, treeRotation } from '../world/treeShapes'
import type { Particles, ParticleKind } from './particles'
import type { WaterSurface } from './waterSurface'

const NEAR = 14
const STEP_SPLASH: Readonly<Record<Pace, number>> = { quiet: 0.06, walk: 0.16, run: 0.4 }
const MAX_CHANCE = 0.5

/** Turns game events and weather into falling drops, snow, leaves and splashes. */
export class Effects {
  private readonly random = createRandom(99)
  private readonly drip = { water: 0, leaf: 0 }

  constructor(
    private readonly trees: readonly TreePlacement[], private readonly particles: Particles,
    private readonly sim: WaterSim, private readonly ground: Ground, private readonly surface: WaterSurface, private readonly amount: number,
  ) {}

  handle(event: GameEvent, env: EnvironmentState): void {
    if (event.type === 'shake') this.shake(event.treeId, event, env)
    else if (event.type === 'splash') this.splash(event.position.x, event.position.z, event.strength, event.size)
    else if (event.type === 'soil') this.clods(event.position, event.action === 'dig' ? 26 : 34, event.action === 'dig' ? 1.5 : 0.7)
    else if (event.type === 'ice') this.splinters(event.position, event.strength * (event.opened ? 1 : 0.5))
    else if (event.type === 'step' && event.surface === 'water') {
      this.surface.addRing(event.position.x, event.position.z, 0.5)
      this.splash(event.position.x, event.position.z, STEP_SPLASH[event.pace], 0.05)
    }
  }

  private shake(id: number, { drops, snow, strength }: { readonly drops: number; readonly snow: number; readonly strength: number }, env: EnvironmentState): void {
    const tree = this.trees[id]
    if (!tree) return
    const species = SPECIES[tree.species]!
    const size = Math.min(1.6, species.height * tree.scale / 9)
    const share = species.understorey ? env.understorey : env.foliage
    this.fromTwigs(tree, 'drop', Math.floor(900 * drops * size * this.amount), 0.0028, 1.1)
    this.fromTwigs(tree, 'snow', Math.floor(520 * snow * size * this.amount), 0.022, 1.3)
    this.fromTwigs(tree, 'powder', Math.floor(150 * snow * size * this.amount), 0.2, 0.9)
    this.fromTwigs(tree, 'leaf', Math.floor(70 * Math.min(1, share * 1.5) * strength * size * this.seasonal(env)), 0.085, 1.2)
  }

  /** Green leaves hold on; autumn leaves let go. */
  private seasonal(env: EnvironmentState): number {
    return env.foliageColorB[0] > env.foliageColorB[1] ? 1 : 0.06
  }

  private twig(tree: TreePlacement): { readonly x: number; readonly y: number; readonly z: number } {
    const skeleton = TREE_SHAPES[tree.species]![tree.shape]!
    const branches = skeleton.branches
    const branch = branches[Math.floor(this.random() * branches.length)]!
    const node = branch.nodes[Math.floor((0.4 + this.random() * 0.6) * (branch.nodes.length - 1))]!
    const p = rotate(treeRotation(tree), { x: node.x * tree.scale, y: node.y * tree.scale, z: node.z * tree.scale })
    return { x: tree.x + p.x, y: tree.y + p.y, z: tree.z + p.z }
  }

  private floor(x: number, z: number): number { return this.sim.surfaceAt(x, z) ?? Math.max(this.ground.heightAt(x, z), shelterHeight(x, z)) }

  private fromTwigs(tree: TreePlacement, kind: ParticleKind, count: number, size: number, spread: number): void {
    const { random } = this
    for (let i = 0; i < count; i++) {
      const p = this.twig(tree)
      const scale = between(random, 0.5, 1.5)
      this.particles.spawn({
        kind, ...p, size: size * scale, floor: this.floor(p.x, p.z), delay: random() ** 2 * 1.5, life: kind === 'powder' ? between(random, 1.5, 3.5) : 14,
        vx: between(random, -0.5, 0.5) * spread, vy: between(random, -0.6, 0.1), vz: between(random, -0.5, 0.5) * spread,
      })
    }
  }

  /** Crumbs of earth around the blade. */
  private clods({ x, y, z }: Vec3, count: number, throwUp: number): void {
    const { random } = this
    for (let i = 0; i < count * this.amount; i++) {
      const angle = random() * Math.PI * 2
      const out = between(random, 0.1, 0.8)
      this.particles.spawn({
        kind: 'soil', x: x + Math.cos(angle) * 0.12, y: y + between(random, 0.05, 0.25), z: z + Math.sin(angle) * 0.12,
        vx: Math.cos(angle) * out, vy: between(random, 0.2, 1) * throwUp, vz: Math.sin(angle) * out, size: between(random, 0.005, 0.02), floor: y - 0.03, life: 2,
      })
    }
  }

  /** Pieces of ice that jump off where something hits it. */
  private splinters({ x, y, z }: Vec3, strength: number): void {
    const { random } = this
    for (let i = 0; i < 46 * strength * this.amount; i++) {
      const angle = random() * Math.PI * 2
      const out = between(random, 0.2, 1.5) * (0.4 + strength)
      this.particles.spawn({
        kind: 'ice', x: x + Math.cos(angle) * 0.1, y: y + 0.015, z: z + Math.sin(angle) * 0.1, vx: Math.cos(angle) * out, vy: between(random, 0.5, 2.4) * (0.4 + strength),
        vz: Math.sin(angle) * out, size: 0.006 + 0.022 * random() ** 2, floor: y, life: 2,
      })
    }
  }

  private splash(x: number, z: number, strength: number, size: number): void {
    const { random } = this
    const y = this.floor(x, z)
    this.surface.addRing(x, z, 0.4 + strength)
    const count = Math.floor((8 + 70 * strength) * this.amount)
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2
      const out = between(random, 0.15, 0.9) * (0.4 + strength)
      this.particles.spawn({
        kind: 'drop', x: x + Math.cos(angle) * size * 0.8, y: y + 0.01, z: z + Math.sin(angle) * size * 0.8,
        vx: Math.cos(angle) * out, vy: between(random, 0.6, 2.7) * (0.4 + strength * 0.8), vz: Math.sin(angle) * out,
        size: between(random, 0.002, 0.0055), floor: y - 0.005, life: 3,
      })
    }
  }

  /** Slow dripping in wet woods, leaves that let go on their own, and what lands in the water. */
  update(dt: number, env: EnvironmentState, forest: Forest, near: readonly TreePlacement[]): void {
    const { random, drip } = this
    if (near.length > 0) {
      drip.water += dt * (env.snowCover > 0.3 ? 2 : 24) * this.amount
      while (drip.water > 1) {
        drip.water--
        const tree = near[Math.floor(random() * near.length)]!
        if (random() < forest.load(tree.id).wet) this.fromTwigs(tree, 'drop', 1, 0.0032, 0)
      }
      drip.leaf += dt * 7 * Math.min(1, env.foliage * 1.6 + 0.05) * this.seasonal(env) * (0.4 + env.wind * 2)
      while (drip.leaf > 1) {
        drip.leaf--
        this.fromTwigs(near[Math.floor(random() * near.length)]!, 'leaf', 1, 0.08, 0.6)
      }
    }
    const gust = env.wind * (0.8 + 0.5 * Math.sin(performance.now() / 2300))
    for (const landing of this.particles.update(dt, gust * 1.4, gust * 0.7)) {
      if (landing.kind === 'powder' || landing.kind === 'leaf' || landing.kind === 'soil' || landing.kind === 'ice') continue
      if (this.sim.depthAt(landing.x, landing.z) > 0.01 && random() < MAX_CHANCE) {
        this.surface.addRing(landing.x, landing.z, landing.kind === 'snow' ? 0.3 : 0.18)
      }
    }
  }
}

export const treesNear = (trees: TreeIndex, x: number, z: number): readonly TreePlacement[] =>
  trees.between(x - NEAR, x + NEAR).filter((t) => Math.hypot(t.x - x, t.z - z) < NEAR)
