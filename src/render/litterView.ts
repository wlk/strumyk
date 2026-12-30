import * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'
import { clamp01 } from '../core/math'
import type { Simulation } from '../game/simulation'
import type { Sole } from '../player/soles'
import { LeafLitter, type LeafPlan } from '../sim/litter/leafLitter'
import { MOVED, TILE, type LeafTile } from '../sim/litter/leafTile'
import { OthersInLeaves, type Booted } from '../sim/litter/othersInLeaves'
import { ThingsInLeaves } from '../sim/litter/thingsInLeaves'
import { litterDepth } from '../world/litter'
import { float } from './glsl'
import { LitterMap } from './litterMap'
import { createLeafMaterial, leafGeometry, SNOWED_UNDER, type LeafPlacing } from './looseLeaves'
import { shared } from './shaderKit'

/**
 * Parts of the reach at which leaves are gone: the highest of a pile first, the lowest last, so that a deep pile gets lower
 * with the distance and ends as the picture on the ground. Each one shrinks over a part of the way before that. Leaves that
 * somebody moved go last, wherever they lay before: on phones a kick would throw them to where they vanish.
 */
const FADE = { highest: 0.6, lowest: 1, over: 0.32 } as const
/** As good as no reach at all, metres. */
const NOWHERE = 1e-3
/** Room above and around a tile for leaves that fly, metres. */
const AIR = 1

/** The buffers of the simulation as they are: place and light, turn, size, and how far up in its pile a leaf lay. */
const MOVABLE: LeafPlacing = {
  key: 'moved-leaf',
  vertexHead: /* glsl */ `
attribute vec4 aSpot, aTurn; attribute float aSize, aRank;`,
  place: 'aSpot.xz',
  vertexLocal: /* glsl */ `
      float away = distance(cameraPosition.xz, place) / uReach;
      bool moved = aSpot.w > ${float(MOVED)};
      float gone = mix(${float(FADE.lowest)}, ${float(FADE.highest)}, moved ? 0.0 : aRank);
      transformed = aSpot.xyz + turnedBy(aTurn, transformed * aSize * (1.0 - smoothstep(gone - ${float(FADE.over)}, gone, away)));
      transformedNormal = normalMatrix * turnedBy(aTurn, leafNormal(position.xz, curl, aLeaf.w));
      // Where the higher ones are missing, the lower ones are what one sees.
      light = mix(moved ? aSpot.w - ${float(MOVED)} : aSpot.w, 1.0, smoothstep(0.3, 0.8, away));`,
}

interface Drawn {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>
  /** What changes when leaves move, and what only changes when others take their place. */
  readonly moving: readonly THREE.InstancedBufferAttribute[]
  readonly fixed: readonly THREE.InstancedBufferAttribute[]
  moved: number
  filled: number
}

/** Send the numbers of the first `count` leaves to the graphics card. */
const upload = (attributes: readonly THREE.InstancedBufferAttribute[], count: number): void => {
  for (const attribute of attributes) {
    attribute.clearUpdateRanges()
    attribute.addUpdateRange(0, count * attribute.itemSize)
    attribute.needsUpdate = true
  }
}

/** The leaves around the player, which move when boots go through them. Reads the simulation, and never changes it. */
export class LitterView {
  readonly group = new THREE.Group()
  readonly litter: LeafLitter
  private readonly things: ThingsInLeaves
  private readonly others: OthersInLeaves
  /** Time of the simulation in the last picture, seconds. */
  private seen = 0
  /** From where the leaves were looked at last, and the share of them that snow does not hide. */
  private readonly eye = new THREE.Vector3()
  private bare = 1
  private readonly material: THREE.MeshStandardMaterial
  private readonly shape = leafGeometry(2, 2)
  private readonly drawn = new Map<LeafTile, Drawn>()
  private readonly map: LitterMap
  private mapped = 0
  /** How far the leaves reach, while a picture without them is drawn. */
  private reach = NOWHERE

  /** `isShaded`: see `LitterMap`. */
  constructor(texture: THREE.Texture, private readonly sim: Simulation, plan: LeafPlan, isShaded: boolean) {
    this.litter = new LeafLitter({ ground: sim.ground, water: sim.water.sim, depthAt: litterDepth }, plan)
    this.things = new ThingsInLeaves(this.litter)
    this.others = new OthersInLeaves(this.litter)
    this.map = new LitterMap(plan, isShaded)
    this.material = createLeafMaterial(texture, plan.reach, MOVABLE)
  }

