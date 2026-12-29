import * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'
import { clamp01, countBelow } from '../core/math'
import type { TreeMotion } from '../sim/forest'
import type { TreeLoad } from '../sim/treeLoad'
import type { TreePlacement } from '../world/layout'
import { leavesLeft } from '../world/leavesLeft'
import { SPECIES } from '../world/treeSkeleton'
import { TREE_SHAPES, treeRotation } from '../world/treeShapes'
import type { TreeIndex } from '../world/woods'
import { barkOf } from './barks'
import { SHADOW_STEP } from './sunShadow'
import { createNursery, resize, sizeOf, type Archetype, type Crowd } from './treeCrowds'

const BARK_MOSS = { furrowed: 0.3, mossy: 0.55, smooth: 0.22 }
/** With more than this share of the leaves on the trees, nobody sees fine twigs further away. */
const LEAFY = 0.6
/** Behind this distance only trunks and big limbs are drawn, and beyond the last nothing. */
const SKETCH_DISTANCE = 46
const LAST_DISTANCE = 125
/** Low bushes are lost among the trunks sooner: metres, and as many more for every metre of their height. On the last few they shrink, so that none springs up. */
const LOW = { least: 27, perMetre: 22, shrink: 9 } as const
/** The lists are rebuilt after the player moved or turned this far. */
const REASSIGN_DISTANCE = 1.2
const REASSIGN_ANGLE = 0.14
/** Trees out of view are skipped, except close ones, which the water still mirrors, and those whose shadow lies in view. */
const ALWAYS_DISTANCE = 26
const VIEW_COS = Math.cos(THREE.MathUtils.degToRad(66))
const DROPLET_RANGE = 15
/** No twig shows a drop when the wettest tree holds less than this share of what it can hold: see the material of the droplets. */
const DRY = 0.045

/** A tree that moves or gets wetter by less than this, metres and shares, looks the same: its numbers are not sent again. Sending every crowd in every frame made about 35 transfers in the meadow, where nearly all trees rest. */
const NOTICED = 0.002

/** Send only the part of a buffer that is in use. */
const uploadFirst = (attribute: THREE.BufferAttribute, count: number): void => {
  if (count === 0) return
  attribute.clearUpdateRanges()
  attribute.addUpdateRange(0, count * attribute.itemSize)
  attribute.needsUpdate = true
}

/** The largest number of these trees that can be within reach at the same time. */
const mostAtOnce = (trees: readonly TreePlacement[]): number => {
  const places = trees.map(({ x }) => x).toSorted((a, b) => a - b)
  return Math.max(0, ...places.map((x, n) => countBelow(places, x + LAST_DISTANCE * 2 + 1) - n))
}

interface Spot { readonly x: number; readonly z: number }
/** Metres from the eye to the nearest place on the ground between the foot of a tree and the end of its shadow. */
const toShadow = (eye: Spot, foot: Spot, length: number): number => {
  const [dx, dz, x, z] = [SHADOW_STEP.x * length, SHADOW_STEP.z * length, eye.x - foot.x, eye.z - foot.z]
  const share = length === 0 ? 0 : clamp01((x * dx + z * dz) / (dx * dx + dz * dz))
  return Math.hypot(x - dx * share, z - dz * share)
}

interface Place { readonly crowd: Crowd; readonly slot: number }
interface Shown { readonly id: number; readonly wood: readonly Place[]; readonly drops: Place | null }

/** Draws the forest: full trees close by, simple ones in the distance. */
export class TreeRenderer {
  readonly group = new THREE.Group()
  /** What the water does not show: it has simple trees of its own. */
  readonly unmirrored = new THREE.Group()
  private readonly droplets = new THREE.Group()
  private readonly archetypes = new Map<string, Archetype>()
  private readonly crowds: readonly Crowd[]
  private readonly matrices: readonly THREE.Matrix4[]
  /** The trees that are drawn at the moment. */
  private shown: readonly Shown[] = []
  /** Those whose numbers the graphics card does not have yet. */
  private readonly changed = new Set<Crowd>()
  private readonly lastCenter = new THREE.Vector3(Infinity, 0, 0)
  private lastYaw = Infinity
  private wasSunny = false

  constructor(trees: readonly TreePlacement[], private readonly index: TreeIndex, sprays: THREE.Texture, private readonly nearDistance: number) {
    this.matrices = trees.map((tree) => {
      const q = treeRotation(tree)
      return new THREE.Matrix4().compose(
        new THREE.Vector3(tree.x, tree.y, tree.z), new THREE.Quaternion(q.x, q.y, q.z, q.w), new THREE.Vector3().setScalar(tree.scale),
      )
    })
    const nursery = createNursery(sprays)
    SPECIES.forEach((species, s) => TREE_SHAPES[s]!.forEach((skeleton, n) => {
      const capacity = mostAtOnce(trees.filter((t) => t.species === s && t.shape === n))
      if (capacity > 0) this.archetypes.set(`${s}:${n}`, nursery.grow(species, skeleton, capacity))
    }))
    this.unmirrored.add(this.droplets)
    this.group.add(this.unmirrored)
    for (const { near, far, sketch, mirrored, droplets } of this.archetypes.values()) {
      this.group.add(...mirrored.meshes)
      this.unmirrored.add(...[near, far, sketch].flatMap(({ meshes }) => meshes))
      this.droplets.add(...droplets.meshes)
    }
    this.crowds = [...this.archetypes.values()].flatMap(({ near, far, sketch, mirrored, droplets }) => [near, far, sketch, mirrored, droplets])
  }

