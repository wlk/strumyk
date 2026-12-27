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
import { buildTubes, type Tube } from './tubes'
import { createWoodDepthMaterial, createWoodMaterial } from './woodMaterial'

/** Trees of one species differ: some oaks carry lichen, and it covers old mossy ones too. */
const BARK_LAYERS = {
  furrowed: [layerIndex('bark_furrowed'), layerIndex('bark_lichen')],
  mossy: [layerIndex('bark_mossy'), layerIndex('bark_mossy'), layerIndex('bark_lichen')],
  smooth: [layerIndex('bark_smooth')],
}
const BARK_MOSS = { furrowed: 0.3, mossy: 0.55, smooth: 0.22 }
const NEAR_SIDES = [11, 6, 4, 3] as const
const FAR_SIDES = [6, 4, 3, 2] as const
const FAR_SKIP = [2, 2, 3, 3] as const
/** Behind this distance only trunks and big limbs are drawn, and beyond the last nothing. */
const SKETCH_DISTANCE = 46
const LAST_DISTANCE = 125
const SKETCH_SIDES = [5, 3, 2, 2] as const
/** The lists are rebuilt after the player moved or turned this far. */
const REASSIGN_DISTANCE = 1.2
const REASSIGN_ANGLE = 0.14
/** Trees out of view are skipped, except close ones: they still cast shadows and mirror. */
const ALWAYS_DISTANCE = 26
const VIEW_COS = Math.cos(THREE.MathUtils.degToRad(66))
const DROPLET_RANGE = 15

interface Part {
  readonly mesh: THREE.InstancedMesh
  readonly shake: THREE.InstancedBufferAttribute
  readonly look: THREE.InstancedBufferAttribute
}
interface Archetype {
  readonly near: readonly Part[]
  readonly far: readonly Part[]
  readonly sketch: readonly Part[]
  readonly leaves: readonly { readonly mesh: THREE.InstancedMesh; readonly count: number; readonly understorey: boolean }[]
  readonly droplets: Part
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
  private shown: readonly { readonly id: number; readonly parts: readonly Part[]; readonly slot: number }[] = []
  private readonly lastCenter = new THREE.Vector3(Infinity, 0, 0)
  private lastYaw = Infinity

