import { frogsIn, type FrogLife } from '../../config/frogs'
import type { Settings } from '../../config/settings'
import { vec3, type Vec3 } from '../../core/math'
import { createRandom } from '../../core/random'
import { FILTER, STEP } from '../../physics/physicsWorld'
import { FrogChorus } from '../../sim/frogs/chorus'
import { Pondlife, type FrogNews } from '../../sim/frogs/pondlife'
import { Shore, type Land } from '../../sim/frogs/shore'
import { Spawn } from '../../sim/frogs/spawn'
import { fall, spatter, splashStrength, type Drop } from '../../sim/spatter'
import { every, NOTICE_SECONDS } from './clock'
import { Sitting } from './sitting'
import { Splashes } from './splashes'
import type { Moment, Stage, System } from './stage'
import { Watching, type Onlooker } from './watching'

/**
 * A frog leaps into the water. It is no `splash`: everybody has frogs of their own, so nobody else may see or hear it, and it
 * leaves nothing behind. `drops` is what it throws into the air.
 */
export interface PlopEvent { readonly type: 'plop'; readonly position: Vec3; readonly strength: number; readonly drops: readonly Drop[] }

/** Frogs have sequences of their own: the forest does not change with them. */
const SEEDS = { life: 8128, chorus: 6174, drops: 2520 } as const
/** About the radius of a frog that goes into the water head first, metres. */
const SLENDER = 0.024
/** How far a splash is noticed, metres: a small one, and so much further the strongest one. Voices fall silent further away. */
const NOTICED = { least: 1, more: 4 } as const
const SILENCED = { least: 5, more: 22 } as const
/** The same for a shovel in the ground. Whoever digs stands still, and could dig a frog away. */
const SPADE = { noticed: 2, silenced: 8 } as const
/** Seats are looked at from above for things that lie there: from this height, with so much of a difference to the ground, metres. */
const OVERHEAD = 1.2
const FLAT = 0.03
const DOWN = vec3(0, -1, 0)

/** Frogs at still water, those that are only heard, and their spawn. They only belong to this player. */
export class Frogs implements System {
  readonly life: Pondlife
  readonly chorus: FrogChorus
  readonly spawn: Spawn
  private season: FrogLife | null = null
  private readonly random = createRandom(SEEDS.drops)
  private readonly isDue = every(NOTICE_SECONDS, 0)
  /** Everybody who walks here. The same objects in every step. */
  private readonly walkers: { x: number; z: number; speed: number; isCrouching: boolean; stillness: number }[] = []

  constructor(private readonly stage: Stage) {
    const { sim } = stage.water
    this.life = new Pondlife(new Shore(sim, this.land), createRandom(SEEDS.life))
    this.chorus = new FrogChorus(createRandom(SEEDS.chorus))
    this.spawn = new Spawn(sim)
    this.configure(stage.settings)
    stage.events.on('splash', ({ position, strength }) => this.startle(position, NOTICED.least + strength * NOTICED.more, SILENCED.least + strength * SILENCED.more))
    stage.events.on('soil', ({ position }) => this.startle(position, SPADE.noticed, SPADE.silenced))
  }

  configure(settings: Settings): void {
    this.season = frogsIn(settings)
    this.life.configure(this.season)
    this.chorus.configure(this.season)
    this.spawn.configure(this.season)
  }

  step({ intent: { yaw } }: Moment): void {
    if (!this.season && this.life.frogs.length === 0) return
    const eyes = this.eyes(yaw)
    this.gather()
    for (const news of this.life.step(STEP, eyes, this.walkers)) this.tell(news)
    for (const { x, z } of this.chorus.step(STEP, eyes, this.walkers)) this.call(x, this.levelAt(x, z), z)
    if (this.isDue()) this.spawn.lookAround(eyes.x)
  }

  /** Where somebody looks at the forest. `ownYaw`: where the player looks. */
  private eyes(ownYaw: number): Onlooker {
    const { feet } = this.stage.player
    return this.stage.get(Watching).onlooker ?? { x: feet.x, z: feet.z, yaw: ownYaw }
  }

  private gather(): void {
    const { player, companions } = this.stage
    const { feet, speed, isCrouching } = player
    this.put(0, feet, speed, isCrouching, this.stage.get(Sitting).stillness)
    let n = 1
    // How long the others have been sitting nobody tells: frogs trust them as soon as they do.
    for (const { now: { feet: at, motion, body, seat } } of companions.all) this.put(n++, at, Math.hypot(motion.x, motion.z), body.crouch > 0.5, seat?.share ?? 0)
    this.walkers.length = n
  }

  private put(n: number, { x, z }: Vec3, speed: number, isCrouching: boolean, stillness: number): void {
    const walker = this.walkers[n] ??= { x, z, speed, isCrouching, stillness }
    walker.x = x
    walker.z = z
    walker.speed = speed
    walker.isCrouching = isCrouching
    walker.stillness = stillness
  }

  /** A noise there: up to where they notice it, and up to where they fall silent, metres. */
  private startle({ x, z }: Vec3, noticed: number, silenced: number): void {
    this.life.startle(x, z, noticed)
    this.chorus.startle(x, z, silenced)
  }

  private tell(news: FrogNews): void {
    if (news.type === 'call') return this.call(news.x, news.y, news.z)
    const { x, y, z, vx, vy, vz, depth } = news
    const [position, velocity] = [vec3(x, y, z), vec3(vx, vy, vz)]
    const { floorAt } = this.stage.get(Splashes)
    const drops = spatter({ position, velocity, size: SLENDER, depth }, this.random).map((launch) => fall(launch, floorAt))
    this.stage.events.add({ type: 'plop', position, strength: splashStrength(Math.hypot(vx, vy, vz), SLENDER), drops })
  }

  private call(x: number, y: number, z: number): void {
    if (this.season) this.stage.events.add({ type: 'call', voice: this.season.kind, position: vec3(x, y, z) })
  }

  private levelAt(x: number, z: number): number { return this.stage.water.sim.surfaceAt(x, z) ?? this.stage.ground.heightAt(x, z) }

  /** Whatever lies or stands on the ground stops a look from above. */
  private readonly land: Land = {
    heightAt: (x, z) => this.stage.ground.heightAt(x, z),
    isFree: (x, z, room) => [[0, 0], [room, 0], [-room, 0], [0, room], [0, -room]].every(([dx, dz]) => {
      const [px, pz] = [x + dx!, z + dz!]
      const height = this.stage.ground.heightAt(px, pz)
      const hit = this.stage.physics.castRay(vec3(px, height + OVERHEAD, pz), DOWN, OVERHEAD + FLAT, FILTER.world)
      return hit !== null && hit.owner.type === 'ground' && hit.distance > OVERHEAD - FLAT
    }),
  }
}