  /** Choose detailed or simple versions around the player. When the sun shines, a tree is as near as the nearest part of its shadow. */
  assign(center: THREE.Vector3, yaw: number, sunny: boolean): void {
    if (center.distanceTo(this.lastCenter) < REASSIGN_DISTANCE && Math.abs(yaw - this.lastYaw) < REASSIGN_ANGLE && sunny === this.wasSunny) return
    this.lastCenter.copy(center)
    this.lastYaw = yaw
    this.wasSunny = sunny
    const [lookX, lookZ] = [-Math.sin(yaw), -Math.cos(yaw)]
    for (const crowd of this.crowds) resize(crowd, 0)
    this.shown = this.index.between(center.x - LAST_DISTANCE, center.x + LAST_DISTANCE).flatMap((tree) => {
      const { id } = tree
      const species = SPECIES[tree.species]!
      const height = species.height * tree.scale
      const distance = Math.hypot(tree.x - center.x, tree.z - center.z)
      const last = LOW.least + LOW.perMetre * height
      if (distance > Math.min(LAST_DISTANCE, last)) return []
      const shadow = sunny ? height : 0
      const nearest = toShadow(center, tree, shadow)
      /** Whether this part of the shadow can be in the picture; 0 is the foot of the tree. */
      const isInView = (part: number): boolean => {
        const [x, z] = [tree.x + SHADOW_STEP.x * shadow * part - center.x, tree.z + SHADOW_STEP.z * shadow * part - center.z]
        return x * lookX + z * lookZ > Math.hypot(x, z) * VIEW_COS
      }
      if (nearest > ALWAYS_DISTANCE && !isInView(0) && !(sunny && (isInView(0.5) || isInView(1)))) return []
      const size = Math.min(1, (last - distance) / LOW.shrink)
      const { near, far, sketch, mirrored, isMirroredAfar, droplets } = this.archetypes.get(`${tree.species}:${tree.shape}`)!
      const isNear = distance < this.nearDistance
      const moss = BARK_MOSS[species.bark] + ((id * 0.37) % 0.3)
      const place = (into: Crowd): Place => {
        const at = sizeOf(into)
        this.matrices[id]!.toArray(into.matrix.array, at * 16)
        if (size < 1) for (let n = 0; n < 12; n++) into.matrix.array[at * 16 + n]! *= size
        into.look.setXYZW(at, barkOf(species, id), 0, height, species.understorey ? 2 + ((id * 0.61) % 1) : moss)
        resize(into, at + 1)
        return { crowd: into, slot: at }
      }
      const wood = [isNear ? near : nearest < SKETCH_DISTANCE ? far : sketch, ...(isNear || isMirroredAfar ? [mirrored] : [])]
      return [{ id, wood: wood.map(place), drops: distance < DROPLET_RANGE ? place(droplets) : null }]
    })
    for (const crowd of this.crowds) {
      uploadFirst(crowd.matrix, sizeOf(crowd))
      uploadFirst(crowd.look, sizeOf(crowd))
      this.changed.add(crowd)
    }
  }

  private move({ crowd, slot }: Place, x: number, z: number, jitter: number, load: number): void {
    const { array } = crowd.shake
    const at = slot * 4
    if (Math.abs(array[at]! - x) + Math.abs(array[at + 1]! - z) + Math.abs(array[at + 2]! - jitter) + Math.abs(array[at + 3]! - load) < NOTICED) return
    crowd.shake.setXYZW(slot, x, z, jitter, load)
    this.changed.add(crowd)
  }

  /** Push the current shake, snow and wetness of every tree to the GPU, and give them the leaves of the season. */
  update(motionOf: (id: number) => TreeMotion, loadOf: (id: number) => TreeLoad, env: EnvironmentState): void {
    let wettest = 0
    for (const { id, wood, drops } of this.shown) {
      const [{ swayX, swayZ, jitter }, { snow, wet }] = [motionOf(id), loadOf(id)]
      for (const place of wood) this.move(place, swayX, swayZ, jitter, snow)
      if (!drops) continue
      this.move(drops, swayX, swayZ, jitter, wet * (1 - snow))
      wettest = Math.max(wettest, wet * (1 - snow))
    }
    this.droplets.visible = wettest > DRY
    for (const crowd of this.changed) uploadFirst(crowd.shake, sizeOf(crowd))
    this.changed.clear()
    for (const { species, leaves, farTwigs, paint } of this.archetypes.values()) {
      const left = leavesLeft(species, env)
      paint?.(env)
      if (farTwigs) farTwigs.visible = left < LEAFY
      for (const { mesh, count } of leaves) {
        // The rest is missing leaf by leaf, see `isGone` in foliage.ts.
        const shown = Math.ceil(count * Math.sqrt(left))
        mesh.visible = shown > 0
        mesh.geometry.setDrawRange(0, shown * 6)
      }
    }
  }
}
