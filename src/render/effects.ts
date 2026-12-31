import { between, createRandom } from '../core/random'
import { clamp, lerp, rotate, type Vec3 } from '../core/math'
import type { EnvironmentState } from '../config/environment'
import { handleWith, type EventOf, type GameEvent, type Handlers } from '../game/events'
import type { SoilAction } from '../game/gear'
import type { Pace } from '../player/player'
import { DROP } from '../sim/spatter'
import type { LeafFall } from '../sim/leafFall/leafFall'
import type { WaterSim } from '../sim/waterSim'
import type { Forest } from '../sim/forest'
import type { TreePlacement } from '../world/layout'
import type { TreeIndex } from '../world/woods'
import type { Ground } from '../world/ground'
import type { MudRoof } from '../world/mudRoof'
import { shelterHeight } from '../world/ruins'
import { SPECIES } from '../world/treeSkeleton'
import { TREE_SHAPES, treeRotation } from '../world/treeShapes'
import type { Particles, ParticleKind } from './particles'
import type { WaterSurface } from './waterSurface'

const NEAR = 14
/**
 * Crumbs of earth, how high they jump, m/s, and the largest of them, metres. They are flat pictures: where a shovel works, `clods/bladeSoil.ts`
 * draws all that is large enough to have a shape.
 */
const CLODS: Readonly<Record<SoilAction, readonly [count: number, throwUp: number, largest: number]>> = {
  dig: [16, 1.1, 0.007], heap: [22, 0.5, 0.007], daub: [18, 0.4, 0.02], scrape: [22, 0.5, 0.02], crumble: [40, 0.2, 0.02],
}
/** Crumbs of earth that anything else throws up are as large as this, metres. */
const CRUMB = { least: 0.003, largest: 0.02 } as const
const STEP_SPLASH: Readonly<Record<Pace, number>> = { quiet: 0.06, walk: 0.16, run: 0.4 }
type Splash = EventOf<'splash'>
/**
 * How the drops of a splash are drawn. One wider than `fattest` metres is a lump that breaks up: it is drawn that
 * wide, with `crumbs` smaller ones around it. Every drop takes `fine` droplets of spray along, which are too small
 * to wet anything; they have its speed, a little less or more.
 */
const SPRAY = { fattest: 0.01, crumbs: 3, fine: 5, radius: [0.0011, 0.0026], pace: [0.45, 1.1], astray: 0.3, wait: 0.05, life: 2 } as const
/** Seconds a drop may be late before it is given up. */
const LATE = 0.5
/**
 * Drops that somebody brushes off a twig: up to `around` metres beside its end, where its leaves are, within so many seconds.
 * They take a `share` of the speed of the walker along. They fall right in front of the eyes, so they are thinner than those
 * of a shaken tree, which look like seeds from there.
 */
const BRUSHED = { around: 0.16, within: 0.35, share: 0.22, astray: 0.35, radius: [0.0008, 0.0018], life: 5 } as const
/** The hollow closes: a second ring, weaker than the first. */
const JET_RING = { after: 0.1, strength: 0.55 } as const
/** Rings from drops that fall back into the water: the strength grows with the radius, and of the smallest and of snow only some are seen. */
const PLOP = { perMetre: 55, least: 0.1, most: 0.5, always: 0.004, seldom: 0.2, snow: 0.5 } as const

/** A rock that is pushed: crumbs at full strength, how high they jump, water that hides them, metres, its rings, and from which cover on it is snow. */
const SCRAPE = { crumbs: 14, throwUp: 0.55, wet: 0.03, ring: 0.35, snowy: 0.4 } as const

type Range = readonly [least: number, most: number]
/** What paws throw behind them and a snout pushes up: crumbs of a stroke at full strength, and how fast they fly back and up, m/s. */
const THROWN: Readonly<Record<'dig' | 'root', { readonly crumbs: number; readonly back: Range; readonly up: Range }>> = {
  dig: { crumbs: 9, back: [0.5, 1.7], up: [0.4, 1.3] }, root: { crumbs: 8, back: [-0.6, 0.3], up: [0.3, 0.9] },
}
/** How far those go astray, m/s, how far around the paws they begin, and the largest of them, metres, for the smallest and the heaviest animal. */
const CRUMBS = { astray: 0.3, around: 0.05, largest: [0.006, 0.02] } as const

/** Turns game events and weather into falling drops, snow and splashes, and shakes leaves off the trees. */
export class Effects {
  private readonly random = createRandom(99)
  private drip = 0

  constructor(
    private readonly trees: readonly TreePlacement[], private readonly particles: Particles, private readonly leafFall: LeafFall,
    private readonly sim: WaterSim, private readonly ground: Ground, private readonly surface: WaterSurface, private readonly amount: number,
    private readonly roof: Pick<MudRoof, 'heightAt'>,
  ) {}

  handle(event: GameEvent, env: EnvironmentState): void { handleWith(this.shown, event, env) }

