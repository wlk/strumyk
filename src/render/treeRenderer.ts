import * as THREE from 'three'
import type { TreeMotion } from '../sim/forest'
import type { TreeLoad } from '../sim/treeLoad'
import type { TreePlacement } from '../world/layout'
import type { TreeIndex } from '../world/woods'
import { countBelow } from '../core/math'
import { SPECIES } from '../world/treeSkeleton'
import { TREE_SHAPES, treeRotation } from '../world/treeShapes'
import { createDropletMaterial, createFoliageDepthMaterial, createFoliageMaterial, dropletGeometry, foliageGeometry } from './foliage'
import { layerIndex } from './textures'
import { ribbonsOf, tubesOf, type Detail } from './treeTubes'
import { buildTubes } from './tubes'
import { createTwigMaterial, createWoodDepthMaterial, createWoodMaterial } from './woodMaterial'

/** Trees of one species differ: some oaks carry lichen, and it covers old mossy ones too. */
const BARK_LAYERS = {
  furrowed: [layerIndex('bark_furrowed'), layerIndex('bark_lichen')],
  mossy: [layerIndex('bark_mossy'), layerIndex('bark_mossy'), layerIndex('bark_lichen')],
  smooth: [layerIndex('bark_smooth')],
}
const BARK_MOSS = { furrowed: 0.3, mossy: 0.55, smooth: 0.22 }
const NEAR_SIDES = [18, 7, 4, 3] as const
const FAR_SIDES = [9, 4, 3, 2] as const
const FAR_SKIP = [2, 2, 3, 3] as const
/** Roots close by and further away. */
const ROOT_SIDES = [7, 4] as const
/** In the distance only every n-th of the finest twigs is drawn. */
const FAR_TWIGS = 3
/** With more than this share of the leaves on the trees, none of them. */
const LEAFY = 0.6
/** Behind this distance only trunks and big limbs are drawn, and beyond the last nothing. */
const SKETCH_DISTANCE = 46
const LAST_DISTANCE = 125
const SKETCH_SIDES = [5, 3, 2, 2] as const
const SKETCH_SKIP = [3, 3, 3, 3] as const
/** The lists are rebuilt after the player moved or turned this far. */
const REASSIGN_DISTANCE = 1.2
const REASSIGN_ANGLE = 0.14
/** Trees out of view are skipped, except close ones: they still cast shadows and mirror. */
const ALWAYS_DISTANCE = 26
const VIEW_COS = Math.cos(THREE.MathUtils.degToRad(66))
const DROPLET_RANGE = 15

/** Trees of one kind and one level of detail: wood, twigs and leaves stand in the same places, so they share the numbers of each tree. */
interface Crowd {
  readonly meshes: readonly THREE.InstancedMesh[]
  readonly matrix: THREE.InstancedBufferAttribute
  readonly shake: THREE.InstancedBufferAttribute
  readonly look: THREE.InstancedBufferAttribute
}
interface Drawn { readonly geometry: THREE.BufferGeometry; readonly material: THREE.Material; readonly depth?: THREE.Material; readonly isShaded?: boolean }

const crowdOf = (capacity: number, drawn: readonly Drawn[]): Crowd => {
  const numbers = (size: number): THREE.InstancedBufferAttribute => new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size)
  const [matrix, shake, look] = [numbers(16), numbers(4).setUsage(THREE.DynamicDrawUsage), numbers(4)]
  const meshes = drawn.map(({ geometry, material, depth, isShaded = depth !== undefined }) => {
    const mesh = new THREE.InstancedMesh(geometry.setAttribute('aShake', shake).setAttribute('aLook', look), material, 0)
    mesh.instanceMatrix = matrix
    mesh.frustumCulled = false
    mesh.castShadow = depth !== undefined
    mesh.receiveShadow = isShaded
    if (depth) mesh.customDepthMaterial = depth
    return mesh
  })
  return { meshes, matrix, shake, look }
}
const sizeOf = ({ meshes }: Crowd): number => meshes[0]!.count
const resize = ({ meshes }: Crowd, count: number): void => { for (const mesh of meshes) mesh.count = count }

