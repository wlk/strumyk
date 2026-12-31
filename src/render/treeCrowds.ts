import * as THREE from 'three'
import type { EnvironmentState } from '../config/environment'
import type { BushName } from '../world/bushes'
import type { Species, TreeSkeleton } from '../world/treeSkeleton'
import { BUSH_LOOKS, createBushTint } from './bushLooks'
import { createDropletMaterial, createFoliageDepthMaterial, createFoliageMaterial, dropletGeometry, foliageGeometry } from './foliage'
import { fixedInPlace } from './geometry'
import { drawShares, LAYERS, type Shares } from './layers'
import { mostLeaves, type Version } from './treeDetail'
import { berriesOf, ribbonsOf, tubesOf, type Detail, type Twigs } from './treeTubes'
import { buildTubes } from './tubes'
import { createTwigMaterial, createWoodDepthMaterial, createWoodMaterial } from './woodMaterial'

/** How finely the wood is drawn close by, further away, in the distance, and close by for the water and for shadows far away: with all branches, or the bare forest looks thin. */
type Levels = Readonly<Record<Version, Detail>>
const TREE_LEVELS: Levels = {
  near: { sides: [18, 7, 4, 3], skip: [1, 1, 1, 1], roots: 7 },
  far: { sides: [9, 4, 3, 2], skip: [2, 2, 3, 3], roots: 4, thin: 3 },
  sketch: { sides: [5, 3, 2, 2], skip: [3, 3, 3, 3], levels: 2 },
  mirrored: { sides: [5, 2, 2, 2], skip: [3, 3, 4, 4] },
}
/** Young trees, hazels and shrubs: their limbs are no thicker than a finger, and look round with few corners. */
const LOW_LEVELS: Levels = {
  near: { sides: [18, 5, 3, 2], skip: [1, 1, 1, 1], roots: 6 },
  far: { sides: [9, 3, 2, 2], skip: [2, 3, 3, 3], roots: 3, thin: 3 },
  sketch: { sides: [5, 2, 2], skip: [3, 4, 4], levels: 2 },
  mirrored: { sides: [5, 2, 2, 2], skip: [3, 4, 4, 4] },
}
/** Bushes are nothing but such thin wood. */
const BUSH_LEVELS: Levels = {
  near: { sides: [12, 4, 3, 2], skip: [2, 2, 2, 1] },
  far: { sides: [8, 2, 2, 2], skip: [4, 4, 3, 3], thin: 2 },
  sketch: { sides: [5, 2], skip: [6, 4], levels: 1 },
  mirrored: { sides: [5, 2, 2, 2], skip: [4, 4, 4, 4] },
}
/** The layer of a crowd while the picture shows some of it, and while only the sun or the water sees it. */
const PLACES = {
  fine: [LAYERS.fine, LAYERS.shade],
  distant: [LAYERS.distant, LAYERS.simple],
  simple: [LAYERS.simple, LAYERS.simple],
} as const
type Place = keyof typeof PLACES

/** Trees of one kind and one level of detail: wood, twigs and leaves stand in the same places, so they share the numbers of each tree. */
export interface Crowd extends Shares {
  readonly meshes: readonly THREE.InstancedMesh[]
  readonly matrix: THREE.InstancedBufferAttribute
  readonly shake: THREE.InstancedBufferAttribute
  readonly look: THREE.InstancedBufferAttribute
  readonly place: Place
}
interface Drawn { readonly geometry: THREE.BufferGeometry; readonly material: THREE.Material; readonly depth?: THREE.Material; readonly isShaded?: boolean }

const crowdOf = (capacity: number, drawn: readonly Drawn[], place: Place = 'fine'): Crowd => {
  const numbers = (size: number): THREE.InstancedBufferAttribute => new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size)
  const [matrix, shake, look] = [numbers(16), numbers(4).setUsage(THREE.DynamicDrawUsage), numbers(4)]
  const meshes = drawn.map(({ geometry, material, depth, isShaded = depth !== undefined }) => {
    const mesh = new THREE.InstancedMesh(geometry.setAttribute('aShake', shake).setAttribute('aLook', look), material, 0)
    mesh.instanceMatrix = matrix
    mesh.frustumCulled = false
    mesh.castShadow = depth !== undefined
    mesh.receiveShadow = isShaded
    if (depth) mesh.customDepthMaterial = depth
    mesh.layers.set(LAYERS[place])
    return fixedInPlace(mesh)
  })
  const crowd: Crowd = { meshes, matrix, shake, look, place, size: 0, seen: 0, mirrored: 0 }
  for (const mesh of meshes) drawShares(mesh, crowd)
  return crowd
}
/**
 * Call it when all trees are in their crowds: first those that the picture shows, then those that are there for their shadows and for the water. A
 * mesh of which somebody sees nothing would still cost them a call, and a fifth of all calls were such: so it is hidden, or moved to where only
 * those look who see something of it.
 */
export const settle = (crowd: Crowd): void => {
  const [seen, unseen] = PLACES[crowd.place]
  crowd.mirrored = crowd.size
  for (const mesh of crowd.meshes) {
    mesh.count = crowd.size
    mesh.visible = crowd.size > 0
    mesh.layers.set(crowd.seen > 0 ? seen : unseen)
  }
}