  /** What can be seen of which event. One line each. */
  private readonly shown: Handlers<readonly [env: EnvironmentState]> = {
    brush: (event) => this.sprinkled(event),
    ice: ({ position, strength, opened }) => this.splinters(position, strength * (opened ? 1 : 0.5)),
    plop: (event) => this.burst(event),
    scrape: ({ position, strength }, env) => this.scrape(position, strength, env),
    shake: (event, env) => this.shake(event.treeId, event, env),
    soil: ({ position, action }) => this.clods(position, ...CLODS[action]),
    splash: (event) => this.burst(event),
    step: ({ surface, position: { x, z }, pace }) => {
      if (surface !== 'water') return
      this.surface.addRing(x, z, 0.5)
      this.sprinkle(x, z, STEP_SPLASH[pace], 0.05)
    },
    stir: (event, env) => this.stirred(event, env),
  }

  /** An animal digs or roots: soil flies, or the snow above it. In water there are only rings around its feet. */
  private stirred({ act, strength, isWet, forward, position: { x, y, z } }: EventOf<'stir'>, { snowCover }: EnvironmentState): void {
    if (isWet) this.surface.addRing(x, z, 0.25 + 0.3 * strength)
    if (isWet || act === 'step' || act === 'peck') return
    const { random } = this
    const { crumbs, back, up } = THROWN[act]
    const largest = lerp(...CRUMBS.largest, strength)
    const astray = (much: number): number => between(random, -much, much)
    for (let n = 0; n < crumbs * strength * this.amount + random(); n++) {
      const speed = between(random, ...back)
      this.particles.spawn({
        kind: snowCover > SCRAPE.snowy ? 'snow' : 'soil', x: x + astray(CRUMBS.around), y: y + 0.02, z: z + astray(CRUMBS.around),
        vx: astray(CRUMBS.astray) - forward.x * speed, vy: between(random, ...up), vz: astray(CRUMBS.astray) - forward.z * speed,
        size: between(random, CRUMB.least, largest), floor: y - 0.02, life: 2,
      })
    }
  }

