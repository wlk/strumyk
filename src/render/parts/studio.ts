import type * as THREE from 'three'
import type { EnvironmentState } from '../../config/environment'
import type { Vec3 } from '../../core/math'
import { Parts, type PartType } from '../../core/parts'
import type { AnyRow } from '../../core/rolling'
import type { GameEvent } from '../../game/events'
import type { Gaze } from '../../game/ownPosture'
import type { Simulation } from '../../game/simulation'
import type { Layout } from '../../world/layout'
import type { QualityPreset } from '../quality'
import type { Sight } from '../sight'
import type { GameTextures } from '../textures'

/** What moves by itself takes no longer steps than this after a hiccup, seconds. */
export const SMOOTHEST = 0.05

export interface Pose {
  readonly eye: THREE.Vector3
  /** The eyes while the head is held level: the body hangs below them. */
  readonly level: Vec3
  readonly yaw: number
  readonly pitch: number
  readonly roll: number
  /** The camera flies by itself over the forest, far away from the player. The body, which has no head, is not drawn then. */
  readonly apart?: boolean
  /** The camera hangs over the player, or is on its way there. */
  readonly above?: Above
}
export interface Above {
  /** Where the player looks meanwhile. */
  readonly gaze: Gaze
  /** The camera has left their head: they are seen from outside, and have one. */
  readonly outside: boolean
  /** 0..1: how much of the way up it is. */
  readonly share: number
  /** What it looks at from up there, and how far the picture reaches around that, metres. */
  readonly middle: Vec3
  readonly reach: number
}

/** One picture, as all parts of it have to know it. */
export interface Frame {
  readonly pose: Pose
  /** The same on the map. */
  readonly sight: Sight
  /** Share of the time between the last two steps of the simulation. */
  readonly alpha: number
  /** Seconds since the last picture. */
  readonly dt: number
  /** Season and weather, with the mist as thick as it is from where the eyes are. */
  readonly env: EnvironmentState
  /** The sun is strong enough for shadows. */
  readonly sunny: boolean
  /** The loading screen is in front of it: nobody sees how long it takes. */
  readonly unseen: boolean
}

/**
 * One part of the picture, in a file of its own. `PARTS` says which there are. It reads the simulation and never changes it.
 * Whatever it keeps on the graphics card and not in the scene it has to free in `dispose`.
 */
export interface ViewPart {
  /** What is in the scene. */
  readonly objects?: readonly THREE.Object3D[]
  /** What the stream does not mirror: it is too small, or below the water. */
  readonly hiddenInMirror?: readonly THREE.Object3D[]
  /** What only a true mirror image shows. In the cube of pictures around somebody who walks it would be in the wrong place. */
  readonly hiddenInCube?: readonly THREE.Object3D[]
  /** What lies on the lens and not in the forest: it is drawn over the finished picture. */
  readonly onLens?: readonly THREE.Object3D[]
  /** Pieces of the surroundings that are made while the player walks. */
  readonly rows?: readonly AnyRow[]
  /** False while it still makes what it is about to need: that may stop the picture for a moment. The loading screen waits for it. */
  readonly isReady?: boolean
  /** Comes before every step of the simulation. */
  beforeStep?(): void
  handle?(event: GameEvent): void
  update?(frame: Frame): void
  dispose?(): void
}

export type ViewPartType<T extends ViewPart = ViewPart> = PartType<Studio, T>

/** What all parts of the picture share. */
export class Studio {
  private readonly parts = new Parts<Studio>(this)

  constructor(
    readonly sim: Simulation, readonly layout: Layout, readonly preset: QualityPreset, readonly textures: GameTextures,
    readonly camera: THREE.PerspectiveCamera,
    /** Has the shaders of something built while pictures go on. Done when they are ready to draw with. */
    readonly compile: (group: THREE.Object3D) => Promise<unknown>,
    /** For parts that make pictures of their own. */
    readonly renderer: THREE.WebGLRenderer,
  ) {}

  /** The only part of its kind. */
  get<T extends ViewPart>(type: ViewPartType<T>): T { return this.parts.get(type) }
}