/** The same shape for another crowd. The graphics card keeps it only once. */
const sameShape = ({ index, attributes }: THREE.BufferGeometry): THREE.BufferGeometry => {
  const geometry = new THREE.BufferGeometry().setIndex(index)
  for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute)
  return geometry
}
/** Leaves come first in a crowd. */
const leavesOf = (crowds: Readonly<Record<Version, Crowd>>, cards: number): Archetype['leaves'] =>
  (Object.keys(crowds) as Version[]).map((version) => ({ crowd: crowds[version], mesh: crowds[version].meshes[0]!, countOf: (near, left) => Math.ceil(cards * mostLeaves(version, near, left)) }))

/** All trees of one species and shape. */
export interface Archetype {
  readonly species: Species
  readonly near: Crowd
  readonly far: Crowd
  readonly sketch: Crowd
  /** `near` and `far` once more, as the water shows them and as they stand in the light of the sun far away. */
  readonly mirrored: Crowd
  readonly isBush: boolean
  /** On the closest trees only, so they are counted on their own. */
  readonly droplets: Crowd
  /** `countOf`: how many cards one of these trees may show at most, where so many of its leaves are left. */
  readonly leaves: readonly { readonly crowd: Crowd; readonly mesh: THREE.InstancedMesh; readonly countOf: (near: number, left: number) => number }[]
  /** Fine twigs further away, which are hidden behind leaves. Those of bushes are part of their wood: one mesh less for each of them. */
  readonly farTwigs?: THREE.InstancedMesh
  /** Bushes have colours of their own. */
  readonly paint?: (env: EnvironmentState) => void
}

/** Makes the meshes for all trees of a species. */
export interface Nursery { grow(species: Species, skeleton: TreeSkeleton, capacity: number): Archetype }

export const createNursery = (sprays: THREE.Texture): Nursery => {
  const each = <T>(make: (version: Version) => T): Readonly<Record<Version, T>> => ({ near: make('near'), far: make('far'), sketch: make('sketch'), mirrored: make('mirrored') })
  const [leaf, leafDepth] = [each((version) => createFoliageMaterial(sprays, version)), each((version) => createFoliageDepthMaterial(sprays, version))]
  const [bark, depth, twig] = [each((version) => createWoodMaterial(version !== 'near', undefined, version)), each((version) => createWoodDepthMaterial(version)), each(createTwigMaterial)]
  const droplet = createDropletMaterial()
  const dropletsOn = (species: Species, skeleton: TreeSkeleton, capacity: number): Crowd => crowdOf(capacity, [{ geometry: dropletGeometry(skeleton, species), material: droplet }])

  const growTree = (species: Species, skeleton: TreeSkeleton, capacity: number): Archetype => {
    const levels = species.understorey ? LOW_LEVELS : TREE_LEVELS
    const { geometry, cards } = foliageGeometry(skeleton, species)
    const leaves = (version: Version): Drawn => ({ geometry: sameShape(geometry), material: leaf[version], depth: leafDepth[version] })
    const wood = (version: Version): Drawn => ({ geometry: buildTubes(tubesOf(skeleton, species, levels[version])), material: bark[version], depth: depth[version] })
    // Twigs are too thin to cast a shadow, but they lie in that of others.
    const twigs = (version: Version, which: Twigs): Drawn => ({ geometry: buildTubes(ribbonsOf(skeleton, which)), material: twig[version], isShaded: true })
    const crowds = {
      near: crowdOf(capacity, [leaves('near'), wood('near'), twigs('near', 'all')]),
      far: crowdOf(capacity, [leaves('far'), wood('far'), twigs('far', 'few')]),
      sketch: crowdOf(capacity, [leaves('sketch'), wood('sketch')], 'distant'),
      mirrored: crowdOf(capacity, [leaves('mirrored'), wood('mirrored')], 'simple'),
    }
    return { species, ...crowds, isBush: false, droplets: dropletsOn(species, skeleton, capacity), farTwigs: crowds.far.meshes[2]!, leaves: leavesOf(crowds, cards) }
  }

  const growBush = (species: Species, skeleton: TreeSkeleton, capacity: number): Archetype => {
    const bush = BUSH_LOOKS[species.name as BushName]
    const tint = createBushTint(species, bush)
    const { geometry, cards } = foliageGeometry(skeleton, species, bush.cards)
    const shape = (version: Version, which?: Twigs): THREE.BufferGeometry =>
      buildTubes([...tubesOf(skeleton, species, BUSH_LEVELS[version]), ...(which ? ribbonsOf(skeleton, which) : []), ...(which && bush.berries ? berriesOf(skeleton, which) : [])])
    // Their shadows end sooner than those of trees: further away nobody misses them.
    const crowd = (version: Version, which?: Twigs, place?: Place): Crowd => {
      const isCasting = version === 'near'
      return crowdOf(capacity, [
        { geometry: sameShape(geometry), material: createFoliageMaterial(sprays, version, tint.leaves), isShaded: true, ...(isCasting && { depth: createFoliageDepthMaterial(sprays, version, tint.leaves) }) },
        { geometry: shape(version, which), material: createWoodMaterial(version !== 'near', tint.wood, version), isShaded: true, ...(isCasting && { depth: createWoodDepthMaterial(version, tint.wood) }) },
      ], place)
    }
    const crowds = { near: crowd('near', 'all'), far: crowd('far', 'few'), sketch: crowd('sketch'), mirrored: crowd('mirrored', undefined, 'simple') }
    return { species, ...crowds, isBush: true, droplets: dropletsOn(species, skeleton, capacity), paint: tint.update, leaves: leavesOf(crowds, cards) }
  }
  return { grow: (species, skeleton, capacity) => (species.name in BUSH_LOOKS ? growBush : growTree)(species, skeleton, capacity) }
}
