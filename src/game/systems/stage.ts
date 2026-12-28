import type { Settings } from '../../config/settings'
import { quatFromYaw, vec3 } from '../../core/math'
import { Parts, type PartType } from '../../core/parts'
import { Queue } from '../../core/queue'
import { PhysicsWorld } from '../../physics/physicsWorld'
import type { MoveIntent, Player } from '../../player/player'
import type { Solid } from '../../sim/rasterize'
import { StreamWater } from '../../sim/streamWater'
import { Ground } from '../../world/ground'
import { ITEM_SHAPES } from '../../world/itemShapes'
import type { BoulderPlacement, Layout } from '../../world/layout'
import { TreeIndex } from '../../world/woods'
import { Companions } from '../companions'
import { Happenings, type Deed } from '../events'
import type { SavedWalk } from '../savedWalk'
import { Walking } from './walking'

/** What the player wants in one step. */
export interface Moment {
  readonly intent: MoveIntent
  /** How far up the player looks, radians. */
  readonly pitch: number
}

/**
 * One part of the game in a file of its own. It keeps what only it knows and does its share of every step. `SYSTEMS` says in
 * which order. Others find it with `Stage.get`, and hear of it through `Stage.events`.
 */
export interface System {
  step?(moment: Moment): void
  /** The player chose something else in the settings, or the room did. */
  configure?(settings: Settings): void
}

export type SystemType<T extends object = object> = PartType<Stage, T>

const solidOfBoulder = ({ variant, x, y, z, yaw, scale }: BoulderPlacement): Solid => {
  const shape = ITEM_SHAPES.rock[variant]!
  if (shape.kind !== 'rock') throw new Error('Boulders use rock shapes')
  const { radii } = shape
  return { kind: 'ellipsoid', center: vec3(x, y, z), rotation: quatFromYaw(yaw), radii: vec3(radii.x * scale, radii.y * scale, radii.z * scale), solidity: 0.97 }
}

/** What all systems share: the forest, what happens in it, and the other systems. */
export class Stage {
  readonly physics = new PhysicsWorld()
  readonly ground = new Ground()
  readonly water: StreamWater
  readonly trees: TreeIndex
  /** The other players in the room. Nobody, while walking alone. */
  readonly companions = new Companions(this.physics)
  readonly events = new Happenings()
  readonly deeds = new Queue<Deed>()
  private readonly systems = new Parts<Stage>(this)

  /** `settings` are those that the walk begins with: later ones come through `System.configure`. `saved` is a walk that goes on. */
  constructor(readonly layout: Layout, readonly settings: Settings, readonly saved: SavedWalk | null) {
    // First of all: everything else is built on this ground.
    if (saved) this.ground.restore(saved.soil)
    this.water = new StreamWater(this.ground, layout.wood, layout.boulders.map(solidOfBoulder))
    if (saved) this.water.recall(saved.water, saved.things.filter(({ awake }) => !awake))
    this.trees = new TreeIndex(layout.trees)
  }

  get player(): Player { return this.get(Walking).player }

  /** The only system of its kind. */
  get<T extends object>(type: SystemType<T>): T { return this.systems.get(type) }
}