type Cards = ReturnType<typeof foliageGeometry>

interface Archetype {
  readonly near: Crowd
  readonly far: Crowd
  readonly sketch: Crowd
  /** On the closest trees only, so they are counted on their own. */
  readonly droplets: Crowd
  /** Fine twigs further away, which nobody sees between leaves. */
  readonly farTwigs: THREE.InstancedMesh
  readonly leaves: readonly { readonly mesh: THREE.InstancedMesh; readonly count: number; readonly understorey: boolean }[]
}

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

/** Draws the forest: full trees close by, simple ones in the distance. */
export class TreeRenderer {
  readonly group = new THREE.Group()
  private readonly archetypes = new Map<string, Archetype>()
  private readonly matrices: readonly THREE.Matrix4[]
  /** The trees that are drawn at the moment. */
  private shown: readonly { readonly id: number; readonly crowd: Crowd; readonly slot: number; readonly droplets: Crowd | null; readonly dropletSlot: number }[] = []
  private readonly lastCenter = new THREE.Vector3(Infinity, 0, 0)
  private lastYaw = Infinity

  constructor(trees: readonly TreePlacement[], private readonly index: TreeIndex, sprays: THREE.Texture, private readonly nearDistance: number) {
    const materials = {
      near: createWoodMaterial(false), far: createWoodMaterial(true), twig: createTwigMaterial(), depth: createWoodDepthMaterial(),
      leaf: createFoliageMaterial(sprays), leafDepth: createFoliageDepthMaterial(sprays), droplet: createDropletMaterial(),
    }
    this.matrices = trees.map((tree) => {
      const q = treeRotation(tree)
      return new THREE.Matrix4().compose(
        new THREE.Vector3(tree.x, tree.y, tree.z), new THREE.Quaternion(q.x, q.y, q.z, q.w), new THREE.Vector3().setScalar(tree.scale),
      )
    })
    SPECIES.forEach((species, s) => TREE_SHAPES[s]!.forEach((skeleton, n) => {
      const capacity = mostAtOnce(trees.filter((t) => t.species === s && t.shape === n))
      if (capacity === 0) return
      const wood = (detail: Detail): THREE.BufferGeometry => buildTubes(tubesOf(skeleton, species, detail))
      const [nearCards, farCards, sketchCards] = [1, 0.3, 0.12].map((share) => foliageGeometry(skeleton, species, share)) as [Cards, Cards, Cards]
      const { near: bark, far: simple, twig, depth, leaf, leafDepth, droplet } = materials
      // Twigs are too thin to cast a shadow, but they lie in that of others.
      const near = crowdOf(capacity, [
        { geometry: nearCards.geometry, material: leaf, depth: leafDepth }, { geometry: buildTubes(ribbonsOf(skeleton, 1)), material: twig, isShaded: true },
        { geometry: wood({ sides: NEAR_SIDES, skip: [1, 1, 1, 1], roots: ROOT_SIDES[0] }), material: bark, depth },
      ])
      const far = crowdOf(capacity, [
        { geometry: farCards.geometry, material: leaf, depth: leafDepth }, { geometry: buildTubes(ribbonsOf(skeleton, FAR_TWIGS)), material: twig, isShaded: true },
        { geometry: wood({ sides: FAR_SIDES, skip: FAR_SKIP, roots: ROOT_SIDES[1] }), material: simple, depth },
      ])
      const sketch = crowdOf(capacity, [{ geometry: sketchCards.geometry, material: leaf }, { geometry: wood({ sides: SKETCH_SIDES, skip: SKETCH_SKIP, levels: 2 }), material: simple }])
      const droplets = crowdOf(capacity, [{ geometry: dropletGeometry(skeleton, species), material: droplet }])
      this.group.add(...[near, far, sketch, droplets].flatMap(({ meshes }) => meshes))
      this.archetypes.set(`${s}:${n}`, {
        near, far, sketch, droplets, farTwigs: far.meshes[1]!,
        leaves: [[near, nearCards], [far, farCards], [sketch, sketchCards]].map(([crowd, cards]) => ({ mesh: (crowd as Crowd).meshes[0]!, count: (cards as Cards).cards, understorey: species.understorey })),
      })
    }))
  }

