import * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'
import type { BushName } from '../world/bushes'
import type { Species, TreeSkeleton } from '../world/treeSkeleton'
import { BUSH_LOOKS, createBushTint } from './bushLooks'
import { createDropletMaterial, createFoliageDepthMaterial, createFoliageMaterial, dropletGeometry, foliageGeometry } from './foliage'
import { MIRROR_LAYER } from './reflection'
import { berriesOf, ribbonsOf, tubesOf, type Detail } from './treeTubes'
import { buildTubes } from './tubes'
import { createTwigMaterial, createWoodDepthMaterial, createWoodMaterial } from './woodMaterial'

/** How finely the wood is drawn close by, further away, in the distance, and in the water: there with all branches, or the bare forest looks thin. */
interface Levels { readonly near: Detail; readonly far: Detail; readonly sketch: Detail; readonly mirrored: Detail }
const TREE_LEVELS: Levels = {
  near: { sides: [18, 7, 4, 3], skip: [1, 1, 1, 1], roots: 7 },
  far: { sides: [9, 4, 3, 2], skip: [2, 2, 3, 3], roots: 4 },
  sketch: { sides: [5, 3, 2, 2], skip: [3, 3, 3, 3], levels: 2 },
  mirrored: { sides: [5, 2, 2, 2], skip: [3, 3, 4, 4] },
}
/** Young trees, hazels and shrubs: their limbs are no thicker than a finger, and look round with few corners. */
const LOW_LEVELS: Levels = {
  near: { sides: [18, 5, 3, 2], skip: [1, 1, 1, 1], roots: 6 },
  far: { sides: [9, 3, 2, 2], skip: [2, 3, 3, 3], roots: 3 },
  sketch: { sides: [5, 2, 2], skip: [3, 4, 4], levels: 2 },
  mirrored: { sides: [5, 2, 2, 2], skip: [3, 4, 4, 4] },
}
/** Bushes are nothing but such thin wood. */
const BUSH_LEVELS: Levels = {
  near: { sides: [12, 4, 3, 2], skip: [2, 2, 2, 1] },
  far: { sides: [8, 2, 2, 2], skip: [4, 4, 3, 3] },
  sketch: { sides: [5, 2], skip: [6, 4], levels: 1 },
  mirrored: { sides: [5, 2, 2, 2], skip: [4, 4, 4, 4] },
}
/** Share of the leaves that is drawn, by distance: fewer and larger ones. */
const LEAVES = { near: 1, far: 0.3, sketch: 0.12 } as const
/** In the distance only every n-th of the finest twigs is drawn. */
const FAR_TWIGS = 3

/** Trees of one kind and one level of detail: wood, twigs and leaves stand in the same places, so they share the numbers of each tree. */
export interface Crowd {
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

/** The same shape for another crowd. The graphics card keeps it only once. */
const sameShape = ({ index, attributes }: THREE.BufferGeometry): THREE.BufferGeometry => {
  const geometry = new THREE.BufferGeometry().setIndex(index)
  for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute)
  return geometry
}
/** A crowd for the water alone. */
const mirroredCrowd = (capacity: number, drawn: readonly Drawn[]): Crowd => {
  const crowd = crowdOf(capacity, drawn)
  for (const { layers } of crowd.meshes) layers.set(MIRROR_LAYER)
  return crowd
}
export const sizeOf = ({ meshes }: Crowd): number => meshes[0]!.count
/** Leaves come first in a crowd. */
const leavesOf = ({ meshes }: Crowd, { cards }: { readonly cards: number }): Archetype['leaves'][number] => ({ mesh: meshes[0]!, count: cards })
export const resize = ({ meshes }: Crowd, count: number): void => { for (const mesh of meshes) mesh.count = count }

/** All trees of one species and shape. */
export interface Archetype {
  readonly species: Species
  readonly near: Crowd
  readonly far: Crowd
  readonly sketch: Crowd
  /** All of them once more as the water shows them. A side of its mirror image has fewer pixels than the picture of one trunk close by. */
  readonly mirrored: Crowd
  /** Bushes further away are lost among the reflections of trunks. */
  readonly isMirroredAfar: boolean
  /** On the closest trees only, so they are counted on their own. */
  readonly droplets: Crowd
  readonly leaves: readonly { readonly mesh: THREE.InstancedMesh; readonly count: number }[]
  /** Fine twigs further away, which are hidden behind leaves. Those of bushes are part of their wood: one mesh less for each of them. */
  readonly farTwigs?: THREE.InstancedMesh
  /** Bushes have colours of their own. */
  readonly paint?: (env: EnvironmentState) => void
}

/** Makes the meshes for all trees of a species. */
export interface Nursery { grow(species: Species, skeleton: TreeSkeleton, capacity: number): Archetype }

