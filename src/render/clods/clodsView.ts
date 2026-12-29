import * as THREE from 'three'
import type { Area, Ground } from '../../world/ground'
import type { Sight } from '../sight'
import { clodMesh, createLyingClods, type Detail } from './clodMaterial'
import { NUMBERS } from './clodNumbers'
import { BLOCK, clodsIn, sandyCells, type Lying } from './clodsLying'

/** Clods are drawn up to here, metres: from further away nobody tells them from the picture of the earth. */
const REACH = 7
/** The list is made again when the player has gone this far, metres. */
const MOVED = 0.6
/** After a scoop so many blocks are looked up again in each picture, and the others in the next ones: all of them at once would be felt. */
const AT_ONCE = 2
/** How many can be drawn at once, with all of the quality: enough for a trench around the player. The nearest ones count first. */
const MOST = { crumbs: 9000, clods: 1600 } as const
/** Faces of the ball that they are made from: crumbs are only some pixels large. */
const DETAIL = { crumbs: 0, clods: 1 } as const satisfies Record<string, Detail>
type Kind = keyof typeof MOST
const KINDS = ['crumbs', 'clods'] as const

/** What falls off a shovel and stays behind: clods and crumbs on and around everything that was dug or heaped up. */
export class ClodsView {
  readonly group = new THREE.Group()
  private readonly material: THREE.MeshStandardMaterial
  private readonly drawn: Readonly<Record<Kind, ReturnType<typeof clodMesh>>>
  /** Known blocks by their number, and those around the player from the nearest one on, as steps along the stream and across it. */
  private readonly blocks = new Map<number, Lying>()
  /** Blocks in which somebody has dug since. Until it is their turn they stay as they were. */
  private readonly stale = new Set<number>()
  private readonly around: readonly (readonly [number, number])[]
  private readonly across: number
  private readonly isSandy: ReturnType<typeof sandyCells>
  private at = { x: Infinity, z: Infinity }
  private readonly unsubscribe: () => void

  /** `share`: how many of them are drawn, 0..1. `net`: metres between the points of the ground as it is drawn. */
  constructor(private readonly ground: Ground, private readonly share: number, net: number) {
    this.across = Math.ceil(ground.nz / BLOCK)
    this.isSandy = sandyCells(ground)
    const [size, far] = [BLOCK * ground.cell, Math.ceil(REACH / (BLOCK * ground.cell))]
    const steps = Array.from({ length: far * 2 + 1 }, (_, n) => n - far)
    this.around = steps.flatMap((i) => steps.map((k) => [i, k] as const)).filter(([i, k]) => Math.hypot(i, k) * size < REACH + size).sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
    this.material = createLyingClods(net, REACH)
    this.drawn = { crumbs: clodMesh(DETAIL.crumbs, this.material, Math.ceil(MOST.crumbs * share)), clods: clodMesh(DETAIL.clods, this.material, Math.ceil(MOST.clods * share)) }
    this.group.add(...KINDS.map((kind) => this.drawn[kind].mesh))
    this.unsubscribe = ground.onChange((area) => this.forget(area))
  }

  /** How many are drawn, for tests and for measuring. */
  get count(): number { return KINDS.reduce((sum, kind) => sum + this.geometryOf(kind).instanceCount, 0) }

  update({ x, z }: Pick<Sight, 'x' | 'z'>): void {
    const hasMoved = Math.hypot(x - this.at.x, z - this.at.z) >= MOVED
    if (!hasMoved && this.stale.size === 0) return
    this.lookAgain()
    if (hasMoved) this.at = { x, z }
    this.gather()
  }

  /** The number of a block, or null for one outside of the ground. `i` and `k` count blocks. */
  private keyOf(i: number, k: number): number | null { return i < 0 || k < 0 || k >= this.across ? null : i * this.across + k }
  private lyingIn(key: number): Lying {
    return clodsIn(this.ground, Math.floor(key / this.across) * BLOCK, (key % this.across) * BLOCK, this.share, this.isSandy)
  }

  private lookAgain(): void {
    let left = AT_ONCE
    for (const key of this.stale) {
      if (left-- === 0) return
      this.stale.delete(key)
      // Whoever comes near one that is not known looks it up then.
      if (this.blocks.has(key)) this.blocks.set(key, this.lyingIn(key))
    }
  }

  /** Everything that lies around the player, the nearest first. */
  private gather(): void {
    const { ground, at } = this
    const [i, k] = [Math.floor((at.x - ground.minX) / ground.cell / BLOCK), Math.floor((at.z - ground.minZ) / ground.cell / BLOCK)]
    const counts = { crumbs: 0, clods: 0 }
    const seen = new Set<number>()
    for (const [along, aside] of this.around) {
      const key = this.keyOf(i + along, k + aside)
      if (key === null) continue
      seen.add(key)
      const lying = this.blocks.get(key) ?? this.lyingIn(key)
      this.blocks.set(key, lying)
      for (const kind of KINDS) counts[kind] = this.add(kind, lying[kind], counts[kind])
    }
    for (const key of this.blocks.keys()) if (!seen.has(key)) this.blocks.delete(key)
    for (const kind of KINDS) this.show(kind, counts[kind])
  }

  private geometryOf(kind: Kind): THREE.InstancedBufferGeometry { return this.drawn[kind].mesh.geometry as THREE.InstancedBufferGeometry }

  private add(kind: Kind, rows: Float32Array, from: number): number {
    const all = this.drawn[kind].rows.array as Float32Array
    if (rows.length === 0 || from * NUMBERS + rows.length > all.length) return from
    all.set(rows, from * NUMBERS)
    return from + rows.length / NUMBERS
  }

  private show(kind: Kind, count: number): void {
    const { rows, mesh } = this.drawn[kind]
    this.geometryOf(kind).instanceCount = count
    mesh.visible = count > 0
    rows.clearUpdateRanges()
    rows.addUpdateRange(0, count * NUMBERS)
    rows.needsUpdate = mesh.visible
  }

  /** Somebody digs there: what lies around has to be looked up again, also in the cells beside them. */
  private forget({ i0, i1, k0, k1 }: Area): void {
    for (let i = Math.floor((i0 - 1) / BLOCK); i <= Math.floor((i1 + 1) / BLOCK); i++) for (let k = Math.floor((k0 - 1) / BLOCK); k <= Math.floor((k1 + 1) / BLOCK); k++) {
      const key = this.keyOf(i, k)
      if (key !== null && this.blocks.has(key)) this.stale.add(key)
    }
  }

  dispose(): void {
    this.unsubscribe()
    for (const { mesh } of Object.values(this.drawn)) mesh.geometry.dispose()
    this.material.dispose()
  }
}
