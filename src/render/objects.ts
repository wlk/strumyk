import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Item } from '../physics/physicsWorld'
import type { SnowCap } from '../sim/snowCaps'
import { ITEM_SHAPES, SHOVEL, type ItemShape } from '../world/itemShapes'
import { SAWN } from '../world/kinds'
import type { FallenWood, ItemSpawn, WoodSkin } from '../world/layout'
import { createRockMaterial, rockGeometry } from './boulders'
import { barkGeometry, fungusGeometry, mossGeometry } from './findMeshes'
import { patchMaterial } from './shaderKit'
import { isInSight, type Sight } from './sight'
import { mossOn, skinOf } from './skins'
import { layerIndex, type Layer } from './textures'
import { buildTubes } from './tubes'
import { createWoodDepthMaterial, createWoodMaterial, PALE } from './woodMaterial'

const DEADWOOD = layerIndex('deadwood')
const FURROWED = layerIndex('bark_furrowed')

const SKINS: Readonly<Record<WoodSkin, Layer>> = { flaked: 'bark_flaked', smooth: 'bark_smooth', bare: 'deadwood', rotten: 'bark_furrowed', clay: 'clay', earth: 'soil', turf: 'moss' }
const layerOf = ({ skin, moss }: FallenWood, thick: number): number => (skin ? layerIndex(SKINS[skin]) : moss > 0.55 && thick > 0.07 ? FURROWED : DEADWOOD)
/** How wet it is in dry weather. Torn earth stays damp inside. */
const DAMP = { wood: 0.25, earth: 0.95 } as const
/** Lumps need more corners than a round trunk. */
const ROUGH_SIDES = 26

/** Fallen wood is drawn in stretches of this length, so that those out of sight can be skipped, metres. */
const STRETCH = 16

/** Fallen trunks, roots, stumps and brush. */
export const createFallenWood = (wood: readonly FallenWood[]): THREE.Group => {
  const [material, depth] = [createWoodMaterial(), createWoodDepthMaterial()]
  const stretches = Map.groupBy(wood, ({ nodes }) => Math.floor(nodes[0]!.x / STRETCH))
  return new THREE.Group().add(...stretches.values().map((pieces) => createStretch(pieces, material, depth)))
}

const createStretch = (wood: readonly FallenWood[], material: THREE.Material, depth: THREE.Material): THREE.Mesh => {
  const geometry = buildTubes(wood.map((w, n) => {
    // Not the first node: broken trunks begin with a splinter.
    const thick = Math.max(...w.nodes.map(({ r }) => r))
    return {
      nodes: w.nodes, sides: w.rough ? ROUGH_SIDES : thick > 0.3 ? 18 : thick > 0.1 ? 12 : thick > 0.035 ? 8 : 5, phase: n * 1.3,
      look: [layerOf(w, thick) + (w.skin === 'bare' ? PALE : 0), w.skin === 'clay' || w.skin === 'earth' ? DAMP.earth : DAMP.wood, 0, w.moss] as const, ...(w.rough ? { rough: w.rough } : {}),
    }
  }))
  geometry.computeBoundingSphere()
  const mesh = new THREE.Mesh(geometry, material)
  mesh.customDepthMaterial = depth
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

/** Ash handle, worn steel blade with a bent edge. */
const createShovel = (): THREE.Mesh => {
  const paint = (geometry: THREE.BufferGeometry, color: (x: number, y: number) => readonly [number, number, number]): THREE.BufferGeometry => {
    const position = geometry.getAttribute('position')
    const colors = new Float32Array(position.count * 3)
    for (let i = 0; i < position.count; i++) colors.set(color(position.getX(i), position.getY(i)), i * 3)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geometry
  }
  const { grip, neck, tip, halfBlade, handle, bar } = SHOVEL
  const wood = paint(new THREE.CylinderGeometry(handle, handle * 1.1, neck - grip + 0.06, 12, 8).rotateZ(-Math.PI / 2).translate((neck + grip) / 2 + 0.03, 0, 0), (x) => {
    const worn = 0.8 + 0.2 * Math.sin(x * 23)
    return [0.36 * worn, 0.22 * worn, 0.11 * worn]
  })
  const knob = paint(new THREE.CapsuleGeometry(bar.radius, 2 * (bar.half - bar.radius), 4, 10).rotateX(Math.PI / 2).translate(grip, 0, 0), () => [0.42, 0.045, 0.03])
  const collar = paint(new THREE.CylinderGeometry(handle * 1.35, handle * 1.9, 0.12, 12).rotateZ(-Math.PI / 2).translate(neck, 0, 0), () => [0.13, 0.13, 0.14])
  const plate = new THREE.PlaneGeometry(tip - neck, halfBlade * 2, 10, 8).rotateX(-Math.PI / 2).translate((neck + tip) / 2, 0, 0)
  const p = plate.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const along = (p.getX(i) - neck) / (tip - neck)
    const across = p.getZ(i) / halfBlade
    // Rounded point, hollow face, stiffening ridge.
    p.setX(i, p.getX(i) - across * across * 0.07 * along)
    p.setY(i, 0.02 * across * across - 0.012 * Math.sin(along * Math.PI) + (Math.abs(across) < 0.2 ? 0.008 * (1 - along) : 0))
  }
  plate.computeVertexNormals()
  const blade = paint(plate, (x, y) => {
    const along = (x - neck) / (tip - neck)
    // Worn bright toward the edge, dull and earthy near the handle.
    const worn = Math.min(1, Math.max(0, along * 1.3 - 0.2 + Math.sin(y * 400) * 0.08))
    return [0.12 + worn * 0.2, 0.1 + worn * 0.215, 0.085 + worn * 0.225]
  })
  const geometry = mergeGeometries([wood, knob, collar, blade].map((g) => g.toNonIndexed()))
  const mesh = new THREE.Mesh(geometry, patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15, side: THREE.DoubleSide }), 'shovel', {}))
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  return mesh
}

