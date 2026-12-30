import type { EnvironmentState } from '../config/environment'
import type { InsectKind } from '../config/fauna'
import type { Season, Settings } from '../config/settings'
import { add, type Vec3 } from '../core/math'
import type { PhysicsWorld } from '../physics/physicsWorld'
import type { Hands } from '../player/hands'
import type { MoveIntent, Player } from '../player/player'
import type { Stride, Sway } from '../player/sway'
import type { BootMarks } from '../sim/bootMarks'
import type { Wildlife } from '../sim/fauna/wildlife'
import type { Forest } from '../sim/forest'
import type { IceSheet } from '../sim/iceSheet'
import type { Silt } from '../sim/silt'
import type { SnowCaps } from '../sim/snowCaps'
import type { StreamWater } from '../sim/streamWater'
import type { WetMarks } from '../sim/wetMarks'
import type { Ground } from '../world/ground'
import type { Landmark } from '../world/landmarks'
import type { Layout } from '../world/layout'
import { START } from '../world/places'
import type { TreeIndex } from '../world/woods'
import type { Companions } from './companions'
import type { Deed, GameEvent, Told } from './events'
import type { Footwork } from './footwork'
import type { Gear } from './gear'
import type { LyingThing, SavedWalk } from './savedWalk'
import { Animals } from './systems/animals'
import { Approach, type WarmUp } from './systems/approach'
import { Clock } from './systems/clock'
import { Discoveries } from './systems/discoveries'
import { Environment } from './systems/environment'
import { Flock } from './systems/flock'
import { Footsteps } from './systems/footsteps'
import { Handiwork } from './systems/handiwork'
import { Hearsay } from './systems/hearsay'
import { Memory } from './systems/memory'
import { Puddles } from './systems/puddles'
import { ShovelPlace } from './systems/shovelPlace'
import { SnowOnThings } from './systems/snowOnThings'
import { Stage, type System, type SystemType } from './systems/stage'
import { Stream } from './systems/stream'
import { SYSTEMS } from './systems/systems'
import { Treading } from './systems/treading'
import { Woods } from './systems/woods'

export type { Deed, GameEvent, Telling, Told } from './events'
export type { WarmUp } from './systems/approach'
export type { Surface } from './systems/collisions'
export type { StepSurface } from './systems/footsteps'
export { viewDirection } from './systems/gaze'

const WARM_UP: WarmUp = { settleSeconds: 2.5, waterSeconds: 9 }

/**
 * The whole game without pictures or sound: fixed steps in, events out. What happens in a step is told by `SYSTEMS`, one file
 * for each part. New parts need nothing here: whoever wants something of them asks with `get`.
 */
export class Simulation {
  /** Things that an earlier walk left where they lie now. Whoever comes into this forest later has to be told about them. */
  readonly movedBefore: readonly number[]
  private readonly stage: Stage
  private readonly systems: readonly System[]

  /** `shovelSpot` picks the hiding place of the shovel. A saved walk goes on where it stopped, also with the shovel. */
  constructor(readonly layout: Layout, settings: Settings, warmUp: WarmUp = WARM_UP, shovelSpot = 0, walk: SavedWalk | null = null) {
    this.movedBefore = walk?.things.map(({ id }) => id) ?? []
    this.stage = new Stage(layout, settings, walk)
    // The forest has to lie still before anybody walks in it.
    const [approach, shovel] = [this.get(Approach), this.get(ShovelPlace)]
    approach.arrive(walk?.player.x ?? START.x, warmUp, walk !== null)
    shovel.begin(shovelSpot)
    this.systems = SYSTEMS.map((type) => this.get(type))
    if (walk) this.get(Memory).resume(walk)
  }

  /** Free what the browser does not free by itself. The simulation is of no use afterwards. */
  dispose(): void { this.physics.dispose() }

  step(intent: MoveIntent, pitch: number): void {
    const moment = { intent, pitch }
    for (const system of this.systems) system.step?.(moment)
  }

  configure(settings: Settings): void { for (const system of this.systems) system.configure?.(settings) }