  /** Choose detailed or simple versions around the player. */
  assign(center: THREE.Vector3, yaw: number): void {
    if (center.distanceTo(this.lastCenter) < REASSIGN_DISTANCE && Math.abs(yaw - this.lastYaw) < REASSIGN_ANGLE) return
    this.lastCenter.copy(center)
    this.lastYaw = yaw
    const [lookX, lookZ] = [-Math.sin(yaw), -Math.cos(yaw)]
    const all = [...this.archetypes.values()].flatMap(({ near, far, sketch, droplets }) => [near, far, sketch, droplets])
    for (const crowd of all) resize(crowd, 0)
    this.shown = this.index.between(center.x - LAST_DISTANCE, center.x + LAST_DISTANCE).flatMap((tree) => {
      const { id } = tree
      const archetype = this.archetypes.get(`${tree.species}:${tree.shape}`)!
      const species = SPECIES[tree.species]!
      const distance = Math.hypot(tree.x - center.x, tree.z - center.z)
      const ahead = (tree.x - center.x) * lookX + (tree.z - center.z) * lookZ
      if (distance > LAST_DISTANCE || (distance > ALWAYS_DISTANCE && ahead < distance * VIEW_COS)) {
        return []
      }
      const crowd = distance < this.nearDistance ? archetype.near : distance < SKETCH_DISTANCE ? archetype.far : archetype.sketch
      const droplets = distance < DROPLET_RANGE ? archetype.droplets : null
      const moss = BARK_MOSS[species.bark] + ((id * 0.37) % 0.3)
      const layers = BARK_LAYERS[species.bark]
      const place = (into: Crowd): number => {
        const at = sizeOf(into)
        this.matrices[id]!.toArray(into.matrix.array, at * 16)
        into.look.setXYZW(at, layers[id % layers.length]!, 0, species.height * tree.scale, species.understorey ? 2 + ((id * 0.61) % 1) : moss)
        resize(into, at + 1)
        return at
      }
      return [{ id, crowd, slot: place(crowd), droplets, dropletSlot: droplets ? place(droplets) : 0 }]
    })
    for (const crowd of all) {
      uploadFirst(crowd.matrix, sizeOf(crowd))
      uploadFirst(crowd.look, sizeOf(crowd))
    }
  }

  /** Push the current shake, snow and wetness of every tree to the GPU. */
  update(motionOf: (id: number) => TreeMotion, loadOf: (id: number) => TreeLoad, foliage: number, understorey: number): void {
    for (const { id, crowd, slot, droplets, dropletSlot } of this.shown) {
      const [{ swayX, swayZ, jitter }, { snow, wet }] = [motionOf(id), loadOf(id)]
      crowd.shake.setXYZW(slot, swayX, swayZ, jitter, snow)
      droplets?.shake.setXYZW(dropletSlot, swayX, swayZ, jitter, wet * (1 - snow))
    }
    for (const { near, far, sketch, leaves, droplets, farTwigs } of this.archetypes.values()) {
      for (const crowd of [near, far, sketch, droplets]) uploadFirst(crowd.shake, sizeOf(crowd))
      farTwigs.visible = sizeOf(far) > 0 && (leaves[0]!.understorey ? understorey : foliage) < LEAFY
      for (const { mesh, count, understorey: young } of leaves) {
        // The rest is missing leaf by leaf, see `isGone` in foliage.ts.
        const shown = Math.ceil(count * Math.sqrt(young ? understorey : foliage))
        mesh.visible = shown > 0 && mesh.count > 0
        mesh.geometry.setDrawRange(0, shown * 6)
      }
    }
  }
}