  constructor(trees: readonly TreePlacement[], private readonly index: TreeIndex, sprays: THREE.Texture, private readonly nearDistance: number) {
    const materials = {
      near: createWoodMaterial(false), far: createWoodMaterial(true), depth: createWoodDepthMaterial(),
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
      const tubes = (sides: readonly number[], skip: readonly number[], levels = 9): Tube[] => skeleton.branches.filter((b) => b.level <= levels).map((b) => ({
        nodes: b.nodes, sides: Math.max(2, Math.round(sides[b.level]! * (b.level === 0 && species.radius < 0.07 ? 0.55 : 1))),
        skip: skip[b.level]!, phase: b.phase, flex: b.flex, ...(b.level === 0 ? { flare: species.flare } : {}),
      }))
      const part = (geometry: THREE.BufferGeometry, material: THREE.Material, depth: THREE.Material | null): Part => {
        const mesh = new THREE.InstancedMesh(geometry, material, capacity)
        const shake = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
        const look = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
        shake.setUsage(THREE.DynamicDrawUsage)
        geometry.setAttribute('aShake', shake)
        geometry.setAttribute('aLook', look)
        mesh.frustumCulled = false
        mesh.count = 0
        mesh.castShadow = depth !== null
        mesh.receiveShadow = depth !== null
        if (depth) mesh.customDepthMaterial = depth
        this.group.add(mesh)
        return { mesh, shake, look }
      }
      const nearWood = part(buildTubes(tubes(NEAR_SIDES, [1, 1, 1, 1])), materials.near, materials.depth)
      const farWood = part(buildTubes(tubes(FAR_SIDES, FAR_SKIP)), materials.far, materials.depth)
      const sketchWood = part(buildTubes(tubes(SKETCH_SIDES, [3, 3, 3, 3], 1)), materials.far, null)
      const nearCards = foliageGeometry(skeleton, species, 1)
      const farCards = foliageGeometry(skeleton, species, 0.3)
      const nearLeaves = part(nearCards.geometry, materials.leaf, materials.leafDepth)
      const farLeaves = part(farCards.geometry, materials.leaf, materials.leafDepth)
      const sketchCards = foliageGeometry(skeleton, species, 0.12)
      const sketchLeaves = part(sketchCards.geometry, materials.leaf, null)
      const droplets = part(dropletGeometry(skeleton, species), materials.droplet, null)
      this.archetypes.set(`${s}:${n}`, {
        near: [nearWood, nearLeaves], far: [farWood, farLeaves], sketch: [sketchWood, sketchLeaves], droplets,
        leaves: [
          { mesh: nearLeaves.mesh, count: nearCards.cards, understorey: species.understorey },
          { mesh: farLeaves.mesh, count: farCards.cards, understorey: species.understorey },
          { mesh: sketchLeaves.mesh, count: sketchCards.cards, understorey: species.understorey },
        ],
      })
    }))
  }

  /** Choose detailed or simple versions around the player. */
  assign(center: THREE.Vector3, yaw: number): void {
    if (center.distanceTo(this.lastCenter) < REASSIGN_DISTANCE && Math.abs(yaw - this.lastYaw) < REASSIGN_ANGLE) return
    this.lastCenter.copy(center)
    this.lastYaw = yaw
    const [lookX, lookZ] = [-Math.sin(yaw), -Math.cos(yaw)]
    const all = [...this.archetypes.values()].flatMap((a) => [...a.near, ...a.far, ...a.sketch, a.droplets])
    for (const p of all) p.mesh.count = 0
    this.shown = this.index.between(center.x - LAST_DISTANCE, center.x + LAST_DISTANCE).flatMap((tree) => {
      const { id } = tree
      const archetype = this.archetypes.get(`${tree.species}:${tree.shape}`)!
      const species = SPECIES[tree.species]!
      const distance = Math.hypot(tree.x - center.x, tree.z - center.z)
      const ahead = (tree.x - center.x) * lookX + (tree.z - center.z) * lookZ
      if (distance > LAST_DISTANCE || (distance > ALWAYS_DISTANCE && ahead < distance * VIEW_COS)) {
        return []
      }
      const chosen = distance < this.nearDistance ? archetype.near : distance < SKETCH_DISTANCE ? archetype.far : archetype.sketch
      const parts = distance < DROPLET_RANGE ? [...chosen, archetype.droplets] : chosen
      const slot = chosen[0]!.mesh.count
      const moss = BARK_MOSS[species.bark] + ((id * 0.37) % 0.3)
      for (const part of parts) {
        // Droplets are a subset of the near trees, so they have their own numbering.
        const at = part.mesh.count++
        part.mesh.setMatrixAt(at, this.matrices[id]!)
        part.look.setXYZW(at, BARK_LAYERS[species.bark][id % BARK_LAYERS[species.bark].length]!, 0, species.height * tree.scale, species.understorey ? 2 + ((id * 0.61) % 1) : moss)
      }
      return [{ id, parts, slot }]
    })
    for (const { mesh, look } of all) {
      uploadFirst(mesh.instanceMatrix, mesh.count)
      uploadFirst(look, mesh.count)
    }
  }

  /** Push the current shake, snow and wetness of every tree to the GPU. */
  update(motionOf: (id: number) => TreeMotion, loadOf: (id: number) => TreeLoad, foliage: number, understorey: number): void {
    const dropletSlots = new Map<THREE.InstancedMesh, number>()
    this.shown.forEach(({ id, parts, slot }) => {
      const motion = motionOf(id)
      const load = loadOf(id)
      parts.forEach((part, n) => {
        const droplet = n === 2
        const at = droplet ? (dropletSlots.get(part.mesh) ?? 0) : slot
        if (droplet) dropletSlots.set(part.mesh, at + 1)
        part.shake.setXYZW(at, motion.swayX, motion.swayZ, motion.jitter, droplet ? load.wet * (1 - load.snow) : load.snow)
      })
    })
    for (const { near, far, sketch, leaves, droplets } of this.archetypes.values()) {
      for (const part of [...near, ...far, ...sketch, droplets]) uploadFirst(part.shake, part.mesh.count)
      for (const { mesh, count, understorey: young } of leaves) {
        const shown = Math.floor(count * (young ? understorey : foliage))
        mesh.visible = shown > 0 && mesh.count > 0
        mesh.geometry.setDrawRange(0, shown * 6)
      }
    }
  }
}