  /** `soles` are the own boots, `walkers` the other players of the room. */
  update(dt: number, eye: THREE.Vector3, soles: readonly Sole[], walkers: ReadonlyMap<number, Booted>, env: EnvironmentState): void {
    this.group.visible = env.snowCover < SNOWED_UNDER
    this.eye.copy(eye)
    this.bare = clamp01(1 - env.snowCover / SNOWED_UNDER)
    if (!this.group.visible) return this.map.follow(eye.x, eye.z, 1, 0)
    const { litter, sim } = this
    litter.follow(eye.x, eye.z)
    this.things.update(sim.time - this.seen, sim.physics.nearby, eye, env)
    this.seen = sim.time
    this.others.update(dt, walkers, env)
    litter.update(dt, soles, env)
    this.map.follow(eye.x, eye.z, litter.plan.reach, litter.share)
    if (this.mapped !== litter.arrivals) this.map.draw(litter.tiles)
    this.mapped = litter.arrivals
    for (const [tile, { mesh }] of this.drawn) {
      mesh.visible = false
      // Tiles that somebody walked through may come back much later.
      if (tile.touched && !litter.holds(tile)) this.drop(tile, mesh)
    }
    for (const tile of litter.tiles) this.show(tile, eye)
  }

  /** How high the leaves at a place look, metres: piles are drawn lower with the distance, and in snow. */
  loftSeen(x: number, z: number): number {
    const loft = this.litter.loftAt(x, z)
    if (loft === 0) return 0
    const away = Math.hypot(x - this.eye.x, z - this.eye.z) / this.litter.plan.reach
    return loft * this.bare * clamp01((FADE.lowest - away) / (FADE.lowest - FADE.highest))
  }

  /** For pictures without these leaves, like the mirror image: there the picture on the ground stands for them everywhere. */
  leaveOut(is: boolean): void {
    const { value } = shared.uLitterAround
    if (is) this.reach = value.z
    value.z = is ? NOWHERE : this.reach
  }

  private show(tile: LeafTile, eye: THREE.Vector3): void {
    const { litter } = this
    const { reach } = litter.plan
    const away = Math.max(0, tile.outside(eye.x, eye.z) - tile.spread) / reach
    if (away > FADE.lowest) return
    // The shader finds those that were moved. In all other squares it need not see the leaves that are too far away.
    const rank = tile.touched ? 1 : (FADE.lowest - away) / (FADE.lowest - FADE.highest)
    const count = tile.present(Math.min(litter.share, rank))
    if (count === 0) return
    const drawn = this.drawn.get(tile) ?? this.create(tile)
    const { mesh, moving, fixed } = drawn
    if (drawn.filled !== tile.filled) upload(fixed, tile.count)
    if (drawn.moved !== tile.moved) {
      upload(moving, tile.count)
      const middle = (tile.low + tile.high) / 2
      const wide = TILE / 2 + tile.spread
      mesh.geometry.boundingSphere!.center.set((tile.i + 0.5) * TILE, middle, (tile.k + 0.5) * TILE)
      mesh.geometry.boundingSphere!.radius = Math.hypot(wide, wide, (tile.high - tile.low) / 2) + AIR
    }
    drawn.filled = tile.filled
    drawn.moved = tile.moved
    mesh.geometry.instanceCount = count
    mesh.visible = true
  }

  private create(tile: LeafTile): Drawn {
    const geometry = new THREE.InstancedBufferGeometry()
    // Copies: whoever disposes a geometry takes its buffers away from all others that share them.
    geometry.setIndex(this.shape.index!.clone())
    for (const name of ['position', 'normal', 'uv']) geometry.setAttribute(name, this.shape.getAttribute(name).clone())
    const buffer = (name: string, values: Float32Array, size: number, usage: THREE.Usage): THREE.InstancedBufferAttribute => {
      const attribute = new THREE.InstancedBufferAttribute(values, size).setUsage(usage)
      geometry.setAttribute(name, attribute)
      return attribute
    }
    const moving = [buffer('aSpot', tile.spots, 4, THREE.DynamicDrawUsage), buffer('aTurn', tile.turns, 4, THREE.DynamicDrawUsage)]
    const fixed = [buffer('aLeaf', tile.looks, 4, THREE.StaticDrawUsage), buffer('aSize', tile.sizes, 1, THREE.StaticDrawUsage), buffer('aRank', tile.ranks, 1, THREE.StaticDrawUsage)]
    geometry.boundingSphere = new THREE.Sphere()
    const mesh = new THREE.Mesh(geometry, this.material)
    mesh.matrixAutoUpdate = false
    mesh.receiveShadow = true
    this.group.add(mesh)
    const drawn = { mesh, moving, fixed, moved: -1, filled: -1 }
    this.drawn.set(tile, drawn)
    return drawn
  }

  private drop(tile: LeafTile, mesh: Drawn['mesh']): void {
    this.group.remove(mesh)
    mesh.geometry.dispose()
    this.drawn.delete(tile)
  }

  dispose(): void {
    this.litter.dispose()
    this.map.dispose()
    for (const [tile, { mesh }] of this.drawn) this.drop(tile, mesh)
    this.shape.dispose()
    this.material.dispose()
  }
}