  private shake(id: number, { drops, snow, strength }: { readonly drops: number; readonly snow: number; readonly strength: number }, env: EnvironmentState): void {
    const tree = this.trees[id]
    if (!tree) return
    const species = SPECIES[tree.species]!
    const size = Math.min(1.6, species.height * tree.scale / 9)
    this.fromTwigs(tree, 'drop', Math.floor(900 * drops * size * this.amount), 0.0028, 1.1)
    this.fromTwigs(tree, 'snow', Math.floor(520 * snow * size * this.amount), 0.022, 1.3)
    this.fromTwigs(tree, 'powder', Math.floor(150 * snow * size * this.amount), 0.2, 0.9)
    this.leafFall.shake(tree, strength, env)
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

  /** What comes from the trees also lands on what somebody built. */
  private catches(x: number, z: number): number { return Math.max(this.floor(x, z), this.roof.heightAt(x, z)) }

  private fromTwigs(tree: TreePlacement, kind: ParticleKind, count: number, size: number, spread: number): void {
    const { random } = this
    for (let i = 0; i < count; i++) {
      const p = this.twig(tree)
      const scale = between(random, 0.5, 1.5)
      this.particles.spawn({
        kind, ...p, size: size * scale, floor: this.catches(p.x, p.z), delay: random() ** 2 * 1.5, life: kind === 'powder' ? between(random, 1.5, 3.5) : 14,
        vx: between(random, -0.5, 0.5) * spread, vy: between(random, -0.6, 0.1), vz: between(random, -0.5, 0.5) * spread,
      })
    }
  }

  /** Somebody moves through wet twigs. */
  private sprinkled({ sprinkles, motion }: EventOf<'brush'>): void {
    const { random } = this
    const [aside, astray] = [(): number => between(random, -BRUSHED.around, BRUSHED.around), (): number => between(random, -BRUSHED.astray, BRUSHED.astray)]
    for (const { position, drops } of sprinkles) {
      const count = Math.floor(drops * this.amount + random())
      for (let n = 0; n < count; n++) {
        const [x, y, z] = [position.x + aside(), position.y + aside() * 0.5, position.z + aside()]
        this.particles.spawn({
          kind: 'drop', x, y, z, vx: motion.x * BRUSHED.share + astray(), vy: between(random, -0.4, 0.2), vz: motion.z * BRUSHED.share + astray(),
          size: between(random, ...BRUSHED.radius), floor: this.floor(x, z), delay: random() ** 2 * BRUSHED.within, life: BRUSHED.life,
        })
      }
    }
  }

  /** Crumbs of earth around the blade. */
  private clods({ x, y, z }: Vec3, count: number, throwUp: number, largest: number = CRUMB.largest, kind: ParticleKind = 'soil'): void {
    const { random } = this
    // From wood high above it they fall down to the ground.
    const floor = Math.min(y, this.floor(x, z)) - 0.03
    for (let i = 0; i < count * this.amount; i++) {
      const angle = random() * Math.PI * 2
      const out = between(random, 0.1, 0.8)
      this.particles.spawn({
        kind, x: x + Math.cos(angle) * 0.12, y: y + between(random, 0.05, 0.25), z: z + Math.sin(angle) * 0.12,
        vx: Math.cos(angle) * out, vy: between(random, 0.2, 1) * throwUp, vz: Math.sin(angle) * out, size: between(random, CRUMB.least, largest), floor, life: 2,
      })
    }
  }

  /** What a rock pushes up in front of it: crumbs of earth, or snow. Below water there are only rings. */
  private scrape(position: Vec3, strength: number, { snowCover }: EnvironmentState): void {
    const { x, z } = position
    const water = this.sim.surfaceAt(x, z)
    if (water !== null && water > position.y + SCRAPE.wet) this.surface.addRing(x, z, SCRAPE.ring)
    else this.clods(position, SCRAPE.crumbs * strength, SCRAPE.throwUp, CRUMB.largest, snowCover > SCRAPE.snowy ? 'snow' : 'soil')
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

  /**
   * Something went into the stream. The simulation says which drops fly where, and wets the ground where they land:
   * each of them is drawn, and comes down at the height that the simulation found there.
   */
  private burst({ position: { x, z }, strength, drops }: Pick<Splash, 'position' | 'strength' | 'drops'>): void {
    const { random, particles } = this
    this.surface.addRing(x, z, 0.4 + strength)
    if (drops.length === 0) return
    const surface = this.floor(x, z)
    const jet = Math.min(...drops.map(({ delay }) => (delay > JET_RING.after ? delay : Infinity)))
    if (Number.isFinite(jet)) this.surface.addRing(x, z, (0.4 + strength) * JET_RING.strength, jet)
    for (const { x: px, y, z: pz, vx, vy, vz, radius, delay, flight, landing } of drops) {
      // One that meets a bank on its way up has no floor to come down on: it ends when its flight does.
      const life = vy + DROP.gravity * flight > 0 ? flight : flight + LATE
      particles.spawn({ kind: 'spray', x: px, y, z: pz, vx, vy, vz, size: Math.min(radius, SPRAY.fattest), floor: landing.y, delay, life })
      for (let n = 0; radius > SPRAY.fattest && n < SPRAY.crumbs; n++) {
        const astray = (): number => 1 + between(random, -SPRAY.astray, SPRAY.astray)
        particles.spawn({ kind: 'spray', x: px, y, z: pz, vx: vx * astray(), vy: vy * astray(), vz: vz * astray(), size: radius * between(random, 0.3, 0.55), floor: landing.y, delay, life })
      }
    }
    for (let n = 0; n < drops.length * SPRAY.fine * this.amount; n++) {
      const { x: px, y, z: pz, vx, vy, vz, delay } = drops[Math.floor(random() * drops.length)]!
      const pace = between(random, ...SPRAY.pace)
      const astray = (): number => pace * (1 + between(random, -SPRAY.astray, SPRAY.astray))
      particles.spawn({
        kind: 'spray', x: px, y, z: pz, vx: vx * astray(), vy: vy * astray(), vz: vz * astray(),
        size: between(random, ...SPRAY.radius), floor: surface - 0.005, delay: delay + random() * SPRAY.wait, life: SPRAY.life,
      })
    }
  }

  /** A small splash without a thing in it: a foot in the water. */
  private sprinkle(x: number, z: number, strength: number, size: number): void {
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

  /** Slow dripping in wet woods, and what lands in the water. */
  update(dt: number, env: EnvironmentState, forest: Forest, near: readonly TreePlacement[]): void {
    const { random } = this
    if (near.length > 0) {
      this.drip += dt * (env.snowCover > 0.3 ? 2 : 24) * this.amount
      while (this.drip > 1) {
        this.drip--
        const tree = near[Math.floor(random() * near.length)]!
        if (random() < forest.load(tree.id).wet) this.fromTwigs(tree, 'drop', 1, 0.0032, 0)
      }
    }
    const gust = env.wind * (0.8 + 0.5 * Math.sin(performance.now() / 2300))
    for (const landing of this.particles.update(dt, gust * 1.4, gust * 0.7)) {
      if (landing.kind === 'powder' || landing.kind === 'soil' || landing.kind === 'ice') continue
      const snow = landing.kind === 'snow'
      if (this.sim.depthAt(landing.x, landing.z) <= 0.01 || random() > (snow ? PLOP.snow : Math.max(PLOP.seldom, landing.size / PLOP.always))) continue
      this.surface.addRing(landing.x, landing.z, snow ? 0.3 : clamp(landing.size * PLOP.perMetre, PLOP.least, PLOP.most))
    }
  }
}

export const treesNear = (trees: TreeIndex, x: number, z: number): readonly TreePlacement[] =>
  trees.between(x - NEAR, x + NEAR).filter((t) => Math.hypot(t.x - x, t.z - z) < NEAR)