/** The things of one shape, drawn in one or two versions: close by and further away. */
interface Version { readonly mesh: THREE.InstancedMesh; readonly look: THREE.InstancedBufferAttribute; readonly shake: THREE.InstancedBufferAttribute }

/** Detail of small rocks close by and further away. */
const ROCK_DETAIL = [9, 3] as const
/** Distances divided by the scale of the thing: for the fine version, and where a rock gets smaller than a pixel. */
const FINE_UNTIL = 12
const LAST_UNTIL = 200
/** Out of sight things are still drawn this close: they cast shadows. */
const ALWAYS = 12

interface ItemPose { readonly position: THREE.Vector3; readonly rotation: THREE.Quaternion }

export interface ItemMoment {
  /** Share of the time between the last two physics steps. */
  readonly alpha: number
  readonly dt: number
  /** Snow on things that have none of their own yet. */
  readonly cover: (place: THREE.Vector3) => number
  readonly snowOn: (id: number) => SnowCap | null
}

const [SAWN_FACE, BROKEN_FACE] = [layerIndex('cut_wood'), layerIndex('wood_weathered')]

/** How something that is no rock looks. All of these share the material of wood. */
const woodGeometry = (shape: ItemShape, { kind, variant }: ItemSpawn): THREE.BufferGeometry => {
  if (shape.kind === 'rock') return kind === 'moss' ? mossGeometry(shape) : fungusGeometry(shape)
  if (shape.kind === 'bark') return barkGeometry(shape)
  const isLog = shape.kind === 'log'
  return buildTubes(shape.limbs.map((nodes, n) => ({
    nodes, sides: n === 0 ? (isLog ? 14 : 8) : 5, phase: variant + n * 0.7, ...(isLog && n === 0 && { ends: SAWN.has(variant) ? SAWN_FACE : BROKEN_FACE }),
  })))
}

/** Everything that the player can pick up or pull along. */
export class ItemRenderer {
  readonly group = new THREE.Group()
  /** Keyed by shape: things of one shape look alike and are drawn together. */
  private readonly batches: ReadonlyMap<ItemShape, readonly Version[]>
  private readonly previous = new Map<number, ItemPose>()
  private readonly matrix = new THREE.Matrix4()
  private readonly wetness = new Map<number, number>()
  private readonly shovel = createShovel()

  /** `spawns` tells how many things of every shape there can be. */
  constructor(spawns: readonly ItemSpawn[]) {
    const [rock, wood, depth] = [createRockMaterial(), createWoodMaterial(), createWoodDepthMaterial()]
    this.group.add(this.shovel)
    const alike = Map.groupBy(spawns, ({ kind, variant }) => ITEM_SHAPES[kind][variant]!)
    this.batches = new Map([...alike].map(([shape, { length: count, 0: first }]) => [shape, shape.kind === 'rock' && first!.kind === 'rock'
      ? ROCK_DETAIL.map((detail) => this.createVersion(rockGeometry(shape, detail), rock, count))
      : [this.createVersion(woodGeometry(shape, first!), wood, count, depth)]]))
  }

