import * as THREE from 'three'
import type { Daub, Lump, LumpEdit } from '../../world/daub'
import type { Sight } from '../sight'
import type { Surface } from '../surfaceNets'
import { createMudMaterial } from './mudMaterial'
import { CHUNK, chunksOf, cornerOf, mudSurface, type ChunkKey } from './mudShape'

/** One picture may take this long for mud that has changed, milliseconds: a wall that comes down is made again over some pictures. */
const BUDGET = 3
/** Further away nobody sees it, metres. */
const VISIBLE = 90

const geometryOf = ({ position, normal, index }: Surface): THREE.BufferGeometry => {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
  geometry.setIndex(new THREE.BufferAttribute(index, 1))
  geometry.computeBoundingSphere()
  return geometry
}

/** The mud on wood and stones, as one body out of all its lumps. */
export class MudView {
  readonly group = new THREE.Group()
  private readonly material = createMudMaterial()
  private readonly meshes = new Map<ChunkKey, THREE.Mesh>()
  /** Lumps that are to be seen in each cube. */
  private readonly lumps = new Map<ChunkKey, Set<Lump>>()
  /** What has to be made again, the oldest first. */
  private readonly changed = new Set<ChunkKey>()
  private readonly unsubscribe: () => void

  constructor(daub: Daub) {
    for (const lump of daub.all) this.follow({ before: null, after: lump })
    this.unsubscribe = daub.onChange((edits) => edits.forEach((edit) => this.follow(edit)))
  }

  get triangles(): number { return [...this.meshes.values()].reduce((sum, { geometry }) => sum + geometry.index!.count / 3, 0) }

  private follow({ before, after }: LumpEdit): void {
    if (before) for (const key of chunksOf(before)) {
      this.lumps.get(key)?.delete(before)
      this.changed.add(key)
    }
    if (after) for (const key of chunksOf(after)) {
      this.lumps.set(key, (this.lumps.get(key) ?? new Set()).add(after))
      this.changed.add(key)
    }
  }

  /** `unseen`: nobody watches, so it may take as long as it needs. */
  update({ x, z }: Sight, unseen: boolean): void {
    const end = performance.now() + (unseen ? Infinity : BUDGET)
    for (const key of this.changed) {
      this.changed.delete(key)
      this.make(key)
      if (performance.now() > end) break
    }
    for (const mesh of this.meshes.values()) mesh.visible = Math.hypot(mesh.position.x + CHUNK / 2 - x, mesh.position.z + CHUNK / 2 - z) < VISIBLE
  }

  private make(key: ChunkKey): void {
    const lumps = this.lumps.get(key)
    if (lumps?.size === 0) this.lumps.delete(key)
    const surface = lumps && mudSurface(key, lumps)
    const before = this.meshes.get(key)
    before?.geometry.dispose()
    if (!surface) {
      if (before) this.group.remove(before)
      this.meshes.delete(key)
      return
    }
    const geometry = geometryOf(surface)
    if (before) { before.geometry = geometry; return }
    const mesh = new THREE.Mesh(geometry, this.material)
    const { x, y, z } = cornerOf(key)
    mesh.position.set(x, y, z)
    mesh.updateMatrixWorld()
    mesh.castShadow = mesh.receiveShadow = true
    this.group.add(mesh)
    this.meshes.set(key, mesh)
  }

  dispose(): void {
    this.unsubscribe()
    for (const { geometry } of this.meshes.values()) geometry.dispose()
    this.material.dispose()
  }
}