export const createNursery = (sprays: THREE.Texture): Nursery => {
  const [near, far, twig, depth] = [createWoodMaterial(false), createWoodMaterial(true), createTwigMaterial(), createWoodDepthMaterial()]
  const [leaf, leafDepth, droplet] = [createFoliageMaterial(sprays), createFoliageDepthMaterial(sprays), createDropletMaterial()]
  const dropletsOn = (species: Species, skeleton: TreeSkeleton, capacity: number): Crowd => crowdOf(capacity, [{ geometry: dropletGeometry(skeleton, species), material: droplet }])

  const growTree = (species: Species, skeleton: TreeSkeleton, capacity: number): Archetype => {
    const levels = species.understorey ? LOW_LEVELS : TREE_LEVELS
    const wood = (detail: Detail): THREE.BufferGeometry => buildTubes(tubesOf(skeleton, species, detail))
    const [all, some, few] = [LEAVES.near, LEAVES.far, LEAVES.sketch].map((share) => foliageGeometry(skeleton, species, share))
    const twigs = (every: number): Drawn => ({ geometry: buildTubes(ribbonsOf(skeleton, every)), material: twig, isShaded: true })
    // Twigs are too thin to cast a shadow, but they lie in that of others.
    const crowds = {
      near: crowdOf(capacity, [{ geometry: all!.geometry, material: leaf, depth: leafDepth }, { geometry: wood(levels.near), material: near, depth }, twigs(1)]),
      far: crowdOf(capacity, [{ geometry: some!.geometry, material: leaf, depth: leafDepth }, { geometry: wood(levels.far), material: far, depth }, twigs(FAR_TWIGS)]),
      sketch: crowdOf(capacity, [{ geometry: few!.geometry, material: leaf }, { geometry: wood(levels.sketch), material: far }]),
      mirrored: mirroredCrowd(capacity, [{ geometry: sameShape(few!.geometry), material: leaf }, { geometry: wood(levels.mirrored), material: far }]),
    }
    return {
      species, ...crowds, isMirroredAfar: true, droplets: dropletsOn(species, skeleton, capacity), farTwigs: crowds.far.meshes[2]!,
      leaves: [leavesOf(crowds.near, all!), leavesOf(crowds.far, some!), leavesOf(crowds.sketch, few!), leavesOf(crowds.mirrored, few!)],
    }
  }

  const growBush = (species: Species, skeleton: TreeSkeleton, capacity: number): Archetype => {
    const bush = BUSH_LOOKS[species.name as BushName]
    const tint = createBushTint(species, bush)
    const wood = (detail: Detail, every: number): THREE.BufferGeometry =>
      buildTubes([...tubesOf(skeleton, species, detail), ...(every > 0 ? ribbonsOf(skeleton, every) : []), ...(every > 0 && bush.berries ? berriesOf(skeleton, every) : [])])
    const [all, some, few] = [LEAVES.near, LEAVES.far, LEAVES.sketch].map((share) => foliageGeometry(skeleton, species, share, bush.cards))
    const [ownLeaf, ownDepth, simple] = [createFoliageMaterial(sprays, tint.leaves), createFoliageDepthMaterial(sprays, tint.leaves), createWoodMaterial(true, tint.wood)]
    // Their shadows end sooner than those of trees: further away nobody misses them.
    const crowds = {
      near: crowdOf(capacity, [{ geometry: all!.geometry, material: ownLeaf, depth: ownDepth }, { geometry: wood(BUSH_LEVELS.near, 1), material: createWoodMaterial(false, tint.wood), depth }]),
      far: crowdOf(capacity, [{ geometry: some!.geometry, material: ownLeaf, isShaded: true }, { geometry: wood(BUSH_LEVELS.far, FAR_TWIGS), material: simple, isShaded: true }]),
      sketch: crowdOf(capacity, [{ geometry: few!.geometry, material: ownLeaf }, { geometry: wood(BUSH_LEVELS.sketch, 0), material: simple }]),
      mirrored: mirroredCrowd(capacity, [{ geometry: sameShape(few!.geometry), material: ownLeaf }, { geometry: wood(BUSH_LEVELS.mirrored, 0), material: simple }]),
    }
    return {
      species, ...crowds, isMirroredAfar: false, droplets: dropletsOn(species, skeleton, capacity), paint: tint.update,
      leaves: [leavesOf(crowds.near, all!), leavesOf(crowds.far, some!), leavesOf(crowds.sketch, few!), leavesOf(crowds.mirrored, few!)],
    }
  }
  return { grow: (species, skeleton, capacity) => (species.name in BUSH_LOOKS ? growBush : growTree)(species, skeleton, capacity) }
}