  private createVersion(geometry: THREE.BufferGeometry, material: THREE.Material, count: number, depth?: THREE.Material): Version {
    const mesh = new THREE.InstancedMesh(geometry, material, count)
    if (depth) mesh.customDepthMaterial = depth
    const [look, shake] = [0, 1].map(() => new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage)) as [THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute]
    geometry.setAttribute('aLook', look)
    geometry.setAttribute('aShake', shake)
    mesh.castShadow = mesh.receiveShadow = true
    mesh.frustumCulled = false
    this.group.add(mesh)
    return { mesh, look, shake }
  }

  /** Remember where things were before a physics step, for smooth motion in between. */
  beforeStep(items: Iterable<Item>): void {
    for (const item of items) {
      const [p, q] = [item.body.translation(), item.body.rotation()]
      const pose = this.previous.get(item.id) ?? { position: new THREE.Vector3(), rotation: new THREE.Quaternion() }
      pose.position.set(p.x, p.y, p.z)
      pose.rotation.set(q.x, q.y, q.z, q.w)
      this.previous.set(item.id, pose)
    }
  }

  markWet(id: number): void { this.wetness.set(id, 1) }

  /** Where a thing is drawn, for hands that hold it. */
  poseOf(item: Item, alpha: number): ItemPose {
    const pose = { position: new THREE.Vector3(), rotation: new THREE.Quaternion() }
    this.place(item, alpha, pose.position, pose.rotation)
    return pose
  }

  /** Position between the last two physics steps. */
  private place(item: Item, alpha: number, position: THREE.Vector3, rotation: THREE.Quaternion): void {
    const [p, q] = [item.body.translation(), item.body.rotation()]
    position.set(p.x, p.y, p.z)
    rotation.set(q.x, q.y, q.z, q.w)
    const before = this.previous.get(item.id)
    // Taken out of the backpack or put back at its start: no flight across the forest.
    if (!before || before.position.distanceToSquared(position) > 4) return
    position.lerpVectors(before.position, position.clone(), alpha)
    rotation.slerpQuaternions(before.rotation, rotation.clone(), alpha)
  }

  /** Draw the things around the player. */
  update(items: Iterable<Item>, { alpha, dt, cover, snowOn }: ItemMoment, sight: Sight): void {
    const [position, rotation, size, sky] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3()]
    this.shovel.visible = false
    for (const versions of this.batches.values()) for (const { mesh } of versions) mesh.count = 0
    for (const item of items) {
      const wet = this.dry(item.id, dt)
      // Things in the backpack are not in the world.
      if (!item.body.isEnabled()) continue
      this.place(item, alpha, position, rotation)
      if (item.kind === 'shovel') {
        this.shovel.visible = true
        this.shovel.position.copy(position)
        this.shovel.quaternion.copy(rotation)
        continue
      }
      const versions = this.batches.get(item.shape)
      const sizes = Math.hypot(position.x - sight.x, position.z - sight.z) / item.scale
      if (!versions || sizes > LAST_UNTIL || !isInSight(sight, position.x, position.z, ALWAYS)) continue
      const { mesh, look, shake } = versions[sizes < FINE_UNTIL ? 0 : versions.length - 1]!
      const slot = mesh.count++
      mesh.setMatrixAt(slot, this.matrix.compose(position, rotation, size.setScalar(item.scale)))
      const { kind, id } = item
      if (kind === 'rock') look.setXYZW(slot, 0, wet, id * 0.37, mossOn(kind, id))
      else look.setXYZW(slot, skinOf(kind, id), wet, 0, mossOn(kind, id))
      const cap = snowOn(item.id)
      const side = cap && sky.copy(cap.up).normalize().applyQuaternion(rotation)
      shake.setXYZW(slot, side?.x ?? 0, side?.y ?? 1, side?.z ?? 0, cap?.amount ?? cover(position))
    }
    this.upload()
  }

  private dry(id: number, dt: number): number {
    const before = this.wetness.get(id)
    if (before === undefined) return 0
    const wet = before - dt * 0.03
    if (wet > 0) this.wetness.set(id, wet)
    else this.wetness.delete(id)
    return Math.max(0, wet)
  }

  private upload(): void {
    for (const versions of this.batches.values()) for (const { mesh, look, shake } of versions) {
      mesh.visible = mesh.count > 0
      mesh.instanceMatrix.needsUpdate = look.needsUpdate = shake.needsUpdate = mesh.visible
    }
  }
}
