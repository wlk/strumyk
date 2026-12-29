import * as THREE from 'three'
import type { Area, Ground } from '../world/ground'
import { shared } from './shaderKit'

/** Columns of the ground grid in the texture, 205 m. The player stays in the middle half. */
const WINDOW = 2048
/** Soil needs about so long to break loose or to come to rest, seconds, and lies still when less than this is missing, metres. */
const MOVING = { seconds: 0.075, still: 3e-4 } as const
/** Nobody moves the soil of more columns at once: then it is what somebody hears who comes later, and is simply there. */
const MOST_COLUMNS = 80
/** three.js counts as if every texel of a texture had four numbers. */
const NUMBERS = 4

/**
 * The dug ground as a texture: terrain, leaves, plants and water all read it. Covers the surroundings of the player. The
 * simulation changes the ground from one step to the next; here the soil gets there within a few pictures.
 */
export class DugMap {
  readonly texture: THREE.DataTexture
  /** Metres above or below the original ground as they are drawn, row by row like in the ground. */
  readonly texels: Float32Array<ArrayBuffer>
  private readonly columns: number
  private first = -1
  /** Columns of the ground in which soil still moves, and from which cell to which. */
  private readonly moving = new Map<number, readonly [from: number, to: number]>()
  /** The graphics card has to get all of it. */
  private isNew = true
  private readonly unsubscribe: () => void

  constructor(private readonly ground: Ground) {
    this.columns = Math.min(WINDOW, ground.nx)
    this.texels = new Float32Array(this.columns * ground.nz)
    this.texture = new THREE.DataTexture(this.texels, ground.nz, this.columns, THREE.RedFormat, THREE.FloatType)
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter
    this.texture.onUpdate = () => { this.isNew = false }
    this.unsubscribe = ground.onChange((area) => this.hear(area))
    shared.uDugMap.value = this.texture
  }

  /** `x` is where the player is along the stream. */
  follow(x: number): void {
    const { ground, columns } = this
    const middle = Math.round((x - ground.minX) / ground.cell)
    if (this.first >= 0 && Math.abs(middle - this.first - columns / 2) < columns / 4) return
    const first = Math.max(0, Math.min(ground.nx - columns, middle - columns / 2))
    if (first === this.first) return
    this.first = first
    this.takeOver()
    shared.uDugRect.value.set(ground.minX + first * ground.cell, ground.minZ, columns * ground.cell, ground.nz * ground.cell)
  }

  /** `dt`: seconds since the last picture. With `Infinity` nobody has watched, and all soil is where it belongs. */
  update(dt: number): void {
    if (this.moving.size === 0) return
    if (this.moving.size > MOST_COLUMNS) { this.takeOver(); return }
    const share = 1 - Math.exp(-dt / MOVING.seconds)
    for (const [column, range] of this.moving) if (this.move(column, range, share)) this.moving.delete(column)
    this.texture.needsUpdate = true
  }

  private hear({ i0, i1, k0, k1 }: Area): void {
    // Before the first picture there is nothing that could move.
    if (this.first < 0) return
    for (let i = Math.max(i0, this.first); i <= Math.min(i1, this.first + this.columns - 1); i++) {
      const [from, to] = this.moving.get(i) ?? [k0, k1]
      this.moving.set(i, [Math.min(from, k0), Math.max(to, k1)])
    }
  }

  /** Brings the soil of one column closer to where it belongs. Returns whether it is there. */
  private move(column: number, [from, to]: readonly [number, number], share: number): boolean {
    const { ground: { change, nz }, texels } = this
    const row = (column - this.first) * nz
    let isStill = true
    for (let k = from; k <= to; k++) {
      const [target, now] = [change[column * nz + k]!, texels[row + k]!]
      const next = now + (target - now) * share
      const isThere = Math.abs(target - next) < MOVING.still
      texels[row + k] = isThere ? target : next
      isStill &&= isThere
    }
    if (!this.isNew) this.texture.addUpdateRange((row + from) * NUMBERS, (to - from + 1) * NUMBERS)
    return isStill
  }

  /** Everything as it is in the ground now. */
  private takeOver(): void {
    const { ground: { change, nz }, first, columns } = this
    this.texels.set(change.subarray(first * nz, (first + columns) * nz))
    this.moving.clear()
    this.isNew = true
    this.texture.clearUpdateRanges()
    this.texture.needsUpdate = true
  }

  dispose(): void {
    this.unsubscribe()
    this.texture.dispose()
  }
}