  /** A part of the game, by its class. */
  get<T extends object>(type: SystemType<T>): T { return this.stage.get(type) }

  takeEvents(): readonly GameEvent[] { return this.stage.events.take() }
  /** What this player did since the last call, for the others in the room. */
  takeDeeds(): readonly Deed[] { return this.stage.deeds.take() }

  /** Something happened where another player is. See `Hearsay`. */
  hear(event: Told, spray = true): GameEvent { return this.get(Hearsay).hear(event, spray) }
  /** Do what another player did where they are. */
  repeat(deed: Deed): void { this.get(Hearsay).repeat(deed) }

  /** All that the player changed, to go on later. See `Memory`. */
  remember(view: { readonly yaw: number; readonly pitch: number }, far: readonly LyingThing[] = []): SavedWalk { return this.get(Memory).remember(view, far) }
  /** For a player who comes back into a room: the forest is told by the others then. Only before the first step. */
  recall(walk: Pick<SavedWalk, 'places' | 'sights' | 'seconds' | 'logged'>): void { this.get(Memory).recall(walk) }

  /** Jump to another place, for tests and pictures. */
  teleport(x: number, z: number): void {
    this.get(Approach).arrive(x)
    this.player.teleport(x, z)
  }

  /** Jump straight to the target weather, used when a session starts. */
  settleEnvironment(): void { this.get(Environment).settle() }
  /** Somebody is there already when the walk begins. Only before the first picture. */
  welcome(season: Season, yaw: number): void { this.get(Animals).welcome(season, yaw) }
  shakeTree(id: number, strength: number, x: number, z: number): void { this.get(Woods).shakeTree(id, strength, x, z) }
  birdsWereUp(seconds: number | null): void { this.get(Flock).wereUp(seconds) }

  // Short ways to what picture, sound, rooms and tests ask for all the time.
  get companions(): Companions { return this.stage.companions }
  get ground(): Ground { return this.stage.ground }
  get physics(): PhysicsWorld { return this.stage.physics }
  get player(): Player { return this.stage.player }
  get trees(): TreeIndex { return this.stage.trees }
  get water(): StreamWater { return this.stage.water }

  get birdsUp(): number | null { return this.get(Flock).up }
  get discovered(): readonly Landmark[] { return this.get(Discoveries).discovered }
  get environment(): EnvironmentState { return this.get(Environment).now }
  get footwork(): Footwork { return this.get(Treading).footwork }
  get forest(): Forest { return this.get(Woods).forest }
  get gear(): Gear { return this.get(Handiwork).gear }
  get hands(): Hands { return this.gear.hands }
  get ice(): IceSheet { return this.get(Treading).ice }
  get insects(): Readonly<Record<InsectKind, number>> { return this.get(Animals).insects }
  get marks(): BootMarks { return this.get(Treading).marks }
  get shovelId(): number { return this.get(ShovelPlace).id }
  get silt(): Silt { return this.get(Stream).silt }
  get snow(): SnowCaps { return this.get(SnowOnThings).caps }
  get targetEnvironment(): EnvironmentState { return this.get(Environment).target }
  get time(): number { return this.get(Clock).time }
  get waiting(): readonly LyingThing[] { return this.get(Approach).waiting }
  get wetMarks(): WetMarks { return this.get(Puddles).marks }
  get wildlife(): Wildlife { return this.get(Animals).wildlife }

  /** The step that the player is making. A foot comes down exactly when it is heard. */
  get stride(): Stride { return this.get(Footsteps).steps.stride }
  /** The same between the last two movements: pictures come more often than those. */
  strideAt(alpha: number): Stride { return this.get(Footsteps).steps.strideAt(alpha) }
  /** What the steps do to the head, between the last two movements. */
  swayAt(alpha: number): Sway { return this.get(Footsteps).steps.swayAt(alpha) }
  /** Eyes of the player between the last two movements, with the head held level: they follow the body when it bends down or kicks. */
  eyeAt(alpha: number): Vec3 { return add(this.player.eye(alpha), add(this.hands.bendAt(alpha), this.footwork.leanAt(alpha))) }
}
